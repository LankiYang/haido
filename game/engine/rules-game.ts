/**
 * 规则层视图（R77 从 `world.ts` 抽离）。
 *
 * `rulesGameOf` 只读 `time` / `units` / `zones` 与地图比例，用结构类型接收，
 * 不依赖 `GameWorld`，避免与世界模块循环引用。
 */
import type { RulesGame, RulesZone } from './rules/index.ts';
import { nativeToMap } from './spells.ts';
/**
 * 规则层要的 `RulesGame` 视图 —— 只喂 `G1`/`L1`/`Nu` 真正读到的三项。
 *
 * `mapConfig.scale` 必须是**真值 4.742809854137102**（`heroes.json` 的 `meta.units.mapScale`，
 * 与 `nativeToMap()` 互为倒数）：`G1` 的 `ARAM_ShadowRunner.MSAmount` 要过 `vr = scaleToUnits`
 * 把 native 换算成逻辑单位，喂错比例（缺省 fallback 是 2）会让该牌凭空多 2.37 倍。
 * `stage` 在英雄上恒 undefined ⇒ `canHit` 走非 mapConfig 分支，与本视图无关（已核对）。
 *
 * 每次调用新建：`units` 是实时数组、`time` 每 tick 变，缓存就等于冻结状态。
 */
export function rulesGameOf(world: { readonly time: number; readonly units: unknown[]; readonly zones: unknown[] }): RulesGame {
  return {
    time: world.time,
    units: world.units as unknown as RulesGame['units'],
    mapConfig: { scale: 1 / nativeToMap() },
    // R23-B 接线②：**唯一承重的一处 zones 接线**。
    // 少了这一行，`resolveWallCollision` / `resolveRealmClamp` 永远看不到任何区域
    // （它们读 `game.zones`），墙与死域就是「函数对、路不通」。
    zones: world.zones as unknown as RulesZone[],
  };
}
