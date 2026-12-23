import {growthFactor} from '../official-stats.ts'
import {type Actor,type Cast,type Host,enemy,value,stat} from './context.ts'
import {bonusAD} from './stats.ts'
import {classicBag} from '../classic.ts'
import {evalSpellCalculation} from '../rules/index.ts'
import {spellDeps,nativeToMap} from '../spells.ts'
import {rulesUnit} from '../rules-view.ts'
import {spellVfx} from '../vfx.ts'
import {spear} from '../live-spells.ts'
import {spellContact} from '../spell-contact.ts'

export function challenge(h:Host,u:Actor,t:Actor,duration=stat(u,3,'MarkDuration',3)){
  const until=h.time+duration
  u.classicXinMarked={[t.id]:until}
  u._xinDuel={id:t.id,until}
  classicBag(u).markUntil=until
}

export function determination(h:Host,u:Actor,t:Actor){
  u._determination=(u._determination??0)+1
  if(u._determination<3)return
  u._determination=0
  const passive=(key:string)=>evalSpellCalculation(rulesUnit(u),-1,key,spellDeps())
  h.applyDamage(t,passive('TotalDamage'),'physical',u)
  h.addEffect({nativeName:'XinZhao_Base_P_Heal',x:u.x,y:u.y,follow:{$unit:u.id}},'XinZhao')
  u.hp=Math.min(u.maxHp,u.hp+passive('TotalHealing'))
}

export function spearBasic(h:Host,u:Actor,t:Actor){
  if(u.spellRanks?.[3]&&t.kind==='hero')challenge(h,u,t)
  determination(h,u,t)
}

export function castSpear(host:Host,u:Actor,info:Cast){
  const {spec,rank,aim}=info
  const dv=(key:string,fallback:number)=>value(info,key,fallback)
  const calc=(key:string)=>evalSpellCalculation(rulesUnit(u),spec.slot,key,spellDeps())
  const now=host.time
  switch(spec.key){
    case 'Q':
      info.plan.effects=info.plan.effects.filter(e=>e.nativeName!==info.vfx.hit)
      u._atkCd = 0;
      u._xinQ = { left:3, until:now+5, bonus:dv('BaseDamage',15)+.45*bonusAD(u), knockup:dv('KnockUpDuration',.75) };
      break;
    case 'W': {
      const dx = aim.x-u.x, dy = aim.y-u.y, length = Math.hypot(dx,dy);
      u._xinW = {
        x:u.x, y:u.y, dx:length ? dx/length : Math.sin(u.facing ?? 0),
        dy:length ? dy/length : Math.cos(u.facing ?? 0), stage:0,hits:new Set(),
        at:now, end:now+spec.castTime, slices:dv('HitNum',4), delay:dv('DelayTime',.05),
        slash:calc('SlashDamage'), thrust:(dv('ThrustBaseDamage',50)+.9*(u.damage??0)+.65*(u.ap??0))*(1+dv('CritChanceAmp',.333)*Math.min(1,u.crit??0)),
        minion:Math.min(1,calc('MinionMod')/100), slow:calc('TotalSlowDuration'), mark:dv('MarkDuration',3),
      };
      break;
    }
    case 'E':
      // 攻速从冲锋落地开始计算。
      break;
    case 'R':
      u._xinR = { at:now+spec.castTime, range:spec.castRangeByRank[rank-1] ?? 500*nativeToMap(),
        base:calc('TotalDamage'), percent:dv('PercentCurrentHealthDamage',.15),
        shield:dv('MissileDefenseRadius',450)*nativeToMap(), until:now+dv('MissileDefenseBaseDuration',4), fired:false };
      break;
  }
}

export function chargeHaste(now:number,u:Actor){
  const permanent=(u.itemAttackSpeed??0)+(u.attackSpeedGrowth??0)*growthFactor(u.level??1)/100
  u._haste={until:now+stat(u,2,'ASDuration',5),bonus:stat(u,2,'ASMod',.38)+(u.ap??0)*stat(u,2,'APToASRatio',.001)+.25*permanent}
}

