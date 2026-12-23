import type {Point,Unit} from './client.ts'

export type Bar={id:number,top:Point,self:boolean,selected:boolean,enemy:boolean,rider:boolean}
type Placement=Bar&{at:Point,scale:number,named:boolean}
const priority=(b:Bar)=>b.self?4:b.selected?3:b.enemy?2:1

// Selection affects paint order and bar size, never the name's anchor.
export function placeBars(units:Bar[],width:number,height:number):Placement[]{
 const factor=height<355?.91:height>=570?1.14:1
 const limit=width<610?.68:.75
 const offset=33*Math.min(limit,.70*factor)+6
 return units.filter(b=>b.top.x>-55&&b.top.x<width+55&&b.top.y>0&&b.top.y<height+offset+50)
  .sort((a,b)=>priority(b)-priority(a)||a.id-b.id)
  .map(b=>({...b,at:{x:b.top.x,y:b.top.y-offset-(b.rider?25:0)},
   scale:Math.min(limit,(b.self?.70:b.selected?.66:.59)*factor),named:true}))
}
type Draw=(at:Point,scale:number,named:boolean)=>void
export class Plates{
 rows:Bar[]=[]
 draw=new Map<number,Draw>()
 reset(){this.rows.length=0;this.draw.clear()}
 drawName(ctx:CanvasRenderingContext2D,name:string,x:number,y:number,side:'self'|'ally'|'enemy',width:number){
  ctx.save()
  ctx.font='600 11px system-ui'
  ctx.textAlign='center'
  ctx.textBaseline='alphabetic'
  ctx.shadowColor='transparent'
  ctx.lineJoin='round'
  ctx.lineWidth=2.5
  ctx.strokeStyle='#06121f'
  ctx.strokeText(name,x,y,width)
  ctx.fillStyle=side==='ally'?'#c5edff':side==='enemy'?'#ffe1dc':'#fff'
  ctx.fillText(name,x,y,width)
  ctx.restore()
 }
 add(unit:Unit&{yuumiAttachedTo?:number},top:Point,player:Unit,selected:boolean,draw:Draw){
  this.rows.push({id:unit.id,top,self:unit.id===player.id,selected,enemy:unit.team!==player.team,rider:unit.yuumiAttachedTo!=null})
  this.draw.set(unit.id,draw)
 }
 flush(_context:CanvasRenderingContext2D,width:number,height:number){
  const layout=placeBars(this.rows,width,height)
  for(let i=layout.length-1;i>=0;i--){
   const b=layout[i]!
   this.draw.get(b.id)?.({x:Math.round(b.at.x),y:Math.round(b.at.y)},b.scale,b.named)
  }
  this.reset()
 }
}
