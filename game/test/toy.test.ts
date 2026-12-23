import assert from 'node:assert/strict'
import test from 'node:test'
import {Store} from '../../tools/server/src/store.ts'
import {battleScore,matchLimit,modes,type BattleResult} from '../shared/toy-match.ts'
import {equipBots,finishChallenge,lineup,settleClock} from '../engine/challenge.ts'
import {launchPool} from '../engine/roster.ts'
import {purchases} from '../shared/toy-items.ts'
import {itemById} from '../engine/items.ts'
import {Rankings,type Toy,avatarUrl} from '../render/toy/sdk.ts'
import {direction,pick,aimed} from '../render/toy/target.ts'
import {GuidanceClock} from '../engine/toy/timing.ts'
import {abilityState} from '../render/toy/ability.ts'
import {placeBars} from '../render/toy/plates.ts'
import {MobileEffects} from '../render/toy/mobile-effects.ts'
import {Texture} from 'three'
import type {Client,Unit} from '../render/toy/client.ts'

test('低帧时特效寿命追赶真实时间，暂停、恢复、后台不追帧',()=>{
 const fx=new MobileEffects()
 fx.frame(100)
 fx.frame(300)
 assert.equal(fx.lifetimeStep(.05),.2)
 assert.equal(fx.lifetimeStep(0),0)
 assert.equal(fx.lifetimeStep(.016),.016)
 fx.frame(700)
 assert.equal(fx.lifetimeStep(.05),.25)
 fx.frame(2300)
 assert.equal(fx.lifetimeStep(.05),.05)
 fx.frame(0)
 fx.frame(2500)
 assert.equal(fx.lifetimeStep(.05),.05)
})

test('团战按独立弹道限制重复光效，保留首发、光束和回收后的重发',()=>{
 const fx=new MobileEffects(),ray={primitive:{__type:'VfxPrimitiveRay'}}
 const beam={primitive:{__type:'VfxPrimitiveBeam'}}
 for(let i=0;i<11;i++){
  const missile={}
  assert(!fx.skip(missile,ray,200))
  fx.add(missile,ray)
  fx.add(missile,beam)
  assert(fx.skip(missile,ray,200))
  assert(!fx.skip(missile,beam,200))
  fx.release(missile,ray)
  assert(!fx.skip(missile,ray,200))
 }
 const base=new Texture()
 base.needsUpdate=true
 const version=base.source.version,clone=fx.clone(base)
 assert.equal(base.source.version,version)
 assert.equal(clone.source,base.source)
 assert(clone.version>0)
 clone.offset.set(1,1)
 assert.equal(base.offset.x,0)
})

test('触屏画质仅在持续掉帧时逐级调整，暂停和单帧抖动不降档，平稳后恢复',()=>{
 const fx=new MobileEffects()
 let now=10
 fx.frame(now)
 const run=(n:number,ms:number)=>{for(let i=0;i<n;i++)fx.frame(now+=ms)}
 run(35,16);run(1,300);run(30,16)
 run(1,4000);fx.frame(0);run(1,100)
 assert.deepEqual([fx.dpr,fx.budget],[1.25,144])
 run(20,40)
 assert.deepEqual([fx.dpr,fx.budget],[1,112])
 run(50,1000/30)
 assert.equal(fx.dpr,1)
 run(45,50)
 assert.deepEqual([fx.dpr,fx.budget],[.9,84])
 run(120,16)
 assert.equal(fx.dpr,.9)
 run(180,16)
 assert.equal(fx.dpr,1)
 run(300,16)
 assert.equal(fx.dpr,1.25)
 run(50,70)
 fx.clear()
 assert.equal(fx.dpr,1.25)
})

