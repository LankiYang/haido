import {itemActions,itemKey,type ItemMark} from '../../shared/toy-items.ts'
import type {Client,Point,Unit} from './client.ts'
import {direction,distance,projectAlong} from './target.ts'
import {element,button,visible,label,toast,heroFor,tag} from './elements.ts'
import {itemIcon} from './shop.ts'

const left=(c:Client,id:string)=>Math.max(0,(c.game.player.itemEffects?.cooldowns[itemKey(id)]??0)-c.game.time)
type ItemAim={id:string,index:number,base:Point,name:string,scale:number,delta:Point,cancel:boolean}
function resolve(c:Client,a:ItemAim){
 const {id,delta}=a
 const def=itemActions[id]!,p=c.game.player
 const d=Math.hypot(delta.x,delta.y)/a.scale
 const axis=d>7?direction(c,p,delta.x,delta.y):null
 const r=def.range*c.nativeScale()
 if(def.mode==='self'||def.mode==='ring')return {point:p}
 const ally=def.mode==='ally'
 let best:Unit|undefined,weight=Infinity
 if(!axis||ally){
  for(const v of c.game.units){
   if(!v.alive||v.hidden||!['hero','minion'].includes(v.kind))continue
   if(ally&&(p.team!==v.team||v.kind!=='hero'||v===p&&id!=='3222'))continue
   if(!ally&&(p.team===v.team||!c.game.canHit(v)))continue
   const len=distance(p,v)
   if(len>r+(ally?0:(def.mode==='dash'?130:24))+(v.radius??0))continue
   const dot=axis?((v.x-p.x)*axis.x+(v.y-p.y)*axis.y)/(len||1):1
   if(dot<.68)continue
   const score=(1-dot)*1500+len+(v.kind==='minion'?200:0)+(ally?220*v.hp/v.maxHp:0)
       -(c.selected?.id===v.id&&!axis?350:0)
   if(score<weight){best=v;weight=score}
  }
 }
 if(ally)return {point:best??p,target:best}
 const length=axis&&delta.y<0?Math.min(70,Math.max(16,(a.base.y-3)*d/-delta.y)):70
 const reach=def.mode==='ground'&&axis?Math.min(1,d/length):1
 const aim=axis??(best&&distance(p,best)>0?{x:(best.x-p.x)/distance(p,best),y:(best.y-p.y)/distance(p,best)}:{x:p.team?-1:1,y:0})
 const point=def.mode==='ground'&&best?best:projectAlong(p,aim,r*reach)
 return {point}
}
export class Belt{
 readonly c:Client
 readonly dock=element('item-belt')
 key=''
 active?:ItemAim
 constructor(c:Client){this.c=c}
 reset(){
  this.active=undefined
  this.key=''
  this.dock.replaceChildren()
 }
 refresh(){
  const g=this.c.game
  const key=g.items.join(',')
  if(key!==this.key){
   this.key=key
   this.dock.replaceChildren(...g.items.flatMap((id,i)=>{
    if(!itemActions[id])return []
    const b=button('',()=>{})
    const img=itemIcon(id)
    b.title=img.alt
    b.dataset.item=id
    b.dataset.index=String(i)
    b.append(img,tag('strong'),tag('small'))
    return [b]
   }))
  }
  for(const b of this.dock.querySelectorAll('button')){
   const id=b.dataset.item!,cd=left(this.c,id)
   const count=b.querySelector('small')!,clock=b.querySelector('strong')!
   const value=cd>.01?(cd>=1?Math.ceil(cd).toString():cd.toFixed(1)):''
   if(clock.textContent!==value)clock.textContent=value
   const stack=id==='2003'?String(g.itemStacks?.[id]??1):''
   if(count.textContent!==stack)count.textContent=stack
   b.classList.toggle('item-down',this.active?.id===id)
   b.setAttribute('aria-label',b.title+(stack?' 剩余 '+stack+' 瓶':'')+(value?' 冷却 '+value+' 秒':''))
  }
 }
 start(e:PointerEvent,scale:number){
  const b=(e.target as Element).closest<HTMLButtonElement>('button[data-item]')
  const id=b?.dataset.item
  if(!b||!id||!itemActions[id])return false
  const g=this.c.game,p=g.player
  if(!p.alive&&id!=='3107'||(p.itemStasisUntil??0)>g.time||p.cannonState)return false
  if(left(this.c,id)>.01){toast(b.title+'还需 '+Math.ceil(left(this.c,id))+' 秒');return false}
  if(id==='2003'&&p.hp>=p.maxHp){toast('生命值已满');return false}
  this.c.input.cancel()
  this.active={id,index:Number(b.dataset.index),name:b.title,base:{x:e.clientX,y:e.clientY},scale,delta:{x:0,y:0},cancel:false}
  visible('cancel-zone',true)
  visible('cast-tag',true)
  this.move(e)
  return true
 }
 move(e:PointerEvent){
  const a=this.active
  if(!a)return
  a.delta={x:e.clientX-a.base.x,y:e.clientY-a.base.y}
  const cancel=element('cancel-zone')
  const box=cancel.getBoundingClientRect()
  a.cancel=Math.hypot(e.clientX-box.x-box.width/2,e.clientY-box.y-box.height/2)<box.width*.73
  cancel.classList.toggle('inside',a.cancel)
  const {target}=resolve(this.c,a)
  const desc=itemActions[a.id]!.mode==='ally'?(target?heroFor(target.hero?.id??'')?.name??'友军':'无有效友军'):a.name
  label('cast-tag',a.cancel?'松开取消':desc)
 }
 end(e:PointerEvent,cancel:boolean){
  if(!cancel)this.move(e)
  const a=this.active
  this.active=undefined
  visible('cancel-zone',false)
  visible('cast-tag',false)
  if(!a||cancel||a.cancel||!this.c.live||this.c.game.items[a.index]!==a.id)return
  const {point,target}=resolve(this.c,a)
  if(!target&&itemActions[a.id]!.mode==='ally'){toast('附近没有可选友军');return}
  this.c.net.action({type:'useItem',index:a.index,x:point.x,y:point.y,targetId:target?.id})
 }
}

