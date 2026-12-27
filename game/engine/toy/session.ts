import {nearCannon,cannon} from '../../shared/toy-cannon.ts'
import {matchmaking,type Economy} from '../economy.ts'
import {Session} from '../session.ts'
import type {DamageType,SimUnit} from '../world-types.ts'
import type {AttackImpact} from '../systems/combat.ts'
import {unavailableItems} from '../../shared/toy-items.ts'
import {canDraft,deal,reroll,draftState,refreshDraft,openingDraftPending} from './draft.ts'
import {Equipment} from './equipment.ts'
import {settleClock} from '../challenge.ts'
import {matchLimit} from '../../shared/toy-match.ts'

// Preserve the launch purchase and skill ranks across solo and room games.
const economy:Economy={...matchmaking,passiveGold:8,
 rewards:{...matchmaking.rewards!,lastHit:45,minionXP:125,experienceRange:365,tower:150,
  // The first five minions plus five level 3–4 takedowns stay below
  // the 640 XP required to go from 3 to 5, regardless of kill order.
  openingWaves:{xp:[80,95,110],recoverySeconds:20,recoveryXP:60},
  bounties:{
   3:{champion:160,assistPool:80,championXP:40},
   4:{champion:180,assistPool:90,championXP:45},
   5:{champion:200,assistPool:100,championXP:65},
   6:{champion:220,assistPool:110,championXP:90},
   7:{champion:240,assistPool:120,championXP:115},
   8:{champion:260,assistPool:130,championXP:140},
   9:{champion:280,assistPool:140,championXP:160},
  }
 }}

/** Ice bridge rules are shared by room and solo matches. */
export class ChallengeSession extends Session{
 waitForOpeningPick=false
 readonly equipment=new Equipment(this)
 constructor(...[id,layout,continuous,seed]:ConstructorParameters<typeof Session>){
  super(id,layout,continuous,seed,economy,true)
  for(const u of this.units){
   // Leave fountain defences and the source map's layout unchanged.
   if(u.stage==null)continue
   if(u.kind==='tower')u.hp=u.maxHp=u.stage===0?4600:u.stage===1?3900:2400
   if(u.kind==='inhibitor')u.hp=u.maxHp=2100
   if(u.kind==='nexus')u.hp=u.maxHp=3600
  }
 }

 private onHit=new WeakSet<AttackImpact>()
 override addPlayer(...args:Parameters<Session['addPlayer']>){
  const slot=super.addPlayer(...args)
  const u=this.unit(slot.unitId)!
  u._ice=draftState()
  return slot
 }
 protected override tickDraft(){deal(this,this.random)}
 override augmentChoiceError(peer:number,id:unknown,binding?:unknown){
  const u=this.heroOf(peer)
  if(!u||this.winner!==null||!canDraft(u))return '当前没有可选的强化。'
  return super.augmentChoiceError(peer,id,binding)
 }
 override rerollAugment(peer:number,i:number){
  return this.winner===null&&reroll(this.heroOf(peer),i,this.random)
 }
 override chooseAugment(peer:number,id:unknown,binding?:unknown){
  const u=this.heroOf(peer)
  if(!u?._ice||this.winner!==null||!canDraft(u))return false
  const fraction=u.hp/u.maxHp
  if(!super.chooseAugment(peer,id,binding))return false
  u.hp=u.alive?Math.max(1,Math.min(u.maxHp,fraction*u.maxHp)):0
  u._ice.earned++
  refreshDraft(u,this.random)
  return true
 }
 override buy(peer:number,id:string){
  return !unavailableItems.has(id)&&super.buy(peer,id)
 }
 override useItem(peer:number,index:number,x?:number,y?:number,targetId?:number){
  return this.equipment.use(peer,index,x,y,targetId)
 }
 override enqueue(peer:number,cmd:unknown){
  const u=this.heroOf(peer)
  if(this.equipment.frozen(u)||u?.cannonState)return false
  return super.enqueue(peer,cmd)
 }
 override cannonEnter(peer:number,team:number){
  const u=this.heroOf(peer)
  if(!u?.alive||this.winner!==null||team!==u.team||u.cannonState||!nearCannon(u)||u.stun||
    u.root||u.charm||u.airborne||u._alpha||u.dash||u.yuumiAttachedTo!=null||this.equipment.frozen(u)||
    Number(u.cannonReadyAt??0)>this.time)return false
  this.stop(peer,true)
  return super.cannonEnter(peer,team)
 }
 override cannonCancel(peer:number){
  if(this.heroOf(peer)?.cannonState?.phase!=='aim')return false
  return super.cannonCancel(peer)
 }
 override cannonLaunch(peer:number,x:number,y:number){
  const u=this.heroOf(peer)
  if(!u?.alive||u.cannonState?.phase!=='aim')return null
  if(!nearCannon(u)){this.cannonCancel(peer);return '已离开加农炮'}
  const result=super.cannonLaunch(peer,x,y)
  if(!result)u.cannonReadyAt=this.time+cannon.cooldown
  return result
 }
 override applyDamage(t:SimUnit,n:number,kind:DamageType,src?:SimUnit,basic=false,impact?:AttackImpact,drain=0,crit=false,periodic=false){
  if(!Number.isFinite(n)||n<=0||!t.alive||t._invulnerable||t._swallowed||t._rewind)return
  if(src?._ice&&src.augments?.length){
   if(src.augments.includes('ARAM_CelestialBody'))n*=.9
   if(basic&&['hero','clone','minion'].includes(t.kind)&&(!impact||!this.onHit.has(impact))){
    if(impact)this.onHit.add(impact)
    let bonus=0
    if(src.augments.includes('ARAM_HeavyHitter'))bonus+=src.maxHp*.035
    if(src.augments.includes('ARAM_Marksmage'))bonus+=(src.ap??0)*.75
    if(bonus>0)super.applyDamage(t,bonus*(src.augments.includes('ARAM_CelestialBody')?.9:1),'physical',src)
   }
  }
  const amount=this.equipment.redirect(t,src,n,(target,value,magic)=>super.applyDamage(target,value,magic?'magic':'true',src))
  super.applyDamage(t,amount,kind,src,basic,impact,drain,crit,periodic)
 }
 override tick(dt:number){
  if(this.winner!==null)return
  if(this.time>=matchLimit)return settleClock(this)
  this.openingDraft=this.waitForOpeningPick&&openingDraftPending(this.units)
  if(!this.openingDraft)this.waitForOpeningPick=false
  const start=this.time
  super.tick(Math.min(dt,matchLimit-start))
  if(this.winner===null)this.equipment.tick(this.time-start)
  // Resolve the last frame's nexus damage before comparing team scores.
  // The host may advance several frames in one network tick.
  settleClock(this)
 }
}
