import assert from 'node:assert/strict'
import {Session} from '../engine/session.ts'

// These tests measure the exact damage/healing of individual skills over
// many frames. Keep passive abilities, shields and spell heals active while
// isolating ambient stat recovery. Live recovery is covered in toy-regen.
export function duel(hero:string,d=55,other='Galio'){
  const w=new Session('duel',undefined,false,123)
  function add(peerId:number,hero:string,team:0|1,x:number,y=0) {
    w.addPlayer({peerId,hero,name:hero,team,bot:false},18)
    const actor=w.heroOf(peerId)!
    Object.assign(actor,{x,netX:x,y,netY:y,mp:5000,maxMp:5000,hp:8000,maxHp:8000,armor:30,mr:30,_fixedRecovery:true,order:'hold',autoAttack:false})
    return actor
  }
  const a=add(1,hero,0,1480),b=add(2,other,1,1480+d)
  function advance(n:number){for(let i=0;i<n;i++) w.advanceFrame()}
  function cast(index:number,x=b.x,y=b.y,targetId=b.id){
    assert(w.enqueue(1,{type:'cast',index,x,y,targetId}))
    advance(1)
  }
  return {w,a,b,advance,cast,add}
}
