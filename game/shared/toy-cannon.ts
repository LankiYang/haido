export const cannon={range:1500,entry:255,cooldown:10}
type Position={team:number,x:number,y:number}
export function nearCannon(p:Position){
 return Math.hypot(p.x-(p.team?3010:190),p.y-100)<=cannon.entry
}
// Both ends of the bridge share a forward axis. Drop behind the wave,
// avoid landing on an enemy tower, and leave margin for network rounding.
export function returnPoint(p:Position,units:readonly (Position&{kind:string,alive:boolean,hidden?:boolean})[]){
 const ahead=(x:number)=>p.team?3200-x:x
 const friends=units.filter(u=>u.team===p.team&&u.alive&&u.kind==='minion')
 const towers=units.filter(u=>u.team===p.team&&u.alive&&u.kind==='tower')
 const enemy=units.filter(u=>u.team!==p.team&&u.alive&&!u.hidden&&['hero','tower','minion'].includes(u.kind))
 const safe=Math.min(Infinity,...enemy.map(u=>ahead(u.x)-(u.kind==='tower'?280:165)))
 const wave=Math.max(0,...friends.map(u=>ahead(u.x)-80))
 const fallback=Math.max(620,...towers.map(u=>ahead(u.x)+68))
 const reach=Math.sqrt(Math.max(0,(cannon.range-10)**2-p.y**2))
 const x=Math.min(ahead(p.x)+reach,safe,Math.max(fallback,wave))
 return {x:ahead(Math.max(ahead(p.x),x)),y:0}
}
