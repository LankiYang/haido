import assert from 'node:assert/strict'
import test from 'node:test'
import {championStats} from '../engine/champion-stats.ts'
import {launchPool} from '../engine/roster.ts'
import {rulesUnit} from '../engine/rules-view.ts'
import {bonusDamageAboveBaseline,nativeStat} from '../engine/rules/formula.ts'
import {nativeToMap} from '../engine/spells.ts'
import {ChallengeSession} from '../engine/toy/session.ts'

function spawn(id:string,level:number){
 const world=new ChallengeSession('growth')
 const slot=world.addPlayer({peerId:1,hero:id,name:id,team:0,bot:false},level)
 return {world,slot,u:world.heroOf(1)!}
}

test('首发 20 人在 1、3、9、18 级以同一套属性入场，技能不把自然成长算作额外加成',()=>{
 assert.deepEqual(Object.keys(championStats).sort(),[...launchPool].sort())
 assert.equal(championStats.Ashe!.damageGrowth,3)
 for(const id of launchPool)for(const [level,factor] of [[1,0],[3,1.475],[9,6.74],[18,17]] as const){
  const {u}=spawn(id,level)
  const s=championStats[id]!
  function near(actual:number|undefined,expected:number){
   assert(actual!=null&&Math.abs(actual-expected)<1e-6,id+' '+level+' 级 '+actual+' ≠ '+expected)
  }
  near(u.maxHp,s.hp+s.hpGrowth*factor)
  near(u.hp,u.maxHp)
  near(u.maxMp,s.mp+s.mpGrowth*factor)
  near(u.mp,u.maxMp!)
  near(u.damage,s.damage+s.damageGrowth*factor)
  near(u.armor,s.armor+s.armorGrowth*factor)
  near(u.mr,s.mr+s.mrGrowth*factor)
  near(u.baseMoveSpeed,s.moveSpeed*nativeToMap())
  near(u.range,(s.range+(id==='Tristana'?150*(level-1)/17:0))*nativeToMap())
  near(u.period,1/(s.baseAttackSpeed+s.attackSpeedRatio*s.attackSpeedGrowth*factor/100))
  const view=rulesUnit(u)
  near(bonusDamageAboveBaseline(view),0)
  near(nativeStat(view,12,2),0)
  near(nativeStat(view,6,2),0)
  u.maxHp+=250
  u.damage!+=35
  u.mr!+=15
  near(nativeStat(view,2,2),35)
  near(nativeStat(view,12,2),250)
  near(nativeStat(view,6,2),15)
 }
})

test('装备的额外法力不改变能量上限，死亡期间升级不会恢复生命',()=>{
 for(const id of ['Zed','LeeSin','Akali']){
  const {u,slot,world}=spawn(id,3)
  assert.equal(u.maxMp,200,id)
  slot.gold=10000
  assert(world.buy(1,'3070'),id)
  assert.equal(u.maxMp,200,id)
  world.setLevel(1,18)
  assert.equal(u.maxMp,200,id)
 }
 const {u,world}=spawn('Lux',3)
 u.alive=false
 u.hp=0
 world.setLevel(1,11)
 assert.equal(u.hp,0)
})
