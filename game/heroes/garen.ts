import {gameData} from '../engine/data-source.ts'
import type { Strike } from '../combat/melee.ts'

const data = JSON.parse(gameData('heroes.json'))
const q = data.heroes.Garen.skills[0]
export function decisiveStrike(rank: number): Strike {
  if (!Number.isInteger(rank) || rank < 1 || rank > q.maxRank) throw new RangeError('无效的技能等级')
  function value(name: string): number {
    const v = q.data.DataValues.find((row: {name:string}) => row.name === name)?.byRank[rank-1]
    if (!Number.isFinite(v)) throw new Error('技能数据缺失 ' + name)
    return v
  }
  const ms = (name: string) => Math.round(value(name) * 1000)
  return {
    id: q.spellId, cooldown: Math.round(q.cdByRank[rank-1] * 1000),
    locked: true, windup: Math.round(q.spellCastTime * 1000), lunge: 50,
    cleanseSlow: true, speed: value('MovementSpeedAmount'), speedDuration: ms('MovementSpeedDuration'),
    window: ms('AttackWindow'), flatDamage: value('BaseDamage'),
    attackRatio: value('tADRatio'), silence: ms('SilenceDuration')
  }
}
