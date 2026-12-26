import {test} from 'node:test'
import assert from 'node:assert/strict'
import {battleOverlay,inventoryKey} from '../render/toy/shop-live.ts'

const panel=(id:string,sheet?:string)=>({id,dataset:{sheet}})
const sheet=(name:string)=>panel('sea-modal',name)
const shops=[panel('shopDialog'),sheet('shop')]
const draft=panel('augmentDialog')
const live={blocked:true,paused:false}
const paused={blocked:true,paused:true}

test('单机商店与选牌独占输入，同时继续对局',()=>{
 assert.deepEqual(battleOverlay(false,false,false,[]),{blocked:false,paused:false})
 for(const shop of shops){
  assert.deepEqual(battleOverlay(false,false,false,[shop]),live)
  assert.deepEqual(battleOverlay(false,false,false,[shop,draft]),live)
 }
 assert.deepEqual(battleOverlay(false,false,false,[draft]),live)
})
test('单机开局强化未选完时暂停，避免五人机在玩家读牌时先升到 7 级',()=>{
 assert.deepEqual(battleOverlay(false,false,false,[draft],true),paused)
 assert.deepEqual(battleOverlay(false,false,false,[draft],false),live)
 assert.deepEqual(battleOverlay(true,false,false,[draft],true),live)
})
test('后台、方向提示和其他弹窗的暂停优先于商店',()=>{
 for(const shop of shops){
  assert.deepEqual(battleOverlay(false,true,false,[shop]),paused)
  assert.deepEqual(battleOverlay(false,false,true,[shop]),paused)
  for(const other of ['menu','confirm','stats','build','guide'].map(sheet).concat(panel('helpDialog'))){
   assert.deepEqual(battleOverlay(false,false,false,[other,shop]),paused)
   assert.deepEqual(battleOverlay(false,false,false,[shop,other]),paused)
  }
 }
})
test('房间中断输入不会暂停模拟',()=>{
 for(const modal of [...shops,draft,sheet('menu'),sheet('stats')]){
  assert.deepEqual(battleOverlay(true,false,false,[modal]),live)
  assert.deepEqual(battleOverlay(true,true,true,[modal]),live)
 }
})
test('交易以装备和叠层变化为准，忽略金币自然增长',()=>{
 const g={items:['2003','1001'],itemStacks:{'2003':1},gold:100}
 const before=inventoryKey(g)
 g.gold+=8
 assert.equal(inventoryKey(g),before)
 g.itemStacks['2003']++
 assert.notEqual(inventoryKey(g),before)
 g.itemStacks['2003']--
 assert.equal(inventoryKey(g),before)
 g.items.reverse()
 assert.notEqual(inventoryKey(g),before)
 g.items.pop()
 assert.notEqual(inventoryKey(g),before)
})
