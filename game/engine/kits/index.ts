import {alistar} from './alistar.ts'
import {yuumi} from './support.ts'
import {ahri} from './ahri.ts'
import {ryze,karthus,veigar} from './mages.ts'
import {teemo} from './fields.ts'
import {mundo} from './mundo.ts'
import {jax,malphite,nasus,ekko,vayne,tristana} from './attacks.ts'
import {castSpear,tickSpear,spearBasic} from './xinzhao.ts'
import type {AbilityInfo} from '../systems/abilities.ts'
import {type Host,type Actor,type Cast,stat} from './context.ts'
import {castYasuo,tickYasuo} from './yasuo.ts'
import {castYi,tickYi,yiBasic} from './yi.ts'
import {castAshe,frost} from './archer.ts'
import {garen} from './garen.ts'
import {castLight,consumeLight,illuminate} from './lux.ts'

type Kit={
  eligible?:(h:Host,u:Actor,c:AbilityInfo,t?:Actor)=>boolean
  recast?:(h:Host,u:Actor,slot:number)=>boolean
  cast?:(h:Host,u:Actor,c:Cast)=>void
  tick?:(h:Host,u:Actor,dt:number)=>void
  basic?:(h:Host,u:Actor,t:Actor,critical:boolean)=>void
  hit?:(h:Host,u:Actor,t:Actor,slot:number)=>void
}
const kits:Readonly<Record<string,Kit>>={
  Ahri:ahri,Ekko:ekko,Ryze:ryze,Veigar:veigar,Karthus:karthus,
  Vayne:vayne,Tristana:tristana,Teemo:teemo,Jax:jax,Nasus:nasus,
  Alistar:alistar,Yuumi:yuumi,DrMundo:mundo,Malphite:malphite,
  XinZhao:{cast:castSpear,tick:tickSpear,basic:spearBasic},
  Garen:garen,
  Yasuo:{
    eligible(h,u,c,t){
      if(c.spec.slot===2) return !!t&&(u._sweepLocks?.get(t.id)??0)<=h.time
      return true
    },
    cast:castYasuo,tick:tickYasuo,
    hit(h,u,_t,slot){
      if(slot!==2)return
      const count=u._sweepBuff&&u._sweepBuff.until>h.time?u._sweepBuff.count:0
      u._sweepBuff={until:h.time+stat(u,2,'StackDuration',5),count:Math.min(count+1,stat(u,2,'MaxStacks',4))}
    }
  },
  Ashe:{
    eligible:(_h,u,c)=>c.spec.slot!==0||(u.asheFocus??0)>=stat(u,0,'MaxStacks',4),
    cast:(_h,u,c)=>castAshe(u,c),
    tick(h,u,dt){
      u.asheQ=Math.max(0,(u.asheQ??0)-dt)
      if(u.asheFocus&&(u._focusUntil??0)<=h.time){
        u.asheFocus--
        u._focusUntil=h.time+stat(u,0,'StackFalloffDuration',1)
      }
    },
    basic:(h,u,t,critical)=>frost(h.time,u,t,critical),
    hit(h,u,t,slot){if(slot===1)frost(h.time,u,t,t.kind==='hero')}
  },
  MasterYi:{
    cast:castYi,tick:tickYi,basic:yiBasic
  },
  Lux:{
    cast:castLight,
    recast(h,u,slot){
      if(slot!==2) return false
      const zone=h.zones.find(z=>z._light&&z.source.$unit===u.id)
      if(u._lightFlying&&u._lightFlying.until>h.time){u._lightFlying.armed=true;return true}
      if(!zone) return false
      zone.age=zone.duration
      return true
    },
    basic:consumeLight,
    hit(h,u,t,slot){
      if(slot===3) consumeLight(h,u,t)
      if(slot!==1) illuminate(h.time,u,t)
    },
    tick(h,u){
      if(u._lightFlying&&u._lightFlying.until<=h.time)delete u._lightFlying
      if(u.luxIllumination)for(const [id,until] of Object.entries(u.luxIllumination))
        if(until<=h.time||!h.unit(+id)?.alive) delete u.luxIllumination[+id]
    }
  }
}
export const kit=(id:string|undefined)=>id&&Object.hasOwn(kits,id)?kits[id]:undefined
