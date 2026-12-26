/**
 * 机器人决策（R55 从 `GameWorld` 抽离）。
 *
 * 机器人行为是**自研取值、没有实机证据**（见 `BOT` 常量注释）。本模块只做决策：
 * 选目标、沿兵线推进、按 Q→W→E→R 放一个技能；移动/普攻仍复用与玩家完全相同的
 * `tickHeroCommon`（留在世界层）。
 *
 * 刻意**不用掷骰子**：世界模拟里任何随机数都会打破 `test/symmetry.check.ts` /
 * `test/dmgdiff.check.ts` 的镜像不变量。
 */
import { ALLY_TARGET_SLOTS } from '../cast.ts';
import { rankCap } from './progression.ts';
import {siege} from '../toy/lane.ts'
import {liveSpell as spellSpec} from '../live-spells.ts'
import type { SimUnit } from '../world.ts';

/**
 * 机器人行为的参数 —— **自研取值，没有任何实机证据**。
 *
 * 真实机器人的行为无从观察，下面这些数字是移植方自选的，不是还原。
 * 唯一有证据的部分是它**复用**的两套既有机制：兵线路径点（`laneWaypoints` + `_wp`/`_goal`，
 * 与小兵同一套）与索敌/追击（`nearestEnemy` + `target`/`dest`，与玩家英雄同一套）。
 */
export const BOT = {
  /** 决策间隔（秒）：每隔这么久重选一次目标并考虑放技能 */
  decideInterval: 0.35,
  /** 普通房索敌半径（地图单位），冰桥按双方射程和血量决定追击距离 */
  heroEngageRange: 700,
  /** 打小兵/建筑的额外余量：进入「自身射程 + 双方身位 + 这个余量」就锁目标 */
  reachMargin: 60,
};

export interface BotHost {
  readonly time:number;
  readonly units: readonly SimUnit[];
  distFrozen(a: { id:number; x: number; y: number }, b: { id:number; x: number; y: number }): number;
  posFrozen(u: { id: number; x: number; y: number }): { x: number; y: number };
  targetable(u: SimUnit): boolean;
  nearestEnemy(u: SimUnit, range: number): SimUnit | null;
  nextWaypoint(u: SimUnit): { x: number; y: number } | null;
  cast(peerId: number, slot: number, x: number, y: number, targetId: number): void;
  syncSkillPoints(u: SimUnit): void;
  readonly openingDraft?: boolean;
}

/**
 * 一次决策，三件事按优先级：
 *   1. 选目标（敌方英雄优先，其次射程附近的敌方小兵/建筑），有目标就再考虑放技能；
 *   2. 没目标 → 沿兵线路径点推进（**复用与小兵同一套** `laneWaypoints` + `_wp`/`_goal`）；
 *   3. 技能每轮最多放一个。
 *
 * 冰桥单独处理集火、清线、撤退和攻塔，普通房仍使用基础决策。
 */
export function botDecide(host: BotHost, u: SimUnit): void {
  // Stay at spawn while a returning player still has a private draft.
  // Permanent bots resolve their hand automatically in the draft system.
  // The opening hand also holds every bot: the human cannot leave until
  // that first card is confirmed, and a 4v5 start snowballs into 7–8.
  if(u._ice&&(u.augmentSpawnWindow||host.openingDraft)){
    u.target=null;
    u.dest=null;
    delete u._attackPath;
    u.order='hold';
    return;
  }
  // 接管玩家时清掉旧的 A 地板指令，避免逐帧重新索敌覆盖撤退。
  if (u._ice && u._attackPath) delete u._attackPath;
  const plan = u._ice ? siege(host, u) : undefined;
  const heal = u.summoners?.indexOf('heal') ?? -1;
  const canHeal = heal >= 0 && u.hp < .35 * u.maxHp && !(u.skills?.[4+heal] ?? 0);
  if (plan && 'move' in plan) {
    if (canHeal && plan.threat) host.cast(u.netPeerId ?? -1,4+heal,u.x,u.y,u.id);
    else if(plan.threat && !u.attackWindup) botCast(host,u,plan.threat,true);
    u.target=null;
    u.dest=plan.move;
    u.order='move';
    return;
  }
  const foe = u._ice ? plan?.attack : botPickTarget(host, u);
  if (foe) {
    if (u.target?.$unit !== foe.id) u.target = { $unit: foe.id };
    // R37：先写追击指令再施法。位移期间 `tickHeroCommon` 不会走到索敌分支，
    // 不提前写的话 `order` 会停在上一帧的值（实测 `bots.check` 的 attackMove 断言被这条弄红）。
    const p = host.posFrozen(foe);
    u.dest = { x: p.x, y: p.y };
    u.order = 'attackMove';
    if (canHeal) {
      host.cast(u.netPeerId ?? -1, 4+heal, u.x, u.y, u.id);
    } else if (!u._ice || foe.stage == null) botCast(host, u, foe,plan?.noDive);
    return;
  }
  u.target = null;
  const wp = host.nextWaypoint(u);
  if (wp) {
    u.dest = wp;
    u.order = 'move';
  }
}

