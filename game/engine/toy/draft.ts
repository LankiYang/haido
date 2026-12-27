import type {SimUnit} from '../world-types.ts'
import type {Session} from '../session.ts'
import {cardRejectReason,legalBindingSlots,needsBinding} from '../augments.ts'
import {heroStats,statsAtLevel} from '../heroes.ts'
import {nativeToMap} from '../spells.ts'
import {applyControl} from '../systems/control.ts'
import {isTargetable} from '../systems/status.ts'
import {inAugmentWindow} from '../systems/augment-flow.ts'

export const levels=[3,7,11,15]
export type DraftState={
 // Completed picks, milestones reached, and milestones redeemable on
 // this return to base. The opening choice is the only free window.
 earned:number
 unlocked:number
 available:number
 range:number
 haste:number[]
 omnivamp:number
}
export function draftState():DraftState{return {earned:0,unlocked:0,available:1,range:0,haste:[],omnivamp:0}}

// The full catalogue also contains cards for modes with snowballs and
// longer progression. Only offer rules that run in the six-minute arena.
const bread=['ARAM_BreadAndButter','ARAM_BreadAndJam','ARAM_BreadAndCheese']
const scopes=['ARAM_ScopedWeapons','ARAM_ScopierWeapons','ARAM_ScopiestWeapons']
export const challengeCards=[
 'ARAM_WitchfulThinking','ARAM_Deft','ARAM_ItsCritical','ARAM_Recursion','ARAM_LegDay',
 'ARAM_BluntForce','ARAM_ThreadtheNeedle','ARAM_CelestialBody','ARAM_MindtoMatter',
 'ARAM_Marksmage','ARAM_HeavyHitter','ARAM_Goredrink','ARAM_Eureka','ARAM_WithHaste',
 ...bread,...scopes,'ARAM_RabbleRousing','ARAM_Terror','Overloaded'
]
const has=(u:SimUnit,id:string)=>u.augments?.includes(id)===true
function eligible(u:SimUnit,id:string,skip:readonly string[]){
 if(has(u,id)||skip.includes(id)||cardRejectReason(u,id))return false
 if(scopes.includes(id)&&scopes.some(k=>skip.includes(k)||has(u,k)))return false
 if(id==='ARAM_MindtoMatter'&&!u.maxMp)return false
 if(needsBinding(id)&&(skip.some(needsBinding)||!legalBindingSlots(u,id).length))return false
 if(id===bread[1]&&u.hero?.$hero==='Vayne'||id===bread[2]&&u.hero?.$hero==='Teemo')return false
 if(id===bread[0]&&u.hero?.$hero==='Ashe')return false
 return true
}
function draw(u:SimUnit,skip:string[],random:()=>number){
 const pool=challengeCards.filter(id=>eligible(u,id,skip))
 return pool[Math.floor(random()*pool.length)]
}
export function canDraft(u:SimUnit){
 const state=u._ice
 return !!state&&state.earned<Math.min(state.available,state.unlocked)&&
  !u.cannonState&&!u.karthusSpiritUntil&&(u.alive?inAugmentWindow(u):(u.respawn??0)>0)
}
// Opening cards block the human in fountain. Bots must wait too, otherwise
// 5v5 becomes a 4v5 while the first hand is still on screen.
export function openingDraftPending(units:readonly SimUnit[]){
 return units.some(u=>u.kind==='hero'&&!u._bot&&Number(u.netPeerId??0)>0&&!!u._ice&&
  u.alive&&(u._ice.earned??0)===0&&inAugmentWindow(u))
}
export function reroll(u:SimUnit|undefined,index:number,random:()=>number){
 if(!u||!canDraft(u)||!u.augmentRerolls||!Number.isInteger(index)||!u.augmentOffers?.[index])return false
 const id=draw(u,u.augmentOffers,random)
 if(!id)return false
 u.augmentOffers=u.augmentOffers.map((old,i)=>index===i?id:old)
 u.augmentRerolls=0
 return true
}
export function refreshDraft(u:SimUnit,random:()=>number){
 const state=u._ice
 if(!state)return
 while(state.unlocked<levels.length&&(u.level??1)>=levels[state.unlocked]!)state.unlocked++
 if(!u.alive&&(u.respawn??0)>0)state.available=state.unlocked
 else if(u.alive&&!inAugmentWindow(u))state.available=0
 u.augmentPending=Math.max(0,state.unlocked-state.earned)
 u.augmentSpawnWindow=canDraft(u)
 // Keep an unfinished hand (including its spent reroll) until the next
 // death if the hero leaves the fountain before confirming a choice.
 if(!u.augmentSpawnWindow||u.augmentOffers?.length)return
 const offers:string[]=[]
 for(let i=0;i<3;i++){
  const id=draw(u,offers,random)
  if(id)offers.push(id)
 }
 if(offers.length!==3)return
 u.augmentOffers=offers
 u.augmentRerolls=1
}
export function deal(w:Session,random:()=>number){
 if(w.winner!==null)return
 for(const slot of w.players.values()){
  const u=w.unit(slot.unitId)
  if(!u?._ice)continue
  refreshDraft(u,random)
  if(slot.bot&&u.augmentSpawnWindow&&u.augmentOffers?.length){
   const id=u.augmentOffers[0]!
   const binding=needsBinding(id)?legalBindingSlots(u,id)[0]:undefined
   w.chooseAugment(slot.peerId,id,binding)
  }
 }
}

