import {missingParts,purchases} from '../shared/toy-items.ts'
import {canShopAt,itemById} from './items.ts'
export {lineup} from './roster.ts'
import type {Team} from '../shared/network.ts'
import type {Session} from './session.ts'
import {battleScore,matchLimit,type BattleResult} from '../shared/toy-match.ts'

export function destroyed(world:Session,team:Team){
 return world.units.filter(u=>u.kind==='tower'&&u.team!==team&&!u.alive).length
}
function teamKills(world:Session,team:Team){
 return [...world.players.values()].reduce((sum,p)=>sum+(p.team===team?p.kills:0),0)
}
export function settleClock(world:Session){
 if(world.winner!==null||world.time<matchLimit-1e-7)return
 world.time=matchLimit
 const diff=destroyed(world,0)-destroyed(world,1)||teamKills(world,0)-teamKills(world,1)
 world.winner=diff>0?0:diff<0?1:-1
}

export function finishChallenge(world:Session,peerId:number,id:string,size:6|10=6):BattleResult|null{
 const p=world.players.get(peerId)
 if(!p||p.bot||world.winner===null||world.players.size!==size)return null
 const row={id,winner:world.winner===p.team,hero:p.hero,seconds:Math.floor(world.time),
  kills:p.kills,deaths:p.deaths,assists:p.assists,towers:destroyed(world,p.team)}
 const enemy=p.team===0?1:0
 const towersByTeam:[number,number]=[row.towers,destroyed(world,enemy)]
 const killsByTeam:[number,number]=[teamKills(world,p.team),teamKills(world,enemy)]
 const nexus=world.units.some(u=>u.kind==='nexus'&&!u.alive)
 return {...row,score:battleScore(row),towersByTeam,killsByTeam,
  verdict:world.winner===-1?'draw':nexus||world.time<matchLimit?'nexus':towersByTeam[0]!==towersByTeam[1]?'towers':'kills'}
}
// Bots only buy while they can legally shop, including their death timer.
// No grants of gold or stats. The expense goes through normal session.buy.
export function equipBots(world:Session){
 for(const p of world.players.values()){
  if(!p.bot)continue
  const hero=world.heroOf(p.peerId)
  if(!hero||!canShopAt(hero))continue
  const path=purchases[p.hero]
  if(!path)continue
  for(const id of path){
   if(p.items.includes(id))continue
   const item=itemById(id)
   if(!item||id==='1001'&&p.items.includes(path[2]!))continue
   if(world.buy(p.peerId,id))continue
   // Finish the boot upgrade first. Only stock direct ingredients for the
   // next item, so a full inventory can always combine into that item.
   if(p.items.includes(path[2]!)&&p.items.length<6&&p.gold<item.price){
    for(const part of missingParts(item,p.items,itemById)){
     if(p.items.length>=6)break
     if((itemById(part)?.price??Infinity)<=p.gold)world.buy(p.peerId,part)
    }
   }
   break
  }
 }
}
