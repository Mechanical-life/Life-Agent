// loop115 capability batch: random_pick — fair random selection,
// shuffling, balanced grouping, dice, coins and random numbers —
// zero new dependencies (node:crypto only), no credentials/cost/
// network, read-only (returns text, writes no file).
// Gap evidence: the 145-tool catalog has math_calc (arithmetic),
// table_ops (inline table filter/sort/dedupe) and dev_util (uuid),
// but nothing for randomness — "从这 10 个人里抽 3 个、把名单随机
// 分成 4 组、掷 2d6+3、1-100 抽一个数" was faked by the model in
// its head, which is not random at all (it favours early/salient
// items, repeats favourites, and cannot be audited).
// Fairness rules stated in results: unseeded draws use the system
// CSPRNG (node:crypto randomBytes) with rejection sampling, so
// every outcome in range is exactly equally likely (no modulo
// bias); shuffles/picks are Fisher-Yates. An optional seed makes
// the draw reproducible (SHA-256 -> splitmix64): the same seed +
// same input always gives the same result, for audit/replay —
// anyone who knows the seed can reproduce it, so a seeded draw is
// NOT secret and this tool must never be used for passwords,
// tokens or anything credential-shaped (refused by field name).
// Duplicate items count as separate chances unless unique=true
// (stated when it matters); weighted picks state each weight and
// its first-draw probability. Group sizes differ by at most one.
// Pick-not-type: no system-known candidate set here (the user
// supplies the items), so nothing is auto-filled or auto-run.
import { createHash, randomBytes } from "node:crypto";
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolIntBoolFields, toolOnlyFields, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";

/* ---------- unbiased random source ---------- */

export interface Rng115 {
  seeded: boolean;
  /** Uniform integer in [0, n). n >= 1. */
  nextBelow(n: bigint): bigint;
}

const MASK64_115 = (1n << 64n) - 1n;

export function makeRng115(seed?: string): Rng115 {
  if (seed === undefined) {
    return {
      seeded: false,
      nextBelow(n: bigint): bigint {
        if (n <= 1n) return 0n;
        const bits = (n - 1n).toString(2).length;
        const bytes = Math.ceil(bits / 8);
        const excess = BigInt(bytes * 8 - bits);
        for (;;) {
          let v = 0n;
          for (const b of randomBytes(bytes)) v = (v << 8n) | BigInt(b);
          v >>= excess;
          if (v < n) return v;
        }
      },
    };
  }
  const digest = createHash("sha256").update(seed, "utf8").digest();
  let state = 0n;
  for (let i = 0; i < 8; i++) state = (state << 8n) | BigInt(digest[i]!);
  const next64 = (): bigint => {
    state = (state + 0x9e3779b97f4a7c15n) & MASK64_115;
    let z = state;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5bn) & MASK64_115;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64_115;
    return (z ^ (z >> 31n)) & MASK64_115;
  };
  return {
    seeded: true,
    nextBelow(n: bigint): bigint {
      if (n <= 1n) return 0n;
      const bits = (n - 1n).toString(2).length;
      const chunks = Math.ceil(bits / 64);
      const excess = BigInt(chunks * 64 - bits);
      for (;;) {
        let v = 0n;
        for (let i = 0; i < chunks; i++) v = (v << 64n) | next64();
        v >>= excess;
        if (v < n) return v;
      }
    },
  };
}

const randInt115 = (rng: Rng115, n: number): number => Number(rng.nextBelow(BigInt(n)));