test('特效贴图只复用同一发射器已释放的贴图，重置 UV，按像素预算回收',()=>{
 const fx=new MobileEffects(),emitter={textureUrl:'smoke'}
 const base=new Texture()
 base.image={width:512,height:512}
 const map=base.clone()
 map.repeat.set(.5,.25)
 map.offset.set(.4,.8)
 map.rotation=.33
 map.matrixAutoUpdate=false
 assert(fx.recycle(emitter,map))
 assert.equal(fx.take({...emitter},base),undefined)
 assert.equal(fx.take(emitter,new Texture()),undefined)
 assert.equal(fx.take(emitter,base),map)
 assert.equal(fx.take(emitter,base),undefined)
 assert(map.repeat.equals(base.repeat)&&map.offset.equals(base.offset))
 assert.equal(map.rotation,0)
 assert(map.matrixAutoUpdate)
 let disposed=0
 for(let i=0;i<14;i++){
  const tex=base.clone()
  tex.addEventListener('dispose',()=>disposed++)
  const owner={...emitter}
  assert(fx.recycle(owner,tex))
  assert(!fx.recycle(owner,base.clone()))
 }
 assert.equal(disposed,2)
 fx.clear()
 assert.equal(disposed,14)
})

function round(hero='Garen'){
 const store=new Store()
 const {peer}=store.login({type:'hello',name:'北岸',protocol:15},()=>{},()=>{})
 store.startChallenge(peer,hero,['flash','heal'],lineup(hero,()=>.31))
 const room=store.rooms.get(peer.roomId!)!
 return {store,peer,room,world:room.world!}
}

test('Toy 首发英雄均有独立的三人队阵容和可用装备',()=>{
 for(const hero of launchPool){
  const bots=lineup(hero)
  assert.equal(new Set([hero,...bots]).size,6)
  assert(bots.every(b=>launchPool.includes(b)))
  assert(!bots.includes('Yuumi'))
  const plan=purchases[hero]!
  assert(plan.every(id=>itemById(id)),hero+' 商店')
  const {world,store,peer,room}=round(hero)
  assert.equal(room.maxPlayers,6)
  assert.equal(room.continuous,false)
  assert.equal(world.players.size,6)
  assert.equal([...world.players.values()].filter(p=>p.team===0).length,3)
  assert.equal(world.players.get(peer.id)?.hero,hero)
  const initial=world.players.get(peer.id)!.gold
  equipBots(world)
  for(const p of world.players.values()){
   assert.deepEqual(p.items,p.bot?purchases[p.hero]!.slice(0,2):[])
   const cost=p.items.reduce((sum,id)=>sum+itemById(id)!.price,0)
   assert.equal(p.gold,initial-cost)
  }
  store.handle(peer,{type:'leave'})
  assert.equal(peer.roomId,null)
  assert.equal(store.rooms.size,0)
  store.startChallenge(peer,hero,['flash','heal'],bots)
  assert.equal(store.rooms.size,1)
 }
 assert.throws(()=>lineup('NotInRoster'))
})

test('5V5 单机每位首发英雄均能与四名队友对战五名人机，含购物、计时、结算和退出',()=>{
 for(const hero of launchPool){
  const store=new Store()
  const {peer}=store.login({type:'hello',name:'试炼者'},()=>{},()=>{})
  const bots=lineup(hero,()=>.69,10)
  assert.equal(new Set([hero,...bots]).size,10)
  assert(!bots.includes('Yuumi'))
  store.startChallenge(peer,hero,['flash','heal'],bots)
  const room=store.rooms.get(peer.roomId!)!,world=room.world!
  assert.equal(room.maxPlayers,10)
  assert.equal(room.continuous,false)
  assert.equal(world.players.get(peer.id)?.team,0)
  assert.equal(world.players.get(peer.id)?.hero,hero)
  const seats=[...world.players.values()]
  assert.equal(seats.filter(p=>p.bot).length,9)
  assert.equal(seats.filter(p=>p.bot&&p.team===0).length,4)
  assert.equal(seats.filter(p=>p.bot&&p.team===1).length,5)
  equipBots(world)
  for(const bot of seats.filter(p=>p.bot))assert.equal(bot.items.length,2)
  world.advanceFrame()
  assert(world.time>0)
  world.winner=0
  assert.equal(finishChallenge(world,peer.id,'round',10)?.winner,true)
  assert.equal(finishChallenge(world,peer.id,'round',6),null)
  store.handle(peer,{type:'leave'})
  assert.equal(store.rooms.size,0)
 }
})

