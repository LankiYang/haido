/**
 * sim/rules —— 从客户端主包逐字移植的规则层
 *
 * 这一层是**唯一**从《海克斯大乱斗》客户端 `game-20261017.js` 里拿到的可复用战斗规则：
 * 位移积分、技能公式求值、施法射程、可选中判定、碰撞/线段几何。
 *
 * ⚠ 客户端**不含**伤害结算、小兵 AI、刷兵、防御塔逻辑、胜负判定 —— 这些必须自己写。
 * 详见 `README.md` 的「未能还原的部分」。
 *
 * @example
 * ```ts
 * import { walkStep, canHit, castRange, castRangeBase, rangeMultiplier, evalSpellCalculation } from './rules/index.ts';
 *
 * const deps = { heroes: heroSpellTables, augments: augmentCatalog };
 * walkStep(game, unit, clickPoint, dt, deps);                    // 一步位移
 * const inRange = dist(unit, target) <=
 *   castRange(game, unit, 0, target, castRangeBase(unit, 0, deps), rangeMultiplier(game));
 * ```
 */

export type {
  AugmentEntry,
  DataValue,
  FormulaPart,
  HeroSpellTable,
  MapConfig,
  Navigation,
  RulesDeps,
  RulesGame,
  RulesUnit,
  RulesZone,
  SpellCalculation,
  SpellResource,
  Vec,
} from './deps.ts';
export { EMPTY_DEPS } from './deps.ts';

export {
  clamp,
  dist,
  realmId,
  resolveRealmClamp,
  resolveWallCollision,
  sameRealm,
  scaleToMeters,
  scaleToUnits,
  segmentCircleFirstHit,
} from './geometry.ts';

export {
  bonusAttackSpeed,
  bonusDamageAboveBaseline,
  charLevelPart,
  classic,
  dataValue,
  effectAmount,
  evalSpellCalculation,
  nativeStat,
  passiveDataValue,
  spellCooldown,
  spellData,
  spellManaCost,
  spellRank,
  supportState,
} from './formula.ts';

export {
  NATIVE_HEROES,
  SELF_RADIUS_SPELLS,
  TEEMO_LIKE_HEROES,
  canHit,
  castRange,
  castRangeBase,
  enemies,
  enemyCombatUnits,
  heroOverrideCastRange,
  isAlive,
  nearbyEnemyHeroes,
  rangeMultiplier,
  tristanaBonusRange,
} from './targeting.ts';

export {
  applyWallSlowFactor,
  augmentValue,
  augmentValueRaw,
  hasAugment,
  heroExtraMoveSpeed,
  isPolymorphed,
  movementSpeedDelta,
  polymorphSlow,
  slowResistMultiplier,
  supportMoveMultiplier,
  walkStep,
  wallSlowFactor,
} from './movement.ts';