import type {AnimationAction,AnimationClip,AnimationMixer} from 'three'

type Actor={
 current:AnimationAction|null
 mixer:AnimationMixer
 state:string
 stride?:number
 swing?:AnimationAction
 blend?:{actions:AnimationAction[],weights:number[],elapsed:number,duration:number}
}

// Position samples may be repeated between authoritative snapshots. Keep
// the gait alive briefly without inventing movement or changing facing.
export function movingPose(actor:{strideLeft?:number},moving:boolean,dt:number){
 actor.strideLeft=moving?.085:Math.max(0,(actor.strideLeft??0)-dt)
 return actor.strideLeft>0
}

// Blend from the actual pose, even when a new command interrupts a blend.
// Consecutive attacks share tracks but have independent playheads.
export function beginPose(actor:Actor,action:AnimationAction,state:string,loop:boolean){
 const prev=actor.current
 if(prev===action&&loop)return action
 if(prev===action&&state==='attack'){
  const clip=action.getClip()
  const Clip=clip.constructor as typeof AnimationClip
  action=actor.swing??=actor.mixer.clipAction(new Clip(clip.name,clip.duration,clip.tracks))
 }
 const last=actor.blend
 const resume=state==='run'&&last?.actions.includes(action)?action.time:actor.stride
 const actions=last?.actions??[],weights=last?.weights??[]
 if(prev&&prev!==action)actions.push(prev)
 if(prev&&actor.state==='run')actor.stride=prev.time
 let sum=0,count=0
 for(const a of actions){
  if(a===action)continue
  const w=a.getEffectiveWeight()
  if(w<=.001){a.stop();continue}
  actions[count]=a
  weights[count++]=w
  sum+=w
 }
 actions.length=weights.length=count
 action.reset()
 if(state==='run')action.time=(resume??0)%action.getClip().duration
 action.setEffectiveWeight(Math.max(0,1-sum)).play()
 actor.blend=count?{actions,weights,elapsed:0,duration:state==='attack'?.065:actor.state==='attack'?.095:.115}:undefined
 return action
}

export function advancePose(actor:Actor,dt:number){
 const blend=actor.blend
 if(!blend||!actor.current)return
 const t=Math.min(1,(blend.elapsed+=dt)/blend.duration)
 const remain=1-t*t*(3-2*t)
 let sum=0
 for(let i=0;i<blend.actions.length;i++){
  const a=blend.actions[i]!
  const w=blend.weights[i]!*remain
  if(t===1)a.stop()
  else a.setEffectiveWeight(w)
  sum+=w
 }
 actor.current.setEffectiveWeight(Math.max(0,1-sum))
 if(t===1)actor.blend=undefined
}
