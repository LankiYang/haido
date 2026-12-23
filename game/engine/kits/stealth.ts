import {type Actor,type Host,stat} from './context.ts'
import {nativeToMap} from '../spells.ts'

// 失去视野只阻止新的单体锁定。已发射弹体、范围判定和地面陷阱仍可命中。
export function breakStealth(u:Actor,now:number){
  if(u.hero?.$hero==='Teemo'){
    u._idleSince=now
    if(u._hiddenUntil){
      const level=u.level??1
      u._haste={until:now+5,bonus:level<5?.2:level<10?.4:level<15?.6:.8}
    }
  }
  delete u._hiddenUntil
  u.teemoStealth=false
}

export function tickStealth(h:Host,u:Actor){
  if(u.hero?.$hero==='Teemo'){
    const moved=u._still&&(Math.abs(u._still.x-u.x)+Math.abs(u._still.y-u.y)>1e-5)
    if(moved||u.forcedMove||u.airborne||u.attackWindup||u.dash||(u.castUntil??0)>h.time)breakStealth(u,h.time)
    u._still={x:u.x,y:u.y}
    u._idleSince??=h.time
    if(!u._hiddenUntil&&h.time-u._idleSince>=1.5-1e-6){
      u._hiddenUntil=Infinity
      h.addEffect({nativeName:'Teemo_Base_P_cas',x:u.x,y:u.y},'Teemo')
    }
  }
  if(!u._hiddenUntil)return
  if(u._hiddenUntil<=h.time+1e-6){breakStealth(u,h.time);return}
  // 防御塔拥有真视，走出探测范围无需重新等待潜行。
  const seen=h.units.some(t=>t.alive&&t.kind==='tower'&&t.team!==u.team&&Math.hypot(u.x-t.x,u.y-t.y)<=(t.range??0)+u.radius+t.radius)
  if(seen)u.teemoStealth=false
  else u.teemoStealth=true
}

export function teemoDamaged(u:Actor,now:number,src:Actor){
  if(!u._hiddenUntil)u._idleSince=now
  if((src.kind==='hero'||src.kind==='tower')&&(u.teemoWUntil??0)<=now)
    u._scoutReady=now+stat(u,1,'PassiveCooldownOnDamageTaken',5)
}
export function scoutSpeed(u:Actor,now:number){
  return u.spellRanks?.[1]&&(u._scoutReady??0)<=now&&(u.teemoWUntil??0)<=now?1+stat(u,1,'PassiveMoveSpeedBonus',.12):1
}

export function nightHunter(units:readonly Actor[],u:Actor,now:number,dx:number,dy:number){
  const length=Math.hypot(dx,dy)
  let visible=false,linger=false
  for(const t of units){
    if(t.team===u.team||!t.alive||t.kind!=='hero'||(t.classicRealmId??0)!==(u.classicRealmId??0))continue
    const x=t.x-u.x,y=t.y-u.y,d=Math.hypot(x,y)
    if(d>2000*nativeToMap()||x*dx+y*dy<=.75*d*length)continue
    if(!t.teemoStealth){
      visible=true
      u._lastHunt={id:t.id,until:now+2}
      break
    }
    if(u._lastHunt?.id===t.id&&u._lastHunt.until>now)linger=true
  }
  if(!visible&&!linger){delete u._lastHunt;return 0}
  u._huntUntil=now+.08
  return ((u._empower?.until??0)>now?stat(u,3,'MovementSpeed',90):30)*nativeToMap()
}

export function extendFinalHour(u:Actor,now:number,hitAt:number){
  if(!u._empower||u._empower.until<=now||now-hitAt>stat(u,3,'DamagedMarkerDuration',3))return
  u._empower.until=Math.min(now+stat(u,3,'BaseDuration',8),u._empower.until+stat(u,3,'DurationToAdd',4))
}
