import {beginPose,advancePose,movingPose} from './hero-animation.ts'
import {dialog,guide,openBoard,pauseMenu,scoreboard,refreshScores,total,towers} from './panels.ts'
import {paintItems} from './gear.ts'
import {unavailableItems} from '../../shared/toy-items.ts'
import {Touch} from './touch.ts'
import {Plates} from './plates.ts'
import {MobileEffects} from './mobile-effects.ts'
import {OnlineLink,roomsAvailable,savedSeat} from './online.ts'
import {checkRoomAccess,showRooms,renderParty,hideParty} from './party.ts'
import {CombatAudio} from './combat-audio.ts'
import {shop} from './shop.ts'
import {battleOverlay} from './shop-live.ts'
import {ArenaLink,gameFetch,resource,stageBattle,releaseBattle,type Client} from './client.ts'
import {lineup} from '../../engine/roster.ts'
import {decodeMesh} from '../../shared/toy-mesh.ts'
import {element,visible,label,selection,read,save,portrait,toast,timeText,heroFor,tag} from './elements.ts'
import {matchLimit,modes,scoreParts,type Mode,type BattleResult,type Launch} from '../../shared/toy-match.ts'
import {Rankings,getSDK,hasToy,explain,type Profile,type Container} from './sdk.ts'

