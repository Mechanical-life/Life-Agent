// RFC 6902 JSON Patch：apply（严格校验、失败响亮）＋diff（确定性生成）。
// 用途：共享状态同步的 STATE_DELTA（定版 §2.3「snapshot＋JSON Patch delta」）
// 与前端预测式写入的 patch 载体。实现自研（AG-UI 只借语义，台账 #1）。
// 纪律：apply 不修改入参（先深拷贝）；路径不存在/类型不符一律抛
// PatchError，不静默跳过——状态同步宁可炸响也不能漂移。

import { setOwn } from "../runtime/set-own.js"; /* D133 */
import { hasOwn } from "../runtime/has-own.js"; /* D201 */
import { objectValues } from "../runtime/object-values.js"; /* D205 */
import { numberIsNaN } from "../runtime/number-is-nan.js"; /* D210 */
import { objectGetPrototypeOf } from "../runtime/object-get-prototype-of.js"; /* D227 */

export interface PatchOp {
  op: "add" | "remove" | "replace" | "test";
  path: string;
  value?: unknown;
}

export class PatchError extends Error {
  readonly path: string;
  constructor(message: string, path: string) {
    super(message);
    this.name = "PatchError";
    this.path = path;
  }
}

/** JSON 深拷贝（状态文档只含 JSON 值）。 */
export function deepClone<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

/** JSON 值深相等（对象键序无关；diff 与对平断言共用口径）。
 * loop88: NaN 与 NaN 视为相等——否则 diffPatch(NaN,NaN) 每轮产出
 * replace null，状态被静默改写且永不对平。 */
export function jsonEquals(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number" && numberIsNaN(a) && numberIsNaN(b)) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => jsonEquals(item, b[i]));
  }
  if (typeof a === "object") {
    const aObj = a as Record<string, unknown>;
    const bObj = b as Record<string, unknown>;
    const aKeys = Object.keys(aObj);
    const bKeys = Object.keys(bObj);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every(
      (key) => hasOwn(bObj, key) && jsonEquals(aObj[key], bObj[key]),
    );
  }
  return false;
}

function escapeSegment(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

function parsePointer(path: string): string[] {
  if (path === "") return [];
  if (!path.startsWith("/")) {
    throw new PatchError(`invalid JSON pointer "${path}": must be empty or start with "/"`, path);
  }
  return path
    .slice(1)
    .split("/")
    .map((segment) => {
      // loop88: RFC 6901 只许 ~0/~1；~2、尾 ~ 等坏转义原样当字面键
      // 会让坏指针静默命中同名字面键，须响亮拒。
      if (/~(?![01])/.test(segment)) {
        throw new PatchError(`invalid "~" escape in JSON pointer "${path}"`, path);
      }
      return segment.replace(/~1/g, "/").replace(/~0/g, "~");
    });
}

/** loop88: 严格 JSON 值判定（状态文档口径）：有限数、字符串、布尔、
 * null、数组、普通对象（原型为 Object/null）；undefined/NaN/Infinity/
 * BigInt/函数/Date/Map/Set/循环引用一律非 JSON——deepClone 对它们
 * 静默改形（NaN→null、Map→{}、undefined 键消失），patch 值入境前拒。 */
function isJsonValue(value: unknown, seen = new Set<object>()): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object") return false;
  if (seen.has(value)) return false;
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.every((item) => isJsonValue(item, seen));
    const proto = objectGetPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return false;
    return objectValues(value as Record<string, unknown>).every((item) => isJsonValue(item, seen));
  } catch {
    return false; // throwing getter 等：不可读即非 JSON
  } finally {
    seen.delete(value);
  }
}

