import test from 'node:test'
import assert from 'node:assert/strict'
import {ChallengeSession} from '../engine/toy/session.ts'
import {coneContains} from '../engine/cast.ts'
import {duel} from './duel.ts'
import type {Client,Unit} from '../render/toy/client.ts'
import {aimed,chaseReach,emptyCastBlocked,liveTarget,pick} from '../render/toy/target.ts'
import {physicalHit} from '../shared/attack-range.ts'
import {AttackOrders} from '../render/toy/kiting.ts'

const unit=(id:number,x:number,y:number,kind='hero',team=1):Unit=>({
 id,x,y,kind,team,hp:500,maxHp:500,alive:true,radius:kind==='minion'?12:18,
})

function client(player:Unit&{hero:{id:string},range:number,damage?:number,facing?:number},units:Unit[],selected?:Unit){
 return {selected,game:{player,units:[player,...units],canHit:()=>true,time:0},
  project:(x:number,y:number)=>({x,y}),unproject:(x:number,y:number)=>({x,y}),
  input:{canTarget:()=>true,inTargetRange:()=>true},skillType:(i:number)=>i===4?'Direction':'Location',
  range:()=>player.range} as unknown as Client
}

test('盖伦贴脸小兵时不追 150 外的英雄',()=>{
 const p={...unit(1,0,0,'hero',0),hero:{id:'Garen'},range:32,radius:20,damage:60}
 const minion=unit(3,28,0,'minion'),hero=unit(2,150,0)
 const c=client(p,[minion,hero])
 assert.equal(pick(c,null)?.id,minion.id)
 assert.equal(pick(c,null,undefined,'auto',true)?.id,minion.id)
})

test('攻击范围内的英雄仍优先于贴脸小兵',()=>{
 const p={...unit(1,0,0,'hero',0),hero:{id:'Garen'},range:32,radius:20}
 const minion=unit(3,24,0,'minion'),hero=unit(2,40,0)
 assert.equal(pick(client(p,[minion,hero]),null)?.id,hero.id)
})

test('按住普攻在目标死亡后改选下一个合法目标',()=>{
 const p={...unit(1,0,0,'hero',0),hero:{id:'Ashe'},range:160,radius:18}
 const first={...unit(3,40,0,'minion'),hp:1},next=unit(4,70,0,'minion')
 const c=client(p,[first,next])
 assert.equal(pick(c,null)?.id,first.id)
 first.alive=false
 first.hp=0
 assert.equal(pick(c,null)?.id,next.id)
})

test('补兵键优先可补死的残血兵，推塔键可短追防御塔',()=>{
 const p={...unit(1,0,0,'hero',0),hero:{id:'Garen'},range:32,radius:20,damage:60}
 const healthy={...unit(3,26,0,'minion'),hp:220,maxHp:220}
 const last={...unit(4,48,0,'minion'),hp:18,maxHp:220}
 const tower={...unit(5,90,0,'tower'),radius:28}
 const c=client(p,[healthy,last,tower])
 assert.equal(pick(c,null,undefined,'lane')?.id,last.id)
 assert.equal(pick(c,null,undefined,'tower')?.id,tower.id)
})

test('补兵按护甲折算后的普攻伤害判断能否一刀补死',()=>{
 const p={...unit(1,0,0,'hero',0),hero:{id:'Garen'},range:32,radius:20,damage:60}
 const armored={...unit(3,24,0,'minion'),hp:50,maxHp:220,armor:200}
 const soft={...unit(4,40,0,'minion'),hp:50,maxHp:220,armor:0}
 assert(physicalHit(60,200)<50)
 assert(physicalHit(60,0)>50)
 assert.equal(pick(client(p,[armored,soft]),null,undefined,'lane')?.id,soft.id)
})

test('推摇杆走 A 的索敌半径计入自身碰撞体积',()=>{
 const p={...unit(1,0,0,'hero',0),hero:{id:'Garen'},range:35,radius:20}
 const near={...unit(3,62,0,'minion'),radius:12}
 // 旧口径 range+8+目标半径=55，补上自身半径后 35+20+12+8=75。
 assert.equal(pick(client(p,[near]),null,undefined,'auto',true)?.id,near.id)
})