const root=document.documentElement
const choose=selection()
const useTouch=matchMedia('(pointer: coarse)').matches||navigator.maxTouchPoints>0&&innerWidth<1200||new URLSearchParams(location.search).get('touch')==='1'
root.toggleAttribute('data-touch',useTouch)
const plates=useTouch?new Plates():null
// Both input modes render the same battlefield. Keep caches alive when
// playing with a mouse too. HUD and control bindings remain independent.
const effects=new MobileEffects(useTouch)
const combatAudio=new CombatAudio()
document.addEventListener('pointerup',()=>{
 if(phase==='battle'&&client.sound)combatAudio.unlock()
},{passive:true})
let hands:Touch|undefined
let frozen=false,allowPortrait=false
let client:Client
let link:ArenaLink|OnlineLink
let waiting=false,reported=false,inputBlocked=false
// A refresh during a room match must restore the seat instead of starting solo.
let mode:Mode=savedSeat()?'rooms':'five'
let online=mode==='rooms'
const board=new Rankings(getSDK,Date.now,modes[mode].board)
let bestKey:string=modes[mode].best
let best=Number(read(bestKey))||0
const guest='旅人'+Math.floor(1000+Math.random()*9000)
let signingIn:Promise<boolean>|undefined
let activeAccount:Profile|null=null
let recoveredSeat:ReturnType<typeof savedSeat>
let phase:'entry'|'home'|'loading'|'battle'|'result'='entry'
let launch:Launch
let draws:number[]=[]
let roomCode:string|undefined
let settledSeconds:number|undefined
let round=0
let startTime=0
let attempted=false
let pendingPicks=0
let loadFailed=false,scoreTick=-1
let firstScene=false
function change(next:typeof phase){
 if(next==='battle'||next==='result'||next==='home')releaseBattle()
 if(next==='home'||next==='result')effects.clear()
 if(next==='loading')pendingPicks=0
 phase=next
 if(next==='home'){
  draws=Array.from({length:9},()=>Math.random())
  lobbyPrepared=false
  warmLobby()
 }
 root.dataset.toy=phase
 visible('sea-home',phase==='home')
 visible('launching',phase==='entry'||phase==='loading')
 visible('entry-actions',phase==='entry')
 visible('play-tools',phase==='battle')
 visible('touch-controls',useTouch&&phase==='battle')
 if(phase!=='battle')visible('orient',false)
 visible('sea-result',phase==='result')
 label('best-score',online?'可添加人机 · 房主开局':'本机最佳　'+(best||'—'))
}
function onContainer(data:Container){
 if(!data?.safeArea)return
 for(const k of ['left','right','top','bottom'] as const){
  const v=data.safeArea[k]
  if(Number.isFinite(v))root.style.setProperty('--toy-'+k,Math.max(0,v)+'px')
 }
}
function login(){
 if(board.player)return Promise.resolve(true)
 if(signingIn)return signingIn
 if(!hasToy()){toast('请在哔哩哔哩 Toy 中登录，当前可游客游玩');return Promise.resolve(false)}
 signingIn=authorize().finally(()=>{signingIn=undefined})
 return signingIn
}
function resetIdentity(){
 const btn=element<HTMLButtonElement>('identity')
 btn.querySelector('span')!.textContent=guest
 const img=btn.querySelector('img')!
 img.hidden=true
 img.removeAttribute('src')
 btn.title='授权 B 站昵称、头像并查看个人排名'
 label('rank-hint','游客成绩仅保存在本机')
}
function showPersonal(){
 const who=board.player
 if(!who)return
 const btn=element<HTMLButtonElement>('identity')
 const selected=mode
 btn.title=who.nickname+' · 查看排行榜'
 label('rank-hint','正在读取本周排名…')
 const active=()=>board.player===who&&mode===selected
 void board.personal().then(mine=>{
  if(!active())return
  const status=mine.ranked?'本周第 '+mine.rank+' 名 · '+mine.score+' 分':'本周暂未上榜'
  btn.title=who.nickname+' · '+status
  label('rank-hint',status)
 }).catch(()=>{if(active())label('rank-hint','已登录 · 个人排名暂不可用')})
}
async function authorize(){
 const btn=element<HTMLButtonElement>('identity')
 btn.disabled=true
 const name=btn.querySelector('span')!
 name.textContent='授权中…'
 try{
  const who=await board.signIn()
  name.textContent=who.nickname
  const img=btn.querySelector('img')!
  if(who.avatar){
   img.onerror=()=>{img.hidden=true}
   img.referrerPolicy='no-referrer'
   img.src=who.avatar
   img.hidden=false
  }
  showPersonal()
  return true
 }catch(e){
  resetIdentity()
  toast(explain(e))
  return false
 }finally{btn.disabled=false}
}
// Entry is the only automatic invitation. A guest can sign in explicitly later.
function begin(action:()=>void){
 if(phase!=='home'||dialog.open)return
 if(read('muted')!=='1')combatAudio.unlock()
 const run=()=>{if(phase==='home'&&!dialog.open)action()}
 if(signingIn)void signingIn.then(run)
 else run()
}
function fail(reason:string){
 if(phase==='home'||phase==='result'||loadFailed)return
 if(phase==='battle'){toast(reason);return}
 loadFailed=true
 console.warn('战场启动',reason)
 label('loading-note','战场资源未能完整载入，请检查网络后重试 · '+reason.replace(/https?:\/\/[^ ]+/g,'资源').slice(0,100))
 visible('load-abort',true)
 visible('load-retry',true)
}
function match(){
 if(phase!=='loading'||attempted||loadFailed)return
 attempted=true
 if(online)return
 link.play(launch,draws)
 client.net.send({type:'match',summoners:launch.summoners})
}
declare const __ATLAS__:string
declare const __SHEET_MIME__:string
declare const __ART__:Record<string,[number,number]>
const art:Record<string,string>={}
async function loadTextures(){
 if(Object.keys(art).length)return
 const r=await resource(__ATLAS__)
 if(!r.ok)throw Error('界面图片加载失败')
 const sheet=await r.blob()
 const entries=Object.entries(__ART__)
 if(entries.some(([,range])=>range[1]>sheet.size))throw Error('界面图片不完整')
 for(const [path,[from,to]] of entries){
  art[path]=URL.createObjectURL(sheet.slice(from,to,__SHEET_MIME__))
 }
}
let prepare:Promise<void>|undefined
let textures:Promise<void>|undefined
let engineHint:HTMLLinkElement|undefined
function preloadArena(){
 if(!engineHint){
  const preload=document.createElement('link')
  preload.rel='preload'
  preload.as='script'
  preload.href=root.dataset.arena!
  document.head.append(preload)
  engineHint=preload
 }
 return textures??=loadTextures().catch(e=>{textures=undefined;throw e})
}
function soloAssets(){
 const hero=choose().id
 stageBattle([hero,...lineup(hero,Math.random,modes[mode].size,draws)])
}
let lobbyTimer=0
let lobbyPrepared=false
function warmLobby(){
 clearTimeout(lobbyTimer)
 const network=(navigator as Navigator&{connection?:{saveData?:boolean}}).connection
 if(phase!=='home'||network?.saveData||document.hidden||client?.view.ready)return
 // Keep the entry screen and initial portrait downloads out of this queue.
 void preloadArena().catch(()=>{})
 if(online){
  releaseBattle()
  lobbyPrepared=false
  return
 }
 if(!lobbyPrepared){stageBattle();lobbyPrepared=true}
 lobbyTimer=window.setTimeout(()=>{
  if(phase==='home'&&!online&&!document.hidden)soloAssets()
 },750)
}
function loadArena(){
 if(!prepare){
 prepare=preloadArena().then(()=>new Promise<void>((resolve,reject)=>{
  const script=document.createElement('script')
  script.src=root.dataset.arena!
  script.async=true
  script.onload=()=>client?resolve():reject(new Error('战场初始化失败'))
  script.onerror=()=>{script.remove();engineHint?.remove();engineHint=undefined;reject(new Error('游戏资源下载失败'))}
  document.body.append(script)
 })).catch(e=>{prepare=undefined;throw e})
 }
 return prepare
}
function start(){
 if(online&&!savedSeat())return checkRoomAccess(()=>{if(online)void launchGame()})
 return launchGame()
}
async function launchGame(){
 if(phase!=='home')return
 if(read('muted')!=='1')combatAudio.unlock()
 const generation=++round
 activeAccount=board.player
 settledSeconds=undefined
 const seat=online?savedSeat():undefined
 recoveredSeat=seat
 launch={hero:seat&&heroFor(seat.hero)?seat.hero:choose().id,name:activeAccount?.nickname??guest,summoners:['flash','heal'],size:modes[mode].size}
 reported=false
 waiting=online
 attempted=loadFailed=false
 change('loading')
 clearTimeout(lobbyTimer)
 firstScene=!client?.view?.ready
 element('scene-progress').removeAttribute('aria-valuenow')
 if(firstScene){
  if(online)stageBattle()
  else soloAssets()
 }
 visible('load-retry',false)
 startTime=performance.now()
 visible('load-abort',false)
 label('loading-note',seat?'正在恢复原对局':'正在准备战场')
 if(seat){
  visible('load-abort',true)
  label('load-abort','退出对局')
 }
 element<HTMLImageElement>('load-face').src=portrait(launch.hero)
 try{
  if(!client)await loadArena()
  if(generation!==round)return
  if(online&&link instanceof ArenaLink)client.disconnect()
  client.unlockAudio()
  client.prepare(launch.hero,launch.name,launch.summoners)
  if(client.net.connected)match()
  else client.net.connect().catch(e=>fail(String(e)))
 }catch(e){fail(String(e))}
}
function home(){
 hands?.cancel()
 round++
 document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach(d=>d.close())
 if(link instanceof OnlineLink)client.disconnect()
 client?.leave()
 hideParty()
 roomCode=undefined
 inputBlocked=frozen=false
 change('home')
}
function finish(result:BattleResult){
 if(online&&phase==='loading'&&!loadFailed){
  if(!client.ready){fail('原对局已结束');return}
  change('battle')
 }
 if(phase!=='battle')return
 hands?.cancel()
 client.freezeAudio(true)
 for(const el of document.querySelectorAll<HTMLDialogElement>('dialog[open]'))el.close()
 settledSeconds=result.seconds
 change('result')
 const version=round
 if(result.participated)best=Math.max(best,result.score)
 save(bestKey,String(best))
 const draw=result.verdict==='draw'
 label('outcome',draw?'平 局':result.winner?'胜 利':'失 利')
 label('finish-kind',(heroFor(result.hero)?.name??'')+'　·　'+timeText(result.seconds))
 // An idle room still has a team result, but it cannot earn a ranking.
 const showScore=online||result.participated
 label('earned',showScore?result.score+' 分':'未参战')
 element('sea-result').dataset.win=draw?'draw':String(result.winner)
 element<HTMLImageElement>('finish-face').src=portrait(result.hero)
 const reason=draw?'时间到，双方战绩相同':result.verdict==='nexus'?(result.winner?'摧毁敌方基地水晶':'我方基地水晶被摧毁'):
  '限时'+(result.verdict==='towers'?'推塔':'击杀')+'决胜'
 label('verdict',reason+'　·　推塔 '+result.towersByTeam?.join(' / ')+'　击杀 '+result.killsByTeam?.join(' / '))
 const parts=scoreParts(result)
 const cell=(title:string,amount:number)=>{
  const el=tag('div')
  el.append(tag('small',title),tag('strong',!showScore?'—':amount>0?'+'+amount:String(amount)))
  return el
 }
 element('finish-detail').replaceChildren(cell('胜局',parts.victory),cell('推塔 '+result.towers,parts.towers),
  cell('击杀 '+result.kills,parts.kills),cell('阵亡 '+result.deaths,parts.deaths),cell('助攻 '+result.assists,parts.assists))
 visible('send-again',false)
 label('send-again','重新提交')
 if(!result.participated){label('submit-state',online?'没有有效参战操作，本局不上榜':'没有有效参战操作，本局不计分');return}
 const restore=!activeAccount&&recoveredSeat?.owner&&hasToy()?recoveredSeat:undefined
 if((!activeAccount&&!restore)||!result.score){
  label('submit-state',activeAccount||restore?'本局无积分':'游客对局已保留本机最佳')
  return
 }
 const post=async()=>{
  if(version!==round)return
  if(board.wait){
   label('submit-state','榜单忙，请在 '+board.wait+' 秒后重试')
   visible('send-again',true)
   return
  }
  label('submit-state','正在提交成绩…')
  visible('send-again',false)
  try{
   await board.submit(result,activeAccount)
   if(version===round)label('submit-state','成绩已提交至 '+modes[mode].title+'排行榜')
  }catch(e){
   if(version!==round)return
   const type=(e as {type?:string})?.type
   label('submit-state',type==='user_denied'||type==='no_permission'?'未授权上榜，本局成绩已保留在本机':explain(e))
   if(board.player!==activeAccount){resetIdentity();return}
   visible('send-again',true)
  }
 }
 const retry=element<HTMLButtonElement>('send-again')
 retry.onclick=post
 if(restore){
  label('submit-state','已恢复对局，请确认开局时的 B 站账号')
  retry.textContent='确认账号并提交'
  visible('send-again',true)
  retry.onclick=async()=>{
   retry.disabled=true
   try{
    if(!await login()||version!==round)return
    if(await board.seatOwner(restore.token)!==restore.owner){
     label('submit-state','账号与开局时不同，本局成绩仅保存在本机')
     visible('send-again',false)
     return
    }
    activeAccount=board.player
    retry.textContent='重新提交'
    retry.onclick=post
    await post()
   }finally{retry.disabled=false}
  }
  return
 }
 void post()
}
function tick(){
 if(phase!=='battle')return
 effects.frame(frozen?0:performance.now())
 if(!frozen)hands?.tick()
 const game=client.game
 const player=game.player,pending=player.augmentPending??0
 if(pending>pendingPicks&&!player.augmentSpawnWindow&&player.alive){
  toast('已攒 '+pending+' 次强化，阵亡后可选')
 }
 pendingPicks=pending
 const draft=element<HTMLDialogElement>('augmentDialog')
 if(draft.open){
  const text=player.alive
   ?(game.deaths?'泉水强化 · 还可选 '+pending+' 次':'开局强化 · 选一张')
   :'阵亡强化 · 还可选 '+pending+' 次　'+Math.ceil(player.respawn??0)+' 秒后复活'
  if(draft.dataset.progress!==text)draft.dataset.progress=text
 }
 if(!frozen&&(game.player.alphaPath||game.player.guiding))link.post({op:'presented'})
 const left=Math.max(0,Math.ceil(matchLimit-game.time))
 const time=timeText(left)
 if(element('clock').textContent!==time||scoreTick!==Math.floor(game.time)){
  scoreTick=Math.floor(game.time)
  const own=player.team,enemy=1-own
  const goals=towers(game,own)+' / '+towers(game,enemy)
  const kills=total(game,own)+' / '+total(game,enemy)
  if(online)refreshScores(client)
  label('clock',time)
  const latency=element('round-rtt')
  latency.hidden=!online
  if(online){
   const {ping,lastPongAt}=client.net
   const fresh=ping!=null&&lastPongAt&&Date.now()-lastPongAt<3000
   latency.textContent=fresh?Math.round(ping!)+' ms':'— ms'
   latency.toggleAttribute('data-slow',!!fresh&&ping!>=100)
  }
  label('tally',kills)
  label('pushed',goals)
  element('round-stats').setAttribute('aria-label',time+' 推塔 '+goals+' 击杀 '+kills+'，查看战况')
 }
}
function monitor(){
 if(phase==='loading'){
  if(loadFailed)return
  const elapsed=performance.now()-startTime
  if(!client){if(elapsed>8000)visible('load-abort',true);return}
  if(client.ready&&client.game.player?.hero?.id===launch.hero&&attempted){
   if(!client.view.vfx?.ready){const pending=client.view.vfx?.initialLoad;if(pending)pending.catch(error=>fail('特效加载失败 '+String(error)));else fail('特效清单不可用');return}
   if(!reported){reported=true;link.post({op:'ready'})}
   if(waiting)return
   change('battle')
   inputBlocked=frozen=false
   hands?.begin()
   if(online)client.freezeAudio(false)
   client.focus()
   resize()
   syncPaused()
  }else if(client.loadingError)fail(String(client.loadingError))
  else if(waiting)return
  else{
   if(firstScene){
    // Mirror the engine's weighted map/model/effect progress. Avoid
    // alternating two unrelated counters on every completed texture.
    const bar=element('scene-progress')
    const value=document.querySelector('#resourceStatus [role=progressbar]')?.getAttribute('aria-valuenow')
    if(value&&Number(value)>0&&value!==bar.getAttribute('aria-valuenow')){
     bar.setAttribute('aria-valuenow',value)
     bar.style.setProperty('--loaded',value+'%')
     label('loading-note','正在载入地图、模型和特效 · '+value+'%')
    }
   }else if(elapsed>1500)label('loading-note','正在准备本局英雄与技能')
   if(elapsed>15000)visible('load-abort',true)
  }
 }
 if(phase==='battle')syncPaused()
}
function bind(c:Client){
 client=c
 if(useTouch){
  hands=new Touch(c)
 }
 if(read('muted')==='1'&&client.sound)client.setMuted(true)
 }
