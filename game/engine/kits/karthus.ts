import type {SimZone} from '../systems/zones.ts'
import {type Actor,type Host,enemy,stat} from './context.ts'
import {nativeToMap} from '../spells.ts'
import {spellVfx} from '../vfx.ts'
import {applyControl} from '../systems/control.ts'
import {spellContact} from '../spell-contact.ts'

export function spiritCanCast(u:Actor,now:number,index:number){
  if(u.hero?.$hero!=='Karthus'||u.alive||!u.karthusSpiritUntil)return false
  const remaining=u.karthusSpiritUntil-now
  return remaining>0&&(index===0||index===1||index===3&&remaining>=3-1e-8)
}

export function deathDefied(h:Host,u:Actor){
  u.karthusSpiritUntil=h.time+7
  u.stun=u.airborne=u.root=u.silence=u.charm=0
  u.fearUntil=0
  u.castUntil=0
  h.addEffect({nativeName:'Karthus_Base_P_Avatar',x:u.x,y:u.y,follow:{$unit:u.id}},'Karthus')
  if(!u.spellRanks?.[2])return
  u.karthusDefile=true
  u._pulse={hero:'Karthus',next:h.time+.25,interval:.25,left:28,radius:550*nativeToMap(),
    damage:(stat(u,2,'DamagePerSecond',30)+.2*(u.ap??0))/4,slot:2,knocked:new Set()}
}

export function expireSpirit(h:Host,u:Actor){
  u.karthusSpiritUntil=0
  u.karthusDefile=false
  delete u._pulse
  delete u._requiem
  h.addEffect({nativeName:'Karthus_Base_P_Death_Fade',x:u.x,y:u.y},'Karthus')
}

export function wallOfPain(h:Host,z:SimZone){
  const u=h.unit(z.source.$unit)
  if(!u||z.ax==null||z.bx==null||z.ay==null||z.by==null||h.time<(z.activeAt??0))return
  const hit=z._crossings??=new Set()
  const a={x:z.ax,y:z.ay},b={x:z.bx,y:z.by}
  for(const t of h.units){
    if(hit.has(t.id)||!enemy(h,u,t)||spellContact(a,b,t,t.radius+3)===null)continue
    hit.add(t.id)
    const duration=stat(u,1,'DebuffDuration',5)
    t._pain={source:u.id,until:h.time+duration,duration,slow:stat(u,1,'SlowPercent',40)/100,
      reduction:stat(u,1,'MagicResistShred',25)/100}
    const nativeName=spellVfx('Karthus',1).hit
    if(nativeName)h.addEffect({nativeName,x:t.x,y:t.y,follow:{$unit:t.id}},'Karthus')
  }
}
// 普通控制计时先衰减，再用墙的剩余时间覆盖本次移动。低更新频率也不会跳过减速。
export function tickPain(now:number,t:Actor,step:number){
  const f=t._pain
  if(!f)return
  if(f.until<=now){delete t._pain;return}
  if(f.slow)applyControl(now,f.source,t,{kind:'slow',duration:Math.min(step,f.until-now),percent:f.slow*(f.until-now)/f.duration})
}
