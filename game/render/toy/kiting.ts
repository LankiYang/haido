import type {Client,Game,Point,Unit} from './client.ts'
import {distance,KITE_STEP,pick,stickTarget,type Priority} from './target.ts'

// A tap can end before the worker has even processed the attack. Keep the
// order alive independently of the finger, then follow the actual windup.
export class AttackOrders{
 private awaiting=0
 private ready=0
 private launch=0
 private queued?:{id:number,mode:Priority,until:number}

 reset(){
  this.awaiting=this.ready=this.launch=0
  this.queued=undefined
 }
 cancelQueue(){this.queued=undefined}

 observe(g:Game){
  const swing=g.player.attackWindup
  if(swing){
   this.awaiting=0
   if(this.launch!==swing.until){
    this.launch=swing.until
    this.ready=swing.start+(g.player.period??.65)
    // A second finger may have selected the next target before this ack.
    if(this.queued)this.queued.until=this.ready+.35
   }
  }else if(this.launch){
   // A cancelled swing refunds the cooldown. Allow the next target now.
   if(g.time+.001<this.launch)this.ready=0
   this.launch=0
  }
 }
 busy(g:Game){return !!g.player.attackWindup||g.time<this.awaiting}
 // Send at most one 20 ms simulation step early. The worker owns cooldowns.
 recovering(g:Game){return g.time+.020001<this.ready}

 ackWindow(c:Pick<Client,'net'>,now=Date.now()){
  const ping=c.net?.ping,pong=c.net?.lastPongAt
  const fresh=typeof pong==='number'&&pong>0&&now>=pong&&now-pong<6500
  if(!fresh)return .175
  const rtt=typeof ping==='number'&&Number.isFinite(ping)?Math.max(0,ping):0
  // ping is already RTT. Add one snapshot of slack, keep a low-latency
  // floor, and cap spikes so kiting does not feel sticky.
  return Math.min(.4,Math.max(.175,rtt/1000+.06))
 }
 issue(c:Client,t:Unit){
  if(!c.game.attackTarget(t))return false
  c.select(t)
  this.awaiting=c.game.time+this.ackWindow(c)
  return true
 }
 queue(c:Client,t:Unit,mode:Priority){
  this.queued={id:t.id,mode,until:Math.max(this.ready,this.awaiting,c.game.player.attackWindup?.until??0)+.35}
  c.select(t)
 }
 flush(c:Client,moving:boolean){
  const q=this.queued,g=c.game
  if(!q||this.busy(g)||moving&&this.recovering(g))return
  this.queued=undefined
  if(!g.player.alive||g.time>q.until)return
  const t=pick(c,null,undefined,q.mode,moving,moving?KITE_STEP:0)
  if(t?.id===q.id&&this.issue(c,t))return t.id
 }
}

// A narrowing rail can block even the along-bridge fallback. For forward
// input only, try a short diagonal back onto the paving before stopping.
export function stickGoal(p:Point,axis:Point,reach:number,nav:Game['navigation']){
 const goal=stickTarget(p,axis,reach,nav)
 if(!nav||Math.abs(axis.x)<.7||distance(p,goal)>=10)return goal
 for(const inset of [12,24,40]){
  const x=p.x+Math.sign(axis.x)*26,y=p.y-Math.sign(p.y)*Math.min(inset,Math.abs(p.y))
  if(nav.canWalk(x,y))return {x,y}
 }
 return goal
}

// System gestures and lost capture only end the finger hold. Issued attacks
// and the short follow-up queue stay alive, and movement is left untouched.
export function attackHoldEnded(_interrupted:boolean){
 return {resetOrders:false,forceStop:false}
}

// Repeated orders on the same heading only refresh the destination. A
// deliberate turn should not wait for the next straight-line refresh.
export function stickInterval(previous:Point,next:Point){
 const dot=previous.x*next.x+previous.y*next.y
 const lengths=Math.hypot(previous.x,previous.y)*Math.hypot(next.x,next.y)
 return lengths>0&&dot<.94*lengths?40:75
}
