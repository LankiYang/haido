import {enemy,stat,value,type Actor,type Cast,type Host} from './context.ts'
import type {AbilityInfo} from '../systems/abilities.ts'
import {interrupted} from './mages.ts'
import {replaceImmediate} from './fields.ts'
import {nativeToMap} from '../spells.ts'
import {applyControl} from '../systems/control.ts'
import {pushShieldPart} from '../systems/persistent.ts'
import {areaAmount} from '../systems/skill-damage.ts'
import {friendship,healingMultiplier,isBestFriend,validAnchor} from './friendship.ts'
import {fireBook,turnToward} from './yuumi-missile.ts'

const waveFlight=1300/3000
type Wave=NonNullable<Actor['_bookWaves']>[number]

function launch(h:Host,u:Actor,r:NonNullable<Actor['_chapter']>){
  const delay=stat(u,3,'TimeBetweenWaves',.75)
  const scale=nativeToMap()
  const from={x:u.x-200*scale*r.dx,y:u.y-200*scale*r.dy}
  h.pushCombatEvent({hero:'Yuumi',source:{$unit:u.id},phase:'wave',state:'r',from,
    x:u.x+r.dx*1100*scale,y:u.y+r.dy*1100*scale,delay,flight:waveFlight})
  const waves=u._bookWaves??=[]
  waves.push({...from,dx:r.dx,dy:r.dy,start:h.time,time:0,end:r.end,hits:r.hits,touched:new Set()})
  r.next+=delay
  r.left--
}

function hitWave(h:Host,u:Actor,w:Wave,t:Actor){
  const prev=w.hits.get(t.id)??0
  if(t.team===u.team&&t.kind==='hero'){
    h.addEffect({nativeName:'Yuumi_Base_E_Heal',x:t.x,y:t.y,follow:{$unit:t.id}},'Yuumi')
    const power=isBestFriend(u,t)?1.3+.3*Math.min(17,Math.max(0,(u.level??1)-1))/17:1
    const hp=t.hp+(stat(u,3,'BaseHealPerWave',30)+.12*(u.ap??0))*healingMultiplier(h,u)*power
    if(hp>t.maxHp)pushShieldPart(t,{key:'chapter',remaining:hp-t.maxHp,until:w.end+1.5},Number.MAX_SAFE_INTEGER)
    t.hp=Math.min(t.maxHp,hp)
    friendship(h,u,'chapter')
  }else if(enemy(h,u,t)){
    h.addEffect({nativeName:'Yuumi_Base_R_tar',x:t.x,y:t.y,follow:{$unit:t.id}},'Yuumi')
    const damage=(stat(u,3,'BaseMissileDamage',75)+.25*(u.ap??0))*(prev?.25:1)
    h.applyDamage(t,areaAmount(t,u,damage,'magic'),'magic',u)
    applyControl(h.time,u.id,t,{kind:'slow',duration:1.25,percent:Math.min(.5,.1*(prev+1))})
  }else return
  w.hits.set(t.id,prev+1)
  w.touched.add(t.id)
}

// 一页只结算一次。相邻页共享受击次数，发射后各自保持原方向。
function sweep(h:Host,u:Actor,w:Wave){
  const time=Math.min(waveFlight,h.time-w.start),scale=nativeToMap()
  const near=w.time*3000*scale,far=time*3000*scale
  w.time=time
  for(const t of h.units){
    if(!t.alive||t===u||w.touched.has(t.id)||t._swallowed||
        (t.classicRealmId??0)!==(u.classicRealmId??0))continue
    const x=t.x-w.x,y=t.y-w.y,forward=x*w.dx+y*w.dy
    if(forward<near-t.radius||forward>far+t.radius||Math.abs(x*w.dy-y*w.dx)>225*scale+t.radius)continue
    hitWave(h,u,w,t)
  }
  return time<waveFlight
}

export const yuumi={
  eligible(_h:Host,u:Actor,c:AbilityInfo,t?:Actor){
    const slot=c.spec.slot
    if(u._attachPlan||(u._chapter&&(slot===0||slot===3)))return false
    if(slot===1)return !u.grounded&&(u.yuumiAttachedTo!=null||validAnchor(u,t))
    return slot===2||Math.hypot(c.aim.x-u.x,c.aim.y-u.y)>1e-6
  },
  basic(h:Host,u:Actor,t:Actor){
    if(t.kind==='hero')friendship(h,u,'attack')
  },
  cast(h:Host,u:Actor,c:Cast){
    replaceImmediate(c)
    if(c.spec.slot===0)fireBook(h,u,c)
    if(c.spec.slot===1)c.plan.effects=[]
    if(c.spec.slot===2){
      const t=h.unit(u.yuumiAttachedTo??-1)??u
      const until=h.time+value(c,'MSDuration',3)
      const shield=(value(c,'BaseShielding',65)+.4*(u.ap??0))*healingMultiplier(h,u)
      pushShieldPart(t,{key:'yuumiE',remaining:shield,until})
      t._allyHaste={until,bonus:value(c,'AttackSpeedAmount',25)/100+.0008*(u.ap??0)}
      t._allySpeed={until,bonus:value(c,'MSAmount',20)/100}
      if(t!==u&&t.maxMp){
        const mp=t.mp??0,missing=Math.min(1,Math.max(0,1-mp/t.maxMp))
        t.mp=Math.min(t.maxMp,mp+value(c,'ManaRestore',20)*(1+missing))
      }
    }
    if(c.spec.slot===3){
      const dx=c.aim.x-u.x,dy=c.aim.y-u.y,len=Math.hypot(dx,dy)
      delete u._guide
      delete u._cursor
      u._chapter={next:h.time+.45,left:value(c,'NumberOfWaves',5),dx:dx/len,dy:dy/len,
        end:h.time+3.5,steer:u.yuumiAttachedTo!=null,hits:new Map()}
    }
  },
  tick(h:Host,u:Actor,dt:number){
    const r=u._chapter
    if(r){
      if(interrupted(u,h.time)||h.time>=r.end){
        delete u._chapter
        delete u._cursor
      }else{
        if(r.steer&&u._cursor){
          const dx=u._cursor.x-u.x,dy=u._cursor.y-u.y
          if(Math.hypot(dx,dy)>1){
            const angle=turnToward(Math.atan2(r.dy,r.dx),Math.atan2(dy,dx),Math.PI*dt*5/3)
            r.dx=Math.cos(angle)
            r.dy=Math.sin(angle)
          }
        }
        if(r.left&&h.time>=r.next-1e-7)launch(h,u,r)
      }
    }
    if(u._guide&&h.time>=u._guide.until)delete u._guide
    if(u._bookWaves?.length)u._bookWaves=u._bookWaves.filter(w=>sweep(h,u,w))
  }
}
