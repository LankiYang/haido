import {armorWithGranite,castStone,stoneTick,thunderclap} from './stone.ts'
import {tickStealth} from './stealth.ts'
import {areaAmount} from '../systems/skill-damage.ts'
import type {AbilityInfo} from '../systems/abilities.ts'
import {resonance,tickEkko,ekkoBasic} from './ekko.ts'
import {bonusAD} from './stats.ts'
import {tickJax} from './jax.ts'
import {stance} from './stance.ts'
import {circle,stat,value,type Actor,type Cast,type Host} from './context.ts'
import {ground,replaceImmediate} from './fields.ts'
import {nativeToMap,spellDeps} from '../spells.ts'
import {evalSpellCalculation} from '../rules/index.ts'
import {rulesUnit} from '../rules-view.ts'
import {applyControl} from '../systems/control.ts'

export function calc(u:Actor,c:Cast,key:string){
  return evalSpellCalculation(rulesUnit(u),c.spec.slot,key,spellDeps())
}

function prepare(h:Host,u:Actor,c:Cast,seconds:number,range:number,damage:number,type:'magic'|'physical'){
  replaceImmediate(c)
  if(c.plan.movement){
    c.plan.movement.hits=[]
    delete c.plan.movement.impact
  }
  u._atkCd=0
  range*=nativeToMap()
  u.range=(u.range??0)-(u._nextHit?.range??0)+range
  u._nextHit={until:h.time+seconds,range,damage,type}
}

export function clearNextHit(u:Actor){
  if(!u._nextHit)return
  u.range=(u.range??0)-u._nextHit.range
  delete u._nextHit
}

export const jax={
  tick:tickJax,
  basic(h:Host,u:Actor,t:Actor){
    if(!u.spellRanks?.[3])return
    const count=(u._lamp&&u._lamp.until>h.time?u._lamp.count:0)+1
    if(count>=(u._stance?2:3)){
      delete u._lamp
      const mod=!['hero','minion','monster','clone'].includes(t.kind)?stat(u,3,'StructureMod',.5):1
      h.applyDamage(t,(stat(u,3,'PassiveBaseDamage',75)+.6*(u.ap??0))*mod,'magic',u)
      h.addEffect({nativeName:'Jax_base_R_tar',x:t.x,y:t.y,follow:{$unit:t.id}},'Jax')
    }else u._lamp={count,until:h.time+stat(u,3,'PassiveFallOffTime',2.5)}
  },
  cast(h:Host,u:Actor,c:Cast){
    if(c.spec.slot===3){
      replaceImmediate(c)
      c.plan.effects=[]
      u._swingAt=h.time+c.spec.castTime
    }
    if(c.spec.slot===1)prepare(h,u,c,10,50,value(c,'Damage',50)+.6*(u.ap??0),'magic')
    if(c.spec.slot===0&&c.plan.movement){
      const t=h.unit(c.targetId??-1)
      c.plan.movement.hits=t&&t.team!==u.team?[{id:t.id,damage:value(c,'Damage',65)+bonusAD(u),damageType:'physical'}]:[]
    }
  }
}

export const malphite={
  tick:stoneTick,basic:thunderclap,
  cast(h:Host,u:Actor,c:Cast){
    castStone(h,u,c)
    if(c.spec.slot===1)prepare(h,u,c,6,50,value(c,'ThunderclapBaseDamage',30)+.2*(u.ap??0)+.15*armorWithGranite(u),'physical')
  },
  hit(h:Host,u:Actor,t:Actor,slot:number){
    if(slot===0){
      const percent=stat(u,0,'SpeedSteal',20)/100
      const duration=stat(u,0,'SlowDuration',3)
      applyControl(h.time,u.id,t,{kind:'slow',percent,duration})
      u._speedBuffMult=1+percent
      u._speedBuffUntil=h.time+duration
    }
    if(slot===2)t._cripple={until:h.time+stat(u,2,'Duration',3),amount:stat(u,2,'ASReduction',30)/100}
  }
}