/** 敌方英雄优先（半径 `BOT.heroEngageRange`），没有就退回最近的敌方小兵/建筑 */
function botPickTarget(host: BotHost, u: SimUnit): SimUnit | null {
  let best: SimUnit | null = null;
  let bestD = BOT.heroEngageRange;
  let bestTie = Infinity;
  for (const t of host.units) {
    if (!t.alive || t.team === u.team || t.kind !== 'hero' || t.teemoStealth || !host.targetable(t)) continue;
    const d = host.distFrozen(u, t);
    const tie = u.team === 0 ? t.x : -t.x;
    if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && tie < bestTie)) {
      bestD = d;
      bestTie = tie;
      best = t;
    }
  }
  return best ?? host.nearestEnemy(u, (u.range ?? 0) + u.radius + BOT.reachMargin);
}

/**
 * 放一个技能：固定顺序 Q → W → E → R（`slot` 0..3），一个决策周期最多放一个
 * （免得冷却一好就四个技能齐喷）。
 *
 * 射程一律用 `spec.castRangeByRank` —— 那就是客户端口径的值；取不到数
 * （`self` / `selfAoe` 这类没有射程概念的形状，或该技能没抽到数）就退回自身普攻射程当门限，
 * **不猜**。落点同时给坐标和目标 id，`planCast` 按 `spec.shape` 各取所需。
 */
function botCast(host: BotHost, u: SimUnit, foe: SimUnit, noDive=false): void {
  const heroId = u.hero?.$hero ?? '';
  let dist: number | undefined;
  // 冰桥清兵保留大招，避免对兵线浪费全图技能。
  const slots = u._ice && foe.kind === 'minion' ? 3 : 4;
  for (let slot = 0; slot < slots; slot++) {
    if (u.spellRanks?.[slot] === 0 || (u.skills?.[slot] ?? 0) > 0) continue;
    if ((heroId==='Vayne'&&slot===1)||(heroId==='Teemo'&&slot===2)) continue;
    if (heroId==='Yuumi'&&slot===1&&u.yuumiAttachedTo!=null) continue;
    if (heroId==='Ashe' && slot===0 && (u.asheFocus??0)<4) continue;
    if (heroId==='MasterYi' && slot===1 && (noDive || u.hp>.45*u.maxHp)) continue;
    const spec = spellSpec(heroId, slot);
    if (!spec || spec.tags.includes('Trait_PassiveSlot') ||
        (heroId === 'Karthus' && slot === 2 && u.karthusDefile) ||
        (heroId === 'Jinx' && slot === 0 && u.jinxRockets)) continue;
    // Counter-poke from outside turret range without turning a retreat
    // into a leap, blink, untargetable strike or ally relocation.
    const allySlot = ALLY_TARGET_SLOTS.some(([id, i]) => id === heroId && i === slot);
    if (noDive && (allySlot || spec.tags.some(t => /MoveBlock|Dash|Teleport|Blink/.test(t)))) continue;
    const rank = Math.max(1, u.spellRanks?.[slot] ?? 1);
    const cost = spec.manaByRank?.[rank - 1] ?? 0;
    if (cost > 0 && !u.noMana && (u.mp ?? 0) < cost) continue;
    const raw = spec.castRangeByRank?.[rank - 1] ?? spec.castRangeByRank?.[0];
    const range = typeof raw === 'number' && raw > 0 ? raw : u.range ?? 0;
    if (allySlot &&
        !(heroId === 'TahmKench' && foe.tahmTasteTeam === u.team && (foe.tahmTasteStacks ?? 0) >= 3)) {
      let ally: SimUnit | undefined;
      for (const t of host.units) {
        if (t === u || t.kind !== 'hero' || t.team !== u.team || !t.alive || t.teemoStealth) continue;
        if (ally && t.hp / t.maxHp >= ally.hp / ally.maxHp) continue;
        if (heroId === 'TahmKench' && t.hp >= .3 * t.maxHp) continue;
        if (!host.targetable(t) || host.distFrozen(u, t) > range) continue;
        if (heroId === 'Galio' && host.distFrozen(t, foe) > (spec.radiusByRank?.[rank - 1] ?? 68)) continue;
        ally = t;
      }
      if (!ally) continue;
      host.cast(u.netPeerId ?? -1, slot, ally.x, ally.y, ally.id);
      return;
    }
    dist ??= host.distFrozen(u, foe);
    if (dist > range) continue;
    host.cast(u.netPeerId ?? -1, slot, foe.x, foe.y, foe.id);
    return;
  }
}

/** 匹配逐级分配，避免直升和逐次升级得出不同技能等级。自定义延续原优先级。 */
export function autoLevelBotSkills(host: BotHost, u: SimUnit): void {
  const level = u.level ?? 1;
  const initialR = u._startingUltimate ?? 1;
  const ranks = [1, 1, 1, initialR];
  const cat=u.hero?.$hero==='Yuumi'
  for (let at = cat&&initialR===0?3:4; at <= level; at++) {
    for (const slot of [3, 0, 1, 2]) {
      const max = initialR === 0 ? rankCap({level:at,hero:u.hero}, slot) : slot === 3 ? rankCap(u, slot) : cat&&slot===0?6:5;
      if (ranks[slot]! >= max) continue;
      ranks[slot] = ranks[slot]! + 1;
      break;
    }
  }
  u.spellRanks = ranks;
  host.syncSkillPoints(u);
}
