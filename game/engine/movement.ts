/**
 * R37：数据驱动的位移层（self movement）。
 *
 * 这一层只回答「这个槽位施法时，施法者本人要不要移动、是突进还是闪现」，
 * 不回答伤害/控制怎么结算（那仍由 `cast.ts` 的 `CastHit` 负责）。
 *
 * 为什么单独抽一层：R36 只把「弹道怎么飞」数据化了，技能仍然只结算命中；
 * 51×4 个槽里有 48 个带位移类标签，`world.ts` 的 `unit.dash` 却从未被写过
 * ⇒ Ahri R / Ezreal E / Jax Q / Trynd E 这类技能全部原地施法。
 *
 * 判据只用 `heroes.json` 已经提取出来的结构化字段（`spellTags` + `shape`），
 * 不按英雄写运行时分支。少数「同一标签、不同语义」的槽位放进 `MOVEMENT_EXCEPTIONS`，
 * 每条都带理由，并由 `tools/audit-movement.ts` 强制审计。
 */

import type { SpellShape } from './cast-api.ts';

export type MovementMode = 'none' | 'dash' | 'blink';

/** 审计口径：只要带这四个标签之一，就必须有明确的移动分类或例外理由 */
export const MOVEMENT_TAGS = [
  'Trait_PlayerSelectedDashDirection',
  'PositiveEffect_Teleport',
  'PositiveEffect_MoveBlock',
  'Trait_KnockBack',
] as const;

export interface MovementDecision {
  mode: MovementMode;
  /** 位移的目标来源：`aim` = 夹取后的落点；`unit` = `targetId` 指向的单位 */
  destination: 'aim' | 'unit' | null;
  /** 首选速度（地图单位/秒）；0 = 数据没有可用速度，由 world 用 1200 native/s 兜底 */
  speed: number;
  /** 客户端认得的 dash kind（目前只用于 `yasuoE` / `settR` 的专属表现） */
  clientKind: string | null;
  /** 审计用：为什么这样判 */
  reason: string;
}

export interface MovementInput {
  heroId: string;
  slot: number;
  shape: SpellShape;
  tags: readonly string[];
  /** `spec.missileSpeed`（地图单位/秒）；null/0/哨兵值都按「无速度」处理 */
  speed: number | null;
}

const dash = (destination: 'aim' | 'unit', speed: number | null, reason: string, clientKind: string | null = null): MovementDecision => ({
  mode: 'dash',
  destination,
  speed: typeof speed === 'number' && Number.isFinite(speed) && speed > 0 ? speed : 0,
  clientKind,
  reason,
});

const blink = (destination: 'aim' | 'unit', reason: string, clientKind: string | null = null): MovementDecision => ({
  mode: 'blink',
  destination,
  speed: 0,
  clientKind,
  reason,
});

const none = (reason: string): MovementDecision => ({
  mode: 'none',
  destination: null,
  speed: 0,
  clientKind: null,
  reason,
});

/**
 * 「标签相同、语义不同」的槽位。
 *
 * 每一条都必须是**可核对的语义理由**，不是「先这样」：
 *  - 放影子 / 掷镖 / 钩索一段：本体在第一段不动；
 *  - 附身 / 全队传送 / 回到过去 / 不可选中：不是普通 dash；
 *  - Riven Q：数据里的 275 是 AoE 半径，不是前冲距离；
 *  - Yone E：需要二段返回，先不做，避免把英雄留在原地；
 *  - Sett R / Camille R：位移到目标，但目标携带/竞技场另轮；
 *  - Yasuo E / Sett R 的 kind 是客户端**明确读**的两个值（R37 证据）。
 */