test('Toy 限时以推塔优先，同塔才比击杀，完全相等平局，基地胜负优先',()=>{
 const {peer,world}=round()
 const me=world.players.get(peer.id)!
 const enemy=[...world.players.values()].find(v=>v.team===1)!
 const tower=world.units.find(u=>u.kind==='tower'&&u.team===1)!
 me.kills=2
 assert.equal(matchLimit,3000)
 world.time=360
 settleClock(world)
 assert.equal(world.winner,null)
 world.time=matchLimit-.01
 settleClock(world)
 assert.equal(world.winner,null)
 assert.equal(finishChallenge(world,peer.id,'round'),null)
 world.time=matchLimit
 enemy.kills=2
 settleClock(world)
 assert.equal(world.winner,-1)
 assert.equal(finishChallenge(world,peer.id,'draw')?.verdict,'draw')
 world.winner=null
 enemy.kills++
 settleClock(world)
 assert.equal(world.winner,1)
 tower.alive=false
 settleClock(world)
 assert.equal(world.winner,1)
 world.winner=null
 settleClock(world)
 assert.equal(world.winner,0)
 const row=finishChallenge(world,peer.id,'new')!
 assert.equal(row.score,1600)
 assert.equal(row.towers,1)
 assert.equal(finishChallenge(world,enemy.peerId,'test'),null)
})
test('最后一帧仍结算基地水晶伤害，两座门牙塔清空前基地不受伤',()=>{
 const {peer,world}=round()
 const enemy=[...world.players.values()].find(v=>v.team===1)!
 enemy.kills=20
 const me=world.heroOf(peer.id)!
 const core=world.units.find(u=>u.team===1&&u.kind==='nexus')!
 const defenders=world.units.filter(u=>u.team===1&&u.stage!==undefined&&u.kind!=='nexus').sort((a,b)=>a.stage!-b.stage!)
 assert.equal(defenders.filter(u=>u.stage===3).length,2)
 for(const unit of defenders){
  world.applyDamage(core,100000,'true',me)
  world.applyDamage(unit,100000,'true',me)
  world.advanceFrame()
  assert(!unit.alive&&core.alive)
  assert.equal(world.winner,null)
 }
 world.time=matchLimit-.01
 world.applyDamage(core,100000,'true',me)
 world.advanceFrame()
 assert.equal(world.time,matchLimit)
 assert.equal(world.winner,0)
 assert.equal(finishChallenge(world,peer.id,'deadline')?.verdict,'nexus')
})

test('Toy 分值来自单局，不会出现负分与非数',()=>{
 assert.equal(battleScore({winner:true,kills:7,deaths:3,assists:6,towers:0}),2305)
 assert.equal(battleScore({winner:false,kills:0,deaths:15,assists:1,towers:0}),0)
 assert.equal(battleScore({winner:true,kills:NaN,deaths:-1,assists:Infinity,towers:2}),1600)
})

