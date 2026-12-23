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
export function pick(c:Client,slot:number|null,axis?:Point,mode:Priority='auto',inReachOnly=false){
 const g=c.game,p=g.player
 const unit=slot!==null&&c.skillType(slot)==='Unit'
 const locked=c.selected
 let best:Unit|undefined,weight=Infinity
 const range=slot===null?p.range||50:Math.min(470,c.range(slot)||180)
 const scope=slot===null?Math.max(range+105,245):Math.max(300,range+100)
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
  const reachable=unit?c.input.inTargetRange(g,slot!,t):d<range+(t.radius??12)+(p.radius??12)
  if(inReachOnly&&!reachable)continue
  // Lane/tower buttons are temporary priorities. A unit picked while
  // using one of them must not pin the attack key or a later aimed spell.
  const favor=hero&&locked?.id===t.id&&!axis&&mode==='auto'&&(slot!==null||reachable)
  const inRangeHero=mode==='auto'&&slot===null&&hero&&reachable
  const priority=d+(reachable?0:175)+(inRangeHero?-500:hero?-74:0)+(t.team===p.team&&p.hero.id!=='Yuumi'?140:0)
    +(mode==='lane'?t.hp*.25:0)+(1-dot)*1450-(favor?430:0)
  if(priority<weight){weight=priority;best=t}
 }
 return best
}
export function aimed(c:Client,index:number,delta:Point,scale:number,limit=52){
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
 let point=projectAlong(p,axis??{x:p.team===0?1:-1,y:0},range*fraction)
 if(target)point={x:target.x,y:target.y}
 return {point,target,self:false}
}

