import assert from 'node:assert/strict'
import test from 'node:test'
import {accessMessage,coinCount,promo,type AccessSDK} from '../render/toy/access.ts'
import {cancelableDeadline} from '../render/toy/sdk.ts'

test('联机只接受指定视频的完整三连和作者关注',async()=>{
 const item={status:'ok',bvid:promo,liked:true,coinCount:1,favorited:true}
 const api:AccessSDK={
  async getAuthorRelation(){return {status:'ok',data:{isFollowing:true}}},
  async getVideoUserActions(query){
   assert.deepEqual(query,{videos:[{bvid:'BV1GjSTzJEKV'}]})
   return {status:'ok',items:[item]}
  }
 }
 assert.equal(await accessMessage(api),'')
 for(const [key,value,missing] of [['liked',false,'点赞'],['favorited',false,'收藏'],['coinCount',0,'投币'],['bvid','other','查不到'],['status','unsupported','最新版']] as const){
  const result=await accessMessage({...api,async getVideoUserActions(){return {status:'ok',items:[{...item,[key]:value}]}}})
  assert.ok(result.includes(missing))
 }
 assert.match(await accessMessage({...api,async getAuthorRelation(){return {status:'ok',data:{isFollowing:false}}}}),/关注/)
 assert.match(await accessMessage({...api,async getVideoUserActions(){return {status:'unauthorized',items:[item]}}}),/授权/)
 assert.ok(await accessMessage({}))
 assert.equal(await accessMessage({async getAuthorRelation(){return {status:'ok',data:{isAuthor:true}}}}),'')
})

test('投币次数接受字符串，互动接口超时与未登录给出区分提示',async()=>{
 assert.equal(coinCount('1'),1)
 assert.equal(coinCount('2'),2)
 assert.equal(coinCount('0'),0)
 assert.equal(coinCount('1.5'),0)
 assert.equal(coinCount(1.5),0)
 const item={status:'ok',bvid:promo,liked:true,coinCount:'1',favorited:true}
 const api:AccessSDK={
  async getAuthorRelation(){return {status:'ok',data:{isFollowing:true}}},
  async getVideoUserActions(){return {status:'ok',items:[item]}}
 }
 assert.equal(await accessMessage(api),'')
 assert.match(await accessMessage({...api,async getVideoUserActions(){return {status:'ok',items:[{...item,coinCount:'0'}]}}}),/投币/)
 assert.match(await accessMessage({async getAuthorRelation(){return new Promise(()=>{})}}),/超时/)
 assert.match(await accessMessage({async getAuthorRelation(){return {status:'not_logged_in'}}}),/登录/)
 assert.match(await accessMessage({}),/最新版/)
 assert.match(await accessMessage({...api,async getVideoUserActions(){return {status:'ok',items:[{...item,coinCount:'1.5'}]}}}),/投币/)
})

test('关闭验证会清掉挂起的超时定时器',async()=>{
 const timers=new Set<ReturnType<typeof setTimeout>>()
 const abort=new AbortController()
 const pending=accessMessage({async getAuthorRelation(){return new Promise(()=>{})}},{signal:abort.signal,timers})
 assert.equal(timers.size,1)
 abort.abort()
 assert.equal(await pending,'验证已取消')
 assert.equal(timers.size,0)
 const outer=new Set<ReturnType<typeof setTimeout>>()
 const gate=new AbortController()
 const waiting=cancelableDeadline(new Promise(()=>{}),10000,outer,gate.signal)
 assert.equal(outer.size,1)
 gate.abort()
 await assert.rejects(waiting,/cancelled/)
 assert.equal(outer.size,0)
})
