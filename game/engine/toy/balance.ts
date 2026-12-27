import {matchmaking,type Economy} from '../economy.ts'

// Compute the overlap with each income window even on a partial server tick.
// +960 by 5:30. From 15:00 onward slow unbounded cash growth in long games.
function iceIncome(end:number,step:number,base:number){
 const start=end-step
 const early=Math.max(0,Math.min(end,330)-Math.max(start,90))
 const late=Math.max(0,end-Math.max(start,900))
 return base*step+4*early-3*late
}

// Both outer towers start protected. Fade out instead of a damage spike at 1:30.
export function outerTowerDamageScale(seconds:number){
 return 1-.6*Math.min(1,Math.max(0,(150-seconds)/60))
}

// Preserve the launch purchase and skill ranks across solo and room games.
export const iceEconomy:Economy={...matchmaking,passiveGold:8,passiveIncome:iceIncome,
 rewards:{...matchmaking.rewards!,lastHit:45,minionXP:125,experienceRange:365,tower:150,
  championXP:110,
  // Keep the early ultimate timing. Stretch the last nine level-ups by 20%.
  next:level=>Math.round(matchmaking.rewards!.next(level)*(level>=9?1.2:1)),
  // The first five minions plus five level 3–4 takedowns stay below
  // the 640 XP required to go from 3 to 5, regardless of kill order.
  openingWaves:{xp:[80,95,110],recoverySeconds:20,recoveryXP:60},
  bounties:{
   3:{champion:160,assistPool:80,championXP:40},
   4:{champion:180,assistPool:90,championXP:45},
   5:{champion:200,assistPool:100,championXP:65},
   6:{champion:220,assistPool:110,championXP:80},
   7:{champion:240,assistPool:120,championXP:90},
   8:{champion:260,assistPool:130,championXP:100},
   9:{champion:280,assistPool:140,championXP:110},
  }
 }}
