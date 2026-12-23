import type {Session} from '../session.ts'
import type {SimUnit} from '../world-types.ts'
import {nativeToMap} from '../spells.ts'
import {applyControl} from '../systems/control.ts'
import {isTargetable,updateShields} from '../systems/status.ts'
import {pushShieldPart,type ShieldPart} from '../systems/persistent.ts'
import {itemActions,itemKey,type ItemMark} from '../../shared/toy-items.ts'

type Point={x:number,y:number}
type Pulse={t:number,task:()=>void}
type Shield={target:SimUnit,key:string,rate:number}
type Pact={source:SimUnit,ally:SimUnit,id:string,hit:Map<number,number>}
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
const valid=(u:SimUnit,time:number)=>u.alive&&!u._swallowed&&!u._invulnerable&&isTargetable({time},u)
const restore=(u:SimUnit,hp:number)=>{if(u.alive)u.hp=Math.min(u.maxHp,u.hp+hp)}
function cleanse(u:SimUnit){
 u.stun=u.slow=u.root=u.silence=u.charm=u.slowPercent=0
 u.fearUntil=0
 delete u._slows
 delete u._charmSource
 delete u._fearSource
}
function speed(u:SimUnit,until:number,mult:number){
 u._speedBuffUntil=until
 u._speedBuffMult=mult
}
const at=(p:Point)=>({x:p.x,y:p.y})
function flash(u:SimUnit,id:string,now:number,from:Point,to:Point,r:number,duration=.58,targetId?:number){
 const mark:ItemMark={id,at:now,...at(from),tx:to.x,ty:to.y,until:now+duration,r,targetId}
 const marks=(u.iceItems??=[]) as ItemMark[]
 marks.push(mark)
}

