import type { DamageType } from '../combat/damage.ts'
import type { Point } from './geometry.ts'
export type Order =
  | {type:'move', to:Point}
  | {type:'attack', target:number}
  | {type:'stop'}
export type Command = {actor:number} & (Order | {type:'cast', slot:string, aim?:Point})
export type FrameEvent =
  | {type:'rejected', actor:number, reason:string}
  | {type:'cast', actor:number, slot:string}
  | {type:'launch', actor:number, id:number, dir:Point}
  | {type:'hit', actor:number, target:number, damage:number, raw:number, absorbed:number, immune:boolean, damageType:DamageType, skill?:string}
  | {type:'death', target:number, actor:number}
  | {type:'draw'}
  | {type:'victory', team:number}
