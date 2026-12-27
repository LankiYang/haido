import {SnapshotWindow} from '../../tools/server/src/flow.ts'
import {PartyLineup,iceBridge,type Arena} from './lineup.ts'
import type {WebSocket} from 'ws'
import {Store,type Peer} from '../../tools/server/src/store.ts'
import {sanitizeName} from '../../tools/server/src/ids.ts'
import {equipBots,finishChallenge} from '../engine/challenge.ts'
import type {Session} from '../engine/session.ts'
import type {ClientMessage,ClientHello,Team} from '../shared/network.ts'
import type {PartyState,RoomListing} from '../shared/party.ts'
import type {Sender} from '../../tools/server/src/sender.ts'

export type Seat={peer:Peer,hero:string,ws:WebSocket,team:Team,ready:boolean,lastSeen:number}
type Reservation={id:number,hero:string,expires:number}
export const graceMs=90000
export const loadMs=90000
export const loadReconnectMs=12000
const allowed=new Set(['move','steer','stop','attack','attackMove','cast','buy','sell','undo','useItem','upgrade','augment','augmentReroll','cannonEnter','cannonLaunch','cannonCancel','mapPing','mastery'])
export class Match{
 readonly code:string
 private changed:()=>void
 readonly lineup:PartyLineup
 constructor(code:string,changed:()=>void,arena:Arena=iceBridge){
  this.code=code
  this.changed=changed
  this.lineup=new PartyLineup(arena)
 }
 get full(){return this.seats.size+this.lineup.bots.length>=this.lineup.arena.rules.capacity}
 listing():RoomListing|undefined{
  if(this.world||this.finished)return
  const [owner]=this.seats
  if(!owner)return
  const [blue,red]=this.lineup.counts(this.seats)
  return {code:this.code,owner:owner.peer.name,hero:owner.hero,blue,red,bots:this.lineup.bots.length,rules:this.lineup.arena.rules}
 }
 store=new Store()
 seats=new Set<Seat>()
 // Only a started match issues a ticket. A reservation never retains a
 // closed WebSocket. The token is delivered only to that seat, never in
 // the room, URL or shared snapshot.
 private tickets=new Map<string,Reservation>()
 private participants=new Set<number>()
 get disposable(){return !this.seats.size&&(this.finished||!this.tickets.size)}
 owns(token:string){return this.tickets.has(token)}
 world?:Session
 running=false
 finished=false
 deadline=0
 shop=0
 loadSize=0
 private away=new Map<number,number>()
 join(ws:WebSocket,sender:Sender,hero:string,hello:ClientHello){
  const token=hello.token
  const reservation=token?this.tickets.get(token):undefined
  const old=reservation&&this.store.peers.get(reservation.id)
  const room=this.world&&this.store.rooms.get(this.world.roomId)
  const player=old&&room?.players.get(old.id)
  if(token){
   if(!reservation||!old||!player||reservation.hero!==hero||reservation.expires<=Date.now()||
    !this.world||this.finished||room?.phase!=='playing'){
    ws.close(4003,'原对局已结束或席位已失效')
    return
   }
   const prior=[...this.seats].find(s=>s.peer===old)
   // Keep a still-active socket. A half-open link stops updating lastSeen,
   // so a later retry can take the seat after the short activity window.
   if(prior&&prior.ws.readyState===1&&Date.now()-prior.lastSeen<5000){
    ws.close(4004,'原连接仍在线')
    return
   }
   if(prior){
    this.drop(prior)
    prior.ws.close(4001,'对局已在新连接恢复')
   }
  }
  if(!token&&(this.full||this.world||!this.lineup.arena.heroes.includes(hero))){
   ws.close(4000,'无法加入房间')
   return
  }
  const {peer,resumed}=this.store.login({type:'hello',name:old?.name||sanitizeName(hello.name)||'冰桥旅人',
    token,deltaState:hello.deltaState},msg=>sender.send(msg),(code,reason)=>sender.close(code,reason))
  if(hello.stateAck===1)peer.flow=new SnapshotWindow()
  if(token&&(!resumed||peer.id!==reservation?.id))throw Error('恢复席位失败')
  const [blue,red]=this.lineup.counts(this.seats)
  const team=player?.team??(blue<=red?0:1)
  const seat:Seat={ws,peer,hero,team,ready:false,lastSeen:Date.now()}
  this.away.delete(peer.id)
  this.seats.add(seat)
  if(!this.world)this.lineup.reconcile(this.seats)
  peer.send({type:'welcome',id:peer.id,name:peer.name,token:'',resumed,protocol:15,roomPresenceVersion:1,customStatsVersion:1,analyticsVersion:2,customMode:1})
  if(resumed&&player&&room){
   player.connected=true
   player.presence={state:'playing'}
   this.store.pushRoom(room)
   this.store.pushStateNow(peer)
   if(!this.running){
    this.grant(seat,this.deadline)
    this.status()
   }
  }else this.status()
  return seat
 }
 private claim(s:Seat){
  const {id}=s.peer
  const actor=this.world!.heroOf(id)!
  // Until the client has loaded the scene it only receives snapshots.
  // A returning client must never inject actions while AI is in control.
  s.ready=true
  if(actor._bot){
   // Discard the stand-in's route without interrupting a cast or dash.
   actor.dest=null
   actor.target=null
   delete actor._attackPath
   actor.order='idle'
   if(actor._alpha)actor._alpha.resume=false
  }
  actor.player=true
  actor._bot=false
  this.grant(s,Infinity)
 }
 private grant(s:Seat,expires:number){
  const token=s.peer.token
  this.tickets.set(token,{id:s.peer.id,hero:s.hero,expires})
  if(s.ws.readyState===1)s.ws.send(JSON.stringify({type:'battleSeat',token}),{compress:false})
 }
 status(){
  const seats=[...this.seats]
  if(!this.world){
   this.changed()
   const members=seats.map(s=>({id:s.peer.id,hero:s.hero,name:s.peer.name,team:s.team}))
   const owner=members[0]?.id
   if(!owner)return
   for(const s of seats)if(s.ws.readyState===1){
    const msg:PartyState={type:'party',self:s.peer.id,owner,code:this.code,rules:this.lineup.arena.rules,members:[...members,...this.lineup.bots],canStart:this.canStart()}
    s.ws.send(JSON.stringify(msg),{compress:false})
   }
   return
  }
  const count=seats.filter(s=>s.ready).length
  const total=this.running?seats.length:this.loadSize||seats.length
  for(const s of seats)if(s.ws.readyState===1)s.ws.send(JSON.stringify({type:'loading',count,total}),{compress:false})
 }
 private canStart(){
  const seats=[...this.seats]
  return seats.length+this.lineup.bots.length>=this.lineup.arena.rules.minimum&&seats.every(s=>s.ws.readyState===1)
 }
 private start(){
  this.world=this.store.startParty([...this.seats],this.lineup.complete(this.seats),this.lineup.arena.rules.capacity)
  this.changed()
  this.loadSize=this.seats.size
  this.deadline=Date.now()+loadMs
  // Issue reconnect tickets as soon as the match starts so a refresh during
  // loading can reclaim the same seat instead of dissolving the room.
  for(const seat of this.seats)this.grant(seat,this.deadline)
  this.status()
 }
 abort(reason:string){
  this.finished=true
  this.changed()
  this.tickets.clear()
  for(const {ws} of this.seats)ws.close(4000,reason)
 }
 receive(s:Seat,m:ClientMessage){
  if(!this.seats.has(s))return
  s.lastSeen=Date.now()
  const {peer}=s
  if(m.type==='ping'||m.type==='stateAck'||m.type==='stateResync')return this.store.handle(peer,m)
  if(m.type==='leave'){
   this.tickets.delete(peer.token)
   const loading=!!this.world&&!this.running
   s.ws.close(1000,'已退出')
   if(loading)this.abort('有人在加载时离开，请返回房间大厅')
   return
  }
  if(!this.world){
   if(m.type==='team'&&(m.team===0||m.team===1)&&s.team!==m.team&&this.lineup.counts(this.seats)[m.team]<this.lineup.teamSize){
    s.team=m.team
    this.status()
   }
   if(s!==this.seats.values().next().value)return
   if(m.type==='addBot'&&this.lineup.add(this.seats,m.team))this.status()
   if(m.type==='removeBot'&&this.lineup.remove(m.team,m.id))this.status()
   if(m.type==='start'&&this.canStart())this.start()
   return
  }
  if(!this.running){
   if(m.type==='battleReady'&&!s.ready){
    s.ready=true
    this.tryStart(Date.now())
    this.status()
   }
   return
  }
  if(!s.ready){
   if(m.type==='battleReady'&&this.tickets.has(peer.token)){
    this.claim(s)
    this.store.pushStateNow(peer)
   }
   return
  }
  if(!allowed.has(m.type))return
  if(m.type==='move'||m.type==='cast'||m.type==='attack'||m.type==='attackMove'||
    m.type==='steer'&&Number.isFinite(m.x)&&Number.isFinite(m.y)&&(m.x!==0||m.y!==0)){
   this.participants.add(peer.id)
  }
  this.store.handle(peer,m)
 }
 drop(seat:Seat){
  if(!this.seats.delete(seat))return
  const ticket=this.tickets.get(seat.peer.token)
  if(ticket)ticket.expires=this.running?Date.now()+graceMs:this.deadline
  if(this.world)this.store.logout(seat.peer,!this.finished&&this.tickets.size>0)
  else this.store.forgetQueued(seat.peer)
  if(this.finished)return
  if(!this.world){this.status();return}
  if(!this.running){
   this.away.set(seat.peer.id,Date.now()+loadReconnectMs)
   this.status()
   return
  }
  const slot=this.world.players.get(seat.peer.id),hero=this.world.heroOf(seat.peer.id)
  if(slot&&hero){
   // A stand-in can fight but cannot spend the player's gold, skill
   // points or draft choices while their ticket is valid.
   slot.bot=!ticket
   hero.player=false
   hero._bot=true
   if(hero.cannonState?.phase==='aim')this.world.cannonCancel(slot.peerId)
  }
 }
 private tryStart(now:number){
  if(!this.seats.size||this.seats.size+this.away.size!==this.loadSize)return
  for(const seat of this.seats)if(!seat.ready)return
  for(const until of this.away.values())if(now<until&&now<this.deadline)return
  // Only disconnected seats get a stand-in. Connected clients still need to load.
  for(const id of this.away.keys()){
   const actor=this.world!.heroOf(id)!
   actor.player=false
   actor._bot=true
   const peer=this.store.peers.get(id)
   const ticket=peer&&this.tickets.get(peer.token)
   if(ticket)ticket.expires=now+graceMs
  }
  this.away.clear()
  this.running=true
  for(const seat of this.seats)this.claim(seat)
 }
 tick(now=Date.now()){
  const world=this.world
  if(!world||this.finished)return
  if(!this.running){
   if(this.away.size)this.tryStart(now)
   if(this.running)this.status()
   else if(now>this.deadline)this.abort('加载超时，请返回房间大厅')
   return
  }
  for(const [key,r] of this.tickets){
   if(now<r.expires)continue
   this.tickets.delete(key)
   const slot=world.players.get(r.id)
   if(slot)slot.bot=true
   const waiting=[...this.seats].find(s=>s.peer.id===r.id)
   if(waiting)waiting.ws.close(4003,'重连时间已过')
  }
  if(!this.seats.size)return
  if(world.time>=this.shop){equipBots(world);this.shop=world.time+1}
  this.store.advance()
  if(this.store.rooms.get(world.roomId)?.phase!=='ended')return
  this.finished=true
  this.tickets.clear()
  for(const {peer,ws} of this.seats){
   const result=finishChallenge(world,peer.id,world.roomId,this.lineup.arena.rules.capacity)
   if(result&&ws.readyState===1){
    result.participated=this.participants.has(peer.id)
    ws.send(JSON.stringify({type:'result',result}),{compress:false})
    ws.close(1000,'对局已结束')
   }
  }
 }
}
