import {type Actor,type Host} from './context.ts'

export function addEvil(u:Actor,amount:number){
  u._evil=(u._evil??0)+amount
  u.ap=(u.ap??0)+amount
}

export function veigarHit(h:Host,u:Actor,t:Actor,slot:number){
  if(t.kind==='hero')addEvil(u,1)
  if(slot===0)t._baleful={by:u.id,at:h.time}
}

export function darkMatterCooldown(u:Actor,base:number){
  return base*.9**Math.floor((u._evil??0)/50)
}