export function wither(t:Actor,now:number){
  const w=t._wither
  if(!w)return 0
  if(!t.alive||now+1e-8>=w.until||(t.yiRUntil??0)>now||(w.stage>=0&&!t.slow)){
    delete t._wither
    return 0
  }
  const stage=Math.min(4,Math.floor(now+1e-8-w.start))
  if(stage<0)return 0
  const percent=w.base+w.step*stage
  if(stage!==w.stage){
    w.stage=stage
    applyControl(now,w.source,t,{kind:'slow',percent,duration:w.until-now})
  }
  return percent*w.ratio
}
export const nasus={
  eligible:(_h:Host,_u:Actor,c:AbilityInfo,t?:Actor)=>c.spec.slot!==1||t?.kind==='hero',
  cast(h:Host,u:Actor,c:Cast){
    if(c.spec.slot===0){
      prepare(h,u,c,value(c,'BuffDuration',10),value(c,'BonusRange',50),0,'physical')
      u._nasusQBonus=(u._nasusQBonus??0)+(u._nasusStacks??0)
    }
    if(c.spec.slot===1){
      replaceImmediate(c)
      const t=h.unit(c.targetId!)
      const start=h.time+c.spec.castTime
      if(t)t._wither={source:u.id,start,stage:-1,until:start+value(c,'Duration',5),
        base:value(c,'SlowBase',35)/100,step:value(c,'SlowPerTick',3)/100,ratio:value(c,'AttackSpeedSlowMult',.75)}
    }
    if(c.spec.slot===3)stance(h,u,c)
    if(c.spec.slot===2){
      const initial=value(c,'InitialHitDamage',50)+.6*(u.ap??0)
      ground(h,u,c,.264,value(c,'Duration',5),{kind:'spiritFire',initial,damage:value(c,'DamagePerTick',10)+.12*(u.ap??0),
        shred:-value(c,'ArmorShredPercent',-.3),next:0})
    }
  }
}

export const ekko={
  basic:ekkoBasic,hit:resonance,tick:tickEkko,
  cast(h:Host,u:Actor,c:Cast){
    if(c.spec.slot===1)ground(h,u,c,value(c,'DelayBeforeDetonation',3),value(c,'SlowZoneDuration',1.5),
      {kind:'parallel',shield:calc(u,c,'TotalShield'),stun:value(c,'StunDuration',2.25)})
    if(c.spec.slot===2)prepare(h,u,c,value(c,'BuffDuration',3),value(c,'AttackRangeIncrease',300),calc(u,c,'TotalDamage'),'magic')
  }
}

export const vayne={
  tick:tickStealth,
  eligible:(_h:Host,_u:Actor,c:{spec:{slot:number}})=>c.spec.slot!==1,
  cast(h:Host,u:Actor,c:Cast){
    if(c.spec.slot===0){
      if((u._empower?.until??0)>h.time){
        u._hiddenUntil=h.time+stat(u,3,'TumbleStealthDuration',1)
        h.addEffect({nativeName:'Vayne_Base_R_cas_invisible02',x:u.x,y:u.y},'Vayne')
      }
      const ad=(u.damage??0)+(u._empower&&u._empower.until>h.time?u._empower.damage:0)
      prepare(h,u,c,value(c,'Duration',3),0,ad*value(c,'TotalADRatio',.75)+(u.ap??0)*value(c,'APRatio',.5),'physical')
    }
    if(c.spec.slot===2)for(const p of c.plan.projectiles){
      p.damage=value(c,'Damage',50)+.5*(bonusAD(u)+((u._empower?.until??0)>h.time?u._empower!.damage:0))
      if(p.onContact)delete p.onContact.control
    }
  }
}

function detonate(h:Host,u:Actor,t:Actor){
  const e=u._charge
  if(!e)return
  delete u._charge
  h.addEffect({nativeName:'Tristana_Base_E_explosion',x:t.x,y:t.y},'Tristana')
  const damage=e.damage*(1+e.stacks*stat(u,2,'ActivePerStackAmp',.25))
  if(e.stacks>=4&&(t.kind==='hero'||t.kind==='clone')&&u.skills)u.skills[1]=0
  const targets=circle(h,u,t,nativeToMap()*stat(u,2,t.kind==='tower'?'ActiveTowerRadius':'ActiveRadius',300))
  if(t.kind==='tower')targets.push(t)
  for(const v of targets)h.applyDamage(v,areaAmount(v,u,damage,'physical'),'physical',u)
}

