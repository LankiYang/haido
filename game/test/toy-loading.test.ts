import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Transfers} from '../render/toy/transfers.ts'
import {lineup,launchPool} from '../engine/roster.ts'
import {encodeMesh,decodeMesh} from '../shared/toy-mesh.ts'

test('预取阵容与单机真实抽签在所有英雄、两种人数下一致',()=>{
 for(const hero of launchPool)for(const size of [6,10] as const){
  const draws=Array.from({length:9},(_,i)=>(i*31+7)%100/100)
  let index=0
  const actual=lineup(hero,()=>draws[index++]!,size)
  assert.deepEqual(lineup(hero,()=>assert.fail('不应重新抽取'),size,draws),actual)
  assert.equal(index,size-1)
 }
})

test('换人取消无用下载，保留共用资源，已交给场景的请求不会被取消',async()=>{
 const jobs=new Map<string,{signal:AbortSignal,finish:()=>void}>()
 const transfers=new Transfers((path,signal)=>new Promise<ArrayBuffer>((resolve,reject)=>{
  assert(!jobs.has(path))
  jobs.set(path,{signal,finish:()=>resolve(new ArrayBuffer(12))})
  signal.addEventListener('abort',()=>reject(Error('换人')))
 }))
 transfers.plan(['map','A','A','B','C','D','E'])
 assert.equal(jobs.size,5)
 const consume=transfers.take('C')!
 assert.equal(transfers.take('C'),undefined)
 transfers.plan(['map','D','F'])
 assert(jobs.get('A')!.signal.aborted)
 assert(!jobs.get('map')!.signal.aborted)
 assert(!jobs.get('C')!.signal.aborted)
 jobs.get('C')!.finish()
 assert.equal((await consume)?.byteLength,12)
 assert(jobs.has('F'))
 assert(!jobs.has('E'))
 transfers.clear()
 assert(jobs.get('F')!.signal.aborted)
 assert(!jobs.get('C')!.signal.aborted)
})

test('抢先获取失败时由正常加载流程重试',async()=>{
 const transfers=new Transfers(async()=>{throw Error('offline')})
 transfers.plan(['x'])
 assert.equal(await transfers.take('x'),undefined)
 transfers.clear()
})

test('特效网格保留边界顶点、重复三角形和颜色，支持非对齐包及旧版 JSON',()=>{
 const mesh={position:[.13,1,2,3,4,5,.13,1,2,.13,1,2],uv:[1,0,0,0,1,0,0,1],color:[1,0,0,1,0,0,0,1,1,0,0,1,0,.2,1,1]}
 const data=encodeMesh(mesh),pack=new Uint8Array(data.length+7)
 pack.set(data,7)
 const out=decodeMesh(pack.subarray(7))
 for(const key of ['position','uv','color'] as const)assert.deepEqual(out[key],new Float32Array(mesh[key]))
 assert.deepEqual(decodeMesh(new TextEncoder().encode(JSON.stringify(mesh))),mesh)
 assert.throws(()=>decodeMesh(data.subarray(0,-1)))
 data.fill(255,data.length-2)
 assert.throws(()=>decodeMesh(data))
})