// Local rules. Combat still goes through the same hit queue, shields,
// navigation and control timers as normal attacks and spells.
export class Equipment {
 private world:Session
 private tasks:Pulse[]=[]
 private recovering=new Map<SimUnit,number>()
 private stasis=new Map<SimUnit,number>()
 private shields:Shield[]=[]
 private overdrive=new Map<SimUnit,number>()
 private links:Pact[]=[]
 constructor(world:Session){this.world=world}
 frozen(u?:SimUnit){return !!u&&this.stasis.has(u)}
 private later(seconds:number,task:()=>void){this.tasks.push({t:this.world.time+seconds,task})}
 private enemies(u:SimUnit,p:Point,r:number){
  return this.world.units.filter(v=>v.team!==u.team&&['hero','minion','clone'].includes(v.kind)
   &&valid(v,this.world.time)&&dist(p,v)<=r+v.radius)
 }
 private protect(u:SimUnit,key:string,value:number,duration:number){
  pushShieldPart(u,{key,remaining:value,until:this.world.time+duration})
  this.shields=this.shields.filter(v=>v.key!==key||v.target!==u)
  this.shields.push({target:u,key,rate:value/duration})
 }
 private link(u:SimUnit,v:SimUnit,id:string){
  this.links=this.links.filter(x=>x.id!==id||x.source!==u&&x.ally!==v)
  this.links.push({source:u,ally:v,id,hit:new Map()})
 }
 private active(x:Pact){
  return x.source.alive&&x.ally.alive&&x.source.inventoryItems?.includes(x.id)
 }
 redirect(target:SimUnit,src:SimUnit|undefined,amount:number,extra:(t:SimUnit,n:number,magic:boolean)=>void){
  if(target.kind!=='hero'||!src||!target.alive||target._invulnerable)return amount
  const now=this.world.time
  for(const pact of this.links){
   const {source,ally,id,hit}=pact
   if(!this.active(pact)||source.team===target.team&&source.team===src.team)continue
   if(id==='3109'&&dist(source,ally)<=1250*nativeToMap()){
    if(target===ally&&source.hp>source.maxHp*.25&&!source._invulnerable){
     extra(source,amount*.1,false)
     amount*=.9
    }
    if(src===ally)restore(source,Math.min(target.hp,amount)*.1)
   }
   if(id==='3050'&&src===ally&&target._pinnedBy?.id===source.id&&now-target._pinnedBy.at<=4&&(hit.get(target.id)??0)<=now){
    hit.set(target.id,now+.5)
    extra(target,20+2*(source.level??3)+.15*(source.ap??0),true)
   }
  }
  return amount
 }
 use(peer:number,index:number,x?:number,y?:number,targetId?:number){
  const w=this.world,now=w.time,slot=w.players.get(peer),u=w.heroOf(peer)
  if(!u||!slot||!Number.isInteger(index)||index<0||index>=6||w.winner!==null)return false
  const id=slot.items[index],def=id&&itemActions[id]
  if(!id||!def||!u.itemEffects||this.frozen(u)||u.cannonState||u._alpha||u._swallowed||u._rewind)return false
  const key=itemKey(id),cd=u.itemEffects.cooldowns
  if((cd[key]??0)>now+1e-7||(!u.alive&&id!=='3107'))return false
  const mercury=key==='3140'
  if((u.stun||u.airborne||u.charm||(u.fearUntil??0)>now)&&u.alive&&!mercury)return false
  const scale=nativeToMap(),range=def.range*scale,r=(def.radius??def.range)*scale
  const level=u.level??3,ap=u.ap??0,ad=u.damage??0
  const from=at(u)
  let point=at(u),duration=.58,attach:number|undefined
  const allies=w.units.filter(v=>v.kind==='hero'&&v.team===u.team&&v.alive&&dist(u,v)<=range+v.radius)
  const foes=()=>this.enemies(u,point,r)
  const slow=(v:SimUnit,duration:number,percent:number)=>applyControl(now,u.id,v,{kind:'slow',duration,percent})
  if(def.mode==='ally'){
   const v=allies.find(t=>t.id===targetId&&(id==='3222'||t.id!==u.id))
   if(!v)return false
   point=at(v)
   attach=v.id
   if(id==='3222'){cleanse(v);restore(v,100+level*8)}
   else this.link(u,v,id)
  }else if(def.mode==='ground'||def.mode==='cone'||def.mode==='dash'){
   if(x==null||y==null||!Number.isFinite(x)||!Number.isFinite(y))return false
   const len=Math.hypot(x-u.x,y-u.y)
   if(!len&&def.mode!=='ground'||!Number.isFinite(len))return false
   const dx=(x-u.x)/(len||1),dy=(y-u.y)/(len||1)
   const along=(s:number)=>({x:from.x+dx*s,y:from.y+dy*s})
   point=along(Math.min(len,range))
   if(id==='3107'){
    duration=3
    this.later(2.5,()=>{
     for(const v of w.units){
      if(v.kind!=='hero'||!v.alive||dist(point,v)>r+v.radius)continue
      if(v.team===u.team)restore(v,130+level*13)
      else if(valid(v,w.time))w.applyDamage(v,v.maxHp*.1,'true',u)
     }
    })
   }else if(id==='6656'){
    point=along(range)
    for(const v of this.enemies(u,u,range)){
     const front=(v.x-u.x)*dx+(v.y-u.y)*dy
     const side=Math.abs((v.x-u.x)*dy-(v.y-u.y)*dx)
     if(front<0||side>front*.6+v.radius)continue
     w.applyDamage(v,100+.35*ap,'magic',u)
     if(side<=scale*65+v.radius)applyControl(now,u.id,v,{kind:'root',duration:1.5})
     else slow(v,1.5,.65)
    }
   }else{
    if(u.root||u.grounded||u.dash||u.forcedMove||u.yuumiAttachedTo!=null)return false
    // Trace the full path, including narrow walls. Never jump to a valid
    // endpoint on the other side of an impassable tile.
    let last=0
    const n=Math.ceil(range/2)
    for(let i=1;i<=n;i++){
     const s=range*i/n,p=along(s)
     if(!w.nav.canWalk(p.x,p.y)||w.units.some(v=>v.alive&&['tower','inhibitor','nexus'].includes(v.kind)&&dist(v,p)<v.radius+u.radius))break
     last=s
    }
    if(last<1)return false
    w.stop(peer,true)
    point=along(last)
    u.x=u.netX=point.x
    u.y=u.netY=point.y
    u.facing=Math.atan2(dx,dy)
    if(id==='3152'){
     speed(u,now+1.5,1.3)
     this.later(.15,()=>{
      for(const v of foes()){
       if((v.x-point.x)*dx+(v.y-point.y)*dy>=.68*dist(point,v)-v.radius)w.applyDamage(v,125+.2*ap,'magic',u)
      }
     })
    }else{
     const v=foes().sort((a,b)=>Number(b.kind==='hero')-Number(a.kind==='hero')||a.hp/a.maxHp-b.hp/b.maxHp)[0]
     if(v){
      attach=v.id
      const dmg=(90+ad*.6)*(1+Math.min(.5,(1-v.hp/v.maxHp)*.67))/3
      for(const delay of [.12,.2,.28])this.later(delay,()=>{if(valid(v,w.time))w.applyDamage(v,dmg,'physical',u)})
     }
    }
   }
  }else if(id==='2003'){
   if(u.hp>=u.maxHp||this.recovering.has(u))return false
   if((slot.itemStacks[id]??1)>1)slot.itemStacks[id]!--
   else{
    delete slot.itemStacks[id]
    slot.items.splice(index,1)
    u.inventoryItems=slot.items.slice()
   }
   u.potionTime=15
   this.recovering.set(u,15)
  }else if(id==='2420'||id==='3157'){
   if(u.dash||u.forcedMove||u._invulnerable||u.yuumiAttachedTo!=null)return false
   if(id==='2420'){
    slot.items[index]='2421'
    u.inventoryItems=slot.items.slice()
   }
   w.stop(peer,true)
   duration=2.5
   const end=now+duration
   u._invulnerable=true
   u.itemStasisUntil=end
   u.classicUntargetableUntil=Math.max(u.classicUntargetableUntil??0,end)
   u.castUntil=Math.max(u.castUntil??0,end)
   this.stasis.set(u,end)
  }else if(mercury){
   cleanse(u)
   if(id==='3139')speed(u,now+1.5,1.5)
   if(id==='6035')u._tenacity={until:now+3,amount:.5}
  }else if(id==='3142')speed(u,now+6,1.25)
  else if(id==='6664'){speed(u,now+4,1.4);this.overdrive.set(u,now+4)}
  else if(id==='2065'){for(const v of allies)speed(v,now+4,1.3)}
  else if(id==='3190'){for(const v of allies)this.protect(v,id,170+10*level,3)}
  else if(id==='3193')this.protect(u,id,u.maxHp*.3,2.5)
  else if(id==='3143'){for(const v of foes())slow(v,2,.55)}
  else if(['6029','6630','6631','6698'].includes(id)){
   const ratio=id==='6029'?.75:id==='6698'?.8:1
   for(const v of foes()){
    w.applyDamage(v,ad*ratio,'physical',u)
    if(id==='6631')slow(v,3,.4)
    if(id==='6630'&&v.kind==='hero')restore(u,ad*.2+(u.maxHp-u.hp)*.08)
   }
  }else return false
  // Consumables and effects must not be undoable via the shop.
  slot.shopHistory.length=0
  if(def.cd)cd[key]=cd[id]=now+def.cd
  flash(u,id,now,from,point,r,duration,attach)
  return true
 }
 tick(dt:number){
  const w=this.world,now=w.time
  for(const u of w.units){
   if(!u.iceItems)continue
   const marks=u.iceItems as ItemMark[]
   if(marks.some(m=>m.until<=now))u.iceItems=marks.filter(m=>m.until>now)
   if(!(u.iceItems as ItemMark[]).length)delete u.iceItems
  }
  for(const [u,n] of this.recovering){
   const left=u.alive?Math.max(0,n-dt):0
   if(u.alive)restore(u,8*(n-left))
   u.potionTime=left
   if(left>1e-7)this.recovering.set(u,left)
   else{this.recovering.delete(u);u.potionTime=0}
  }
  for(const [u,end] of this.stasis){
   if(now+1e-8<end&&u.alive)continue
   this.stasis.delete(u)
   delete u._invulnerable
   u.itemStasisUntil=0
  }
  for(const [u,end] of this.overdrive){
   const near=this.enemies(u,u,500*nativeToMap())
   if(!u.alive||now>=end||near.some(v=>v.kind==='hero'&&dist(v,u)<225*nativeToMap())){
    this.overdrive.delete(u)
    if(!u.alive)continue
    if(u._speedBuffUntil===end)u._speedBuffUntil=now
    for(const v of near)applyControl(now,u.id,v,{kind:'slow',duration:1.5,percent:.5})
    flash(u,'3143',now,u,u,500*nativeToMap())
   }
  }
  this.shields=this.shields.filter(({target,key,rate})=>{
   const parts=(target.supportState as {shieldParts:ShieldPart[]})?.shieldParts
   const part=parts?.find(s=>s.key===key)
   if(!part||!target.alive)return false
   part.remaining=Math.max(0,part.remaining-rate*dt)
   if(part.remaining<.001)part.until=now
   updateShields(target,now)
   return part.until>now
  })
  if(this.links.length)this.links=this.links.filter(x=>x.source.inventoryItems?.includes(x.id))
  if(this.tasks.length)this.tasks=this.tasks.filter(t=>{
   if(t.t>now+1e-7)return true
   t.task()
   return false
  })
 }
}
