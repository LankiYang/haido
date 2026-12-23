import type {PartyState,RoomListing,Directory} from '../../shared/party.ts'
import {button,element,heroFor,image,portrait,tag,toast} from './elements.ts'
import {dialog,panel} from './panels.ts'

export function showRooms(join:(code:string)=>void){
 const sheet=panel('房间大厅 · 5V5','rooms')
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
 note.append(status,tag('span','2 人起开局 · 空位由人机补齐'))
 sheet.append(bar,note,list)
 let rooms:RoomListing[]=[]
 const render=()=>{
  const shown=availableOnly?rooms.filter(r=>r.blue+r.red<10):rooms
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
   counts.append(tag('b',n+' / 10'),tag('small','蓝 '+room.blue+' · 红 '+room.red))
   const action=button(n===10?'已满':'加入',()=>enter(room.code))
   action.disabled=n===10
   action.setAttribute('aria-label',(n===10?'已满 ':'加入 ')+room.code)
   row.append(image(portrait(room.hero)),desc,counts,action)
   rows.append(row)
  }
  if(!shown.length)rows.append(tag('p',rooms.length?'当前房间均已满员':'暂无等待中的房间，创建一间邀请朋友吧'))
  list.replaceChildren(rows)
 }
 const url=new URL('./pvp?directory=1',location.href)
 url.protocol=location.protocol==='https:'?'wss:':'ws:'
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

type Command={type:'start'}|{type:'team',team:0|1}
export function renderParty(state:PartyState,send:(action:Command)=>void,exit:()=>void){
 const {members,owner,self,code}=state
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
 head.append(tag('h2','冰桥对战房'),codeLabel,copy)
 const teams=tag('div')
 teams.className='party-teams'
 for(const team of [0,1] as const){
  const side=tag('section')
  const players=members.filter(p=>p.team===team)
  const title=tag('h3',team?'红方':'蓝方')
  title.append(tag('small',players.length+' / 5'))
  side.append(title)
  for(let i=0;i<5;i++){
   const p=players[i],row=tag('div')
   if(p){
    row.className=p.id===self?'mine':'occupied'
    row.append(image(portrait(p.hero)),tag('b',p.name),tag('small',heroFor(p.hero)?.name??p.hero))
    if(p.id===owner||p.id===self)row.append(tag('em',p.id===owner?'房主':'我'))
   }else{
    row.className='empty'
    row.append(tag('span','＋'),tag('small','等待加入'))
   }
   side.append(row)
  }
  teams.append(side)
 }
 const foot=tag('footer')
 const next=me.team===0?1:0
 const swap=button(next?'换到红方':'换到蓝方',()=>send({type:'team',team:next}))
 swap.disabled=members.filter(m=>m.team===next).length>=5
 swap.id='party-swap'
 const start=button('开始对局',()=>send({type:'start'}),'sea-primary')
 start.id='party-start'
 start.disabled=!state.canStart
 const note=tag('span',members.length<2?'再来 1 人即可开局':owner!==self?'等待房主开局':
  members.length===10?'十人已齐':(10-members.length)+' 名人机补位')
 note.role='status'
 foot.append(button('退出房间',exit),swap,note)
 if(owner===self)foot.append(start)
 room.replaceChildren(head,teams,foot)
 if(!room.isConnected)element('launching').append(room)
}
