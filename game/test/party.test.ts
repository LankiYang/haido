import assert from 'node:assert/strict'
import test from 'node:test'
import {PartyLineup,iceBridge} from '../pvp/lineup.ts'
import {Match,type Seat} from '../pvp/match.ts'
import type {WebSocket} from 'ws'
import {Sender} from '../../tools/server/src/sender.ts'
import type {PartyState} from '../shared/party.ts'

function join(m:Match,hero:string,token?:string){
 const messages:PartyState[]=[]
 const packets:Record<string,unknown>[]=[]
 const ws={readyState:1,bufferedAmount:0,closed:undefined as undefined|{code:number,reason:string},
  send(data:string){const v=JSON.parse(data);packets.push(v);if(v.type==='party')messages.push(v)},
  close(code:number,reason:string){ws.readyState=3;ws.closed={code,reason}}}
 const socket=ws as unknown as WebSocket
 const seat=m.join(socket,new Sender(socket),hero,{type:'hello',name:hero,token})
 return {seat:seat!,ws,state:()=>messages.at(-1)!,packets,token:()=>String(packets.find(v=>v.type==='battleSeat')?.token??''),joined:seat}
}
const add=(m:Match,s:Seat,team:0|1)=>m.receive(s,{type:'addBot',team})

test('新地图的队伍容量、英雄池和补位由配置决定',()=>{
 const heroes=['A','B','C','D','E','F','G']
 const lineup=new PartyLineup({rules:{map:'sample',title:'三人小队',capacity:6,minimum:2},heroes,botHeroes:heroes})
 const players=[{team:0 as const,hero:'A'}]
 assert(lineup.add(players,0)&&lineup.add(players,0))
 assert(!lineup.add(players,0))
 const chosen=lineup.bots[0]!.hero
 const all=[...players,{team:1 as const,hero:chosen}]
 lineup.reconcile(all)
 const result=lineup.complete(all)
 assert.equal(result.length,4)
 assert.equal(new Set([...all,...result].map(v=>v.hero)).size,6)
 assert.deepEqual(lineup.counts(all),[3,1])
})

test('房主权限移交，满队限制和重复删除，最后一名真人退出即解散',()=>{
 const m=new Match('AB1234',()=>{})
 const a=join(m,'Lux'),b=join(m,'Garen')
 add(m,b.seat,0)
 assert.equal(m.listing()!.bots,0)
 for(let i=0;i<7;i++)add(m,a.seat,1)
 assert.equal(m.listing()!.red,5)
 m.receive(a.seat,{type:'team',team:1})
 assert.equal(a.seat.team,0)
 const bot=b.state().members.find(v=>v.bot)!
 m.receive(b.seat,{type:'removeBot',id:bot.id,team:1})
 assert.equal(m.listing()!.bots,4)
 m.drop(a.seat)
 assert.equal(b.state().owner,b.seat.peer.id)
 for(let i=0;i<2;i++)m.receive(b.seat,{type:'removeBot',id:bot.id,team:1})
 assert.equal(m.listing()!.bots,3)
 for(let i=0;i<6;i++)add(m,b.seat,0)
 add(m,b.seat,1)
 assert(m.full)
 m.drop(b.seat)
 assert(!m.listing()&&m.disposable)
})

test('只需房主与一名手动人机即可开局，保留英雄与阵营，补齐后仅等待真人加载',()=>{
 const m=new Match('ABCDEF',()=>{})
 const a=join(m,'Garen')
 assert(!a.state().canStart)
 add(m,a.seat,1)
 assert(a.state().canStart)
 const bot=a.state().members.find(v=>v.bot)!
 m.receive(a.seat,{type:'start'})
 const roster=[...m.world!.players.values()]
 assert.equal(roster.length,iceBridge.rules.capacity)
 assert.equal(roster.filter(v=>v.bot).length,roster.length-1)
 assert(roster.some(v=>v.team===1&&v.hero===bot.hero&&v.bot))
 assert.equal(new Set(roster.map(p=>p.hero)).size,roster.length)
 m.receive(a.seat,{type:'battleReady',roomId:m.world!.roomId,round:1})
 assert(m.running)
 add(m,a.seat,0)
 assert.equal(m.lineup.bots.length,1)
})

