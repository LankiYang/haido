import {areaAmount} from '../systems/skill-damage.ts'
import {circle,stat,value,type Actor,type Host,type Cast} from './context.ts'
import {nativeToMap} from '../spells.ts'
import {replaceImmediate} from './fields.ts'

export type Stance={until:number;maxHp:number;armor:number;mr:number;range:number;next?:number;targets?:number}

export function removeStance(u:Actor){
  const s=u._stance
  if(!s)return
  u.maxHp-=s.maxHp
  u.hp=Math.min(u.hp,u.maxHp)
  u.armor=(u.armor??0)-s.armor
  u.mr=(u.mr??0)-s.mr
  u.range=(u.range??0)-s.range
  delete u._stance
}

export function stance(h:Host,u:Actor,c:Cast){
  replaceImmediate(c)
  const power=value(c,'InitialResistGain',40)
  removeStance(u)
  const s:Stance={until:h.time+value(c,'Duration',15),maxHp:value(c,'BonusHealth',300),
    range:value(c,'AttackRangeIncrease',50)*nativeToMap(),armor:power,mr:power,next:h.time+.5}
  u._stance=s
  u.hp+=s.maxHp
  u.maxHp+=s.maxHp
  u.armor=(u.armor??0)+s.armor
  u.mr=(u.mr??0)+s.mr
  u.range=(u.range??0)+s.range
}

export function tickStance(h:Host,u:Actor){
  const s=u._stance
  if(!s)return
  if(s.next&&s.next<=s.until&&h.time+1e-8>=s.next){
    const interval=.5
    s.next+=interval
    const ratio=stat(u,3,'AOEDamagePercent',.03)+.0001*(u.ap??0)
    for(const t of circle(h,u,u,nativeToMap()*stat(u,3,'MinAoERadius',400)))
      h.applyDamage(t,areaAmount(t,u,interval*Math.min(stat(u,3,'MaxDamageCap',240),ratio*t.maxHp),'magic'),'magic',u)
  }
  if(h.time+1e-8>=s.until)removeStance(u)
}
