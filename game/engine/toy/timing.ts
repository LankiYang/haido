// Local challenge only. When the main thread misses a long frame, the
// simulation must not finish a steerable spell before the next opportunity
// to point. Observe rendered frames, without accepting any client clock.
export class GuidanceClock{
 private budget=100
 presented(){this.budget=100}
 delta(ms:number,steering:boolean){
  if(!steering){
   this.presented()
   return ms
  }
  const normal=Math.min(this.budget,ms)
  this.budget-=normal
  // Run normally through 100 ms per frame, then keep a trickle of time
  // for recovery even if the renderer stops reporting altogether.
  // Discard the excess, never catch up with it on the next frame.
  return normal+(ms-normal)*.1
 }
}
