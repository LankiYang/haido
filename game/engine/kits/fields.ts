import {tickStealth} from './stealth.ts'
import {bonusAD} from './stats.ts'
import {veigarHit} from './evil.ts'
import {circle,stat,value,type Actor,type Host,type Cast} from './context.ts'
import {nativeToMap} from '../spells.ts'
import {applyControl} from '../systems/control.ts'
import {pushShieldPart} from '../systems/persistent.ts'
import type {SimZone} from '../systems/zones.ts'

export type GroundEffect =
  | {kind:'meteor'|'layWaste';damage:number}
  | {kind:'cage';stun:number;hit:Set<number>}
  | {kind:'parallel';stun:number;shield:number}
  | {kind:'mushroom';dx:number;dy:number;speed:number;blast:number;landed?:boolean}
  | {kind:'spiritFire';initial:number;damage:number;shred:number;next:number}

export function replaceImmediate(c:Cast){
  c.plan.hits=[]
  c.plan.projectiles=[]
  c.plan.effects=c.plan.effects.filter(e=>e.nativeName===c.vfx.cast)
}

export function ground(h:Host,u:Actor,c:Cast,delay:number,lifetime:number,fx:GroundEffect,r=c.spec.radiusByRank?.[c.rank-1]??45){
  replaceImmediate(c)
  const kind=fx.kind==='mushroom'?'teemoTrap':fx.kind
  const z=h.spawnZone(kind,u,c.plan.aim,r,delay+lifetime,{_ground:fx,arm:delay,_state:c.state})
  if(fx.kind==='mushroom')toss(h,z,u,fx.speed,c.spec.castTime)
}

function toss(h:Host,z:SimZone,from:{x:number,y:number},speed:number,delay:number){
  const flight=Math.max(.08,Math.hypot(z.x-from.x,z.y-from.y)/speed)
  z.age=-(flight+delay)
  h.pushCombatEvent({source:z.source,hero:'Teemo',state:'r',phase:delay?'toss':'bounce',
    from:{x:from.x,y:from.y},x:z.x,y:z.y,delay,flight})
}

// 在落地时读取场上仍存在的蘑菇。连续弹跳保留原投掷方向与距离上限。
function landTrap(h:Host,z:SimZone,fx:Extract<GroundEffect,{kind:'mushroom'}>){
  const u=h.unit(z.source.$unit)
  if(!u){z.duration=z.age;return}
  const existing=h.zones.find(o=>o!==z&&o.source.$unit===u.id&&o.kind==='teemoTrap'&&o.age>=0&&o.age<o.duration&&
    Math.hypot(o.x-z.x,o.y-z.y)<65*nativeToMap())
  if(existing&&Math.hypot(fx.dx,fx.dy)>.01){
    if(!u.alive){z.duration=z.age;return}
    const from={x:existing.x,y:existing.y}
    // 在地图边缘停止弹跳，防止重复落回同一处。
    const to=h.landing(u,from.x+fx.dx,from.y+fx.dy,Math.hypot(fx.dx,fx.dy)+Math.hypot(u.x-from.x,u.y-from.y))
    const forward=(to.x-from.x)*fx.dx+(to.y-from.y)*fx.dy
    if(forward>0&&Math.hypot(to.x-from.x,to.y-from.y)>65*nativeToMap()){
      z.x=to.x;z.y=to.y
      toss(h,z,from,fx.speed,0)
      return
    }
  }
  fx.landed=true
  h.addEffect({nativeName:'Teemo_Base_R_GroundImpact_Dust',x:z.x,y:z.y,nativeGround:true},'Teemo')
  h.pushCombatEvent({source:z.source,hero:'Teemo',state:'r',phase:'zoneStart',
    zone:{id:z.id,kind:z.kind,duration:z.duration,x:z.x,y:z.y},x:z.x,y:z.y})
}

