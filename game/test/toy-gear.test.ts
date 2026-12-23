import assert from 'node:assert/strict'
import test from 'node:test'
import {Store} from '../../tools/server/src/store.ts'
import {ChallengeSession} from '../engine/toy/session.ts'
import {itemActions,itemKey,purchases,unavailableItems} from '../shared/toy-items.ts'
import {itemById} from '../engine/items.ts'
import {isTargetable} from '../engine/systems/status.ts'
import {applyControl} from '../engine/systems/control.ts'
import {ACTIVE_ITEM_IDS} from '../engine/systems/item-active.ts'

function setup(id:string){
 const store=new Store()
 const {peer}=store.login({type:'hello',name:'旅人',protocol:15},()=>{},()=>{})
 store.startChallenge(peer,'Lux',['flash','heal'],['Ashe','Ryze','Tristana','Veigar','Jax'])
 const w=store.rooms.get(peer.roomId!)!.world!
 assert(w instanceof ChallengeSession)
 const slot=w.players.get(peer.id)!
 slot.gold=20000
 assert.ok(w.buy(peer.id,id),'无法购买 '+id)
 const u=w.heroOf(peer.id)!
 const ally=w.units.find(v=>v.kind==='hero'&&v.team===0&&v!==u)!
 const enemy=w.units.find(v=>v.kind==='hero'&&v.team===1)!
 for(const v of w.units)if(v.kind==='hero'){
  v._ice!.earned=4 // isolate item tests from automatic bot choices
  v._botCd=600
  v.autoAttack=false
  v.order='hold'
  v.hp=v.maxHp=3000
  v.armor=v.mr=0
 }
 for(const [actor,x] of [[u,1420],[ally,1395],[enemy,1490]] as const){
  actor.x=actor.netX=x
  actor.y=actor.netY=0
 }
 const use=()=>w.useItem(peer.id,0,enemy.x,enemy.y,ally.id)
 const tick=(n:number)=>{for(let i=0;i<n;i++)w.tick(.02)}
 return {w,peer,slot,u,ally,enemy,use,tick}
}
test('冰桥装备数据覆盖推荐路径，商店内没有只扣冷却的主动按钮',()=>{
 for(const id of ACTIVE_ITEM_IDS)assert.notEqual(!!itemActions[id],unavailableItems.has(id),id)
 for(const list of Object.values(purchases))for(const id of list)assert(!unavailableItems.has(id))
 for(const id of Object.keys(itemActions))assert(itemById(id))
})
for(const [id,def] of Object.entries(itemActions)){
 test('冰桥 · '+itemById(id)?.name+' · 生效与连续使用门禁',()=>{
  const {u,enemy,ally,w,peer,slot,use,tick}=setup(id)
  assert.equal(w.useItem(peer.id,5),false)
  assert.equal(w.useItem(peer.id,-1),false)
  assert.equal(w.useItem(peer.id,1.2),false)
  if(def.mode==='ally')assert.equal(w.useItem(peer.id,0,0,0,enemy.id),false)
  if(def.mode==='dash'||def.mode==='cone'||def.mode==='ground')assert.equal(w.useItem(peer.id,0,NaN,2),false)
  if(id==='2003'){
   assert(!use())
   u.hp-=400
  }
  if(itemKey(id)==='3140')u.stun=u.slow=2
  if(id==='3222'){ally.hp-=300;ally.root=2}
  assert(use(),id)
  assert(!use(),'重复使用 '+id)
  if(def.cd)assert.equal(u.itemEffects!.cooldowns[id],def.cd)
  assert.equal(slot.shopHistory.length,0)
  switch(id){
   case '2003':tick(50);assert.equal(slot.items.length,0);assert(u.hp>=2607&&u.hp<2620);break
   case '3140':case '3139':case '6035':assert(!u.stun&&!u.slow);break
   case '2065':assert.equal(ally._speedBuffMult,1.3);break
   case '3142':assert.equal(u._speedBuffMult,1.25);break
   case '3143':assert(enemy.slow>0);break
   case '6664':enemy.x=u.x+20;tick(1);assert(enemy.slow>0);break
   case '3222':assert(!ally.root&&ally.hp>2700);break
   case '3190':case '3193':{
    const v=id==='3190'?ally:u
    const value=v.shield
    assert(value>0)
    tick(30)
    assert(v.shield>0&&v.shield<value)
    tick(121)
    assert.equal(v.shield,0)
    break
   }
   case '3050':{
    applyControl(w.time,u.id,enemy,{kind:'root',duration:1})
    w.applyDamage(enemy,10,'true',ally)
    tick(1)
    assert(enemy.hp<2989)
    break
   }
   case '3109':{
    w.applyDamage(ally,100,'true',enemy)
    tick(1)
    assert.equal(ally.hp,2910)
    assert.equal(u.hp,2990)
    break
   }
   case '2420':case '3157':{
    if(id==='2420')assert.equal(slot.items[0],'2421')
    assert(!isTargetable(w,u))
    assert(!w.enqueue(peer.id,{type:'move',x:1300,y:0}))
    w.applyDamage(u,500,'true',enemy)
    tick(126)
    assert.equal(u.hp,3000)
    assert(isTargetable(w,u)&&!u._invulnerable)
    w.applyDamage(u,500,'true',enemy)
    tick(1)
    assert.equal(u.hp,2500)
    break
   }
   case '3107':{
    ally.hp-=500
    tick(124)
    assert.equal(enemy.hp,3000)
    const beforeHeal=ally.hp
    for(let frame=0;frame<3&&enemy.hp===3000;frame++)tick(1)
    // Redemption should deal exactly 10% before any subsequent regen.
    assert(Math.abs(enemy.hp-2700)<.1&&ally.hp-beforeHeal>=130)
    break
   }
   default:{
    if(id==='6656')assert(enemy.root>0)
    if(id==='6631')assert(enemy.slow>0)
    if(def.mode==='dash')assert(u.x>1420)
    tick(19)
    assert(enemy.hp<3000,id+' 伤害')
   }
  }
 })
}
test('冰桥 · 药水叠瓶、打断与用完后同步背包',()=>{
 const {w,peer,u,slot}=setup('2003')
 u.x=45
 assert(w.buy(peer.id,'2003'))
 u.hp-=500
 const before=u.hp
 assert(w.useItem(peer.id,0))
 assert.equal(slot.itemStacks['2003'],1)
 assert.equal(slot.items[0],'2003')
 assert(!w.undo(peer.id))
 for(let i=0;i<750;i++){w.time+=.02;w.equipment.tick(.02)}
 assert(Math.abs(u.hp-before-120)<.001)
 assert.equal(u.potionTime,0)
 w.time+=.02
 assert(w.useItem(peer.id,0))
 assert.equal(slot.items.length,0)
 assert.equal(u.inventoryItems?.length,0)
 u.alive=false
 w.equipment.tick(.02)
 assert.equal(u.potionTime,0)
})
test('冰桥 · 救赎可阵亡施放，落点在等待期固定',()=>{
 const {w,u,ally,enemy,use,tick}=setup('3107')
 u.alive=false
 u.respawn=10
 ally.hp-=300
 assert(use())
 enemy.x=1850
 tick(128)
 assert.equal(enemy.hp,3000)
 assert(ally.hp>2700)
 assert.equal(w.time>2.5,true)
})
test('冰桥 · 突进不得穿过窄墙，禁锢时不消耗冷却',()=>{
 const {w,u,use}=setup('6671')
 u.root=1
 assert(!use())
 u.root=0
 w.nav.canWalk=x=>x<1450||x>1460
 assert(use())
 assert(u.x<1450&&u.x>=1448)
})

test('加农炮只在己方入口启用，发射消耗冷却，途中不能取消或连发',()=>{
 const {w,u,peer,tick}=setup('2003')
 assert.equal(w.cannonEnter(peer.id,0),false)
 u.x=55;u.y=0
 assert(!w.cannonEnter(peer.id,1))
 assert(w.cannonEnter(peer.id,0))
 assert(w.cannonLaunch(peer.id,1700,0))
 assert.equal(u.cannonReadyAt,undefined)
 assert(w.cannonCancel(peer.id))
 assert(w.cannonEnter(peer.id,0))
 assert.equal(w.cannonLaunch(peer.id,980,0),null)
 assert(!w.cannonCancel(peer.id))
 assert(!w.enqueue(peer.id,{type:'move',x:1122,y:0}))
 tick(60)
 assert.equal(u.cannonState,null)
 u.x=66;u.y=0
 assert(!w.cannonEnter(peer.id,0))
 w.time+=10
 assert(w.cannonEnter(peer.id,0))
})
