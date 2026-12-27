import assert from 'node:assert/strict'
import test from 'node:test'
import {equipBots} from '../engine/challenge.ts'
import {itemById} from '../engine/items.ts'
import {ChallengeSession} from '../engine/toy/session.ts'
import {iceEconomy} from '../engine/toy/balance.ts'
import {matchmaking,practice} from '../engine/economy.ts'
import {purchases,suggestPurchase} from '../shared/toy-items.ts'
import {matchLimit} from '../shared/toy-match.ts'

function player(hero='Garen',bot=true){
 const w=new ChallengeSession('balance')
 const p=w.addPlayer({peerId:1,bot,team:0,hero,name:hero,summoners:['flash','heal']},3)
 return {w,p,u:w.heroOf(1)!}
}

test('冰桥自然金币按跨界时长发放，死亡期间照发，其他模式不受影响',()=>{
 const {w,p,u}=player('Lux',false)
 w.nextWaveAt=Infinity
 u.alive=false
 for(const [time,gold] of [[89.99,.20],[329.99,.20],[899.99,.13],[910,.10]] as const){
  const before=p.gold
  w.time=time
  w.advanceFrame()
  assert(Math.abs(p.gold-before-gold)<1e-8)
 }
 const income=(time:number)=>iceEconomy.startGold+iceEconomy.passiveIncome!(time,time,iceEconomy.passiveGold)
 assert.equal(income(90),2120)
 assert.equal(income(300),4640)
 assert.equal(income(330),5000)
 assert.equal(income(900),9560)
 assert.equal(income(matchLimit),20060)
 assert.equal(practice.passiveIncome,undefined)
 assert.equal(matchmaking.passiveIncome,undefined)
})

test('外塔减伤对双方相同，90 秒后逐渐解除，内塔不受影响',()=>{
 for(const team of [0,1]){
  const w=new ChallengeSession('towers')
  w.nextWaveAt=Infinity
  const tower=w.units.find(t=>t.team===team&&t.stage===0)!
  for(const [sec,damage] of [[0,40],[90,40],[120,70],[150,100],[900,100]] as const){
   const before=tower.hp
   w.time=sec
   w.applyDamage(tower,100,'true')
   w.advanceFrame()
   assert.equal(before-tower.hp,damage)
  }
  const second=w.units.find(t=>t.team===team&&t.stage===1)!
  tower.alive=false
  w.time=45
  const before=second.hp
  w.applyDamage(second,100,'true')
  w.advanceFrame()
  assert.equal(before-second.hp,100)
 }
})

test('6 级门槛不变，9 级以后延长成长，击杀经验封顶但不削减金币',()=>{
 const r=iceEconomy.rewards!
 const need=(target:number)=>Array.from({length:target-3},(_,i)=>r.next(i+3)).reduce((a,b)=>a+b,0)
 assert.equal(need(6),1020)
 assert.equal(need(9),2400)
 assert.equal(need(18),9960)
 assert.deepEqual([6,7,8,9,10,18].map(l=>(r.bounties?.[l]??r).championXP),[80,90,100,110,110,110])
 assert.equal(r.champion+r.assistPool,450)
 assert.equal(matchmaking.rewards!.championXP,180)
})

test('人机仅在合法购物窗口按下一件的配方买散件，保留重复组件',()=>{
 const {w,p,u}=player('Lux')
 const path=purchases.Lux!
 const before=[path[0]!,path[2]!,path[3]!]
 p.items=[...before]
 p.gold=itemById('1058')!.price*2
 u.x=1600
 equipBots(w)
 assert.deepEqual(p.items,before)
 u.alive=false
 equipBots(w)
 assert.deepEqual(p.items,[...before,'1058','1058'])
 assert.equal(p.gold,0)
 p.gold=itemById('3089')!.price-2*itemById('1058')!.price
 equipBots(w)
 assert.deepEqual(p.items,[...before,'3089'])
 assert.equal(p.gold,0)
 const human=player('Lux',false)
 human.p.gold=20000
 equipBots(human.w)
 assert.deepEqual(human.p.items,[])
})

test('所有推荐配方逐步购物后都能合成六格，累计消费不超出原价',()=>{
 for(const [hero,path] of Object.entries(purchases)){
  const {w,p}=player(hero)
  const build=path.filter((_,i)=>i!==1)
  const cost=build.reduce((n,id)=>n+itemById(id)!.price,0)
  let paid=p.gold
  equipBots(w)
  assert.deepEqual(p.items,path.slice(0,2))
  while(paid<cost){
   const add=Math.min(199,cost-paid)
   p.gold+=add
   paid+=add
   equipBots(w)
   assert(p.gold>=0&&p.items.length<=6,hero)
  }
  assert.deepEqual(p.items,build,hero)
  assert.equal(p.gold,0,hero)
 }
})

test('快捷购买优先完成下一件，买不起时推荐尚缺且可买的散件',()=>{
 const path=purchases.Lux!
 const owned=[path[0]!,path[2]!,path[3]!]
 const suggest=(...allowed:string[])=>suggestPurchase(path,owned,itemById,id=>allowed.includes(id))
 assert.equal(suggest('1001','1058','3089'),'3089')
 assert.equal(suggest('1001','1058'),'1058')
 owned.push('1058')
 assert.equal(suggest('1058'),'1058')
 owned.push('1058')
 assert.equal(suggest('1058'),undefined)
 assert.equal(suggest('3089'),'3089')
 assert.equal(suggest(),undefined)
})