test('加载期掉线保留席位并可凭重连票返回，超时后才解散',()=>{
 const m=new Match('LOAD01',()=>{})
 const a=join(m,'Garen'),b=join(m,'Lux')
 m.receive(a.seat,{type:'start'})
 assert(m.world&&!m.running)
 const ticket=b.token()
 assert.match(ticket,/^[0-9a-f]{48}$/)
 m.drop(b.seat)
 assert(!m.finished&&m.world&&!m.running)
 assert.equal(m.seats.size,1)
 m.receive(a.seat,{type:'battleReady',roomId:m.world!.roomId,round:1})
 assert(!m.running)
 const back=join(m,'Lux',ticket)
 assert(back.seat)
 assert.equal(back.seat.peer.id,b.seat.peer.id)
 assert(!m.finished&&!m.running)
 m.receive(back.seat,{type:'battleReady',roomId:m.world!.roomId,round:1})
 assert(m.running)
 const late=new Match('LOAD02',()=>{})
 const c=join(late,'Garen'),d=join(late,'Lux')
 late.receive(c.seat,{type:'start'})
 late.drop(d.seat)
 late.tick(late.deadline+1)
 assert(late.finished)
})

test('活跃旧连接拒绝抢座，失活或半开旧连接才允许持票顶替',()=>{
 const live=new Match('HALF01',()=>{})
 const a=join(live,'Garen'),b=join(live,'Lux')
 live.receive(a.seat,{type:'start'})
 live.receive(a.seat,{type:'battleReady',roomId:live.world!.roomId,round:1})
 live.receive(b.seat,{type:'battleReady',roomId:live.world!.roomId,round:1})
 assert(live.running)
 const ticket=b.token()
 b.seat.lastSeen=Date.now()
 const blocked=join(live,'Lux',ticket)
 assert.equal(blocked.joined,undefined)
 assert.equal(blocked.ws.closed?.code,4004)
 assert.equal(b.ws.readyState,1)
 assert.equal(live.seats.size,2)
 const stale=new Match('HALF02',()=>{})
 const c=join(stale,'Garen'),d=join(stale,'Lux')
 stale.receive(c.seat,{type:'start'})
 stale.receive(c.seat,{type:'battleReady',roomId:stale.world!.roomId,round:1})
 stale.receive(d.seat,{type:'battleReady',roomId:stale.world!.roomId,round:1})
 d.seat.lastSeen=Date.now()-6000
 const next=join(stale,'Lux',d.token())
 assert(next.joined)
 assert.equal(next.seat.peer.id,d.seat.peer.id)
 assert.equal(d.ws.closed?.code,4001)
 assert.equal(stale.seats.size,2)
})

test('加载断线不阻塞整局，暂代后仍能重连接管',()=>{
 const m=new Match('LOAD03',()=>{})
 const a=join(m,'Garen'),b=join(m,'Lux')
 m.receive(a.seat,{type:'start'})
 const ticket=b.token(),id=b.seat.peer.id
 m.drop(b.seat)
 m.receive(a.seat,{type:'battleReady',roomId:m.world!.roomId,round:1})
 m.tick(Date.now()+11000)
 assert(!m.running)
 m.tick(Date.now()+13000)
 assert(m.running&&m.world!.heroOf(id)!._bot)
 assert.deepEqual(a.packets.filter(p=>p.type==='loading').at(-1),{type:'loading',count:1,total:1})
 const back=join(m,'Lux',ticket)
 assert.equal(back.seat.peer.id,id)
 m.receive(back.seat,{type:'battleReady',roomId:m.world!.roomId,round:1})
 assert(!m.world!.heroOf(id)!._bot)
})

test('联机房间有人不选开局强化时，两队人机仍正常出发',()=>{
 const m=new Match('DRAFT1',()=>{})
 const a=join(m,'Garen')
 join(m,'Lux')
 m.receive(a.seat,{type:'start'})
 const world=m.world!
 for(let i=0;i<300;i++)world.advanceFrame()
 assert(world.heroOf(a.seat.peer.id)!.augmentSpawnWindow)
 const bots=[...world.players.values()].filter(p=>p.bot).map(p=>world.heroOf(p.peerId)!)
 assert(bots.some(u=>u.team===0&&u.x>220))
 assert(bots.some(u=>u.team===1&&u.x<2980))
})
