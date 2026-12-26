import assert from 'node:assert/strict'
import test from 'node:test'
import {Store} from '../../tools/server/src/store.ts'
import {equipBots,lineup} from '../engine/challenge.ts'
import {ChallengeSession} from '../engine/toy/session.ts'
import {openingDraftPending} from '../engine/toy/draft.ts'
import {needsBinding} from '../engine/augments.ts'

function start(size:6|10,hero='Garen',seed=0.31){
 const store=new Store()
 const {peer}=store.login({type:'hello',name:'试炼者',protocol:15},()=>{},()=>{})
 store.startChallenge(peer,hero,['flash','heal'],lineup(hero,()=>seed,size))
 const world=store.rooms.get(peer.roomId!)!.world!
 assert(world instanceof ChallengeSession)
 equipBots(world)
 return {store,peer,world}
}

function heroes(world:ChallengeSession){
 return [...world.players.values()].map(slot=>{
  const unit=world.heroOf(slot.peerId)!
  return {team:slot.team,bot:slot.bot,level:slot.level,xp:unit.xp??0,x:unit.x,alive:unit.alive,
   deaths:slot.deaths,kills:slot.kills}
 })
}

function side(world:ChallengeSession,team:number){
 return heroes(world).filter(h=>h.team===team)
}

function avg(xs:{level:number}[]){
 return xs.reduce((sum,h)=>sum+h.level,0)/xs.length
}

function advance(world:ChallengeSession,seconds:number){
 const frames=Math.round(seconds/0.02)
 for(let i=0;i<frames;i++)world.advanceFrame()
}

function pickOpening(world:ChallengeSession,peerId:number){
 const unit=world.heroOf(peerId)!
 const id=unit.augmentOffers?.find(card=>!needsBinding(card))??unit.augmentOffers?.[0]
 assert(id)
 assert(world.chooseAugment(peerId,id))
}

test('5V5 单机开局双方都是 3 级，选牌未完成时人机留在泉水',()=>{
 const {peer,world}=start(10)
 world.advanceFrame()
 assert(openingDraftPending(world.units))
 const opening=heroes(world)
 assert.equal(opening.length,10)
 assert(opening.every(h=>h.level===3&&h.xp===0&&h.deaths===0))
 assert.equal(side(world,0).length,5)
 assert.equal(side(world,1).length,5)
 advance(world,60)
 assert(world.time>=59.9)
 assert(openingDraftPending(world.units))
 for(const hero of heroes(world)){
  assert.equal(hero.level,3,`选牌期间不应升级 ${hero.team} ${hero.level}`)
  assert.equal(hero.xp,0)
  assert.equal(hero.deaths,0)
  assert.equal(hero.kills,0)
  assert(hero.team===0?hero.x<220:hero.x>2980,`选牌期间离开泉水 x=${hero.x}`)
 }
 pickOpening(world,peer.id)
 assert(!openingDraftPending(world.units))
 advance(world,3)
 const bots=heroes(world).filter(h=>h.bot)
 assert(bots.some(h=>h.team===0&&h.x>80))
 assert(bots.some(h=>h.team===1&&h.x<3120))
})

test('5V5 单机选完开局强化后前 30 秒双方仍在同一等级档',()=>{
 for(const seed of [0.12,0.31,0.69,0.88]){
  const {peer,world}=start(10,'Garen',seed)
  world.advanceFrame()
  pickOpening(world,peer.id)
  const me=world.heroOf(peer.id)!
  me._bot=true
  me.player=false
  world.players.get(peer.id)!.bot=true
  advance(world,20)
  const early=heroes(world)
  assert(early.every(h=>h.level<=4),`seed ${seed} 开战后 20 秒出现 ${Math.max(...early.map(h=>h.level))} 级`)
  assert(side(world,0).some(h=>h.x>220)&&side(world,1).some(h=>h.x<2980))
  advance(world,10)
  const blue=side(world,0),red=side(world,1)
  assert(Math.max(...blue.map(h=>h.level))<=6&&Math.max(...red.map(h=>h.level))<=6,
   `seed ${seed} 30 秒最高等级 蓝 ${Math.max(...blue.map(h=>h.level))} 红 ${Math.max(...red.map(h=>h.level))}`)
  assert(!(Math.min(...red.map(h=>h.level))>=7&&Math.max(...blue.map(h=>h.level))<=4))
  assert(!(Math.min(...blue.map(h=>h.level))>=7&&Math.max(...red.map(h=>h.level))<=4))
  assert(Math.abs(avg(blue)-avg(red))<=2,`seed ${seed} 30 秒等级差 ${Math.abs(avg(blue)-avg(red)).toFixed(2)}`)
 }
})
