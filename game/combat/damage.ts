import type { Fighter } from './melee.ts'
import type { Effect } from './effects.ts'

export type DamageType='physical'|'magic'|'true'
export type Impact = {
  actor:number, target:Fighter, skill?:string, damage:number,
  damageType:DamageType, effects?:readonly Effect[]
}

function multiplier(resist:number) {
  return resist>=0 ? 100/(100+resist) : 2-100/(100-resist)
}

// 调用方已经确认命中。此处不再检查攻击者是否存活。
export function resolveDamage(now:number, hit:Impact) {
  const {target,damage:raw,damageType}=hit
  if (!Number.isFinite(raw) || raw<0) throw new RangeError('伤害数值无效')
  if (target.hp<=0) return
  const immune=target.effects.until('immune')>now
  const resist=damageType==='physical' ? target.stats.armor : damageType==='magic' ? target.stats.magicResist : 0
  const adjusted=immune ? 0 : raw*multiplier(resist??0)
  const remaining=target.effects.absorb(now,adjusted)
  const damage=Math.min(target.hp,remaining)
  target.hp-=damage
  if (!target.hp) target.onDeath()
  else if (!immune) {
    for (const effect of hit.effects??[]) {
      target.applyEffect(now,hit.actor,hit.skill??'attack',effect)
    }
  }
  return {damage,raw,damageType,immune,absorbed:adjusted-remaining,killed:target.hp===0}
}
