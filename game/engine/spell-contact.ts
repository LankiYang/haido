import type {Point} from '../shared/geometry.ts'
import {segmentCircleFirstHit} from './rules/index.ts'

// 墙面只关心进入或离开边界的时刻。技能判定需要整段扫过的区域，
// 包括近身起手、目标主动走进弹体、折返点及首尾重合的情况。
export function spellContact(from:Point,to:Point,center:Point,radius:number){
  if((from.x-center.x)**2+(from.y-center.y)**2<=radius*radius)return 0
  return segmentCircleFirstHit(from,to,center,radius)
}
