import {WebSocketServer,WebSocket} from 'ws'
import {Sender} from '../../tools/server/src/sender.ts'
import {newRoomId} from '../../tools/server/src/ids.ts'
import {iceBridge} from './lineup.ts'
import {vfxStats} from '../engine/vfx.ts'
import {loadNavigation} from '../engine/navgrid.ts'
import type {ClientMessage} from '../shared/network.ts'
import type {Directory} from '../shared/party.ts'
import {serve,prefix} from '../tools/toy/serve.ts'
import {output} from '../tools/toy/pack.ts'
import {pathToFileURL} from 'node:url'
import {FRAME_MS} from '../engine/session.ts'
import {Match,type Seat} from './match.ts'

export const heartbeatMs=8000
export const missedPongLimit=2
export function heartbeatStep(missed:number){
 // Tolerate one missed pong so a backgrounded phone or brief radio hop
 // is not treated as a dead socket. Two consecutive misses still reclaim it.
 if(missed>=missedPongLimit)return {terminate:true as const,missed}
 return {terminate:false as const,missed:missed+1}
}

export async function host(port=0){
 // Parse the shared manifests and navigation grid before accepting seats.
 // Otherwise the first attack blocks the match loop for every room.
 vfxStats()
 loadNavigation()
 const {server,url}=await serve(port,output,true)
 const wss=new WebSocketServer({server,path:prefix+'pvp',maxPayload:4096,
  // Reuse the downlink dictionary across adjacent snapshots only.
  perMessageDeflate:{clientNoContextTakeover:true,serverMaxWindowBits:14,
   concurrencyLimit:6,zlibDeflateOptions:{level:3,memLevel:5}}})
 const games=new Set<Match>()
 const browsing=new Set<WebSocket>()
 function directory(){
  const list:Directory={type:'rooms',rooms:[]}
  for(const game of games){
   const entry=game.listing()
   if(entry)list.rooms.push(entry)
  }
  return JSON.stringify(list)
 }
 // Changes are independent of the battle's 50 Hz simulation. Coalesce
 // joins and exits, and never send game snapshots to the directory.
 let pending:NodeJS.Timeout|undefined
 function publish(){
  if(pending||!browsing.size)return
  pending=setTimeout(()=>{
   pending=undefined
   const data=directory()
   for(const ws of browsing)if(ws.readyState===1){
    if(ws.bufferedAmount>262144)ws.terminate()
    else ws.send(data,{compress:false})
   }
  },80)
 }
 const missedPongs=new WeakMap<WebSocket,number>()
 const heartbeat=setInterval(()=>{
  for(const ws of wss.clients){
   if(ws.readyState!==1)continue
   const step=heartbeatStep(missedPongs.get(ws)??0)
   if(step.terminate){ws.terminate();continue}
   missedPongs.set(ws,step.missed)
   ws.ping()
  }
 },heartbeatMs)
 wss.on('connection',(ws,req)=>{
  if(wss.clients.size>240)return ws.close(1013,'连接数已满')
  ws.on('pong',()=>missedPongs.set(ws,0))
  const query=new URL(req.url!,url).searchParams
  ws.on('error',()=>ws.terminate())
  if(query.get('directory')==='1'){
   ws.on('message',()=>ws.close(1008))
   browsing.add(ws)
   ws.on('close',()=>browsing.delete(ws))
   ws.send(directory(),{compress:false})
   return
  }
  const hero=query.get('hero')??''
  const code=query.get('room')?.toUpperCase()
  if(code&&!(/^[0-9A-F]{6}$/.test(code)||code==='NEW'))return ws.close(4000,'房间码无效')
  if(!iceBridge.heroes.includes(hero))return ws.close(4000,'英雄未开放')
  const sender=new Sender(ws)
  let game:Match|undefined,seat:Seat|undefined
  const timeout=setTimeout(()=>ws.close(4000,'连接超时'),15000)
  ws.on('close',()=>{
   clearTimeout(timeout)
   sender.detached()
   if(game&&seat){
    game.drop(seat)
    if(game.disposable)games.delete(game)
   }
  })
  let last=Date.now(),credits=160
  ws.on('message',(data,binary)=>{
   const now=Date.now()
   credits=Math.min(160,credits+Math.max(0,now-last)*.08)-1
   last=now
   if(credits<0)return ws.close(1008,'操作过于频繁')
   if(binary)return ws.close(1003)
   try{
    const m:ClientMessage=JSON.parse(data.toString())
    if(!game||!seat){
     if(m.type!=='hello')return ws.close(1008)
     if(m.token){
      game=[...games].find(g=>g.owns(m.token!))
      if(!game)return ws.close(4003,'原对局已结束或席位已失效')
     }else if(code==='NEW'){
      if(games.size>=16)return ws.close(1013,'房间已满，请稍后再试')
      game=new Match(newRoomId(new Set([...games].map(g=>g.code))),publish)
     }else if(code){
      game=[...games].find(g=>g.code===code&&!g.finished)
      if(!game||!game.seats.size)return ws.close(4000,'房间已解散或房间码有误')
      if(game.world)return ws.close(4000,'房间已开始对局')
      if(game.full)return ws.close(4000,'房间已满')
     }else return ws.close(4000,'请选择房间或创建房间')
     games.add(game)
     seat=game.join(ws,sender,hero,m)
     if(seat)clearTimeout(timeout)
     return
    }
    if(!game.finished)game.receive(seat,m)
   }catch(error){console.warn(error);ws.close(1008)}
  })
 })
 const timer=setInterval(()=>{
  const now=Date.now()
  for(const g of games)try{
   g.tick(now)
   if(g.disposable)games.delete(g)
  }catch(error){console.error(error);g.abort('战场异常，请返回房间大厅')}
 // Poll within a quarter tick. Store.advance still owns the fixed step
 // and the snapshot budget, including catch-up after a delayed wakeup.
 },FRAME_MS/4)
 return {server,url,games,stop(){
  clearInterval(timer)
  clearInterval(heartbeat)
  clearTimeout(pending)
  browsing.clear()
  for(const ws of wss.clients)ws.terminate()
  wss.close()
  server.closeAllConnections()
  server.close()
 }}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {url}=await host(Number(process.argv[2]||5210))
 console.log('随时随地海斗 5v5 · '+url)
}
