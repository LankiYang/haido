import type { SimUnit } from '../world.ts';

export const MINION_SLOT_SPACING = 32;
const CONT_CASTER_RANGE = 92;
const COUNTER_BATTERY_RANGE = 230;
const FRONTLINE_HITS: Record<MinionKind, number> = {
  continuous: 16, continuousCaster: 12,
  melee: 5, caster: 4, cannon: 3,
};
const SIEGE_HITS = 5;

/**
 * 连续房小兵**单发基础伤害**实测表：`[刷兵波次, 对「护甲 30」目标的最终伤害]`。
 *
 * 口径：`tmp-deploy` 里 23 个连续房抓帧文件，取 `floaters` 中 source=minion / target=hero
 * 的记录按 `floater.id` 去重（n=392），并用全量 state 建 id→armor 映射 —— 392 条样本的
 * 目标**全部**是护甲 30，因此最终伤害可以直接换成基础伤害：`base = final × 1.30`
 * （`flushDamage()` 的口径是 `× 100/(100+armor)`）。
 *
 * 实测点（final）：w2-3:5、w8,11:6、w12:7、w19:8、w59:15、w62:16、w66-69:17、
 * w77-79:19、w88:21。同一 wave 内多次命中取值唯一，说明伤害只跟波次走、不跟目标走。
 *
 * ⚠ 表里存的是**换算后的 base**（final×1.3）；波次之间线性插值 **[推断]** ——
 *   实测只给到整数最终伤害，真实曲线在整数取整栅格内不可唯一反解。
 *   已验证：本表插值 + 四舍五入能复现全部 13 个实测波次的最终伤害。
 * ⚠ w76 有 3 条 final=16 的样本（其余 8 条 19），成因未查明，未纳入表 —— 见 README §4.30.8。
 */
const CONT_MINION_HIT: [wave: number, baseDamage: number][] = [
  [1, 6.5],   // w2-3 实测 5
  [11, 7.8],  // w8 / w11 实测 6
  [12, 9.1],  // w12 实测 7
  [19, 10.4], // w19 实测 8
  [59, 19.5], // w59 实测 15
  [62, 20.8], // w62 实测 16
  [69, 22.1], // w66-69 实测 17
  [79, 24.7], // w77-79 实测 19
  [88, 27.3], // w88 实测 21
];

/** 连续房小兵基础伤害：按实测表线性插值，两端夹取（见表上注释）。导出供 `test/contmin.check.ts` 对表 */
export function contMinionDamage(wave: number): number {
  const t = CONT_MINION_HIT;
  if (wave <= t[0]![0]) return t[0]![1];
  for (let i = 1; i < t.length; i++) {
    if (wave <= t[i]![0]) {
      const [w0, d0] = t[i - 1]!;
      const [w1, d1] = t[i]!;
      return d0 + ((d1 - d0) * (wave - w0)) / (w1 - w0);
    }
  }
  return t[t.length - 1]![1];
}
/**
 * 连续房小兵的攻击距离。
 *
 * 我们的近战判定是 `dist <= range + 自身半径 + 目标半径`（见 `tickMinion`），
 * 而源站实测的**站立中心距**与小兵体型无关：小兵×小兵 30.3（n=9124 帧，5 分位 30.3）、
 * 小兵命中英雄 30.8~40.2（n=81）。取 30 反推：`30 - 12 - 12 = 6`；
 * 取 6 后对英雄的中心距是 `6+12+21 = 39`，落在实测 30.8~40.2 内。
 */
const CONT_MINION_RANGE = 6;
/** 连续房小兵的仇恨半径（**推断**：源站未测得；取 60，需 ≥ 攻击距离且远小于自定义房上限 120） */
const CONT_MINION_AGGRO = 60;

export type MinionKind = 'melee' | 'caster' | 'cannon' | 'continuous' | 'continuousCaster';

// 兵线互殴按本波兵种的血量成长，保证后期节奏稳定。以出生时的己方数值定伤，
// 不按被击者剩余血量或当前波次重算，玩家造成的伤害和跨波优势都会保留。
export function minionStats(kind: MinionKind, waveNo: number) {
  const caster = kind === 'caster' || kind === 'continuousCaster';
  const continuous = kind === 'continuous' || kind === 'continuousCaster';
  const frontHp = continuous ? 300 + waveNo * 12 : 300 + waveNo * 22;
  const spec =
    continuous
      ? {
          hp: frontHp,
          damage: contMinionDamage(waveNo),
          range: caster ? CONT_CASTER_RANGE : CONT_MINION_RANGE,
          radius: 12,
          period: 1,
          speed: 68,
        }
      : {
          melee: { hp: frontHp, damage: 22 + waveNo, range: 20, radius: 14, period: 1.2, speed: 60 },
          caster: { hp: 210 + waveNo * 16, damage: 28 + waveNo, range: 58, radius: 13, period: 1.5, speed: 60 },
          cannon: { hp: 900 + waveNo * 80, damage: 48 + waveNo * 2, range: 92, radius: 18, period: 1.5, speed: 55 },
        }[kind];
  const siege = kind === 'cannon';
  return {
    ...spec, caster, continuous,
    aggro: kind === 'continuous' ? CONT_MINION_AGGRO : undefined,
    laneDamage: Math.ceil(frontHp / FRONTLINE_HITS[kind]),
    siegeDamage: siege ? Math.ceil(spec.hp / SIEGE_HITS) : undefined,
  };
}

// 炮车可以越过前排对轰，防止两侧后排倒下后才开始单挑。
// 额外射程和对炮伤害仅适用于炮车互相攻击。
export function counterBattery(source: SimUnit, target: SimUnit): boolean {
  return source._siegeDamage !== undefined && target._siegeDamage !== undefined;
}

export function minionReach(source: SimUnit, target: SimUnit): number {
  const range = counterBattery(source, target) ? COUNTER_BATTERY_RANGE : source.range ?? 0;
  return range + source.radius + target.radius;
}

export function minionDamage(source: SimUnit, target: SimUnit, base: number): number {
  if (source.kind !== 'minion' || target.kind !== 'minion') return base;
  return (counterBattery(source, target) ? source._siegeDamage : source._laneDamage) ?? base;
}
