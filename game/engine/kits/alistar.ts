import {circle,enemy,stat,value,type Actor,type Host,type Cast} from './context.ts'
import {replaceImmediate} from './fields.ts'
import {nativeToMap} from '../spells.ts'
import {applyControl} from '../systems/control.ts'
import {areaAmount} from '../systems/skill-damage.ts'

export function triumph(h:Host,u:Actor,amount:number){
  if(!u.alive)return
  u._triumph=Math.min(7,(u._triumph??0)+amount)
  if(u._triumph<7||(u._roarAt??0)>h.time+1e-8)return
  u._triumph=0
  u._roarAt=h.time+3
  for(const ally of h.units){
    if(!ally.alive||ally.team!==u.team||ally.kind!=='hero'||(ally.classicRealmId??0)!==(u.classicRealmId??0)||
      Math.hypot(u.x-ally.x,u.y-ally.y)>950*nativeToMap())continue
    ally.hp=Math.min(ally.maxHp,ally.hp+u.maxHp*(ally===u?.05:.07))
    h.addEffect({nativeName:'Alistar_Base_P_Heal_tar',x:ally.x,y:ally.y,follow:{$unit:ally.id}},'Alistar')
    if(ally!==u)h.pushCombatEvent({hero:'Alistar',state:'p',phase:'roar',source:{$unit:u.id},target:{$unit:ally.id},
      from:{x:u.x,y:u.y},x:ally.x,y:ally.y,flight:Math.hypot(u.x-ally.x,u.y-ally.y)/(700*nativeToMap())})
  }
}

export function nearbyDeath(h:Host,t:Actor){
  if(!['hero','minion','monster'].includes(t.kind))return
  for(const u of h.units){
    if(u.team===t.team||u.hero?.$hero!=='Alistar'||!u.alive||(u.classicRealmId??0)!==(t.classicRealmId??0))continue
    if(Math.hypot(u.x-t.x,u.y-t.y)<=1000*nativeToMap())triumph(h,u,t.kind==='hero'?7:1)
  }
}

function stopped(h:Host,u:Actor,t:Actor){
  if(t._resisted?.at===h.time&&t._resisted.source===u.id)return true
  return !!(t.hero?.$hero==='Malphite'&&t.dash&&t._dashPlan?.slot===3)
}

function pulverize(h:Host,u:Actor){
  delete u._pulverize
  const r=stat(u,0,'AoERadius',375)*nativeToMap()
  h.addEffect({nativeName:'Alistar_Base_Q_cas',x:u.x,y:u.y,nativeGround:true},'Alistar')
  h.pushCombatEvent({phase:'slam',hero:'Alistar',state:'q',source:{$unit:u.id},x:u.x,y:u.y,radius:r})
  const damage=stat(u,0,'BaseDamage',60)+.8*(u.ap??0)
  for(const t of circle(h,u,u,r)){
    h.applyDamage(t,areaAmount(t,u,damage,'magic'),'magic',u)
    if(stopped(h,u,t))continue
    applyControl(h.time,u.id,t,{kind:'airborne',duration:1})
    if(stopped(h,u,t))continue
    applyControl(h.time,u.id,t,{kind:'stun',duration:1})
    if(t.kind==='hero')triumph(h,u,1)
  }
}

export function headbutt(h:Host,u:Actor,targetId:number){
  const t=h.unit(targetId)
  const combo=!!u._pulverize?.queued
  if(t&&enemy(h,u,t)&&Math.hypot(u.x-t.x,u.y-t.y)<=400*nativeToMap()+t.radius){
    h.applyPlannedHits(u,[{id:t.id,damage:stat(u,1,'Damage',55)+(u.ap??0),damageType:'magic'}],
      'w','Alistar',1,'Alistar_Base_W_tar')
    if(!stopped(h,u,t))applyControl(h.time,u.id,t,{kind:'stun',duration:.75})
    if(!stopped(h,u,t)){
      if(t.kind==='hero')triumph(h,u,1)
      if(!combo){
        const a=Math.atan2(t.y-u.y,t.x-u.x)
        const d=stat(u,1,'KnockBackDistance',700)*nativeToMap()
        h.startForcedMove({targetId:t.id,holderId:u.id,kind:'knockback',from:{x:t.x,y:t.y},
          to:{x:t.x+d*Math.cos(a),y:t.y+d*Math.sin(a)},start:h.time,duration:.5,reason:'Alistar W'})
      }
    }
  }
  if(combo)pulverize(h,u)
}

