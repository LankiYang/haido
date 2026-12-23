import assert from 'node:assert/strict'
import test from 'node:test'
import {midX} from '../engine/navgrid.ts'
import {ChallengeSession} from '../engine/toy/session.ts'
import type {SimUnit} from '../engine/world.ts'

test('冰桥两队连续两波分侧绕过己方建筑，直道回中，三近二远进中路',()=>{
  const w=new ChallengeSession('march')
  const buildings=w.units.filter(b=>b.stage!=null)
  const previous=new Map<number,Pick<SimUnit,'x'|'facing'>>()
  for(const wave of [1,2]){
    while(w.wave<wave&&w.time<2+(wave-1)*30)w.advanceFrame()
    assert.equal(w.wave,wave)
    const units=w.units.filter(m=>m._waveNo===wave)
    for(const side of [0,1]){
      const team=units.filter(m=>m.team===side)
      assert.deepEqual(team.map(m=>m.caster),[false,false,false,true,true])
    }
    while(units.every(m=>m.order==='move')){
      assert(w.time<26+(wave-1)*30,'兵线未按时接敌')
      for(const side of [0,1]){
        const dir=side===0?1:-1
        const team=units.filter(m=>m.team===side)
        const front=Math.min(...team.slice(0,3).map(m=>dir*m.x))
        const back=Math.max(...team.slice(3).map(m=>dir*m.x))
        assert(front-back>36&&front-back<65,'转弯时应保留排距')
        for(const [i,m] of team.entries()){
          const prev=previous.get(m.id)
          if(prev){
            assert((m.x-prev.x)*dir>0,'不得卡停或折返')
            assert(Math.abs(m.facing-prev.facing)<0.15,'不得逐帧急转抖动')
          }
          previous.set(m.id,{x:m.x,facing:m.facing})
          for(const other of team.slice(i+1)){
            assert(Math.hypot(m.x-other.x,m.y-other.y)>m.radius+other.radius+4,'同队小兵挤堆')
          }
          const x=side===0?m.x:2*midX()-m.x
          const offset=m._laneOffset!
          if((x>990&&x<1040)||x>1320)assert(Math.abs(m.y-offset)<2,'直道回到桥面中轴附近')
          for(const b of buildings){
            if(b.team!==side)continue
            assert(Math.hypot(m.x-b.x,m.y-b.y)>m.radius+b.radius+3,'不得贴着建筑碰撞圆移动')
            if(Math.abs(m.x-b.x)<b.radius){
              assert((m.y-b.y)*(offset<0?-1:1)>b.radius,'过塔时固定绕行侧')
            }
          }
        }
      }
      w.advanceFrame()
    }
    assert(units.every(m=>Math.abs(m.x-midX())<100),'两队在中路接敌')
  }
})

test('外塔已倒时沿中轴推进，不再为原塔位绕路',()=>{
  const w=new ChallengeSession('open-lane')
  const towers=w.units.filter(b=>b.stage===0)
  for(const b of towers)b.alive=false
  const passed=new Set<number>()
  while(w.time<21){
    w.advanceFrame()
    for(const m of w.units){
      if(m._waveNo!==1)continue
      const tower=towers.find(b=>b.team===m.team)!
      if(Math.abs(m.x-tower.x)>tower.radius)continue
      assert(Math.abs(m.y-m._laneOffset!)<1)
      passed.add(m.id)
    }
  }
  assert.equal(passed.size,10)
})
