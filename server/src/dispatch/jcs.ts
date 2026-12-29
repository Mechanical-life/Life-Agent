// JCS（RFC 8785 JSON Canonicalization Scheme）规范化（T-31 F5）：
// 为 A2A 签名 Agent Card 提供确定性序列化。按 RFC 8785 算法新写
// ——框架既有的 stableStringify（tools/validate.ts）语义接近但
// 不等同（数字与字符串转义规则不同），裁定明令不许冒充复用。
// 规则要点：对象键按 UTF-16 码元序排序；字符串用 JSON 最小转义
// （\" \\ \b \f \n \r \t，其余控制符 \u00xx 小写十六进制）；
// 数字用 ECMAScript Number::toString（最短往返，与 JS 原生
// JSON.stringify 的数字输出同源——RFC 8785 正是引用该算法）；
// 数组保序；无空白。NaN/Infinity/undefined 不是 JSON 值，响亮抛错。

/** 把一个 JS 值规范化为 JCS 字符串。非 JSON 值（undefined/函数/符号/非有限数）抛 TypeError。 */
const MAX_JCS_DEPTH = 512;

export function canonicalizeJson(value: unknown): string {
  return canonicalizeInner(value, new Set(), 0);
}

function canonicalizeInner(value: unknown, seen: Set<object>, depth: number): string {
  if (depth > MAX_JCS_DEPTH) {
    throw new TypeError(`JCS: nesting deeper than ${MAX_JCS_DEPTH} is not a JSON value`);
  }
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "number": {
      if (!Number.isFinite(value)) {
        throw new TypeError(`JCS: non-finite number is not a JSON value: ${value}`);
      }
      // -0 在 RFC 8785 中序列化为 "0"；JSON.stringify 同此。
      return JSON.stringify(value);
    }
    case "string":
      return serializeString(value);
    case "object": {
      if (seen.has(value)) {
        throw new TypeError("JCS: circular structure is not a JSON value");
      }
      seen.add(value);
      try {
      if (Array.isArray(value)) {
        // 稀疏数组 map 跳洞会产出非法 JSON（[1,,3]）；数组上的
        // 额外自有键 JSON 语义会静默丢弃，签名面一律响亮拒。
        if (Object.keys(value).length !== value.length) {
          throw new TypeError("JCS: sparse array or array with extra keys is not a JSON value");
        }
        const parts: string[] = [];
        for (let i = 0; i < value.length; i++) {
          parts.push(canonicalizeInner(value[i], seen, depth + 1));
        }
        return `[${parts.join(",")}]`;
      }
      // Date/Map/Set/类实例无自有枚举键时会静默规范化成 {}，
      // 不同值同签名——只收普通对象（原型 Object 或 null）。
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) {
        throw new TypeError("JCS: non-plain object is not a JSON value");
      }
      if (Object.getOwnPropertySymbols(value).length > 0) {
        throw new TypeError("JCS: symbol keys are not JSON values");
      }
      const record = value as Record<string, unknown>;
      // UTF-16 码元序：JS 默认字符串比较正是按码元序。
      const keys = Object.keys(record).sort();
      const parts: string[] = [];
      for (const key of keys) {
        const item = record[key];
        if (item === undefined) {
          throw new TypeError(`JCS: undefined value at key "${key}" is not a JSON value`);
        }
        parts.push(`${serializeString(key)}:${canonicalizeInner(item, seen, depth + 1)}`);
      }
      return `{${parts.join(",")}}`;
      } finally {
        seen.delete(value);
      }
    }
    default:
      throw new TypeError(`JCS: value of type ${typeof value} is not a JSON value`);
  }
}

/** RFC 8785 字符串序列化：最小转义集＋控制符 \u00xx（小写十六进制）。 */
function serializeString(value: string): string {
  let out = '"';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    switch (code) {
      case 0x22:
        out += '\\"';
        break;
      case 0x5c:
        out += "\\\\";
        break;
      case 0x08:
        out += "\\b";
        break;
      case 0x0c:
        out += "\\f";
        break;
      case 0x0a:
        out += "\\n";
        break;
      case 0x0d:
        out += "\\r";
        break;
      case 0x09:
        out += "\\t";
        break;
      default:
        if (code < 0x20) {
          out += `\\u${code.toString(16).padStart(4, "0")}`;
        } else if (
          code >= 0xd800 && code <= 0xdfff &&
          !(code <= 0xdbff && i + 1 < value.length &&
            value.charCodeAt(i + 1) >= 0xdc00 && value.charCodeAt(i + 1) <= 0xdfff) &&
          !(code >= 0xdc00 && i > 0 &&
            value.charCodeAt(i - 1) >= 0xd800 && value.charCodeAt(i - 1) <= 0xdbff)
        ) {
          // 孤代理原样输出时 UTF-8 编码与 U+FFFD 碰撞（不同串
          // 同签名字节）；按 JSON.stringify 的 well-formed 口径
          // 转义 \udXXX，往返逐字保留且字节唯一。
          out += `\\u${code.toString(16).padStart(4, "0")}`;
        } else {
          out += value[i];
        }
    }
  }
  return out + '"';
}