function endTrample(u:Actor){
  u.range=(u.range??0)-(u._trample?.range??0)
  delete u._trample
  u.alistarEStacks=u.alistarEChargedUntil=u.alistarEUntil=0
}

export const alistar={
  eligible(_h:Host,u:Actor,c:{spec:{slot:number}}){
    return c.spec.slot!==1||!u.root&&!u.grounded
  },
  cast(h:Host,u:Actor,c:Cast){
    switch(c.spec.slot){
      case 0:
        replaceImmediate(c)
        c.plan.effects=[]
        u._pulverize={at:h.time+c.spec.castTime,queued:u._dashPlan?.heroId==='Alistar'&&u._dashPlan.slot===1}
        break
      case 1:{
        const t=h.unit(c.targetId??-1)
        if(!t)return
        replaceImmediate(c)
        c.plan.forcedMoves=[]
        c.plan.effects=[]
        const speed=1200*nativeToMap()
        c.plan.movement={mode:'dash',from:{x:u.x,y:u.y},to:{x:t.x,y:t.y},trackTarget:t.id,start:h.time,
          speed,duration:Math.max(.1,Math.hypot(t.x-u.x,t.y-u.y)/speed),hits:[],clientKind:null,reason:'Alistar W'}
        break
      }
      case 2:
        replaceImmediate(c)
        if(u._trample)endTrample(u)
        u.alistarEUntil=h.time+value(c,'Duration',5)
        u._trample={next:h.time+.5,end:u.alistarEUntil}
        break
      case 3:
        u.root=u.slow=u.slowPercent=u.stun=u.silence=u.charm=u.airborne=u.grounded=0
        u.fearUntil=h.time
        delete u._slows
        delete u._blindUntil
        delete u._cripple
        delete u._wither
        if(u._pain)u._pain.slow=0
        break
    }
  },
  tick(h:Host,u:Actor){
    if(u._triumph===7)triumph(h,u,0)
    if(u._pulverize&&(!u._pulverize.queued||!u.dash)&&h.time>=u._pulverize.at)pulverize(h,u)
    const e=u._trample
    if(!e)return
    if(e.next<=e.end+1e-8&&h.time+1e-8>=e.next){
      e.next+=.5
      const targets=circle(h,u,u,nativeToMap()*stat(u,2,'Radius',350))
      const amount=(stat(u,2,'TrampleDamage',80)+.7*(u.ap??0))/10
      for(const t of targets)h.applyDamage(t,areaAmount(t,u,amount,'magic'),'magic',u,true)
      if(!e.ready&&targets.some(t=>t.kind==='hero')){
        u.alistarEStacks=(u.alistarEStacks??0)+1
        if(u.alistarEStacks>=stat(u,2,'MaxStacks',5)){
          e.ready=h.time+6
          u.alistarEChargedUntil=e.ready
          e.range=stat(u,2,'BonusAARange',50)*nativeToMap()
          u.range=(u.range??0)+e.range
        }
      }
    }
    if(h.time+1e-8>=(e.ready??e.end))endTrample(u)
  },
  basic(h:Host,u:Actor,t:Actor){
    if(!u._trample?.ready||t.kind!=='hero')return
    endTrample(u)
    h.addEffect({nativeName:'Alistar_Base_E_StunImpact',x:t.x,y:t.y,follow:{$unit:t.id}},'Alistar')
    h.applyDamage(t,stat(u,2,'ProcDamageBase',20)+stat(u,2,'ProcDamageScale',15)*((u.level??1)-1),'magic',u)
    applyControl(h.time,u.id,t,{kind:'stun',duration:stat(u,2,'StunDuration',1)})
    if(!stopped(h,u,t))triumph(h,u,1)
  }
}
