/**
 * 英雄数值装载
 *
 * data/heroes.json 提供模型、技能、弹速和旧模式数值。首发英雄的基础属性和成长
 * 来自 champion-stats.ts，移动速度和攻击距离按地图的 nativeUnitsMultiplier 换算。
 * 数据文件缺失时使用下方旧模式兜底表。
 */
import {gameData,hasData} from './data-source.ts'
import {growthFactor,officialStats} from './official-stats.ts'

export interface HeroStats {
  id: string;
  name: string;
  cn?: string;
  role?: string;
  /**
   * 首期英雄按 1 级属性和非线性成长计算，未迁移的旧表从 3 级线性成长。
   */
  baseLevel?: number;
  hp: number;
  hpGrowth: number;
  mp: number;
  mpGrowth: number;
  /** Natural regeneration per five seconds at level 1 and growth per level. */
  hpRegen?:number;
  hpRegenGrowth?:number;
  mpRegen?:number;
  mpRegenGrowth?:number;
  attackSpeedRatio?:number;
  /** 基础攻击力（native） */
  damage: number;
  damageGrowth: number;
  armor: number;
  armorGrowth: number;
  mr: number;
  mrGrowth: number;
  /** 基础攻速（次/秒） */
  baseAttackSpeed: number;
  /** 攻速成长（百分比/级） */
  attackSpeedGrowth: number;
  /** 移速（逻辑单位/秒） */
  moveSpeed: number;
  /** 射程（逻辑单位） */
  range: number;
  /**
   * 普攻弹速（逻辑单位/秒）。取自 `data/heroes.json` 的 `base.attackMissileSpeed`
   * = 官方普攻 spell 的 `mMissileSpec.movementComponent.mSpeed × nativeUnitsMultiplier`。
   * **0 = 无证据**（官方普攻 spell 没有 `mMissileSpec` 的 28 位近战、连普攻条目都没有的 5 位，
   * 以及非英雄单位）⇒ 调用方回落 1200 兜底常数（见 `world.ts` 的 `tryAttack()`）。
   * 语义是「0 表示没有这份证据」，不是「弹速为 0」——所以**不是**可选字段。
   */
  attackMissileSpeed: number;
  /** 碰撞半径（逻辑单位） */
  radius: number;
  noMana?: boolean;
  /**
   * 是否是可选中出场的英雄。`data/heroes.json` 里混了 3 个野怪彩蛋
   * （RiftHerald / ElderDragon / BaronNashor），客户端英雄列表里没有它们，
   * 随机分配或机器人拿到会渲染不出来。
   */
  playable?: boolean;
  /** 4 个技能槽的施法距离（逻辑单位），缺省时按 range 兜底 */
  spellRange?: number[];
  spellCooldown?: number[];
  spellCost?: number[];
  [key: string]: unknown;
}

const DATA_FILE = 'heroes.json';

/** 逻辑/native 换算系数（实测 0.211） */
export const LOGICAL_PER_NATIVE = 0.211;
/** 若无英雄数据时的通用兜底（按实测两例取中位量级，语义与模式规则一致：基准值在 3 级） */
const GENERIC = {
  baseLevel: 3,
  hp: 700, hpGrowth: 70, mp: 600, mpGrowth: 0,
  damage: 62, damageGrowth: 4, armor: 30, armorGrowth: 0, mr: 30, mrGrowth: 0,
  baseAttackSpeed: 0.65, attackSpeedGrowth: 2.5, moveSpeed: 71,
  range: 31.6, radius: 22, attackMissileSpeed: 0,
  spellRange: [94, 106, 118, 130], spellCooldown: [9, 10, 11, 40], spellCost: [50, 60, 70, 100],
};

/**
 * 实测覆盖（真机首帧 level 3 读到的两个英雄）。
 * 数值语义与 `data/heroes.json` 的 `base` 一致：**基准值即 3 级值**，
 * 生命 +70/级、攻击力 +4/级（模式硬编码），双抗恒 30。
 */
