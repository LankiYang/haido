import assert from 'node:assert/strict'
import test from 'node:test'
import {ChallengeSession} from '../engine/toy/session.ts'
import {challengeCards,levels} from '../engine/toy/draft.ts'
import {abilityCooldown} from '../engine/systems/ammo.ts'
import {AUGMENTS,legalBindingSlots,needsBinding,cardRejectReason} from '../engine/augments.ts'
import {launchPool} from '../engine/roster.ts'
import {nativeToMap} from '../engine/spells.ts'
import {Store} from '../../tools/server/src/store.ts'
import {lineup} from '../engine/challenge.ts'

function round(hero='Lux'){
 const store=new Store()
 const {peer}=store.login({type:'hello',name:'峡湾',protocol:15},()=>{},()=>{})
 store.startChallenge(peer,hero,['flash','heal'],lineup(hero,()=>.12))
 const w=store.rooms.get(peer.roomId!)!.world!
 assert(w instanceof ChallengeSession)
 const u=w.heroOf(peer.id)!
 const enemy=w.units.find(v=>v.kind==='hero'&&v.team===1)!
 const slot=w.players.get(peer.id)!
 return {w,u,slot,peer,enemy}
}
function scene(hero='Lux'){
 const data=round(hero)
 const {w,u,peer,enemy,slot}=data
 const choose=(id:string,i?:number)=>{
  const x=u.x
  u.x=40
  Object.assign(u._ice!,{earned:0,unlocked:1,available:1})
  u.augmentOffers=[id]
  assert(w.chooseAugment(peer.id,id,i),id)
  u.x=x
  u._ice!.earned=4
 }
 slot.gold=30000
 for(const v of w.units)if(v.kind==='hero'){
  v._ice!.earned=4
  v.autoAttack=false
  v.order='hold'
  v._botCd=300
 }
 u.x=1490;u.y=0
 enemy.x=1545;enemy.y=0
 return {...data,choose}
}

test('冰桥强化对 20 名英雄发放四轮有效选项，反复进泉水不刷牌，双方人机同等级可获同一池的牌',()=>{
 assert.equal(challengeCards.length,23)
 for(const card of challengeCards)assert(AUGMENTS().has(card))
 for(const hero of launchPool){
  const {w,u,peer}=round(hero)
  for(const [i,level] of levels.entries()){
   u.x=level===3?40:1000
   for(const v of w.players.values()){
    w.setLevel(v.peerId,level)
    if(i>0)Object.assign(w.heroOf(v.peerId)!,{alive:false,hp:0,respawn:4})
   }
   w.tick(.02)
   const offers=u.augmentOffers!.slice()
   assert.equal(new Set(offers).size,3)
   assert(w.rerollAugment(peer.id,1))
   assert(!w.rerollAugment(peer.id,2))
   assert(!offers.includes(u.augmentOffers![1]!))
   for(const card of [...u.augmentOffers!,...offers]){
    assert(challengeCards.includes(card))
    assert.equal(cardRejectReason(u,card),'')
    assert(!needsBinding(card)||legalBindingSlots(u,card).length>0)
   }
   const card=u.augmentOffers![0]!
   assert(w.chooseAugment(peer.id,card,needsBinding(card)?legalBindingSlots(u,card)[0]:undefined))
   assert.equal(u.augments?.length,i+1)
   for(const v of w.players.values()){
    const hero=w.heroOf(v.peerId)!
    assert.equal(hero.augments?.length,i+1)
    if(!hero.alive)hero.respawn=.01
   }
   for(const x of [40,500,40]){
    u.x=x
    w.tick(.02)
    assert.equal(u.augmentOffers?.length,0)
   }
  }
 }
})
test('冰桥强化重算射程和技能急速，升级、加购及撤销不丢失或叠加',()=>{
 for(const [hero,steps] of [['Garen',[75,150,250]],['Lux',[50,100,150]]] as const){
  for(const [index,id] of ['ARAM_ScopedWeapons','ARAM_ScopierWeapons','ARAM_ScopiestWeapons'].entries()){
   const {w,u,peer,choose}=scene(hero)
   const expected=u.range!+steps[index]!*nativeToMap()
   choose(id)
   u.x=40
   for(let i=0;i<3;i++){
    assert(w.buy(peer.id,'1001'))
    assert.equal(u.range,expected)
    assert(w.undo(peer.id))
   }
   w.setLevel(peer.id,9)
   assert(Math.abs(u.range!-expected)<.001)
  }
 }
 const {w,peer,u,choose}=scene()
 const speed=u.speed,base=u.damage!
 choose('ARAM_WitchfulThinking')
 choose('ARAM_Eureka')
 choose('ARAM_WithHaste')
 choose('ARAM_BluntForce')
 assert.equal(u.damage,base*1.2)
 assert.equal(u.ap,70)
 assert.equal(u.abilityHaste,21)
 assert(Math.abs(u.speed-speed-21*.7*nativeToMap())<.0001)
 u.x=40
 assert(w.buy(peer.id,'1052'))
 assert(u.ap>70)
 assert.equal(u.abilityHaste,u.ap*.3)
 assert(w.undo(peer.id))
 assert.equal(u.abilityHaste,21)
})

