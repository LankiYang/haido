import {type Actor,type Host,type Cast,stat,value,circle,enemy} from './context.ts'
import {nativeToMap} from '../spells.ts'
import {heroStats,statsAtLevel} from '../heroes.ts'
import {spellContact} from '../spell-contact.ts'
import {removeStance} from './stance.ts'
import {areaAmount} from '../systems/skill-damage.ts'

function bonusHealth(u:Actor){
  return Math.max(0,u.maxHp-(u._stance?.maxHp??0)-statsAtLevel(heroStats('DrMundo'),u.level??1).maxHp)
}
export function surgicalAD(u:Actor){
  return u.hero?.$hero==='DrMundo'&&u.spellRanks?.[2]?stat(u,2,'HealthToADRatio',2)*u.maxHp/100:0
}

// 复合控制可能同一帧先施加眩晕、再推动目标。同一来源这一帧只扣一次生命。
export function resistControl(now:number,source:number,t:Actor){
  if(t.hero?.$hero!=='DrMundo'||source===t.id||!t.alive)return false
  const last=t._resisted
  if(last&&last.at===now&&last.source===source)return true
  if((t._resistReady??0)>now+1e-8)return false
  t.hp=Math.max(1,t.hp*.96)
  t._resisted={at:now,source}
  t._resistReady=now+60-9*Math.min(5,Math.floor((t.level??1)/3))
  t._canister={source,x:t.x,y:t.y,from:{x:t.x,y:t.y},land:now+.65,until:now+7.65}
  return true
}

function canister(h:Host,u:Actor){
  const c=u._canister
  if(!c)return
  if(!c.thrown){
    c.thrown=true
    const src=h.unit(c.source)
    const a=src?Math.atan2(src.y-c.y,src.x-c.x):Math.PI/2-(u.facing??0)
    const range=525*nativeToMap()
    const p=h.landing(u,c.x+Math.cos(a)*range,c.y+Math.sin(a)*range,range)
    c.x=p.x;c.y=p.y
    h.addEffect({nativeName:'DrMundo_Base_P_Block_Spell_cas',x:u.x,y:u.y,follow:{$unit:u.id}},'DrMundo')
  }
  if(h.time>=c.until){delete u._canister;return}
  if(h.time<c.land)return
  for(const other of h.units){
    if(other.kind!=='hero'||!other.alive||other!==u&&!enemy(h,u,other)||other===u&&(u.classicUntargetableUntil??0)>h.time)continue
    if(Math.hypot(c.x-other.x,c.y-other.y)>115*nativeToMap()+other.radius)continue
    delete u._canister
    if(other===u){
      u._resistReady=Math.max(h.time,(u._resistReady??0)-15)
      u.hp=Math.min(u.maxHp,u.hp+.04*u.maxHp)
      h.addEffect({nativeName:'DrMundo_Base_P_Heal',x:u.x,y:u.y,follow:{$unit:u.id}},'DrMundo')
    }
    return
  }
}

export function storeGrey(u:Actor,now:number,lost:number){
  const zap=u._zap
  if(!zap||lost<=0)return
  const early=.8+.15*Math.min(1,Math.max(0,((u.level??1)-1)/17))
  u.mundoWStored=(u.mundoWStored??0)+lost*(now<zap.start+.75?early:.25)
}

export function detonateZap(h:Host,u:Actor){
  if(!u._zap)return
  const targets=circle(h,u,u,stat(u,1,'SecondCastRange',325)*nativeToMap())
  const damage=stat(u,1,'RecastBaseDamage',20)+.07*bonusHealth(u)
  const big=targets.some(t=>t.kind==='hero'||t.kind==='monster')
  u.hp=Math.min(u.maxHp,u.hp+(u.mundoWStored??0)*(big?1:.5))
  u.mundoWUntil=u.mundoWStored=0
  delete u._zap
  delete u._pulse
  h.pushCombatEvent({phase:'zap',hero:'DrMundo',state:'w',source:{$unit:u.id},x:u.x,y:u.y,radius:325*nativeToMap()})
  h.applyPlannedHits(u,targets.map(t=>({id:t.id,damage,damageType:'magic'})),'w','DrMundo',1,'DrMundo_Base_W_2_Tar')
}

export function launchTrauma(h:Host,u:Actor,t:Actor){
  if(t._trauma?.by!==u.id||t._trauma.at!==h.time||!['hero','clone','minion','monster'].includes(t.kind))return
  const distance=stat(u,2,'MissileDistance',800)*nativeToMap()
  const a=Math.atan2(t.y-u.y,t.x-u.x)
  const start={x:t.x,y:t.y}
  const end=h.landing(t,t.x+distance*Math.cos(a),t.y+distance*Math.sin(a),distance)
  const damage=(u.damage??0)+surgicalAD(u)+stat(u,2,'BaseDamage',5)+.05*bonusHealth(u)
  const flight=Math.hypot(end.x-t.x,end.y-t.y)/(1600*nativeToMap())
  h.pushCombatEvent({phase:'trauma',hero:'DrMundo',state:'e',source:{$unit:u.id},from:start,...end,flight})
  ;(u._traumaShots??=[]).push({start,end,at:h.time,flight,damage,hit:new Set([t.id])})
}

