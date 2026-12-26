import {accessMessage,promo} from './access.ts'
import {cancelableDeadline,getSDK,type Toy} from './sdk.ts'
import {roomEndpoint} from './online.ts'
import type {PartyState,RoomListing,Directory,PartyCommand} from '../../shared/party.ts'
import {button,element,heroFor,image,portrait,tag,toast} from './elements.ts'
import {dialog,panel} from './panels.ts'

export function showRooms(join:(code:string)=>void){
 const sheet=panel('联机房间大厅','rooms')
 const bar=tag('div')
 bar.className='room-tools'
 const enter=(code:string)=>{
  if(!dialog.open||dialog.dataset.sheet!=='rooms')return
  dialog.close()
  join(code)
 }
 const create=button('创建房间',()=>enter('NEW'),'sea-primary')
 create.id='party-create'
 const status=tag('small','正在连接大厅…')
 status.role='status'
 status.id='rooms-status'
 let availableOnly=false
 const filter=button('仅看可加入',()=>{
  availableOnly=!availableOnly
  filter.setAttribute('aria-pressed',String(availableOnly))
  render()
 })
 filter.setAttribute('aria-pressed','false')
 filter.id='party-filter'
 bar.append(filter,create)
 const list=tag('div')
 list.id='room-list'
 const note=tag('div')
 note.className='room-note'
 note.append(status,tag('span','房主可添加人机 · 空位自动补齐'))
 sheet.append(bar,note,list)
 let rooms:RoomListing[]=[]
 const render=()=>{
  const shown=availableOnly?rooms.filter(r=>r.blue+r.red<r.rules.capacity):rooms
  const rows=document.createDocumentFragment()
  status.textContent='等待开局　'+shown.length
  for(const room of shown){
   const row=tag('div')
   row.className='room-entry'
   row.dataset.room=room.code
   const desc=tag('div')
   desc.append(tag('b',room.owner+' 的房间'),tag('small','房间码　'+room.code))
   const n=room.blue+room.red
   const counts=tag('div')
   counts.append(tag('b',n+' / '+room.rules.capacity),tag('small',room.bots?'人机 '+room.bots+' · 真人 '+(n-room.bots):'蓝 '+room.blue+' · 红 '+room.red))
   const action=button(n>=room.rules.capacity?'已满':'加入',()=>enter(room.code))
   action.disabled=n>=room.rules.capacity
   action.setAttribute('aria-label',(n>=room.rules.capacity?'已满 ':'加入 ')+room.code)
   row.append(image(portrait(room.hero)),desc,counts,action)
   rows.append(row)
  }
  if(!shown.length)rows.append(tag('p',rooms.length?'当前房间均已满员':'暂无等待中的房间，创建一间邀请朋友吧'))
  list.replaceChildren(rows)
 }
 const url=roomEndpoint()
 url.searchParams.set('directory','1')
 let ws:WebSocket|undefined,timer=0,closed=false
 function connect(){
  if(closed)return
  ws=new WebSocket(url)
  ws.onmessage=({data})=>{
   if(closed)return
   const message:Directory=JSON.parse(data)
   rooms=message.rooms
   render()
  }
  ws.onclose=()=>{
   if(closed)return
   rooms=[]
   list.replaceChildren()
   status.textContent='连接中断，正在重试…'
   timer=window.setTimeout(connect,2000)
  }
 }
 dialog.addEventListener('close',()=>{
  closed=true
  window.clearTimeout(timer)
  ws?.close()
 },{once:true})
 connect()
}

export function hideParty(){document.getElementById('party-lobby')?.remove()}

