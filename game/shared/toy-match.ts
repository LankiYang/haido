export const matchLimit=50*60
export const rankBoard=1
export const roomRankBoard=2
export const soloFiveBoard=3
export const modes={
 five:{title:'5V5 单机',size:10,board:soloFiveBoard,best:'best-solo-five'},
 three:{title:'3V3 单机',size:6,board:rankBoard,best:'best'},
 rooms:{title:'5V5 联机',size:10,board:roomRankBoard,best:'best-five'},
} as const
export type Mode=keyof typeof modes
export type RankBoard=(typeof modes)[Mode]['board']
export type BattleResult={
  id:string
  winner:boolean
  participated?:boolean
  verdict?:'nexus'|'towers'|'kills'|'draw'
  killsByTeam?:[number,number]
  towersByTeam?:[number,number]
  hero:string
  kills:number
  assists:number
  deaths:number
  seconds:number
  towers:number
  score:number
}

// One score per finished, fixed-size battle. Team objectives and victory
// matter more than a last hit. A support can score on every assisted kill.
type Scoring=Pick<BattleResult,'winner'|'towers'|'kills'|'assists'|'deaths'>
export function scoreParts(row:Scoring){
  const number=(v:number)=>Number.isSafeInteger(v)&&v>0?Math.min(1000,v):0
  return {victory:row.winner?1200:0,towers:Math.min(6,number(row.towers))*200,
    kills:number(row.kills)*100,assists:number(row.assists)*80,deaths:-number(row.deaths)*25}
}
export function battleScore(row:Scoring){
  return Math.max(0,Object.values(scoreParts(row)).reduce((a,b)=>a+b,0))
}
export type Launch={hero:string,name:string,summoners:[string,string],size:6|10}
export type WorkerInput=
 | {op:'play',loadout:Launch,draws?:number[]}
 | {op:'wire',message:string}
 | {op:'pause',paused:boolean}
 | {op:'ready'}
 | {op:'presented'}
export type WorkerOutput=
 | {op:'wire',message:string}
 | {op:'ended',result:BattleResult}
 | {op:'ready'}
 | {op:'failed',error:string}

