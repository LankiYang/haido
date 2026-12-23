import {heroes,type Hero} from './client.ts'

export const element=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
export const visible=(id:string,value:boolean)=>{element(id).hidden=!value}
export const label=(id:string,value:string)=>{element(id).textContent=value}
export const image=(src:string,alt='')=>{
 const img=new Image()
 img.alt=alt
 img.draggable=false
 img.src=src
 return img
}
export function tag<K extends keyof HTMLElementTagNameMap>(kind:K,text=''){
 const el=document.createElement(kind)
 el.textContent=text
 return el
}
export function button(text:string,fn:()=>void,className=''){
 const b=tag('button',text)
 b.type='button'
 b.onclick=fn
 b.className=className
 return b
}
let toastId=0
export function toast(text:string){
 label('sea-toast',text)
 visible('sea-toast',true)
 clearTimeout(toastId)
 toastId=window.setTimeout(()=>visible('sea-toast',false),2600)
}
export function read(key:string){
 try{return localStorage.getItem('haido.toy.'+key)??''}catch{return ''}
}
export function save(key:string,value:string){
 try{localStorage.setItem('haido.toy.'+key,value)}catch{/* BiliApp private view */}
}
export const portrait=(id:string)=>'./assets/'+id+'.png'
export const icon=(id:string,i:number)=>'./assets/ui/'+(i<4?id+'-'+i:i===4?'flash':'heal')+'.png'
export const timeText=(value:number)=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(Math.floor(value%60)).padStart(2,'0')
export const heroFor=(id:string)=>heroes.find(h=>h.id===id)
export function selection(){
 let pick:Hero=heroFor(read('hero'))??heroes[0]!
 const list=element('roster')
 const abilities=element('abilities')
 const view=(hero:Hero)=>{
  pick=hero
  save('hero',pick.id)
  for(const button of list.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.hero===hero.id))
  element<HTMLImageElement>('splash').src='./assets/'+hero.id+'-loading.jpg'
  label('hero-name',hero.name)
  label('hero-role',hero.title+' · '+hero.role)
  const show=(index:number)=>{
   const s=hero.spells[index]!
   element('spell-desc').replaceChildren(tag('strong',s.name),document.createTextNode(s.desc))
   element('spell-desc').scrollTop=0
   Array.from(abilities.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)))
  }
  abilities.replaceChildren(...hero.spells.map((s,i)=>{
   const b=button('',()=>show(i))
   b.title=s.name
   b.append(image(icon(hero.id,i),s.name),tag('span','QWER'[i]))
   return b
  }))
  show(0)
 }
 for(const h of heroes){
  const b=button('',()=>view(h))
  b.dataset.hero=h.id
  b.title=h.title+' · '+h.role
  b.append(image(portrait(h.id)),tag('span',h.name))
  list.append(b)
 }
 view(pick)
 return ()=>pick
}

