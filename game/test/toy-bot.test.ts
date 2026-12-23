import test from 'node:test'
import assert from 'node:assert/strict'
import {Store} from '../../tools/server/src/store.ts'
import {botDecide,type BotHost} from '../engine/systems/bots.ts'
import {baseHeroUnit} from '../engine/systems/hero-template.ts'
import {draftState} from '../engine/toy/draft.ts'
import {isTargetable} from '../engine/systems/status.ts'
import {TOWER_RANGE} from '../engine/layout.ts'
import type {SimUnit} from '../engine/world-types.ts'

function setup(team:0|1){
 const units:SimUnit[]=[],casts:number[]=[]
 const dir=team===0?1:-1
 const x=(offset:number)=>1600+dir*offset
 function add(offset:number,kind='hero',side:0|1=team===0?1:0){
  const t=baseHeroUnit(side,x(offset),0,'Ashe')
  Object.assign(t,{id:units.length+1,kind,range:120,hero:{$hero:'Ashe'},radius:20,damage:70,
    hp:1000,maxHp:1000,mp:1000,skills:[5,5,5,5,5,5],spellRanks:[1,1,1,1],augmentSpawnWindow:false})
  units.push(t)
  return t
 }
 const bot=add(0,'hero',team)
 bot._ice=draftState()
 const host:BotHost & {time:number}={
  time:10,units,distFrozen:(a,b)=>Math.hypot(a.x-b.x,a.y-b.y),posFrozen:t=>t,
  targetable:t=>isTargetable(host,t),nextWaypoint:()=>({x:x(250),y:0}),
  nearestEnemy:()=>null,cast:(_,slot)=>{casts.push(slot)},syncSkillPoints:()=>{}
 }
 function decide(){botDecide(host,bot);return bot.target?.$unit}
 return {add,bot,host,x,casts,decide}
}

for(const team of [0,1] as const){
 const side=team?'红方':'蓝方'
 test(side+'跟进队友集火、优先残血，保留前摇，忽略隐身和不可选中目标',()=>{
  const {add,decide,bot}=setup(team)
  const near=add(90),focus=add(110),weak=add(123)
  focus._contributors=new Map([[add(-30,'hero',team).id,9.5]])
  assert.equal(decide(),focus.id)
  focus._contributors.clear()
  weak.hp=120
  assert.equal(decide(),weak.id)
  bot.attackWindup={targetId:near.id,start:9.9,until:10.1}
  assert.equal(decide(),near.id)
  bot.attackWindup=null
  weak.teemoStealth=true
  near.yiUntargetableUntil=11
  assert.equal(decide(),focus.id)
 })
 test(side+'长手只在后摇拉开近战，出手后恢复攻击',()=>{
  const {add,decide,bot,x}=setup(team)
  const melee=add(82)
  melee.range=35
  bot._atkCd=.9
  bot.attackWindup={targetId:melee.id,start:9.9,until:10.1}
  assert.equal(decide(),melee.id)
  bot.attackWindup=null
  assert.equal(decide(),undefined)
  assert.equal(bot.dest?.x,x(-36))
  bot._atkCd=.2
  assert.equal(decide(),melee.id)
 })
 test(side+'不追远敌，优先补刀，清完沿兵线走，能追近处残血',()=>{
  const {add,decide,bot,x,casts}=setup(team)
  const enemy=add(490),front=add(65,'minion'),last=add(95,'minion')
  last.hp=30
  bot.skills![3]=0
  assert.equal(decide(),last.id)
  assert.deepEqual(casts,[])
  last.alive=false
  assert.equal(decide(),front.id)
  front.alive=false
  assert.equal(decide(),undefined)
  assert.equal(bot.dest?.x,x(250))
  enemy.hp=120
  enemy.x=x(270)
  assert.equal(decide(),enemy.id)
 })
 test(side+'中路残血向己方塔退，接管后清除旧 A 地板指令，丢失追兵时不立刻回头',()=>{
  const {add,decide,bot,x,host}=setup(team)
  const home=add(-410,'tower',team)
  home.stage=0
  add(440,'tower').stage=0
  const attacker=add(115)
  bot.hp=210
  bot._attackPath={x:x(180),y:0}
  assert.equal(decide(),undefined)
  assert.equal(bot._attackPath,undefined)
  assert.equal(bot.dest?.x,x(-446))
  attacker.teemoStealth=true
  host.time+=.5
  decide()
  assert.equal(bot.dest?.x,x(-446))
  host.time+=2
  decide()
  assert.equal(bot.dest?.x,x(250))
 })
 test(side+'守方藏在塔后时可消耗，不能用位移跟进',()=>{
  const {add,decide,bot,casts}=setup(team)
  const tower=add(TOWER_RANGE+38,'tower')
  tower.stage=0
  add(218)
  bot.skills![1]=0
  assert.equal(decide(),undefined)
  assert.deepEqual(casts,[1])
  bot.hero={$hero:'Ryze'}
  bot.skills=[5,5,5,0,5,5]
  assert.equal(decide(),undefined)
  assert.deepEqual(casts,[1])
 })
 test(side+'塔前远程优先清安全范围的兵，射程足够可隔圈点塔，短手不会跟进',()=>{
  const {add,decide,bot}=setup(team)
  const tower=add(TOWER_RANGE+38,'tower')
  tower.stage=0
  tower.radius=35
  bot.range=127
  const wave=add(90,'minion')
  assert.equal(decide(),wave.id)
  wave.alive=false
  assert.equal(decide(),tower.id)
  bot.range=35
  assert.equal(decide(),undefined)
  assert.equal(bot.order,'move')
  assert(Math.abs(bot.dest!.x-tower.x)>TOWER_RANGE)
 })
}

test('冰桥实战两侧无兵且无人守塔时，艾希可持续拆塔且不进射程',()=>{
 for(const team of [0,1]){
  const store=new Store()
  const {peer}=store.login({type:'hello',name:'测试'},()=>{},()=>{})
  const bots=team?['Garen','Vayne','Ashe','Jax','Ryze']:['Ashe','Vayne','Garen','Jax','Ryze']
  store.startChallenge(peer,'Lux',['flash','heal'],bots)
  const world=store.rooms.get(peer.roomId!)!.world!
  const tower=world.units.find(v=>v.team!==team&&v.stage===0)!
  const bot=world.units.find(t=>t.hero?.$hero==='Ashe')!
  assert.equal(bot.team,team)
  for(const u of world.units)if(u.kind==='hero'){
   u._ice!.earned=4
   Object.assign(u,{autoAttack:false,_botCd:500,order:'hold'})
  }
  world.nextWaveAt=100
  Object.assign(bot,{x:tower.x+(team?1:-1)*(TOWER_RANGE+38),y:tower.y,_botCd:0})
  for(let i=0;i<270;i++){
   world.advanceFrame()
   assert(Math.hypot(bot.x-tower.x,bot.y-tower.y)>TOWER_RANGE)
  }
  assert(tower.maxHp-tower.hp>bot.damage!)
  assert.equal(bot.hp,bot.maxHp)
 }
})

test('悠米在可选且够得着的队友中优先支援血量比例最低者',()=>{
 const {bot,add,host,decide}=setup(0)
 bot.hero={$hero:'Yuumi'}
 bot.skills![1]=0
 add(100)
 add(20,'hero',0).hp=350
 const wounded=add(-80,'hero',0)
 wounded.hp=180
 add(-300,'hero',0).hp=10
 let target=0
 host.cast=(_,slot,_x,_y,id)=>{assert.equal(slot,1);target=id}
 decide()
 assert.equal(target,wounded.id)
})
