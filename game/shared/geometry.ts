export type Point = { x:number, y:number }
export const distance = (a:Point,b:Point) => Math.hypot(b.x-a.x,b.y-a.y)

export function direction(a:Point,b:Point): Point | undefined {
  const d = distance(a,b)
  if (!Number.isFinite(d) || d < 1e-8) return
  return {x:(b.x-a.x)/d,y:(b.y-a.y)/d}
}

export function advance(a:Point, dir:Point, length:number):Point {
  return {x:a.x+dir.x*length,y:a.y+dir.y*length}
}

// Walk back from a blocked target. Never step behind the starting point,
// even when the order has a fractional length or starts against a wall.
export function retreatTarget(from:Point,to:Point,walk:(x:number,y:number)=>boolean){
  const len=distance(from,to)
  if(!Number.isFinite(len))return
  for(let step=1;step<len;step++){
    const t=step/len
    const x=to.x+(from.x-to.x)*t,y=to.y+(from.y-to.y)*t
    if(walk(x,y))return {x,y}
  }
  if(walk(from.x,from.y))return {x:from.x,y:from.y}
}

// 返回沿单位方向到首次接触点的距离，含起点重叠和相切。
export function contact(a:Point, dir:Point, length:number, center:Point, radius:number) {
  const x=center.x-a.x, y=center.y-a.y
  const along=x*dir.x+y*dir.y
  const delta=radius**2-(x*dir.y-y*dir.x)**2
  if (delta<0) return
  const half=Math.sqrt(delta)
  if (along+half<0 || along-half>length) return
  return Math.max(0,along-half)
}

export type Disc = Point & {radius:number}

// 检查移动圆扫过的整段路径，允许相切。起点已重合时只允许向外脱离。
export function blocked(from:Point,to:Point,obstacle:Disc,radius:number) {
  const x=obstacle.x-from.x, y=obstacle.y-from.y
  const dx=to.x-from.x, dy=to.y-from.y
  const dot=x*dx+y*dy
  if (dot<=0) return false
  const t=Math.min(1,dot/(dx*dx+dy*dy))
  return (x-t*dx)**2+(y-t*dy)**2 < (radius+obstacle.radius)**2-1e-8
}
