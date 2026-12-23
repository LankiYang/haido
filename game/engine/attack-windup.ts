/**
 * 普攻**起手延迟**（秒）—— 源站 `attackStart` → 出手（`launch`）的间隔。
 *
 * 口径（R27 实机取证，30 Hz 帧栅格，全部取值都是 1/30 s 的整数倍）：
 *   - 近战：`attackStart` → `launch` → 同一时刻的 `hit`；伤害在 **hit 那一帧**结算。
 *   - 远程：`attackStart` → `launch`（弹道才出膛）→ 飞行 → `hit`。
 *     ⇒ 本表取 **launch 延迟**；弹道飞行时间由 `fireProjectile()` 的弹速另行模拟。
 *   - 非英雄单位（小兵 / 建筑）：实测 0。
 *
 * 取证方法：把源站抓帧里 `game.combatEvents` **按 `id` 去重**（它是滚动窗口，同一事件会
 * 在多帧重复出现），再按 `source` 串起 `attackStart → launch → hit`；事件自带的 `time`
 * 字段是权威时刻，不能用抓帧的 `game.time` 代替。
 *
 * 稳定性：延迟**不随出手周期变化**（按 period 分组后各档中位数一致，例如 MasterYi 在
 * period 0.404–0.796 全部是 0.133），所以是每英雄一个常量。抖动 ±1–2 帧是采样对齐，
 * 取众数。样本分散到无法取众数的英雄（只有 Chogath：0.167/0.200/0.267/0.300 各占 1/4）
 * 与 n<3 的英雄**不进表**，走 `FALLBACK_FRAMES`，缺口记在 GAP-INDEX。
 *
 * ⚠ `FALLBACK_FRAMES` 是**外推**，不是实测：取已实测英雄延迟的中位数 0.2 s（6 帧）。
 */

/** 实测起手延迟，单位 = 1/30 s 的帧数。 */
export const ATTACK_WINDUP_FRAMES: Record<string, number> = {
  MasterYi: 4, // 0.133，n=287
  Akali: 5, // 0.167，n=46（众数占比 61%）
  Fiora: 4, // 0.133，n=26
  Garen: 6, // 0.200，n=24（24/24）
  Lux: 5, // 0.167，n=21（launch 19/21；hit 另算飞行）
  Zed: 6, // 0.200，n=18
  Ashe: 7, // 0.233，n=10（launch 众数 5/10，另 4 次 0.300——双峰，取中位）
  Camille: 6, // 0.200，n=52（无 launch 事件，取 hit）
  Tryndamere: 5, // 0.167，n=8
  XinZhao: 0, // 0.000，n=5
  JarvanIV: 5, // 0.167，n=4
  Alistar: 11, // 0.367，n=4（launch 4/4；hit 0.400–0.767 是飞行+抖动，不取）
  Aatrox: 8, // 0.267，n=3
  Yone: 7, // 0.233，n=3
  MonkeyKing: 6, // 0.200，n=3
  LeeSin: 0, // 0.000，n=3
  Malphite: 0, // 0.000，n=3
  Vayne: 0, // launch 0.000，n=4（hit 0.267 是飞行）
};

/** 未实测英雄的兜底：实测中位数 0.2 s（6 帧）。**外推**，见文件头。 */
export const FALLBACK_FRAMES = 6;

/** 一个源站帧 = 1/30 s（实测采样率；延迟取值全部落在该栅格上）。 */
export const FRAME_SEC = 1 / 30;

/**
 * 该英雄的普攻起手延迟（秒）。
 *
 * `hero` 为空 ⇒ 非英雄单位（小兵 / 建筑）⇒ 0（实测）。
 */
export function attackWindup(hero: string | undefined | null): number {
  if (!hero) return 0;
  const frames = ATTACK_WINDUP_FRAMES[hero];
  return (frames === undefined ? FALLBACK_FRAMES : frames) * FRAME_SEC;
}

/** 该延迟是否为外推值（未实测）。供自测与文档核对用。 */
export function isWindupMeasured(hero: string | undefined | null): boolean {
  return !!hero && ATTACK_WINDUP_FRAMES[hero] !== undefined;
}