export function paintItems(ctx:CanvasRenderingContext2D,c:Client,belt?:Belt){
 const g=c.game
 if(!c.live||!g.player)return
 const now=g.time
 const project=(p:Point,h=0)=>c.project(p.x,p.y,h)
 const draw=(m:ItemMark,aim=false)=>{
  const t=Math.min(1,Math.max(0,(now-m.at)/(m.until-m.at)))
  const {x,y,r,id}=m
  const def=itemActions[id]
  if(!def)return
  const origin={x,y},target={x:m.tx,y:m.ty}
  const angle=Math.atan2(m.ty-y,m.tx-x)
  const tint=aim?'#7bf6ff':['3157','2420','3193','3190'].includes(id)?'#ffe58e':
   ['3107','3109','3050','2003','3222','2065'].includes(id)?'#88ffbc':id==='6656'?'#9adaff':'#ffc786'
  const path=(points:Point[],fill=false,alpha=1,width=1.6)=>{
   ctx.beginPath()
   for(const [i,p] of points.entries()){
    const v=project(p)
    if(!i)ctx.moveTo(v.x,v.y)
    else ctx.lineTo(v.x,v.y)
   }
   ctx.globalAlpha=alpha
   ctx.lineWidth=width
   ctx.stroke()
   if(fill){ctx.globalAlpha=alpha*.17;ctx.fill()}
  }
  const polar=(p:Point,r:number,a:number)=>({x:p.x+Math.cos(a)*r,y:p.y+Math.sin(a)*r})
  const arc=(p:Point,r:number,start=0,span=Math.PI*2)=>Array.from({length:37},(_,i)=>polar(p,r,start+span*i/36))
  ctx.save()
  ctx.shadowColor='#001320'
  ctx.shadowBlur=3
  ctx.strokeStyle=ctx.fillStyle=tint
  const fade=1-t*t
  if(id==='3107'){
   path(arc(target,r),true,fade)
   if(!aim){
    path(arc(target,r*Math.min(1,t*1.2)),false,fade,2)
    if(t>.76){
     const a=project(target),b=project(target,165)
     ctx.globalAlpha=fade
     ctx.lineWidth=10
     ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke()
    }
   }
  }else if(id==='6656'){
   const tip=arc(origin,r*(aim?1:Math.min(1,t*4)),angle-.54,1.08)
   path([origin,...tip,origin],true,fade)
   path([origin,tip[18]!],false,fade,3)
  }else if(def.mode==='dash'||def.mode==='ally'){
   path([origin,target],false,fade,2)
   path(arc(target,12),true,fade)
   const lock=g.units.find(u=>u.id===m.targetId)
   if(!aim&&def.mode==='dash'){
    for(let i=-2;i<=2;i++){
     if(lock&&Math.abs(i)>1)continue
     const end=lock??polar(target,r,angle+i*.33)
     const u=Math.min(1,Math.max(0,t*2.6-Math.abs(i)*.15))
     const pos=(k:number)=>({x:target.x+(end.x-target.x)*k,y:target.y+(end.y-target.y)*k})
     path([pos(Math.max(0,u-.28)),pos(u)],false,fade,3)
    }
   }
  }else if(id==='3157'||id==='2420'){
   path(arc(origin,18),true,.88,2)
   const a=project(origin),b=project(origin,34)
   ctx.beginPath()
   ctx.moveTo(a.x-9,a.y);ctx.lineTo(a.x+9,a.y);ctx.lineTo(b.x-9,b.y);ctx.lineTo(b.x+9,b.y);ctx.closePath()
   ctx.globalAlpha=.75;ctx.stroke();ctx.globalAlpha=.26;ctx.fill()
  }else{
   const size=(r||20)*(aim?1:Math.min(1,.24+t*1.65))
   path(arc(origin,size),true,fade)
   if(!aim)path(arc(origin,size*.92,t*7,2.3),false,fade,3)
  }
  ctx.restore()
 }
 for(const u of g.units)if(!u.hidden&&u.iceItems)for(const m of u.iceItems)draw(m)
 const a=belt?.active
 if(a&&!a.cancel){
  const {point,target}=resolve(c,a)
  const def=itemActions[a.id]!
  draw({id:a.id,at:now,x:g.player.x,y:g.player.y,tx:point.x,ty:point.y,
   until:now+1,r:(def.radius??def.range)*c.nativeScale(),targetId:target?.id},true)
 }
}
