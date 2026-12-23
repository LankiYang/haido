import assert from 'node:assert/strict'
import test from 'node:test'
import {Store} from '../../tools/server/src/store.ts'
import {botDecide,type BotHost} from '../engine/systems/bots.ts'
import {freezePositions,type SpatialHost} from '../engine/systems/spatial.ts'
import {TOWER_RANGE} from '../engine/layout.ts'

// 同一阵容、位置与冷却。只测决策，排除走路、弹道、伤害和渲染。
// BOT_BENCH=1 node --test test/toy-bot-cost.test.ts
function fixture(scene:'团战'|'清线'|'塔前'){
 const store=new Store()
 const {peer}=store.login({type:'hello',name:'测试'},()=>{},()=>{})
 store.startChallenge(peer,'Garen',['flash','heal'],['Ashe','Vayne','XinZhao','Malphite','MasterYi','Jax','Alistar','Lux','Ryze'])
 const world=store.rooms.get(peer.roomId!)!.world!
 const tower=world.units.find(v=>v.team===1&&v.stage===0)!
 const heroes=world.units.filter(t=>t.kind==='hero')
 const bot=heroes.find(t=>t.hero?.$hero==='Ashe')!
 const x=scene==='塔前'?tower.x-TOWER_RANGE-38:1570
 for(const [i,v] of heroes.entries()){
  v.x=v.team===0?x-i*15:scene==='团战'?x+80+10*i:scene==='清线'?x+900:tower.x+40+10*i
  v.y=i%3*22
  v.skills?.fill(5)
  v.augmentSpawnWindow=false
 }
 for(let i=0;i<30;i++){
  const team=i%2===0?0:1
  world.spawnMinion(team,x+(team?55:-55)+(team?1:-1)*i*18,i%5*24,1,team?-1:1,'melee')
 }
 // 直接使用游戏宿主，冻结坐标一次，避免每批重复步进改变场景。
 const sim=world as unknown as {spatialHost():SpatialHost,botHost():BotHost}
 freezePositions(sim.spatialHost())
 const host=sim.botHost()
 return {host,bot}
}

test('冰桥 5v5 决策开销（含 30 名小兵）',()=>{
 for(const scene of ['团战','清线','塔前'] as const){
  const {host,bot}=fixture(scene)
  let distances=0,positions=0,searches=0,scans=0
  const measured:BotHost={...host,
   get units(){scans++;return host.units},
   distFrozen(a,b){distances++;return host.distFrozen(a,b)},
   posFrozen(v){positions++;return host.posFrozen(v)},
   nearestEnemy(v,r){searches++;return host.nearestEnemy(v,r)}
  }
  botDecide(measured,bot)
  assert(bot.target||bot.dest)
  assert.equal(searches,0)
  assert(scans<=(scene==='团战'?1:2))
  if(!process.env.BOT_BENCH)continue
  const batch=20000, samples:number[]=[]
  for(let j=0;j<9;j++){
   const start=performance.now()
   for(let i=0;i<batch;i++)botDecide(host,bot)
   if(j>=2)samples.push((performance.now()-start)*1000/batch)
  }
  const median=samples.sort((a,b)=>a-b)[3]!
  console.log(scene,host.units.length,'单位',median.toFixed(3),'µs/决策',{scans,searches,distances,positions})
 }
})
