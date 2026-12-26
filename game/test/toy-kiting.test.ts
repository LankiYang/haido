import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {launchPool} from '../engine/roster.ts'
import {clipDuration} from '../engine/anim.ts'
import {attackWindup,FRAME_SEC} from '../engine/attack-windup.ts'
import {attackPeriod} from '../engine/attack-period.ts'
import {growthFactor} from '../engine/official-stats.ts'
import {ChallengeSession} from '../engine/toy/session.ts'
import {STUCK_GIVE_UP_FRAMES} from '../engine/systems/movement.ts'
import {duel} from './duel.ts'
import {loadNavigation} from '../engine/navgrid.ts'
import type {Client,Unit} from '../render/toy/client.ts'
import {AttackOrders,attackHoldEnded,stickGoal} from '../render/toy/kiting.ts'
import {toyBridge} from '../tools/toy/bridge.ts'

test('七类已锁定的强化普攻保留前摇中下达的移动指令，命中后向指定方向移动',()=>{
 for(const id of ['Yuumi','Vayne','Malphite','DrMundo','XinZhao','Nasus','Jax']){
  const {a,b,w,advance}=duel(id,28)
  if(id==='Yuumi')a.yuumiPReady=true
  else if(id==='XinZhao')a._xinQ={left:3,until:5,bonus:60,knockup:.75}
  else a._nextHit={until:5,range:0,damage:40,type:'physical'}
  const hp=b.hp,start=a.x
  w.attackTarget(1,b.id)
  advance(1)
  assert(a.attackWindup,id)
  w.moveTo(1,1350,0)
  advance(1)
  assert(a.attackWindup,id)
  assert.equal(a.order,'move',id)
  assert.equal(a.dest?.x,1350,id)
  advance(40)
  assert(b.hp<hp&&a.x<start&&!a.attackWindup,id)
 }
})

function fixture(){
 const target:Unit={id:2,x:50,y:0,radius:20,team:1,kind:'hero',alive:true,hp:500,maxHp:500}
 const p={...target,id:1,x:0,team:0,range:35,period:1.2}
 const sent:number[]=[]
 const client={select:()=>{},net:{ping:0,lastPongAt:Date.now()},game:{player:p,units:[target],time:0,canHit:()=>true,
  attackTarget:(t:Unit)=>!!sent.push(t.id)}} as unknown as Client
 return {client,g:client.game,target,sent,orders:new AttackOrders()}
}

test('移动中轻点普攻，回包前松手及长前摇中均不发送移动，后摇仍可走A',()=>{
 const {client,g,target,sent,orders}=fixture()
 assert(orders.issue(client,target))
 g.time=.04
 assert(orders.busy(g))
 g.player.attackWindup={targetId:2,start:.04,until:.407}
 orders.observe(g)
 g.time=.38
 assert(orders.busy(g))
 orders.queue(client,target,'auto')
 g.player.attackWindup=null
 g.time=.42
 orders.observe(g)
 assert(!orders.busy(g))
 assert.equal(orders.flush(client,true),undefined)
 g.time=1.24
 assert.equal(orders.flush(client,true),target.id)
 assert(orders.busy(g),'排队的普攻不能被同帧移动覆盖')
 g.time=1.5
 assert(!orders.busy(g))
 orders.flush(client,true)
 assert.deepEqual(sent,[2,2])
})

test('攻击键 pointercancel 只结束按住，不丢已发出的普攻也不强制停步',()=>{
 assert.deepEqual(attackHoldEnded(true),{resetOrders:false,forceStop:false})
 assert.deepEqual(attackHoldEnded(false),{resetOrders:false,forceStop:false})
 const css=readFileSync(new URL('../render/toy/sea.css',import.meta.url),'utf8')
 const plus=css.match(/\.sea-ability \.plus\{[^}]+\}/)?.[0]??''
 assert.match(plus,/width:28px/)
 assert.match(plus,/right:-1px/)
 assert.doesNotMatch(plus,/left:-21px/)
 assert.match(css,/orientation:portrait\)\{\s*#touch-controls #right-dock \.sea-ability \.plus\{width:34px;height:34px/)
})

