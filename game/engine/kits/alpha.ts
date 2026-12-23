import {type Actor,type Host,type Cast,enemy,circle,value,stat} from './context.ts'
import {critMultiplier,rollCritical} from './stats.ts'
import {nativeToMap} from '../spells.ts'
import {spellVfx} from '../vfx.ts'
import {replaceImmediate} from './fields.ts'
import {alphaDirection,type Point} from '../../shared/skill-motion.ts'

type Mark={damage:number,critical:boolean}
export type Alpha={start:number,at:number,count:number,ids:number[],index:number,base:number,ratio:number,
  marks:Map<number,Mark>,extra:number,onHit:number,exit?:Point,resume:boolean,origin:Point,
  exitRadius:number,followRange:number}
const interval=.231
const recovery=.165

function valid(h:Host,u:Actor,t:Actor|undefined):t is Actor{
  return !!t&&enemy(h,u,t)&&!t.teemoStealth
}
function next(h:Host,u:Actor,ids:number[]){
  const last=h.unit(ids[ids.length-1]!)
  if(!last)return ids[0]!
  const distance=(t:Actor)=>Math.hypot(t.x-last.x,t.y-last.y)
  const neighbors=circle(h,u,last,600*nativeToMap()).filter(t=>!t.teemoStealth)
    .sort((a,b)=>distance(a)-distance(b)||a.id-b.id)
  return neighbors.find(t=>!ids.includes(t.id))?.id??
    (valid(h,u,h.unit(ids[0]!))?ids[0]!:neighbors[0]?.id??ids[0]!)
}

export function startAlpha(h:Host,u:Actor,c:Cast){
  const count=value(c,'AlphaStrikeBounces',4)
  const ids=[c.targetId!]
  while(ids.length<count)ids.push(next(h,u,ids))
  const at=h.time+count*interval
  u._alpha={start:h.time,at,count,index:0,ids,extra:value(c,'SubsequentHitMultiplier',.25),
    origin:{x:u.x,y:u.y},exitRadius:75*nativeToMap(),followRange:2000*nativeToMap(),resume:true,
    marks:new Map(),onHit:value(c,'BaseOnHitMultiplier',.75),
    base:value(c,'BaseDamage',20),ratio:value(c,'AttackDamageRatio',.7)}
  u.yiUntargetableUntil=at
  u.castUntil=at+recovery
  u.dest=u.target=null
  u.order='hold'
  delete u._attackPath
  delete c.plan.movement
  replaceImmediate(c)
}

function strike(h:Host,u:Actor,a:Alpha,id:number,mark:Mark,mod:number){
  const t=h.unit(id)
  if(!t||!enemy(h,u,t))return
  h.applyPlannedHits(u,[{id,damage:mark.damage*mod,critical:mark.critical,damageType:'physical'}],
    'q','MasterYi',0,spellVfx('MasterYi',0).hit)
  if((u.yiEUntil??0)>h.time){
    // 闪避阻挡附带的无极剑道伤害，Q 自身仍生效。
    if(!t._counter)h.applyDamage(t,(u._wuju??0)*a.onHit*mod,'true',u)
    u.yiEUntil=h.time+stat(u,2,'Duration',5)
  }
  if((u.yiRUntil??0)>h.time){
    u.yiRUntil=Math.max(u.yiRUntil!,h.time+stat(u,3,'RDuration',7))
    u._speedBuffUntil=u.yiRUntil
    if(u._haste)u._haste.until=u.yiRUntil
  }
}

function finish(h:Host,u:Actor,a:Alpha,cancelled:boolean){
  delete u._alpha
  delete u.yiUntargetableUntil
  if(cancelled)u.castUntil=h.time+recovery
  const t=h.unit(a.ids[0]!)
  if(!cancelled&&valid(h,u,t)&&Math.hypot(t.x-a.origin.x,t.y-a.origin.y)<=a.followRange){
    const dir=a.exit??alphaDirection(t,a.origin)??{x:1,y:0}
    const x=t.x+dir.x*a.exitRadius,y=t.y+dir.y*a.exitRadius
    const pos=h.landing(u,x,y,Math.hypot(x-u.x,y-u.y))
    h.teleport(u,pos.x,pos.y)
    if(t.kind==='hero'&&a.resume&&u.order==='hold'){
      u.target={$unit:t.id}
      u.order='attack'
    }
  }else if(u.x!==a.origin.x||u.y!==a.origin.y)h.teleport(u,a.origin.x,a.origin.y)
  h.addEffect({nativeName:'MasterYi_Base_Q_End',x:u.x,y:u.y,follow:{$unit:u.id}},'MasterYi')
  if(!cancelled)for(const [id,mark] of a.marks)strike(h,u,a,id,mark,1)
}

export function tickAlpha(h:Host,u:Actor,a:Alpha){
  const primary=h.unit(a.ids[0]!)
  // 孤立目标消失时提前现身，不能在其恢复可选中后补算旧刀。
  if(primary?.alive&&!enemy(h,u,primary)&&!circle(h,u,primary,600*nativeToMap()).some(t=>!t.teemoStealth)){
    finish(h,u,a,true)
    return
  }
  while(a.index<a.count&&h.time+1e-8>=a.start+(a.index+1)*interval){
    const i=a.index++
    const id=a.ids[i]!
    if(valid(h,u,h.unit(id))){
      // 首枚标记现身才结算，但攻击力与暴击在落标时已经确定。
      const critical=rollCritical(u)
      const mark={critical,damage:(a.base+a.ratio*(u.damage??0))*(critical?critMultiplier(u):1)}
      if(a.marks.has(id))strike(h,u,a,id,mark,a.extra)
      else a.marks.set(id,mark)
    }
    if(a.index<a.count)a.ids[a.index]=next(h,u,a.ids.slice(0,a.index))
  }
  if(a.index>=a.count)finish(h,u,a,false)
}

