import assert from 'node:assert/strict'
import test from 'node:test'
import {accessMessage,coinCount,promo,type AccessSDK} from '../render/toy/access.ts'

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
 assert.equal(coinCount('0'),0)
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
})
