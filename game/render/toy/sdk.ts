import type {AccessSDK} from './access.ts'
import {launchPool} from '../../engine/roster.ts'
import {battleScore,rankBoard,type RankBoard,type BattleResult} from '../../shared/toy-match.ts'

export type Period = 'week'|'all'
export type Profile = {nickname:string,avatar:string}
type ToyProfile=Profile & {toyOpenId?:string}
export type Rank = Profile & {rank:number,score:number,scoreNote?:string}
export type MyRank = {ranked:boolean,rank:number,score:number}
export type Standings = {rows:Rank[],mine:MyRank|null}
export type Container = {
 deviceType?:'phone'|'tablet'|'desktop'|'unknown'
 safeArea?:{top:number,bottom:number,left:number,right:number}
 viewport?:{width:number,height:number}
 orientation?:string,immersive?:boolean
}
export interface Toy extends AccessSDK {
 getUserProfile():Promise<ToyProfile>
 submitScore(input:{board:number,score:number,scoreNote:string}):Promise<unknown>
 getRankList(input:{board:number,period:Period,limit:number,withScoreNote:boolean}):Promise<Rank[]>
 getMyRank(input:{board:number,period:Period}):Promise<MyRank>
 getContainerState?():Promise<Container>
 setContainerMode?(input:{orientation:'landscape',immersive:boolean}):Promise<unknown>
 onContainerChange?(cb:(value:Container)=>void):unknown
}
declare global {interface Window{toy?:Toy,Toy?:{toy?:Toy}}}
export const scriptUrl='https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js'
export function inHost(){
 return window.parent!==window||/^(?:.+\.)?(?:bilibili\.com|biligame\.com|bilibili\.cn|biliapi\.net)$/.test(location.hostname)||/biliapp/i.test(navigator.userAgent)
}
export const hasToy=()=>!!(window.toy?.getUserProfile||window.Toy?.toy?.getUserProfile||inHost())
let loading:Promise<Toy>|undefined
export async function getSDK(){
 const current=window.toy??window.Toy?.toy
 if(current?.getUserProfile)return current
 if(!loading){
  const script=document.createElement('script')
  script.async=true
  script.src=scriptUrl
  loading=new Promise<Toy>((resolve,reject)=>{
   script.onerror=()=>reject(new Error('SDK unavailable'))
   script.onload=()=>{
    const sdk=window.toy??window.Toy?.toy
    if(sdk?.getUserProfile)resolve(sdk)
    else reject(new Error('missing API'))
   }
   document.head.append(script)
  })
  loading=deadline(loading,8000).catch(e=>{script.remove();loading=undefined;throw e})
 }
 return loading
}
export function deadline<T>(promise:Promise<T>,ms=12000){
 return new Promise<T>((resolve,reject)=>{
  const timer=setTimeout(()=>reject(new Error('timeout')),ms)
  promise.then(value=>{clearTimeout(timer);resolve(value)},error=>{clearTimeout(timer);reject(error)})
 })
}
export function cancelableDeadline<T>(promise:Promise<T>,ms:number,timers:Set<ReturnType<typeof setTimeout>>,signal?:AbortSignal){
 return new Promise<T>((resolve,reject)=>{
  if(signal?.aborted){
   reject(Object.assign(new Error('cancelled'),{status:'cancelled'}))
   return
  }
  const timer=setTimeout(()=>{
   timers.delete(timer)
   reject(new Error('timeout'))
  },ms)
  timers.add(timer)
  const stop=()=>{
   clearTimeout(timer)
   timers.delete(timer)
  }
  const onAbort=()=>{
   stop()
   reject(Object.assign(new Error('cancelled'),{status:'cancelled'}))
  }
  signal?.addEventListener('abort',onAbort,{once:true})
  promise.then(value=>{stop();signal?.removeEventListener('abort',onAbort);resolve(value)},error=>{stop();signal?.removeEventListener('abort',onAbort);reject(error)})
 })
}
export const avatarUrl=(v:unknown)=>{
 if(typeof v!=='string'||!v||v.length>1500)return ''
 try{
  const url=new URL(v.startsWith('//')?'https:'+v:v)
  return url.protocol==='https:'&&!url.username&&!url.password?url.href:''
 }catch{return ''}
}
function profile(raw:Profile){
 const nickname=typeof raw?.nickname==='string'?raw.nickname.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069<>]/g,'').trim().slice(0,32):''
 return {nickname,avatar:avatarUrl(raw?.avatar)}
}
function limited(error:unknown){
 const e=error as {code?:unknown,type?:string}
 return Number(e?.code)===307044||e?.type==='http_error'
}
export function explain(error:unknown){
 if(limited(error))return '榜单服务繁忙，稍后再试'
 switch((error as {type?:string})?.type){
  case 'account_changed':return '账号已变更，本局成绩不会提交到其他账号'
  case 'user_denied':case 'no_permission':return '已保留游客模式，可随时重新授权'
  case 'not_logged_in':return '请先登录哔哩哔哩账号'
  case 'unsupported':return '请在哔哩哔哩 Toy 中打开'
  default:return '连接未成功，可以先离线游玩'
 }
}

