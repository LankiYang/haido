import {purchases,unavailableItems,itemText} from '../../shared/toy-items.ts'
import type {Client,Game} from './client.ts'
import {button,tag,image,element} from './elements.ts'
import {dialog,panel} from './panels.ts'
import {inventoryKey} from './shop-live.ts'

type Goods={id:string,name:string,tier:string,price:number,sellPrice:number,description:string,from:string[],transformedOnly?:boolean}
declare const __ITEMS__:Goods[]
const goods=new Map(__ITEMS__.map(v=>[v.id,v]))
export function itemIcon(id:string){
 return image('./assets/shop/'+id+'.png',goods.get(id)?.name??'装备')
}
export function recommend(g:Game){
 const order=purchases[g.player.hero.id]??[]
 return order.find(id=>!g.items.includes(id)&&!(id==='1001'&&g.items.some(key=>goods.get(key)?.tier==='boots'))&&g.quoteItem(id).ok)
}
export function shop(c:Client){
 const g=c.game
 const view=panel('装备商店','shop')
 const shelf=tag('div'),detail=tag('div'),pack=tag('div')
 shelf.className='shelf'
 detail.className='item-detail'
 pack.className='pack'
 const slots=tag('div')
 slots.className='pack-items'
 const filters=tag('div')
 filters.className='filters'
 let category='推荐'
 let focus=recommend(g)??purchases[g.player.hero.id]?.[0]??'1001'
 let index=-1,busyUntil=0
 let inventory=inventoryKey(g),amount=-1,allowed=false,history=0
 let buy:HTMLButtonElement
 const bins:Record<string,string[]>={
  推荐:[],出门:['starter','consumable','boots'],散件:['basic','epic'],传说:['legendary'],神话:['mythic']
 }
 for(const name of Object.keys(bins)){
  filters.append(button(name,()=>{category=name;redraw();shelf.scrollTop=0}))
 }
 function select(id:string,slot=-1){
  focus=id
  index=slot
  redraw()
 }
 const itemButton=(id:string,slot=-1)=>{
  const item=goods.get(id)
  const b=button('',()=>select(id,slot))
  b.setAttribute('aria-pressed',String(index===slot&&id===focus))
  b.title=item?.name??id
  b.dataset.product=id
  b.append(itemIcon(id))
  return b
 }
 function trade(fn:()=>boolean){
  if(busyUntil||!g.canShop()||inventory!==inventoryKey(g))return
  if(fn()){
   busyUntil=performance.now()+1600
   updateBudget(true)
  }
 }
 function submit(){
  if(index>=0){
   if(g.items[index]===focus)trade(()=>g.sellItem(index))
  }else if(g.quoteItem(focus).ok)trade(()=>g.buy(focus))
 }
 const undo=button('撤销',()=>trade(()=>g.undoPurchase()))
 function updateBudget(force:boolean){
  const gold=Math.floor(g.gold),canShop=g.canShop(),count=g.shopHistory?.length??0
  if(!force&&amount===gold&&allowed===canShop&&history===count)return
  amount=gold
  allowed=canShop
  history=count
  element('sheet-title').textContent='装备商店　'+amount+' 金'
  for(const row of shelf.querySelectorAll<HTMLButtonElement>('button')){
   row.classList.toggle('can-buy',g.quoteItem(row.dataset.product!).ok)
  }
  const q=g.quoteItem(focus),sell=index>=0
  const text=sell?'出售　+'+(goods.get(focus)?.sellPrice||0):q.ok?'购买　'+q.cost:q.reason||'不可购买'
  if(buy.textContent!==text)buy.textContent=text
  buy.disabled=!!busyUntil||!allowed||(sell?g.items[index]!==focus:!q.ok)
  undo.disabled=!!busyUntil||!allowed||!history
 }
 function refresh(){
  if(!dialog.open||!shelf.isConnected||g!==c.game)return
  const next=inventoryKey(g)
  if(inventory!==next){
   inventory=next
   if(busyUntil&&g.items.includes(focus)&&category==='推荐')focus=recommend(g)??focus
   busyUntil=0
   index=-1
   redraw()
  }else{
   const expired=busyUntil>0&&performance.now()>=busyUntil
   if(expired)busyUntil=0
   // Keep the actual buttons, focus and scroll position stable as gold ticks.
   updateBudget(expired)
  }
  requestAnimationFrame(refresh)
 }
 function redraw(){
  Array.from(filters.children).forEach(b=>b.setAttribute('aria-pressed',String(b.textContent===category)))
  const rows=category==='推荐'?[...purchases[g.player.hero.id]??[], '2003']:
    [...goods.values()].filter(row=>bins[category]!.includes(row.tier)&&!row.transformedOnly&&!unavailableItems.has(row.id)).sort((a,b)=>a.price-b.price).map(v=>v.id)
  const top=shelf.scrollTop
  shelf.replaceChildren(...rows.map(id=>{
   const b=itemButton(id)
   const quote=g.quoteItem(id)
   b.append(tag('span',goods.get(id)?.name),tag('em',String(quote.cost??goods.get(id)?.price??'')))
   return b
  }))
  shelf.scrollTop=top
  const item=goods.get(focus)
  if(!item)return
  const q=g.quoteItem(focus)
  const head=tag('h3')
  head.append(itemIcon(focus),tag('span',item.name),tag('em',String(q.cost??item.price)))
  const parts=tag('div')
  parts.className='parts'
  for(const part of item.from??[])parts.append(itemButton(part))
  buy=button('',submit,'sea-primary')
  const info=tag('div')
  info.className='item-info'
  info.append(tag('p',itemText(focus,item.description)),parts)
  detail.replaceChildren(head,info,buy)
  const left=slots.scrollLeft
  slots.replaceChildren(...g.items.map(itemButton))
  pack.replaceChildren(tag('span','背包'),slots,undo,button('返回',()=>dialog.close()))
  slots.scrollLeft=left
  updateBudget(true)
 }
 view.append(filters,shelf,detail,pack)
 redraw()
 requestAnimationFrame(refresh)
}

