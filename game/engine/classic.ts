/**
 * `classic` 子对象的惰性袋。
 *
 * 客户端大量读 `unit.classic.*`（Riven 连招、Zed 重施法、Yone 灵魂等）。
 * 统一用 `{ initialized: true }` 初始化，避免每个英雄各写一份 `u.classic ??= ...`。
 */
import type { SimUnit } from './world.ts';

export function classicBag(u: SimUnit): Record<string, unknown> {
  const c = (u.classic ??= { initialized: true });
  return c as unknown as Record<string, unknown>;
}