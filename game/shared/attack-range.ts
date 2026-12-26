export const ATTACK_TOLERANCE=8
export const KITE_STEP=34
export const INPUT_BUFFER=.30
const MELEE_RANGE=80
export const chaseBonus=(range:number)=>range<MELEE_RANGE?80:60
export function attackReach(p:{range?:number,radius?:number},t:{radius?:number},extra=0){
 return (p.range||50)+(t.radius??12)+(p.radius??12)+ATTACK_TOLERANCE+extra
}
export function chaseReach(p:{range?:number,radius?:number},t:{radius?:number}){
 const range=p.range||50
 return range+chaseBonus(range)+(t.radius??12)+(p.radius??12)
}
export function physicalHit(damage:number,armor=0,pen=0,lethality=0){
 const resist=Math.max(0,Math.max(0,armor)*(1-Math.min(1,pen))-lethality)
 return damage*100/(100+resist)
}
