import {launchPool,botPool} from '../engine/roster.ts'
import {modes} from '../shared/toy-match.ts'
import type {Team} from '../shared/network.ts'
import type {PartyBot,PartyRules} from '../shared/party.ts'

type Player={team:Team,hero:string}
export type Arena={rules:PartyRules,heroes:readonly string[],botHeroes:readonly string[]}
export const iceBridge:Arena={
 rules:{map:'ice-bridge',title:'冰桥对战房',capacity:modes.rooms.size,minimum:2},
 heroes:launchPool,botHeroes:botPool
}

// Only human players have sockets, reservations and ownership. Bot seats
// are lobby data until the complete lineup is handed to the simulation.
export class PartyLineup{
 readonly arena:Arena
 private next=0
 private selected:PartyBot[]=[]
 constructor(arena:Arena){
  this.arena=arena
  const {capacity,minimum}=arena.rules
  if(capacity%2||minimum<1||minimum>capacity||new Set(arena.botHeroes).size<capacity||
     arena.botHeroes.some(id=>!arena.heroes.includes(id)))throw Error('房间配置与人机英雄池不匹配')
 }
 get bots():readonly PartyBot[]{return this.selected}
 get teamSize(){return this.arena.rules.capacity/2}
 counts(players:Iterable<Player>){
  const counts:[number,number]=[0,0]
  for(const p of players)counts[p.team]++
  for(const p of this.selected)counts[p.team]++
  return counts
 }
 private pick(used:Set<string>){
  const pool=this.arena.botHeroes.filter(id=>!used.has(id))
  return pool[Math.floor(Math.random()*pool.length)]!
 }
 add(players:Iterable<Player>,team:Team){
  const humans=[...players]
  if((team!==0&&team!==1)||this.counts(humans)[team]>=this.teamSize)return false
  const hero=this.pick(new Set([...humans,...this.selected].map(p=>p.hero)))
  const id=--this.next
  this.selected.push({id,bot:true,hero,team,name:'人机'+(-id)})
  return true
 }
 remove(team:Team,id?:number){
  const i=this.selected.findIndex(p=>p.team===team&&p.id===id)
  if(i<0)return false
  this.selected.splice(i,1)
  return true
 }
 // A later human pick takes precedence. Preserve every other bot.
 reconcile(players:Iterable<Player>){
  const humans=new Set(Array.from(players,p=>p.hero))
  const used=new Set([...humans,...this.selected.map(p=>p.hero)])
  for(const bot of this.selected)if(humans.has(bot.hero)){
   bot.hero=this.pick(used)
   used.add(bot.hero)
  }
 }
 complete(players:Iterable<Player>){
  const humans=[...players],counts=this.counts(humans)
  const used=new Set([...humans,...this.selected].map(p=>p.hero))
  const result=[...this.selected]
  let next=this.next
  for(const team of [0,1] as const){
   for(let i=counts[team];i<this.teamSize;i++){
    const hero=this.pick(used)
    used.add(hero)
    const id=--next
    result.push({id,team,hero,name:'人机'+(-id),bot:true})
   }
  }
  return result
 }
}