function enterRoom(code:string){
 if(phase!=='home')return
 begin(()=>{roomCode=code;void start()})
}
function backToRooms(){
 home()
 showRooms(enterRoom)
}
function selectMode(next:Mode){
 if(phase!=='entry'&&phase!=='home'||next==='rooms'&&!roomsAvailable)return
 const config=modes[next]
 mode=next
 online=mode==='rooms'
 if(phase==='home')warmLobby()
 root.dataset.mode=mode
 root.toggleAttribute('data-five',config.size===10)
 board.select(config.board)
 bestKey=config.best
 best=Number(read(bestKey))||0
 for(const button of element('game-modes').querySelectorAll('button')){
  button.setAttribute('aria-pressed',String(button.dataset.mode===mode))
 }
 if(roomsAvailable)visible('party-open',online)
 label('mode-name',config.title)
 label('sail',online?'房间大厅':'开始对战')
 label('play-again',online?'返回大厅':'再来一局')
 label('load-abort',online?'返回大厅':'返回选人')
 element('menu-button').setAttribute('aria-label',online?'对局设置':'暂停与设置')
 label('best-score',online?'可添加人机 · 房主开局':'本机最佳　'+(best||'—'))
 showPersonal()
}
function mount(){
 resetIdentity()
 if(roomsAvailable){
  const create=tag('button','创建房间')
  create.id='party-open'
  create.onclick=()=>enterRoom('NEW')
  element('identity').before(create)
  try{localStorage.removeItem('haido.toy.pvp-name')}catch{}
 }
 for(const id of Object.keys(modes) as Mode[]){
  if(id==='rooms'&&!roomsAvailable)continue
  const button=tag('button',modes[id].title)
  button.dataset.mode=id
  button.onclick=()=>{if(id!==mode)selectMode(id)}
  element('game-modes').append(button)
 }
 selectMode(mode)
 element('roster').addEventListener('click',warmLobby)
 change('entry')
 const authorize=element<HTMLButtonElement>('authorize-enter')
 const skip=element<HTMLButtonElement>('guest-enter')
 if(!hasToy()){
  authorize.hidden=true
  skip.className='sea-primary'
  label('entry-note','本地试玩 · 游客成绩仅保存在本机')
 }
 skip.onclick=()=>change('home')
 authorize.onclick=async()=>{
  if(signingIn||phase!=='entry')return
  authorize.disabled=skip.disabled=true
  authorize.textContent='授权中…'
  await login()
  change('home')
 }
 root.dataset.aramBoot='ready'
 element('aramBootLoading')?.remove()
 bindPanels()
 element('identity').onclick=()=>board.player?openBoard(board,login,best):void login()
 element('sail').onclick=()=>begin(online?()=>showRooms(enterRoom):start)
 element('play-again').onclick=()=>{if(online)backToRooms();else{home();void start()}}
 element('play-other').onclick=home
 element('load-abort').onclick=()=>online&&!savedSeat()?backToRooms():home()
 element('load-retry').onclick=()=>{
  if(client||!loadFailed){location.reload();return}
  home()
  void start()
 }
 setInterval(monitor,100)
 if(savedSeat()){change('home');void start()}
 if(hasToy()){
  getSDK().then(sdk=>{
   // A rotation can arrive before the initial SDK snapshot resolves.
   let updated=false
   sdk.getContainerState?.().then(state=>{if(!updated)onContainer(state)}).catch(()=>{})
   sdk.onContainerChange?.(state=>{
    if(state?.safeArea){updated=true;onContainer(state)}
   })
  }).catch(()=>{})
 }
}
Object.assign(window,{Sea:{beginPose,advancePose,movingPose,bind,art,fetch:gameFetch,decodeMesh,stageBattle,tick,unavailable:unavailableItems,touch:useTouch,effects,combatAudio,
 paintItems:(ctx:CanvasRenderingContext2D)=>{if(client&&phase==='battle')paintItems(ctx,client,hands?.belt)},plates,get frozen(){return phase==='result'||phase==='battle'&&frozen},menu,shop:()=>{
 if(!useTouch||phase!=='battle')return false
 if(!dialog.open){hands?.cancel();shop(client)}
 return true
},socket:()=>link=online?new OnlineLink(launch.hero,{welcome:match,done:finish,owner:token=>board.seatOwner(token),
 party(state){
  renderParty(state,action=>client.net.send(action),backToRooms)
 },
 status(n,target){
  hideParty()
  waiting=n<target
  visible('load-abort',true)
  label('loading-note','战场载入　'+n+' / '+target)
 },
 retry(attempt){
  if(phase==='home'||phase==='result')return
  if(phase==='battle'){
   hands?.cancel()
   client.freezeAudio(true)
   document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach(d=>d.close())
   change('loading')
  }
  waiting=true
  label('loading-note','网络中断，正在重连 · 第 '+attempt+' 次')
  label('load-abort','退出对局')
  visible('load-abort',true)
 },
 restored(){
  waiting=false
  toast('已返回原对局')
 },
 failed(message){
  hideParty()
  if(phase==='battle'){
   hands?.cancel()
   client.freezeAudio(true)
   document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach(d=>d.close())
   change('loading')
  }
  loadFailed=true
  label('loading-note',message)
  label('load-abort','返回大厅')
  visible('load-abort',true)
  visible('load-retry',false)
 }
},roomCode):new ArenaLink({welcome:match,done:finish,failed:fail})}})