const MOVEMENT_EXCEPTIONS: Record<string, MovementDecision> = {
  'Zed:1': none('W 是放影子：本体不位移，二段换位另轮'),
  'Yuumi:1': none('W 是附身，不是 dash'),
  'Ryze:3': none('R 是全队传送，不是单人位移'),
  'Ekko:3': none('R 是回到过去位置，需要历史快照'),
  'MasterYi:0': blink('unit', 'Q 闪现到目标；不可选中窗口由 world 写 yiUntargetableUntil'),
  'Camille:2': none('E 一段是钩索，本体不动；二段突进另轮'),
  'Akali:2': none('E 一段掷镖，本体不动；二段突进另轮'),
  'Riven:0': none('Q 每段只有很小的前冲；数据里的 275 是 AoE 半径，不能当位移距离'),
  'MonkeyKing:1': none('W 是放分身，本体不位移'),
  'Yone:2': none('E 需要二段返回；只做去程会把英雄留在原地'),
  'Alistar:1': none('W 只击退目标，本体不动（目标位移另轮）'),
  'LeeSin:3': none('R 只击退目标，本体不动（目标位移另轮）'),
  'Singed:2': none('E 只把目标抛回，本体不动（目标位移另轮）'),
  'Tristana:3': none('R 只击退目标，本体不动（目标位移另轮）'),
  'Vayne:2': none('E 只击退目标，本体不动（目标位移另轮）'),
  'XinZhao:3': none('R 只击退目标，本体不动（目标位移另轮）'),
  'Ezreal:2': blink('aim', 'E 是 Teleport + 玩家选向：闪现到落点'),
  'Zed:3': blink('unit', 'R 传送到目标身后：先按目标点闪现，身后偏移另轮'),
  'Sett:3': dash('unit', 780, 'R 突进到目标；目标被携带另轮', 'settR'),
  'Camille:3': dash('unit', null, 'R 跃向目标；竞技场另轮'),
  'Yasuo:2': dash('unit', null, 'E 突进到目标；客户端 dash kind=yasuoE', 'yasuoE'),
};

/** 供审计/测试遍历的例外键 */
export function movementExceptionKeys(): string[] {
  return Object.keys(MOVEMENT_EXCEPTIONS).sort();
}

/**
 * 纯函数：从技能规格判断施法者本人是否移动。
 *
 * 优先级与证据：
 *  1. 显式例外表（语义不同，必须逐条写理由）。
 *  2. `Trait_PlayerSelectedDashDirection`：源站数据里语义最明确的「玩家选向突进」，
 *     18 个槽位全部是这个含义（Zed W 除外，已在例外表）。
 *  3. `PositiveEffect_Teleport`：闪现/传送；只认点/单位目标，复杂形态在例外表。
 *  4. `PositiveEffect_MoveBlock`：施法期间锁移动；**不等于**本人位移。
 *     - 带 `Trait_KnockBack` 且不是玩家选向 ⇒ 目标是击退对象，本人不动；
 *     - `unit` 形状 ⇒ 跃向目标（Jax Q / Darius R / Irelia Q …）；
 *     - `location/area` ⇒ 突进到落点（Kaisa R / Riven E …）。
 *  5. 其余 `none`。
 */
export function resolveMovement(input: MovementInput): MovementDecision {
  const key = `${input.heroId}:${input.slot}`;
  const ex = MOVEMENT_EXCEPTIONS[key];
  if (ex) return { ...ex };

  const has = (tag: string): boolean => input.tags.includes(tag);
  const isPoint = input.shape === 'location' || input.shape === 'area';

  if (has('Trait_PlayerSelectedDashDirection')) {
    if (isPoint) return dash('aim', input.speed, '玩家选向 + 点/区域 ⇒ 突进到落点');
    if (input.shape === 'unit') return dash('unit', input.speed, '玩家选向 + 单位目标 ⇒ 突进到目标');
    return none('玩家选向但形状不是点/单位目标，未定义位移');
  }

  if (has('PositiveEffect_Teleport')) {
    if (isPoint) return blink('aim', 'Teleport + 点/区域 ⇒ 闪现到落点');
    if (input.shape === 'unit') return blink('unit', 'Teleport + 单位目标 ⇒ 闪现到目标');
    return none('Teleport 但形状不是点/单位目标，未定义位移');
  }

  if (has('PositiveEffect_MoveBlock')) {
    if (has('Trait_KnockBack')) {
      return none('MoveBlock + KnockBack：位移作用于目标，本人不动（目标位移另轮）');
    }
    if (input.shape === 'unit') return dash('unit', input.speed, 'MoveBlock + 单位目标 ⇒ 跃向目标');
    if (isPoint) return dash('aim', input.speed, 'MoveBlock + 点/区域 ⇒ 突进到落点');
    return none('MoveBlock 但不是点/单位目标，未定义位移');
  }

  if (has('Trait_KnockBack')) {
    return none('只有 KnockBack：位移作用于目标，本人不动（目标位移另轮）');
  }

  return none('没有位移类标签');
}