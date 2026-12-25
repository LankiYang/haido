import type {BattleResult,WorkerInput} from '../../shared/toy-match.ts'
import type {PartyState} from '../../shared/party.ts'

export function roomEndpoint(){
 const remote=document.documentElement.dataset.pvp
 if(remote)return new URL(remote)
 const local=new URL('./pvp',location.href)
 local.protocol=location.protocol==='https:'?'wss:':'ws:'
 return local
}
export const roomsAvailable=document.documentElement.hasAttribute('data-pvp')
type Ticket={hero:string,token:string,owner?:string}
type Events={
 welcome:()=>void,done:(r:BattleResult)=>void,status:(n:number,total:number)=>void,
 party:(state:PartyState)=>void,
 owner:(token:string)=>Promise<string|undefined>,
 retry:(attempt:number)=>void,restored:()=>void,failed:(e:string)=>void
}
// Keep the credential tab-local. Two players testing in one browser must
// never overwrite each other's seat. The standalone Worker has no ticket.
const key='haido.seat.'+(document.documentElement.dataset.pvp||'five')
export function savedSeat():Ticket|undefined{
 if(!roomsAvailable)return
 try{
  const seat=JSON.parse(sessionStorage.getItem(key)??'null')
  if(typeof seat?.hero==='string'&&typeof seat.token==='string'&&/^[0-9a-f]{48}$/.test(seat.token))return seat
 }catch{/* Storage may be disabled by a host. */}
}
function remember(ticket?:Ticket){
 try{
  if(ticket)sessionStorage.setItem(key,JSON.stringify(ticket))
  else sessionStorage.removeItem(key)
 }catch{/* The in-memory ticket can still recover brief outages. */}
}

export class OnlineLink{
 private ws!:WebSocket
 private events:Events
 private url:URL
 private hero:string
 private token?:string
 private ended=false
 private ready=false
 private welcomed=false
 private synced=false
 private attempts=0
 private since=0
 private lastPacket=0
 private retryTimer=0
 private watch=0
 onopen?:()=>void
 onmessage?:(e:{data:string})=>void
 onclose?:(e:{code:number})=>void
 get readyState(){return this.ws.readyState}
 get bufferedAmount(){return this.ws.bufferedAmount}
 constructor(hero:string,events:Events,room?:string){
  this.hero=hero
  this.events=events
  const ticket=savedSeat()
  if(ticket?.hero===hero)this.token=ticket.token
  const url=this.url=roomEndpoint()
  url.searchParams.set('hero',hero)
  if(room&&!this.token)url.searchParams.set('room',room)
  this.open()
 }
 private open(){
  if(this.ended)return
  const ws=this.ws=new WebSocket(this.url)
  this.welcomed=this.synced=false
  this.lastPacket=Date.now()
  this.watch=window.setInterval(()=>{
   // A mobile network change does not always cause a prompt close event.
   // Server snapshots arrive continuously once the match has started.
   if(!this.token||document.hidden||Date.now()-this.lastPacket<6500)return
   ws.onopen=ws.onmessage=ws.onclose=null
   ws.close()
   this.disconnected(1006,'网络无响应')
  },1500)
  ws.onopen=()=>{if(ws===this.ws)this.onopen?.()}
  ws.onmessage=({data})=>{
   if(this.ended||ws!==this.ws)return
   this.lastPacket=Date.now()
   if(data.startsWith('{"type":"loading"')){
    const m=JSON.parse(data)
    this.events.status(m.count,m.total)
    return
   }
   if(data.startsWith('{"type":"party"'))return this.events.party(JSON.parse(data))
   if(data.startsWith('{"type":"battleSeat"')){
    const recovered=!!this.token
    const token:string=JSON.parse(data).token
    if(this.token===token&&this.synced)return
    this.token=token
    const previous=savedSeat()
    const ticket:Ticket={hero:this.hero,token}
    if(previous?.token===token)ticket.owner=previous.owner
    remember(ticket)
    if(!recovered)void this.events.owner(token).then(owner=>{
     if(owner&&!this.ended&&savedSeat()?.token===token)remember({...ticket,owner})
    }).catch(()=>{/* A missing account binding never blocks a reconnect. */})
    this.since=this.attempts=0
    this.synced=true
    if(recovered)this.events.restored()
    return
   }
   if(data.startsWith('{"type":"result"')){
    this.stop()
    return this.events.done(JSON.parse(data).result)
   }
   if(data.startsWith('{"type":"welcome"')){
    if(this.token&&!JSON.parse(data).resumed){
     ws.close()
     this.disconnected(4003,'原对局无法恢复')
     return
    }
    this.welcomed=true
    this.onmessage?.({data})
    this.events.welcome()
    if(this.ready)this.post({op:'ready'})
    return
   }
   this.onmessage?.({data})
  }
  ws.onclose=e=>{
   if(!this.ended&&ws===this.ws)this.disconnected(e.code,e.reason)
  }
 }
 private disconnected(code:number,reason:string){
  window.clearInterval(this.watch)
  this.welcomed=this.synced=false
  this.since||=Date.now()
  const elapsed=Date.now()-this.since
  const temporary=code===1006||code===1001||code===1012||code===1013||code===4004&&elapsed<20000
  if(this.token&&temporary&&elapsed<90000){
   const delay=Math.min(5000,400*2**Math.min(this.attempts,4))
   this.events.retry(++this.attempts)
   this.retryTimer=window.setTimeout(()=>this.open(),delay)
   return
  }
  this.stop()
  this.events.failed(reason||'连接已断开，请返回选人')
  // Do not let the underlying desktop client start its own queue on error.
  this.onclose?.({code:4002})
 }
 private stop(){
  this.ended=true
  window.clearTimeout(this.retryTimer)
  window.clearInterval(this.watch)
  remember()
 }
 play(){}
 post(event:WorkerInput){
  if(event.op!=='ready')return
  this.ready=true
  if(this.welcomed&&this.ws.readyState===1)this.ws.send('{"type":"battleReady"}')
 }
 send(message:string){
  if(this.ended||this.ws.readyState!==1)return
  const m=JSON.parse(message)
  if(m.type==='hello'){
   if(this.token)m.token=this.token
   this.ws.send(JSON.stringify(m))
   return
  }
  // Never replay old taps on a new socket or requeue a returning player.
  if(!this.welcomed||m.type==='battleReady'||m.type==='match')return
  if(this.token&&!this.synced&&!['stateAck','stateResync','ping'].includes(m.type))return
  this.ws.send(message)
 }
 leave(){
  if(this.ended)return
  if(this.welcomed&&this.ws.readyState===1)this.ws.send('{"type":"leave"}')
  this.stop()
  this.ws.close()
 }
 close(){
  this.leave()
  // The original transport clears its heartbeat and pending connect timeout
  // here. An intentional switch to the Worker must not schedule a reconnect.
  this.onclose?.({code:1000})
  this.onclose=undefined
 }
}