/** Fisher-Yates shuffle (copy; input untouched). */
export function shuffle115<T>(items: readonly T[], rng: Rng115): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt115(rng, i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Balanced groups: shuffled, then dealt round-robin, so group
 *  sizes differ by at most one. */
export function groups115<T>(items: readonly T[], groupCount: number, rng: Rng115): T[][] {
  const shuffled = shuffle115(items, rng);
  const groups: T[][] = Array.from({ length: groupCount }, () => []);
  shuffled.forEach((item, i) => groups[i % groupCount]!.push(item));
  return groups;
}

/* ---------- dice ---------- */

export interface Dice115 {
  count: number; sides: number;
  keepMode: "kh" | "kl" | "dh" | "dl" | null; keepCount: number;
  modifier: number;
}

export function parseDice115(raw: string): Dice115 {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "");
  const m = /^(\d*)d(\d+)(kh|kl|dh|dl)?(\d+)?([+-]\d+)?$/.exec(s);
  if (!m)
    throw new Error(`"${raw.slice(0, 40)}" is not dice notation — write e.g. "2d6+3", "d20", "4d6kh3" (kh/kl keep highest/lowest, dh/dl drop highest/lowest)`);
  const count = m[1] === "" ? 1 : Number(m[1]);
  const sides = Number(m[2]);
  const keepMode = (m[3] as Dice115["keepMode"]) ?? null;
  if (keepMode && m[4] === undefined)
    throw new Error(`"${raw.slice(0, 40)}": ${keepMode} needs a count, e.g. 4d6kh3`);
  if (!keepMode && m[4] !== undefined)
    throw new Error(`"${raw.slice(0, 40)}" is not dice notation — write e.g. "2d6+3" or "4d6kh3"`);
  const keepCount = m[4] === undefined ? 0 : Number(m[4]);
  const modifier = m[5] === undefined ? 0 : Number(m[5]);
  if (!Number.isInteger(count) || count < 1 || count > 100)
    throw new Error(`dice count must be 1-100, got ${count}`);
  if (!Number.isInteger(sides) || sides < 2 || sides > 10000)
    throw new Error(`dice sides must be 2-10000, got ${sides} (a 1-sided die always rolls 1 — just use the number)`);
  if (Math.abs(modifier) > 100000)
    throw new Error(`dice modifier must be within ±100000, got ${modifier}`);
  if (keepMode === "kh" || keepMode === "kl") {
    if (keepCount < 1 || keepCount > count)
      throw new Error(`${keepMode}${keepCount} cannot keep ${keepCount} of ${count} dice — keep 1-${count}`);
  }
  if (keepMode === "dh" || keepMode === "dl") {
    if (keepCount < 1 || keepCount >= count)
      throw new Error(`${keepMode}${keepCount} cannot drop ${keepCount} of ${count} dice — drop 1-${count - 1} so at least one die counts`);
  }
  return { count, sides, keepMode, keepCount, modifier };
}

export function rollDice115(d: Dice115, rng: Rng115):
  { rolls: number[]; kept: boolean[]; total: number } {
  const rolls = Array.from({ length: d.count }, () => randInt115(rng, d.sides) + 1);
  const order = rolls.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v || a.i - b.i);
  const kept = rolls.map(() => true);
  if (d.keepMode === "kh") order.slice(d.keepCount).forEach(({ i }) => { kept[i] = false; });
  if (d.keepMode === "kl") order.slice(0, d.count - d.keepCount).forEach(({ i }) => { kept[i] = false; });
  if (d.keepMode === "dh") order.slice(0, d.keepCount).forEach(({ i }) => { kept[i] = false; });
  if (d.keepMode === "dl") order.slice(d.count - d.keepCount).forEach(({ i }) => { kept[i] = false; });
  const total = rolls.reduce((a, v, i) => a + (kept[i] ? v : 0), 0) + d.modifier;
  return { rolls, kept, total };
}

/* ---------- exact decimal weights / scaled numbers ---------- */

/** Parse a plain decimal into {scaled, places} exactly, or null. */
function parseScaled115(raw: string): { scaled: bigint; places: number } | null {
  const m = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))$/.exec(raw.trim());
  if (!m) return null;
  const intPart = m[2] ?? "";
  const fracPart = m[3] ?? m[4] ?? "";
  if (intPart.length + fracPart.length > 30) return null;
  let scaled = BigInt((intPart + fracPart) || "0");
  if (m[1] === "-") scaled = -scaled;
  return { scaled, places: fracPart.length };
}

