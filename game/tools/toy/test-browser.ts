// In-process Edge instrumentation. None of this is included in the Toy app.
import {mkdirSync,writeFileSync} from 'node:fs'
import {chromium,webkit,type Browser,type Page} from 'playwright-core'
import {serve} from './serve.ts'
import {standard} from './pack.ts'
import type {Container} from '../../render/toy/sdk.ts'
import {scriptUrl} from '../../render/toy/sdk.ts'
import type {Client,Point} from '../../render/toy/client.ts'

type Sent={type:string,index?:number,x?:number,y?:number,targetId?:number}
type Log={name:string,data:Record<string,unknown>}[]
declare global{interface Window{hostResize?:(data:Container)=>void,probe:Client,shots:Sent[],sdkLog:Log,results:unknown[],__ARAM_RENDER_ERRORS__?:unknown[]}}
export const out=standard?'blocks/toy/standard-audit/':'blocks/toy/audit/'
mkdirSync(out,{recursive:true})
export async function suite(fn:(browser:Browser,url:string)=>Promise<void>,engine:'edge'|'webkit'='edge'){
 const {server,url}=await serve()
 const browser=engine==='webkit'?await webkit.launch({headless:true}):await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader','--no-first-run']})
 try{await fn(browser,url)}finally{await browser.close();server.closeAllConnections();server.close()}
}
type Device={width:number,height:number,touch?:boolean,sdk?:boolean,noGzip?:boolean,dpr?:number,record?:boolean,userAgent?:string}
export async function open(browser:Browser,url:string,device:Device){
 const {width,height,touch=false,sdk=false,noGzip=false}=device
 const page=await browser.newPage({viewport:{width,height},hasTouch:touch,isMobile:touch,locale:'zh-CN',
  userAgent:device.userAgent,deviceScaleFactor:device.dpr??1,recordVideo:device.record?{dir:out+'video',size:{width,height}}:undefined})
 const issues:string[]=[],requests=new Set<string>()
 page.setDefaultTimeout(9000)
 const issue=(msg:string)=>{if(!issues.includes(msg)){console.warn('!',msg.slice(0,260));issues.push(msg)}}
 page.on('pageerror',e=>issue(e.stack??e.message))
 page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('favicon')||m.type()==='warning'&&/加载失败|读取失败|failed to (?:load|fetch)|unavailable/i.test(m.text()))issue(m.text())})
 page.on('request',req=>{
  if(req.url().startsWith('http')&&req.url()!==scriptUrl){
   if(!req.url().startsWith(url))issue('Outside package '+req.url())
   requests.add(req.url().slice(url.length).split('?')[0]!)
  }
 })
 page.on('response',r=>{if(r.status()>=400)issue(r.status()+' '+r.url())})
 page.on('websocket',()=>issue('Unexpected websocket'))
 await page.addInitScript(({sdk,noGzip})=>{
  window.shots=[]
  window.sdkLog=[]
  window.results=[]
  if(noGzip)Object.defineProperty(window,'DecompressionStream',{value:undefined})
  if(sdk){
   const track=(name:string,data:Record<string,unknown>={})=>window.sdkLog.push({name,data})
   window.toy={
    async getUserProfile(){track('profile');return {nickname:'港湾旅人',avatar:''}},
    async getRankList(data){track('list',data);return [{nickname:'小北',avatar:'',rank:1,score:2590,scoreNote:JSON.stringify({hero:'Ashe',k:10,a:6,d:2})}]},
    async getMyRank(data){track('me',data);return {ranked:true,rank:9,score:1640}},
    async submitScore(data){track('submit',data)},
    async getContainerState(){return {safeArea:{left:0,right:0,top:0,bottom:0}}},
    onContainerChange(cb){window.hostResize=cb},async setContainerMode(data){track('landscape',data)}
   }
  }
  let active:unknown
  Object.defineProperty(window,'Sea',{get(){return active},set(s){
   const bind=s.bind
   s.bind=(c:Client)=>{window.probe=c;bind(c)}
   active=s
  }})
  const Native=window.Worker
  window.Worker=class extends Native{
   constructor(url:string|URL,options?:WorkerOptions){
    super(url,options)
    this.addEventListener('message',e=>{if(e.data?.op==='ended')window.results.push(e.data.result)})
   }
   postMessage(data:any,options?:any){
    if(data?.op==='wire'){
     const m=JSON.parse(data.message)
     if(!['stateAck','stateResync','ping','entryMetrics','hello'].includes(m.type))window.shots.push(m)
    }
    super.postMessage(data,options)
   }
  }
 },{sdk,noGzip})
 await page.goto(url,{waitUntil:'domcontentloaded'})
 await page.waitForFunction(()=>document.documentElement.dataset.aramBoot==='ready')
 await page.locator('#guest-enter').click()
 const shot=async(name:string)=>{
  await page.screenshot({path:out+name+'.png',timeout:12000})
 }
 const check=async(name:string)=>{
  const errors=await page.evaluate(()=>window.__ARAM_RENDER_ERRORS__??[])
  if(errors.length)issue(JSON.stringify(errors).slice(0,500))
  writeFileSync(out+name+'.json',JSON.stringify({issues,requests:[...requests].sort(),...await page.evaluate(()=>({
   calls:window.sdkLog,results:window.results,commands:window.shots.slice(-65)
  }))},null,1))
  const render=await page.evaluate(()=>window.__ARAM_RENDER_ERRORS__?.length??0)
  if(render)throw Error('渲染异常 '+render)
  if(issues.length)throw Error(issues.length+' 个运行异常 '+issues[0])
 }
 return {page,shot,check,issues}
}
export async function enter(p:Page,id:string){
 await p.locator('#roster [data-hero="'+id+'"]').click()
 await p.locator('#sail').click()
 await p.waitForFunction(id=>document.documentElement.dataset.toy==='battle'&&window.probe.game.player.hero.id===id,id,{timeout:30000})
 if(await p.locator('#orient').isVisible())await p.locator('#stay-vertical').click()
 await p.locator('#augmentDialog[open] .augment-pick').first().waitFor({timeout:9000})
}
export async function augment(p:Page){
 const choice=p.locator('#augmentDialog[open] .augment-pick:enabled').first()
 await choice.waitFor()
 const touch=choice.locator('.sea-pick-label')
 if(await touch.count())await touch.click()
 else{
  const r=await choice.boundingBox()
  if(!r)throw Error('强化卡尚不可见')
  await choice.click({position:{x:r.width/2,y:r.height*.22}})
 }
 await p.waitForFunction(()=>!document.querySelector('#augmentDialog[open]'))
}
export const center=async(p:Page,selector:string):Promise<Point>=>p.locator(selector).evaluate(el=>{
 const r=el.getBoundingClientRect()
 return {x:r.left+r.width/2,y:r.top+r.height/2}
})
// The nearby test dummy blocks arrows shot down the centre. Drag into
// the empty lane when recording Volley's full fan.
export function volleyAim(p:Page,button:Point){
 return p.evaluate(b=>{
  const c=window.probe,u=c.game.player
  const a=c.project(u.x,u.y),target=c.project(u.x-60,u.y)
  const s=58/Math.hypot(target.x-a.x,target.y-a.y)
  return {x:u.x,rank:u.spellRanks[1]!,point:{x:b.x+(target.x-a.x)*s,y:b.y+(target.y-a.y)*s}}
 },button)
}
export async function fingers(p:Page){
 const cdp=await p.context().newCDPSession(p)
 type Kind='touchStart'|'touchMove'|'touchEnd'|'touchCancel'
 const send=(type:Kind,points:Point[])=>cdp.send('Input.dispatchTouchEvent',{
  type,touchPoints:points.map((pt,i)=>({id:i+1,x:pt.x,y:pt.y,force:1,radiusX:4,radiusY:4}))
 })
 return {start:(...pts:Point[])=>send('touchStart',pts),move:(...pts:Point[])=>send('touchMove',pts),
  end:()=>send('touchEnd',[]),cancel:()=>send('touchCancel',[])}
}

