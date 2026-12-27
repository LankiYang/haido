import {type Client,type Game} from './client.ts'
import {avatarUrl,explain,Rankings,type Period,type Rank} from './sdk.ts'
import {modes,type Mode} from '../../shared/toy-match.ts'
import {element,label,button,tag,portrait,heroFor,image,save,timeText,icon} from './elements.ts'

export const dialog=element<HTMLDialogElement>('sea-modal')
const sheet=element('sheet')
const mode=element<HTMLButtonElement>('sheet-mode')
declare const __CARDS__:Record<string,{icon:string,name:string,description:string}>
declare const __CARD_LEVELS__:number[]
const book=__CARDS__,picks=__CARD_LEVELS__
let revision=0
export function panel(title:string,kind:string){
 revision++
 mode.hidden=true
 mode.onclick=null
 label('sheet-title',title)
 sheet.replaceChildren()
 dialog.dataset.sheet=kind
 if(!dialog.open)dialog.showModal()
 sheet.scrollTop=0
 return sheet
}
element('sheet-close').onclick=()=>dialog.close()
dialog.addEventListener('close',()=>{revision++})
export const total=(g:Game,team:number)=>g.scoreboard?.reduce((sum,u)=>sum+(u.team===team?u.kills:0),0)??0
export const towers=(g:Game,team:number)=>g.units.filter(u=>u.kind==='tower'&&!u.alive&&u.team!==team).length

function note(row:Rank){
 if(typeof row.scoreNote!=='string'||row.scoreNote.length>200)return ''
 try{
  const data=JSON.parse(row.scoreNote)
  const hero=heroFor(data.hero)
  if(!hero||![data.k,data.d,data.a].every(v=>Number.isSafeInteger(v)&&v>=0&&v<1000))return ''
  return hero.name+'　'+data.k+'/'+data.d+'/'+data.a
 }catch{return ''}
}
function rowLine(row:Rank){
 const line=tag('div')
 line.className='rank-line'
 const avatar=avatarUrl(row.avatar)
 const head=image(avatar||'./game-static/ice-ui/sigil.svg')
 head.loading='lazy'
 head.referrerPolicy='no-referrer'
 head.onerror=()=>{head.onerror=null;head.src='./game-static/ice-ui/sigil.svg'}
 line.append(tag('em',String(row.rank)),head,tag('span',row.nickname||'冰桥旅人'),tag('small',note(row)),tag('strong',String(row.score)))
 return line
}
export function openBoard(board:Rankings,authorize:()=>Promise<boolean>,best:number,period:Period='week'){
 const el=panel(Object.values(modes).find(m=>m.board===board.board)!.title+' · 最高分','rank')
 const version=revision
 const active=()=>dialog.open&&revision===version
 const tabs=tag('div')
 tabs.className='sea-actions'
 for(const p of ['week','all'] as const){
  const tab=button(p==='week'?'本周':'总榜',()=>openBoard(board,authorize,best,p))
  tab.setAttribute('aria-pressed',String(period===p))
  tabs.append(tab)
 }
 const mine=tag('p','本机最佳　'+(best||'—'))
 mine.id='mine'
 const list=tag('div')
 list.id='scores'
 el.append(tabs,mine,list)
 if(!board.player){
  list.append(tag('h3','授权 B 站账号与排行榜'),
   tag('p','使用 B 站昵称和头像，结算时提交有效成绩。游客成绩不会补交。'))
  const signin=button('授权并查看排名',async()=>{
   signin.disabled=true
   const ok=await authorize()
   if(!active())return
   if(ok)openBoard(board,authorize,best,period)
   else{signin.disabled=false;label('board-msg','授权未完成，仍可游客游玩。')}
  },'sea-primary')
  const message=tag('p')
  message.id='board-msg'
  list.append(signin,message)
  return
 }
 list.append(tag('p','正在读取成绩…'))
 board.list(period).then(({rows,mine:rank})=>{
  if(!active())return
  mine.textContent=rank?.ranked?'我的名次　'+rank.rank+'　　　最佳　'+rank.score+' 分':rank?'本期尚未上榜':'暂时无法读取个人排名'
  list.replaceChildren(...rows.map(rowLine))
  if(!rows.length)list.append(tag('p','暂无成绩，来打第一局吧。'))
 }).catch(error=>{
  if(!active())return
  const msg=tag('p',explain(error))
  const retry=button('重新读取',()=>{
   if(board.wait){msg.textContent='请在 '+board.wait+' 秒后重试';return}
   openBoard(board,authorize,best,period)
  })
  list.replaceChildren(msg,retry)
 })
}

