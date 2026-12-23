import {growthFactor} from '../official-stats.ts'
import {type Host,type Actor,type Cast,value,enemy,circle} from './context.ts'
import {buildFlow,startLastBreath,suspend} from './wind.ts'
import {bonusAD,rollCritical,critMultiplier} from './stats.ts'
import {nativeToMap} from '../spells.ts'
import {spellContact} from '../spell-contact.ts'
import {spellVfx} from '../vfx.ts'
import {cannotAttack} from '../systems/status.ts'
import {steelTempest,thrustTime} from '../../shared/steel-tempest.ts'

function bonusSpeed(u:Actor){
  return (u.itemAttackSpeed??0)+(u.augmentAttackSpeed??0)+(u._haste?.bonus??0)+
    (u.attackSpeedGrowth??0)*growthFactor(u.level??1)/100
}
export function thrustCooldown(u:Actor,base:number){
  return Math.max(1.33,base*(1-.6*bonusSpeed(u)))
}
export function thrustCastTime(u:Actor){
  return u.dash?0:thrustTime(bonusSpeed(u),(u.yasuoStacks??0)>=2)
}

export function prepareDash(u:Actor, {plan,spec,rank}:Cast,now:number){
  const move=plan.movement
  if(!move) return
  const length=Math.hypot(move.to.x-u.x,move.to.y-u.y)
  if(length<=1e-6) return
  const range=spec.castRangeByRank[rank-1]??length
  move.to={x:u.x+(move.to.x-u.x)*range/length,y:u.y+(move.to.y-u.y)*range/length}
  move.trackTarget=null
  const slow=u.slow?1-(u.slowPercent||.45):1
  const buff=(u._speedBuffUntil??0)>now?u._speedBuffMult??1:1
  const speed=(u.speed??u.baseMoveSpeed??0)*slow*buff*(u.augmentMoveMultiplier??1)
  move.speed=750*nativeToMap()+.6*speed
  move.duration=range/move.speed
}

export function castYasuo(h:Host,u:Actor,c:Cast){
  const {spec,plan,aim}=c
  const scale=nativeToMap()
  if(spec.slot===2 && c.targetId!=null){
    const locks=u._sweepLocks??=new Map()
    locks.set(c.targetId,h.time+value(c,'PerTargetCooldown',10))
    const count=u._sweepBuff&&u._sweepBuff.until>h.time?u._sweepBuff.count:0
    const damage=value(c,'BaseDamage',70)+value(c,'ADRatio',.2)*bonusAD(u)+value(c,'APRatio',.6)*(u.ap??0)
    if(plan.movement)for(const hit of plan.movement.hits)hit.damage=damage*(1+.25*count)
    return
  }
  if(spec.slot===3){
    // R 的目标已通过服务器复核。无合格目标时不能打断原来的踏前斩。
    if(u.dash&&u._dashPlan?.slot===2)h.cancelDash(u)
    startLastBreath(h,u,c)
    if(u._thrust?.spin)resolveThrust(h,u)
    return
  }
  if(spec.slot!==0) return
  plan.hits=[]
  plan.projectiles=[]
  const storm=(u.yasuoStacks??0)>=2
  const length=Math.hypot(aim.x-u.x,aim.y-u.y)||1
  const shape=storm?steelTempest.tornado:steelTempest.thrust
  const range=shape.range*scale
  const to={x:u.x+(aim.x-u.x)*range/length,y:u.y+(aim.y-u.y)*range/length}
  const critical=rollCritical(u)
  const damage=value(c,'BaseDamage',20)+(u.damage??0)*value(c,'ADRatio',1.05)*(critical?critMultiplier(u):1)
  const radius=shape.width*scale/2
  const knock=steelTempest.airborne
  if(storm){
    u.yasuoStacks=0
    delete u._stormUntil
  }
  if(storm&&!u.dash){
    c.vfx={...c.vfx,missile:'Yasuo_Base_Q_wind_mis',hit:'Yasuo_Base_Q_wind_hit_tar'}
    plan.projectiles.push({fromX:u.x,fromY:u.y,toX:to.x,toY:to.y,targetId:null,
      speed:steelTempest.tornado.speed*scale,radius:0,collisionRadius:radius,critical,
      collideEnemies:true,pierce:true,damage,damageType:'physical',
      onContact:{maxHits:Infinity,firstDrain:1,control:{kind:'airborne',duration:knock}}})
  } else {
    u._thrust={from:{x:u.x,y:u.y},to,radius,damage,critical,at:h.time+spec.castTime,
      spin:u.dash?steelTempest.spin.radius*scale:0,knock:storm?knock:0,window:value(c,'GatheringStormDuration',6)}
  }
}

