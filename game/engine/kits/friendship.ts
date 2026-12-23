import {type Host,type Actor,stat} from './context.ts'
import {nativeToMap} from '../spells.ts'

export function isBestFriend(u:Actor,t:Pick<Actor,'id'|'alive'>){
  if(u.yuumiAttachedTo!==t.id||!t.alive)return false
  const points=u._friendship
  return !points||(points.get(t.id)??0)>=Math.max(0,...points.values())
}

export function earnFriendship(h:Host,src:Actor,t:Actor){
  if(!src.yuumiRider||!['hero','minion'].includes(t.kind))return
  const rider=h.unit(src.yuumiRider)
  if(!rider?.alive||rider.yuumiAttachedTo!==src.id)return
  const friendship=rider._friendship??=new Map()
  friendship.set(src.id,(friendship.get(src.id)??0)+2)
}

export function healingMultiplier(h:Host,u:Actor){
  const ally=h.unit(u.yuumiAttachedTo??-1)
  return ally&&isBestFriend(u,ally)?1+stat(u,1,'HealAndShieldPower',.04):1
}

function shareHeal(h:Host,t:Actor,amount:number){
  t.hp=Math.min(t.maxHp,t.hp+amount)
  h.addEffect({nativeName:'Yuumi_Base_P_tar',x:t.x,y:t.y,follow:{$unit:t.id}},'Yuumi')
}

export function friendship(h:Host,u:Actor,via:'attack'|'q'|'chapter'){
  if(!u.alive||!u.yuumiPReady)return
  const ally=h.unit(u.yuumiAttachedTo??-1)
  if(via==='chapter'&&!ally)return
  if(via!=='attack'&&u.hp>=u.maxHp&&(!ally||ally.hp>=ally.maxHp))return
  const level=Math.max(1,Math.min(18,u.level??1))
  const amount=(20+90*(level-1)/17+.3*(u.ap??0))*healingMultiplier(h,u)
  u.yuumiPReady=false
  u._yuumiPReadyAt=h.time+Math.max(8,21-level)
  shareHeal(h,u,amount)
  if(ally)shareHeal(h,ally,amount)
  else u._shareHeal={amount,until:h.time+4}
}

export function riderHit(h:Host,u:Actor,t:Actor){
  if(!['hero','minion','clone','monster'].includes(t.kind))return
  const y=h.unit(u.yuumiRider??-1)
  if(y?.alive&&isBestFriend(y,u)){
    const amount=(stat(y,1,'BaseHealthOnHit',3)+.03*(y.ap??0))*healingMultiplier(h,y)
    u.hp=Math.min(u.maxHp,u.hp+amount)
  }
  const extra=u._bookHit
  if(extra&&extra.until>h.time){
    h.applyDamage(t,extra.amount,'magic',u)
    h.addEffect({nativeName:'Yuumi_Base_Q_Tar',x:t.x,y:t.y,follow:{$unit:t.id}},'Yuumi')
  }
}

export function detach(h:Host,u:Actor,place=true){
  const ally=h.unit(u.yuumiAttachedTo??-1)
  if(ally?.yuumiRider===u.id)ally.yuumiRider=null
  u.yuumiAttachedTo=null
  delete u._attachPlan
  delete u._guide
  if(u._chapter)u._chapter.steer=false
  u.yuumiDash=false
  u._yuumiDashUntil=0
  u.classicUntargetableUntil=0
  u.dest=null
  u.target=null
  u.order='hold'
  if(place&&ally){
    const to=h.landing(u,ally.x+18,ally.y,18)
    h.teleport(u,to.x,to.y)
  }
}

export function validAnchor(u:Actor,t?:Actor):t is Actor{
  return !!t&&t.alive&&t.id!==u.id&&t.team===u.team&&t.kind==='hero'&&t.yuumiAttachedTo==null&&
    (!t.yuumiRider||t.yuumiRider===u.id)&&(t.classicRealmId??0)===(u.classicRealmId??0)&&!t._swallowed
}