function arrayIndex(segment: string, length: number, path: string, allowEnd: boolean): number {
  if (segment === "-") {
    if (allowEnd) return length;
    throw new PatchError(`"-" is only valid for add at "${path}"`, path);
  }
  if (!/^(0|[1-9]\d*)$/.test(segment)) {
    throw new PatchError(`invalid array index "${segment}" at "${path}"`, path);
  }
  const index = Number(segment);
  if (index > length || (!allowEnd && index === length)) {
    throw new PatchError(`array index ${index} out of bounds (length ${length}) at "${path}"`, path);
  }
  return index;
}

function applyOp(doc: unknown, op: PatchOp): unknown {
  const segments = parsePointer(op.path);
  if (segments.length === 0) {
    // 根路径：add/replace 换整文档；remove 根不允许（状态文档恒存在）。
    if (op.op === "remove") throw new PatchError("cannot remove the document root", op.path);
    if (op.op === "test") {
      if (!jsonEquals(doc, op.value)) {
        throw new PatchError(`test failed at "${op.path}": document root differs`, op.path);
      }
      return doc;
    }
    return deepClone(op.value);
  }
  let parent: unknown = doc;
  for (let i = 0; i < segments.length - 1; i++) {
    const segment = segments[i]!;
    if (Array.isArray(parent)) {
      parent = parent[arrayIndex(segment, parent.length, op.path, false)];
    } else if (parent !== null && typeof parent === "object") {
      const record = parent as Record<string, unknown>;
      if (!hasOwn(record, segment)) {
        throw new PatchError(`path "${op.path}" does not exist (missing "${segment}")`, op.path);
      }
      parent = record[segment];
    } else {
      throw new PatchError(`path "${op.path}" traverses a non-container value`, op.path);
    }
  }
  const last = segments[segments.length - 1]!;
  if (Array.isArray(parent)) {
    if (op.op === "add") {
      parent.splice(arrayIndex(last, parent.length, op.path, true), 0, deepClone(op.value));
    } else if (op.op === "replace") {
      parent[arrayIndex(last, parent.length, op.path, false)] = deepClone(op.value);
    } else if (op.op === "test") {
      const actual = parent[arrayIndex(last, parent.length, op.path, false)];
      if (!jsonEquals(actual, op.value)) {
        throw new PatchError(`test failed at "${op.path}"`, op.path);
      }
    } else {
      parent.splice(arrayIndex(last, parent.length, op.path, false), 1);
    }
    return doc;
  }
  if (parent !== null && typeof parent === "object") {
    const record = parent as Record<string, unknown>;
    if (op.op === "add") {
      setOwn(record, last, deepClone(op.value));
    } else if (op.op === "replace") {
      if (!hasOwn(record, last)) {
        throw new PatchError(`path "${op.path}" does not exist for replace`, op.path);
      }
      setOwn(record, last, deepClone(op.value));
    } else if (op.op === "test") {
      if (!hasOwn(record, last)) {
        throw new PatchError(`path "${op.path}" does not exist for test`, op.path);
      }
      if (!jsonEquals(record[last], op.value)) {
        throw new PatchError(`test failed at "${op.path}"`, op.path);
      }
    } else {
      if (!hasOwn(record, last)) {
        throw new PatchError(`path "${op.path}" does not exist for remove`, op.path);
      }
      delete record[last];
    }
    return doc;
  }
  throw new PatchError(`path "${op.path}" ends in a non-container value`, op.path);
}

