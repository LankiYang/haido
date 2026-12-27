import assert from 'node:assert/strict'
import test from 'node:test'
import {Store} from '../../tools/server/src/store.ts'
import {launchPool} from '../engine/roster.ts'
import type {Team} from '../shared/network.ts'

function lane(size=10){
 const store=new Store()
 const seats=launchPool.slice(0,size).map((hero,i)=>({
  hero,team:(i%2) as Team,peer:store.login({type:'hello',name:hero},()=>{},()=>{}).peer
 }))
 const w=store.startParty(seats,[],size)
 w.time=20
 w.nextWaveAt=1000 // Spawn the waves explicitly on either side of the fight.
 const side=(team:Team)=>w.units.filter(u=>u.kind==='hero'&&u.team===team)
 const blue=side(0),red=side(1)
 for(const u of [...blue,...red]){
  u.x=u.netX=u.team?1630:1570
  u.y=u.netY=0
  u.autoAttack=false
  u.order='hold'
 }
 const clear=(team:Team,wave=1,count=5)=>{
  const tower=w.units.find(u=>u.team!==team&&u.kind==='tower')!
  for(let i=0;i<count;i++){
   w.spawnMinion(team,1600,0,wave,team?-1:1,i<3?'continuous':'continuousCaster')
   w.applyDamage(w.units.at(-1)!,99999,'true',tower)
  }
  w.advanceFrame()
 }
 const wipe=()=>{
  for(const victim of red){
   for(const ally of blue.slice(1))w.applyDamage(victim,2,'true',ally)
   w.applyDamage(victim,99999,'true',blue[0])
   w.advanceFrame()
  }
 }
 const earned=(team:Team)=>[...w.players.values()].filter(p=>p.team===team)
  .map(p=>Math.round(p.gold-1400-8*(w.time-20)))
 return {w,blue,red,clear,wipe,earned}
}

for(const size of [6,10])for(const before of [true,false]){
 test(size+' 人首团全灭，'+(before?'先清线':'后清线')+'只领先一级，阵亡方可吃到塔下部分经验',()=>{
  const {blue,red,clear,wipe,earned}=lane(size)
  if(before)clear(1)
  wipe()
  if(!before)clear(1)
  const kills=size/2
  assert(blue.every(u=>u.level===4&&u.xp===100+40*kills))
  assert(red.every(u=>!u.alive&&u.level===3&&u.xp===0))
  const [killer,...assistants]=earned(0)
  assert.equal(killer,kills*160)
  assert(assistants.every(g=>g===80*kills/(kills-1)))
  clear(0)
  assert(red.every(u=>!u.alive&&u.hp===0&&u.level===4&&u.xp===0))
  assert(earned(1).every(g=>g===0))
 })
}

test('同帧互换人头，双方阵亡时对称结算，不重复补经验',()=>{
 const {w,blue,red,clear,earned}=lane()
 w.applyDamage(blue[0]!,99999,'true',red[0])
 w.applyDamage(red[0]!,99999,'true',blue[0])
 w.advanceFrame()
 clear(1)
 clear(0)
 for(const side of [blue,red]){
  assert(!side[0]!.alive)
  assert.equal(side[0]!.xp,0)
  assert(side.slice(1).every(u=>u.level===4&&u.xp===140))
 }
 assert.deepEqual(earned(0),earned(1))
})

test('返场保护按死亡计时，在线吃兵不叠加，未参战的泉水玩家不分经验',()=>{
 const {w,red,blue,clear}=lane()
 const victim=red[0]!,idle=red[1]!
 idle.x=idle.netX=3150
 w.applyDamage(victim,99999,'true',blue[0])
 w.advanceFrame()
 for(let i=0;i<600;i++)w.advanceFrame()
 assert(victim.alive)
 clear(0,1,1)
 assert.equal(victim.xp,60)
 assert.equal(idle.xp,0)
 victim.x=victim.netX=1620
 clear(0,2,1)
 assert.equal(victim.xp,155)
 victim.x=victim.netX=3150
 w.time=41
 clear(0,3,1)
 assert.equal(victim.xp,155)
})

test('第四波兵线恢复常规收益，十级英雄保留赏金并限制经验，阵亡不再分享兵线',()=>{
 const {w,blue,red,clear,earned}=lane()
 w.setLevel(red[0]!.netPeerId!,10)
 w.applyDamage(red[0]!,99999,'true',blue[0])
 w.advanceFrame()
 assert.equal(earned(0)[0],300)
 assert(blue.every(u=>u.xp===110))
 clear(0,4,1)
 assert.equal(red[0]!.xp,0)
 assert.equal(red[1]!.xp,125)
})
