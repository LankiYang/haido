// Run from game/ with node pvp/flow-check.ts. Always use an ephemeral
// loopback host, never the room endpoint from a published build.
import {WebSocket} from 'ws'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {DeltaClient} from '../../tools/server/src/delta.ts'
import {launchPool} from '../engine/roster.ts'
import {host} from './server.ts'

const h=await host()
const sockets:WebSocket[]=[]
let room='NEW'
type Player={ws:WebSocket,frames:number,time:number,send:(message:object)=>void}
async function join(hero:string){
 const ws=new WebSocket(h.url.replace('http:','ws:')+'pvp?room='+room+'&hero='+hero)
 sockets.push(ws)
 const decoder=new DeltaClient()
 const player:Player={ws,frames:0,time:0,send:m=>ws.send(JSON.stringify(m))}
 await new Promise<void>((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(Error('加入房间超时')),5000)
  ws.once('open',()=>player.send({type:'hello',name:hero,deltaState:1,stateAck:1}))
  ws.on('error',reject)
  ws.on('message',data=>{
   const m=JSON.parse(data.toString())
   if(m.type==='party'){
    room=m.code
    clearTimeout(timeout)
    resolve()
   }
   if(m.type!=='state'&&m.type!=='stateDelta')return
   const view=decoder.absorb(m)
   assert(view,'收到无法重建的增量包')
   player.time=Number(view.time)
   if(player.frames++===0)player.send({type:'battleReady'})
   player.send({type:'stateAck',seq:m.seq})
  })
 })
 return player
}

try{
 const players:Player[]=[]
 for(const hero of launchPool.slice(0,10))players.push(await join(hero))
 const slow=players[0]!,others=players.slice(1)
 slow.send({type:'start'})
 await sleep(600)
 players.forEach((p,i)=>p.send({type:'attackMove',x:i%2?1400:1600,y:0}))
 await sleep(1300)
 const start=others.map(p=>p.frames)
 slow.ws.pause()
 await sleep(4000)
 const normal=others.map((p,i)=>p.frames-start[i]!)
 const target=others[0]!.time
 let stale=0
 const count=()=>{if(slow.time<target-.08)stale++}
 slow.ws.on('message',count)
 slow.ws.resume()
 await sleep(1100)
 slow.ws.off('message',count)
 const skew=Math.abs(others[0]!.time-slow.time)
 console.log({normal,stale,skew})
 assert(normal.every(n=>n>=100),'正常端收帧不足')
 assert(stale<=12,'慢端积压过多旧帧')
 assert(skew<.15,'慢端恢复后未能追上')
}finally{
 for(const ws of sockets)ws.terminate()
 h.stop()
}
