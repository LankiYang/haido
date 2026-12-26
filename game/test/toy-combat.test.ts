import test from 'node:test'
import assert from 'node:assert/strict'
import {ChallengeSession} from '../engine/toy/session.ts'
import {coneContains} from '../engine/cast.ts'
import {duel} from './duel.ts'
import type {Client,Unit} from '../render/toy/client.ts'
import {aimed,emptyCastBlocked,liveTarget,pick} from '../render/toy/target.ts'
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

test('对决锁定跟随真实攻击目标，死亡后立即清空',()=>{
 const p={...unit(1,0,0,'hero',0),hero:{id:'XinZhao'},range:32,target:null as unknown as Unit}
 const hero=unit(2,40,0),other={...unit(3,80,0),hero:{id:'Alistar'}}
 p.target=hero
 const g={player:p,units:[p,hero,other]}
 assert.equal(liveTarget(g)?.id,hero.id)
 hero.alive=false
 hero.hp=0
 assert.equal(liveTarget(g),undefined)
 p.target=other
 other.hidden=true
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
 Object.assign(b,{x:1630,netX:1630,y:0,netY:0,autoAttack:false,hp:8000,maxHp:8000})
 w.attackTarget(1,b.id)
 w.advanceFrame()
 w.advanceFrame()
 assert.equal(a.target,null)
 assert.equal(a.order,'idle')
})