test('冰桥强化 · 生命值、穿透、攻击速度、暴击、移速与法力转生命',()=>{
 const {u,choose}=scene()
 const speed=u.speed,period=u.period,hp=u.maxHp,mp=u.maxMp!
 choose('ARAM_ThreadtheNeedle')
 assert.equal(u.augmentPercentPen,.18)
 choose('ARAM_Deft')
 assert(u.period<period)
 choose('ARAM_ItsCritical')
 assert.equal(u.crit,.5)
 choose('ARAM_LegDay')
 assert(Math.abs(u.speed-speed-50*nativeToMap())<.0001)
 choose('ARAM_MindtoMatter')
 choose('ARAM_CelestialBody')
 assert(Math.abs(u.maxHp-(hp+1500+mp/2))<1e-9)
 assert.equal(u.hp,u.maxHp)
})
test('冰桥强化 · 每个面包只缩短一个技能，和全技能急速相加',()=>{
 for(const [i,id] of ['ARAM_BreadAndButter','ARAM_BreadAndJam','ARAM_BreadAndCheese'].entries()){
  const {u,choose}=scene()
  choose(id)
  for(const slot of [0,1,2,3])assert.equal(abilityCooldown(u,slot,10),i===slot?5:10)
  choose('ARAM_Recursion')
  assert.equal(abilityCooldown(u,i,13),5)
 }
})
test('冰桥强化 · 施法被拒不触发绑定，成功后回血、重置另一个槽、恐惧近处敌人',()=>{
 const {w,u,peer,enemy,choose}=scene()
 choose('ARAM_RabbleRousing',0)
 choose('Overloaded',1)
 choose('ARAM_Terror',0)
 u.hp-=300
 const hp=u.hp
 u.skills![1]=6
 u.stun=1
 w.cast(peer.id,0,enemy.x,enemy.y)
 assert.equal(u.hp,hp);assert.equal(u.skills![1],6)
 u.stun=0
 w.cast(peer.id,0,enemy.x,enemy.y)
 assert(u.hp>=hp+30&&u.hp<hp+100)
 assert.equal(u.skills![1],0)
 assert((enemy.fearUntil??0)>w.time)
 assert(u.skills![0]!>0)
})
test('冰桥强化 · 吸血按实际扣血计算，多段普攻只触发一次额外伤害',()=>{
 const {w,u,enemy,choose}=scene()
 choose('ARAM_Goredrink')
 choose('ARAM_HeavyHitter')
 choose('ARAM_Marksmage')
 choose('ARAM_WitchfulThinking')
 enemy.armor=0
 u.hp-=400
 const hp=u.hp
 const before=enemy.hp
 const hit={fromX:u.x,fromY:u.y,ranged:true,critical:false,health:0,absorbed:0}
 for(let i=0;i<5;i++)w.applyDamage(enemy,20,'physical',u,true,hit)
 w.tick(.02)
 assert(Math.abs(before-enemy.hp-100-u.maxHp*.035-u.ap!*.75)<.001)
 assert(u.hp>hp+14)
 const now=u.hp
 enemy.shield=500
 w.applyDamage(enemy,50,'magic',u)
 w.tick(.02)
 assert(Math.abs(now-u.hp)<.1)
})

