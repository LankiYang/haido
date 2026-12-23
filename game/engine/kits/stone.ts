import {circle,stat,value,type Actor,type Cast,type Host} from './context.ts'
import {pushShieldPart,type ShieldPart} from '../systems/persistent.ts'
import {nativeToMap} from '../spells.ts'
import {areaAmount} from '../systems/skill-damage.ts'

export function granite(u:Actor){
  const parts=(u.supportState as {shieldParts?:ShieldPart[]}|undefined)?.shieldParts
  return parts?.find(p=>p.key==='granite')?.remaining??0
}

// 只在使用护甲时应用增幅，避免重新买装备、升级或刷新护盾时反复乘算。
export function armorWithGranite(u:Actor){
  const armor=u.armor??0
  if(u.hero?.$hero!=='Malphite'||!u.spellRanks?.[1])return armor
  return armor*(1+stat(u,1,'BonusArmorPassive',.1)*(granite(u)>0?3:1))
}

export function delayGranite(u:Actor,now:number,healthLost:number){
  if(u._graniteReady&&healthLost===0)return
  if(granite(u)>=.1*u.maxHp)return
  const level=u.level??1
  u._graniteReady=now+(level<7?8:level<13?7:6)
}

export function stoneTick(h:Host,u:Actor){
  if((u._graniteReady??0)<=h.time+1e-8&&granite(u)<u.maxHp*.1){
    pushShieldPart(u,{key:'granite',remaining:.1*u.maxHp,until:Number.MAX_SAFE_INTEGER})
    delete u._graniteReady
  }
  if(u._stoneSlap&&u._stoneSlap.at<=h.time+1e-8){
    const {radius}=u._stoneSlap
    delete u._stoneSlap
    const damage=stat(u,2,'BaseDamage',60)+.6*(u.ap??0)+.4*armorWithGranite(u)
    h.pushCombatEvent({phase:'slam',hero:'Malphite',state:'e',source:{$unit:u.id},x:u.x,y:u.y,radius})
    h.applyPlannedHits(u,circle(h,u,u,radius).map(t=>({id:t.id,damage,damageType:'magic'})),'e','Malphite',2)
  }
}

export function castStone(h:Host,u:Actor,c:Cast){
  const ap=u.ap??0
  switch(c.spec.slot){
    case 0:
      for(const p of c.plan.projectiles){
        p.damage=value(c,'BaseDamage',70)+.6*ap
        if(p.onContact)delete p.onContact.control
      }
      break
    case 1:
      u._clapUntil=h.time+value(c,'ThunderclapBuffDuration',5)
      break
    case 2:
      c.plan.hits=[]
      u._stoneSlap={at:h.time+c.spec.castTime,radius:400*nativeToMap()}
      break
    case 3:{
      const m=c.plan.movement
      if(!m)break
      m.speed=1500*nativeToMap()+(u.speed??0)
      m.duration=Math.hypot(m.to.x-u.x,m.to.y-u.y)/m.speed
      m.hits=[]
      m.impact={radius:c.spec.radiusByRank![c.rank-1]!,damage:value(c,'BaseDamage',200)+.9*ap,damageType:'magic',
        control:{kind:'airborne',duration:value(c,'KnockupDuration',1.5)}}
      break
    }
  }
}

export function thunderclap(h:Host,u:Actor,t:Actor){
  if((u._clapUntil??0)<=h.time)return
  const radius=stat(u,1,'ThunderClapSplashRange',400)*nativeToMap()
  const angle=Math.atan2(t.y-u.y,t.x-u.x)
  const damage=stat(u,1,'ThunderclapSplashDamage',15)+.3*(u.ap??0)+.15*armorWithGranite(u)
  h.pushCombatEvent({phase:'clap',hero:'Malphite',state:'w',source:{$unit:u.id},x:u.x,y:u.y,radius,angle})
  for(const v of circle(h,u,u,radius)){
    const dx=v.x-u.x,dy=v.y-u.y
    const ahead=dx*Math.cos(angle)+dy*Math.sin(angle)
    if(ahead<=0||Math.abs(dx*Math.sin(angle)-dy*Math.cos(angle))>ahead*.57735+v.radius)continue
    h.applyDamage(v,areaAmount(v,u,damage,'physical'),'physical',u)
  }
}