export function guide(touch:boolean){
 const selected=document.documentElement.dataset.mode as Mode
 const pvp=selected==='rooms'
 const el=panel(modes[selected].title+' · 玩法','guide')
 const section=(title:string,copy:string)=>{
  const item=tag('section')
  item.append(tag('h3',title),tag('p',copy))
  el.append(item)
 }
 section('摧毁敌方基地水晶',(pvp?'在房间大厅加入或创建房间。至少两人，由房主开局，空位由人机补齐。选强化和打开菜单时战斗继续。':'你和'+(selected==='five'?'四':'两')+'名人机队友从左下方出发。')+'跟着兵线拆掉外塔、内塔和召唤水晶，再拆两座门牙塔。摧毁敌方基地大水晶立即获胜。每局最多 50 分钟，到时先比推塔，再比击杀，仍相同则平局。')
 const phone=()=>section('触屏','左手拖动摇杆，右手按住普攻。轻触技能自动瞄准，拖动选择方向或目标，松手施放。滑到红色取消区松手即可取消。点技能旁的加号升级。')
 const desktop=()=>section('键鼠','右键移动或攻击，Q W E R 选技能，左键确认，右键取消。D 闪现，F 治疗，P 打开商店。按 Esc 打开菜单，按 Tab 看战况。')
 if(touch){
  phone()
  section('加农炮回线','泉水附近点加农炮，再点地图选落点。随兵线会根据己方防御塔、兵线和可见敌人的位置选择落点。起飞后不能取消。')
  section('双指操作','一边移动一边按住普攻，只攻击射程内的目标，出手后继续移动。剑圣 Q 期间用摇杆选落点。悠米附身后，摇杆可以引导 Q 和 R，点 W 脱离，朝另一名队友拖动 W 转移。')
 }else desktop()
 section('外塔保护','双方外塔前 90 秒减伤 60%，随后逐渐减弱，2 分 30 秒解除。')
 section('海斗强化','开局选一张强化。7、11、15 级各攒一次机会，阵亡后可连续选择，每轮可刷新一张。选牌时战斗和复活倒计时继续，复活后在泉水仍能选完。')
 section('成长','点战况里的「我的英雄」查看技能、属性及已选强化。出生点附近和阵亡期间可以购物，逛商店时战斗和复活倒计时继续。每次升级获得技能点，6 级可以学大招。')
 section('装备节奏','每秒自然收入为 8 金，1 分 30 秒至 5 分 30 秒提高到 12 金，15 分钟后为 5 金。升级鞋子后，钱不够买大件时可先买合成所需的散件。')
 section('单局积分','获胜加 1200，团队每座敌塔加 200，个人每次击杀加 100、助攻加 80、阵亡扣 25，最低为 0 分。退出或没有参战不会提交成绩。')
 if(touch)desktop()
 else phone()
}
export function scoreboard(c:Client,seconds=c.game.time){
 panel('对战统计　'+timeText(seconds),'stats')
 mode.hidden=false
 mode.textContent='我的英雄'
 mode.onclick=()=>buildPanel(c,seconds)
 paintScores(c)
}
export function refreshScores(c:Client){
 if(!dialog.open||dialog.dataset.sheet!=='stats')return
 label('sheet-title','对战统计　'+timeText(c.game.time))
 paintScores(c)
}
function paintScores(c:Client){
 const g=c.game
 const content=document.createDocumentFragment()
 for(const side of [0,1]){
  const t=side===0?g.player.team:1-g.player.team
  const team=tag('div')
  team.className='team team-'+side
  team.append(tag('h3',(side===0?'我方':'敌方')+'　击杀 '+total(g,t)+'　推塔 '+towers(g,t)))
  for(const u of g.scoreboard.filter(x=>x.team===t)){
   const row=tag('div')
   row.className='match-line'
   if(u.id===c.net.id)row.classList.add('my-line')
   const title=heroFor(u.hero)?.name??u.hero
   const loadout=tag('div')
   for(const item of u.items??[])loadout.append(image('./assets/shop/'+item+'.png'))
   row.append(image(portrait(u.hero)),tag('span',u.name),tag('small',title+' · '+u.level+'级'),loadout,tag('strong',[u.kills,u.deaths,u.assists].join(' / ')))
   team.append(row)
  }
  content.append(team)
 }
 content.append(tag('small','末列为击杀 / 阵亡 / 助攻'))
 const top=sheet.scrollTop
 sheet.replaceChildren(content)
 sheet.scrollTop=top
}