// The platform identifier stays in this instance. Never send it to a peer,
// include it in score notes or expose it through the public display profile.
export class Rankings{
 player:Profile|null=null
 #openId?:string
 #weekly?:{until:number,value:Promise<MyRank>}
 #board:RankBoard
 #cache=new Map<Period,{until:number,value:Standings}>()
 #reads=new Map<Period,Promise<Standings>>()
 #finished=new Set<string>()
 #sending=new Map<string,Promise<void>>()
 #auth:Promise<Profile>|undefined
 #cooldown=0
 #failures=0
 #generation=0
 constructor(privateSDK:()=>Promise<Toy>=getSDK,now:()=>number=Date.now,board:RankBoard=rankBoard){
  this.sdk=privateSDK
  this.now=now
  this.#board=board
 }
 get board(){return this.#board}
 select(board:RankBoard){
  if(this.#board===board)return
  this.#board=board
  this.invalidate()
 }
 private sdk:()=>Promise<Toy>
 private now:()=>number
 signIn(){
  if(this.player)return Promise.resolve(this.player)
  if(!this.#auth)this.#auth=this.sdk().then(sdk=>deadline(sdk.getUserProfile(),60000)).then(raw=>{
   const who=profile(raw)
   if(!who.nickname)throw new Error('missing profile')
   this.#openId=typeof raw.toyOpenId==='string'?raw.toyOpenId||undefined:undefined
   this.player=who
   return who
  }).finally(()=>{this.#auth=undefined})
  return this.#auth
 }
 // Scope the comparison to this one reconnect ticket. The digest expires
 // with the seat and cannot be used to log in or claim a different seat.
 async seatOwner(token:string){
  if(!this.#openId||!globalThis.crypto?.subtle)return
  const data=new TextEncoder().encode(token+'\0'+this.#openId)
  const bytes=await crypto.subtle.digest('SHA-256',data)
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
 }
 get wait(){return Math.max(0,Math.ceil((this.#cooldown-this.now())/1000))}
 private guard(){
  if(!this.player)throw {type:'not_logged_in'}
  if(this.wait)throw {code:307044}
 }
 private pause(error:unknown){
  const duration=limited(error)?Math.min(240000,15000*2**Math.min(4,this.#failures++)):5000
  this.#cooldown=Math.max(this.#cooldown,this.now()+duration)
 }
 private invalidate(){this.#generation++;this.#cache.clear();this.#reads.clear();this.#weekly=undefined}
 // Query the player's own standing alongside login. The SDK has no separate
 // write permission request. Only a real finished game may call submitScore.
 personal(period:Period='week'){
  if(period==='week'&&this.#weekly&&this.#weekly.until>this.now())return this.#weekly.value
  const board=this.board
  const value=(async()=>{
   this.guard()
   try{
    const sdk=await this.sdk()
    const rank=await deadline(sdk.getMyRank({board,period}))
    if(typeof rank?.ranked!=='boolean')throw Error('missing rank')
    this.#failures=0
    return rank
   }catch(e){this.pause(e);throw e}
  })()
  if(period==='week'){
   this.#weekly={value,until:this.now()+90000}
   void value.catch(()=>{if(this.#weekly?.value===value)this.#weekly=undefined})
  }
  return value
 }
 list(period:Period){
  const hit=this.#cache.get(period)
  if(hit&&hit.until>this.now())return Promise.resolve(hit.value)
  const current=this.#reads.get(period)
  if(current)return current
  const generation=this.#generation
  const board=this.board
  const task=(async()=>{
   this.guard()
   try{
    const sdk=await this.sdk()
    const query={board,period}
    const rows=await deadline(sdk.getRankList({...query,limit:30,withScoreNote:true}))
    if(!Array.isArray(rows))throw new Error('unexpected rank data')
    let mine:MyRank|null=null
    if(generation===this.#generation)try{mine=await this.personal(period)}catch{/* Public list can still be shown. */}
    const result={
     rows:rows.filter(row=>row&&Number.isFinite(row.score)&&Number.isSafeInteger(row.rank)&&row.rank>0)
       .slice(0,30).map(row=>({...profile(row),score:row.score,rank:row.rank,scoreNote:row.scoreNote})),
     mine:mine&&typeof mine.ranked==='boolean'?mine:null
    }
    if(mine&&generation===this.#generation)this.#cache.set(period,{value:result,until:this.now()+90000})
    return result
   }catch(e){this.pause(e);throw e}
  })().finally(()=>{if(this.#reads.get(period)===task)this.#reads.delete(period)})
  this.#reads.set(period,task)
  return task
 }
 submit(result:BattleResult,account:Profile|null){
  // Reject stale or inconsistent result messages before reaching the SDK.
  // This catches integration errors. It is not an authoritative server check.
  if(!account||account!==this.player||!result.participated||!result.id||!launchPool.includes(result.hero)||
    typeof result.winner!=='boolean'||!Number.isSafeInteger(result.score)||result.score<=0||
    ![result.seconds,result.kills,result.deaths,result.assists,result.towers].every(v=>Number.isSafeInteger(v)&&v>=0)||
    result.score!==battleScore(result))return Promise.reject(new Error('not a ranked round'))
  if(this.#finished.has(result.id))return Promise.resolve()
  const current=this.#sending.get(result.id)
  if(current)return current
  const board=this.board
  const task=(async()=>{
   this.guard()
   try{
    const sdk=await this.sdk()
    // A long match may span a change of Bilibili account. The SDK chooses
    // the recipient of submitScore, so check the original owner first.
    const current=await deadline(sdk.getUserProfile())
    if(this.#openId?current.toyOpenId!==this.#openId:profile(current).nickname!==account.nickname){
     this.player=null
     this.#openId=undefined
     this.invalidate()
     throw {type:'account_changed'}
    }
    const scoreNote=JSON.stringify({hero:result.hero,k:result.kills,d:result.deaths,a:result.assists,w:result.winner})
    await deadline(sdk.submitScore({board,score:result.score,scoreNote}))
    this.#failures=0
    this.#finished.add(result.id)
    if(board===this.board)this.invalidate()
   }catch(e){this.pause(e);throw e}
  })().finally(()=>{this.#sending.delete(result.id)})
  this.#sending.set(result.id,task)
  return task
 }
}