function stack(h:Host,u:Actor,t:Actor,byCannon=false){
  const e=u._charge
  if(!e||e.target!==t.id||e.waitForPush)return
  if(++e.stacks<stat(u,2,'ActiveMaxStacks',4))return
  if(byCannon)e.waitForPush=true
  else detonate(h,u,t)
}

export function killExplosion(h:Host,u:Actor,t:Actor){
  if(!u.spellRanks?.[2]||t._shotBy?.by!==u.id||t._shotBy.at!==h.time||
     !['hero','clone','minion','monster'].includes(t.kind))return
  h.addEffect({nativeName:'Tristana_Base_P_Explosion',x:t.x,y:t.y,nativeGround:true},'Tristana')
  const damage=stat(u,2,'PassiveBaseDamage',45)+.25*(u.ap??0)
  for(const other of circle(h,u,t,stat(u,2,'PassiveRadius',300)*nativeToMap())){
    if(t!==other)h.applyDamage(other,areaAmount(other,u,damage,'magic'),'magic',u)
  }
}

export function busterShot(h:Host,u:Actor,t:Actor,p:{fromX:number;fromY:number}){
  // 炮弹只对主目标造成伤害。爆炸瞬间的邻近单位一起被推开，不在整段击退路径上反复选人。
  const duration=stat(u,3,'StunDuration',.4)
  const distance=stat(u,3,'KnockbackDistance',600)*nativeToMap()
  const angle=Math.atan2(t.y-p.fromY,t.x-p.fromX)
  for(const other of circle(h,u,t,stat(u,3,'KnockbackArea',200)*nativeToMap())){
    const from={x:other.x,y:other.y}
    const to=h.landing(other,other.x+Math.cos(angle)*distance,other.y+Math.sin(angle)*distance,distance)
    applyControl(h.time,u.id,other,{kind:'stun',duration})
    h.startForcedMove({targetId:other.id,holderId:u.id,kind:'knockback',from,to,start:h.time,
      duration:distance/(1500*nativeToMap()),reason:'Tristana R'})
  }
}

export const tristana={
  cast(h:Host,u:Actor,c:Cast){
    const ad=bonusAD(u),ap=u.ap??0
    if(c.spec.slot===1&&c.plan.movement){
      const m=c.plan.movement
      m.start=h.time+c.spec.castTime
      m.speed=1100*nativeToMap()
      m.duration=Math.hypot(m.to.x-u.x,m.to.y-u.y)/m.speed
      m.hits=[]
      m.impact={radius:c.spec.radiusByRank![c.rank-1]!,damage:value(c,'BaseDamage',70)+ad+.5*ap,damageType:'magic',
        control:{kind:'slow',duration:value(c,'SlowDuration',2),percent:Math.abs(value(c,'SlowMod',-.4))}}
    }
    if(c.spec.slot===2)for(const p of c.plan.projectiles){
      p.damage=0
      const base=value(c,'ActiveBaseDamage',60)+.8*ad+.5*ap
      const mult=value(c,'CritChanceModifier',.4)*(1+Math.max(0,(u.critDamageMultiplier??1.75)-1.75))
      p.onContact={maxHits:1,charge:base*(1+Math.min(1,u.crit??0)*mult)}
    }
    if(c.spec.slot===3)for(const p of c.plan.projectiles){
      p.damage=value(c,'BaseDamage',225)+.7*ad+ap
      delete p.onContact
    }
  },
  tick(h:Host,u:Actor){
    const e=u._charge
    if(!e)return
    const t=h.unit(e.target)
    if(!t)delete u._charge
    else if(!t.alive||h.time>=e.at||e.waitForPush&&!t.forcedMove)detonate(h,u,t)
  },
  basic(h:Host,u:Actor,t:Actor){
    if(u.spellRanks?.[2])t._shotBy={by:u.id,at:h.time}
    stack(h,u,t)
  },
  hit(h:Host,u:Actor,t:Actor,slot:number){if(slot===1||slot===3)stack(h,u,t,slot===3)}
}
