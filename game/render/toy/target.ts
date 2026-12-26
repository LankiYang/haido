import type {Client,Point,Unit} from './client.ts'
import {retreatTarget} from '../../shared/geometry.ts'

export const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
export function direction(c:Pick<Client,'project'|'unproject'>,p:Point,dx:number,dy:number){
 const from=c.project(p.x,p.y)
 const to=c.unproject(from.x+dx,from.y+dy)
 const len=distance(p,to)
 return Number.isFinite(len)&&len>.001?{x:(to.x-p.x)/len,y:(to.y-p.y)/len}:{x:1,y:0}
}
export const projectAlong=(p:Point,axis:Point,r:number)=>({x:p.x+axis.x*r,y:p.y+axis.y*r})
// A long stick order can point beyond the parapet while the player is still
// on the paving. Predict the same reachable edge as the simulation, rather
// than snapping the client to an unrelated cell on a nearby ledge.
export function stickTarget(p:Point,axis:Point,reach:number,nav?:{canWalk(x:number,y:number):boolean}){
 const goal=projectAlong(p,axis,reach)
 if(!nav||nav.canWalk(goal.x,goal.y))return goal
 const walk=(x:number,y:number)=>nav.canWalk(x,y)
 const clipped=retreatTarget(p,goal,walk)??p
 if(distance(p,clipped)>=10||Math.abs(axis.x)<.2)return clipped
 // At the rail, keep the component along the bridge. A perpendicular push
 // holds the edge instead of sending a fresh sideways correction each tick.
 const along={x:p.x+Math.sign(axis.x)*30,y:p.y}
 const slide=walk(along.x,along.y)?along:retreatTarget(p,along,walk)
 return slide&&distance(p,slide)>distance(p,clipped)?slide:clipped
}
const forts=new Set(['tower','nexus','inhibitor'])
export type Priority='auto'|'lane'|'tower'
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
export function facingAxis(p:{facing?:number}):Point{
 const facing=p.facing??0
 return {x:Math.sin(facing),y:Math.cos(facing)}
}
export function inFountain(p:{team:number,x:number}){
 return p.team===1?p.x>=2720:p.x<=480
}
export function resolveUnit(g:{units:Unit[]},ref:unknown):Unit|undefined{
 if(ref==null)return
 if(typeof ref==='object'){
  const row=ref as {id?:number,$unit?:number}
  const id=row.id??row.$unit
  if(typeof id==='number')return g.units.find(u=>u.id===id)
  if('alive' in (ref as Unit))return ref as Unit
 }
 if(typeof ref==='number')return g.units.find(u=>u.id===ref)
}
export function liveTarget(g:{player:{target?:unknown},units:Unit[],time?:number}):Unit|undefined{
 const unit=resolveUnit(g,g.player.target)
 if(!unit?.alive||unit.hidden||unit.hp<=0)return
 return unit
}
const UTILITY=new Set([
 'Garen.0','Garen.1','Garen.2',
 'XinZhao.0','XinZhao.2','XinZhao.3',
 'Jax.0','Jax.1','Jax.2','Jax.3',
 'Nasus.0','Nasus.3',
 'Yasuo.2',
 'MasterYi.0','MasterYi.1','MasterYi.2','MasterYi.3',
 'Ahri.1','Ahri.3',
 'Ekko.2','Ekko.3',
 'Ryze.3',
 'Karthus.2',
 'Lux.1',
 'Ashe.0',
 'Vayne.0','Vayne.1','Vayne.3',
 'Tristana.0','Tristana.1',
 'Teemo.1','Teemo.2',
 'Malphite.1','Malphite.2','Malphite.3',
 'DrMundo.1','DrMundo.2','DrMundo.3',
 'Alistar.0','Alistar.1','Alistar.2','Alistar.3',
 'Yuumi.1','Yuumi.2',
])
export function utilityCast(c:Client,index:number){
 if(index>=4)return true
 const type=c.skillType(index)
 if(type.startsWith('Self'))return true
 return UTILITY.has(c.game.player.hero.id+'.'+index)
}
export function nearbyEnemy(c:Client,reach=420){
 const p=c.game.player
 return c.game.units.some(t=>t!==p&&t.id!==p.id&&t.alive&&!t.hidden&&t.hp>0&&t.team!==p.team
  &&(t.kind==='hero'||t.kind==='minion'||forts.has(t.kind))&&c.game.canHit(t)&&distance(p,t)<=reach+(t.radius||0))
}
export function emptyCastBlocked(c:Client,index:number,dragged:boolean,target?:Unit){
 if(dragged||target||utilityCast(c,index))return false
 return inFountain(c.game.player)||!nearbyEnemy(c)
}
export function pick(c:Client,slot:number|null,axis?:Point,mode:Priority='auto',inReachOnly=false,stepIn=0){
 const g=c.game,p=g.player
 const unit=slot!==null&&c.skillType(slot)==='Unit'
 const locked=c.selected
 let best:Unit|undefined,weight=Infinity
 const range=slot===null?p.range||50:Math.min(470,c.range(slot)||180)
 const extra=inReachOnly?stepIn:0
 const scope=slot===null
  ?(inReachOnly?range+ATTACK_TOLERANCE+stepIn:range+chaseBonus(range))
  :Math.max(300,range+100)
 for(const t of g.units){
  if(t===p||p.id===t.id||!t.alive||t.hidden||t.hp<=0)continue
  const hero=t.kind==='hero',fort=forts.has(t.kind)
  if(!hero&&!fort&&t.kind!=='minion')continue
  if(unit){
   if(p.hero.id==='Yasuo'&&slot===3&&!p.windTargets?.includes(t.id))continue
   if(!c.input.canTarget(t,slot!))continue
  }else if(t.team===p.team||!g.canHit(t)||slot!==null&&fort)continue
  if(mode==='tower'&&!fort||mode==='lane'&&t.kind!=='minion')continue
  const d=distance(p,t)
  if(d>scope+(t.radius||0))continue
  const dot=axis?((t.x-p.x)*axis.x+(t.y-p.y)*axis.y)/(d||1):1
  if(dot<.68)continue
  const reachable=unit?c.input.inTargetRange(g,slot!,t):d<attackReach(p,t,extra)
  if(inReachOnly&&!reachable)continue
  // Lane/tower buttons are temporary priorities. A unit picked while
  // using one of them must not pin the attack key or a later aimed spell.
  const favor=hero&&locked?.id===t.id&&!axis&&mode==='auto'&&(slot!==null||reachable)
  const inRangeHero=(mode==='auto'||slot!==null)&&hero&&reachable
  const execute=mode==='lane'&&t.hp<=Math.max(36,(p.damage??58)*1.08)
  const priority=d+(reachable?0:175)+(inRangeHero?-500:0)+(t.team===p.team&&p.hero.id!=='Yuumi'?140:0)
    +(mode==='lane'?(execute?-800:0)+t.hp*.35:0)+(1-dot)*1450-(favor?430:0)
    +(slot!==null&&hero?t.hp*.08:0)
  if(priority<weight){weight=priority;best=t}
 }
 return best
}
export function aimed(c:Client,index:number,delta:Point,scale:number,limit=52,fallback?:Point){
 const g=c.game,p=g.player
 const dragged=Math.hypot(delta.x,delta.y)/scale
 const axis=dragged>7?direction(c,p,delta.x,delta.y):undefined
 const type=c.skillType(index)
 // Attached Yuumi's W is an instant cast. A tap dismounts, while dragging
 // towards a nearby ally feeds the game's existing anchor selection.
 if(index===1&&p.hero.id==='Yuumi'&&p.yuumiAttachedTo!=null&&axis){
  let best=.9,next:Unit|undefined
  for(const u of g.units){
   if(u.kind!=='hero'||u.id===p.id||u.id===p.yuumiAttachedTo||u.team!==p.team||!u.alive||u.hidden)continue
   const d=distance(p,u)
   if(!d||d>(c.range(1)||148)+(u.radius??0)+(p.radius??0))continue
   const dot=((u.x-p.x)*axis.x+(u.y-p.y)*axis.y)/d
   if(dot>best){best=dot;next=u}
  }
  return {point:next??projectAlong(p,axis,68),target:next,self:true}
 }
 const self=type.startsWith('Self')||index===5||index===2&&p.hero.id==='Lux'&&!!p.luxZone
 if(self)return {point:p,target:undefined,self:true}
 const targeted=type==='Unit'
 const target=targeted||!axis&&index!==4?pick(c,index,axis):undefined
 const range=Math.max(1,Math.min(c.range(index)||170,770))
 const fraction=axis?Math.min(1,dragged/limit):1
 const heading=axis??fallback??facingAxis(p)
 let point=projectAlong(p,heading,range*fraction)
 if(target)point={x:target.x,y:target.y}
 return {point,target,self:false}
}
