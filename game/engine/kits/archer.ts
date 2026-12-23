import {type Host,type Actor,type Cast,value,stat,circle} from './context.ts'
import {applyControl} from '../systems/control.ts'
import {nativeToMap} from '../spells.ts'
import {bonusAD} from './stats.ts'
import type {SimProjectile} from '../systems/projectiles.ts'

export function castAshe(u:Actor,c:Cast) {
  // 侦察鹰的落点爆发由到达帧触发。
  if(c.spec.slot===2)c.plan.effects=[]
  if(c.spec.slot===1)for(const p of c.plan.projectiles)p.damage=value(c,'BaseDamage',60)+bonusAD(u)
  if(c.spec.slot===3)for(const p of c.plan.projectiles){
    const v=(c.spec.resource?.mMissileSpec as {movementComponent?:{
      mInitialSpeed:number,mMaxSpeed:number,mAcceleration:number}}|undefined)?.movementComponent
    if(!v)continue
    p.speed=v.mInitialSpeed*nativeToMap()
    p.acceleration={rate:v.mAcceleration*nativeToMap(),cap:v.mMaxSpeed*nativeToMap()}
  }
  if(c.spec.slot!==0) return
  u.asheFocus=0
  u.asheQ=value(c,'BuffDuration',6)
  u._focusDamage=value(c,'DamagePerStrike',1.1)
  u._atkCd=0
  c.plan.hits=[]
  c.plan.effects=c.plan.effects.filter(e=>e.nativeName!==c.vfx.hit)
}

export function frost(now:number,u:Actor,t:Actor,critical:boolean){
  if(!['hero','minion','clone','monster'].includes(t.kind))return
  t.asheFrost=2
  const normal=.2+.1*Math.min(17,Math.max(0,(u.level??1)-1))/17
  applyControl(now,u.id,t,{kind:'slow',duration:2,percent:normal})
  // 强减速只在第一秒衰退。短时片段到期后让位给普通冰霜或其他更强减速。
  if(critical)for(let i=0;i<10;i++)
    applyControl(now,u.id,t,{kind:'slow',duration:(i+1)/10,percent:normal*(2-i/10)})
}

export function focusAttack(now:number,u:Actor,t:Actor){
  if(u.asheQ||!u.spellRanks?.[0]||!['hero','minion','clone','monster'].includes(t.kind))return
  u.asheFocus=Math.min(stat(u,0,'MaxStacks',4),(u.asheFocus??0)+1)
  u._focusUntil=now+stat(u,0,'StackDuration',4)
}

export function arrow(h:Host,u:Actor,t:Actor,p:SimProjectile){
  const scale=nativeToMap()
  const ratio=Math.min(1,Math.hypot(t.x-p.fromX,t.y-p.fromY)/(2500*scale))
  const min=stat(u,3,'MinStunDuration',1)
  applyControl(h.time,u.id,t,{kind:'stun',duration:min+(stat(u,3,'MaxStunDuration',3.5)-min)*ratio})
  const splash=circle(h,u,t,stat(u,3,'SlowRadius',400)*scale).filter(other=>other!==t)
  frost(h.time,u,t,false)
  for(const other of splash)frost(h.time,u,other,false)
  h.applyPlannedHits(u,splash.map(other=>({id:other.id,damage:p.damage*stat(u,3,'AoECoefficient',1),damageType:'magic'})),'r','Ashe',3)
}
