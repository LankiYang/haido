import assert from 'node:assert/strict'
import {launchPool} from '../../engine/roster.ts'
import {trainingWorker} from './fixture.ts'
import {open,suite,center,fingers} from './test-browser.ts'

const worker=await trainingWorker()
await suite(async(b,url)=>{
 const {page:p,check,shot}=await open(b,url,{width:844,height:390,touch:true})
 await p.route(/\/battle-[0-9a-f]+\.js$/,r=>r.fulfill({contentType:'text/javascript',body:Buffer.from(worker)}))
 const f=await fingers(p)
 const list=process.argv.slice(2)
 for(const id of list.length?list:launchPool){
  console.log('testing',id)
  await p.locator('#roster [data-hero="'+id+'"]').tap()
  await p.locator('#sail').tap()
  await p.waitForFunction(id=>window.probe?.game.player?.hero.id===id&&window.probe.game.time>.3,id,{timeout:24000})
  const base=await center(p,'#joystick')
  const move=await p.evaluate(b=>{
   const c=window.probe,u=c.game.player,v=c.project(u.x,u.y),w=c.project(u.x-80,u.y)
   const s=52/Math.hypot(w.x-v.x,w.y-v.y)
   return {x:b.x+s*(w.x-v.x),y:b.y+s*(w.y-v.y)}
  },base)
  await p.evaluate(()=>{
   const c=window.probe
   const view=c.view as unknown as {records:Map<number,{state:string,current:{time:number}}>}
   const log:number[][]=[]
   window.results=log
   const sample=()=>{
    if(c!==window.probe||window.results!==log||log.length>500)return
    const u=c.game.player,actor=view.records.get(u.id)
    if(actor?.current)log.push([actor.state==='attack'?1:actor.state==='run'?2:0,actor.current.time,u.x])
    requestAnimationFrame(sample)
   }
   sample()
  })
  await p.locator('#hit').tap()
  await f.start(base)
  await f.move(move)
  await p.waitForTimeout(1200)
  await f.end()
  const log=await p.evaluate(()=>window.results as number[][])
  const run=log.filter(v=>v[0]===2)
  const attacks=log.filter(v=>v[0]===1)
  console.log(id,attacks.length,run.length,log.at(-1)?.[2])
  if(!attacks.length||run.length<3)await shot('kiting-error-'+id)
  assert(attacks.length&&run.length>=3&&log.at(-1)![2]!<1470,id)
  assert(!log.slice(log.indexOf(run[0]!),log.indexOf(run.at(-1)!)).some(v=>v[0]===0),id+' run interrupted')
  await p.locator('#menu-button').tap()
  await p.locator('#sheet').getByText('返回选人').tap()
  await p.locator('#sheet').getByText('退出本局').tap()
  await p.waitForFunction(()=>window.probe.net.room===null&&document.documentElement.dataset.toy==='home')
 }
 await check('kiting')
})
