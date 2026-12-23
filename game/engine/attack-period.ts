import {relentlessSpeed} from './kits/jax.ts'
import {growthFactor} from './official-stats.ts'
import type {SimUnit} from './world.ts'

// 首批英雄按基础攻速 + 收益倍率 × 额外攻速计算。旧模板仍保留线性成长与原有上限行为。
const ATTACK_SPEED_CAP = 3

/** 返回两次普攻起手之间的秒数。技能攻速单独传入，避免污染装备属性。 */
export function attackPeriod(u:SimUnit,skillBonus=0):number{
  const base=u.baseAttackSpeed||.625
  const ratio=u.attackSpeedRatio??base
  const legacy=u.attackSpeedRatio==null
  // 死亡后只保留装备攻速。等级、强化、连击层数与临时增益都要等复活后重新计算。
  let bonus=u.itemAttackSpeed??0
  if(u.alive){
    const level=u.level??1
    const growth=legacy?Math.max(0,level-1):growthFactor(level)
    bonus+=relentlessSpeed(u)+(u.augmentAttackSpeed??0)+skillBonus+(u.attackSpeedGrowth??0)*growth/100
  }
  const speed=base+ratio*bonus
  return 1/(legacy?speed:Math.min(ATTACK_SPEED_CAP,speed))
}