const MEASURED: Record<string, Partial<HeroStats>> = {
  Galio: {
    cn: '加里奥', role: '坦克',
    hp: 852, hpGrowth: 70, mp: 600, mpGrowth: 0,
    damage: 66, damageGrowth: 4,
    baseAttackSpeed: 0.625, attackSpeedGrowth: 1.5,
    moveSpeed: 71.687, range: 31.627, radius: 21,
  },
  DrMundo: {
    cn: '蒙多', role: '战士',
    hp: 1800, hpGrowth: 70, mp: 0, mpGrowth: 0,
    damage: 83, damageGrowth: 4,
    baseAttackSpeed: 0.67, attackSpeedGrowth: 3.3,
    moveSpeed: 72.742, range: 26.356, radius: 23, noMana: true,
  },
};

let cache: Map<string, HeroStats> | null = null;

export function loadHeroes(): Map<string, HeroStats> {
  if (cache) return cache;
  const map = new Map<string, HeroStats>();

  if (hasData(DATA_FILE)) {
    try {
      const raw = JSON.parse(gameData(DATA_FILE)) as Record<string, unknown>;
      // data/heroes.json 的 `heroes` 是 **对象映射**（id → 条目），不是数组；
      // 早期草稿也有写成数组的，两种都收。
      const heroes = raw.heroes as unknown;
      const list: unknown[] = Array.isArray(raw)
        ? raw
        : Array.isArray(heroes)
          ? heroes
          : heroes && typeof heroes === 'object'
            ? Object.values(heroes as Record<string, unknown>)
            : [];
      const scale=(raw.meta as {units?:{nativeUnitsMultiplier?:number}}|undefined)?.units?.nativeUnitsMultiplier
      for (const item of list) {
        const h = normalize(item as Record<string, unknown>);
        if (!h) continue;
        const native=h.officialBase as {resourceType?:number,mp?:number}|undefined
        if(native?.resourceType===1&&native.mp){
          h.mp=native.mp
          h.mpGrowth=0
        }
        map.set(h.id, Object.assign(h,officialStats(h.id,scale??LOGICAL_PER_NATIVE)));
      }
      if (map.size) console.log(`[heroes] 已从 data/heroes.json 载入 ${map.size} 个英雄`);
    } catch (e) {
      console.warn(`[heroes] data/heroes.json 解析失败，改用兜底表: ${(e as Error).message}`);
    }
  }

  if (!map.size) {
    for (const [id, patch] of Object.entries(MEASURED)) {
      map.set(id, { ...GENERIC, id, name: id, ...patch } as HeroStats);
    }
    console.warn(`[heroes] data/heroes.json 不存在，仅载入 ${map.size} 个实测兜底英雄`);
  }
  cache = map;
  return map;
}

/** 兼容多种可能的 JSON 形状（herodata 任务产出结构未定时保持宽容） */
function normalize(o: Record<string, unknown>): HeroStats | null {
  const id = (o.id ?? o.heroId ?? o.key) as string | undefined;
  if (typeof id !== 'string' || !id) return null;
  const base = (o.base ?? o.stats ?? o) as Record<string, unknown>;
  const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const as = num(base.baseAttackSpeed ?? base.attackSpeed, GENERIC.baseAttackSpeed);
  const mp = num(base.mp ?? base.baseMp ?? base.maxMp ?? base.mana, GENERIC.mp);
  return {
    ...GENERIC,
    ...(o as object),
    id,
    name: (o.name as string) ?? id,
    baseLevel: num(base.level ?? (o.baseLevel as number), 3),
    hp: num(base.hp ?? base.baseHp ?? base.maxHp, GENERIC.hp),
    hpGrowth: num(base.hpGrowth ?? base.hpPerLevel, GENERIC.hpGrowth),
    mp,
    mpGrowth: num(base.mpGrowth ?? base.mpPerLevel, GENERIC.mpGrowth),
    damage: num(base.damage ?? base.baseAd ?? base.attackDamage, GENERIC.damage),
    damageGrowth: num(base.damageGrowth ?? base.adPerLevel, GENERIC.damageGrowth),
    armor: num(base.armor, 30),
    // 模式规则：双抗恒为 30，不随等级成长（armorPerLevel / mrPerLevel 均为 0）
    armorGrowth: num(base.armorGrowth ?? base.armorPerLevel, 0),
    mr: num(base.mr ?? base.spellBlock, 30),
    mrGrowth: num(base.mrGrowth ?? base.mrPerLevel, 0),
    baseAttackSpeed: as,
    // 成长攻速缺失 ⇒ **0**，不是 `GENERIC` 的 2.5：客户端拿这个字段的语义是 `||0`（缺失 = 没有成长）。
    // 重生成后的 `heroes.json` 里只剩 Jhin / RiftHerald 的成长字段为 null，而权威表对这两位
    // 根本没有成长字段，所以 0 才是对的；填 2.5 会让这两个英雄凭空多吃一份等级攻速。
    attackSpeedGrowth: num(base.attackSpeedGrowth, 0),
    moveSpeed: num(base.moveSpeed ?? base.speed, GENERIC.moveSpeed),
    range: num(base.range, GENERIC.range),
    // 普攻弹速：缺证据统一落 **0**（不是 `GENERIC` 的值 —— 0 = 无证据，调用方据此回落 1200 兜底常数）
    attackMissileSpeed: num(base.attackMissileSpeed, 0),
    radius: num(base.radius, GENERIC.radius),
    noMana: Boolean(base.noMana ?? o.noMana ?? (mp === 0)),
    playable: isPlayable(o),
  } as HeroStats;
}