test('高延迟下攻击确认窗口覆盖往返时间，摇杆不会提前取消前摇',()=>{
 const low=fixture()
 assert.equal(low.orders.ackWindow(low.client),.175)
 assert(low.orders.issue(low.client,low.target))
 low.g.time=.18
 assert(!low.orders.busy(low.g))
 const high=fixture()
 high.client.net.ping=220
 high.client.net.lastPongAt=Date.now()
 assert.equal(high.orders.ackWindow(high.client),.28)
 assert(high.orders.issue(high.client,high.target))
 high.g.time=.2
 assert(high.orders.busy(high.g),'高 RTT 下确认窗口结束前应继续挡住摇杆移动')
 high.g.time=.29
 assert(!high.orders.busy(high.g))
 high.g.player.attackWindup={targetId:2,start:.2,until:.43}
 high.orders.observe(high.g)
 high.g.time=.3
 assert(high.orders.busy(high.g))
 const stale=fixture()
 stale.client.net.ping=220
 stale.client.net.lastPongAt=Date.now()-4000
 assert.equal(stale.orders.ackWindow(stale.client),.28)
 stale.client.net.lastPongAt=Date.now()-7000
 assert.equal(stale.orders.ackWindow(stale.client),.175)
 const spike=fixture()
 spike.client.net.ping=900
 spike.client.net.lastPongAt=Date.now()
 assert.equal(spike.orders.ackWindow(spike.client),.4)
})

test('前摇取消退还攻击机会，队列不追击出圈目标，站定切目标无需等待冷却',()=>{
 for(const moving of [true,false]){
  const {client,g,target,orders,sent}=fixture()
  g.player.attackWindup={targetId:3,start:0,until:.23}
  orders.observe(g)
  orders.queue(client,target,'auto')
  g.player.attackWindup=null
  g.time=.12
  orders.observe(g)
  assert(!orders.recovering(g))
  target.x=120
  orders.flush(client,moving)
  assert.deepEqual(sent,moving?[]:[2])
 }
})

test('桥面收窄时前推连续滑入宽处，垂直推墙不漂移',()=>{
 const nav=loadNavigation()
 const a={x:1066.47,y:-128.73}
 const goal=stickGoal(a,{x:1,y:0},93,nav)
 assert(goal.x>a.x+10&&nav.canWalk(goal.x,goal.y))
 assert.equal(stickGoal(a,{x:0,y:-1},93,nav).x,a.x)
})

const source=readFileSync(new URL('../vendor/renderer.js',import.meta.url),'utf8')
const bridge=toyBridge(source,{})

test('摇杆持续刷新未确认的落点时，预测偏差有界',()=>{
 const steps=bridge.slice(bridge.indexOf('function j5('),bridge.indexOf('function J5('))
 const move=bridge.slice(bridge.indexOf('function J5('),bridge.indexOf('var Ap=class'))
 const [tick,bind]=new Function('Vh','af',steps+move+';return [j5,J5]')(()=>{},()=>{})
 const player={alive:true,x:0,y:0,netX:0,netY:0,speed:70}
 const g={time:0,netSilence:0,player,units:[player],projectiles:[],walk:()=>{player.x+=70/60}} as unknown as Client['game']&{netSilence:number}
 bind(g,{action:()=>true,ping:0})
 for(let frame=0;frame<120;frame++){
  if(frame%5===0)g.move(player.x+100,0,'joystick')
  g.netSilence=0
  tick(g,1/60)
 }
 assert(player.x>0&&player.x<12,'连续刷新时偏移 '+player.x)
})

test('20 位英雄原模型普攻按可播放窗口走完，技能片段保留原速度',()=>{
 const body=bridge.match(/let c=o\.getClip\(\)\.duration;[^}]+?let m=hS/)?.[0]
 assert(body)
 const windowFor=new Function('globalThis','e','o','n','t','s',body.slice(0,body.indexOf('let m=hS'))+'return n')
 const env={blockCharacters:new Set(launchPool)}
 for(const name of launchPool){
  const duration=clipDuration(name,'attack')!
  assert(duration>0&&clipDuration(name,'run')!>0,name)
  const action={getClip:()=>({duration})}
  for(const period of [1.55,.45]){
   assert.equal(windowFor(env,{name},action,period,'attack','attack'),Math.min(period,duration),name)
   assert.equal(windowFor(env,{name},action,period,'q','q'),period)
  }
 }
})

test('收益倍率只作用在额外攻速，成长曲线、临时加成、上限和旧模板各自生效',()=>{
 const u={alive:true,level:9,baseAttackSpeed:.7,attackSpeedRatio:.6,attackSpeedGrowth:3,
  itemAttackSpeed:.2,augmentAttackSpeed:.1} as Parameters<typeof attackPeriod>[0]
 const near=(v:number,w:number)=>assert(Math.abs(v-w)<1e-9,v+' vs '+w)
 near(1/attackPeriod(u,.4),.7+.6*(.7+.03*8*(.7025+.0175*8)))
 near(1/attackPeriod(u,8),3)
 u.alive=false
 near(1/attackPeriod(u,.4),.7+.6*.2)
 u.alive=true
 u.attackSpeedRatio=0
 near(1/attackPeriod(u,.4),.7)
 u.attackSpeedRatio=undefined
 near(1/attackPeriod(u,.4),.7*(1+.7+.03*8))
})