export function tickSpear(host:Host,u:Actor){
  if (u._xinQ && u._xinQ.until <= host.time) delete u._xinQ;
  if (u._xinR && u._xinR.until <= host.time) delete u._xinR;
  if (u._xinDuel && u._xinDuel.until <= host.time) delete u._xinDuel;
  if (u.classicXinMarked) for (const [key,until] of Object.entries(u.classicXinMarked)) {
    if (until <= host.time || !host.unit(+key)?.alive) delete u.classicXinMarked[+key];
  }

  const w = u._xinW, r = u._xinR;
  if(w)windLightning(host,u,w)
  if (r && !r.fired && host.time+1e-6 >= r.at) {
    r.fired = true;
    for (const t of host.units) {
      if (!enemy(host,u,t)) continue;
      const x=t.x-u.x, y=t.y-u.y, distance=Math.hypot(x,y);
      if (distance > r.range+t.radius) continue;
      host.applyPlannedHits(u,[{ id:t.id, damage:Math.min(t.kind==='minion'?600:Infinity,r.base+r.percent*t.hp), damageType:'physical' }],
        'r','XinZhao',3,spellVfx('XinZhao',3).hit);
      if (u._xinDuel?.id === t.id && u._xinDuel.until > host.time) continue;
      const k=700*nativeToMap()/(distance || 1);
      host.applyPlannedHits(u,[{id:t.id,control:{kind:'stun',duration:.75}}],'r','XinZhao',3)
      host.startForcedMove({ targetId:t.id, holderId:u.id, kind:'knockback', start:host.time, duration:.75,
        from:{x:t.x,y:t.y}, to:{x:t.x+x*k,y:t.y+y*k}, reason:'XinZhao.R' });
    }
  }
}

type Wind=NonNullable<Actor['_xinW']>

// 扇形和碰撞圆相交。圆心不在扇形内时，检查离最近的扇形侧边还有多远。
function inSweep(u:Actor,t:Actor,w:Wind){
  const x=t.x-u.x,y=t.y-u.y
  const d=Math.hypot(x,y),r=spear.sweep*nativeToMap()
  if(d<=spear.inner*nativeToMap()+t.radius)return true
  if(d>r+t.radius)return false
  const along=x*w.dx+y*w.dy,side=Math.abs(x*w.dy-y*w.dx)
  const cos=Math.cos(spear.halfAngle),sin=Math.sin(spear.halfAngle)
  if(along>=cos*d)return true
  const nearest=Math.min(r,Math.max(0,along*cos+side*sin))
  return Math.hypot(along-nearest*cos,side-nearest*sin)<=t.radius
}

function windLightning(h:Host,u:Actor,w:Wind){
  const strike=(t:Actor,thrust:boolean)=>{
    const damage=(thrust?w.thrust:w.slash/w.slices)*(t.kind==='minion'?w.minion:1)
    h.applyPlannedHits(u,[{id:t.id,damage,damageType:'physical',drain:1/3,
      control:thrust?{kind:'slow',duration:w.slow,percent:.5}:undefined}],
      'w','XinZhao',1,thrust||!w.stage?spellVfx('XinZhao',1).hit:null)
  }
  // 四次横扫保持方向，圆心跟随施法者。每段独立重检，整次横扫只计一次被动。
  while(w.stage<w.slices&&h.time+1e-6>=w.at+w.stage*w.delay){
    for(const t of h.units){
      if(!enemy(h,u,t)||!inSweep(u,t,w))continue
      strike(t,false)
      if(!w.swept){determination(h,u,t);w.swept=true}
    }
    w.stage++
  }
  if(h.time+1e-6<w.end)return
  const first=w.reach==null
  if(first){
    w.x=u.x
    w.y=u.y
    h.pushCombatEvent({phase:'spear',hero:'XinZhao',state:'w',source:{$unit:u.id},
      x:w.x+w.dx*spear.range*nativeToMap(),y:w.y+w.dy*spear.range*nativeToMap(),
      from:{x:w.x,y:w.y},flight:spear.range/spear.speed})
  }
  const unit=nativeToMap()
  const next=Math.min(spear.range,Math.max(0,h.time-w.end)*spear.speed)*unit
  const at=(travel:number)=>({x:w.x+travel*w.dx,y:w.y+travel*w.dy})
  const from=at(w.reach??0),to=at(next)
  for(const t of h.units){
    if(w.hits.has(t.id)||!enemy(h,u,t))continue
    const distance=Math.hypot(t.x-w.x,t.y-w.y)
    if(!(first&&distance<=spear.inner*unit+t.radius)&&
        spellContact(from,to,t,spear.width*unit/2+t.radius)===null)continue
    strike(t,true)
    if(!w.hits.size)determination(h,u,t)
    w.hits.add(t.id)
    if(t.kind==='hero'&&distance>(w.farthest??-1)){
      challenge(h,u,t,w.mark)
      w.farthest=distance
    }
  }
  w.reach=next
  if(next>=spear.range*unit-1e-6)delete u._xinW
}