const row:BattleResult={id:'round',hero:'Garen',winner:true,seconds:360,kills:7,deaths:3,assists:6,towers:0,score:2305,participated:true}
const fake=(opts:Partial<Toy>={}):Toy=>({
 async getUserProfile(){return {nickname:'北岸',avatar:'',toyOpenId:'not-exported'}},
 async getRankList(){return []},async getMyRank(){return {ranked:false,rank:0,score:0}},
 async submitScore(){},...opts
})
test('Toy 游客、空局、授权被拒、无积分、不同账号均不提交，未存储平台标识',async()=>{
 let calls=0,denied=true
 const board=new Rankings(async()=>fake({
  async getUserProfile(){if(denied)throw {type:'user_denied'};return fake().getUserProfile()},
  async submitScore(){calls++}
 }))
 await assert.rejects(board.list('week'))
 await assert.rejects(board.signIn())
 await assert.rejects(board.submit(row,null))
 denied=false
 const player=await board.signIn()
 assert.deepEqual(player,{nickname:'北岸',avatar:''})
 await assert.rejects(board.submit({...row,participated:false},player))
 await assert.rejects(board.submit({...row,score:0},player))
 await assert.rejects(board.submit({...row,score:row.score+1},player))
 await assert.rejects(board.submit({...row,seconds:-1},player))
 await assert.rejects(board.submit({...row,hero:'Invalid'},player))
 await assert.rejects(board.submit(row,{...player}))
 assert.equal(calls,0)
 assert.equal(avatarUrl('javascript:void(0)'),'')
 assert.equal(avatarUrl('//i0.hdslb.com/a.jpg'),'https://i0.hdslb.com/a.jpg')
})
test('Toy 榜单按周期缓存，合并并行读取和重复结算，提交成功后重读',async()=>{
 const calls:string[]=[]
 const board=new Rankings(async()=>fake({
  async getRankList(input){calls.push(input.period);return []},
  async getMyRank(){calls.push('mine');return {ranked:true,score:550,rank:3}},
  async submitScore(input){calls.push('post');assert.equal(input.board,1);assert.equal(input.score,row.score);
   assert(input.scoreNote.length<=200);assert(!input.scoreNote.includes('北岸'))}
 }))
 const user=await board.signIn()
 await Promise.all([board.list('week'),board.list('week')])
 await board.list('week')
 const r=await board.list('all')
 assert.equal(r.mine?.rank,3)
 await Promise.all([board.submit(row,user),board.submit(row,user)])
 await board.submit(row,user)
 await board.list('all')
 assert.deepEqual(calls,['week','mine','all','mine','post','all','mine'])
})

test('5V5 用独立榜位，资料和个人名次合并并发请求，换号即使同名也不会串分',async()=>{
 let id='first',reads=0,profiles=0,writes=0
 const board=new Rankings(async()=>fake({
  async getUserProfile(){profiles++;return {nickname:'同名玩家',avatar:'',toyOpenId:id}},
  async getMyRank(input){assert.equal(input.board,2);reads++;return {ranked:true,rank:8,score:50}},
  async getRankList(input){assert.equal(input.board,2);return []},
  async submitScore(){writes++}
 }),Date.now,2)
 const [user,same]=await Promise.all([board.signIn(),board.signIn()])
 assert.equal(same,user)
 assert.equal(profiles,1)
 const bind=await board.seatOwner('a')
 assert.equal(bind?.length,64)
 assert.notEqual(bind,await board.seatOwner('b'))
 const [personal,opened]=await Promise.all([board.personal(),board.list('week')])
 assert.equal(personal,opened.mine)
 assert.equal(reads,1)
 assert.equal(writes,0)
 id='second'
 await assert.rejects(board.submit(row,user),{type:'account_changed'})
 assert.equal(board.player,null)
 await board.signIn()
 assert.notEqual(bind,await board.seatOwner('a'))
 assert.equal(writes,0)
})
test('模式切换保留授权，未完成的榜单读取和分数提交仍归属原对局',async()=>{
 const reads:number[]=[],writes:number[]=[]
 const board=new Rankings(async()=>fake({
  async getMyRank(input){reads.push(input.board);return {ranked:false,rank:0,score:0}},
  async submitScore(input){writes.push(input.board)}
 }))
 const account=await board.signIn()
 const three=board.personal()
 board.select(modes.five.board)
 const five=board.personal()
 const submit=board.submit(row,account)
 board.select(modes.rooms.board)
 await Promise.all([three,five,submit,board.personal()])
 assert.equal(board.player,account)
 assert.deepEqual(reads,[1,3,2])
 assert.deepEqual(writes,[3])
})
test('Toy 未开放 OpenID 仍可显示资料，读取排名失败不撤销登录',async()=>{
 const board=new Rankings(async()=>fake({
  async getUserProfile(){return {nickname:'旅人',avatar:''}},
  async getMyRank(){throw {type:'no_permission'}}
 }))
 const user=await board.signIn()
 await assert.rejects(board.personal())
 assert.equal(board.player,user)
 assert.equal(await board.seatOwner('a'),undefined)
})
test('Toy 接口繁忙不轮询，按指数退避且允许稍后手动重试',async()=>{
 let now=0,calls=0
 const board=new Rankings(async()=>fake({
  async submitScore(){if(++calls<3)throw {type:'http_error',code:307044}}
 }),()=>now)
 const user=await board.signIn()
 await assert.rejects(board.submit(row,user))
 const wait=board.wait
 assert(wait>0)
 await assert.rejects(board.list('week'))
 await assert.rejects(board.submit(row,user))
 assert.equal(calls,1)
 now+=wait*1000
 await assert.rejects(board.submit(row,user))
 assert(board.wait>wait)
 now+=board.wait*1000
 await board.submit(row,user)
 await board.submit(row,user)
 assert.equal(calls,3)
})

