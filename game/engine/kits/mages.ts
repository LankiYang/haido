import {circle,enemy,stat,value,type Actor,type Cast,type Host} from './context.ts'
import {areaAmount} from '../systems/skill-damage.ts'
import {veigarHit} from './evil.ts'
import type {AbilityInfo} from '../systems/abilities.ts'
import {statsAtLevel,heroStats} from '../heroes.ts'
import {spellVfx} from '../vfx.ts'
import {nativeToMap} from '../spells.ts'
import {ground,replaceImmediate} from './fields.ts'

export function interrupted(u:Actor,now:number){
  return u.stun>0||u.airborne>0||u.silence>0||u.charm>0||!!u.forcedMove||(u.fearUntil??0)>now
}

export const karthus={
  cast(h:Host,u:Actor,c:Cast){
    const damage=value(c,'BaseDamage',0)+value(c,'APRatio',0)*(u.ap??0)
    if(c.spec.slot===0)ground(h,u,c,.625,0,{kind:'layWaste',damage})
    if(c.spec.slot===1)replaceImmediate(c)
    if(c.spec.slot===3){
      replaceImmediate(c)
      u._requiem={at:h.time+3,damage}
      u.dest=u.target=null
      u.order='hold'
      u.castUntil=h.time+3
    }
  },
  tick(h:Host,u:Actor){
    const r=u._requiem
    if(!r)return
    if(interrupted(u,h.time)){delete u._requiem;u.castUntil=h.time;return}
    if(h.time+1e-8<r.at)return
    delete u._requiem
    const hits=h.units.filter(t=>t.kind==='hero'&&enemy(h,u,t)).map(t=>({id:t.id,damage:r.damage}))
    h.applyPlannedHits(u,hits,'r','Karthus',3,'Karthus_Base_R_Explosion')
  }
}

export const veigar={
  eligible:(_h:Host,_u:Actor,c:AbilityInfo,t?:Actor)=>c.spec.slot!==3||t?.kind==='hero',
  hit:veigarHit,
  cast(h:Host,u:Actor,c:Cast){
    const damage=value(c,'BaseDamage',0)+value(c,'APRatio',0)*(u.ap??0)
    switch(c.spec.slot){
      case 0:
        for(const p of c.plan.projectiles){p.pierce=true;p.onContact={...p.onContact,maxHits:2}}
        break
      case 1:ground(h,u,c,value(c,'ImpactDelay',1.2),0,{kind:'meteor',damage});break
      case 2:ground(h,u,c,value(c,'CageDelay',.5),3,{kind:'cage',stun:value(c,'StunDuration',1.5),hit:new Set()});break
      case 3:
        for(const hit of c.plan.hits){
          const t=h.unit(hit.id)
          if(!t)continue
          hit.damage=damage
          const movement=(c.spec.resource?.mMissileSpec as {movementComponent?:{
            mInitialSpeed:number,mMaxSpeed:number,mAcceleration:number}}|undefined)?.movementComponent
          if(!movement?.mInitialSpeed)continue
          const scale=nativeToMap()
          replaceImmediate(c)
          c.plan.projectiles.push({fromX:u.x,fromY:u.y,toX:t.x,toY:t.y,targetId:t.id,
            speed:movement.mInitialSpeed*scale,acceleration:{rate:movement.mAcceleration*scale,cap:movement.mMaxSpeed*scale},
            radius:0,damage:hit.damage,damageType:'magic'})
          break
        }
    }
  }
}

export function markFlux(h:Host,u:Actor,t:Actor,duration:number){
  if(enemy(h,u,t))(t._flux??=new Map()).set(u.id,h.time+duration)
}

function fluxArc(h:Host,u:Actor,from:Actor,to:Actor,state:'q'){
  h.pushCombatEvent({phase:'flux',hero:'Ryze',state,source:{$unit:u.id},target:{$unit:to.id},
    from:{x:from.x,y:from.y},x:to.x,y:to.y})
}