/** 野怪彩蛋不算可选英雄：官方 unitTags 里带 Monster 的都不是英雄 */
function isPlayable(o: Record<string, unknown>): boolean {
  const tags = (o.officialBase as Record<string, unknown> | undefined)?.unitTags;
  if (typeof tags === 'string' && /\bMonster\b/.test(tags)) return false;
  const role = typeof o.role === 'string' ? o.role : '';
  return !role.startsWith('彩蛋');
}

/** 某等级下的战斗数值。level 从 1 起。 */
export function statsAtLevel(h: HeroStats, level: number) {
  const lv = Math.max(1, Math.min(18, level));
  if(h.baseLevel===1&&h.attackSpeedRatio!==undefined){
    const growth=growthFactor(lv)
    const attackSpeed=h.baseAttackSpeed+h.attackSpeedRatio*h.attackSpeedGrowth*growth/100
    return {
      maxHp:h.hp+h.hpGrowth*growth,maxMp:h.noMana?0:h.mp+h.mpGrowth*growth,
      damage:h.damage+h.damageGrowth*growth,armor:h.armor+h.armorGrowth*growth,mr:h.mr+h.mrGrowth*growth,
      attackSpeed,period:1/attackSpeed,range:h.range,moveSpeed:h.moveSpeed
    }
  }
  // 攻速走标准 League 公式：1 级起算
  const step = lv - 1;
  // 生命/攻击力走本模式规则：基准值本身就是 3 级值，之后 +hpGrowth / +damageGrowth 每级
  // （客户端 `Go()` 硬编码 `max(0, level - 3)`；见 data/heroes.json 的 modeRules.note）
  const growthStep = Math.max(0, lv - (h.baseLevel ?? 3));
  const attackSpeed = h.baseAttackSpeed * (1 + (h.attackSpeedGrowth / 100) * step);
  return {
    maxHp: Math.round(h.hp + h.hpGrowth * growthStep),
    // 本模式蓝量不成长：有蓝英雄恒 600，无蓝英雄 0
    maxMp: h.noMana ? 0 : Math.round(h.mp + h.mpGrowth * growthStep),
    damage: Math.round(h.damage + h.damageGrowth * growthStep),
    armor: Math.round(h.armor + h.armorGrowth * growthStep),
    mr: Math.round(h.mr + h.mrGrowth * growthStep),
    attackSpeed,
    /**
     * **创建帧的初值**：`1 / baseAttackSpeed`（实测锚点：Galio 3 级在 t=0 就是 `1.6 = 1/0.625`）。
     * 等级**会**影响实时 `period` —— 同一个 Galio 在 t=0.0333 就变成 `1.553`；那条两分支公式在
     * `attack-period.ts` 的 `attackPeriod()` 里，由 `world.ts` 每 tick、以及
     * `itemstats.ts` 在买/卖/撤销/升级时重算。这里给的是**起点**，不是稳态值。
     */
    period: 1 / h.baseAttackSpeed,
    range: h.range,
    moveSpeed: h.moveSpeed,
  };
}

export function heroStats(id: string): HeroStats {
  const map = loadHeroes();
  const h = map.get(id);
  if (h) return h;
  return { ...GENERIC, id, name: id } as HeroStats;
}

/** 全部可选英雄 id（供随机分配 / 校验 join.hero）；不含野怪彩蛋 */
export function heroIds(): string[] {
  return [...loadHeroes().values()].filter((h) => h.playable !== false).map((h) => h.id);
}
