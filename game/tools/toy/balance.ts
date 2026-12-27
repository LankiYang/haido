// Deterministic local scenario. Use one process per seed and no wall-clock timers.
import {mkdirSync,writeFileSync} from 'node:fs'
import {ChallengeSession} from '../../engine/toy/session.ts'
import {FRAME_MS} from '../../engine/session.ts'
import {equipBots,lineup} from '../../engine/challenge.ts'
import {botPool} from '../../engine/roster.ts'
import {purchases} from '../../shared/toy-items.ts'
import {matchLimit} from '../../shared/toy-match.ts'

const id=Number(process.argv[2]??0),sideSize=Number(process.argv[3]??5)
const opening=process.argv[4]??'natural'
if(!Number.isSafeInteger(id)||id<0||id>1_000_000||![3,5].includes(sideSize)||
   !['natural','blue','red'].includes(opening)){
 throw new Error('node tools/toy/balance.ts <seed 0..1000000> <3|5> <natural|blue|red>')
}
const size=sideSize===5?10:6
let state=453+id*319
const random=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296)
const pick=botPool[(id*7)%botPool.length]!
const roll=[pick,...lineup(pick,random,size)]
const w=new ChallengeSession('BATTLE',undefined,false,state)
const slots=roll.map((hero,i)=>w.addPlayer({
 peerId:i+1,bot:true,team:i<sideSize?0:1,hero,name:hero,summoners:['flash','heal']
},3))

// Force one elimination per player and share assists. Use the normal damage
// queue so the economy, death timers and first-wave protection all run.
function wipe(team:0|1){
 if(slots.some(p=>p.deaths||p.level!==3))throw new Error('首团前已发生击杀或升级')
 const attackers=slots.filter(p=>p.team===team).map(p=>w.heroOf(p.peerId)!)
 for(const [n,p] of slots.filter(p=>p.team!==team).entries()){
  const victim=w.heroOf(p.peerId)!
  for(const a of attackers)if(a!==attackers[n])w.applyDamage(victim,2,'true',a)
  w.applyDamage(victim,99999,'true',attackers[n]!)
 }
}

const ms:Record<string,string|number>[]=slots.map(p=>({hero:p.hero,team:p.team}))
const hist:{sec:number,rows:ReturnType<typeof sample>}[]=[]
const events:{id:number,team:number,kind:string,stage:number,sec:number}[]=[]
function sample(sec:number){
 return slots.map((p,j)=>{
  const u=w.heroOf(p.peerId)!,m=ms[j]!
  const cards=u.augments?.length??0
  const plan=purchases[p.hero]!.slice(3)
  const cores=p.items.filter(k=>plan.includes(k)).length
  for(const n of [4,6,7,11,15,18])if(p.level>=n)m['l'+n]??=sec
  for(let n=1;n<=cards;n++)m['card'+n]??=sec
  for(let n=1;n<=cores;n++)m['core'+n]??=sec
  if(p.items.length===6)m.six??=sec
  return {lvl:p.level,cs:u.creepScore??0,k:p.kills,d:p.deaths,items:[...p.items],g:Math.floor(p.gold),cards,cores}
 })
}
equipBots(w)
const hz=1000/FRAME_MS
for(let tick=1;tick<=matchLimit*hz&&w.winner===null;tick++){
 const forced=tick===22*hz+1&&opening!=='natural'
 if(forced)wipe(opening==='blue'?0:1)
 w.advanceFrame()
 if(forced&&slots.filter(p=>p.deaths).length!==sideSize)throw new Error('未触发预期团灭')
 if(tick%hz&&w.winner===null)continue
 equipBots(w)
 const sec=Math.round(w.time),rows=sample(sec)
 for(const b of w.units){
  if(b.stage!=null&&!b.alive&&!events.some(e=>e.id===b.id)){
   events.push({id:b.id,team:b.team,kind:b.kind,stage:b.stage,sec})
  }
 }
 if(sec%30===0||w.winner!==null)hist.push({sec,rows})
}
if(w.winner===null)throw new Error('未结算')
mkdirSync('blocks/balance-runs',{recursive:true})
const file='blocks/balance-runs/'+sideSize+'v'+sideSize+'-'+id+'-'+opening+'.json'
writeFileSync(file,JSON.stringify({id,size,roll,ms,hist,events,t:w.time,winner:w.winner}))
console.log(file,Math.round(w.time),'秒',w.winner===0?'蓝胜':w.winner===1?'红胜':'平局')
