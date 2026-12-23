/**
 * 施法动画与多相位队列（R68 从 `GameWorld` 抽离）。
 *
 * - `ANIM_PHASES`：多相位施法表（取值来自原站抓帧，见下方注释）；
 * - `applyCastAnimation`：施法开始时写 `animation` / `animUntil` 并入队后续相位；
 * - `tickAnimationPhases`：每 tick 推进到期相位，死亡单位整队丢弃。
 *
 * 只读写宿主给的单位与队列，不依赖 `GameWorld`。
 */
import type { SimUnit } from '../world.ts';
import {spearTravel,thrustRecovery,whirlRecovery} from '../../shared/skill-pose.ts'

/**
 * 多相位施法动画。
 *
 * 客户端把 `unit.animation` **当片段名逐字播放**（`bundle`：`p.animUntil > e.time ? p.animation : …`），
 * 所以同一段施法里如果源站换过动作名，必须由服务端逐个下发；只发一个槽位名，后半段演不出来。
 *
 * 取值全部来自原站抓帧里 `animUntil - time`（切换那一刻的剩余窗口，单位秒）：
 *   Galio W : `w` 0.267 → **+2.000 s** 时 `w2` 0.400
 *   Galio E : `e-windup` 0.167 → `e` 0.500（紧随，间隔 0.167）
 *   Galio R : `r-channel` 1.217 → `r-flight` 1.500 → `r-land` 0.600
 * 各相位在 `animUntil` 到期前后的切换是「源站换名」，不是客户端插值。
 *
 * ⚠ 只收**有实测**的这三条链。其余英雄的多相位（Camille `q2`、Tryndamere/MonkeyKing `crit`、
 *   Galio `e-hit`）证据不足或依赖我方没有的系统（暴击），记 GAP-INDEX，不在这里猜。
 */
export const ANIM_PHASES: Record<string, Array<{ anim: string; at: number; dur: number }>> = {
  'Galio.1': [
    { anim: 'w', at: 0, dur: 0.267 },
    { anim: 'w2', at: 2.0, dur: 0.4 },
  ],
  'Galio.2': [
    { anim: 'e-windup', at: 0, dur: 0.167 },
    { anim: 'e', at: 0.167, dur: 0.5 },
  ],
  'Galio.3': [
    { anim: 'r-channel', at: 0, dur: 1.217 },
    { anim: 'r-flight', at: 1.217, dur: 1.5 },
    { anim: 'r-land', at: 2.717, dur: 0.6 },
  ],
};

export type AnimPhase = { anim: string; at: number; dur: number };

export interface AnimationHost {
  readonly time: number;
  readonly phaseQueue: Map<number, AnimPhase[]>;
  unit(id: number): SimUnit | undefined;
}

/**
 * R60：施法动画 / 多相位队列。
 *
 * 首相位立即写入 `animation` 与 `animUntil`；后续相位**追加**进队列而不是覆盖，
 * 因为同一单位可能同时挂着旧技能的后续相位。
 */
export function applyCastAnimation(
  host: AnimationHost,
  u: SimUnit,
  heroId: string,
  slot: number,
  state: string,
  castTime: number,
): void {
  // Q 激活时只获得增益。落剑动作由后续那一刀触发，不能覆盖 E。
  if (heroId === 'Garen' && (slot === 0 || slot===1)) {
    u.animationSerial = (u.animationSerial ?? 0) + 1;
    return;
  }
  const phases = ANIM_PHASES[`${heroId}.${slot}`] ?? null;
  u.animation = phases ? phases[0]!.anim : state;
  u.animationSerial = (u.animationSerial ?? 0) + 1;
  // 保持窗口：原站实测 0.22–0.68 s，与本包 `castTime` 同量级。
  // 取绝对值：Fiora Q 的 `spellCastTime` 是 **−0.375**（源数据就是负数）。
  let end=host.time+(phases ? phases[0]!.dur : Math.max(0.25, Math.abs(castTime)));
  if(heroId==='XinZhao'&&slot===1)end=host.time+castTime+spearTravel
  if(heroId==='Yasuo'){
    if(slot===0){
      const dash=u.dash as {start:number,duration:number}|null
      end=dash?dash.start+dash.duration+whirlRecovery:host.time+castTime+thrustRecovery
    }
    if(slot===2)end=host.time+castTime
    if(slot===3&&u._lastBreath)end=u._lastBreath.at
  }
  u.animUntil=end;
  if (phases && phases.length > 1) {
    const pending = host.phaseQueue.get(u.id) ?? [];
    pending.push(...phases.slice(1).map((p) => ({ anim: p.anim, at: host.time + p.at, dur: p.dur })));
    pending.sort((a, b) => a.at - b.at);
    host.phaseQueue.set(u.id, pending);
  }
}

/**
 * 推进多相位施法动画。
 *
 * 相位按**绝对时刻**入队，到期无条件覆盖当前动画。原站实测 Galio W 的 `w2` 出现在
 * `w` 之后整整 2.000 s，中间即使有别的施法也照样触发 ⇒ 由 W 自己的相位定时器驱动。
 * 因此这里**不因新施法清队**。单位死亡时整队丢弃。
 */
export function tickAnimationPhases(host: AnimationHost): void {
  for (const [id, queue] of host.phaseQueue) {
    const u = host.unit(id);
    if (!u || !u.alive) {
      host.phaseQueue.delete(id);
      continue;
    }
    while (queue.length && queue[0]!.at <= host.time) {
      const p = queue.shift()!;
      u.animation = p.anim;
      u.animationSerial = (u.animationSerial ?? 0) + 1;
      u.animUntil = host.time + p.dur;
    }
    if (!queue.length) host.phaseQueue.delete(id);
  }
}
