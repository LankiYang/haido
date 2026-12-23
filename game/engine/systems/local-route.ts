import {blocked,distance,type Point} from '../../shared/geometry.ts'
import type {WalkWorld} from './movement.ts'
import type {SimUnit} from '../world-types.ts'

export type Detour={goal:Point;via:Point[];last:Point}

// 英雄遇到相连的建筑碰撞圆或桥边凹角而折返时，用附近可见点做局部 A*。
// 普通直走、小兵编队和强制位移不建图。
export function localRoute(walk:WalkWorld,u:SimUnit,goal:Point):Detour|undefined{
  const d=distance(u,goal)
  if(d<1)return
  const obstacles=walk.units.filter(o=>o.alive&&
    (o.kind==='tower'||o.kind==='nexus'||o.kind==='inhibitor')&&distance(u,o)<300+o.radius+u.radius)
  const nearBuilding=obstacles.some(o=>distance(u,o)<o.radius+u.radius+8)
  const margin=u.radius+2
  const valid=(p:Point)=>walk.nav.canWalk(p.x,p.y)&&obstacles.every(o=>distance(p,o)>margin+o.radius)
  const clear=(a:Point,b:Point)=>{
    if(obstacles.some(o=>blocked(a,b,o,margin)))return false
    const n=Math.ceil(distance(a,b)/2)
    for(let i=1;i<n;i++){
      if(!walk.nav.canWalk(a.x+(b.x-a.x)*i/n,a.y+(b.y-a.y)*i/n))return false
    }
    return true
  }
  let end:Point|undefined
  for(let len=Math.min(d,280);len>0;len-=8){
    const target={x:u.x+(goal.x-u.x)*len/d,y:u.y+(goal.y-u.y)*len/d}
    if(valid(target)){end=target;break}
  }
  if(!end||clear(u,end))return
  const points:Point[]=[{x:u.x,y:u.y},end]
  if(!nearBuilding){
    // 导航格的凹角要先向侧面甚至身后走几步，不能只在正面扇区试探。
    const dx=(goal.x-u.x)/d,dy=(goal.y-u.y)/d
    for(const advance of [-32,0,44,96,172,240]){
      for(const offset of [24,-24,56,-56,104,-104,152,-152]){
        const p={x:u.x+advance*dx-offset*dy,y:u.y+advance*dy+offset*dx}
        if(valid(p))points.push(p)
      }
    }
  }
  const samples=16
  for(const o of nearBuilding?obstacles:[]){
    // 相邻采样点的连线也要完整避开碰撞圆，不能走圆的内接多边形。
    const r=(o.radius+margin+1.5)/Math.cos(Math.PI/samples)
    for(let i=0;i<samples;i++){
      const a=i*2*Math.PI/samples
      const p={x:o.x+Math.cos(a)*r*(u.team===0?1:-1),y:o.y+Math.sin(a)*r}
      if(valid(p))points.push(p)
    }
  }
  const cost=new Float64Array(points.length).fill(Infinity)
  const via=new Int16Array(points.length).fill(-1)
  const closed=new Set<number>()
  cost[0]=0
  while(true){
    let best=Infinity,index=-1
    for(let i=0;i<points.length;i++){
      if(closed.has(i))continue
      const estimate=cost[i]!+distance(points[i]!,end)
      if(estimate<best){index=i;best=estimate}
    }
    if(index<0)return
    if(index===1)break
    closed.add(index)
    const a=points[index]!
    for(let i=1;i<points.length;i++){
      if(closed.has(i))continue
      const b=points[i]!
      const total=cost[index]!+distance(a,b)
      if(total>=cost[i]!||!clear(a,b))continue
      cost[i]=total
      via[i]=index
    }
  }
  const route:Point[]=[]
  for(let i=1;i>0;i=via[i]!)route.unshift(points[i]!)
  return {goal:{x:goal.x,y:goal.y},via:route,last:{x:u.x,y:u.y}}
}