export function tickGround(h:Host,z:SimZone,dt:number){
  const fx=z._ground
  const age=z.age+dt
  if(fx?.kind==='mushroom'&&!fx.landed&&age>=0){landTrap(h,z,fx);return}
  if(!fx||age+1e-8<(z.arm??0))return
  const u=h.unit(z.source.$unit)
  if(!u)return
  const targets=circle(h,u,z,z.r)
  switch(fx.kind){
    case 'layWaste': case 'meteor':{
      const waste=fx.kind==='layWaste'
      h.addEffect({nativeName:waste?'Karthus_Base_Q_Explosion':'Veigar_Base_W_aoe_explosion',
        x:z.x,y:z.y,nativeGround:true},waste?'Karthus':'Veigar')
      const solo=fx.kind==='layWaste'&&targets.length===1
      h.applyPlannedHits(u,targets.map(t=>({id:t.id,damage:fx.damage*(solo?2:1),damageType:'magic'})),
        z._state!,fx.kind==='layWaste'?'Karthus':'Veigar',fx.kind==='layWaste'?0:1)
      z.duration=z.age
      break
    }
    case 'cage':
      for(const t of targets){
        if(fx.hit.has(t.id)||Math.hypot(t.x-z.x,t.y-z.y)<z.r-t.radius)continue
        fx.hit.add(t.id)
        veigarHit(h,u,t,2)
        if(!(t.hero?.$hero==='Malphite'&&t._dashPlan?.slot===3))h.cancelDash(t)
        applyControl(h.time,u.id,t,{kind:'stun',duration:fx.stun})
      }
      break
    case 'parallel':
      if(u.alive&&Math.hypot(u.x-z.x,u.y-z.y)<=z.r+u.radius){
        h.addEffect({nativeName:'Ekko_Base_W_Detonate',x:z.x,y:z.y,nativeGround:true},'Ekko')
        pushShieldPart(u,{key:'ekkoW',remaining:fx.shield,until:h.time+2})
        for(const t of targets)applyControl(h.time,u.id,t,{kind:'stun',duration:fx.stun})
        z.duration=z.age
      }else for(const t of targets)applyControl(h.time,u.id,t,{kind:'slow',percent:.4,duration:.12})
      break
    case 'mushroom':
      if(!targets.length)return
      h.addEffect({nativeName:'Teemo_Base_R_tar',x:z.x,y:z.y,nativeGround:true},'Teemo')
      for(const t of circle(h,u,z,fx.blast)){
        applyControl(h.time,u.id,t,{kind:'slow',percent:stat(u,3,'SlowAmount',30)/100,duration:4})
        poison(h,u,t,3,(stat(u,3,'BaseDamage',200)+.5*(u.ap??0))/4)
      }
      z.duration=z.age
      break
    case 'spiritFire':
      for(const t of targets)t._shred={until:h.time+1,amount:fx.shred}
      if(age+1e-8>=(z.arm??0)+fx.next&&fx.next<=5){
        const damage=fx.next++===0?fx.initial:fx.damage
        h.applyPlannedHits(u,targets.map(t=>({id:t.id,damage,damageType:'magic'})),'e','Nasus',2)
      }
  }
}

function poison(h:Host,u:Actor,t:Actor,slot:number,damage:number){
  const dots=t._poisons??=new Map()
  const key=u.id+':'+slot
  dots.set(key,{source:u.id,next:dots.get(key)?.next??h.time+1,left:4,damage})
}

export function tickPoison(h:Host,t:Actor){
  if(!t._poisons)return
  for(const [key,dot] of t._poisons){
    if(h.time+1e-8<dot.next)continue
    const u=h.unit(dot.source)
    if(u)h.applyDamage(t,dot.damage,'magic',u,true)
    dot.next++
    if(!--dot.left||!u)t._poisons.delete(key)
  }
  if(!t._poisons.size)delete t._poisons
}

export const teemo={
  tick:tickStealth,
  eligible:(_h:Host,_u:Actor,c:{spec:{slot:number}})=>c.spec.slot!==2,
  cast(h:Host,u:Actor,c:Cast){
    if(c.spec.slot===3){
      const x=c.plan.aim.x-u.x,y=c.plan.aim.y-u.y
      const k=Math.min(1,value(c,'MaxBounceDistance',360)*nativeToMap()/Math.max(.01,Math.hypot(x,y)))
      ground(h,u,c,value(c,'ArmTime',1),value(c,'MushroomDuration',5)*60,{
        kind:'mushroom',dx:x*k,dy:y*k,speed:c.spec.missileSpeed??1000*nativeToMap(),
        blast:value(c,'ExplosionRadius',450)*nativeToMap()},value(c,'TriggerRadius',160)*nativeToMap())
    }
  },
  hit(h:Host,u:Actor,t:Actor,slot:number){
    if(slot===0)t._blindUntil=h.time+stat(u,0,'BlindDuration',2)*(t.kind==='minion'?2:1)*(1-(t._tenacity&&t._tenacity.until>h.time?t._tenacity.amount:0))
  },
  basic(h:Host,u:Actor,t:Actor){
    if(!u.spellRanks?.[2])return
    h.addEffect({nativeName:'Teemo_Base_E_tar',x:t.x,y:t.y,follow:{$unit:t.id}},'Teemo')
    const ap=u.ap??0
    h.applyDamage(t,stat(u,2,'ImpactBaseDamage',9)+.3*ap+.05*bonusAD(u),'magic',u)
    poison(h,u,t,2,stat(u,2,'TickBaseDamage',6)+.1*ap+.025*bonusAD(u))
  }
}
