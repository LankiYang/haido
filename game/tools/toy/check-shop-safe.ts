import assert from 'node:assert/strict'
import {trainingWorker} from './fixture.ts'
import {fingers,open,suite} from './test-browser.ts'

const worker=await trainingWorker(false,false,['1001','1028','1027','1036','1029','1052'])
const webkit=process.argv.includes('--webkit')
await suite(async(b,url)=>{
 const {page:p,shot,check}=await open(b,url,{width:844,height:390,touch:true,sdk:true})
 await p.route(/\/battle-[0-9a-f]+\.js$/,r=>r.fulfill({contentType:'text/javascript',body:Buffer.from(worker)}))
 await p.locator('#roster [data-hero="Lux"]').tap()
 await p.locator('#sail').tap()
 await p.waitForFunction(()=>window.probe?.game.items.length===6,null,{timeout:30000})
 await p.locator('#coin').tap()
 const filter=p.locator('.filters').getByText('神话')
 const rect=async(selector:string)=>p.locator(selector).evaluate(el=>el.getBoundingClientRect().toJSON() as DOMRect)
 const f=webkit?null:await fingers(p)
 async function swipe(selector:string,horizontal=false){
  if(!f)return
  const r=await rect(selector)
  const point=(i:number)=>({
   x:r.left+(horizontal?r.width-8-i*(r.width-16)/6:r.width/2),
   y:r.top+(horizontal?r.height/2:r.height-8-i*(r.height-16)/6)
  })
  await f.start(point(0))
  for(let i=1;i<=6;i++)await f.move(point(i))
  await f.end()
  await p.waitForFunction(({selector,horizontal})=>{
   const el=document.querySelector(selector)!
   return (horizontal?el.scrollLeft:el.scrollTop)>0
  },{selector,horizontal})
 }
 const select=async(selector:string)=>{
  const item=p.locator(selector).last()
  const name=await item.getAttribute('title')
  await item.tap()
  assert.equal(await p.locator('.item-detail h3 span').textContent(),name)
 }
 for(const [width,height,left,right,top,bottom] of [
  [844,390,47,0,0,21],[568,320,0,48,36,12],[667,375,44,44,0,21],[812,375,44,44,44,34],
  [390,844,0,0,48,34],[320,568,0,0,20,0],[844,390,0,132,16,21]
 ] as const){
  await p.setViewportSize({width,height})
  await p.evaluate(safeArea=>window.hostResize!({safeArea}),{left,right,top,bottom})
  await filter.tap()
  await p.locator('.shelf button').first().tap()
  const close=await rect('#sheet-close')
  assert(close.width>=44&&close.height>=44&&close.right<width/2)
  assert((await rect('#sea-modal')).width>=width-14)
  for(const s of ['#sheet-close','.filters','.shelf','.item-detail .sea-primary','.pack','.parts']){
   const r=await rect(s)
   assert(r.width>0&&r.height>0&&r.left>=left&&r.right<=width-right&&r.top>=top&&r.bottom<=height-bottom,
    width+' '+s+' '+JSON.stringify(r))
   assert(r.right<=width-120||r.top>=56,s+' 与右上角宿主控件重叠')
  }
  await shot('safe-shop-'+width+'-'+right+(webkit?'-webkit':''))
  if(width===568)await swipe('.item-info')
  await select('.parts button')
  await p.locator('.filters').getByText('传说').tap()
  if(width===568)await swipe('.shelf')
  await select('.shelf button')
  if(width===320)await swipe('.pack-items',true)
  await select('.pack-items button')
  assert.match(await p.locator('.item-detail .sea-primary').innerText(),/出售/)
  const last=await rect('.pack-items button:last-child')
  assert(last.right<=(await rect('.pack>button:first-of-type')).left)
  console.log('通过',width,height,left,right,top,bottom)
 }
 await p.locator('#sheet-close').tap()
 await p.locator('#sea-modal').waitFor({state:'hidden'})
 await p.locator('#coin').tap()
 await p.locator('.pack').getByText('返回').tap()
 await p.locator('#sea-modal').waitFor({state:'hidden'})
 await check('shop-safe'+(webkit?'-webkit':''))
},webkit?'webkit':'edge')