function tickTrauma(h:Host,u:Actor,dt:number){
  if(!u._traumaShots)return
  for(const s of u._traumaShots){
    const at=(now:number)=>{
      const k=Math.min(1,Math.max(0,(now-s.at)/Math.max(.001,s.flight)))
      return {x:s.start.x+(s.end.x-s.start.x)*k,y:s.start.y+(s.end.y-s.start.y)*k}
    }
    for(const t of h.units){
      if(s.hit.has(t.id)||!enemy(h,u,t)||spellContact(at(h.time-dt),at(h.time),t,t.radius+9)===null)continue
      s.hit.add(t.id)
      h.applyDamage(t,areaAmount(t,u,s.damage,'physical'),'physical',u)
    }
  }
  u._traumaShots=u._traumaShots.filter(s=>h.time<s.at+s.flight)
  if(!u._traumaShots.length)delete u._traumaShots
}

export const mundo={
  cast(h:Host,u:Actor,c:Cast){
    const now=h.time
    switch(c.spec.slot){
      case 0:
        u.hp=Math.max(1,u.hp-value(c,'HealthCost',50))
        for(const p of c.plan.projectiles)if(p.onContact){
          p.onContact.control={kind:'slow',duration:value(c,'SlowDuration',2),percent:value(c,'SlowAmount',.4)}
          p.onContact.healthRatio=value(c,'CurrentHealthDamage',.2)
          p.damage=value(c,'MinimumDamage',80)
        }
        break
      case 1:
        u.hp=Math.max(1,u.hp*(1-value(c,'CurrentHealthCost',.08)))
        u._zap={start:now}
        u.mundoWStored=0
        u.mundoWUntil=now+value(c,'Duration',3)
        break
      case 2:{
        c.plan.hits=[]
        c.plan.projectiles=[]
        c.plan.effects=c.plan.effects.filter(e=>e.nativeName===c.vfx.cast)
        u.hp=Math.max(1,u.hp-value(c,'FlatHealthCost',10))
        const damage=(value(c,'BaseDamage',5)+value(c,'BonusHealthRatio',.05)*bonusHealth(u))*
          (1+Math.min(1,(1-u.hp/u.maxHp)/value(c,'MaxMissingHealthThreshold',.7))*(value(c,'MaxDamageAmp',1.4)-1))
        u._atkCd=0
        const until=now+value(c,'AttackOverrideDuration',4)
        u._empower={until,damage,count:1,ratio:0}
        const range=50*nativeToMap()
        u.range=(u.range??0)-(u._nextHit?.range??0)+range
        u._nextHit={until,range,damage:0,type:'physical'}
        break
      }
      case 3:{
        removeStance(u)
        const duration=value(c,'Duration',10)
        const count=c.rank===3?h.units.filter(t=>t.alive&&t.kind==='hero'&&u.team!==t.team&&
          (t.classicRealmId??0)===(u.classicRealmId??0)&&Math.hypot(t.x-u.x,t.y-u.y)<=1200*nativeToMap()).length:0
        const scale=1+value(c,'BonusPerNearbyChampion',.05)*count
        const bonus=(u.maxHp-u.hp)*value(c,'MissingHealthHeal',.15)*scale
        const until=now+duration
        u._stance={until,maxHp:bonus,range:0,armor:0,mr:0}
        u.maxHp+=bonus
        u.hp+=bonus
        const ratio=value(c,'MaxHealthHoT',.2)*scale/duration
        u._regen={until,perSecond:u.maxHp*ratio,ratio}
        u._speedBuffUntil=until
        u._speedBuffMult=1+value(c,'SpeedBoostAmount',.15)
        u.mundoRUntil=until
        break
      }
    }
  },
  recast(h:Host,u:Actor,slot:number){
    if(slot!==1||!u._zap)return false
    if(h.time-u._zap.start+.0001>=stat(u,1,'SecondCastLockout',.5))detonateZap(h,u)
    return true
  },
  hit(_h:Host,u:Actor,t:Actor,slot:number){
    if(slot===0&&u.alive)u.hp=Math.min(u.maxHp,u.hp+stat(u,0,'HealthCost',50)*(['hero','monster'].includes(t.kind)?1:.5))
  },
  tick(h:Host,u:Actor,dt:number){
    canister(h,u)
    tickTrauma(h,u,dt)
    if(u._stance&&h.time+1e-8>=u._stance.until){removeStance(u);u.mundoRUntil=0}
    u._mundoRegenAt??=h.time-dt+.5
    if(h.time+1e-8>=u._mundoRegenAt){
      const lv=Math.min(18,u.level??1)
      const ratio=.004+.0005*Math.min(5,lv-1)+.001*Math.min(6,Math.max(0,lv-6))+
        .0015*Math.min(3,Math.max(0,lv-12))+.002*Math.max(0,lv-15)
      u.hp=Math.min(u.maxHp,u.hp+ratio*u.maxHp/10)
      u._mundoRegenAt+=.5
    }
  }
}
