import type {ItemMark} from '../../shared/toy-items.ts'
import {gunzipSync} from 'fflate'
import {Transfers} from './transfers.ts'
import type {WorkerInput,WorkerOutput,BattleResult,Launch} from '../../shared/toy-match.ts'

export type Point={x:number,y:number}
export type Unit=Point&{id:number,team:number,alive:boolean,kind:string,hp:number,maxHp:number,
 radius?:number,hero?:{id:string},name?:string,level?:number,hidden?:boolean,shield?:number,armor?:number,
 target?:Unit|null,range?:number,facing?:number,iceItems?:ItemMark[]}
export type Player=Unit&{augments?:string[],augmentBindings?:Record<string,number>,damage?:number,ap?:number,armor?:number,mr?:number,abilityHaste?:number,crit?:number,percentArmorPen?:number,lethality?:number,itemEffects?:{cooldowns:Record<string,number>},itemStasisUntil?:number,cannonReadyAt?:number,cannonState?:{phase:'aim'|'flight'},alphaPath?:{at:number,targets:number[],exitRadius:number},yuumiR?:{dir:number,until:number},asheFocus?:number,asheQ?:number,windTargets?:number[],teemoAmmo?:number,
 jaxEUntil?:number,jaxERecastAt?:number,mundoWUntil?:number,rushCount?:number,
 attackWindup?:{targetId:number,start:number,until:number}|null,period?:number,hero:{id:string},skills:number[],spellRanks:number[],level:number,
 summoners:unknown[],mp:number,maxMp:number,summonerCds?:number[],gold?:number,
 kills?:number,assists?:number,deaths?:number,stun?:number,silence?:number,respawn?:number,
 augmentPending?:number,augmentSpawnWindow?:boolean,augmentOffers?:string[],
 skillPoints?:number,nativeUnitsMultiplier?:number,karthusSpiritUntil?:number,guiding?:unknown,yuumiAttachedTo?:number|null,luxZone?:unknown}
export interface Contestant{id:number,team:number,kills:number,deaths:number,assists:number,level:number,name:string,hero:string,items?:string[]}
export type Game={scoreboard:Contestant[],kills:number,deaths:number,assists:number,canShop():boolean,quoteItem(id:string):{ok:boolean,cost?:number,reason:string},sellItem(i:number):boolean,undoPurchase():boolean,shopHistory:unknown[],time:number,player:Player,units:Unit[],gold:number,items:string[],itemStacks?:Record<string,number>,winner:number|null,
 navigation?:{canWalk(x:number,y:number):boolean}
 move(x:number,y:number,source?:'joystick'):boolean,stop(hold?:boolean):boolean,attackTarget(unit:Unit):boolean,attackMove(x:number,y:number):boolean,
 steer(x:number,y:number):boolean,canHit(unit:Unit):boolean,banner(text:string):void,buy(id:string):boolean}
export interface Client {
 net:{ping?:number,lastPongAt?:number,connect():Promise<void>,connected:boolean,connecting:boolean,id:number,room:unknown,
   send(m:Record<string,unknown>):boolean,action(m:Record<string,unknown>):boolean}
 prepare(id:string,name:string,spells:[string,string]):void
 disconnect():void
 readonly game:Game
 readonly view:{ready:boolean,map?:{ready:boolean},templates?:Map<string,unknown>,vfx?:{initialLoad?:Promise<void>,ready:boolean,loadedHeroes:Set<string>,textures:Map<string,unknown>,meshes:Map<string,unknown>,animatedMeshes:Map<string,unknown>}}
 readonly live:boolean
 readonly ready:boolean
 readonly loadingError:unknown
 readonly selected:Unit|null
 readonly sound:boolean
 readonly upgrading:{canUpgrade(index:number):boolean,upgrade(index:number):boolean}
 readonly cursor:Point
 readonly input:{
  cancel():void,pending:{kind:string,index:number}|null,queued:unknown,
  canTarget(unit:Unit,index:number):boolean,inTargetRange(g:Game,index:number,unit:Unit):boolean,
  pointer(button:number,pos:Point,unit?:Unit|null):unknown,
  skill(index:number,point:Point,manual:boolean):boolean
 }
 select(unit:Unit|null):void
 project(x:number,y:number,z?:number):Point
 unproject(x:number,y:number):Point
 aim(point:Point):void
 aimAlpha(point:Point):boolean
 skillType(index:number):string
 range(index:number):number
 shop():void
 activeItem(id:string):boolean
 useItem(index:number):void
 nativeScale():number
 focus():void
 setMuted(muted:boolean):void
 freezeAudio(paused:boolean):void
 unlockAudio():void
 leave():void
 find(x:number,y:number):Unit|null
 cast(index:number,point:Point):boolean
}
export type Hero={id:string,name:string,title:string,role:string,category:string,desc:string,
 spells:{name:string,desc:string,type:string,range:number}[]}
