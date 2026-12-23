// Stage compressed bytes only. The renderer owns decoding and GPU
// lifetimes. Hand off each response once, including in-flight transfers.
export class Transfers{
 private readonly fetchBytes:(path:string,signal:AbortSignal)=>Promise<ArrayBuffer>
 private queued=new Set<string>()
 private held=new Map<string,{task:Promise<ArrayBuffer|undefined>,control:AbortController}>()
 private active=0
 private used=new Set<string>()
 constructor(fetchBytes:(path:string,signal:AbortSignal)=>Promise<ArrayBuffer>){this.fetchBytes=fetchBytes}
 plan(paths:Iterable<string>){
  const desired=new Set(paths)
  this.queued.clear()
  for(const [key,request] of this.held)if(!desired.has(key)){
   request.control.abort()
   this.held.delete(key)
  }
  for(const key of desired)if(!this.held.has(key)&&!this.used.has(key))this.queued.add(key)
  this.pump()
 }
 private pump(){
  while(this.active<5&&this.queued.size){
   const key=this.queued.values().next().value!
   this.queued.delete(key)
   this.active++
   const control=new AbortController()
   const task=this.fetchBytes(key,control.signal).catch(()=>undefined).finally(()=>{
    this.active--
    this.pump()
   })
   this.held.set(key,{task,control})
  }
 }
 take(path:string){
  this.used.add(path)
  this.queued.delete(path)
  const task=this.held.get(path)?.task
  this.held.delete(path)
  return task
 }
 clear(){
  this.plan([])
  this.used.clear()
 }
}
