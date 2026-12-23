// One mixer for short combat clips. Music, announcer and UI keep their
// existing media controls. Each sound has an independent stoppable handle.
export class CombatAudio{
 private context?:AudioContext
 private cache=new Map<string,AudioBuffer>()
 private bytes=0
 private pending=new Map<string,Promise<AudioBuffer>>()
 private active=new Set<Cue>()
 private spare:HTMLAudioElement[]=[]
 private mediaReady=0
 unlock(){
  if(typeof AudioContext==='undefined')return
  try{
   this.context??=new AudioContext({latencyHint:'interactive'})
   if(this.context.state!=='running')void this.context.resume().catch(()=>{})
  }catch{/* Embedded browser without Web Audio support. */}
 }
 create(url:string){
  return new Cue(this,url)
 }
 private media(clip:Cue){
  // Some embedded browsers only offer media elements. Switching src and
  // calling load() on every hit blocks their main thread. Prefer rewinding
  // the same clip, and only unload the four slots when leaving combat.
  const slot=this.spare.findIndex(p=>p.getAttribute('src')===clip.url&&!p.error)
  const player=slot>=0?this.spare.splice(slot,1)[0]!:this.spare.pop()??new Audio()
  if(slot>=0)player.currentTime=0
  else player.src=clip.url
  player.volume=clip.volume
  player.loop=clip.loop
  player.onended=player.onerror=()=>clip.pause()
  clip.cleanup=()=>{
   player.onended=player.onerror=null
   player.pause()
   this.spare.push(player)
  }
  return player.play()
 }
 stop(){
  for(const clip of this.active)clip.pause()
  for(const player of this.spare){
   player.removeAttribute('src')
   player.load()
  }
  this.spare.length=0
  this.mediaReady=0
 }
 release(clip:Cue){this.active.delete(clip)}
 private async decode(ctx:AudioContext,url:string){
  const response=await fetch(url)
  if(!response.ok)throw Error('音频加载失败')
  const buffer=await ctx.decodeAudioData(await response.arrayBuffer())
  const bytes=size(buffer)
  if(bytes<=12*1024*1024){
   this.cache.set(url,buffer)
   this.bytes+=bytes
   while(this.bytes>12*1024*1024||this.cache.size>96){
    const [key,b]=this.cache.entries().next().value!
    this.cache.delete(key)
    this.bytes-=size(b)
   }
  }
  return buffer
 }
 async start(clip:Cue){
  const ctx=this.context,url=clip.url
  const native=ctx?.state==='running'
  const now=performance.now()
  if(!native&&!clip.loop&&now<this.mediaReady)return clip.pause()
  for(const other of this.active){
   if(!clip.loop&&other.url===url&&now-other.born<70)return clip.pause()
  }
  let buffer=this.cache.get(url)
  if(buffer){
   this.cache.delete(url)
   this.cache.set(url,buffer)
  }
  if(!buffer&&!this.pending.has(url)&&this.pending.size>=4)return clip.pause()
  while(this.active.size>=(native?8:4)){
   const oldest=Array.from(this.active).find(c=>!c.loop)
   if(!oldest)return clip.pause()
   oldest.pause()
  }
  this.active.add(clip)
  if(!native){
   this.mediaReady=now+140
   return this.media(clip)
  }
  if(!buffer){
   let loading=this.pending.get(url)
   if(!loading){
    loading=this.decode(ctx,url).finally(()=>this.pending.delete(url))
    this.pending.set(url,loading)
   }
   try{buffer=await loading}
   catch{
    if(clip.ended)return
    const t=performance.now()
    if(t<this.mediaReady)return clip.pause()
    this.mediaReady=t+140
    return this.media(clip)
   }
  }
  if(clip.ended)return
  if(!clip.loop&&performance.now()-now>350)return clip.pause()
  const source=ctx.createBufferSource(),gain=ctx.createGain()
  source.buffer=buffer
  source.loop=clip.loop
  gain.gain.value=clip.volume
  source.connect(gain).connect(ctx.destination)
  clip.cleanup=()=>{
   source.onended=null
   try{source.stop()}catch{/* Never started. */}
   source.disconnect()
   gain.disconnect()
  }
  source.onended=()=>clip.pause()
  source.start()
 }
}
const size=(buffer:AudioBuffer)=>buffer.length*buffer.numberOfChannels*4
class Cue{
 url:string
 private mixer:CombatAudio
 born=performance.now()
 volume=1
 loop=false
 ended=false
 onended?:()=>void
 cleanup?:()=>void
 constructor(mixer:CombatAudio,url:string){this.url=url;this.mixer=mixer}
 play(){return this.mixer.start(this).catch(()=>this.pause())}
 pause(){
  if(this.ended)return
  this.ended=true
  this.cleanup?.()
  this.cleanup=undefined
  this.mixer.release(this)
  this.onended?.()
 }
}
