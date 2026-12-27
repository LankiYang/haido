import assert from 'node:assert/strict'
import type {Browser,Page} from 'playwright-core'
import type {Client} from '../../render/toy/client.ts'
import {augment,center,enter,fingers,open,suite} from './test-browser.ts'

const clock=(p:Page)=>p.evaluate(()=>window.probe.game.time)
async function running(p:Page,selector:string){
 const before=await clock(p)
 await p.waitForFunction(t=>window.probe.game.time>t+.35,before,{timeout:5000})
 assert(await p.locator(selector).isVisible(),selector+' 应保持打开')
 assert(await p.evaluate(()=>window.probe.live))
}
async function paused(p:Page){
 await p.waitForTimeout(300)
 const t=await clock(p)
 await p.waitForTimeout(480)
 assert.equal(await clock(p),t)
}
const hidden=(p:Page,value:boolean)=>p.evaluate(v=>{
 Object.defineProperty(document,'hidden',{configurable:true,value:v})
 document.dispatchEvent(new Event('visibilitychange'))
},value)
const shop='#sea-modal[open][data-sheet=shop]',native='#shopDialog[open]',menu='#sea-modal[open][data-sheet=menu]'
const buy='.item-detail .sea-primary'
const potion='.shelf [data-product="2003"]'
async function bottles(p:Page,count:number){
 await p.waitForFunction(n=>(window.probe.game.itemStacks?.['2003']??0)===n,count)
}
async function solo(browser:Browser,url:string,touch:boolean){
 const {page:p,issues}=await open(browser,url,touch?{width:844,height:390,touch}:{width:1280,height:720})
 try{
  await enter(p,touch?'Lux':'Garen')
  await running(p,'#augmentDialog[open]')
  await augment(p)
  const modal=touch?shop:native
  if(touch&&browser.browserType().name()==='chromium'){
   const f=await fingers(p),q=await center(p,'[data-slot="0"]')
   await f.start(q)
   await f.move({x:q.x-40,y:q.y-18})
   await p.waitForFunction(()=>window.probe.input.pending?.index===0)
   await p.keyboard.press('p')
   await p.locator(modal).waitFor()
   await f.end()
   assert.equal(await p.evaluate(()=>window.probe.input.pending),null)
  }else if(touch)await p.locator('#coin').tap()
  else await p.keyboard.press('p')
  await p.locator(modal).waitFor()
  const gold=p.locator(touch?'#sheet-title':'#shopGold')
  const old=await gold.innerText()
  await p.keyboard.press('q')
  await p.keyboard.press('1')
  await p.keyboard.press('a')
  await p.mouse.click(3,3,{button:'right'})
  if(touch)await p.touchscreen.tap(3,3)
  await running(p,modal)
  assert.notEqual(await gold.innerText(),old)
  assert.equal(await p.evaluate(()=>window.shots.some(m=>['cast','move','attack','attackMove','useItem'].includes(m.type))),false)
  if(touch){
   await p.locator('.filters').getByText('神话').tap()
   await p.locator('.shelf button').first().tap()
   await p.locator('.parts button').first().tap()
   await running(p,'.item-detail')
   await p.locator('.filters').getByText('推荐').tap()
   await p.locator(potion).tap()
   // Simulate a contact released on the shop that began on the battlefield.
   await p.locator(buy).dispatchEvent('click',{detail:1})
   assert.equal(await p.evaluate(()=>window.shots.some(m=>m.type==='buy')),false)
   for(const count of [1,2]){
    await p.locator(potion).tap()
    await p.locator(buy).tap()
    await bottles(p,count)
   }
   await p.locator('.pack [data-product="2003"]').tap()
   await p.locator(buy).tap()
   await bottles(p,1)
   const undo=p.locator('.pack').getByText('撤销')
   for(const n of [2,1,0]){
    await undo.tap()
    await bottles(p,n)
   }
   assert.deepEqual(await p.evaluate(()=>window.shots.filter(m=>['buy','sell','undo'].includes(m.type)).map(m=>m.type)),['buy','buy','sell','undo','undo','undo'])
   await p.setViewportSize({width:390,height:844})
   await p.locator('#orient').waitFor()
   await paused(p)
   await p.setViewportSize({width:844,height:390})
   await running(p,modal)
  }else{
   await p.locator('[data-tab=all]').click()
   const input=p.locator('.ns-search')
   await input.fill('生命药水')
   await running(p,'.ns-search-list [data-item="2003"]')
   await p.keyboard.press('Escape')
   assert.equal(await input.inputValue(),'')
   await input.fill('生命药水')
   await p.keyboard.press('Enter')
   await p.locator('.ns-buy').click()
   await bottles(p,1)
   await p.locator('[data-tab=sets]').click()
   await running(p,modal)
  }
  await hidden(p,true)
  await paused(p)
  await hidden(p,false)
  await running(p,modal)
  await p.keyboard.press('Escape')
  await p.locator(modal).waitFor({state:'hidden'})
  assert.equal(await p.locator('dialog[open]').count(),0)
  if(touch){
   await p.locator('#buy-now').tap()
   await p.waitForFunction(()=>window.probe.game.items.length===1)
   await p.locator('#menu-button').tap()
  }else{
   await p.keyboard.press('p')
   await p.locator(native).waitFor()
   await p.keyboard.press('p')
   await p.locator(native).waitFor({state:'hidden'})
   await p.keyboard.press('Escape')
  }
  await p.locator(menu).waitFor()
  await paused(p)
  await p.locator('#sheet').getByText('查看战况').click()
  await paused(p)
  await p.locator('#sheet-close').click()
  await running(p,'#menu-button')
  // PR #2 blocks empty long-cooldown casts in fountain. Leave spawn before
  // checking that a skill tap still sends a cast.
  await p.evaluate(()=>window.probe.game.move(720,0))
  await p.waitForFunction(()=>window.probe.game.player.x>500)
  if(touch)await p.locator('[data-slot="0"]').tap()
  else await p.keyboard.press('q')
  await p.waitForFunction(()=>window.shots.some(m=>m.type==='cast'))
  assert.deepEqual(issues,[])
  assert.deepEqual(await p.evaluate(()=>window.__ARAM_RENDER_ERRORS__??[]),[])
  console.log('通过 单机',touch?'触屏':'桌面','商店与子界面、交易、输入隔离、后台、手动暂停与恢复')
 }finally{await p.close()}
}

