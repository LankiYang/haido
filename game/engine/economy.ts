import type {KillEvent} from '../shared/network.ts'
import type {PlayerSlot,SimUnit} from './world-types.ts'

export interface Economy {
  startingUltimate:0|1
  startGold:number
  passiveGold:number
  passiveIncome?:(end:number,step:number,base:number)=>number
  rewards?:{
    lastHit:number; cannon:number; champion:number; assistPool:number; tower:number
    minionXP:number; championXP:number; experienceRange:number; cap:number
    // Optional overrides belong to the arena. Outside these levels/waves
    // ordinary matchmaking rules apply.
    bounties?:Readonly<Partial<Record<number,{champion:number;assistPool:number;championXP:number}>>>
    openingWaves?:{xp:readonly number[];recoverySeconds:number;recoveryXP:number}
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
  readonly time:number
  players:ReadonlyMap<number,PlayerSlot>
  heroOf(peer:number):SimUnit|undefined
  setLevel(peer:number,level:number):void
}

// 先完成同帧死亡，再发奖励，避免先升级的英雄在本帧中途获得额外生命。
export function reward(host:EconomyHost,r:NonNullable<Economy['rewards']>,target:SimUnit,src?:SimUnit,event?:KillEvent){
  const bounty=target.kind==='hero'?r.bounties?.[target.level??0]??r:r
  const opening=r.openingWaves
  const waveXP=target.kind==='minion'&&target._waveNo!=null?opening?.xp[target._waveNo-1]:undefined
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
      if(lastHit) p.gold+=bounty.champion
      else if(helped) p.gold+=bounty.assistPool/assists.length
    } else continue
    if(p.level>=r.cap) continue
    const eligible=hero.alive&&(lastHit||helped||Math.hypot(hero.x-target.x,hero.y-target.y)<=r.experienceRange)
    let xp=target.kind==='hero'?bounty.championXP:waveXP??r.minionXP
    if(!eligible){
      // Only actual enemy minion deaths count. Never stack this with lane XP
      // or grant extra gold, kill credit or XP for standing at spawn.
      if(!opening||waveXP===undefined||hero.destroyedAt==null||
         host.time-hero.destroyedAt>opening.recoverySeconds)continue
      xp=Math.min(waveXP,opening.recoveryXP)
    }
    hero.xp=(hero.xp??0)+xp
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
