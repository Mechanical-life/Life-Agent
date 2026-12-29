// 线格式工具名净化（T-31 F9，本轮真模型实测坐实）：
// 框架内部的工具名按命名空间设计——插件工具 `plugin.<id>.<tool>`、
// MCP 工具 `mcp.<server>.<tool>` 都带点号；而 Anthropic/OpenAI 的
// 函数名字符集是 ^[a-zA-Z0-9_-]{1,64}$，点号名出网即被云端拒收
// （T-31 §8.3：真 Claude 上全部插件工具不可用，个别网关还以
// 200＋罐头文本＋usage 全 0 掩盖）。本模块在接入层出网/入网两侧做
// 双向可逆映射：内部名不动、线上名永远合法、回程精确还原。
//
// 映射方案（确定性、无状态优先）：
// - 已合法的名字原样通过（绝大多数内置工具是 snake_case，零影响）。
// - 不合法名字走转义编解码：字母数字与 `-` 原样；`_` 转义为 `_5f`；
//   其余码点 ≤0xFF 转义为 `_`＋两位十六进制；更大的码点转义为
//   `_U`＋六位十六进制。解码带往返校验（解出后重编码必须逐字等于
//   输入），保证普通合法名（如恰含 `_5f` 字样的名字）不会被误解码。
// - 编码后仍超 64 字符的极端长名走别名：`afn_`＋sha256 前 40 位
//   十六进制（确定性，跨请求一致），别名登记在进程内表中供解码。
// - 会话（createWireNameSession）按一次请求的全部工具名建表，
//   额外处理撞名：编码结果与某个合法原名撞车时，合法原名保留，
//   需转义的一方改走别名——同请求内映射严格单射。
import { createHash } from "node:crypto";

/** 云端函数名字符集（Anthropic/OpenAI 共同口径）。 */
export const WIRE_TOOL_NAME_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_WIRE_NAME_LENGTH = 64;
const ALIAS_PREFIX = "afn_";
const ALIAS_REGISTRY_CAP = 1024;

export function isWireLegalToolName(name: string): boolean {
  return WIRE_TOOL_NAME_PATTERN.test(name);
}

function codecEncode(name: string): string {
  let out = "";
  for (const ch of name) {
    const code = ch.codePointAt(0)!;
    if (
      (code >= 0x30 && code <= 0x39) || // 0-9
      (code >= 0x41 && code <= 0x5a) || // A-Z
      (code >= 0x61 && code <= 0x7a) || // a-z
      ch === "-"
    ) {
      out += ch;
    } else if (code <= 0xff) {
      out += `_${code.toString(16).padStart(2, "0")}`;
    } else {
      out += `_U${code.toString(16).padStart(6, "0")}`;
    }
  }
  return out;
}

const HEX2 = /^[0-9a-f]{2}$/;
const HEX6 = /^[0-9a-f]{6}$/;

/**
 * 编解码解码：输入必须是 codecEncode 的产物，否则返回 null。
 * 末尾往返校验（重编码 === 输入）是防误解码的硬保证。
 */
function codecDecode(wire: string): string | null {
  let out = "";
  for (let i = 0; i < wire.length; i++) {
    const ch = wire[i]!;
    if (ch !== "_") {
      out += ch;
      continue;
    }
    const next = wire[i + 1];
    if (next === "U") {
      const hex = wire.slice(i + 2, i + 8);
      if (!HEX6.test(hex)) return null;
      const code = parseInt(hex, 16);
      if (code > 0x10ffff) return null;
      out += String.fromCodePoint(code);
      i += 7;
    } else {
      const hex = wire.slice(i + 1, i + 3);
      if (!HEX2.test(hex)) return null;
      out += String.fromCodePoint(parseInt(hex, 16));
      i += 2;
    }
  }
  if (codecEncode(out) !== wire) return null;
  return out;
}

/* —— 超长别名登记（确定性别名＋进程内反查表） —— */
const aliasToOriginal = new Map<string, string>();
const originalToAlias = new Map<string, string>();

/**
 * loop90: 别名登记收口。会话撞名别名只登记反查（decode），不得
 * 覆盖 originalToAlias——旧实现使 encodeWireToolName(长名) 在一次
 * 会话后永久改口径（跨请求不一致），且会话登记绕过容量封顶。
 */
function registerAlias(alias: string, name: string, canonical: boolean): void {
  if (!aliasToOriginal.has(alias) && aliasToOriginal.size >= ALIAS_REGISTRY_CAP) {
    const oldest = aliasToOriginal.keys().next().value as string;
    const evicted = aliasToOriginal.get(oldest)!;
    aliasToOriginal.delete(oldest);
    if (originalToAlias.get(evicted) === oldest) originalToAlias.delete(evicted);
  }
  aliasToOriginal.set(alias, name);
  if (canonical && !originalToAlias.has(name)) originalToAlias.set(name, alias);
}

