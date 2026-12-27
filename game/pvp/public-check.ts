import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {augment} from '../tools/toy/test-browser.ts'
import type {Client} from '../render/toy/client.ts'
import {roomRankBoard,soloFiveBoard} from '../shared/toy-match.ts'
import {serve} from '../tools/toy/serve.ts'
import {host} from './server.ts'
const remote=process.argv.includes('--remote')
const h=remote?await serve().then(({server,url})=>({url,stop(){server.closeAllConnections();server.close()}})):await host()
const browser=await chromium.launch({channel:'msedge',headless:true})
const issues:string[]=[]
const names:Record<string,string>={Garen:'冰桥守卫',Lux:'峡谷来客'}
const seat=async(hero:string,invite?:string)=>{
 const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true})
 p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,175))})
 p.on('pageerror',e=>issues.push(String(e)))
 p.on('response',r=>{if(r.status()>=400)issues.push(r.url())})
 await p.addInitScript(name=>{
  window.sdkLog=[]
  const track=(name:string,data:Record<string,unknown>={})=>window.sdkLog.push({name,data})
  window.toy={
   async getAuthorRelation(){return {status:"ok",data:{isFollowing:true}}},
   async getVideoUserActions({videos}){return {status:"ok",items:videos.map(v=>({...v,status:"ok",liked:true,coinCount:sessionStorage.getItem('test-coin')?1:0,favorited:true}))}},
   async getUserProfile(){track('profile');return {nickname:name,avatar:new URL('./assets/Ashe.png',location.href).href,toyOpenId:'test-private-'+name}},
   async getRankList(input){track('list',input);return [{nickname:name,rank:3,score:800,avatar:''}]},
   async getMyRank(input){track('my',input);return {ranked:true,rank:3,score:800}},
   async submitScore(input){track('submit',input)}
  }
  localStorage.setItem('haido.toy.pvp-name','旧手填名')
  let current:unknown
  Object.defineProperty(window,'Sea',{get(){return current},set(v){
   const bind=v.bind
   v.bind=(c:Client)=>{window.probe=c;bind(c)}
   current=v
  }})
 },names[hero]!)
 await p.goto(h.url)
 assert.equal(await p.locator('input:visible,textarea:visible').count(),0)
 assert.equal(await p.evaluate(()=>localStorage.getItem('haido.toy.pvp-name')),null)
 assert.deepEqual(await p.evaluate(()=>window.sdkLog),[])
 assert(!await p.locator('#sea-home').isVisible())
 if(!invite){
  await p.locator('#guest-enter').tap()
  await p.locator('#sea-home').waitFor()
  assert.equal(await p.locator('#game-modes button').first().getAttribute('data-mode'),'five')
  assert.equal(await p.locator('#game-modes [aria-pressed=true]').getAttribute('data-mode'),'five')
  await p.locator('#sail').tap()
  await p.waitForFunction(()=>document.documentElement.dataset.toy==='battle',undefined,{timeout:30000})
  assert.equal(await p.evaluate(()=>window.probe.game.scoreboard.length),10)
  assert.deepEqual(await p.evaluate(()=>window.sdkLog),[])
  await p.reload()
 }
 await p.locator('#authorize-enter').tap()
 await p.locator('#sea-home').waitFor()
 assert.deepEqual(await p.evaluate(()=>window.sdkLog.map(c=>c.name)),['profile','my'])
 assert.equal(await p.evaluate(()=>window.sdkLog[1]!.data.board),soloFiveBoard)
 assert.equal(await p.locator('#game-modes [aria-pressed=true]').getAttribute('data-mode'),'five')
 assert.equal(await p.locator('#sail').innerText(),'开始对战')
 assert(!await p.locator('#party-open').isVisible())
 await p.locator('#game-modes [data-mode="rooms"]').tap()
 await p.locator('#roster [data-hero="'+hero+'"]').tap()
 await p.locator('#sail').tap()
 await p.locator('#party-filter').waitFor()
 assert.equal(await p.locator('input:visible,textarea:visible').count(),0)
 assert.equal(await p.locator('#identity span').textContent(),names[hero])
 assert.deepEqual(await p.evaluate(()=>window.sdkLog.map(m=>m.name)),['profile','my','my'])
 assert.equal(await p.evaluate(()=>window.sdkLog[2]!.data.board),roomRankBoard)
 if(invite){
  const entry=p.locator('.room-entry[data-room="'+invite+'"]')
  await entry.waitFor()
  await p.locator('#party-filter').tap()
  assert.equal(await p.locator('#party-filter').getAttribute('aria-pressed'),'true')
  assert.match(await entry.innerText(),/冰桥守卫/)
  await p.screenshot({path:'blocks/toy/audit/rooms-list.png'})
  await entry.getByRole('button').tap()
 }else{
  await p.locator('#party-create').waitFor()
  await p.locator('#party-create').tap()
 }
 await p.getByText('还需完成：投币',{exact:true}).waitFor({timeout:5000})
 assert.equal(await p.locator('#party-number:visible').count(),0)
 await p.evaluate(()=>sessionStorage.setItem('test-coin','1'))
 await p.getByRole('button',{name:'重新验证'}).tap()
 await p.locator('#party-number').waitFor({timeout:20000})
 assert.equal(await p.locator('.party-teams .mine b').innerText(),names[hero])
 assert(!await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('test-private-')))
 return p
}
try{
 const a=await seat('Garen')
 const code=await a.locator('#party-number').innerText()
 assert(await a.locator('#party-start').isDisabled())
 await a.locator('.party-teams section').last().locator('.bot-add').first().tap()
 await a.locator('.bot-remove').waitFor()
 assert(await a.locator('#party-start').isEnabled())
 await a.locator('.bot-remove').tap()
 await a.locator('.bot-remove').waitFor({state:'detached'})
 assert(await a.locator('#party-start').isDisabled())
 const b=await seat('Lux',code)
 {
  assert.equal(await b.locator('#party-number').innerText(),code)
  assert.equal(await b.locator('#party-start').count(),0)
  await b.locator('#party-swap').tap()
  const count=()=>a.locator('.party-teams section').first().locator('b').count()
  await a.waitForFunction(()=>document.querySelectorAll('.party-teams section:first-child b').length===2)
  assert.equal(await count(),2)
  await b.locator('#party-swap').tap()
  await a.waitForFunction(()=>document.querySelectorAll('.party-teams section:last-child b').length===1)
  await a.locator('.party-teams section').last().locator('.bot-add').first().tap()
  await b.locator('.party-teams .bot').waitFor()
  assert.equal(await b.locator('.bot-add,.bot-remove').count(),0)
  for(const [width,height] of [[390,844],[568,320],[844,390]] as const){
   await a.setViewportSize({width,height})
   await a.waitForTimeout(150)
   assert(await a.locator('#party-lobby').evaluate(e=>e.scrollHeight<=e.clientHeight+1&&e.scrollWidth<=e.clientWidth+1))
   assert(await a.evaluate(()=>document.querySelector('.party-head')!.getBoundingClientRect().bottom<=document.querySelector('.party-teams')!.getBoundingClientRect().top))
   await a.screenshot({path:'blocks/toy/audit/party-'+width+'.png'})
  }
 }
 const bot=await a.locator('.party-teams .bot').getAttribute('data-hero')
 assert(bot)
 await a.locator('#party-start').tap()
 await b.waitForFunction(()=>document.documentElement.dataset.toy==='loading',undefined,{timeout:15000})
 await b.waitForFunction(()=>Object.keys(sessionStorage).some(k=>k.startsWith('haido.seat.')&&!!sessionStorage.getItem(k)),undefined,{timeout:8000})
 await b.reload()
 await b.waitForFunction(()=>document.documentElement.dataset.toy==='loading'||document.documentElement.dataset.toy==='battle',undefined,{timeout:30000})
 await Promise.all([a,b].map(async p=>{
  await p.waitForFunction(()=>document.documentElement.dataset.toy==='battle',undefined,{timeout:30000})
  await augment(p)
  assert.equal(await p.evaluate(()=>window.probe.game.scoreboard.length),10)
  assert(await p.evaluate(id=>window.probe.game.units.some(u=>u.team===1&&u.hero?.id===id),bot))
 }))
 const initial=await a.evaluate(()=>{const g=window.probe.game;g.move(1500,0);return g.player.x})
 await b.waitForFunction(x=>window.probe.game.units.some(u=>u.hero?.id==='Garen'&&u.x>x+20),initial,{timeout:8000})
 console.log(remote?'公网双端测试通过':'本地双端测试通过', '双端房间、换队、开局、十人阵容、跨端移动同步通过',code)
 await a.screenshot({path:'blocks/toy/audit/public-match.png'})
 const before=await b.evaluate(()=>({id:window.probe.game.player.id,t:window.probe.game.time}))
 await b.reload()
 await b.waitForFunction(()=>document.documentElement.dataset.toy==='battle'&&window.probe.game.player.hero.id==='Lux',undefined,{timeout:30000})
 const now=await b.evaluate(()=>({id:window.probe.game.player.id,t:window.probe.game.time,n:window.probe.game.scoreboard.length}))
 assert.equal(now.id,before.id)
 assert.equal(now.n,10)
 assert(now.t>before.t)
 await b.evaluate(()=>window.probe.game.move(1350,0))
 await a.waitForFunction(()=>window.probe.game.units.some(u=>u.hero?.id==='Lux'&&u.x<2800),undefined,{timeout:8500})
 console.log('断线重连并恢复控制通过',before.t,now.t)
 assert.deepEqual(issues,[])
}finally{await browser.close();h.stop()}
