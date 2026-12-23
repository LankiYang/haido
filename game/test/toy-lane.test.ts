import assert from 'node:assert/strict'
import test from 'node:test'
import {Store} from '../../tools/server/src/store.ts'
import {TOWER_RANGE} from '../engine/layout.ts'
import {ChallengeSession} from '../engine/toy/session.ts'

function lane(champion:string,blue:boolean){
 const store=new Store()
 const {peer}=store.login({type:'hello',name:'守方',protocol:15},()=>{},()=>{})
 const bots=blue?[champion,'Teemo','Lux','Jax','Vayne']:['Ahri','Teemo',champion,'Jax','Vayne']
 store.startChallenge(peer,blue?'Ahri':'Lux',['flash','heal'],bots)
 const w=store.rooms.get(peer.roomId!)!.world!
 assert(w instanceof ChallengeSession)
 const bot=w.units.find(v=>v.hero?.$hero===champion)!
 const defender=w.units.find(v=>v.hero?.$hero==='Lux')!
 const tower=w.units.find(v=>v.team===defender.team&&v.stage===0)!
 const dir=blue?-1:1
 w.nextWaveAt=100
 for(const u of w.units)if(u.kind==='hero'){
  u._ice!.earned=4
  Object.assign(u,{autoAttack:false,_botCd:500,order:'hold'})
 }
 const y=tower.y+(bot.id%3-1)*38
 const x=(distance:number)=>tower.x+dir*distance
 const depth=()=>dir*(bot.x-tower.x)
 Object.assign(bot,{x:x(TOWER_RANGE+38),y,_botCd:0})
 Object.assign(defender,{x:x(90),y,order:'attack',target:{$unit:bot.id}})
 const step=(frames:number)=>{for(let i=0;i<frames;i++)w.advanceFrame()}
 return {w,bot,defender,tower,x,depth,step}
}

for(const blue of [false,true]){
 const side=blue?'蓝方':'红方'
 test(side+'残血遇追击能继续退向己方塔，不在原塔外停住挨打',()=>{
  const {bot,depth,step}=lane('Garen',blue)
  bot.hp=bot.maxHp*.2
  bot.summoners=[]
  step(280)
  assert(depth()>490)
  assert(bot.alive)
 })
 test(side+'近战塔外遇到长手压制先撤，引出追兵后反打，不进塔',()=>{
  const {bot,defender,depth,step}=lane('Garen',blue)
  const start=depth(),hp=defender.hp
  step(50)
  assert(depth()>start+35)
  for(let n=0;n<250;n++){
   step(1)
   assert(depth()>TOWER_RANGE)
  }
  assert(defender.hp<hp)
  assert(bot.alive)
 })
 test(side+'远程在塔外反击守塔英雄，不进塔追人',()=>{
  const {defender,depth,step}=lane('Ashe',blue)
  const hp=defender.hp
  for(let n=0;n<150;n++){
   step(1)
   assert(depth()>TOWER_RANGE)
  }
  assert(defender.hp<hp)
 })
 test(side+'等兵进塔再推塔，防御塔锁定自己后撤出',()=>{
  const {w,bot,tower,defender,depth,x,step}=lane('Garen',blue)
  Object.assign(defender,{order:'hold',target:null,x:x(-450)})
  step(40)
  assert(depth()>TOWER_RANGE)
  const hp=tower.hp
  w.spawnMinion(bot.team,x(80),tower.y,1,blue?1:-1,'continuous')
  const minion=w.units.at(-1)!
  assert.equal(minion.kind,'minion')
  minion.hp=minion.maxHp=10000
  minion.damage=0
  step(155)
  assert(depth()<TOWER_RANGE)
  assert(tower.hp<hp)
  tower._towerFocus=bot.id
  bot._botCd=0
  step(1)
  assert.equal(bot.order,'move')
  for(let n=0;n<120&&depth()<=TOWER_RANGE;n++)step(1)
  assert(depth()>TOWER_RANGE)
 })
}