test('走 A 出手后攻击锁解除，摇杆可以立刻恢复移动',()=>{
 const target:Unit={id:2,x:50,y:0,radius:20,team:1,kind:'hero',alive:true,hp:500,maxHp:500}
 const p={...target,id:1,x:0,team:0,range:35,period:1.2,attackWindup:null as {targetId:number,start:number,until:number}|null}
 const orders=new AttackOrders()
 const g={player:p,units:[target],time:0,canHit:()=>true,attackTarget:()=>true} as unknown as Client['game']
 p.attackWindup={targetId:2,start:0,until:.23}
 orders.observe(g)
 g.time=.1
 assert(orders.busy(g))
 p.attackWindup=null
 g.time=.24
 orders.observe(g)
 assert(!orders.busy(g),'出手后不得继续锁摇杆')
 assert(orders.recovering(g))
})

test('拉克丝无目标点按沿当前面向，不走阵营固定左右',()=>{
 const p={...unit(1,100,100,'hero',0),hero:{id:'Lux'},range:160,facing:Math.PI/2}
 const c=client(p,[])
 const tap=aimed(c,0,{x:0,y:0},1)
 assert(Math.abs(tap.point.x-100-Math.min(160,c.range(0)))<1e-6)
 assert(Math.abs(tap.point.y-100)<1e-6)
 p.facing=0
 const up=aimed(c,0,{x:0,y:0},1)
 assert(Math.abs(up.point.x-100)<1e-6)
 assert(up.point.y>100)
 const enemy=unit(2,100,180)
 const locked=aimed(client(p,[enemy]),0,{x:0,y:0},1)
 assert.equal(locked.target?.id,enemy.id)
 assert.equal(locked.point.x,enemy.x)
 assert.equal(locked.point.y,enemy.y)
})

test('泉水内无目标点按长冷却技能不会空放，闪现和护盾仍可释放',()=>{
 const p={...unit(1,80,0,'hero',0),hero:{id:'Lux'},range:160}
 const c=client(p,[])
 assert.equal(emptyCastBlocked(c,0,false),true)
 assert.equal(emptyCastBlocked(c,1,false),false)
 assert.equal(emptyCastBlocked(c,4,false),false)
 assert.equal(emptyCastBlocked(c,0,true),false)
})

test('野外没有敌人时点按技能不被空放拦截',()=>{
 const p={...unit(1,1200,0,'hero',0),hero:{id:'Lux'},range:160}
 assert.equal(emptyCastBlocked(client(p,[]),0,false),false)
})

test('对决锁定跟随真实攻击目标，死亡后立即清空',()=>{
 const p={...unit(1,0,0,'hero',0),hero:{id:'XinZhao'},range:32,target:null as unknown as Unit}
 const hero=unit(2,40,0),other={...unit(3,80,0),hero:{id:'Alistar'}}
 p.target=hero
 const g={player:p,units:[p,hero,other],canHit:(u:Unit)=>!(u as Unit&{untargetable?:boolean}).untargetable}
 assert.equal(liveTarget(g)?.id,hero.id)
 hero.alive=false
 hero.hp=0
 assert.equal(liveTarget(g),undefined)
 p.target=other
 other.hidden=true
 assert.equal(liveTarget(g),undefined)
 other.hidden=false
 ;(other as Unit&{untargetable?:boolean}).untargetable=true
 assert.equal(liveTarget(g),undefined)
})

test('扇形擦边判定计入目标碰撞半径',()=>{
 const half=Math.PI/6,limit=100
 assert.equal(coneContains(0,0,1,0,limit,half,{x:108,y:0,radius:12}),true)
 assert.equal(coneContains(0,0,1,0,limit,half,{x:108,y:0,radius:0}),false)
 const edge={x:Math.cos(half+.08)*90,y:Math.sin(half+.08)*90,radius:0}
 const fat={...edge,radius:18}
 assert.equal(coneContains(0,0,1,0,limit,half,edge),false)
 assert.equal(coneContains(0,0,1,0,limit,half,fat),true)
 assert.equal(coneContains(0,0,1,0,limit,half,{x:108,y:0,radius:-12}),false)
 assert.equal(coneContains(0,0,2,0,limit,half,{x:90,y:0,radius:0}),true)
})

test('技能冷却剩余 0.25 秒时仍能缓冲到 0.30 秒窗口',()=>{
 const {w,a,b,advance}=duel('Lux',80)
 a.skills![0]=.25
 assert(w.enqueue(1,{type:'cast',index:0,x:b.x,y:b.y}))
 advance(1)
 assert.equal(a.skills![0]!>.2,true)
 for(let i=0;i<20;i++)advance(1)
 assert(a.skills![0]!>1,'0.25 秒预输入应在冷却结束后放出')
 const late=duel('Lux',80)
 late.a.skills![0]=.36
 assert(late.w.enqueue(1,{type:'cast',index:0,x:late.b.x,y:late.b.y}))
 late.advance(1)
 for(let i=0;i<22;i++)late.advance(1)
 assert(late.a.skills![0]!<.05,'超出 0.30 秒窗口的预输入不应补放')
})