// Invoked after the ordinary item/stat pass, including buy, sell,
// level changes and undo. Only attack range has persistent temporary buffs.
export function iceStats(u:SimUnit){
 const state=u._ice
 if(!state||!u.hero)return
 if(has(u,'ARAM_BluntForce'))u.damage=(u.damage??0)*1.2
 if(has(u,'ARAM_MindtoMatter'))u.maxHp+=(u.maxMp??0)*.5
 if(has(u,'ARAM_CelestialBody'))u.maxHp+=1500
 if(has(u,'ARAM_Eureka')){
  u.abilityHaste=(u.abilityHaste??0)+.3*(u.ap??0)
  u.haste=100/(100+u.abilityHaste)
 }
 if(has(u,'ARAM_WithHaste'))u.speed+=.7*(u.abilityHaste??0)*nativeToMap()
 u.augmentPercentPen=has(u,'ARAM_ThreadtheNeedle')?.18:0
 state.omnivamp=has(u,'ARAM_Goredrink')?.15:0
 state.haste=bread.map(id=>has(u,id)?100:0)
 const ranged=heroStats(u.hero.$hero).range>300*nativeToMap()
 const tier=scopes.findIndex(id=>has(u,id))
 const range=((ranged?[50,100,150]:[75,150,250])[tier]??0)*nativeToMap()
 u.range=(u.range??0)-state.range+range
 state.range=range
}
export function spellReward(u:SimUnit,slot:number,time:number,base:number,units:readonly SimUnit[]){
 if(!u.hero||!u._ice||slot<0||slot>3)return
 const binding=u.augmentBindings
 if(!binding)return
 if(binding.ARAM_RabbleRousing===slot&&u.alive){
  const level=u.level??3,stats=statsAtLevel(heroStats(u.hero.$hero),level)
  const bonusHp=Math.max(0,u.maxHp-stats.maxHp)
  const amount=30+70*(level-1)/17+.25*Math.max(0,(u.damage??0)-stats.damage)+.15*(u.ap??0)+.05*bonusHp
  u.hp=Math.min(u.hp+amount,u.maxHp)
 }
 const reset=binding.Overloaded
 if(reset!=null&&reset!==slot&&u.skills&&reset>=0&&reset<=3)u.skills[reset]=0
 if(binding.ARAM_Terror===slot&&base>0){
  const duration=Math.min(1.75,base/20)
  for(const t of units)if(t.kind==='hero'&&t.team!==u.team&&t.alive&&isTargetable({time},t)&&
    Math.hypot(t.x-u.x,t.y-u.y)<=450*nativeToMap()+t.radius)applyControl(time,u.id,t,{kind:'fear',duration})
 }
}
