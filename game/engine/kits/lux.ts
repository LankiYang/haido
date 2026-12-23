import {type Host,type Actor,type Cast,value,circle} from './context.ts'
import {nativeToMap} from '../spells.ts'
import {skillLines,wand,speedChange} from '../live-spells.ts'
import {applyControl} from '../systems/control.ts'
import {spellVfx} from '../vfx.ts'
import type {SimProjectile} from '../systems/projectiles.ts'
import type {SimZone} from '../systems/zones.ts'

export function castLight(h:Host,u:Actor,c:Cast){
  if(c.spec.slot===3&&u.luxIllumination){
    for(const [id,expiry] of Object.entries(u.luxIllumination)){
      const t=h.unit(+id)
      if(t&&expiry>h.time&&expiry<h.time+1&&Math.hypot(t.x-u.x,t.y-u.y)<5000*nativeToMap())
        u.luxIllumination[+id]=h.time+1.25
    }
  }
  if(c.spec.slot===1)for(const p of c.plan.projectiles)
    p.acceleration=speedChange(wand.fastest,wand.slowest,skillLines.Lux1.range)
  if(c.spec.slot!==2)return
  const shot=c.plan.projectiles[0]
  if(!shot) return
  u._lightFlying={until:h.time+c.spec.castTime+Math.hypot(shot.toX-u.x,shot.toY-u.y)/shot.speed+.12,armed:false}
  shot.field={duration:value(c,'SlowZoneDuration',5),slow:value(c,'SlowPercent',25)/100,
    linger:value(c,'SlowLingerDuration',1)}
  delete shot.onContact
}

export function openField(h:Host,u:Actor,p:SimProjectile) {
  const field=p.field!
  const z=h.spawnZone('lux',u,{x:p.toX!,y:p.toY!},p.hitRadius!,field.duration,
    {_state:'e',_light:{...field,damage:p.damage}})
  tickField(h,z,false)
  u.luxZone={id:z.id,x:z.x,y:z.y,r:z.r,until:h.time+z.duration}
  h.pushCombatEvent({source:{$unit:u.id},hero:'Lux',state:'e',phase:'zoneStart',
    zone:{id:z.id,kind:z.kind,duration:z.duration,x:z.x,y:z.y},x:z.x,y:z.y})
  if(u._lightFlying?.armed){
    tickField(h,z,true)
    z.duration=0
  }
  delete u._lightFlying
}

export function tickField(h:Host,z:SimZone,explode:boolean){
  if(!z._light) return
  const u=h.unit(z.source.$unit)
  if(!u) return
  const victims=circle(h,u,z,z.r)
  const {linger,slow,damage}=z._light
  for(const v of victims) applyControl(h.time,u.id,v,{kind:'slow',duration:linger,percent:slow})
  if(!explode) return
  delete z._light
  u.luxZone=null
  h.applyPlannedHits(u,victims.map(v=>({id:v.id,damage,damageType:'magic'})),'e','Lux',2,spellVfx('Lux',2).hit)
}

export function illuminate(now:number,u:Actor,t:Actor){
  const marks=u.luxIllumination??={}
  marks[t.id]=now+6
}

export function consumeLight(h:Host,u:Actor,t:Actor){
  if(!u.luxIllumination|| (u.luxIllumination[t.id]??0)<=h.time) return
  delete u.luxIllumination[t.id]
  h.applyDamage(t,20+10*(u.level??1)+.35*(u.ap??0),'magic',u)
}