export const ryze={
  cast(h:Host,u:Actor,c:Cast){
    const slot=c.spec.slot
    if(slot===0&&u._runes){
      if(u._runes.count===2&&u._runes.until>h.time){
        u._speedBuffMult=1+(.25+.05*c.rank)
        u._speedBuffUntil=h.time+value(c,'MovementSpeedDuration',2)
      }
      delete u._runes
    }
    if((slot!==1&&slot!==2)||c.targetId==null)return
    replaceImmediate(c)
    const bonusMana=Math.max(0,(u.maxMp??0)-statsAtLevel(heroStats('Ryze'),u.level??1).maxMp)
    u._ryzeCast={slot,target:c.targetId,at:h.time+c.spec.castTime,cost:c.cost,
      range:c.spec.castRangeByRank[c.rank-1]??550*nativeToMap(),
      damage:value(c,'BaseDamage',60+30*(c.rank-1))+(slot===1?.7:.5)*(u.ap??0)+(slot===1?.03:.02)*bonusMana}
  },
  tick(h:Host,u:Actor){
    if(u._runes&&u._runes.until<=h.time)delete u._runes
    const p=u._ryzeCast
    if(!p)return
    const t=h.unit(p.target)
    if(!t||!enemy(h,u,t)||t.teemoStealth||Math.hypot(t.x-u.x,t.y-u.y)>p.range+t.radius){
      delete u._ryzeCast
      if(u.skills)u.skills[p.slot]=0
      u.mp=Math.min(u.maxMp??Infinity,(u.mp??0)+p.cost)
      u.castUntil=h.time
      if(u.animation===(p.slot===1?'w':'e'))u.animUntil=h.time
      return
    }
    if(h.time+1e-8<p.at)return
    delete u._ryzeCast
    if(u.skills)u.skills[0]=0
    const count=u._runes?.count??0
    u._runes={count:Math.min(2,count+1),until:h.time+stat(u,0,'RuneDuration',4)}
    if(p.slot===2){
      const fx=spellVfx('Ryze',2)
      h.spawnSpellProjectile(u,{fromX:u.x,fromY:u.y,toX:t.x,toY:t.y,targetId:t.id,
        speed:4000*nativeToMap(),radius:0,damage:p.damage,damageType:'magic'},
        fx.missile??'RyzeE','e',fx.missile,fx.hit)
      return
    }
    const charged=(t._flux?.get(u.id)??0)>h.time
    t._flux?.delete(u.id)
    h.applyPlannedHits(u,[{id:t.id,damage:p.damage,damageType:'magic',control:{
      kind:charged?'root':'slow',duration:stat(u,1,'CCDuration',1.5),percent:stat(u,1,'SlowAmount',.5)
    }}],'w','Ryze',1,spellVfx('Ryze',1).hit)
  },
  hit(h:Host,u:Actor,t:Actor,slot:number){
    if(slot===2){
      const marked=(t._flux?.get(u.id)??0)>h.time
      const radius=stat(u,2,marked?'BounceRadiusLargeUnit':'BounceRadius',marked?400:350)*nativeToMap()
      const duration=stat(u,2,'DebuffDuration',4)
      markFlux(h,u,t,duration)
      for(const v of circle(h,u,t,radius)){
        if(v===t)continue
        // 主弹可以被风墙挡住。命中后从敌人身上出发的扩散弹只负责传递涌动。
        h.spawnSpellProjectile(u,{fromX:t.x,fromY:t.y,toX:v.x,toY:v.y,targetId:v.id,
          launchAt:h.time,speed:1500*nativeToMap(),radius:0,damage:0,damageType:'magic',
          onContact:{maxHits:1,fluxDuration:duration}},'RyzeEMissile','e','Ryze_Base_E_mis_bounce',null)
      }
    }
  }
}

// 只由直线弹道的首次命中触发，扩散伤害不会递归触发。
export function overload(h:Host,u:Actor,t:Actor,damage:number){
  if((t._flux?.get(u.id)??0)<=h.time)return damage
  const amp=10+30*Math.min(3,u.spellRanks?.[3]??0)
  damage*=1+amp/100
  for(const v of circle(h,u,t,nativeToMap()*stat(u,2,'BounceRadiusQSmallUnit',350))){
    if((v._flux?.get(u.id)??0)<=h.time)continue
    v._flux!.delete(u.id)
    if(v!==t){
      fluxArc(h,u,t,v,'q')
      h.applyPlannedHits(u,[{id:v.id,damage:areaAmount(v,u,damage,'magic'),damageType:'magic'}],'q','Ryze',0,spellVfx('Ryze',0).hit)
    }
  }
  return damage
}