async function rooms(browser:Browser){
 const {host}=await import('../../pvp/server.ts')
 const h=await host()
 const issues:string[]=[]
 const seat=async(touch:boolean)=>{
  const p=await browser.newPage({viewport:touch?{width:844,height:390}:{width:1280,height:720},isMobile:touch,hasTouch:touch})
  p.on('pageerror',e=>issues.push(String(e)))
  p.on('response',r=>{if(r.status()>=400)issues.push(r.url())})
  await p.addInitScript(()=>{
   // Local fixtures exercise the live shop without an external Toy account.
   window.toy={
    async getAuthorRelation(){return {status:"ok",data:{isAuthor:true}}},
    async getUserProfile(){return {nickname:"商店测试",avatar:""}},
    async getRankList(){return []},
    async getMyRank(){return {ranked:false,rank:0,score:0}},
    async submitScore(){}
   }
   let current:unknown
   Object.defineProperty(window,'Sea',{get(){return current},set(v){
    const bind=v.bind
    v.bind=(c:Client)=>{window.probe=c;bind(c)}
    current=v
   }})
  })
  await p.goto(h.url)
  await p.locator('#guest-enter').click()
  await p.locator(touch?'[data-hero=Garen]':'[data-hero=Lux]').first().click()
  return p
 }
 try{
  const a=await seat(true),b=await seat(false)
  await a.locator('#party-open').tap()
  await a.locator('#party-number').waitFor()
  await b.locator('#sail').click()
  await b.locator('.room-entry button').click()
  await a.locator('#party-start').tap()
  await Promise.all([a,b].map(async p=>{
   await p.waitForFunction(()=>document.documentElement.dataset.toy==='battle')
   await augment(p)
  }))
  await a.locator('#coin').tap()
  await b.keyboard.press('p')
  await Promise.all([running(a,shop),running(b,native)])
  await a.locator(potion).tap()
  await a.locator(buy).tap()
  await bottles(a,1)
  await hidden(a,true)
  await Promise.all([running(a,shop),running(b,native)])
  await hidden(a,false)
  await a.locator('#sheet-close').tap()
  await a.locator('#menu-button').tap()
  await running(a,menu)
  assert.deepEqual(issues,[])
  console.log('通过 本地双人在线房间、触屏与桌面同时购物、购买、后台与菜单继续推进')
  await Promise.all([a.close(),b.close()])
 }finally{h.stop()}
}

if(process.argv.includes('--webkit'))await suite((browser,url)=>solo(browser,url,true),'webkit')
else await suite(async(browser,url)=>{
 await solo(browser,url,true)
 await solo(browser,url,false)
 if(!process.argv.includes('--solo'))await rooms(browser)
})
