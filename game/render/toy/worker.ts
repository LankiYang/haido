import {newToken,sanitizeName} from '../../../tools/server/src/ids.ts'
import {Store,type Peer} from '../../../tools/server/src/store.ts'
import type {ClientMessage,ServerMessage} from '../../shared/network.ts'
import type {WorkerInput,WorkerOutput,Launch} from '../../shared/toy-match.ts'
import {equipBots,finishChallenge,lineup} from '../../engine/challenge.ts'
import {GuidanceClock} from '../../engine/toy/timing.ts'
import {loadNavigation} from '../../engine/navgrid.ts'

const send=(data:WorkerOutput)=>globalThis.postMessage(data)
const fail=(message:string)=>send({op:'failed',error:message})
const store=new Store()
const guidance=new GuidanceClock()
let peer:Peer|undefined
let setup:Launch|undefined
let draws:number[]|undefined
let playing=false,paused=false,ended=false
let challengeId=''
let participated=false,nextShop=0,lastTick=0,clock=0
const session=()=>peer?.roomId?store.rooms.get(peer.roomId)?.world:null
function deliver(m:ServerMessage){
 send({op:'wire',message:JSON.stringify(m)})
 if(m.type==='state'&&m.game.winner!==null&&!ended&&peer){
  ended=true
  playing=false
  const world=session()
  const result=world&&finishChallenge(world,peer.id,challengeId,setup?.size)
  if(result)send({op:'ended',result:{...result,participated}})
 }
}

function welcome(m:ClientMessage&{type:'hello'}){
 const user=store.login({...m,token:'',name:setup?.name??m.name},deliver,()=>{})
 peer=user.peer
 deliver({type:'welcome',id:peer.id,name:peer.name,token:peer.token,resumed:false,protocol:15,
  roomPresenceVersion:1,customStatsVersion:1,analyticsVersion:2,customMode:1})
 store.sendLobby(peer)
}

function receive(m:ClientMessage){
 if(m.type==='hello'){
  if(!peer)welcome(m)
  return
 }
 if(!peer)return
 if(m.type==='match'){
  if(!setup||peer.roomId)return
  const {hero,summoners}=setup
  peer.name=sanitizeName(setup.name)||'冰桥旅人'
  ended=playing=paused=participated=false
  nextShop=1
  guidance.presented()
  challengeId=newToken()
  store.startChallenge(peer,hero,summoners,lineup(hero,Math.random,setup.size,draws))
  const world=session()
  if(world)equipBots(world)
  store.pushStateNow(peer)
  return
 }
 if(m.type==='leave'){
  playing=false
  store.handle(peer,m)
  return
 }
 // Closed format. No loadout editing, swapping teams, adding bots or
 // alternate room commands can contribute to this challenge.
 switch(m.type){
  case 'stateResync':store.handle(peer,m);return
  case 'ping':case 'battleReady':case 'stateAck':store.handle(peer,m);return
  case 'move':case 'stop':case 'steer':case 'cast':case 'attack':case 'attackMove':
   if(!paused&&playing&&!ended){
    if(m.type!=='stop'&&m.type!=='steer')participated=true
    store.handle(peer,m)
   }
   return
  case 'buy':case 'sell':case 'undo':case 'upgrade':case 'augment':case 'augmentReroll':case 'evolve':
   if(!ended){
    store.handle(peer,m)
    if(paused||m.type==='augment'||m.type==='augmentReroll')store.pushStateNow(peer)
   }
   return
  case 'mapPing':case 'useItem':case 'cannonEnter':case 'cannonLaunch':case 'cannonCancel':case 'mastery':
   if(!paused&&!ended)store.handle(peer,m)
 }
}
self.onmessage=(event:MessageEvent<WorkerInput>)=>{
 try{
  const e=event.data
  if(e.op==='presented'){guidance.presented();return}
  if(e.op==='play'){setup=e.loadout;draws=e.draws}
  if(e.op==='wire')receive(JSON.parse(e.message))
  if(e.op==='pause'){paused=e.paused;lastTick=performance.now()}
  if(e.op==='ready'&&session()&&!ended){lastTick=performance.now();playing=true}
 }catch(error){fail(String(error))}
}
setInterval(()=>{
 if(!playing||paused||ended)return
 try{
  const world=session()
  if(world){
   if(world.time>=nextShop){equipBots(world);nextShop=world.time+1}
  }
  const now=performance.now()
  const me=peer&&world?.heroOf(peer.id)
  const steering=!!(me?._alpha||me?._guide||me?._chapter?.steer)
  clock+=guidance.delta(Math.min(200,Math.max(0,now-lastTick)),steering)
  lastTick=now
  store.advance(clock)
 }catch(error){playing=false;fail(String(error))}
},16)
if(!loadNavigation().grid)fail('地图寻路数据缺失')
else send({op:'ready'})
