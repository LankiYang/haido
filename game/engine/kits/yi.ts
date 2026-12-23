import {type Host,type Actor,type Cast,value,stat,enemy} from './context.ts'
import {cannotAttack} from '../systems/status.ts'
import {startAlpha,tickAlpha} from './alpha.ts'
import {bonusAD,critMultiplier,rollCritical} from './stats.ts'

function charge(u:Actor,now:number){
  u._doubleStrike={count:Math.min(3,(u._doubleStrike?.count??0)+1),until:now+4}
}
function onHit(h:Host,u:Actor,t:Actor){
  if(u.skills)u.skills[0]=Math.max(0,(u.skills[0]??0)-stat(u,0,'BaseBasicAttackCDR',1))
  if((u.yiEUntil??0)>h.time)h.applyDamage(t,u._wuju??0,'true',u)
}
export function yiBasic(h:Host,u:Actor,t:Actor){
  if(!u.alive)return
  onHit(h,u,t)
  if((u._doubleStrike?.count??0)<3)return charge(u,h.time)
  delete u._doubleStrike
  u._secondSwing={at:h.time+.12,target:t.id}
  h.addEffect({nativeName:'MasterYi_Base_P_Trail_2',x:u.x,y:u.y,follow:{$unit:u.id}},'MasterYi')
}

export function stopMeditation(u:Actor,now:number){
  if(!u._meditation) return
  u._meditateLinger={until:now+stat(u,1,'DRLinger',.5),reduction:u._meditation.reduction,tower:u._meditation.tower}
  delete u._meditation
  u.yiMeditateUntil=0
  u.animUntil=now
}

export function castYi(h:Host,u:Actor,c:Cast){
  const {spec,plan}=c
  const dv=(name:string,fallback:number)=>value(c,name,fallback)
  stopMeditation(u,h.time)
  if(spec.slot===0&&c.targetId!=null)startAlpha(h,u,c)
  if(spec.slot===1){
    const interval=dv('TickFrequency',.5)
    const duration=dv('HealDuration',4)
    const heal=plan.hits.find(x=>x.id===u.id)?.heal??dv('BaseHeal',120)
    delete u._meditateLinger
    u._meditation={stackAt:h.time+1,next:h.time+interval,interval,heal:heal*interval/duration,
      reduction:dv('DamageReduction',.45),tower:dv('DamageReductionTowerMod',.5),
      early:dv('InitialExtraDR',.25),earlyUntil:h.time+dv('InitialExtraDRDuration',.5),
      drain:dv('PercentManaCostPerSecond',.06)*interval}
    u.yiMeditateUntil=h.time+duration
    u.dest=u.target=null
    u.order='hold'
    delete u._attackPath
    u._atkCd=0
    plan.hits=[]
  }
  if(spec.slot===2){
    plan.hits=[]
    plan.projectiles=[]
    u.yiEUntil=h.time+dv('Duration',5)
    u._wuju=dv('BaseDamage',20)+bonusAD(u)*dv('ADRatio',.35)
  }
  if(spec.slot===3){
    u.slow=u.slowPercent=0
    delete u._slows
    delete u._cripple
    delete u._wither
  }
}

export function tickYi(h:Host,u:Actor,dt:number){
  if(u._doubleStrike&&h.time>=u._doubleStrike.until)delete u._doubleStrike
  if(u._meditateLinger&&h.time>=u._meditateLinger.until)delete u._meditateLinger
  if(u._secondSwing&&h.time>=u._secondSwing.at){
    const t=h.unit(u._secondSwing.target)
    delete u._secondSwing
    if(t&&enemy(h,u,t)&&!t._counter&&(u._blindUntil??0)<=h.time){
      h.applyDamage(t,.5*(u.damage??0)*(rollCritical(u)?critMultiplier(u):1),'physical',u)
      onHit(h,u,t)
      h.addEffect({nativeName:'MasterYi_Base_P_tar',x:t.x,y:t.y,follow:{$unit:t.id}},'MasterYi')
    }
  }
  if(u._alpha)tickAlpha(h,u,u._alpha)
  const m=u._meditation
  if(!m) return
  if(cannotAttack(u,h.time)||u.silence) return stopMeditation(u,h.time)
  if((u.yiEUntil??0)>h.time)u.yiEUntil!+=dt
  if((u.yiRUntil??0)>h.time){
    u.yiRUntil!+=dt
    u._speedBuffUntil=u.yiRUntil
    if(u._haste)u._haste.until=u.yiRUntil!
  }
  if(h.time+1e-8>=m.stackAt){
    charge(u,h.time)
    m.stackAt++
  }
  if(h.time+1e-8>=m.next){
    const cost=m.drain*(u.maxMp??0)
    if((u.mp??0)<cost) return stopMeditation(u,h.time)
    u.mp=(u.mp??0)-cost
    u.hp=Math.min(u.maxHp,u.hp+m.heal*(2-u.hp/u.maxHp))
    m.next+=m.interval
  }
  if(h.time+1e-8>=(u.yiMeditateUntil??0)) stopMeditation(u,h.time)
}

export function yiTakedown(u:Actor,now:number) {
  if(!u.alive||u.hero?.$hero!=='MasterYi'||!u.skills||!u.spellRanks?.[3]) return
  for(let i=0;i<3;i++) u.skills[i]=(u.skills[i]??0)*(1-stat(u,3,'RCooldownRefund',.7))
  if((u.yiRUntil??0)<=now) return
  u.yiRUntil=(u.yiRUntil??now)+stat(u,3,'RKillAssistExtension',7)
  u._speedBuffUntil=u.yiRUntil
  if(u._haste) u._haste.until=u.yiRUntil
}