mount()

function syncPaused(){
 if(phase!=='battle')return
 const {blocked,paused}=battleOverlay(online,document.hidden,!element('orient').hidden,document.querySelectorAll<HTMLDialogElement>('dialog[open]'))
 if(blocked&&!inputBlocked){
  if(hands)hands.cancel()
  else client.input.cancel()
 }
 inputBlocked=blocked
 if(online||frozen===paused)return
 frozen=paused
 client.freezeAudio(paused)
 link.post({op:'pause',paused})
}
function menu(){
 if(phase!=='battle'||document.querySelector('dialog[open]'))return
 pauseMenu(client,useTouch,home,()=>void rotate())
}
let landscape=innerWidth>=innerHeight
function resize(){
 const next=innerWidth>=innerHeight
 if(phase==='battle'&&landscape!==next)hands?.cancel()
 landscape=next
 hands?.resize()
 if(phase==='battle')visible('orient',useTouch&&!allowPortrait&&innerHeight>innerWidth)
 syncPaused()
}
async function rotate(){
 if(hasToy()){
  try{
   const sdk=await getSDK()
   if(sdk.setContainerMode){
    await sdk.setContainerMode({orientation:'landscape',immersive:true})
    return
   }
  }catch{/* Fall back to browser or manual rotation. */}
 }
 try{
  if(!document.fullscreenElement)await root.requestFullscreen?.()
  const orientation=screen.orientation as ScreenOrientation&{lock?:(mode:string)=>Promise<void>}
  if(!orientation.lock)throw Error('unsupported')
  await orientation.lock('landscape')
 }catch{
  const copy=element('orient').querySelector('p')!
  copy.textContent='请打开系统自动旋转，或选择保持竖屏'
  toast(copy.textContent)
 }
}
function guardModalClicks(){
 // While a finger is held on Attack, showModal() changes hit-testing.
 // Chromium can deliver both the up and the click to the card underneath.
 // Only accept presses begun on the same card or shop button.
 const draft=element<HTMLDialogElement>('augmentDialog')
 const modals=[draft,dialog,element<HTMLDialogElement>('shopDialog')]
 const pressed=new Map<number,Element>()
 let released:Element|undefined
 for(const modal of modals)modal.addEventListener('pointerdown',e=>{
  const button=(e.target as Element).closest('button')
  if(button&&e.button===0)pressed.set(e.pointerId,button)
 },true)
 document.addEventListener('pointerup',e=>{
  released=pressed.get(e.pointerId)
  pressed.delete(e.pointerId)
 },true)
 document.addEventListener('pointercancel',e=>pressed.delete(e.pointerId),true)
 for(const modal of modals)modal.addEventListener('click',e=>{
  if(modal===dialog&&dialog.dataset.sheet!=='shop')return
  const target=(e.target as Element).closest('button')
  const down=released
  released=undefined
  // Keyboard activation and screen readers do not use a pointer.
  if(!target||e.detail===0||target===down)return
  e.preventDefault()
  e.stopImmediatePropagation()
 },true)
 for(const modal of modals)modal.addEventListener('close',()=>{pressed.clear();released=undefined})
 // Esc and the Android back gesture must not hide a pending decision.
 draft.addEventListener('cancel',e=>e.preventDefault())
}
function bindPanels(){
 for(const b of document.querySelectorAll<HTMLButtonElement>('.open-rank'))b.onclick=async()=>{
  const current=phase
  if(!board.player&&hasToy())await login()
  if(current===phase&&!dialog.open)openBoard(board,login,best)
 }
 for(const b of document.querySelectorAll<HTMLButtonElement>('.open-guide'))b.onclick=()=>guide(useTouch)
 element('menu-button').onclick=menu
 element('round-stats').onclick=()=>scoreboard(client)
 element('final-stats').onclick=()=>scoreboard(client,settledSeconds)
 element('landscape').onclick=()=>void rotate()
 element('stay-vertical').onclick=()=>{allowPortrait=true;resize()}
 document.addEventListener('visibilitychange',syncPaused)
 addEventListener('resize',resize)
 addEventListener('blur',()=>hands?.cancel())
 guardModalClicks()
 const observer=new MutationObserver(syncPaused)
 for(const d of document.querySelectorAll('dialog'))observer.observe(d,{attributes:true,attributeFilter:['open','data-sheet']})
 addEventListener('keydown',e=>{
  if(phase!=='battle'||e.repeat||e.isComposing)return
  if(element<HTMLDialogElement>('augmentDialog').open){
   if(e.key==='Escape')e.preventDefault()
   e.stopImmediatePropagation()
   return
  }
  if(dialog.open){
   e.stopImmediatePropagation()
   if(e.key==='Escape'){e.preventDefault();dialog.close()}
   return
  }
  // Native shop owns P, Esc and its search input, including the first Esc
  // that clears a query. Never open the pause menu underneath it.
  if(element<HTMLDialogElement>('shopDialog').open)return
  if(frozen)return
  if(e.key==='Escape'&&!client.input.pending&&!client.input.queued){
   e.preventDefault()
   e.stopImmediatePropagation()
   menu()
  }
 },true)
}