test('开局选一张，跨过三个等级只累计，主动回泉不发牌，阵亡后三连选不暂停',()=>{
 const {w,u,enemy,peer}=round()
 const select=()=>{
  const id=u.augmentOffers!.find(id=>!needsBinding(id))!
  assert(w.chooseAugment(peer.id,id))
  assert(!w.chooseAugment(peer.id,id))
 }
 w.advanceFrame()
 assert.equal(u.augmentPending,1)
 assert.equal(u.augmentOffers?.length,3)
 const t=w.time
 for(let i=0;i<20;i++)w.advanceFrame()
 assert(w.time>t+.3)
 select()
 for(const [i,lv] of [7,11,15].entries()){
  w.setLevel(peer.id,lv)
  u.x=1490
  w.advanceFrame()
  u.x=40
  w.advanceFrame()
  assert.equal(u.augmentPending,i+1)
  assert.equal(u.augmentOffers?.length,0)
  assert(!u.augmentSpawnWindow)
  assert(!w.rerollAugment(peer.id,0))
  assert(!w.chooseAugment(peer.id,'ARAM_Deft'))
 }
 u.x=1490
 w.applyDamage(u,99999,'true',enemy)
 w.advanceFrame()
 assert(!u.alive)
 const start=w.time,respawn=u.respawn!
 for(let n=3;n>0;n--){
  assert.equal(u.augmentPending,n)
  assert.equal(u.augmentOffers?.length,3)
  assert(w.rerollAugment(peer.id,0))
  assert(!w.rerollAugment(peer.id,1))
  for(let i=0;i<15;i++)w.advanceFrame()
  select()
  assert.equal(u.hp,0)
 }
 assert(w.time>start+.8&&u.respawn!<respawn-.8)
 assert.equal(u.augmentPending,0)
 assert.equal(u.augments?.length,4)
 assert(!u.augmentSpawnWindow)
 assert.equal(u.augmentOffers?.length,0)
})

test('死歌阵亡后先保留被动施法时间，结束再发牌，死亡期间升级也能连选',()=>{
 const {w,u,enemy,peer}=round('Karthus')
 const pick=()=>assert(w.chooseAugment(peer.id,u.augmentOffers!.find(id=>!needsBinding(id))!))
 w.advanceFrame()
 pick()
 w.setLevel(peer.id,7)
 u.x=1400
 w.applyDamage(u,99999,'true',enemy)
 w.advanceFrame()
 assert(!u.alive&&u.karthusSpiritUntil)
 for(let i=0;i<340;i++)w.advanceFrame()
 assert.equal(u.augmentPending,1)
 assert(!u.augmentSpawnWindow)
 assert.equal(u.augmentOffers?.length,0)
 for(let i=0;i<15;i++)w.advanceFrame()
 assert(u.augmentSpawnWindow)
 w.setLevel(peer.id,11)
 w.advanceFrame()
 assert.equal(u.augmentPending,2)
 pick()
 pick()
 assert.equal(u.augments?.length,3)
 assert.equal(u.hp,0)
 assert(!u.alive)
})

test('复活后留泉继续选，离泉后保留原手牌和刷新次数直到再次阵亡',()=>{
 const {w,u,enemy,peer}=round()
 w.advanceFrame()
 assert(w.chooseAugment(peer.id,u.augmentOffers!.find(id=>!needsBinding(id))!))
 w.setLevel(peer.id,7)
 u.x=1400
 w.applyDamage(u,99999,'true',enemy)
 w.advanceFrame()
 assert(w.rerollAugment(peer.id,0))
 const hand=u.augmentOffers!.slice()
 const id=hand.find(id=>!needsBinding(id))!
 u.respawn=.01
 w.advanceFrame()
 assert(u.alive&&u.augmentSpawnWindow)
 u.x=400
 w.advanceFrame()
 u.x=40
 w.advanceFrame()
 assert(!u.augmentSpawnWindow)
 assert(!w.chooseAugment(peer.id,id))
 assert(!w.rerollAugment(peer.id,0))
 u.x=1400
 w.applyDamage(u,99999,'true',enemy)
 w.advanceFrame()
 assert.deepEqual(u.augmentOffers,hand)
 assert(!w.rerollAugment(peer.id,0))
 assert(w.chooseAugment(peer.id,id))
 assert.equal(u.augmentPending,0)
})
