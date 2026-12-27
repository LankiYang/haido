import test from 'node:test'
import assert from 'node:assert/strict'
import type {WebSocket} from 'ws'
import {Match} from '../pvp/match.ts'
import {launchPool} from '../engine/roster.ts'
import {Sender} from '../../tools/server/src/sender.ts'
import {SnapshotWindow} from '../../tools/server/src/flow.ts'
import {applyDelta,buildPatch,DeltaClient,type SharedBody} from '../../tools/server/src/delta.ts'

test('确认窗口忽略旧包和无效序号，停读时每秒只允许一次探测',()=>{
 const w=new SnapshotWindow()
 for(let seq=10;seq<16;seq++)w.sent(seq,100)
 for(const seq of [9,16,NaN,Infinity])w.ack(seq)
 assert(!w.available(1099))
 assert(w.available(1100))
 w.sent(30,1100)
 w.ack(10)
 assert(!w.available(1101))
 w.ack(30)
 for(let seq=31;seq<37;seq++){
  assert(w.available(1200))
  w.sent(seq,1200)
 }
 assert(!w.available(1201))
 w.reset()
 assert(w.available(1202))
})

test('5v5 慢端跨帧追上最新状态，其他连接及旧客户端保持更新，局末强制结算',()=>{
 const m=new Match('ABC123',()=>{})
 const clients=launchPool.slice(0,10).map((hero,i)=>{
  const client=new DeltaClient()
  const log:string[]=[]
  const ws={readyState:1,OPEN:1,bufferedAmount:0,send(data:string){
   const msg=JSON.parse(data)
   if(msg.type==='state'||msg.type==='stateDelta'){
    assert(client.absorb(msg),'差分基线不匹配')
    log.push(msg.type)
   }
  }} as unknown as WebSocket
  const seat=m.join(ws,new Sender(ws),hero,{type:'hello',stateAck:i===9?undefined:1,deltaState:1})!
  return {client,seat,log,ack:()=>m.receive(seat,{type:'stateAck',seq:client.stateSequence})}
 })
 const slow=clients[0]!
 m.receive(slow.seat,{type:'start'})
 for(const c of clients)m.receive(c.seat,{type:'battleReady',roomId:m.world!.roomId,round:1})
 assert(m.running)
 const world=m.world!
 for(const {seat} of clients)m.receive(seat,{type:'attackMove',x:1500,y:0})
 for(let i=0;i<25;i++){
  for(const c of clients.slice(1,9))c.ack()
  m.store.step()
 }
 assert.equal(slow.log.length,7)
 for(const c of clients.slice(1))assert.equal(c.log.length,26)
 slow.ack()
 m.store.step()
 assert.equal(slow.log.at(-1),'stateDelta')
 assert.equal(slow.client.stateSequence,clients[1]!.client.stateSequence)
 const verify=()=>assert.deepEqual(slow.client.view,JSON.parse(JSON.stringify({
  ...world.snapshotShared(),local:world.localFor(slow.seat.peer.id)
 })))
 verify()
 m.store.step(false)
 m.receive(slow.seat,{type:'stateResync'})
 assert.equal(slow.log.at(-1),'state')
 verify()
 m.store.step()
 verify()
 for(let i=0;i<8;i++)m.store.step()
 assert(!slow.seat.peer.flow!.available(Date.now()))
 world.winner=1
 m.store.step()
 assert.equal(slow.client.view?.winner,1)
 assert.equal(slow.log.at(-1),'state')
})

test('差分兼容字段换序、可选键消失、活引用修改与字符串和对象相互切换',()=>{
 const nested={x:1}
 const row=(fields:object)=>({units:[{id:1,...fields}]}) as SharedBody
 const first=row({target:nested,buff:true,order:'idle'})
 const {next}=buildPatch(null,first)
 const initial=structuredClone(first)
 nested.x=2
 const second=row({order:'idle',target:nested,buff:undefined})
 const update=buildPatch(next,second)
 assert.deepEqual(applyDelta(initial,update.patch),JSON.parse(JSON.stringify(second)))
 const third=row({target:'{"x":2}',order:'idle'})
 const swap=buildPatch(update.next,third)
 assert.deepEqual(applyDelta(applyDelta(initial,update.patch),swap.patch),third)
 assert.deepEqual(applyDelta(third,buildPatch(swap.next,second).patch),JSON.parse(JSON.stringify(second)))
})
