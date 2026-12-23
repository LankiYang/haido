import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationClip,AnimationMixer,NumberKeyframeTrack,Object3D} from 'three'
import {advancePose,beginPose,movingPose} from '../render/toy/hero-animation.ts'

test('连续普攻和打断过渡时保持骨骼连续，跑步恢复原步态',()=>{
 const root=new Object3D()
 const mixer=new AnimationMixer(root)
 const actor:Parameters<typeof beginPose>[0]={mixer,current:null,state:''}
 const clip=(name:string,x:number)=>mixer.clipAction(new AnimationClip(name,1,[new NumberKeyframeTrack('.position[x]',[0,1],[x,x+1])]))
 const run=clip('run',10),swing=clip('attack',20)
 function play(a:typeof run){
  const before=root.position.x
  actor.current=beginPose(actor,a,a.getClip().name,a===run)
  actor.state=a.getClip().name
  mixer.update(0)
  if(before)assert(Math.abs(root.position.x-before)<1e-4)
 }
 function tick(dt:number){advancePose(actor,dt);mixer.update(dt)}
 play(run)
 tick(.4)
 play(swing)
 tick(.03)
 assert(root.position.x>10&&root.position.x<20)
 play(run)
 assert(Math.abs(run.time-.43)<1e-6)
 tick(.2)
 play(swing)
 tick(.3)
 play(swing)
 assert.notEqual(actor.current,swing)
 tick(.15)
 assert(!swing.isRunning()&&!run.isRunning())
})

test('丢失一次位置更新保留跑步，真实停步最多延迟 85 毫秒',()=>{
 const actor={}
 assert(movingPose(actor,true,.016))
 assert(movingPose(actor,false,.04))
 assert(movingPose(actor,false,.04))
 assert(!movingPose(actor,false,.006))
})
