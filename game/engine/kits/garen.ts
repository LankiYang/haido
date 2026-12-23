import {growthFactor} from '../official-stats.ts'
import {type Actor,type Host,type Cast,value,enemy,stat} from './context.ts'
import {type AbilityInfo} from '../systems/abilities.ts'
import {spellVfx} from '../vfx.ts'
import {heroStats,statsAtLevel} from '../heroes.ts'
import {evalSpellCalculation,passiveDataValue} from '../rules/index.ts'
import {rulesUnit} from '../rules-view.ts'
import {spellDeps} from '../spells.ts'
import {pushShieldPart} from '../systems/persistent.ts'

// 每半秒按当前等级与最大生命结算。护盾完全吸收、无敌、小兵普攻不重置。
export function interruptPerseverance(u:Actor,now:number){
  u._persevereAt=now+passiveDataValue(rulesUnit(u),'DamageTimer',spellDeps(),8)
}

function persevere(u:Actor,now:number){
  if(u.hp>=u.maxHp){
    if((u._persevereAt??0)<=now)delete u._persevereAt
    return
  }
  const next=u._persevereAt??=now+.5
  if(now+1e-8<next)return
  const ratio=evalSpellCalculation(rulesUnit(u),-1,'{c7f3cf1f}',spellDeps())
  u.hp=Math.min(u.maxHp,u.hp+u.maxHp*ratio/10)
  u._sustainAt=now
  u._persevereAt=next+.5
}

export function stackCourage(u:Actor,t:Actor){
  if(!u.spellRanks?.[1]||t.team===u.team||!['hero','minion','clone','monster'].includes(t.kind))return
  const bonus=u._courage??0
  const next=Math.min(stat(u,1,'ResistMax',30),Math.round((bonus+stat(u,1,'ResistGainOnKill',.2))*100)/100)
  u.armor=(u.armor??0)+(next-bonus)
  u.mr=(u.mr??0)+(next-bonus)
  u._courage=next
}

function courage(now:number,u:Actor,c:Cast){
  const upfront=now+value(c,'UpfrontDuration',.75)
  const base=statsAtLevel(heroStats('Garen'),u.level??1).maxHp
  const shield=value(c,'BaseShield',65)+Math.max(0,u.maxHp-base)*value(c,'ShieldHealthRatio',.18)
  pushShieldPart(u,{key:'garenW',remaining:shield,until:upfront})
  u.garenDR=value(c,'DRDuration',4)
  u._resistBuff={until:now+u.garenDR,reduction:value(c,'DRPercent',.25)}
  u._tenacity={until:upfront,amount:value(c,'UpfrontTenacity',.6)}
}

function stopSpin(h:Host,u:Actor){
  if(!u.spin)return
  u.spin=0
  delete u._pulse
  delete u._spinHits
  const z=h.zones.find(z=>z.kind==='spin'&&z.source.$unit===u.id)
  if(z)h.removeZone(z.id)
}

function configureSpin(u:Actor,c:Cast){
  const spin=u._pulse
  if(!spin)return
  const haste=(u.itemAttackSpeed??0)+(u.attackSpeedGrowth??0)*growthFactor(u.level??1)/100
  const start=spin.next-spin.interval
  spin.left+=Math.floor(haste/value(c,'ASPerTick',.25))
  spin.interval=value(c,'Duration',3)/spin.left
  spin.next=start+spin.interval
  u._spinHits=new Map()
  // 持续特效由客户端 spin 区域跟随角色，接触特效由每段实际命中触发。
  c.plan.effects=[]
}

export function spinDamage(now:number,u:Actor,t:Actor,nearest:boolean,damage:number){
  const hits=u._spinHits!
  const count=(hits.get(t.id)??0)+1
  hits.set(t.id,count)
  const n=stat(u,2,'StacksToShred',6)
  if(t.kind==='hero'&&(count===n||count>n&&(count-1)%n===0)){
    t._shred={until:now+stat(u,2,'ShredDuration',6),amount:stat(u,2,'ShredAmount',.25)}
  }
  const crit=(u._spinCrit??0)+Math.min(1,u.crit??0)
  u._spinCrit=crit>=1?crit-1:crit
  if(crit>=1)damage*=1+stat(u,2,'CritMod',.3)*((u.critDamageMultiplier??2)-1)
  return nearest?damage*(1+stat(u,2,'NearestEnemyBonus',.25)):damage
}

function startExecute(h:Host,u:Actor,c:Cast){
  stopSpin(h,u)
  u._execute={target:c.targetId!,at:h.time+c.spec.castTime,range:c.spec.castRangeByRank[c.rank-1]??85,
    base:value(c,'BaseDamage',125),ratio:value(c,'ExecuteDamage',.25)}
  c.plan.hits=[]
  c.plan.effects=c.plan.effects.filter(e=>e.nativeName!==c.vfx.hit)
}

export function tickExecute(h:Host,u:Actor){
  const hit=u._execute
  if(!hit)return
  const t=h.unit(hit.target)
  if(!t||!enemy(h,u,t)||Math.hypot(t.x-u.x,t.y-u.y)>hit.range+u.radius+t.radius){
    delete u._execute
    if(u.skills)u.skills[3]=0
    if(u.castUntil===hit.at)u.castUntil=h.time
    if(u.animation==='r')u.animUntil=h.time
    return
  }
  if(h.time+1e-8<hit.at)return
  delete u._execute
  h.applyPlannedHits(u,[{id:t.id,damage:hit.base+hit.ratio*(t.maxHp-t.hp),damageType:'true'}],
    'r','Garen',3,spellVfx('Garen',3).hit)
}

export const garen={
  eligible:(_h:Host,_u:Actor,c:AbilityInfo,t?:Actor)=>c.spec.slot!==3||t?.kind==='hero',
  recast(h:Host,u:Actor,slot:number){
    if(slot!==2||!u.spin)return false
    if(u.spin<=stat(u,2,'Duration',3)-1+1e-8)stopSpin(h,u)
    return true
  },
  cast(h:Host,u:Actor,c:Cast){
    switch(c.spec.slot){
      case 0:
        u.garenQ=(u._strike?.until??h.time)-h.time
        c.plan.effects=c.plan.effects.filter(e=>e.nativeName!==c.vfx.hit)
        break
      case 1:courage(h.time,u,c);break
      case 2:configureSpin(u,c);break
      case 3:startExecute(h,u,c)
    }
  },
  tick(h:Host,u:Actor,dt:number){
    persevere(u,h.time)
    u.garenDR=Math.max(0,(u.garenDR??0)-dt)
    u.garenSpeed=Math.max(0,(u._speedBuffUntil??0)-h.time)
    u.garenQ=Math.max(0,(u._strike?.until??0)-h.time)
    if(!u.garenQ)delete u._strike
    if(!u.spin&&!u._pulse)delete u._spinHits
  }
}
