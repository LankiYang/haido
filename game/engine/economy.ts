import type {KillEvent} from '../shared/network.ts'
import type {PlayerSlot,SimUnit} from './world-types.ts'

export interface Economy {
  startingUltimate:0|1
  startGold:number
  passiveGold:number
  rewards?:{
    lastHit:number; cannon:number; champion:number; assistPool:number; tower:number
    minionXP:number; championXP:number; experienceRange:number; cap:number
    next:(level:number)=>number
  }
}

// 自定义保留自由购买。匹配数值是独立的首轮平衡配置。
export const practice:Economy={startingUltimate:1,startGold:99999,passiveGold:3.5}
export const matchmaking:Economy={
  startingUltimate:0,startGold:1400,passiveGold:3.5,
  rewards:{lastHit:25,cannon:60,champion:300,assistPool:150,tower:100,
    minionXP:60,championXP:180,experienceRange:340,cap:18,next:level=>180+40*level}
}

type EconomyHost={
  players:ReadonlyMap<number,PlayerSlot>
  heroOf(peer:number):SimUnit|undefined
  setLevel(peer:number,level:number):void
}

// 先完成同帧死亡，再发奖励，避免先升级的英雄在本帧中途获得额外生命。
export function reward(host:EconomyHost,r:NonNullable<Economy['rewards']>,target:SimUnit,src?:SimUnit,event?:KillEvent){
  const killer=event?.killer?.id??src?.netPeerId
  const assists=event?.assists??[]
  for(const p of host.players.values()){
    if(p.team===target.team) continue
    const hero=host.heroOf(p.peerId)
    if(!hero) continue
    const lastHit=p.peerId===killer
    const helped=assists.some(a=>a.id===p.peerId)
    if(target.kind==='tower') {
      p.gold+=r.tower
      continue
    }
    if(target.kind==='minion'){
      if(lastHit) p.gold+=target.model==='CannonMinion'?r.cannon:r.lastHit
    } else if(target.kind==='hero'){
      if(lastHit) p.gold+=r.champion
      else if(helped) p.gold+=r.assistPool/assists.length
    } else continue
    if(!hero.alive||p.level>=r.cap) continue
    if(!lastHit&&!helped&&Math.hypot(hero.x-target.x,hero.y-target.y)>r.experienceRange) continue
    hero.xp=(hero.xp??0)+(target.kind==='hero'?r.championXP:r.minionXP)
    let level=p.level
    while(level<r.cap && hero.xp>=r.next(level)){
      hero.xp-=r.next(level)
      level++
    }
    if(level!==p.level) host.setLevel(p.peerId,level)
    hero.xpToNext=level===r.cap?0:r.next(level)
    if(level===r.cap) hero.xp=0
  }
}