declare const __BATTLE__:string
declare const __GRIMOIRE__:Hero[]
declare const __PACKED__:Record<string,string>
declare const __GZIP__:string[]
declare const __STARTUP__:Record<string,string[]>
export const heroes=__GRIMOIRE__
const root=new URL('./',document.baseURI).href
const packed=__PACKED__
const models=new Set(__GZIP__)
const rawFetch=window.fetch.bind(window)
const hints=__STARTUP__
const staged=new Transfers(async (path,signal)=>{
 const r=await rawFetch(new URL(path,root),{priority:'low',signal})
 if(!r.ok)throw Error(path)
 const data=await r.arrayBuffer()
 if(!data.byteLength)throw Error(path)
 return data
})
export function stageBattle(heroes:string[]=[]){
 const paths=['common',...heroes].flatMap(id=>hints[id]??[])
 staged.plan(paths.map(path=>packed[path]??path))
}
export const releaseBattle=()=>staged.clear()

// One retry for interrupted static GETs only. The SDK, writes and other
// origins have their own delivery semantics and never pass through here.
export async function resource(input:RequestInfo|URL,init?:RequestInit){
 const url=new URL(input instanceof Request?input.url:String(input),document.baseURI)
 if(input instanceof Request||!url.href.startsWith(root)||init?.method&&init.method!=='GET')
  return rawFetch(input,init)
 try{
  const r=await rawFetch(input,init)
  if(r.status<500||init?.signal?.aborted)return r
  void r.body?.cancel().catch(()=>{})
 }catch(e){if(init?.signal?.aborted)throw e}
 await new Promise(resolve=>setTimeout(resolve,260))
 return rawFetch(input,init)
}

// A private fetch scope for the original renderer. The Toy SDK and the rest
// of the page keep normal platform fetch semantics.
export async function gameFetch(input:RequestInfo|URL,init?:RequestInit){
 const url=new URL(input instanceof Request?input.url:String(input),document.baseURI)
 const name=url.href.startsWith(root)?decodeURIComponent(url.pathname.slice(new URL(root).pathname.length)):''
 const compressed=packed[name]??(models.has(name+'.gz')?name+'.gz':null)
 const entry=name&&!(input instanceof Request)&&!init?.signal&&(!init?.method||init.method==='GET')?staged.take(compressed??name):undefined
 const warm=entry&&await entry
 if(!compressed)return warm?new Response(warm):resource(input,init)
 let buffer=warm
 if(!buffer){
  const response=await resource(new URL(compressed,root),init)
  if(!response.ok)return response
  buffer=await response.arrayBuffer()
 }
 const bytes=new Uint8Array(buffer)
 const mime=name.endsWith('.json')||name.endsWith('.gltf')?'application/json':'application/octet-stream'
 const options={headers:{'Content-Type':mime}}
 if(bytes[0]!==31||bytes[1]!==139)return new Response(bytes,options)
 if(typeof DecompressionStream==='function'){
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),options)
 }
 return new Response(new Uint8Array(gunzipSync(bytes)),options)
}

type Events={welcome:()=>void,done:(row:BattleResult)=>void,failed:(error:string)=>void}
export class ArenaLink{
 private worker:Worker
 private events:Events
 readyState=0
 bufferedAmount=0
 onopen?:()=>void
 onmessage?:(event:{data:string})=>void
 onclose?:(event:{code:number})=>void
 constructor(events:Events){
  this.events=events
  this.worker=new Worker(__BATTLE__,{name:'海斗对局'})
  this.worker.onmessage=(event:MessageEvent<WorkerOutput>)=>{
   const m=event.data
   if(m.op==='ready'){this.readyState=1;this.onopen?.()}
   if(m.op==='wire'){
    this.onmessage?.({data:m.message})
    if(m.message.startsWith('{"type":"welcome"'))events.welcome()
    if(m.message.startsWith('{"type":"error"'))events.failed(JSON.parse(m.message).message)
   }
   if(m.op==='ended')events.done(m.result)
   if(m.op==='failed')events.failed(m.error)
  }
  this.worker.onerror=e=>this.events.failed(e.message||'浏览器未能启动对局')
 }
 post(event:WorkerInput){this.worker.postMessage(event)}
 play(loadout:Launch,draws?:number[]){this.post({op:'play',loadout,draws})}
 send(message:string){this.post({op:'wire',message})}
 close(){
  if(this.readyState>=2)return
  this.readyState=3
  this.worker.terminate()
  this.onclose?.({code:1000})
 }
}

