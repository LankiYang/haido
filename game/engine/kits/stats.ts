import {heroStats,statsAtLevel} from '../heroes.ts'
import type {Actor} from './context.ts'

export function bonusAD(u:Actor){
  const base=statsAtLevel(heroStats(u.hero!.$hero),u.level??1).damage
  return Math.max(0,(u.damage??0)-base)
}

// 与普通攻击共用确定性暴击进度，回放不依赖 Math.random。
export function rollCritical(u:Actor){
  if(!u.crit||u.crit<=0)return false
  const progress=(u._critProgress??0)+Math.min(1,u.crit)
  const critical=progress>=1-1e-8
  u._critProgress=critical?Math.max(0,progress-1):progress
  return critical
}
export function critMultiplier(u:Actor){
  return (u.critDamageMultiplier??1.75)*(u.hero?.$hero==='Yasuo'?.95:1)
}