export function renderParty(state:PartyState,send:(action:PartyCommand)=>void,exit:()=>void){
 const {members,owner,self,code,rules}=state
 const teamSize=rules.capacity/2
 const me=members.find(m=>m.id===self)
 if(!me)return
 const room=element('party-lobby')??tag('section')
 room.id='party-lobby'
 const head=tag('div')
 head.className='party-head'
 const copy=button('复制房间码',async()=>{
  try{await navigator.clipboard.writeText(code);toast('已复制房间码')}
  catch{toast('房间码 '+code+'，可长按选中复制')}
 })
 const codeLabel=tag('strong',code)
 codeLabel.id='party-number'
 head.append(tag('h2',rules.title),codeLabel,copy)
 const teams=tag('div')
 teams.className='party-teams'
 for(const team of [0,1] as const){
  const side=tag('section')
  const players=members.filter(p=>p.team===team)
  const title=tag('h3',team?'红方':'蓝方')
  title.append(tag('small',players.length+' / '+teamSize))
  side.append(title)
  for(let i=0;i<teamSize;i++){
   const p=players[i],row=tag('div')
   if(p){
    row.className=p.id===self?'mine':'occupied'
    row.append(image(portrait(p.hero)),tag('b',p.name),tag('small',heroFor(p.hero)?.name??p.hero))
    if(p.bot){
     row.classList.add('bot')
     row.dataset.hero=p.hero
     row.append(tag('em','人机'))
     row.querySelector('b')!.textContent=heroFor(p.hero)?.name??p.hero
     row.querySelector('small')!.remove()
     if(owner===self){
      const remove=button('移除',()=>send({type:'removeBot',team,id:p.id}),'bot-remove')
      remove.setAttribute('aria-label','移除'+(team?'红方':'蓝方')+'人机 '+(heroFor(p.hero)?.name??p.hero))
      row.append(remove)
     }
    }
    if(p.id===owner||p.id===self)row.append(tag('em',p.id===owner?'房主':'我'))
   }else{
    row.className='empty'
    if(owner===self&&i===players.length){
     const add=button('＋ 添加人机',()=>send({type:'addBot',team}),'bot-add')
     add.setAttribute('aria-label',(team?'红方':'蓝方')+'添加人机')
     row.append(add)
    }else row.append(tag('span','＋'),tag('small','等待加入'))
   }
   side.append(row)
  }
  teams.append(side)
 }
 const foot=tag('footer')
 const next=me.team===0?1:0
 const swap=button(next?'换到红方':'换到蓝方',()=>send({type:'team',team:next}))
 swap.disabled=members.filter(m=>m.team===next).length>=teamSize
 swap.id='party-swap'
 const start=button('开始对局',()=>send({type:'start'}),'sea-primary')
 start.id='party-start'
 start.disabled=!state.canStart
 const empty=rules.capacity-members.length
 const note=tag('span',owner!==self?'等待房主开局':members.length<rules.minimum?'邀请玩家或添加人机':empty?'开局自动补 '+empty+' 名人机':'阵容已满')
 note.role='status'
 foot.append(button('退出房间',exit),swap,note)
 if(owner===self)foot.append(start)
 room.replaceChildren(head,teams,foot)
 if(!room.isConnected)element('launching').append(room)
}


export function checkRoomAccess(allow:()=>void){
 const sheet=panel('联机验证','access')
 const card=tag('section')
 card.className='access-card'
 const status=tag('p')
 status.role='status'
 let api:Toy|undefined
 const open=button('去视频页',()=>{
  const fallback=()=>window.open('https://www.bilibili.com/video/'+promo+'/','_blank','noopener')
  try{
   if(api?.navigate)void api.navigate({type:'video',id:promo}).catch(fallback)
   else fallback()
  }catch{fallback()}
 })
 const current=()=>dialog.open&&card.isConnected
 const timers=new Set<ReturnType<typeof setTimeout>>()
 const abort=new AbortController()
 const clearWatch=()=>{
  abort.abort()
  for(const timer of timers)clearTimeout(timer)
  timers.clear()
 }
 const onClose=()=>{
  // A previous sheet may deliver its close event after this dialog reopens.
  if(dialog.open)return
  clearWatch()
 }
 dialog.addEventListener('close',onClose,{signal:abort.signal})
 const retry=button('重新验证',async()=>{
  if(retry.disabled)return
  retry.disabled=true
  status.textContent='正在查询 B 站互动状态…'
  try{
   api=await getSDK()
   if(!current())return
   const message=await cancelableDeadline(accessMessage(api,{signal:abort.signal,timers}),10000,timers,abort.signal)
   if(!current())return
   if(message){status.textContent=message;return}
  }catch(error){
   if(!current())return
   status.textContent=(error as {message?:string})?.message==='timeout'||(error as {status?:string})?.status==='timeout'
    ?'验证超时，请检查网络后重试'
    :'验证未完成，请检查网络和 B 站授权后重试'
   return
  }finally{retry.disabled=false}
  dialog.close()
  allow()
 },'sea-primary')
 const actions=tag('div')
 actions.append(open,retry)
 const support=tag('div','游戏免费玩，联机服务器开销不小。帮 UP 主三连回回血，支持服务器持续运营吧！')
 support.className='access-support'
 card.append(tag('strong','关注 UP 主并为《我在B站做了个方块海克斯大乱斗！》三连'),support,status,actions,tag('small','完成后返回这里重新验证。单机模式无需验证。'))
 sheet.append(card)
 retry.click()
}