/** 顺序应用一组 patch 操作到文档副本，返回新文档；任一操作失败整体抛错（不半途）。 */
export function applyPatch<T>(doc: T, patch: readonly PatchOp[]): T {
  let next: unknown;
  try {
    next = deepClone(doc);
  } catch {
    // loop88: 循环/BigInt 文档原抛裸 TypeError，调用方按 PatchError
    // 兜底时会漏；统一类型化（状态同步宁可炸响也不能漂移）。
    throw new PatchError("document is not JSON-clonable (circular or BigInt)", "");
  }
  for (const op of patch) {
    if (!op || typeof op !== "object" || !["add", "remove", "replace", "test"].includes(op.op) ||
      typeof op.path !== "string") {
      // loop88: 不再 JSON.stringify(op)——循环 op 会在报错路径再抛
      // 裸 TypeError 掩盖真因。
      throw new PatchError("malformed patch operation", String((op as PatchOp | null)?.path));
    }
    if (op.op !== "remove" && !("value" in op)) {
      throw new PatchError(`patch operation "${op.op}" at "${op.path}" requires a value`, op.path);
    }
    if (op.op !== "remove" && !isJsonValue(op.value)) {
      throw new PatchError(`patch operation "${op.op}" at "${op.path}" value is not a JSON value`, op.path);
    }
    next = applyOp(next, op);
  }
  return next as T;
}

/**
 * 确定性 diff：同一对 (before, after) 永远产出同一组操作（对象按
 * before 键序处理删除/变更、按 after 键序处理新增；数组逐位比较＋尾部
 * 增删）。不追求最小 patch，追求可复现——重放/重建必须逐字一致。
 */
export function diffPatch(before: unknown, after: unknown, base = ""): PatchOp[] {
  if (jsonEquals(before, after)) return [];
  const ops: PatchOp[] = [];
  if (
    before !== null && after !== null &&
    typeof before === "object" && typeof after === "object" &&
    !Array.isArray(before) && !Array.isArray(after)
  ) {
    const b = before as Record<string, unknown>;
    const a = after as Record<string, unknown>;
    for (const key of Object.keys(b)) {
      const path = `${base}/${escapeSegment(key)}`;
      // loop88: after 值 undefined ＝ JSON 语义键不存在，产 remove 而非
      // value:undefined 的 replace（applyPatch 现拒非 JSON 值）。
      if (!hasOwn(a, key) || a[key] === undefined) {
        if (b[key] !== undefined) ops.push({ op: "remove", path });
      } else ops.push(...diffPatch(b[key], a[key], path));
    }
    for (const key of Object.keys(a)) {
      if (!hasOwn(b, key) && a[key] !== undefined) {
        ops.push({ op: "add", path: `${base}/${escapeSegment(key)}`, value: deepClone(a[key]) ?? null });
      }
    }
    return ops;
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const shared = Math.min(before.length, after.length);
    for (let i = 0; i < shared; i++) {
      ops.push(...diffPatch(before[i], after[i], `${base}/${i}`));
    }
    // 尾部删除从高位往低位，保证前序操作不移位。
    for (let i = before.length - 1; i >= after.length; i--) {
      ops.push({ op: "remove", path: `${base}/${i}` });
    }
    for (let i = shared; i < after.length; i++) {
      ops.push({ op: "add", path: `${base}/${i}`, value: deepClone(after[i]) ?? null });
    }
    return ops;
  }
  // loop88: undefined/NaN 等非 JSON 叶值归一为 JSON 形（null），产出的
  // patch 恒可被 applyPatch 接受、恒可上线传输。
  ops.push({ op: "replace", path: base, value: deepClone(after) ?? null });
  return ops;
}

/** patch 形状校验（线协议契约面）：是 PatchOp 数组才放行。
 * loop88: 指针语法（空或 / 开头、~ 转义合法）与 value 为 JSON 值
 * 一并校验——原先 "abc" 路径、value:undefined 都放行，到 applyPatch
 * 才炸，契约面与执行面口径不一。 */
export function isPatchArray(value: unknown): value is PatchOp[] {
  if (!Array.isArray(value)) return false;
  return value.every((op) => {
    if (op === null || typeof op !== "object") return false;
    const candidate = op as PatchOp;
    if (!["add", "remove", "replace", "test"].includes(candidate.op)) return false;
    if (typeof candidate.path !== "string") return false;
    try {
      parsePointer(candidate.path);
    } catch {
      return false;
    }
    return candidate.op === "remove" || ("value" in candidate && isJsonValue(candidate.value));
  });
}