function formatScaled115(scaled: bigint, places: number): string {
  if (places === 0) return scaled.toString();
  const neg = scaled < 0n;
  const digits = (neg ? -scaled : scaled).toString().padStart(places + 1, "0");
  return `${neg ? "-" : ""}${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

/* ---------- tool registration ---------- */

const SPEC115: Record<string, string[]> = {
  op: ["op", "action", "mode", "operation"],
  items: ["items", "options", "choices", "list", "names", "candidates"],
  count: ["count", "n", "howMany", "pickCount"],
  replacement: ["replacement", "withReplacement", "repeat"],
  weights: ["weights", "weight"],
  unique: ["unique", "dedupe"],
  groupCount: ["groupCount", "groups", "group_count"],
  groupSize: ["groupSize", "perGroup", "size"],
  groupNames: ["groupNames", "labels"],
  notation: ["notation", "dice", "roll"],
  sides: ["sides", "faces"],
  modifier: ["modifier", "mod", "plus"],
  min: ["min", "low", "from"],
  max: ["max", "high", "to"],
  decimals: ["decimals", "digits", "decimalPlaces"],
  seed: ["seed"],
};
const OP115: Record<string, string> = {
  pick: "pick", choose: "pick", draw: "pick", sample: "pick", lottery: "pick",
  "抽选": "pick", "随机选": "pick", "抽奖": "pick", "抽签": "pick", "随机抽": "pick",
  shuffle: "shuffle", "洗牌": "shuffle", "打乱": "shuffle", "随机排序": "shuffle",
  groups: "groups", group: "groups", "分组": "groups", "随机分组": "groups",
  dice: "dice", roll: "dice", "骰子": "dice", "掷骰子": "dice", "投骰子": "dice",
  coin: "coin", flip: "coin", "硬币": "coin", "抛硬币": "coin", "投硬币": "coin",
  number: "number", integer: "number", "随机数": "number", "随机整数": "number",
};

export function registerCapability115Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const randomPick: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC115, "random_pick", { credentialNote: ", and this tool never generates passwords/secrets" });
    const field = (name: string): unknown => toolSpecField(a, SPEC115, name, "random_pick", "json");
    const presentFields = Object.keys(SPEC115).filter((n) => field(n) !== undefined);

    const opRaw = field("op");
    const op = opRaw === undefined ? "pick"
      : typeof opRaw === "string" ? OP115[opRaw.trim()] ?? OP115[opRaw.trim().toLowerCase()] : undefined;
    if (!op) bad(`op must be pick, shuffle, groups, dice, coin, or number, got "${String(opRaw).slice(0, 40)}"`);

    const onlyFields = (opName: string | undefined, names: string[]): void => toolOnlyFields(presentFields, names, `op=${opName}`, "op", ["op", "seed"]);
    const { intField, boolField } = toolIntBoolFields(field, "random_pick", op);

    const seedRaw = field("seed");
    let seed: string | undefined;
    if (seedRaw !== undefined) {
      if (typeof seedRaw === "string") {
        if (seedRaw.length > 200) bad("seed is over 200 characters — use a short seed string");
        seed = seedRaw;
      } else if (typeof seedRaw === "number" && Number.isFinite(seedRaw)) seed = String(seedRaw);
      else bad("seed must be a string or number, e.g. \"class-2026\" (same seed + same input = same result, for audit/replay)");
    }
    const rng = makeRng115(seed);
    const method = seed === undefined
      ? "系统加密随机，每种结果机会相等"
      : `种子「${seed}」可复现随机（同种子同输入结果相同，可审计复现；知道种子的人能复现，不是保密抽签）`;

    /** Items as display strings; duplicates kept unless unique. */
    const readItems = (): { items: string[]; dupNote: string } => {
      const raw = field("items");
      if (raw === undefined)
        bad(`random_pick op=${op} needs items: an array like ["张三","李四","王五"] or a string "张三,李四,王五" — nothing was done`);
      let list: unknown[];
      if (Array.isArray(raw)) list = raw;
      else if (typeof raw === "string")
        list = raw.split(/[\n,，、;；]+/).map((s) => s.trim()).filter(Boolean);
      else return bad("items must be an array of names/values or a comma/newline separated string");
      if (!list.length) bad("items is empty — send at least one item to draw from");
      if (list.length > 1000) bad(`items has ${list.length} entries — cap is 1000 per call`);
      const items = list.map((x, i) => {
        if (typeof x === "string") {
          const t = x.trim();
          if (!t) bad(`items[${i}] is blank — remove empty entries instead of drawing a blank`);
          if (t.length > 200) bad(`items[${i}] is over 200 characters — send short names/labels`);
          return t;
        }
        if (typeof x === "number" && Number.isFinite(x)) return String(x);
        if (typeof x === "boolean") return String(x);
        return bad(`items[${i}] must be a string or number, got ${Array.isArray(x) ? "an array" : typeof x} — send plain names/labels`);
      });
      const unique = boolField("unique") ?? false;
      const seen = new Set<string>();
      const deduped = items.filter((x) => (seen.has(x) ? false : (seen.add(x), true)));
      const dupCount = items.length - deduped.length;
      if (unique) {
        return {
          items: deduped,
          dupNote: dupCount ? `（已按 unique 去掉 ${dupCount} 个重复项，剩 ${deduped.length} 项）` : "",
        };
      }
      return {
        items,
        dupNote: dupCount
          ? `（注意：有 ${dupCount} 个重复项，同名按多份机会计；要先去重传 unique=true）` : "",
      };
    };

    if (op === "pick") {
      onlyFields(op, ["items", "count", "replacement", "weights", "unique"]);
      const replacement = boolField("replacement") ?? false;
      const weightsRaw = field("weights");
      if (weightsRaw !== undefined && (boolField("unique") ?? false))
        bad("weights align with items before any dedupe, so weights + unique=true is ambiguous — dedupe the list yourself and send matching weights (nothing was done)");
      const { items, dupNote } = readItems();
      const count = intField("count", 1, 1000, false) ?? 1;
      if (!replacement && count > items.length)
        bad(`cannot pick ${count} without replacement from ${items.length} item(s) — lower count, add items, or set replacement=true to allow repeats (nothing was done)`);
      let weights: bigint[] | null = null;
      let weightShown: string[] = [];
      if (weightsRaw !== undefined) {
        if (!Array.isArray(weightsRaw))
          bad("weights must be an array of positive numbers, one per item, e.g. [1, 2, 3]");
        const weightsArr = weightsRaw as unknown[];
        if (weightsArr.length !== items.length)
          bad(`weights has ${weightsArr.length} entries but items has ${items.length} — one weight per item, same order (nothing was done)`);
        const parsed = weightsArr.map((x, i) => {
          const p = typeof x === "number" && Number.isFinite(x) ? parseScaled115(String(x))
            : typeof x === "string" ? parseScaled115(x) : null;
          if (!p) bad(`weights[${i}] must be a positive number, got ${JSON.stringify(x)?.slice(0, 40)}`);
          if (p!.scaled <= 0n)
            bad(`weights[${i}] must be positive, got ${JSON.stringify(x)} — a zero/negative weight is refused, not silently dropped; remove that item instead`);
          return p!;
        });
        const places = Math.max(...parsed.map((p) => p.places));
        weights = parsed.map((p) => p.scaled * 10n ** BigInt(places - p.places));
        weightShown = parsed.map((p) => formatScaled115(p.scaled, p.places));
      }
      const pickedIdx: number[] = [];
      if (weights) {
        const pool = items.map((_, i) => i);
        for (let k = 0; k < count; k++) {
          const totalW = pool.reduce((acc, i) => acc + weights![i]!, 0n);
          let r = rng.nextBelow(totalW);
          let chosen = pool[pool.length - 1]!;
          for (const i of pool) {
            if (r < weights![i]!) { chosen = i; break; }
            r -= weights![i]!;
          }
          pickedIdx.push(chosen);
          if (!replacement) pool.splice(pool.indexOf(chosen), 1);
        }
      } else if (replacement) {
        for (let k = 0; k < count; k++) pickedIdx.push(randInt115(rng, items.length));
      } else {
        pickedIdx.push(...shuffle115(items.map((_, i) => i), rng).slice(0, count));
      }
      const picked = pickedIdx.map((i) => items[i]!);
      const totalW = weights ? weights.reduce((x, y) => x + y, 0n) : 0n;
      const weightNote = weights
        ? `\n权重：${items.map((x, i) => `${x}=${weightShown[i]}（首抽概率 ${(Number((weights![i]! * 10000n + totalW / 2n) / totalW) / 100).toFixed(2)}%）`).join("，")}` +
          (replacement ? "；有放回，每抽概率不变" : "；不放回，每抽后按剩余权重重新归一")
        : "";
      return {
        text: `从 ${items.length} 项中${replacement ? "有放回" : "不放回"}抽 ${count} 项${dupNote}：\n` +
          picked.map((x, i) => `${i + 1}. ${x}`).join("\n") + weightNote + `\n（${method}）`,
        details: {
          op, items, count, replacement, picked, seeded: seed !== undefined,
          ...(seed !== undefined ? { seed } : {}),
          ...(weights ? { weights: weightShown } : {}),
        },
      };
    }

    if (op === "shuffle") {
      onlyFields(op, ["items", "unique"]);
      const { items, dupNote } = readItems();
      const order = shuffle115(items, rng);
      return {
        text: `${items.length} 项随机排序${dupNote}：\n` +
          order.map((x, i) => `${i + 1}. ${x}`).join("\n") + `\n（${method}；每种顺序机会相等）`,
        details: { op, items, order, seeded: seed !== undefined, ...(seed !== undefined ? { seed } : {}) },
      };
    }

    if (op === "groups") {
      onlyFields(op, ["items", "unique", "groupCount", "groupSize", "groupNames"]);
      const { items, dupNote } = readItems();
      const gcRaw = intField("groupCount", 1, 1000, false);
      const gsRaw = intField("groupSize", 1, 1000, false);
      if (gcRaw !== undefined && gsRaw !== undefined)
        bad("send groupCount （分成几组） or groupSize （每组几人）, not both — nothing was done");
      if (gcRaw === undefined && gsRaw === undefined)
        bad("op=groups needs groupCount (e.g. 4 groups) or groupSize (e.g. 5 per group) — nothing was done");
      const groupCount = gcRaw ?? Math.ceil(items.length / gsRaw!);
      if (groupCount > items.length)
        bad(`cannot split ${items.length} item(s) into ${groupCount} non-empty groups — groupCount must be at most the item count (nothing was done)`);
      let names: string[] | undefined;
      const namesRaw = field("groupNames");
      if (namesRaw !== undefined) {
        if (!Array.isArray(namesRaw) || namesRaw.some((x) => typeof x !== "string" || !x.trim()))
          bad("groupNames must be an array of non-empty strings, one per group");
        names = (namesRaw as string[]).map((x) => x.trim());
        if (names.length !== groupCount)
          bad(`groupNames has ${names.length} names but this split makes ${groupCount} group(s) — one name per group (nothing was done)`);
        if (new Set(names).size !== names.length)
          bad("groupNames has duplicates — group names must be distinguishable");
      }
      const groups = groups115(items, groupCount, rng);
      const sizes = groups.map((g) => g.length);
      return {
        text: `${items.length} 项随机分成 ${groupCount} 组${dupNote}（每组人数 ${sizes.join("/")}，相差至多 1）：\n` +
          groups.map((g, i) => `${names?.[i] ?? `第 ${i + 1} 组`}（${g.length}）：${g.join("、")}`).join("\n") +
          `\n（${method}）`,
        details: {
          op, items, groupCount, sizes, groups,
          ...(names ? { groupNames: names } : {}),
          seeded: seed !== undefined, ...(seed !== undefined ? { seed } : {}),
        },
      };
    }

    if (op === "dice") {
      onlyFields(op, ["notation", "count", "sides", "modifier"]);
      const notationRaw = field("notation");
      let dice: Dice115;
      let shown: string;
      if (notationRaw !== undefined) {
        if (field("count") !== undefined || field("sides") !== undefined || field("modifier") !== undefined)
          bad("send notation (e.g. \"2d6+3\") or count+sides+modifier fields, not both — nothing was done");
        if (typeof notationRaw !== "string") bad("notation must be a string like \"2d6+3\" or \"4d6kh3\"");
        try { dice = parseDice115(notationRaw as string); }
        catch (e) { return bad(e instanceof Error ? e.message : String(e)); }
        shown = (notationRaw as string).trim().toLowerCase().replace(/\s+/g, "");
      } else {
        const count = intField("count", 1, 100, false) ?? 1;
        const sides = intField("sides", 2, 10000, false) ?? 6;
        const modifier = intField("modifier", -100000, 100000, false) ?? 0;
        dice = { count, sides, keepMode: null, keepCount: 0, modifier };
        shown = `${count}d${sides}${modifier ? (modifier > 0 ? `+${modifier}` : `${modifier}`) : ""}`;
      }
      const { rolls, kept, total } = rollDice115(dice, rng);
      const keptSum = rolls.reduce((acc, v, i) => acc + (kept[i] ? v : 0), 0);
      const rollShown = rolls.map((v, i) => (kept[i] ? `${v}` : `${v}（弃）`)).join(" + ");
      return {
        text: `掷 ${shown}：${rollShown}` +
          (dice.keepMode && dice.modifier ? `，计入合计 ${keptSum}` : "") +
          (dice.modifier ? `${dice.modifier > 0 ? " + " : " − "}${Math.abs(dice.modifier)}` : "") +
          ` = ${total}\n（${method}；每面机会相等）`,
        details: {
          op, notation: shown, rolls, kept, modifier: dice.modifier, total,
          seeded: seed !== undefined, ...(seed !== undefined ? { seed } : {}),
        },
      };
    }

    if (op === "coin") {
      onlyFields(op, ["count"]);
      const count = intField("count", 1, 100, false) ?? 1;
      const flips = Array.from({ length: count }, () => (randInt115(rng, 2) === 0 ? "正面" : "反面"));
      const heads = flips.filter((f) => f === "正面").length;
      return {
        text: `抛硬币 ${count} 次：${flips.join("、")}` +
          (count > 1 ? `（正面 ${heads} 次，反面 ${count - heads} 次）` : "") +
          `\n（${method}；正反机会相等）`,
        details: { op, count, flips, heads, tails: count - heads, seeded: seed !== undefined, ...(seed !== undefined ? { seed } : {}) },
      };
    }

    // number
    onlyFields(op, ["min", "max", "count", "decimals", "unique"]);
    const decimals = intField("decimals", 0, 10, false) ?? 0;
    const count = intField("count", 1, 1000, false) ?? 1;
    const unique = boolField("unique") ?? false;
    const bound = (name: string, dflt: string): bigint => {
      const v = field(name);
      const raw = v === undefined ? dflt
        : typeof v === "number" && Number.isFinite(v) ? String(v)
        : typeof v === "string" ? v : null;
      if (raw === null) bad(`${name} must be a number, got ${Array.isArray(v) ? "an array" : typeof v}`);
      const p = parseScaled115(raw as string);
      if (!p) bad(`${name} "${String(raw).slice(0, 40)}" is not a plain decimal number`);
      if (p!.places > decimals)
        bad(`${name}=${raw} has ${p!.places} decimal places but decimals=${decimals} — raise decimals to at least ${p!.places} or round the bound yourself (bounds are never silently rounded)`);
      return p!.scaled * 10n ** BigInt(decimals - p!.places);
    };
    const lo = bound("min", "1");
    const hi = bound("max", "100");
    if (hi < lo)
      bad(`max (${formatScaled115(hi, decimals)}) is below min (${formatScaled115(lo, decimals)}) — swap them or fix the range (nothing was done)`);
    const rangeSize = hi - lo + 1n;
    if (unique && BigInt(count) > rangeSize)
      bad(`cannot draw ${count} distinct numbers from a range of ${rangeSize} value(s) — lower count or widen the range (nothing was done)`);
    const drawn: bigint[] = [];
    if (unique && rangeSize <= 200000n) {
      const all = Array.from({ length: Number(rangeSize) }, (_, i) => lo + BigInt(i));
      drawn.push(...shuffle115(all, rng).slice(0, count));
    } else if (unique) {
      const seen = new Set<bigint>();
      while (drawn.length < count) {
        const v = lo + rng.nextBelow(rangeSize);
        if (!seen.has(v)) { seen.add(v); drawn.push(v); }
      }
    } else {
      for (let k = 0; k < count; k++) drawn.push(lo + rng.nextBelow(rangeSize));
    }
    const values = drawn.map((v) => formatScaled115(v, decimals));
    return {
      text: `在 ${formatScaled115(lo, decimals)}–${formatScaled115(hi, decimals)} 之间${unique ? "不重复地" : ""}抽 ${count} 个${decimals ? `（${decimals} 位小数）` : "整数"}（含两端）：${values.join("、")}` +
        `\n（${method}；范围内每个值机会相等${unique ? "" : "，可重复"}）`,
      details: {
        op, min: formatScaled115(lo, decimals), max: formatScaled115(hi, decimals),
        count, decimals, unique, values,
        seeded: seed !== undefined, ...(seed !== undefined ? { seed } : {}),
      },
    };
  };

  registry.register({
    name: "random_pick",
    description: "Fair randomness — never fake a draw/shuffle/dice roll in your head （随机抽 抽奖 抽签 洗牌 随机排序 随机分组 掷骰子 抛硬币 随机数）. op=pick (default) items [names] or \"a,b,c\" + count (default 1) + replacement=false (default; true allows repeats) + weights [positive numbers, one per item] -> drawn items; duplicate items count as separate chances unless unique=true. op=shuffle items -> full random order. op=groups items + groupCount or groupSize (+groupNames) -> balanced random groups, sizes differ by at most 1. op=dice notation \"2d6+3\" / \"d20\" / \"4d6kh3\" (kh/kl keep, dh/dl drop highest/lowest) or count+sides+modifier -> each roll and total. op=coin count -> 正面/反面 flips. op=number min+max (default 1-100, inclusive) + count + decimals (default 0) + unique (no repeats) -> random numbers. Optional seed (any op): same seed + same input = same result for audit/replay; unseeded uses the system CSPRNG with no modulo bias. Never for passwords/secrets, and it cannot predict lottery numbers.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC115).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "pick (default), shuffle, groups, dice, coin, or number",
            items: "array of names/values or \"a,b,c\" string (op=pick/shuffle/groups)",
            count: "how many to draw/roll/flip (pick/dice/coin/number, default 1)",
            replacement: "true allows repeats (op=pick, default false)",
            weights: "positive numbers, one per item (op=pick)",
            unique: "pick/shuffle/groups: dedupe items first; number: no repeated values (default false)",
            groupCount: "number of groups (op=groups, or use groupSize)",
            groupSize: "target members per group (op=groups, or use groupCount)",
            groupNames: "one distinct name per group (op=groups)",
            notation: "dice notation like \"2d6+3\", \"d20\", \"4d6kh3\" (op=dice)",
            sides: "die faces, default 6 (op=dice without notation)",
            modifier: "added to the dice total (op=dice without notation)",
            min: "range low, inclusive (op=number, default 1)",
            max: "range high, inclusive (op=number, default 100)",
            decimals: "decimal places 0-10 (op=number, default 0)",
            seed: "optional reproducibility seed: same seed + same input = same result (any op)",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, randomPick);
}
