// Test fixtures only, served by Playwright on an ephemeral port. Leave the
// shipped Worker, renderer, touch commands and all ability code unmodified.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import type {Plugin} from 'esbuild'
import {simulation} from './simulation.ts'

export function trainingWorker(extraAlly=false,augments=false,items:readonly string[]=[],priority=false,midDraft=false){
const fixture:Plugin={name:'duel-test',setup(builder){
 builder.onLoad({filter:/[\\/]render[\\/]toy[\\/]worker\.ts$/},args=>{
  const original=readFileSync(args.path,'utf8')
  assert(original.includes('if(world)equipBots(world)'))
  const contents=original.replace('if(world)equipBots(world)',augments?`
   if(world){
    const me=world.heroOf(peer.id)
    me._ice.earned=0
    me.augmentOffers=['ARAM_RabbleRousing','DarkWind','ARAM_ScopedWeapons']
    me.augmentRerolls=-1
    me._augPrev=me.augmentSpawnWindow=true
   }`:`
   if(world){
    let enemy=false,ally=false,back=0
    for(const slot of world.players.values()){
     const unit=world.heroOf(slot.peerId)
     if(!unit)continue
     if(unit._ice)unit._ice.earned=4
     const self=slot.peerId===peer.id
     const x=self?1480:slot.team===0?(ally?400:1438):(enemy?2800:1522)
     const second=!self&&slot.team===0&&ally&&${extraAlly}
     if(!self&&slot.team===0)ally=true
     if(slot.team===1)enemy=true
     Object.assign(unit,{x:second?1438:x,netX:second?1438:x,y:second?94:0,netY:second?94:0,mp:5000,maxMp:5000,hp:8000,maxHp:8000,
      level:18,spellRanks:[5,5,5,3],skillPoints:0,order:'hold',autoAttack:false,_botCd:600})
     if(${priority}&&slot.team===1&&x===2800){
      const px=1684+45*back,py=-45+43*back++
      Object.assign(unit,{x:px,y:py,netX:px,netY:py})
     }
     if(self&&${items.length}){
      slot.gold=50000
      unit.x=0
      for(const id of ${JSON.stringify(items)})if(!world.buy(slot.peerId,id))throw Error('装备场景购买失败 '+id)
      unit.x=x
      unit.hp=unit.maxHp-350
     }
     if(self&&hero==='Ashe'){unit.asheFocus=4;unit._focusUntil=300}
     if(slot.team===1&&hero==='Yasuo')unit.airborne=6
     if(self&&${priority}){
      world.spawnMinion(1,x,-68,1,-1,'continuous')
      const tower=world.units.find(t=>t.kind==='tower'&&t.team===1&&t.stage===0)
      Object.assign(tower,{x:x+135,y:0,_atkCd:500})
     }
    }
   }`)
  if(midDraft){
   const armed=contents.replace("if(m.type!=='stop'&&m.type!=='steer')participated=true",`
    if(m.type!=='stop'&&m.type!=='steer')participated=true
    if(m.type==='attack'){
     const w=session()
     const u=w.heroOf(peer.id)
     if(u._ice.earned===4){
      Object.assign(u._ice,{earned:1,unlocked:1,available:0})
      w.setLevel(peer.id,11)
      const dieAt=w.time+1, tick=w.advanceFrame.bind(w)
      let killed=false
      w.advanceFrame=()=>{
       if(!killed&&w.time>=dieAt){
        killed=true
        w.applyDamage(u,99999,'true',w.units.find(v=>v.team!==u.team&&v.kind==='hero'))
       }
       return tick()
      }
     }
    }`)
   assert.notEqual(armed,contents)
   return {contents:armed,loader:'ts'}
  }
  return {contents,loader:'ts'}
 })
}}
 return simulation([fixture])
}
