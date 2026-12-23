import {circle,stat,value,type Actor,type Cast,type Host} from './context.ts'
import {foxFire,foxPoint} from '../../shared/skill-motion.ts'
import {spellVfx} from '../vfx.ts'
import {nativeToMap,spellDeps} from '../spells.ts'
import {evalSpellCalculation} from '../rules/index.ts'
import {rulesUnit} from '../rules-view.ts'
import {replaceImmediate} from './fields.ts'
import {applyControl} from '../systems/control.ts'

export function essence(h:Host,u:Actor,champion:boolean){
  if(!u.alive)return
  if(!champion){
    u._essence=(u._essence??0)+1
    if(u._essence<9)return
    delete u._essence
  }
  const heal=evalSpellCalculation(rulesUnit(u),-1,champion?'{3be92e68}':'{48015261}',spellDeps())
  u.hp=Math.min(u.maxHp,u.hp+heal)
  u._essenceAt=h.time
  const r=u._rush
  if(!champion||!r||h.time>=r.until||!u.skills)return
  r.left=Math.min(3,r.left+stat(u,3,'RResetCasts',1))
  r.until=Math.max(r.until,h.time+stat(u,3,'PDurationExtension',10))
  u.skills[3]=Math.max(0,r.next-h.time)
}

export function spiritBolts(h:Host,u:Actor){
  const spell=spellVfx('Ahri',3)
  const damage=stat(u,3,'RBaseDamage',75)+stat(u,3,'RAPCoefficient',.35)*(u.ap??0)
  const dist=(t:Actor)=>Math.hypot(u.x-t.x,u.y-t.y)
  const targets=circle(h,u,u,stat(u,3,'RAcquisitionRange',600)*nativeToMap())
    .sort((a,b)=>Number(b.kind==='hero')-Number(a.kind==='hero')||dist(a)-dist(b)||a.id-b.id)
  for(const t of targets.slice(0,stat(u,3,'RMaxTargetsPerCast',3))){
    h.spawnSpellProjectile(u,{fromX:u.x,fromY:u.y,toX:t.x,toY:t.y,targetId:t.id,
      radius:0,speed:2200*nativeToMap(),damage,damageType:'magic'},'AhriR','r',spell.missile,spell.hit)
  }
}

function foxDamage(u:Actor,t:Actor,repeat:boolean){
  const raw=stat(u,1,'BaseDamage',40)+stat(u,1,'APRatio',.4)*(u.ap??0)
  const burn=t.kind==='minion'&&t.hp<t.maxHp*.2?stat(u,1,'MinionBonusDamageMultiplier',2):1
  return raw*burn*(repeat?stat(u,1,'RepeatDamageMod',.4):1)
}
export function foxImpact(u:Actor,t:Actor,hits:Set<number>){
  const damage=foxDamage(u,t,hits.has(t.id))
  hits.add(t.id)
  return damage
}

function launchFox(h:Host,u:Actor,f:NonNullable<Actor['_fox']>){
  const unit=nativeToMap()
  const normal=stat(u,1,'AcquisitionRange',550)*unit
  const extended=stat(u,1,'BonusAcquisitionRange',725)*unit
  const fallback=h.time+1e-7>=f.start+stat(u,1,'SecondaryDelay',.4)
  // 优先目标从阿狸的位置选取。普通目标需要进入某一颗未发射狐火自己的范围。
  const candidates=circle(h,u,u,Math.max(extended,normal+f.radius)).filter(t=>!t.teemoStealth)
  const priority=(t:Actor)=>{
    if(t.kind==='hero')return t._charmSource===u.id&&t.charm>0?0:1
    if(t.kind==='minion'){
      const mr=Math.max(0,(t.mr??0)*(1-(u.percentMagicPen??0))-(u.magicPen??0))
      if(t.hp+(t.shield??0)<=foxDamage(u,t,f.hits.has(t.id))*100/(100+mr))return 2
    }
    return u._focusFox?.id===t.id&&u._focusFox.until>h.time?3:4
  }
  const ranked=candidates.map(t=>({t,rank:priority(t),d:Math.hypot(t.x-u.x,t.y-u.y)}))
  const preferred=ranked.filter(v=>v.rank<4&&v.d<=extended+v.t.radius)
    .sort((a,b)=>a.rank-b.rank||a.d-b.d||a.t.id-b.t.id)[0]?.t
  if(!preferred&&!fallback)return
  for(let i=0;i<3;i++){
    if(!(f.mask&(1<<i)))continue
    const from=foxPoint(u,f,h.time,i)
    const dist=(t:Actor)=>Math.hypot(t.x-from.x,t.y-from.y)
    const t=preferred??candidates.filter(t=>dist(t)<=normal+t.radius)
      .sort((a,b)=>dist(a)-dist(b)||a.id-b.id)[0]
    if(!t)continue
    const fx=spellVfx('Ahri',1)
    h.spawnSpellProjectile(u,{fromX:from.x,fromY:from.y,toX:t.x,toY:t.y,targetId:t.id,
      radius:0,speed:foxFire.speed*unit,damage:foxDamage(u,t,f.hits.has(t.id)),damageType:'magic',
      onContact:{maxHits:1,foxHits:f.hits}},'AhriW','w',fx.missile,fx.hit)
    f.mask&=~(1<<i)
    f.at=h.time+.12
    if(!--f.left)delete u._fox
    return
  }
}

export const ahri={
  cast(h:Host,u:Actor,c:Cast){
    if(c.spec.slot===3&&c.plan.movement){
      c.plan.movement.hits=[]
      delete c.plan.movement.impact
      c.plan.effects=c.plan.effects.filter(e=>e.nativeName!==c.vfx.hit)
    }
    if(c.spec.slot!==1)return
    replaceImmediate(c)
    u._speedBuffMult=1+value(c,'MovementSpeed',.4)
    u._speedBuffUntil=h.time+value(c,'MovementSpeedDuration',2)
    u._fox={start:h.time,radius:value(c,'OrbitRadius',150)*nativeToMap(),at:h.time+value(c,'InitialDelay',.25),
      until:h.time+value(c,'FlameDuration',2.5),hits:new Set(),left:3,mask:7}
  },
  basic(h:Host,u:Actor,t:Actor){u._focusFox={id:t.id,until:h.time+3}},
  hit(h:Host,u:Actor,t:Actor,slot:number){
    if(slot!==2)return
    if(t.dash&&!(t.hero?.$hero==='Malphite'&&t._dashPlan?.slot===3))h.cancelDash(t)
    applyControl(h.time,u.id,t,{kind:'slow',duration:stat(u,2,'CharmDuration',1.2),percent:.65})
  },
  tick(h:Host,u:Actor){
    if((u._speedBuffUntil??0)>h.time){
      const fraction=Math.min(1,(u._speedBuffUntil!-h.time)/stat(u,1,'MovementSpeedDuration',2))
      u._speedBuffMult=1+stat(u,1,'MovementSpeed',.4)*fraction
    }
    const f=u._fox
    if(!f||h.time<f.at)return
    if(h.time>=f.until){delete u._fox;return}
    launchFox(h,u,f)
  }
}