export function pauseMenu(c:Client,touch:boolean,leave:()=>void,rotate:()=>void){
 const online=document.documentElement.dataset.mode==='rooms'
 const el=panel(online?'对局进行中 · 不暂停':'已暂停','menu')
 const sound=button(c.sound?'声音已开':'声音已关',()=>{
  c.setMuted(c.sound)
  save('muted',c.sound?'0':'1')
  sound.textContent=c.sound?'声音已开':'声音已关'
 })
 const confirm=()=>{
  panel('退出本局','confirm')
  el.append(tag('p',online?
   '主动退出后将由人机接管到结束，无法返回本局。网络中断时会为你保留 90 秒席位。':'本局进度不会保存，也不会计入排行榜。'))
  const group=tag('div')
  group.className='sea-actions'
  group.append(button('退出本局',()=>{dialog.close();leave()}),button('继续游戏',()=>dialog.close(),'sea-primary'))
  el.append(group)
 }
 const actions=tag('div')
 actions.className='menu-actions'
 actions.append(button('查看战况',()=>scoreboard(c)),button('操作指南',()=>guide(touch)),sound,
  button('镜头归位',()=>{c.focus();dialog.close()}))
 if(touch)actions.append(button('切换横屏',rotate))
 actions.append(button('返回选人',confirm))
 el.append(actions,button('继续游戏',()=>dialog.close(),'sea-primary'))
}


function buildPanel(c:Client,seconds:number){
 const p=c.game.player,h=heroFor(p.hero.id)
 if(!h)return
 const el=panel(h.name+'　'+p.level+' 级','build')
 mode.hidden=false
 mode.textContent='全局战况'
 mode.onclick=()=>scoreboard(c,seconds)
 const stats=tag('div')
 stats.className='build-stats'
 const numbers=[
  ['攻击力',Math.round(p.damage??0)],['法强',Math.round(p.ap??0)],
  ['护甲',Math.round(p.armor??0)],['魔抗',Math.round(p.mr??0)],
  ['攻速',p.period?(1/p.period).toFixed(2):'—'],['急速',Math.round(p.abilityHaste??0)],
  ['暴击',Math.min(100,Math.round((p.crit??0)*100))+'%'],['射程',Math.round((p.range??0)/c.nativeScale())]
 ] as const
 for(const [name,n] of numbers){
  const v=tag('div')
  v.append(tag('small',name),tag('b',String(n)))
  stats.append(v)
 }
 el.append(stats)
 const block=(label:string,src:string,note:string)=>{
  const row=tag('div')
  row.className='build-row'
  const info=tag('div')
  info.append(tag('strong',label),tag('p',note))
  row.append(image(src),info)
  el.append(row)
 }
 const list=p.augments??[]
 const pending=p.augmentPending??0
 const next=picks[list.length+pending]
 const status=pending?'　待选 '+pending+' 次 · 阵亡后可选':next?'　下次 '+next+' 级':''
 el.append(tag('h3','本局强化　'+list.length+' / '+picks.length+status))
 for(const id of list){
  const card=book[id]
  if(!card)continue
  const index=p.augmentBindings?.[id]
  const bind=index==null?'':'　·　绑定 '+('QWER'[index]??'')
  block(card.name+bind,'./'+card.icon,card.description)
 }
 el.append(tag('h3','英雄技能'))
 h.spells.forEach((s,i)=>block('QWER'[i]+'　'+s.name+'　·　'+(p.spellRanks[i]||0)+' 级',icon(h.id,i),s.desc))
}
