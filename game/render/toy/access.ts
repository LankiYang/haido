export const promo='BV1GjSTzJEKV'
type Relation={status:string,data?:{isFollowing?:boolean,isAuthor?:boolean}}
type Video={status:string,bvid:string,liked?:boolean,coinCount?:number,favorited?:boolean}
export interface AccessSDK{
 getAuthorRelation?():Promise<Relation>
 getVideoUserActions?(input:{videos:{bvid:string}[]}):Promise<{status:string,items?:Video[]}>
 navigate?(input:{type:'video',id:string}):Promise<void>
}
function unavailable(status?:string){
 if(status==='unauthorized')return '请在 B 站登录并授权后重新验证'
 if(status==='unsupported')return '请在最新版 B 站 App 或电脑网页版打开游戏'
 return '暂时查不到互动状态，请确认视频已发布，稍后重试'
}
// Empty message grants this room entry only. Never cache an account's result.
export async function accessMessage(sdk:AccessSDK){
 if(!sdk.getAuthorRelation)return unavailable('unsupported')
 const relation=await sdk.getAuthorRelation()
 if(relation.status!=='ok'||!relation.data)return unavailable(relation.status)
 if(relation.data.isAuthor===true)return ''
 if(!sdk.getVideoUserActions)return unavailable('unsupported')
 const result=await sdk.getVideoUserActions({videos:[{bvid:promo}]})
 if(result.status!=='ok')return unavailable(result.status)
 const video=result.items?.find(item=>item.bvid===promo)
 if(video?.status!=='ok')return unavailable(video?.status)
 const missing=[]
 if(relation.data.isFollowing!==true)missing.push('关注 UP 主')
 if(video.liked!==true)missing.push('点赞')
 if(typeof video.coinCount!=='number'||!Number.isInteger(video.coinCount)||video.coinCount<1)missing.push('投币')
 if(video.favorited!==true)missing.push('收藏')
 return missing.length?'还需完成：'+missing.join('、'):''
}