test('单机全英雄前摇锁定、发射后首帧移动，保留冷却和命中',()=>{
 assert.equal(launchPool.length,20)
 for(const hero of launchPool){
  const w=new ChallengeSession('kite',undefined,false,123)
  w.addPlayer({peerId:1,name:hero,hero,team:0,bot:false},3)
  w.addPlayer({peerId:2,name:'靶',hero:'Lux',team:1,bot:false},3)
  const a=w.heroOf(1)!,b=w.heroOf(2)!
  Object.assign(a,{x:1480,netX:1480,y:0,netY:0,autoAttack:false})
  Object.assign(b,{x:1535,netX:1535,y:0,netY:0,autoAttack:false,hp:8000,maxHp:8000})
  assert(a.attackSpeedRatio!==undefined,hero)
  for(let level=1;level<=18;level++){
   const speed=a.baseAttackSpeed!+a.attackSpeedRatio*a.attackSpeedGrowth!*growthFactor(level)/100
   assert(Math.abs(1/attackPeriod({...a,level})-speed)<1e-8,hero+' 等级 '+level)
  }
  const hit={type:'attack',targetId:b.id}
  assert(w.enqueue(1,hit))
  w.advanceFrame()
  const swing=a.attackWindup!
  assert(swing,hero)
  assert(Math.abs(swing.until-swing.start-Math.max(4*FRAME_SEC,attackWindup(hero)))<1e-6,hero)
  assert(swing.until<=w.time+.4,hero)
  while(w.time<swing.until-1e-6){
   assert.equal(a.attackWindup,swing,hero)
   assert.equal(b.hp,8000,hero)
   assert(w.enqueue(1,hit))
   w.advanceFrame()
   assert.equal(a.x,1480,hero)
  }
  assert(!a.attackWindup,hero)
  assert(w.enqueue(1,{type:'move',x:1420,y:0}))
  w.advanceFrame()
  assert(a.x<1480&&a._atkCd>0&&a.animUntil<=w.time,hero)
  for(let i=0;i<25;i++)w.advanceFrame()
  assert(b.hp<8000,hero)
 }
})

test('A 地板连续受阻后释放旧路径，下一次转向立即生效',()=>{
 const w=new ChallengeSession('stuck',undefined,false,123)
 w.addPlayer({peerId:1,name:'测试',hero:'Ashe',team:0,bot:false},3)
 const a=w.heroOf(1)!
 Object.assign(a,{x:1480,netX:1480,y:0,netY:0})
 w.attackMove(1,1640,0)
 assert(a._attackPath)
 const nav=w.nav
 w.nav={...nav,canWalk:()=>false}
 for(let i=0;i<2*STUCK_GIVE_UP_FRAMES;i++)w.advanceFrame()
 assert(!a.dest&&!a._attackPath)
 assert.equal(a.order,'idle')
 w.nav=nav
 w.moveTo(1,1400,0)
 w.advanceFrame()
 assert(a.x<1480)
})

test('普通攻击可以明确中断，盖伦 Q 仍保留强化命中及后续移动',()=>{
 for(const empowered of [false,true]){
  const {a,b,w,advance,cast}=duel('Garen')
  if(empowered)cast(0)
  w.attackTarget(1,b.id)
  advance(1)
  assert(a.attackWindup)
  w.moveTo(1,1380,0)
  assert.equal(!!a.attackWindup,empowered)
  advance(40)
  assert.equal(b.hp<8000,empowered)
  assert(a.x<1480)
 }
})

test('20 位英雄从泉水连续向前推摇杆，绕过建筑及收窄处到达中路',()=>{
 const w=new ChallengeSession('stick',undefined,false,123)
 w.nextWaveAt=60
 const rows=launchPool.map((hero,index)=>{
  const peerId=index+1
  w.addPlayer({peerId,name:hero,hero,team:0,bot:false},3)
  const p=w.heroOf(peerId)!
  Object.assign(p,{x:40,y:-56,netX:40,netY:-56})
  return {p,peerId,hero,last:40,stalled:0}
 })
 for(let frame=0;frame<1150;frame++){
  if(frame%4===0)for(const {p,peerId} of rows){
   const goal=stickGoal(p,{x:1,y:0},Math.min(105,p.range!+66),w.nav)
   assert(w.enqueue(peerId,{type:'move',...goal}))
  }
  w.advanceFrame()
  for(const row of rows){
   row.stalled=row.last===row.p.x?row.stalled+1:0
   assert(row.stalled<STUCK_GIVE_UP_FRAMES,row.hero+' 停在 '+row.p.x)
   row.last=row.p.x
  }
 }
 for(const {hero,p} of rows)assert(p.x>1450,hero)
})