test('普攻冷却剩余不足 0.30 秒时保留最后一次攻击指令',()=>{
 const w=new ChallengeSession('buffer',undefined,false,123)
 w.addPlayer({peerId:1,name:'盖伦',hero:'Garen',team:0,bot:false},3)
 w.addPlayer({peerId:2,name:'靶',hero:'Lux',team:1,bot:false},3)
 const a=w.heroOf(1)!,b=w.heroOf(2)!
 Object.assign(a,{x:1480,netX:1480,y:0,netY:0,autoAttack:false,_atkCd:.22})
 Object.assign(b,{x:1518,netX:1518,y:0,netY:0,autoAttack:false,hp:8000,maxHp:8000})
 w.attackTarget(1,b.id)
 const hp=b.hp
 for(let i=0;i<20;i++)w.advanceFrame()
 assert(b.hp<hp||!!a.attackWindup,'缓冲的普攻应在冷却结束后出手')
})

test('盖伦锁定 150 外英雄后，追击圈外会失锁而不会继续被拉走',()=>{
 const w=new ChallengeSession('leash',undefined,false,123)
 w.addPlayer({peerId:1,name:'盖伦',hero:'Garen',team:0,bot:false},3)
 w.addPlayer({peerId:2,name:'靶',hero:'Ashe',team:1,bot:false},3)
 const a=w.heroOf(1)!,b=w.heroOf(2)!
 Object.assign(a,{x:1480,netX:1480,y:0,netY:0,autoAttack:false})
 Object.assign(b,{x:1680,netX:1680,y:0,netY:0,autoAttack:false,hp:8000,maxHp:8000})
 w.attackTarget(1,b.id)
 w.advanceFrame()
 w.advanceFrame()
 assert.equal(a.target,null)
 assert.equal(a.order,'idle')
})

test('目标先进入追击再逃出追击圈时立即拆锁',()=>{
 const w=new ChallengeSession('leash-move',undefined,false,123)
 w.addPlayer({peerId:1,name:'盖伦',hero:'Garen',team:0,bot:false},3)
 w.addPlayer({peerId:2,name:'靶',hero:'Ashe',team:1,bot:false},3)
 const a=w.heroOf(1)!,b=w.heroOf(2)!
 Object.assign(a,{x:1480,netX:1480,y:0,netY:0,autoAttack:false})
 const inside=a.x+Math.min(90,chaseReach(a,b)-8)
 Object.assign(b,{x:inside,netX:inside,y:0,netY:0,autoAttack:false,hp:8000,maxHp:8000})
 w.attackTarget(1,b.id)
 w.advanceFrame()
 w.advanceFrame()
 assert.equal(a.order,'attackMove')
 assert(a.target)
 const outside=a.x+chaseReach(a,b)+20
 Object.assign(b,{x:outside,netX:outside})
 w.advanceFrame()
 assert.equal(a.target,null)
 assert.equal(a.order,'idle')
})

test('恐惧期间丢弃技能缓冲，方向技在出手帧按当前面向重瞄',()=>{
 const feared=duel('Lux',80)
 feared.a.skills![0]=.2
 assert(feared.w.enqueue(1,{type:'cast',index:0,x:feared.b.x,y:feared.b.y}))
 feared.advance(1)
 feared.a.fearUntil=feared.w.time+1
 for(let i=0;i<16;i++)feared.advance(1)
 assert(feared.a.skills![0]!<.05,'恐惧中缓冲的技能不应补放')

 const aimed=duel('Ryze',80)
 aimed.a.castUntil=aimed.w.time+.2
 aimed.a.facing=0
 assert(aimed.w.enqueue(1,{type:'cast',index:0,x:aimed.a.x,y:aimed.a.y+200}))
 aimed.advance(1)
 aimed.a.facing=Math.PI/2
 for(let i=0;i<16;i++)aimed.advance(1)
 assert(aimed.a.skills![0]!>1)
 assert(Math.abs((aimed.a.facing??0)-Math.PI/2)<.35,'缓冲方向技应按出手时面向重瞄')
})

