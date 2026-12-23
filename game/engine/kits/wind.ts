import {type Actor,type Host,type Cast,circle,value} from './context.ts'
import {bonusAD} from './stats.ts'
import {replaceImmediate} from './fields.ts'
import {pushShieldPart} from '../systems/persistent.ts'
import {nativeToMap,spellSpec} from '../spells.ts'
import {TOWER_RANGE} from '../layout.ts'
import {isTargetable} from '../systems/status.ts'
import type {CastForcedMove} from '../cast-api.ts'
import {spellVfx} from '../vfx.ts'

export function buildFlow(u:Actor){
  const prev=u._flowPoint
  u._flowPoint={x:u.x,y:u.y}
  if(!prev||(u.yasuoFlow??0)>=100)return
  const distance=Math.hypot(u.x-prev.x,u.y-prev.y)
  if(!distance)return
  const lv=u.level??1
  const step=(lv<7?59:lv<13?52.5:46)*nativeToMap()
  const flow=distance/step+(u._flowFraction??0)
  u.yasuoFlow=Math.min(100,(u.yasuoFlow??0)+Math.floor(flow))
  u._flowFraction=u.yasuoFlow===100?0:flow-Math.floor(flow)
}
export function shieldFromFlow(u:Actor,now:number){
  if((u.yasuoFlow??0)<100)return
  u.yasuoFlow=0
  const n=(u.level??1)-1
  const remaining=125+475*n*(.7025+.0175*n)/17
  u._windShield=now+1
  pushShieldPart(u,{key:'yasuoFlow',remaining,until:u._windShield})
}
type LiftHost=Pick<Host,'time'|'unit'>
type Displacement=Pick<CastForcedMove,'kind'|'start'|'duration'> & {holder:{$unit:number}}

// 击飞和水平击退由不同系统计时。眩晕可以比击退更久，不能用眩晕代替腾空窗口。
function liftedByEnemy(h:LiftHost,u:Actor,t:Actor){
  if(t.kind!=='hero'||!t.alive||t.team===u.team||t._swallowed||t.teemoStealth||
     (u.classicRealmId??0)!==(t.classicRealmId??0)||!isTargetable(h,t)||
     (t.hero?.$hero==='Malphite'&&t.dash&&t._dashPlan?.slot===3))return false
  if(t.airborne>0&&(t.airborneSourceId==null||h.unit(t.airborneSourceId)?.team!==t.team))return true
  const move=t.forcedMove as Displacement|null
  return !!move && (move.kind==='knockback'||move.kind==='pull'||move.kind==='knockup') &&
    move.start<=h.time && move.start+move.duration>h.time+1e-8 && h.unit(move.holder.$unit)?.team===u.team
}

export function lastBreathRange(u:Actor){
  const ranges=spellSpec('Yasuo',3)!.castRangeByRank
  return ranges[Math.max(0,(u.spellRanks?.[3]??1)-1)]??ranges[0]!
}
export function canStartBreath(h:LiftHost,u:Actor,t:Actor,range:number){
  return liftedByEnemy(h,u,t)&&Math.hypot(u.x-t.x,u.y-t.y)<=range
}

// 新客户端传鼠标落点。旧客户端可能只传目标 id，或只传 R 槽位。
export function lastBreathTarget(h:Host,u:Actor,x?:number,y?:number,id?:number){
  const range=lastBreathRange(u)
  const cursor=Number.isFinite(x)&&Number.isFinite(y)
  if(!cursor&&id!=null){
    const t=h.unit(id)
    return t&&canStartBreath(h,u,t,range)?t:undefined
  }
  let best:Actor|undefined,score=Infinity
  for(const t of h.units){
    if(!canStartBreath(h,u,t,range))continue
    const distance=Math.hypot(t.x-(cursor?x!:u.x),t.y-(cursor?y!:u.y))
    if(distance<score||(distance===score&&best&&t.id<best.id)){
      best=t
      score=distance
    }
  }
  return best
}

function breathLanding(h:Host,u:Actor,t:Actor){
  const offset=t.radius+u.radius
  const theta=Math.atan2(t.y-u.y,t.x-u.x)
  const reach=Math.hypot(t.x-u.x,t.y-u.y)+offset
  const at=(angle:number)=>h.landing(u,t.x+Math.cos(angle)*offset,t.y+Math.sin(angle)*offset,reach)
  const behind=at(theta)
  const towers=h.units.filter(v=>v.alive&&v.kind==='tower'&&v.team!==u.team&&
    Math.hypot(t.x-v.x,t.y-v.y)<=TOWER_RANGE+offset)
  const safe=(p:{x:number,y:number})=>towers.every(v=>Math.hypot(p.x-v.x,p.y-v.y)>TOWER_RANGE)
  const exact=(p:{x:number,y:number})=>Math.abs(Math.hypot(p.x-t.x,p.y-t.y)-offset)<.01
  let fallback=exact(behind)?behind:undefined
  if(fallback&&safe(fallback))return fallback
  // 先找偏离背后最少的可站立位置。不把深塔内目标的落点强行移到攻击圈外。
  for(let i=1;i<=12;i++)for(const sign of [-1,1]){
    const p=at(theta+i*sign*Math.PI/12)
    if(!exact(p))continue
    fallback??=p
    if(safe(p))return p
  }
  return fallback??behind
}
export function startLastBreath(h:Host,u:Actor,c:Cast){
  const t=h.unit(c.targetId!)!
  replaceImmediate(c)
  delete c.plan.movement
  u.yasuoStacks=0
  delete u._stormUntil
  u.yasuoFlow=100
  u._flowFraction=0
  const pos=breathLanding(h,u,t)
  h.teleport(u,pos.x,pos.y)
  const at=h.time+value(c,'RKnockupDuration',1)
  u._lastBreath={x:t.x,y:t.y,radius:value(c,'RRadius',400)*nativeToMap(),at,ids:new Set(),
    damage:value(c,'RBaseDamage',200)+1.5*bonusAD(u)}
  u._ignoreArmorUntil=h.time+value(c,'RBuffDuration',15)
  u.castUntil=at
  u.dest=u.target=null
  u.order='hold'
  suspend(h,u)
}

export function suspend(h:Host,u:Actor){
  const r=u._lastBreath
  if(!r)return
  if(h.time+1e-8<r.at){
    for(const t of circle(h,u,r,r.radius)){
      if(!liftedByEnemy(h,u,t)||r.ids.has(t.id))continue
      r.ids.add(t.id)
      if(t.forcedMove){
        t.forcedMove=null
        delete t._pin
      }
      if(t.dash)h.cancelDash(t)
      t.airborneSourceId=u.id
      t.airborne=Math.max(t.airborne,r.at-h.time)
      t.airborneTotal=Math.max(t.airborneTotal??0,t.airborne)
      t.facing=Math.atan2(u.x-t.x,u.y-t.y)
    }
    return
  }
  delete u._lastBreath
  h.addEffect({nativeName:'Yasuo_Base_R_land_tar',x:u.x,y:u.y,nativeGround:true},'Yasuo')
  h.applyPlannedHits(u,[...r.ids].map(id=>({id,damage:r.damage,damageType:'physical'})),
    'r','Yasuo',3,spellVfx('Yasuo',3).hit)
}