test('Toy 触屏方向经摄像机逆投影，技能与普攻均避开无效目标',()=>{
 const target=(id:number,x:number,y:number,kind='hero'):Unit=>({x,y,id,kind,team:1,hp:500,maxHp:500,alive:true})
 const p={...target(1,100,100),team:0,hero:{id:'Ashe'},range:100}
 const enemy=target(2,160,100),minion=target(3,143,100,'minion'),other=target(4,92,56)
 const c={game:{player:p,units:[p,{...target(9,102,100),hidden:true},enemy,minion,other],canHit:()=>true},
  project:(x:number,y:number)=>({x:x+y+40,y:y-x+40}),
  unproject:(x:number,y:number)=>({x:(x-y)/2,y:(x+y-80)/2}),
  input:{canTarget:(t:Unit)=>t.id!==4,inTargetRange:()=>true},skillType:(i:number)=>i===0?'Unit':'Cone',range:()=>130} as unknown as Client
 const delta={x:40,y:-40}
 const axis=direction(c,p,delta.x,delta.y)
 assert.equal(axis.x,1);assert.equal(axis.y,0)
 assert.equal(pick(c,0,axis)?.id,enemy.id)
 assert.equal(pick(c,null,undefined,'lane')?.id,minion.id)
 const aimedSkill=aimed(c,1,delta,1)
 assert.equal(aimedSkill.point.y,100)
 assert.equal(aimedSkill.point.x,230)
 assert.equal(aimed(c,0,delta,1).target,enemy)
})

test('触屏状态区分被动、专注、二段施法和弹药',()=>{
 const p={hero:{id:'Vayne'},spellRanks:[5,5,5,3],skills:[0,0,0,0]} as Client['game']['player']
 assert.equal(abilityState(p,1,1)?.badge,'被动')
 p.hero.id='Teemo'
 assert.equal(abilityState(p,2,1)?.badge,'被动')
 p.teemoAmmo=2
 assert.equal(abilityState(p,3,1)?.badge,'2')
 p.hero.id='Ashe'
 assert(abilityState(p,0,1)?.reason)
 p.asheFocus=4
 assert(abilityState(p,0,1)?.ready)
 assert.equal(abilityState(p,0,1)?.reason,undefined)
 p.hero.id='Jax'
 p.jaxEUntil=3
 p.jaxERecastAt=2
 assert.equal(abilityState(p,2,1)?.ready,false)
 assert(abilityState(p,2,2.1)?.recast)
 assert.equal(abilityState(p,2,3),undefined)
 p.hero.id='Lux'
 p.luxZone={}
 assert(abilityState(p,2,10)?.recast)
})
test('双指移动不追击射程外的敌人，亚索大招只选击飞名单',()=>{
 const p={hero:{id:'Yasuo'},x:0,y:0,id:1,team:0,range:35,radius:10,skills:[0,0,0,0],spellRanks:[1,1,1,1],
  windTargets:[3]}
 const enemy={id:2,kind:'hero',x:30,y:0,team:1,alive:true,hp:100,maxHp:100,radius:10}
 const flying={...enemy,id:3,x:115}
 const c={game:{player:p,units:[enemy,flying],canHit:()=>true},selected:enemy,
  input:{canTarget:()=>true,inTargetRange:()=>true},range:()=>300,skillType:()=>'Unit'} as unknown as Client
 assert.equal(pick(c,3)?.id,3)
 assert(abilityState(c.game.player,3,0)?.ready)
 p.windTargets=[]
 assert.equal(pick(c,3),undefined)
 assert(abilityState(c.game.player,3,0)?.reason)
 assert.equal(pick(c,null,undefined,'auto',true)?.id,2)
 enemy.alive=false
 assert.equal(pick(c,null,undefined,'auto',true),undefined)
 assert.equal(pick(c,null)?.id,3)
})
test('十名英雄重叠时各自固定在头顶，选中只改变绘制优先级和血条大小',()=>{
 const bars=Array.from({length:10},(_,id)=>({id,top:{x:422,y:174},self:id===0,selected:id===2,enemy:id>=5,rider:false}))
 const layout=placeBars(bars,844,390)
 assert.equal(layout.length,10)
 assert.deepEqual(layout.slice(0,2).map(b=>b.id),[0,2])
 assert.deepEqual(placeBars([...bars].reverse(),844,390),layout)
 for(const b of layout){
  assert(b.named)
  assert.deepEqual(b.at,{x:422,y:174-29.1})
 }
})

