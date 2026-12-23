import test from 'node:test'
import assert from 'node:assert/strict'
import {loadLayout} from '../engine/layout.ts'
import {tickMinion} from '../engine/systems/minions.ts'
import {spawnMinion} from '../engine/systems/waves.ts'
import type {SimUnit} from '../engine/world.ts'

test('行军只用索敌和友军避让两次遍历，己方塔倒下后立即恢复中线目标',()=>{
  const layout=loadLayout()
  const tower=layout.buildings.find(b=>b.team===0&&b.stage===0)!
  const units:SimUnit[]=[]
  spawnMinion({layout,units,allocId:()=>1},0,tower.x-60,0,1,1,'continuous')
  const m=units[0]!
  const obstacle={...m,...tower,id:2}
  units.push(obstacle)
  let scans=0
  const observed=new Proxy(units,{
    get(target,key,receiver){
      if(key===Symbol.iterator)scans++
      return Reflect.get(target,key,receiver)
    },
  })
  const aims:number[]=[]
  for(const active of [true,false]){
    obstacle.alive=active
    scans=0
    tickMinion({
      time:1,units:observed,
      distFrozen:(a,b)=>Math.hypot(a.x-b.x,a.y-b.y),posFrozen:u=>u,
      tickForcedMove:()=>false,tryAttack:()=>assert.fail('无敌方单位'),
      nextWaypoint:()=>assert.fail('五兵队形无需再搜索路点'),
      stepMovement:u=>aims.push(u.dest!.y),
    },m,.02,{minionAggroRange:120,minionAggroMargin:14})
    assert(scans<=2)
  }
  assert(aims[0]!>0)
  assert.equal(aims[1],0)
})