export function tickYasuo(h:Host,u:Actor){
  buildFlow(u)
  const crossing=u._dashPlan
  if(u.dash&&crossing?.slot===2&&crossing.heroId==='Yasuo'){
    if(cannotAttack(u,h.time)||u.root){
      h.cancelDash(u)
      if(u.animation==='e'||u.animation==='qdash')u.animUntil=h.time
      if(u._thrust?.spin)delete u._thrust
    }else if(crossing.hits.length){
      const t=h.unit(crossing.hits[0]!.id)
      if(t&&enemy(h,u,t)&&Math.hypot(u.x-t.x,u.y-t.y)<=u.radius+t.radius){
        h.applyPlannedHits(u,crossing.hits,'e','Yasuo',2,crossing.hitEffect)
        crossing.hits=[]
      }
    }
  }
  suspend(h,u)
  if(u._sweepBuff&&h.time>=u._sweepBuff.until)delete u._sweepBuff
  if((u._stormUntil??0)<=h.time && u.yasuoStacks){
    u.yasuoStacks=0
    delete u._stormUntil
  }
  if(u._sweepLocks) for(const [id,until] of u._sweepLocks) if(until<=h.time) u._sweepLocks.delete(id)
  if(u._thrust?.spin){
    // 正常冲刺在落点回调结算。丢失冲刺计划表示已被打断。
    if(!u.dash)delete u._thrust
  }else resolveThrust(h,u)
}

export function resolveThrust(h:Host,u:Actor){
  const q=u._thrust
  if(!q)return
  if(!q.spin&&cannotAttack(u,h.time)){
    delete u._thrust
    u.skills![0]=.1
    if(u.animation==='q'||u.animation==='q2')u.animUntil=h.time
    u.castUntil=h.time
    return
  }
  if(h.time+1e-8<q.at||(q.spin&&u.dash))return
  delete u._thrust
  if(q.spin)u._atkCd=Math.max(u._atkCd,steelTempest.spin.attackLock)
  const end=q.spin?u:q.to
  h.pushCombatEvent({phase:q.spin?'whirl':'thrust',hero:'Yasuo',state:'q',source:{$unit:u.id},
    x:end.x,y:end.y,from:q.from,radius:q.spin||q.radius})
  // 刺击取剑路上最早相交的碰撞圆。环斩和起点重叠时取最近目标，不依赖进房顺序。
  const start=q.spin?u:q.from
  const targets:Actor[]=[]
  let primary:Actor|undefined,first=Infinity,nearest=Infinity
  for(const t of q.spin?circle(h,u,u,q.spin):h.units){
    if(!q.spin&&!enemy(h,u,t))continue
    const at=q.spin?0:spellContact(q.from,q.to,t,q.radius+t.radius)
    if(at===null)continue
    targets.push(t)
    const d=(t.x-start.x)**2+(t.y-start.y)**2
    if(at<first||at===first&&d<nearest){first=at;nearest=d;primary=t}
  }
  if(!primary)return
  if(!q.knock){
    u.yasuoStacks=Math.min(2,(u.yasuoStacks??0)+1)
    u._stormUntil=h.time+q.window
  }
  h.applyPlannedHits(u,targets.map(t=>({id:t.id,damage:q.damage,critical:q.critical,drain:t===primary?1:0,damageType:'physical',
    control:q.knock?{kind:'airborne',duration:q.knock}:undefined})),'q','Yasuo',0,spellVfx('Yasuo',0).hit)
}
