import {nearCannon,returnPoint} from '../../shared/toy-cannon.ts'
import type {Client,Game,Point} from './client.ts'
import {button,element,tag,icon,heroFor,label,visible,toast} from './elements.ts'
import {aimed,direction,emptyCastBlocked,facingAxis,KITE_STEP,liveTarget,pick,projectAlong,type Priority} from './target.ts'
import {AttackOrders,attackHoldEnded,stickGoal,stickInterval} from './kiting.ts'
import {Belt} from './gear.ts'
import {abilityState} from './ability.ts'
import {itemIcon,recommend,shop} from './shop.ts'

type Stick={pointer:number,base:Point,dx:number,dy:number,moving:boolean}
type Aim={pointer:number,index:number,base:Point,delta:Point,cancel:boolean,limit:number}
type Hold={pointer:number,mode:Priority,last?:number}
const moveVector=(el:HTMLElement,x:number,y:number)=>{el.style.transform='translate('+x+'px,'+y+'px)'}
const origin=(e:PointerEvent)=>({x:e.clientX,y:e.clientY})
const control=element('touch-controls')
const svg=(content:string)=>'<svg viewBox="0 0 32 32" aria-hidden="true">'+content+'</svg>'
const releaseContacts=new Set<()=>void>()
function capture(el:HTMLElement,start:(e:PointerEvent)=>boolean,move:(e:PointerEvent)=>void,finish:(e:PointerEvent,cancel:boolean)=>void){
 let pointer=-1
 releaseContacts.add(()=>{
  const current=pointer
  pointer=-1
  if(current!==-1&&el.hasPointerCapture(current))el.releasePointerCapture(current)
  el.classList.remove('down')
 })
 el.addEventListener('pointerdown',e=>{
  if(pointer!==-1||e.button!==0)return
  e.preventDefault()
  e.stopPropagation()
  if(!start(e))return
  pointer=e.pointerId
  el.setPointerCapture(pointer)
  el.classList.add('down')
 })
 el.addEventListener('pointermove',e=>{if(e.pointerId===pointer)move(e)})
 for(const type of ['pointerup','pointercancel','lostpointercapture'] as const)el.addEventListener(type,e=>{
  if(e.pointerId!==pointer)return
  pointer=-1
  el.classList.remove('down')
  finish(e,type!=='pointerup')
 })
}
export class Touch{
 c:Client
 scale=1
 stick?:Stick
 aiming?:Aim
 attack?:Hold
 orders=new AttackOrders()
 private sentStick?:Point&{at:number}
 nextMove=0
 nextHit=0
 cooldownMax:number[]=[]
 nextHud=0
 hero=''
 belt:Belt
 private alive=false
 private cannon=''
 assist=''
 lastAim?:Point
 lockId:number|null=null
 wasBusy=false
 placements:{b:HTMLButtonElement,cd:HTMLElement,up:HTMLButtonElement,rank:HTMLElement,img:HTMLImageElement,badge:HTMLElement}[]=[]
 constructor(c:Client){
  this.c=c
  control.innerHTML=`
   <div id="left-dock">
    <div id="joystick" role="group" aria-label="移动摇杆"><i></i><span id="stick-mode" hidden></span><div id="thumb"></div></div>
   </div>
   <div id="right-dock">
    <button id="hit" aria-label="普攻">${svg('<path d="m8 23 3 2 14-14 2-7-7 2L7 20m-2-3 10 10M4 28l5-5"/>')}</button>
    <button id="lane" aria-label="优先补兵">补兵</button>
    <button id="tower" aria-label="优先推塔">推塔</button>
    <div id="cancel-zone" hidden>取消</div>
    <div id="cast-tag" hidden></div>
   </div>
   <div id="duel" hidden><span></span><i></i></div>
   <button id="coin" aria-label="装备商店"><b>商店</b><span></span></button>
   <button id="buy-now" hidden></button>
   <div id="item-belt"></div>
   <button id="use-cannon" hidden>加农炮</button>
   <div id="cannon-actions" hidden>
    <span>点击地图选落点</span>
    <button id="to-front" class="sea-primary">随兵线</button>
    <button id="quit-cannon">取消</button>
   </div>
   <button id="vitals" aria-label="镜头归位"><b></b><span><i></i><em></em><small></small></span></button>
  `
  this.belt=new Belt(c)
  element('use-cannon').onclick=()=>{
   this.cancel()
   c.net.action({type:'cannonEnter',team:c.game.player.team})
  }
  element('quit-cannon').onclick=()=>c.net.action({type:'cannonCancel'})
  element('to-front').onclick=()=>{
   const g=c.game
   if(g.player.cannonState?.phase==='aim')c.net.action({type:'cannonLaunch',...returnPoint(g.player,g.units)})
  }
  capture(this.belt.dock,e=>!this.aiming&&!this.belt.active&&this.belt.start(e,this.scale),
   e=>this.belt.move(e),(e,cancel)=>this.belt.end(e,cancel))
  control.oncontextmenu=e=>e.preventDefault()
  element('coin').onclick=()=>{this.cancel();shop(c)}
  element('vitals').onclick=()=>c.focus()
  element('buy-now').onclick=()=>{
   const g=c.game,id=recommend(g)
   if(id&&g.canShop())g.buy(id)
  }
  const dock=element('right-dock')
  const stick=element('joystick')
  capture(stick,e=>{
   if(!c.game.player.alive||this.stick)return false
   const rect=stick.getBoundingClientRect()
   this.stick={pointer:e.pointerId,base:{x:rect.x+rect.width/2,y:rect.y+rect.height/2},dx:0,dy:0,moving:false}
   c.focus()
   this.updateStick(e)
   return true
  },e=>this.updateStick(e),()=>this.releaseStick())
  for(const [id,mode] of [['hit','auto'],['tower','tower'],['lane','lane']] as const){
   capture(element(id),e=>{
    if(this.attack||this.aiming||this.belt.active||!c.game.player.alive)return false
    if(c.input.queued)c.input.cancel()
    this.orders.cancelQueue()
    this.attack={pointer:e.pointerId,mode}
    this.fire(true)
    return true
   },()=>{},(e,interrupted)=>{
    if(this.attack?.pointer!==e.pointerId)return
    this.attack=undefined
    const release=attackHoldEnded(interrupted)
    if(release.resetOrders)this.orders.reset()
    if(release.forceStop&&!this.stick?.moving)c.game.stop()
   })
  }
  for(let index=0;index<6;index++){
   const wrap=tag('div')
   wrap.className='sea-ability slot-'+index
   const b=button('',()=>{}),cd=tag('strong'),rank=tag('span'),img=new Image()
   b.dataset.slot=String(index)
   img.alt=''
   img.draggable=false
   const badge=tag('small')
   badge.hidden=true
   b.append(img,cd,rank,badge)
   const up=button('+',()=>{if(c.upgrading.canUpgrade(index))c.upgrading.upgrade(index)},'plus')
   up.hidden=true
   wrap.append(b,up)
   dock.append(wrap)
   this.placements.push({b,cd,up,rank,img,badge})
   capture(b,e=>this.startAim(e,index),e=>this.updateAim(e),(e,cancel)=>this.endAim(e,cancel))
  }
 }
 resize(){
  this.scale=innerHeight>innerWidth?Math.min(1.06,innerWidth/490):Math.max(.73,Math.min(1.28,innerHeight/385,innerWidth/755))
  control.style.setProperty('--scale',String(this.scale))
 }
 cancel(){
  this.belt.active=undefined
  this.releaseStick()
  this.orders.reset()
  this.attack=undefined
  this.aiming=undefined
  this.lastAim=undefined
  this.c.input.cancel()
  visible('cancel-zone',false)
  visible('cast-tag',false)
  for(const release of releaseContacts)release()
 }
 begin(){
  this.hero=''
  this.belt.reset()
  this.alive=this.c.game.player.alive
  this.assist=''
  this.orders.reset()
  this.nextHud=this.nextMove=this.nextHit=0
  this.cooldownMax=[]
  this.resize()
  this.hud()
 }
 updateStick(e:PointerEvent){
  const s=this.stick
  if(!s||s.pointer!==e.pointerId)return
  s.dx=e.clientX-s.base.x
  s.dy=e.clientY-s.base.y
  const len=Math.hypot(s.dx,s.dy)
  const k=Math.min(1/this.scale,49/(len||1))
  moveVector(element('thumb'),s.dx*k,s.dy*k)
  if(len<10*this.scale){
   if(s.moving)this.stopStick()
   s.moving=false
   return
  }
  if(!s.moving){
   // A new gesture overrides a queued targeted cast. Continuing to hold the
   // stick while casting must not overwrite its approach order every 75 ms.
   if(this.c.input.queued&&!this.steering())this.c.input.cancel()
   this.sentStick=undefined
   this.nextMove=0
  }
  s.moving=true
  this.move(performance.now())
 }
 steering(){
  const p=this.c.game.player
  return p.alphaPath?'落点':p.guiding&&p.yuumiAttachedTo!=null?'引导':''
 }
 move(now:number){
  const s=this.stick
  if(!s?.moving||!this.c.game.player.alive)return
  if(now<this.nextMove){
   const last=this.sentStick
   if(!last||now-last.at<40||now-last.at<stickInterval(last,{x:s.dx,y:s.dy}))return
  }
  this.sentStick=undefined
  const p=this.c.game.player
  // Keep the PR #1 ack/windup lock so a kiting tap is not cancelled by the
  // same-frame stick refresh. After launch, busy() is false and movement resumes.
  if(!this.steering()&&(this.orders.busy(this.c.game)||this.c.input.queued))return
  const axis=direction(this.c,p,s.dx,s.dy)
  if(p.alphaPath){
   const target=this.c.game.units.find(u=>u.id===p.alphaPath!.targets[0])
   if(target)this.c.aimAlpha(projectAlong(target,axis,100))
   this.nextMove=now+50
   return
  }
  if(p.guiding&&p.yuumiAttachedTo!=null){
   this.lastAim=projectAlong(p,axis,300)
   this.c.aim(this.lastAim)
   this.nextMove=now+40
   return
  }
  if(this.attack)this.attack.last=undefined
  // Stick movement immediately breaks an attack-chase so melee heroes are
  // not dragged into a distant hero while the player is steering away.
  const pos=stickGoal(p,axis,Math.min(105,(p.range??50)+66),this.c.game.navigation)
  this.c.game.move(pos.x,pos.y,'joystick')
  this.sentStick={at:now,x:s.dx,y:s.dy}
  this.nextMove=now+75
 }
 stopStick(){
  if(!this.attack?.last&&!this.orders.busy(this.c.game)&&!this.c.input.queued&&!this.steering())this.c.game.stop()
 }
 releaseStick(){
  if(this.stick?.moving)this.stopStick()
  this.stick=undefined
  moveVector(element('thumb'),0,0)
 }
 fire(first=false){
  const a=this.attack
  if(!a||this.aiming||this.belt.active||!this.c.game.player.alive)return
  const g=this.c.game
  const moving=!!this.stick?.moving
  this.nextHit=performance.now()+(moving?70:90)
  if(this.c.input.queued)return
  this.orders.observe(g)
  const locked=liveTarget(g)
  if(a.last&&(!locked||locked.id!==a.last))a.last=undefined
  if(this.orders.busy(g)||moving&&this.orders.recovering(g)){
   if(first||!locked){
    const next=pick(this.c,null,undefined,a.mode,moving,moving?KITE_STEP:0)
    if(next&&(moving||next.id!==g.player.attackWindup?.targetId))this.orders.queue(this.c,next,a.mode)
   }
   return
  }
  const t=pick(this.c,null,undefined,a.mode,moving,moving?KITE_STEP:0)
  if(t){
   if((t.id!==a.last||locked?.id!==t.id)&&this.orders.issue(this.c,t))a.last=t.id
  }else if(!moving){
   if(locked)this.c.select(null)
   if(first){
    if(a.mode!=='auto')toast(a.mode==='tower'?'附近没有可攻击的建筑':'附近没有敌方小兵')
   }
  }
 }
 startAim(e:PointerEvent,index:number){
  const g=this.c.game,p=g.player
  if(this.aiming||this.belt.active||!p.alive&&!(index<4&&(p.karthusSpiritUntil??0)>g.time))return false
  if(index<4&&!p.spellRanks[index]){
   toast(index===3&&p.level<6?'大招在 6 级解锁':'点技能旁的加号学习'+this.placements[index]!.b.title)
   return false
  }
  const state=abilityState(p,index,g.time)
  if(state?.reason){toast(state.reason);return false}
  this.c.input.cancel()
  const limit=Math.max(22,Math.min(52,(innerWidth-e.clientX-5)/this.scale,(innerHeight-e.clientY-5)/this.scale))
  this.orders.cancelQueue()
  this.aiming={pointer:e.pointerId,index,base:origin(e),delta:{x:0,y:0},cancel:false,limit}
  visible('cancel-zone',true)
  visible('cast-tag',true)
  this.updateAim(e)
  return true
 }
 updateAim(e:PointerEvent){
  const a=this.aiming
  if(!a||a.pointer!==e.pointerId)return
  a.delta={x:e.clientX-a.base.x,y:e.clientY-a.base.y}
  const region=element('cancel-zone').getBoundingClientRect()
  a.cancel=Math.hypot(e.clientX-region.x-region.width/2,e.clientY-region.y-region.height/2)<region.width*.73
  element('cancel-zone').classList.toggle('inside',a.cancel)
  this.preview()
 }
 preview(){
  const a=this.aiming
  if(!a)return
  const c=this.c
  if(a.cancel){
   c.input.pending=null
   label('cast-tag','松开取消')
   return
  }
  const {point,target,self}=aimed(c,a.index,a.delta,this.scale,a.limit,this.aimFallback())
  c.aim(point)
  const kind=c.skillType(a.index)==='Unit'?'target':'skill'
  c.input.pending=self?null:{kind,index:a.index}
  if(target&&kind==='target')c.select(target)
  const name=this.placements[a.index]!.b.title
  const text=self&&target?'转移到'+(heroFor(target.hero?.id??'')?.name??'队友'):kind==='target'?(target?(heroFor(target.hero?.id??'')?.name??'锁定目标'):'无有效目标'):name
  if(element('cast-tag').textContent!==text)label('cast-tag',text)
 }
 endAim(e:PointerEvent,cancel:boolean){
  const a=this.aiming
  if(!a||a.pointer!==e.pointerId)return
  if(!cancel)this.updateAim(e)
  this.aiming=undefined
  visible('cancel-zone',false)
  visible('cast-tag',false)
  const c=this.c
  c.input.cancel()
  if(cancel||a.cancel||!c.live)return
  const {point,target}=aimed(c,a.index,a.delta,this.scale,a.limit,this.aimFallback())
  const g=c.game
  const dragged=Math.hypot(a.delta.x,a.delta.y)>=7*this.scale
  const aim=a.index===4&&!dragged&&this.stick?.moving?
   projectAlong(g.player,direction(c,g.player,this.stick.dx,this.stick.dy),c.range(4)):point
  if(emptyCastBlocked(c,a.index,dragged,target)){
   toast('附近没有可施法目标')
   return
  }
  c.aim(aim)
  this.lastAim=aim
  // Use the desktop validation path for both instant skills and queued casts.
  c.input.skill(a.index,aim,true)
  const pending=c.input.pending
  if(pending){
   if(pending.kind==='target'&&!target){c.input.cancel();toast('附近没有有效目标');return}
   c.input.pointer(0,aim,target)
   if(c.input.pending)c.input.cancel()
  }
  // Ordered delivery keeps the cast ahead of subsequent stick orders.
  // Give it one simulation step plus a frame before resuming held input.
  this.sentStick=undefined
  this.nextMove=performance.now()+40
  this.nextHit=this.nextMove
 }
 hud(){
  const c=this.c,g=c.game,p=g.player
  const phase=p.cannonState?.phase??''
  if(phase!==this.cannon){
   this.cannon=phase
   control.dataset.cannon=phase
   if(phase)this.cancel()
   else c.focus()
  }
  const readyAt=p.cannonReadyAt??0
  const cannonButton=element<HTMLButtonElement>('use-cannon')
  cannonButton.hidden=!!phase||!p.alive||!nearCannon(p)||p.yuumiAttachedTo!=null
  if(!cannonButton.hidden){
   cannonButton.disabled=g.time<readyAt||!!p.stun||(p.itemStasisUntil??0)>g.time
   const title='加农炮'+(readyAt>g.time?' '+Math.ceil(readyAt-g.time):'')
   if(cannonButton.textContent!==title)cannonButton.textContent=title
  }
  visible('cannon-actions',phase==='aim')
  const mode=this.steering()
  element('stick-mode').hidden=!mode
  if(mode!==element('stick-mode').textContent)label('stick-mode',mode)
  const hero=p.hero.id
  if(hero!==this.hero){
   this.hero=hero
   const info=heroFor(hero)
   this.placements.forEach(({b,img,up},i)=>{
    img.src=icon(hero,i)
    b.title=info?.spells[i]?.name??(i===4?'闪现':'治疗')
    b.setAttribute('aria-label',b.title)
    up.setAttribute('aria-label','升级'+b.title)
   })
  }
  for(const [i,{b,cd,up,rank,badge}] of this.placements.entries()){
   const unlearned=i<4&&!p.spellRanks[i]
   const left=Math.max(0,p.skills[i]||0)
   const state=abilityState(p,i,g.time)
   const active=left>0&&!unlearned&&!state?.recast
   const show=!!state&&!active
   badge.hidden=!show
   if(show&&badge.textContent!==state.badge)badge.textContent=state.badge
   b.classList.toggle('accent',show&&!!state?.ready)
   b.classList.toggle('condition',show&&!!state?.reason&&!state.ready)
   const description=b.title+(show?' '+state.badge:'')
   if(b.getAttribute('aria-label')!==description)b.setAttribute('aria-label',description)
   const locked=unlearned&&i===3&&p.level<6
   const text=unlearned?(locked?'6 级':'未学'):active?(left>=1?String(Math.ceil(left)):Math.max(.1,left).toFixed(1)):''
   if(cd.textContent!==text)cd.textContent=text
   this.cooldownMax[i]=active?Math.max(this.cooldownMax[i]??0,left):0
   if(active){
    const frame=Math.max(0,Math.ceil(64*left/this.cooldownMax[i]!)-1)
    const position=(frame%8)*100/7+'% '+Math.floor(frame/8)*100/7+'%'
    if(cd.dataset.sector!==String(frame)){
     cd.dataset.sector=String(frame)
     cd.style.backgroundPosition=position
    }
   }
   b.classList.toggle('cooling',active)
   b.classList.toggle('locked',unlearned)
   b.classList.toggle('waiting',unlearned||active)
   up.hidden=i>=4||!c.upgrading.canUpgrade(i)
   const dots=i<4?'•'.repeat(p.spellRanks[i]??0):''
   if(rank.textContent!==dots)rank.textContent=dots
  }
  const coin=element('coin').querySelector('span')!,gold=String(Math.floor(g.gold))
  if(coin.textContent!==gold)coin.textContent=gold
  const vitals=element('vitals')
  const level=vitals.querySelector('b')!,hp=vitals.querySelector('small')!
  const health=Math.ceil(Math.max(0,p.hp))+' / '+Math.ceil(p.maxHp)
  if(level.textContent!==String(p.level))level.textContent=String(p.level)
  if(hp.textContent!==health)hp.textContent=health
  vitals.querySelector('i')!.style.width=Math.min(100,Math.max(0,p.hp/(p.maxHp||1)*100))+'%'
  vitals.querySelector('em')!.style.width=Math.min(100,Math.max(0,(p.mp||0)/(p.maxMp||1)*100))+'%'
  const selected=liveTarget(g)
  this.syncLock(selected)
  const duel=element('duel')
  if(selected&&selected.maxHp>0){
   const name=heroFor(selected.hero?.id??'')?.name??({tower:'防御塔',minion:'小兵',inhibitor:'水晶',nexus:'基地'} as Record<string,string>)[selected.kind]??'目标'
   const line=duel.querySelector('span')!,text=name+'　'+Math.ceil(selected.hp)+' / '+Math.ceil(selected.maxHp)
   if(line.textContent!==text)line.textContent=text
   duel.querySelector('i')!.style.width=Math.max(0,Math.min(100,selected.hp/selected.maxHp*100))+'%'
   duel.hidden=false
  }else duel.hidden=true
  this.inventory(g)
 }
 inventory(g:Game){
  this.belt.refresh()
  const id=g.canShop()?recommend(g):undefined
  if(this.assist!==(id??'')){
   this.assist=id??''
   if(id){
    const img=itemIcon(id)
    element('buy-now').replaceChildren(img,tag('span',img.alt+'　'+g.quoteItem(id).cost))
   }
  }
  visible('buy-now',!!id)
 }
 aimFallback(){
  const p=this.c.game.player
  if(this.stick?.moving)return direction(this.c,p,this.stick.dx,this.stick.dy)
  return facingAxis(p)
 }
 syncLock(selected=liveTarget(this.c.game)){
  if(this.aiming)return
  const id=selected?.id??null
  if((this.c.selected?.id??null)!==id)this.c.select(selected??null)
  if(this.lockId!==id){this.lockId=id;this.nextHud=0}
 }
 tick(){
  const now=performance.now()
  this.syncLock()
  if(now>this.nextHud){this.hud();this.nextHud=now+110}
  const p=this.c.game.player
  if(p.alive!==this.alive){
   this.alive=p.alive
   this.cancel()
   this.nextHit=0
  }
  this.orders.observe(this.c.game)
  const busy=this.orders.busy(this.c.game)
  if(this.wasBusy&&!busy)this.nextMove=0
  this.wasBusy=busy
  if(!this.aiming&&!this.belt.active&&!this.c.input.queued){
   const id=this.orders.flush(this.c,!!this.stick?.moving)
   if(id!==undefined){
    if(this.attack)this.attack.last=id
    this.nextHit=now+135
   }
  }
  if(this.attack&&now>=this.nextHit)this.fire()
  this.move(now)
  if(this.aiming)this.preview()
  else if(this.c.game.player.guiding&&this.lastAim)this.c.aim(this.lastAim)
 }
}