export function attach(h:Host,u:Actor,targetId?:number){
  const ally=h.unit(targetId??-1)
  if(!validAnchor(u,ally))return
  const changing=u.yuumiAttachedTo!=null
  if(changing){
    const steer=u._chapter?.steer
    detach(h,u,false)
    if(u._chapter)u._chapter.steer=!!steer
  }
  const start=h.time+(changing?0:.25)
  u._attachPlan={id:ally.id,start,from:{x:u.x,y:u.y},duration:Math.max(.04,
    Math.hypot(u.x-ally.x,u.y-ally.y)/((1100+100*(u.spellRanks?.[1]??1))*nativeToMap()))}
  u.castUntil=start
  u.yuumiDash=changing
  u.dest=u.target=null
}

export function lockAttachment(u:Actor){
  if(u.hero?.$hero!=='Yuumi'||u.yuumiAttachedTo!=null)return
  if(u.skills)u.skills[1]=Math.max(5,u.skills[1]??0)
  if(u._attachPlan){
    delete u._attachPlan
    u.yuumiDash=false
    u.castUntil=0
  }
}

export function recastAttachment(h:Host,u:Actor,targetId:number|undefined,aim:{x:number,y:number}){
  if(u.yuumiAttachedTo==null)return false
  if(h.time<(u._swapAt??0))return true
  const next=h.unit(targetId??-1)
  if(next&&next.id!==u.id&&next.id!==u.yuumiAttachedTo&&next.team===u.team){
    if(validAnchor(u,next)&&Math.hypot(next.x-u.x,next.y-u.y)<=700*nativeToMap()+next.radius+u.radius)attach(h,u,next.id)
    return true
  }
  const dx=aim.x-u.x,dy=aim.y-u.y
  const angle=Math.hypot(dx,dy)<1e-6?Math.PI/2-(u.facing??0):Math.atan2(dy,dx)
  detach(h,u,false)
  if(u.skills)u.skills[1]=Math.max(u.skills[1]??0,.25)
  const d=250*nativeToMap()
  const to=h.landing(u,u.x+Math.cos(angle)*d,u.y+Math.sin(angle)*d,d)
  h.startMovement(u,{from:{x:u.x,y:u.y},to,trackTarget:null,mode:'dash',start:h.time,
    duration:.2,speed:d/.2,hits:[],clientKind:null,reason:'Yuumi W exit'},'w','Yuumi',1,null)
  return true
}

export function tickAttachment(h:Host,u:Actor){
  if(u._shareHeal&&u._shareHeal.until<h.time)delete u._shareHeal
  const p=u._attachPlan
  if(p){
    const dest=h.unit(p.id)
    if(!validAnchor(u,dest)||u.stun||u.airborne||u.charm||u.root||u.grounded||u.forcedMove||(u.fearUntil??0)>h.time){
      lockAttachment(u)
      return false
    }
    if(h.time<p.start)return true
    const f=Math.min(1,(h.time-p.start)/p.duration)
    u.yuumiDash=true
    h.teleport(u,p.from.x+f*(dest.x-p.from.x),p.from.y+f*(dest.y-p.from.y))
    if(f<1)return true
    delete u._attachPlan
    u.yuumiAttachedTo=dest.id
    dest.yuumiRider=u.id
    u.yuumiDash=false
    u._swapAt=h.time+.5
    const level=u.level??1
    if(u.skills)u.skills[1]=level<6?10:level<11?5:0
    if(u._shareHeal?.until&&u._shareHeal.until>=h.time)shareHeal(h,dest,u._shareHeal.amount)
    delete u._shareHeal
    h.addEffect({nativeName:'Yuumi_Base_W_Attach',x:dest.x,y:dest.y,follow:{$unit:dest.id}},'Yuumi')
  }
  if(u.yuumiAttachedTo==null)return false
  const ally=h.unit(u.yuumiAttachedTo)
  if(!validAnchor(u,ally)){detach(h,u);return false}
  h.teleport(u,ally.x,ally.y)
  u.classicUntargetableUntil=h.time+.1
  return true
}