test('落点技能缓冲后转向仍打原始坐标，方向和扇形按新面向重瞄',()=>{
 const point=(hero:string,index:number)=>{
  const d=duel(hero,80)
  const x=d.a.x+70,y=d.a.y+90
  d.a.castUntil=d.w.time+.2
  d.a.facing=0
  assert(d.w.enqueue(1,{type:'cast',index,x,y}))
  d.advance(1)
  d.a.facing=Math.PI/2
  for(let i=0;i<16;i++)d.advance(1)
  assert(d.a.skills![index]!>0,hero)
  return {d,x,y}
 }
 const luxE=point('Lux',2)
 const luxBolt=luxE.d.w.projectiles.find(p=>p.sourceId===luxE.d.a.id)
 assert(luxBolt,'拉克丝 E 应生成落点弹道')
 assert(Math.hypot((luxBolt!.toX??luxBolt!.x)-luxE.x,(luxBolt!.toY??luxBolt!.y)-luxE.y)<8,'area 应保留原始落点')
 const karthus=point('Karthus',0)
 const qZone=karthus.d.w.zones.find(z=>z.source.$unit===karthus.d.a.id)
 assert(qZone,'卡尔萨斯 Q 应生成落点区域')
 assert(Math.hypot(qZone!.x-karthus.x,qZone!.y-karthus.y)<8,'area 应保留原始落点')
 const luxQ=point('Lux',0)
 const bolt=luxQ.d.w.projectiles.find(p=>p.sourceId===luxQ.d.a.id)
 assert(bolt,'拉克丝 Q 应生成弹道')
 const aim=Math.atan2(luxQ.x-luxQ.d.a.x,luxQ.y-luxQ.d.a.y)
 const shot=Math.atan2((bolt!.toX??bolt!.x)-luxQ.d.a.x,(bolt!.toY??bolt!.y)-luxQ.d.a.y)
 assert(Math.abs(shot-aim)<.2,'location 应保留原始落点方向')
 assert(Math.abs((luxQ.d.a.facing??0)-Math.PI/2)>.5,'location 不应改按新面向重瞄')

 const cone=duel('Ashe',80)
 cone.a.castUntil=cone.w.time+.2
 cone.a.facing=0
 assert(cone.w.enqueue(1,{type:'cast',index:1,x:cone.a.x,y:cone.a.y+180}))
 cone.advance(1)
 cone.a.facing=Math.PI/2
 for(let i=0;i<16;i++)cone.advance(1)
 assert(cone.a.skills![1]!>1)
 assert(Math.abs((cone.a.facing??0)-Math.PI/2)<.35,'cone 应按出手时面向重瞄')
})

test('魅惑击飞沉默期间普攻缓冲不会触发攻击',()=>{
 for(const lock of ['charm','airborne','silence'] as const){
  const w=new ChallengeSession('cc-'+lock,undefined,false,123)
  w.addPlayer({peerId:1,name:'盖伦',hero:'Garen',team:0,bot:false},3)
  w.addPlayer({peerId:2,name:'靶',hero:'Lux',team:1,bot:false},3)
  const a=w.heroOf(1)!,b=w.heroOf(2)!
  Object.assign(a,{x:1480,netX:1480,y:0,netY:0,autoAttack:false,_atkCd:.18})
  Object.assign(b,{x:1518,netX:1518,y:0,netY:0,autoAttack:false,hp:8000,maxHp:8000})
  w.attackTarget(1,b.id)
  w.advanceFrame()
  a.target=null
  a.order='idle'
  a[lock]=1
  const hp=b.hp
  for(let i=0;i<16;i++)w.advanceFrame()
  assert.equal(b.hp,hp,lock)
  assert(!a.attackWindup,lock)
  assert.equal(a.target,null,lock)
 }
})

test('缓冲期间没有转身时，瑞兹 Q 保留与英雄面向不同的瞄准方向',()=>{
 const {w,a,advance}=duel('Ryze',80)
 a.castUntil=w.time+.2
 a.facing=0
 assert(w.enqueue(1,{type:'cast',index:0,x:a.x+180,y:a.y}))
 advance(16)
 assert(a.skills![0]!>1)
 assert(Math.abs(a.facing-Math.PI/2)<.1)
})

test('新的攻击移动不会被上次点名普攻的缓冲覆盖',()=>{
 const {w,a,b,advance}=duel('Garen',210)
 a._atkCd=.12
 w.attackTarget(1,b.id)
 w.attackMove(1,a.x-240,a.y)
 advance(10)
 assert(a._attackPath)
 assert.equal(a.order,'attackMove')
})
