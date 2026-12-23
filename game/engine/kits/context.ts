import type { AbilityHost, AbilityInfo } from '../systems/abilities.ts'
import type { SimUnit } from '../world-types.ts'
import type { CastPlan } from '../cast-api.ts'
import { isTargetable } from '../systems/status.ts'
import { spellSpec } from '../spells.ts'

export type Host = AbilityHost
export type Actor = SimUnit
export type Cast = AbilityInfo & {plan:CastPlan}
export function value(info:AbilityInfo,key:string,fallback:number) {
  return info.spec.resource?.DataValues?.find(d=>d.name===key)?.values?.[info.rank] ?? fallback
}
export function stat(u:Actor,slot:number,key:string,fallback:number) {
  const rank=u.spellRanks?.[slot]??1
  return spellSpec(u.hero?.$hero??'',slot)?.resource?.DataValues?.find(d=>d.name===key)?.values?.[rank] ?? fallback
}
export function enemy(h:Host,u:Actor,t:Actor){
  return t.alive && !t._swallowed && t.team!==u.team && ['hero','minion','clone'].includes(t.kind) &&
    (u.classicRealmId??0)===(t.classicRealmId??0) && isTargetable(h,t)
}
export function circle(h:Host,u:Actor,center:{x:number,y:number},r:number){
  return h.units.filter(t=>enemy(h,u,t)&&Math.hypot(t.x-center.x,t.y-center.y)<=r+t.radius)
}
