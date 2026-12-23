import type {SimProjectile} from '../systems/projectiles.ts'
import {nativeToMap} from '../spells.ts'
import {applyControl} from '../systems/control.ts'
import {type Actor,type Cast,type Host,stat} from './context.ts'
import {friendship,isBestFriend} from './friendship.ts'

const steeringTime=1.35,boostTime=.5
export const flightTime=steeringTime+boostTime

export function fireBook(h:Host,u:Actor,c:Cast){
  const attached=u.yuumiAttachedTo!=null,ap=u.ap??0
  const dx=c.aim.x-u.x,dy=c.aim.y-u.y
  const factor=850*nativeToMap()/Math.hypot(dx,dy)
  const toX=u.x+dx*factor,toY=u.y+dy*factor
  if(attached)u._guide={until:h.time+steeringTime,x:u.x+dx*factor*3,y:u.y+dy*factor*3}
  c.plan.projectiles.push({fromX:u.x,fromY:u.y,toX,toY,
    targetId:null,speed:(attached?850:950)*nativeToMap(),
    radius:0,collisionRadius:60*nativeToMap(),collideEnemies:true,
    damage:60+35*(c.rank-1)+.2*ap,damageType:'magic',onContact:{maxHits:1},
    guided:attached?{age:0,empoweredDamage:80+55*(c.rank-1)+.3*ap}:undefined})
}

export function turnToward(angle:number,desired:number,limit:number){
  const diff=desired-angle,turn=Math.atan2(Math.sin(diff),Math.cos(diff))
  return angle+Math.min(limit,Math.max(-limit,turn))
}

// 改变方向的是服务端弹道本身。下车失去操控，但仍按原计时加速。
export function advanceBook(p:SimProjectile,u:Actor|undefined,dt:number){
  const g=p.guided!
  const aim=u?._guide
  let angle=Math.atan2(p.vy,p.vx)
  if(g.age>=steeringTime-1e-7){
    if(!g.boosted){
      g.boosted=true
      p.damage=g.empoweredDamage
      p.missileEffect='Yuumi_Base_Q_Mis_Speedup'
      if(u)delete u._guide
    }
    p.speed=1650*nativeToMap()
  }else if(aim&&u?.yuumiAttachedTo!=null){
    const dx=aim.x-p.x,dy=aim.y-p.y
    if(Math.hypot(dx,dy)>1) angle=turnToward(angle,Math.atan2(dy,dx),4.5*dt)
  }else p.speed=950*nativeToMap()
  g.age+=dt
  p.vx=Math.cos(angle)*p.speed
  p.vy=Math.sin(angle)*p.speed
  p.toX=p.x+p.vx*p.life
  p.toY=p.y+p.vy*p.life
}

export function bookImpact(h:Host,u:Actor,t:Actor,p:SimProjectile){
  delete u._guide
  if(t.kind!=='hero')return
  const ally=h.unit(u.yuumiAttachedTo??-1)
  const best=ally&&isBestFriend(u,ally)
  const rank=u.spellRanks?.[0]??1
  if(best||p.guided?.boosted){
    const peak=.5+.03*(rank-1)
    for(let step=0;step<=20;step++)
      applyControl(h.time,u.id,t,{kind:'slow',duration:2*(step+1)/21,percent:peak-(peak-.2)*step/20})
  }else applyControl(h.time,u.id,t,{kind:'slow',duration:1,percent:.2})
  if(best){
    const base=10+(rank-1)*2+.05*(u.ap??0)
    ally._bookHit={amount:base*(1+stat(u,0,'AllyCritChanceMaxAmp',.75)*Math.min(1,ally.crit??0)),until:h.time+5}
  }
  friendship(h,u,'q')
}