test('触屏并排行走时名字跟随队友，亚像素抖动不会反复换边或隐藏',()=>{
 const group=[{x:428,y:142},{x:435,y:133},{x:437,y:117}]
 let last:ReturnType<typeof placeBars>=[]
 for(let i=0;i<180;i++){
  // Reorder the snapshot; placement belongs to the hero, not its array slot.
  const units=group.map((p,id)=>({id,self:id===0,selected:false,enemy:false,rider:false,
   top:{x:p.x+i*.4+.45*Math.sin(i+id),y:p.y-i*.08+.45*Math.cos(i+id)}}))
  const next=placeBars(i%2?units.reverse():units,844,390)
  assert.equal(next.length,3)
  for(const b of next){
   assert.ok(b.named)
   const prev=last.find(a=>a.id===b.id)
   if(prev)assert.ok(Math.hypot(b.at.x-prev.at.x,b.at.y-prev.at.y)<5,'名字离开队友 '+b.id)
  }
  last=next
 }
})

test('触屏切回主攻击，附近英雄优先于刚选的塔和残血兵，专用键只选对应类别',()=>{
 const target=(id:number,x:number,kind='hero'):Unit=>({x,y:0,id,kind,team:1,hp:500,maxHp:500,alive:true})
 const p={...target(1,0),team:0,hero:{id:'Ashe'},range:164}
 const enemy=target(2,151),minion={...target(3,24,'minion'),hp:1},tower=target(4,70,'tower')
 for(const selected of [minion,tower]){
  const c={selected,game:{player:p,units:[p,enemy,minion,tower],canHit:()=>true}} as unknown as Client
  assert.equal(pick(c,null),enemy)
  assert.equal(pick(c,null,undefined,'lane'),minion)
  assert.equal(pick(c,null,undefined,'tower'),tower)
  enemy.hidden=true
  assert.equal(pick(c,null),minion)
  enemy.hidden=false
 }
})

test('靠屏幕边缘不挪位，附身英雄保留固定高度',()=>{
 const b={id:1,top:{x:2,y:8},self:false,selected:false,enemy:true,rider:false}
 const normal=placeBars([b],844,390)[0]!
 assert.equal(normal.at.x,2)
 assert(normal.at.y<0)
 assert.equal(placeBars([{...b,rider:true}],844,390)[0]!.at.y,normal.at.y-25)
})

test('冰桥仅在本机操控短时技能时限制低帧率下的后台超前，恢复后不补跑',()=>{
 const clock=new GuidanceClock()
 for(const frameMs of [10,16,20,33,50,80,100]){
  clock.presented()
  for(let j=0;j<10;j++)assert.equal(clock.delta(frameMs/10,true),frameMs/10)
 }
 clock.presented()
 let advanced=0
 for(let i=0;i<60;i++)advanced+=clock.delta(20,true)
 // A 1200 ms renderer stall must not consume Alpha Strike's 924 ms.
 assert(advanced>100&&advanced<240)
 clock.presented()
 assert.equal(clock.delta(16,true),16)
 assert.equal(clock.delta(100,false),100)
 assert.equal(clock.delta(100,true),100)
 assert.equal(clock.delta(200,false),200)
 assert.equal(clock.delta(200,false),200)
})
