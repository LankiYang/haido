import {circle,enemy,stat,type Actor,type Host} from './context.ts'
import {classicBag} from '../classic.ts'
import {rulesUnit} from '../rules-view.ts'
import {evalSpellCalculation} from '../rules/index.ts'
import {nativeToMap,spellDeps} from '../spells.ts'
import type {SimProjectile,ProjectileContext} from '../systems/projectiles.ts'
import {applyControl} from '../systems/control.ts'

export function resonance(h:Host,u:Actor,t:Actor){
  if(!enemy(h,u,t))return
  const marks=u.classicEkkoMarks??={}
  const mark=marks[t.id]
  if(mark&&mark.until>h.time&&mark.stacks===0)return
  const n=(mark&&mark.until>h.time?mark.stacks:0)+1
  marks[t.id]={stacks:n%3,until:h.time+4}
  if(n!==3)return
  const calc=(name:string)=>evalSpellCalculation(rulesUnit(u),-1,name,spellDeps())
  h.applyDamage(t,calc('ThreeHitDamage'),'magic',u)
  h.addEffect({nativeName:'Ekko_Base_P_Proc',x:t.x,y:t.y,follow:{$unit:t.id}},'Ekko')
  if(t.kind!=='hero')return
  u._speedBuffUntil=h.time+calc('SpeedDuration')
  u._speedBuffMult=1+calc('BonusMS')
  classicBag(u).speedUntil=u._speedBuffUntil
}
export function ekkoBasic(h:Host,u:Actor,t:Actor){
  resonance(h,u,t)
  if(!u.spellRanks?.[1]||t.hp>=.3*t.maxHp)return
  const raw=(t.maxHp-t.hp)*(.03+.0003*(u.ap??0))
  h.applyDamage(t,Math.min(t.kind==='minion'?150:Infinity,Math.max(15,raw)),'magic',u)
  h.addEffect({nativeName:'Ekko_Base_W_Crit_Tar',x:t.x,y:t.y,follow:{$unit:t.id}},'Ekko')
}

import {grenade} from '../live-spells.ts'

export function expandGrenade(p:SimProjectile,u:Actor,x:number,y:number){
  const travel=grenade.distance*nativeToMap()
  const duration=stat(u,0,'ExpandDuration',1.75)
  const dx=p.vx/p.speed,dy=p.vy/p.speed
  p.toX=x+dx*travel
  p.toY=y+dy*travel
  p.speed=travel/duration
  p.vx=dx*p.speed
  p.vy=dy*p.speed
  p.life=duration+.5
  p.r=grenade.startRadius*nativeToMap()
  p.expansion={age:0,duration,slow:Math.abs(stat(u,0,'SlowPercent',-.4)),radius:grenade.endRadius*nativeToMap()}
}
export function tickGrenade(ctx:ProjectileContext,p:SimProjectile,dt:number){
  const f=p.expansion!,u=ctx.unit(p.sourceId)
  if(!u)return
  f.age+=dt
  const start=grenade.startRadius*nativeToMap()
  p.r=start+(f.radius-start)*Math.min(1,f.age/f.duration)
  for(const t of ctx.units){
    if(t.team===u.team||!t.alive||!ctx.targetable(t)||!['hero','minion','clone'].includes(t.kind)||
      (t.classicRealmId??0)!==(u.classicRealmId??0)||Math.hypot(t.x-p.x,t.y-p.y)>p.r+t.radius)continue
    applyControl(ctx.time??0,u.id,t,{kind:'slow',duration:.1,percent:f.slow})
  }
}

export function tickEkko(h:Host,u:Actor){
  if(u.classicEkkoMarks)for(const [id,mark] of Object.entries(u.classicEkkoMarks)){
    if(h.time>=mark.until||!h.unit(+id)?.alive)delete u.classicEkkoMarks[+id]
  }
  const r=u._rewind
  if(!r)return
  if(h.time>=r.start&&!r.healed){
    r.healed=true
    u.hp=Math.min(u.maxHp,u.hp+r.heal)
  }
  const k=Math.min(1,Math.max(0,(h.time-r.start)/(r.end-r.start)))
  h.teleport(u,r.from.x+(r.to.x-r.from.x)*k,r.from.y+(r.to.y-r.from.y)*k)
  if(k<1)return
  delete u._rewind
  u.classicUntargetableUntil=0
  h.addEffect({nativeName:'Ekko_Base_R_Tar_Impact',x:u.x,y:u.y,nativeGround:true},'Ekko')
  const targets=circle(h,u,u,r.radius)
  h.applyPlannedHits(u,targets.map(t=>({id:t.id,damage:r.damage,damageType:'magic'})),'r','Ekko',3,'Ekko_Base_R_Tar')
}
