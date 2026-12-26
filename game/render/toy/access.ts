export const promo='BV1GjSTzJEKV'
export const accessTimeoutMs=4000
type Relation={status:string,data?:{isFollowing?:boolean,isAuthor?:boolean}}
type Video={status:string,bvid:string,liked?:boolean,coinCount?:unknown,favorited?:boolean}
export interface AccessSDK{
 getAuthorRelation?():Promise<Relation>
 getVideoUserActions?(input:{videos:{bvid:string}[]}):Promise<{status:string,items?:Video[]}>
 navigate?(input:{type:'video',id:string}):Promise<void>
}
function unavailable(status?:string){
 if(status==='unauthorized'||status==='not_logged_in')return '请在 B 站登录并授权后重新验证'
 if(status==='unsupported')return '请在最新版 B 站 App 或电脑网页版打开游戏'
 if(status==='timeout')return '验证超时，请检查网络后重试'
 return '暂时查不到互动状态，请确认视频已发布，稍后重试'
}
export function coinCount(value:unknown){
 if(typeof value==='number')return Number.isInteger(value)?value:0
 if(typeof value==='string'&&/^[+-]?\d+$/.test(value.trim()))return Number(value.trim())
 return 0
}
export type AccessWatch={signal?:AbortSignal,timers?:Set<ReturnType<typeof setTimeout>>}
function timed<T>(task:Promise<T>,watch?:AccessWatch,ms=accessTimeoutMs){
 return new Promise<T>((resolve,reject)=>{
  if(watch?.signal?.aborted){
   reject(Object.assign(new Error('cancelled'),{status:'cancelled'}))
   return
  }
  const timer=setTimeout(()=>{
   watch?.timers?.delete(timer)
   reject(Object.assign(new Error('timeout'),{status:'timeout'}))
  },ms)
  watch?.timers?.add(timer)
  const stop=()=>{
   clearTimeout(timer)
   watch?.timers?.delete(timer)
  }
  const onAbort=()=>{
   stop()
   reject(Object.assign(new Error('cancelled'),{status:'cancelled'}))
  }
  watch?.signal?.addEventListener('abort',onAbort,{once:true})
  task.then(value=>{stop();watch?.signal?.removeEventListener('abort',onAbort);resolve(value)},error=>{stop();watch?.signal?.removeEventListener('abort',onAbort);reject(error)})
 })
}
// Empty message grants this room entry only. Never cache an account's result.
export async function accessMessage(sdk:AccessSDK,watch?:AccessWatch){
 if(!sdk.getAuthorRelation)return unavailable('unsupported')
 let relation:Relation
 try{relation=await timed(sdk.getAuthorRelation(),watch)}
 catch(error){
  const status=(error as {status?:string})?.status
  if(status==='cancelled')return '验证已取消'
  return unavailable(status??'timeout')
 }
 if(relation.status!=='ok'||!relation.data)return unavailable(relation.status)
 if(relation.data.isAuthor===true)return ''
 if(!sdk.getVideoUserActions)return unavailable('unsupported')
 let result:{status:string,items?:Video[]}
 try{result=await timed(sdk.getVideoUserActions({videos:[{bvid:promo}]}),watch)}
 catch(error){
  const status=(error as {status?:string})?.status
  if(status==='cancelled')return '验证已取消'
  return unavailable(status??'timeout')
 }
 if(result.status!=='ok')return unavailable(result.status)
 const video=result.items?.find(item=>item.bvid===promo)
 if(video?.status!=='ok')return unavailable(video?.status)
 const missing=[]
 if(relation.data.isFollowing!==true)missing.push('关注 UP 主')
 if(video.liked!==true)missing.push('点赞')
 if(coinCount(video.coinCount)<1)missing.push('投币')
 if(video.favorited!==true)missing.push('收藏')
 return missing.length?'还需完成：'+missing.join('、'):''
}
