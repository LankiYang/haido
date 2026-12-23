import {WebSocketServer,WebSocket} from 'ws'
import {Sender} from '../../tools/server/src/sender.ts'
import {newRoomId} from '../../tools/server/src/ids.ts'
import {launchPool} from '../engine/roster.ts'
import {vfxStats} from '../engine/vfx.ts'
import {loadNavigation} from '../engine/navgrid.ts'
import type {ClientMessage} from '../shared/network.ts'
import type {Directory} from '../shared/party.ts'
import {serve,prefix} from '../tools/toy/serve.ts'
import {output} from '../tools/toy/pack.ts'
import {pathToFileURL} from 'node:url'
import {Match,type Seat} from './match.ts'

export async function host(port=0){
 // Parse the shared manifests and navigation grid before accepting seats.
 // Otherwise the first attack blocks the match loop for every room.
 vfxStats()
 loadNavigation()
 const {server,url}=await serve(port,output,true)
 const wss=new WebSocketServer({server,path:prefix+'pvp',maxPayload:4096})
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
    else ws.send(data)
   }
  },80)
 }
 const awaitingPong=new WeakSet<WebSocket>()
 const heartbeat=setInterval(()=>{
  for(const ws of wss.clients){
   if(ws.readyState!==1)continue
   if(awaitingPong.has(ws)){ws.terminate();continue}
   awaitingPong.add(ws)
   ws.ping()
  }
 },15000)
 wss.on('connection',(ws,req)=>{
  ws.on('pong',()=>awaitingPong.delete(ws))
  const query=new URL(req.url!,url).searchParams
  ws.on('error',()=>ws.terminate())
  if(query.get('directory')==='1'){
   browsing.add(ws)
   ws.on('close',()=>browsing.delete(ws))
   ws.send(directory())
   return
  }
  const hero=query.get('hero')??''
  const code=query.get('room')?.toUpperCase()
  if(code&&!(/^[0-9A-F]{6}$/.test(code)||code==='NEW'))return ws.close(4000,'房间码无效')
  if(!launchPool.includes(hero))return ws.close(4000,'英雄未开放')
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
  ws.on('message',(data,binary)=>{
   if(binary)return ws.close(1003)
   try{
    const m:ClientMessage=JSON.parse(data.toString())
    if(!game||!seat){
     if(m.type!=='hello')return ws.close(1008)
     if(m.token){
      game=[...games].find(g=>g.owns(m.token!))
      if(!game)return ws.close(4003,'原对局已结束或席位已失效')
     }else if(code==='NEW'){
      game=new Match(newRoomId(new Set([...games].map(g=>g.code))),publish)
     }else if(code){
      game=[...games].find(g=>g.code===code&&!g.finished)
      if(!game||!game.seats.size)return ws.close(4000,'房间已解散或房间码有误')
      if(game.world)return ws.close(4000,'房间已开始对局')
      if(game.seats.size>=10)return ws.close(4000,'房间已满')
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
 },15)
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
