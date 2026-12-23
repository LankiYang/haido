/**
 * spell-hash —— 官方 data 里 `{hex}` 压缩名（"hash" 字段）的解析
 *
 * ## 压缩名是什么（实测结论）
 * 客户端 `SpellDataResource` 里有一批字段是以 **32 位哈希**而不是字符串落盘的，
 * 导出成 JS 后长这样：`mDataValue: "{03da00f9}"`、`mSpellCalculations: { "{bcc89a20}": … }`。
 * 哈希算法逐字节对拍确认过是 **FNV-1a 32 位**，且对**名字的小写 UTF-8 字节**计算：
 *
 * | 名字        | 压缩名      | 出处（同一技能里「可读名」与「压缩引用」并存，因此可对拍）          |
 * |-------------|-------------|-------------------------------------------------------------------|
 * | `BaseDamage`| `03da00f9`  | Lux Q `DataValues[].name="BaseDamage"` vs 同公式 `mDataValue:"{03da00f9}"` |
 * | `APRatio`   | `e30c799f`  | Lux Q / Lux W 同名 DataValue，两处公式引用同一个压缩名             |
 * | `ADRatio`   | `382d671b`  | Darius W `DataValues[].name="ADRatio"` vs 同公式 `mDataValue`       |
 * | `Damage`    | `59e94c40`  | Lux R `DataValues[].name="Damage"`；Ezreal Q 的 calcKey 也是这个值  |
 * | `TotalDamage`| `1ddee768` | `mSpellCalculations` 里可读键 `TotalDamage` 与别处的 `{1ddee768}` 引用同值 |
 *
 * 大小写不敏感（先 `toLowerCase()`）是**从数据本身**得到的：`TotalDamage` 与 `totaldamage`
 * 在 heroes.json 里都出现，而两者算出同一个哈希 —— 若算法区分大小写就不会碰撞。
 *
 * ## 关键前提：解析只用 `data/heroes.json` 自己
 * 本模块**不读客户端主包**（与 `spells.ts` 的既有约定一致）。名字词表 = heroes.json 里
 * 出现过的**全部字符串值 + 全部键名**（2583 个不重复哈希）。凡是被引用的名字只要在本文件里以可读形式
 * 出现过，压缩名就能被反查出来。
 *
 * 实测覆盖率（heroes.json 单文件）：
 *   - **DataValue 引用（`mDataValue`）206/206 全部可解析**（199 个技能资源）—— 因为公式引用的
 *     DataValue 必定在本技能的 `DataValues[]` 里，而那里的 `name` 是可读的。
 *   - `mSpellCalculations` 的压缩键 154 个里只有 **57 个**能反查出可读名，其余 97 处（92 个不同
 *     哈希）的名字在 heroes.json 里从未以可读形式出现，故 `readableCalcKeys` 返回 `null`。
 *     另有 16 个哈希对应多个仅大小写不同的名字，按算法本来就等价，取首次出现者；真 32 位碰撞 0 个。
 *
 * 没证据的一律不猜：反查不到就返回 `null`，调用方记进 gaps。
 */

/* ------------------------------------------------------------------ *
 * 哈希
 * ------------------------------------------------------------------ */

/**
 * FNV-1a 32 位，输入先转小写、按 UTF-8 字节算，输出 8 位小写十六进制。
 * 与 `test/cast.check.ts` / `src/sim/cast.ts` 里各自独立实现的那一份同值（三处对拍）。
 */
export function fnv1a32(text: string): string {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(text.toLowerCase())) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** `"{03da00f9}"` 形态（8 位十六进制、花括号包住） */
export const HASHED_REF = /^\{[0-9a-f]{8}\}$/;

/** 值是不是 `{hex}` 压缩引用 */
export function isHashedRef(value: unknown): value is string {
  return typeof value === 'string' && HASHED_REF.test(value);
}

/** 可读名 → `{hex}` 压缩引用（大小写不敏感，`fnv1a32` 内部已转小写） */
export function hashedRef(name: string): string {
  return '{' + fnv1a32(name) + '}';
}

/* ------------------------------------------------------------------ *
 * 名字词表（只来自 heroes.json 的解析结果，不读客户端包）
 * ------------------------------------------------------------------ */

export interface HashNameIndex {
  /** `hex`（无花括号）→ 可读名；同一哈希有多个仅大小写不同的名字时取首次出现者 */
  readonly nameByHash: ReadonlyMap<string, string>;
  /** 同一哈希对应**多个互不相同（非仅大小写）**的名字 —— 真 32 位碰撞，一律不采用 */
  readonly ambiguous: ReadonlySet<string>;
}

/**
 * 从一份 JSON 数据（结构任意）里收集「全部字符串值 + 全部对象键名」当名字词表，
 * 再按 `fnv1a32` 建反查表。
 */
