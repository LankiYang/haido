import test from 'node:test'
import assert from 'node:assert/strict'
import {WebSocket} from 'ws'
import {heartbeatMs,heartbeatStep,host,missedPongLimit} from '../pvp/server.ts'
import {MobileEffects} from '../render/toy/mobile-effects.ts'
import {needsBinding} from '../engine/augments.ts'

test('心跳容忍一次丢 pong，连续两次未响应才断开',()=>{
 assert.equal(heartbeatMs,8000)
 assert.equal(missedPongLimit,2)
 assert.deepEqual(heartbeatStep(0),{terminate:false,missed:1})
 assert.deepEqual(heartbeatStep(1),{terminate:false,missed:2})
 assert.deepEqual(heartbeatStep(2),{terminate:true,missed:2})
})

test('触屏高刷合并绘制，保留动画时间和低刷帧',()=>{
 for(const hz of [30,60,120,240]){
  const effects=new MobileEffects(true)
  let total=0,frames=0
  for(let i=0;i<hz;i++){
   const dt=effects.sceneStep(1/hz)
   if(dt!==null){total+=dt;frames++}
  }
  assert.equal(frames,Math.min(hz,60))
  assert(Math.abs(total-1)<1e-6)
 }
 assert.equal(new MobileEffects(false).sceneStep(1/240),1/240)
})

for(const enabled of [true,false])test('战斗帧传输兼容 permessage-deflate='+enabled,{timeout:12000},async t=>{
 const h=await host()
 const ws=new WebSocket(h.url.replace('http:','ws:')+'pvp?hero=Garen&room=NEW',{perMessageDeflate:enabled})
 t.after(()=>{ws.terminate();h.stop()})
 let ready=false,picked=false,frames=0,raw=0,base=0
 const bytes=()=>(ws as unknown as {_socket:{bytesRead:number}})._socket.bytesRead
 const send=(data:object)=>ws.send(JSON.stringify(data))
 await new Promise<void>((resolve,reject)=>{
  ws.on('error',reject)
  ws.on('open',()=>send({type:'hello',name:'测试',deltaState:1}))
  ws.on('message',data=>{
   const m=JSON.parse(data.toString())
   if(m.type==='party'&&!ready){
    ready=true
    send({type:'addBot',team:1})
    send({type:'start'})
   }
   if(m.type==='state'&&!base){base=bytes();send({type:'battleReady'})}
   if((m.type==='state'||m.type==='stateDelta')&&!picked){
    const game=m.game??m
    const me=game.units?.find((u:{id:number})=>u.id===game.local?.unitId)
    const id=me?.augmentOffers?.find((card:string)=>!needsBinding(card))??me?.augmentOffers?.[0]
    if(id){picked=true;send({type:'augment',id})}
   }
   if(m.seq)send({type:'stateAck',seq:m.seq})
   if(m.type==='stateDelta'){
    raw+=Buffer.byteLength(data.toString())
    if(++frames===20)resolve()
   }
  })
 })
 assert.equal(ws.extensions.includes('permessage-deflate'),enabled)
 const ratio=(bytes()-base)/raw
 assert(enabled?ratio<.55:ratio>.9,'wire/raw='+ratio)
})

import {Bone,AnimationClip,VectorKeyframeTrack} from 'three'
import {pruneRestTracks} from '../render/toy/hero-animation.ts'
test('跨动作保留有变化的骨骼通道，只移除全程等于初始姿态的轨道',()=>{
 const bone=new Bone()
 bone.name='elbow'
 const clips=[0,1].map(x=>new AnimationClip(String(x),1,[
  new VectorKeyframeTrack('elbow.scale',[0,1],[1,1,1,1,1,1]),
  new VectorKeyframeTrack('elbow.position',[0,1],[0,0,0,x,0,0])
 ]))
 pruneRestTracks(bone,clips)
 for(const clip of clips)assert.deepEqual(clip.tracks.map(t=>t.name),['elbow.position'])
})

test('触屏双方跟随镜头向各自前方偏移，自由视角与桌面投影保持默认值',()=>{
 const effects=new MobileEffects(true)
 assert.equal(effects.viewOffset(false),.05)
 effects.followTeam=0
 assert(effects.viewOffset(false)<.05)
 assert.equal(effects.viewOffset(true),.05)
 effects.followTeam=1
 assert(effects.viewOffset(false)>.05)
 const desktop=new MobileEffects()
 desktop.followTeam=0
 assert.equal(desktop.viewOffset(false),.05)
})

import {stickInterval} from '../render/toy/kiting.ts'
test('摇杆急转优先，轻微抖动和同方向推远保持原发送频率',()=>{
 const from={x:10,y:0}
 assert.equal(stickInterval(from,{x:-30,y:0}),40)
 assert.equal(stickInterval(from,{x:0,y:40}),40)
 assert.equal(stickInterval(from,{x:45,y:1}),75)
})
