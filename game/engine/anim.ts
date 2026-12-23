/**
 * 模型动画片段时长（`data/hero-anim.json`，由 `tools/extract-anim.ts` 从 GLB 生成）。
 *
 * 用途：服务端把 `unit.animUntil` 设成「本次动作该播多久」。
 * 客户端渲染规则（orig bundle）：`animUntil > time ? unit.animation : (移动 ? run : idle)`，
 * 所以窗口短了 = 动作播一半被切回 idle（挥砍看起来一顿一顿的）。
 */
import {gameData,hasData} from './data-source.ts'

const DATA_FILE = 'hero-anim.json';

let cache: Record<string, Record<string, number>> | null = null;

function load(): Record<string, Record<string, number>> {
  if (cache) return cache;
  cache = {};
  try {
    if (hasData(DATA_FILE)) {
      const raw = JSON.parse(gameData(DATA_FILE)) as {
        clips?: Record<string, Record<string, number>>;
      };
      cache = raw.clips ?? {};
    }
  } catch (e) {
    console.warn(`[anim] data/hero-anim.json 读取失败：${(e as Error).message}`);
  }
  return cache;
}

/** 某英雄某片段的时长（秒）；片段或英雄缺失返回 null（调用方自行回退） */
export function clipDuration(hero: string, clip: string): number | null {
  const clips = load()[hero];
  const d = clips?.[clip];
  return typeof d === 'number' && d > 0 ? d : null;
}