function aliasFor(name: string): string {
  const hit = originalToAlias.get(name);
  if (hit) return hit;
  let alias =
    ALIAS_PREFIX + createHash("sha256").update(name, "utf8").digest("hex").slice(0, 40);
  // 哈希前缀撞名（天文级小概率）时确定性追加序号，仍 ≤64。
  let counter = 2;
  while (aliasToOriginal.has(alias) && aliasToOriginal.get(alias) !== name) {
    alias = `${ALIAS_PREFIX}${createHash("sha256").update(`${name}#${counter}`, "utf8").digest("hex").slice(0, 38)}_${counter}`;
    counter++;
  }
  registerAlias(alias, name, true);
  return alias;
}

/** 独立编码（无会话上下文）：合法名原样、转义编码、超长走别名。 */
export function encodeWireToolName(name: string): string {
  if (isWireLegalToolName(name)) return name;
  const encoded = codecEncode(name);
  if (encoded.length <= MAX_WIRE_NAME_LENGTH && encoded !== name) return encoded;
  // encoded === name 只可能发生在名字全由合法字符组成但超 64 字符时。
  return aliasFor(name);
}

/**
 * 独立解码：别名登记 → 转义解码（往返校验） → 原样。
 * 注意字面合法名恰与某编码同形时（如工具真名 `a_2eb`），独立解码
 * 可能误判——同请求内请用会话解码（会话表优先，严格正确）。
 */
export function decodeWireToolName(wire: string): string {
  const fromAlias = aliasToOriginal.get(wire);
  if (fromAlias !== undefined) return fromAlias;
  const decoded = codecDecode(wire);
  if (decoded !== null) return decoded;
  return wire;
}

export interface WireNameSession {
  encode(name: string): string;
  decode(wire: string): string;
}

/**
 * 按一次请求的工具名集合建会话：编码保证在集合内单射——
 * 转义编码与某个合法原名撞车时，合法原名保留其名，需转义的一方
 * 改走别名；解码先查会话表，再回落独立解码。
 */
export function createWireNameSession(originalNames: Iterable<string>): WireNameSession {
  const originals = [...new Set(originalNames)].filter((n) => n.length > 0);
  const wireOf = new Map<string, string>();
  for (const name of originals) wireOf.set(name, encodeWireToolName(name));
  // 撞名处理：同一线上名对应多个原名时，保留「原名 === 线上名」
  // 的一方（合法原名），其余改走别名；别名不得占用本会话已用名。
  const byWire = new Map<string, string[]>();
  for (const [original, wire] of wireOf) {
    const group = byWire.get(wire) ?? [];
    group.push(original);
    byWire.set(wire, group);
  }
  const taken = new Set(wireOf.values());
  for (const [wire, group] of byWire) {
    if (group.length < 2) continue;
    for (const original of group) {
      if (original === wire) continue;
      let alias = aliasFor(original);
      let guard = 2;
      while (taken.has(alias)) {
        alias = `${ALIAS_PREFIX}${createHash("sha256").update(`${original}#s${guard}`, "utf8").digest("hex").slice(0, 38)}_${guard}`;
        guard++;
      }
      registerAlias(alias, original, false);
      taken.add(alias);
      wireOf.set(original, alias);
    }
  }
  const originalOf = new Map<string, string>();
  for (const [original, wire] of wireOf) originalOf.set(wire, original);
  return {
    encode: (name) => wireOf.get(name) ?? encodeWireToolName(name),
    decode: (wire) => originalOf.get(wire) ?? decodeWireToolName(wire),
  };
}

/** 从统一请求收集全部工具名（工具定义＋tool_choice＋历史调用）。 */
export function collectRequestToolNames(request: {
  tools?: { name: string }[];
  toolChoice?: "auto" | "none" | "required" | { name: string };
  messages: { toolCalls?: { name: string }[] }[];
}): string[] {
  const names: string[] = [];
  const push = (name: unknown): void => {
    if (typeof name === "string" && name.length > 0) names.push(name);
  };
  for (const tool of request.tools ?? []) push(tool?.name);
  if (request.toolChoice && typeof request.toolChoice === "object") {
    push(request.toolChoice.name);
  }
  for (const message of request.messages ?? []) {
    for (const call of message?.toolCalls ?? []) push(call?.name);
  }
  return names;
}