export function buildHashNameIndex(root: unknown): HashNameIndex {
  const tokens = new Set<string>();
  const walk = (o: unknown): void => {
    if (typeof o === 'string') {
      tokens.add(o);
      return;
    }
    if (Array.isArray(o)) {
      for (const v of o) walk(v);
      return;
    }
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      tokens.add(k);
      walk(v);
    }
  };
  walk(root);

  const nameByHash = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const t of tokens) {
    const h = fnv1a32(t);
    const prev = nameByHash.get(h);
    if (prev === undefined) nameByHash.set(h, t);
    else if (prev.toLowerCase() !== t.toLowerCase()) {
      // 两个**不是仅大小写差异**的名字撞进同一个哈希：真碰撞，这个哈希不可用
      ambiguous.add(h);
    }
  }
  for (const h of ambiguous) nameByHash.delete(h);
  return { nameByHash, ambiguous };
}

/** 用一个词表反查压缩名；`{hex}` 才有查的必要，查不到返回 `null` */
export function resolveRef(ref: string, index: HashNameIndex): string | null {
  if (!isHashedRef(ref)) return ref;
  return index.nameByHash.get(ref.slice(1, -1)) ?? null;
}

/* ------------------------------------------------------------------ *
 * DataValue 引用的还原
 * ------------------------------------------------------------------ */

/**
 * DataValue 引用字段名。**只收 `mDataValue`**：全库 206 处压缩引用都挂在这个字段上，
 * 且已实测 206/206 能用「本技能自己的 `DataValues[].name`」反查出来。
 * 其他字段（`mSpellCalculationKey` / `mModifiedGameCalculation` 等）指向的是
 * **计算键名**，不是 DataValue，不能拿这张表去换（键名本身也没还原，见下方说明）。
 */
const DATA_VALUE_REF_FIELDS = new Set(['mDataValue']);

export interface ResolveStats {
  /** 换成可读名的引用条数 */
  resolved: number;
  /** 还原前后的对照（自测与 gaps 用），顺序稳定 = 遍历顺序 */
  mapping: { ref: string; name: string }[];
  /** 词表里查不到的引用（保持原样的 `{hex}`），去重且保序 */
  unresolved: string[];
}

/**
 * 把资源里 `mDataValue` 的 `{hex}` 还原成可读名。
 *
 * 词表 = **本资源自己的 `DataValues[].name`**（不是全局词表）——
 * 这样「换出来的名字一定能在同一个技能的 DataValues 里查到值」，不会把引用换成
 * 一个本技能根本没有的名字（那会让规则层静默取 0，比保留压缩名更糟）。
 *
 * 纯函数：不改入参，结构未变的子树原样返回（保持共享）。
 */
export function resolveDataValueRefs<T>(data: T): { value: T; stats: ResolveStats } {
  const stats: ResolveStats = { resolved: 0, mapping: [], unresolved: [] };
  const t = data as Record<string, unknown> | null | undefined;
  const dvs = t && Array.isArray(t.DataValues) ? (t.DataValues as { name?: unknown }[]) : [];
  const table = new Map<string, string>();
  for (const dv of dvs) {
    if (typeof dv?.name === 'string' && !HASHED_REF.test(dv.name)) table.set(fnv1a32(dv.name), dv.name);
  }
  if (!table.size) return { value: data, stats };

  const seenUnresolved = new Set<string>();
  const rewrite = (node: unknown): unknown => {
    if (Array.isArray(node)) {
      let changed = false;
      const out = node.map((v) => {
        const r = rewrite(v);
        if (r !== v) changed = true;
        return r;
      });
      return changed ? out : node;
    }
    if (!node || typeof node !== 'object') return node;
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (DATA_VALUE_REF_FIELDS.has(k) && isHashedRef(v)) {
        const name = table.get(v.slice(1, -1));
        if (name !== undefined) {
          stats.resolved++;
          stats.mapping.push({ ref: v, name });
          out[k] = name;
          changed = true;
          continue;
        }
        if (!seenUnresolved.has(v)) {
          seenUnresolved.add(v);
          stats.unresolved.push(v);
        }
      }
      const r = rewrite(v);
      if (r !== v) changed = true;
      out[k] = r;
    }
    return changed ? out : node;
  };
  return { value: rewrite(data) as T, stats };
}

/* ------------------------------------------------------------------ *
 * 计算键名（只读报告，**不改数据**）
 * ------------------------------------------------------------------ */

/**
 * 给 `mSpellCalculations` 的键名配一份可读名，与键一一对应、顺序一致。
 *
 * ⚠ 这是**只读报告**：本模块与 `spells.ts` 都**不会**把 `calcKeys` 里的 `{hex}` 改写成名字。
 * 两条理由：
 *   1. `cast.ts` 的选键与 `evalSpellCalculation` 的查表都按**原始键名**取值，改名等于改契约；
 *      `test/cast.check.ts` 明确断言 Ashe W 的 `calcKeys` 就是 1 个压缩名。
 *   2. 154 个压缩键里 97 处的名字在站内数据里根本没出现过，改一半留一半只会让键名更混乱。
 * 可读名的用途是**人看**（报告 / gaps / 排查），不是参与求值。
 */
export function readableCalcKeys(
  calcKeys: readonly string[],
  index: HashNameIndex,
): (string | null)[] {
  return calcKeys.map((k) => (isHashedRef(k) ? resolveRef(k, index) : k));
}