// 文本工具协议（T-230 U2 子件 A）：给「chat 模板结构化、但原生
// 工具调用通道不可靠/不存在」的模型一条框架自有的文本回退路。
// 框架只定版一种输出格式（fenced tool_call 块）；他家方言（裸
// JSON、XML-ish）只作容错输入、解析时标注 dialect 供调用方落
// 事件，永不作为框架的输出标准教给模型。
//
// 本模块是纯函数面：渲染协议段、渲染工具结果块、解析模型文本、
// 伪调用形态检测。执行、审批、纠正重试都在循环侧——解析失败只
// 回 malformed＋issues，由循环侧决定发纠正要求还是收尾。
//
// 安全纪律（fail-closed）：
// - knownTools 之外的名字一律 malformed，绝不产出调用——模型
//   编造的工具名不许滑进分发面；
// - 任一调用块坏掉整批 malformed，不执行半批（并行批的语义是
//   原子意图，半批执行会让模型对世界状态的认知与真实脱节）；
// - 单消息调用数与单块长度有硬上限，超限 malformed；
// - 正文里仅提及/引用格式（行内代码、非 tool_call 的 fenced
//   示例）不触发解析，普通正文恒为 none。

import { repairToolArgs39 } from "../../access/tool-args-repair.js"; /* loopcont40 */
import { isPlainObject } from "../../runtime/is-plain-object.js"; /* D75 */

/** 文本协议版本：段文本或解析语义任何变更必须 +1。 */
export const TEXT_PROTOCOL_VERSION = 2;

/** 单条消息并行调用上限（与原生工具面同量级，防失控刷屏）。 */
export const TEXT_PROTOCOL_MAX_CALLS = 16;

/** 单个调用块内容字符上限（防超长块把解析与落账面拖垮）。 */
export const TEXT_PROTOCOL_MAX_BLOCK_CHARS = 65_536;

/**
 * 调用表面形态标注：framework＝框架定版格式；bare-json＝裸 JSON
 * 对象（无 fence、或键名变体 {tool,args}、或 arguments 被二次
 * 编码成字符串——凡偏离定版形状但可无歧义还原者都记此档，诚实
 * 反映「模型没按定版格式说话」）；xml-ish＝XML 形态方言。
 */
export type TextProtocolDialect = "framework" | "bare-json" | "xml-ish";

export interface TextProtocolCall {
  name: string;
  arguments: Record<string, unknown>;
  dialect: TextProtocolDialect;
}

export type TextProtocolParse =
  | { kind: "calls"; calls: TextProtocolCall[]; prose: string }
  | { kind: "none" }
  | { kind: "malformed"; issues: string[]; dialect?: TextProtocolDialect };

export interface TextProtocolToolDef {
  name: string;
  description?: string;
  parameters: Record<string, unknown>;
}

/**
 * 渲染拼进系统提示的协议段：讲清何时用工具、何时直接答、定版
 * 调用格式、多 block 并行、tool_result 回读、格式错误会被要求
 * 纠正、不许散文式调用与伪造结果；附工具目录（每工具一行，
 * args 为 JSON schema 紧凑形）。deferredCount>0 时说明其余工具
 * 经 tool_search 按名/关键词加载后才可调用。
 */
export function renderTextProtocolSegment(
  defs: readonly TextProtocolToolDef[],
  options: { deferredCount?: number; toolSearchName?: string } = {},
): string {
  const lines: string[] = [
    `## Tool use (text protocol v${TEXT_PROTOCOL_VERSION})`,
    "",
    "You can call tools by emitting fenced blocks in your reply. Use a tool when the task needs information or actions you cannot produce from the conversation alone (reading or changing files, running commands, fetching data, and the like). Answer directly, with no tool block, when you already have everything you need.",
    "",
    "To call a tool, emit exactly this shape — a fenced block whose info string is `tool_call`, containing one JSON object with the tool name and its arguments:",
    "",
    "```tool_call",
    '{"name":"<tool name>","arguments":{"<arg>":"<value>"}}',
    "```",
    "",
    "Rules:",
    "- One block calls one tool. Emit several blocks in one message to call several tools in parallel; they run together and all results come back before your next step.",
    "- Short prose outside the blocks is allowed (for example one line saying what you are about to do), but the call itself must be the block — never describe a call in prose instead of emitting it, and never invent or guess a tool result.",
    "- `arguments` must be a JSON object matching the tool's args schema below. Use only tool names from the catalog; do not invent tools or argument names.",
    "- After your blocks run, the results come back as `tool_result` fenced blocks carrying the tool name, a call id, a status (`ok`, `error`, or `denied`), and the result text. Read them and continue; a denied or failed call is information, not a dead end — adapt or explain.",
    "- If a block is malformed (bad JSON, unknown tool, wrong argument shape), nothing runs and you will be asked to correct it. Re-emit the corrected block instead of apologizing at length.",
    "",
    "Available tools:",
  ];
  if (defs.length === 0) {
    lines.push("- (none loaded)");
  } else {
    for (const def of defs) {
      const desc = def.description?.trim();
      lines.push(
        `- ${def.name}:${desc ? ` ${desc}` : ""} args=${JSON.stringify(def.parameters)}`,
      );
    }
  }
  const deferred = options.deferredCount ?? 0;
  if (deferred > 0) {
    const searchName = options.toolSearchName ?? "tool_search";
    lines.push(
      "",
      `${deferred} more tool(s) exist but are not loaded yet. To load one, call \`${searchName}\` with exact tool names and/or search keywords; the loaded tools' definitions come back in the ${searchName} result, and you can call them the same way from your next step. Do not call a tool that is not in the catalog above and has not been loaded.`,
    );
  }
  return lines.join("\n");
}

/**
 * 渲染单个工具结果回读块（循环侧拼进下一条 user/system 消息）。
 * text 原样进 JSON 字符串——转义交给 JSON.stringify，块内出现
 * 反引号围栏也不会破形。
 */
export function renderToolResultBlock(input: {
  name: string;
  callId: string;
  status: string;
  text: string;
}): string {
  const payload = JSON.stringify({
    name: input.name,
    callId: input.callId,
    status: input.status,
    text: input.text,
  });
  return "```tool_result\n" + payload + "\n```";
}

// ---------------------------------------------------------------------------
// 解析
// ---------------------------------------------------------------------------

interface ExtractedCall {
  call?: TextProtocolCall;
  issues: string[];
}

/**
 * 从已解析的 JSON 对象提取调用（定版形 {name,arguments} 与键名
 * 变体 {tool,args}）。baseDialect 是表面形态档；用了变体键名或
 * arguments 二次编码时降记 bare-json（偏离定版形状、须留痕）。
 * requireArguments：裸 JSON / 非 tool_call fence 场景下要求
 * arguments 键在场才算调用意图（防正文 JSON 误触发）；定版
 * fence 内缺省 arguments 按空对象容忍（无参工具的常见写法）。
 */
function extractCall(
  obj: Record<string, unknown>,
  knownTools: ReadonlySet<string>,
  baseDialect: TextProtocolDialect,
  options: { requireArguments: boolean },
): ExtractedCall {
  const issues: string[] = [];
  let dialect = baseDialect;
  const hasName = "name" in obj;
  const hasTool = "tool" in obj;
  if (hasName && hasTool && obj.name !== obj.tool) {
    issues.push('ambiguous tool name: both "name" and "tool" present with different values');
    return { issues };
  }
  if (hasTool && !hasName) dialect = "bare-json";
  const rawName = hasName ? obj.name : obj.tool;
  if (typeof rawName !== "string" || rawName.trim() === "") {
    issues.push('tool call is missing a string "name"');
    return { issues };
  }
  const name = rawName.trim();
  if (!knownTools.has(name)) {
    issues.push(`unknown tool "${name}" (not in the loaded tool catalog)`);
    return { issues };
  }
  const hasArguments = "arguments" in obj;
  const hasArgs = "args" in obj;
  if (hasArgs && !hasArguments) dialect = "bare-json";
  if (!hasArguments && !hasArgs) {
    if (options.requireArguments) {
      // 裸形无 arguments 键：不算调用意图，调用方按普通正文处理。
      return { issues: [] };
    }
    return { call: { name, arguments: {}, dialect }, issues };
  }
  let rawArgs: unknown = hasArguments ? obj.arguments : obj.args;
  if (typeof rawArgs === "string") {
    // 二次编码容错：arguments 被写成 JSON 字符串时尝试还原。
    // loopcont40: deterministic repair (fences/single quotes) too —
    // payload span only, schema validation + approval still apply.
    const fixed40 = repairToolArgs39(rawArgs);
    if (fixed40) {
      rawArgs = fixed40.args;
      dialect = "bare-json";
    } else {
      issues.push(`arguments for tool "${name}" is a string that is not valid JSON`);
      return { issues };
    }
  }
  if (!isPlainObject(rawArgs)) {
    issues.push(
      `arguments for tool "${name}" must be a JSON object, got ${
        Array.isArray(rawArgs) ? "array" : rawArgs === null ? "null" : typeof rawArgs
      }`,
    );
    return { issues };
  }
  return { call: { name, arguments: rawArgs, dialect }, issues };
}

/** 解析一段 JSON 文本为调用；parse 失败/非对象按 intent 强度决定 issue 或静默。 */
function parseJsonCall(
  jsonText: string,
  knownTools: ReadonlySet<string>,
  baseDialect: TextProtocolDialect,
  options: { requireArguments: boolean; intent: "explicit" | "shape" },
): ExtractedCall & { intent: boolean } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    /* loopcont40: explicit tool_call blocks get one deterministic
       repair pass (single quotes/trailing commas/fences) before
       malformed; shape-intent prose is never repaired into a call. */
    const fixed40 = options.intent === "explicit" ? repairToolArgs39(jsonText) : null;
    if (fixed40) {
      parsed = fixed40.args;
    } else if (options.intent === "explicit") {
      return {
        issues: [`tool call block is not valid JSON: ${err instanceof Error ? err.message : String(err)}`],
        intent: true,
      };
    } else {
      return { issues: [], intent: false };
    }
  }
  if (!isPlainObject(parsed)) {
    if (options.intent === "explicit") {
      return { issues: ["tool call block must contain one JSON object"], intent: true };
    }
    return { issues: [], intent: false };
  }
  // shape 意图（裸 JSON / 非定版 fence）：只有 name/tool 命中已知
  // 工具才算意图，未知名字按普通正文 JSON 放过（防示例误触发）；
  // explicit 意图（定版 fence / XML 块）未知名字是 malformed。
  if (options.intent === "shape") {
    const rawName = "name" in parsed ? parsed.name : parsed.tool;
    if (typeof rawName !== "string" || !knownTools.has(rawName.trim())) {
      return { issues: [], intent: false };
    }
    if (!("arguments" in parsed) && !("args" in parsed)) {
      return { issues: [], intent: false };
    }
  }
  const extracted = extractCall(parsed, knownTools, baseDialect, options);
  return { ...extracted, intent: true };
}

interface Chunk {
  type: "text" | "fence";
  /** text：原文；fence：完整原文（含围栏行）。 */
  raw: string;
  /** fence 的 info string（trim 后原文）；text 为空串。 */
  info: string;
  /** fence 内容（围栏行之间）；text 为原文。 */
  content: string;
  /** fence 是否闭合；text 恒 true。 */
  closed: boolean;
}

/** 按行扫 fenced block（``` 起、``` 闭；闭合围栏不许带 info）。 */
function splitFences(text: string): Chunk[] {
  const lines = text.split("\n");
  const chunks: Chunk[] = [];
  let textBuf: string[] = [];
  const flushText = () => {
    if (textBuf.length > 0) {
      const raw = textBuf.join("\n");
      chunks.push({ type: "text", raw, info: "", content: raw, closed: true });
      textBuf = [];
    }
  };
  let i = 0;
  while (i < lines.length) {
    const open = /^([ \t]{0,3})(`{3,})([^`]*)$/.exec(lines[i]!);
    if (!open) {
      textBuf.push(lines[i]!);
      i += 1;
      continue;
    }
    const fenceLen = open[2]!.length;
    const info = open[3]!.trim();
    const contentLines: string[] = [];
    let j = i + 1;
    let closed = false;
    while (j < lines.length) {
      const close = /^[ \t]{0,3}(`{3,})[ \t]*$/.exec(lines[j]!);
      if (close && close[1]!.length >= fenceLen) {
        closed = true;
        break;
      }
      contentLines.push(lines[j]!);
      j += 1;
    }
    flushText();
    const rawLines = lines.slice(i, closed ? j + 1 : lines.length);
    chunks.push({
      type: "fence",
      raw: rawLines.join("\n"),
      info,
      content: contentLines.join("\n"),
      closed,
    });
    i = closed ? j + 1 : lines.length;
  }
  flushText();
  return chunks;
}

/** DSML 方言归一（T-230 U6 实打挖出）：DeepSeek 系模型在文本协议
 * 形态第二步起常滑回自家 DSML 标记（<｜｜DSML｜｜ calls>…），U2
 * 容错面未覆盖——调用被当正文收尾、run 静默完成实则没做。归一为
 * function_calls 形后走同一解析/校验/分发管线，dialect 仍记
 * xml-ish 落事件；输出标准不变（框架仍只教 fenced tool_call）。 */
export function normalizeDsmlDialect(text: string): string {
  if (!text.includes("DSML")) return text;
  return text
    .replace(/<\s*｜｜DSML｜｜\s*calls\s*>/g, "<function_calls>")
    .replace(/<\/\s*｜｜DSML｜｜\s*calls\s*>/g, "</function_calls>")
    .replace(/<\s*｜｜DSML｜｜\s*invoke\s+name="([^"]+)"\s*>/g, '<invoke name="$1">')
    .replace(/<\/\s*｜｜DSML｜｜\s*invoke\s*>/g, "</invoke>")
    .replace(/<\s*｜｜DSML｜｜\s*parameter\s+name="([^"]+)"[^>]*>/g, '<parameter name="$1">')
    .replace(/<\/\s*｜｜DSML｜｜\s*parameter\s*>/g, "</parameter>");
}

const XML_TOOL_CALL_RE = /<tool_call>([\s\S]*?)<\/tool_call>/g;
const XML_FUNCTION_CALLS_RE = /<function_calls>([\s\S]*?)<\/function_calls>/g;
const XML_INVOKE_RE = /<invoke\s+name="([^"]+)"\s*>([\s\S]*?)<\/invoke>/g;
const XML_PARAMETER_RE = /<parameter\s+name="([^"]+)"\s*>([\s\S]*?)<\/parameter>/g;

interface TextScanResult {
  calls: TextProtocolCall[];
  issues: string[];
  dialect: TextProtocolDialect | undefined;
  prose: string;
}

/** 解析 function_calls 块内的 invoke 列表。 */
function parseFunctionCalls(
  inner: string,
  knownTools: ReadonlySet<string>,
): { calls: TextProtocolCall[]; issues: string[] } {
  const calls: TextProtocolCall[] = [];
  const issues: string[] = [];
  let matched = 0;
  for (const invoke of inner.matchAll(XML_INVOKE_RE)) {
    matched += 1;
    const name = invoke[1]!.trim();
    if (!knownTools.has(name)) {
      issues.push(`unknown tool "${name}" (not in the loaded tool catalog)`);
      continue;
    }
    const args: Record<string, unknown> = {};
    for (const param of invoke[2]!.matchAll(XML_PARAMETER_RE)) {
      const rawValue = param[2]!.trim().replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, "$1");
      try {
        args[param[1]!] = JSON.parse(rawValue);
      } catch {
        args[param[1]!] = rawValue;
      }
    }
    calls.push({ name, arguments: args, dialect: "xml-ish" });
  }
  if (matched === 0) {
    issues.push("function_calls block contains no <invoke> element");
  }
  return { calls, issues };
}

/**
 * 裸 JSON 扫描：整段（段落）或独立成行的一行 JSON 对象，且
 * name 命中已知工具、带 arguments/args 键，才认作调用；其余
 * 原样留作正文。段落以 { 开头、含已知工具的 name 字段但 JSON
 * 坏掉（截断/语法错）记 malformed——那是明确的调用意图。
 */
function scanBareJson(
  text: string,
  knownTools: ReadonlySet<string>,
): { calls: TextProtocolCall[]; issues: string[]; prose: string } {
  const calls: TextProtocolCall[] = [];
  const issues: string[] = [];
  const paragraphs = text.split(/(\n[ \t]*\n)/);
  const kept: string[] = [];
  for (const part of paragraphs) {
    const trimmed = part.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      const result = parseJsonCall(trimmed, knownTools, "bare-json", {
        requireArguments: true,
        intent: "shape",
      });
      if (result.intent) {
        issues.push(...result.issues);
        if (result.call) calls.push(result.call);
        continue; // 调用段不进 prose
      }
      // 合法 JSON 但非调用形（无 arguments / 未知名字）：正文。
      // JSON 坏但点名已知工具：调用意图明确，记 malformed。
      let jsonValid = true;
      try {
        JSON.parse(trimmed);
      } catch {
        jsonValid = false;
      }
      const nameMatch = jsonValid
        ? null
        : /"(?:name|tool)"\s*:\s*"([^"]+)"/.exec(trimmed);
      if (nameMatch && knownTools.has(nameMatch[1]!.trim())) {
        issues.push(
          `bare JSON tool call for "${nameMatch[1]!.trim()}" is not valid JSON (possibly truncated)`,
        );
        continue;
      }
      kept.push(part);
      continue;
    }
    // 段落内独立成行的单行 JSON 调用。
    const lines = part.split("\n");
    const keptLines: string[] = [];
    for (const line of lines) {
      const t = line.trim();
      if (t.startsWith("{") && t.endsWith("}")) {
        const result = parseJsonCall(t, knownTools, "bare-json", {
          requireArguments: true,
          intent: "shape",
        });
        if (result.intent) {
          issues.push(...result.issues);
          if (result.call) calls.push(result.call);
          continue;
        }
      }
      keptLines.push(line);
    }
    kept.push(keptLines.join("\n"));
  }
  return { calls, issues, prose: kept.join("") };
}

/** 文本块（fence 外）扫描：XML-ish 方言与裸 JSON，按出现顺序产出。 */
function scanTextChunk(
  rawText: string,
  knownTools: ReadonlySet<string>,
): TextScanResult {
  const text = normalizeDsmlDialect(rawText);
  const calls: TextProtocolCall[] = [];
  const issues: string[] = [];
  let dialect: TextProtocolDialect | undefined;
  const proseParts: string[] = [];

  // 先定位 XML 块（两种形），其余间隙走裸 JSON 扫描，保持顺序。
  interface Span {
    start: number;
    end: number;
    kind: "tool_call" | "function_calls";
    inner: string;
  }
  const spans: Span[] = [];
  for (const m of text.matchAll(XML_TOOL_CALL_RE)) {
    spans.push({ start: m.index, end: m.index + m[0].length, kind: "tool_call", inner: m[1]! });
  }
  for (const m of text.matchAll(XML_FUNCTION_CALLS_RE)) {
    spans.push({
      start: m.index,
      end: m.index + m[0].length,
      kind: "function_calls",
      inner: m[1]!,
    });
  }
  spans.sort((a, b) => a.start - b.start);

  // 未闭合的 XML 开标签＝截断的调用意图（已闭合的已被 span 吃掉）。
  const withoutSpans = (() => {
    let out = "";
    let cursor = 0;
    for (const span of spans) {
      if (span.start < cursor) continue;
      out += text.slice(cursor, span.start);
      cursor = span.end;
    }
    return out + text.slice(cursor);
  })();
  if (/<tool_call>|<function_calls>/.test(withoutSpans)) {
    issues.push("XML tool call block is not closed (truncated)");
    dialect = "xml-ish";
  }

  let cursor = 0;
  const scanGap = (gap: string) => {
    if (gap === "") return;
    const bare = scanBareJson(gap, knownTools);
    calls.push(...bare.calls);
    issues.push(...bare.issues);
    if (bare.calls.length > 0 || bare.issues.length > 0) dialect ??= "bare-json";
    proseParts.push(bare.prose);
  };
  for (const span of spans) {
    if (span.start < cursor) continue; // 重叠 span（嵌套形）以先到者为准
    scanGap(text.slice(cursor, span.start));
    cursor = span.end;
    dialect ??= "xml-ish";
    if (span.inner.length > TEXT_PROTOCOL_MAX_BLOCK_CHARS) {
      issues.push(
        `tool call block exceeds ${TEXT_PROTOCOL_MAX_BLOCK_CHARS} characters`,
      );
      continue;
    }
    if (span.kind === "tool_call") {
      const result = parseJsonCall(span.inner.trim(), knownTools, "xml-ish", {
        requireArguments: false,
        intent: "explicit",
      });
      issues.push(...result.issues);
      if (result.call) calls.push(result.call);
    } else {
      const result = parseFunctionCalls(span.inner, knownTools);
      issues.push(...result.issues);
      calls.push(...result.calls);
    }
  }
  scanGap(text.slice(cursor));
  return { calls, issues, dialect, prose: proseParts.join("") };
}

/**
 * 解析模型一条消息里的文本协议调用。判别联合：
 * - calls：至少一个合法调用，prose 为剔除调用块后的正文（trim）；
 * - none：无调用意图迹象（普通正文，含仅提及/引用格式示例）；
 * - malformed：有调用意图但解析/校验失败（整批不产出调用）。
 */
export function parseTextProtocolCalls(
  text: string,
  knownTools: ReadonlySet<string>,
): TextProtocolParse {
  const calls: TextProtocolCall[] = [];
  const issues: string[] = [];
  let dialect: TextProtocolDialect | undefined;
  const proseParts: string[] = [];

  for (const chunk of splitFences(text)) {
    if (chunk.type === "text") {
      const scanned = scanTextChunk(chunk.content, knownTools);
      calls.push(...scanned.calls);
      issues.push(...scanned.issues);
      dialect ??= scanned.dialect;
      proseParts.push(scanned.prose);
      continue;
    }
    const info = chunk.info.toLowerCase();
    if (info === "tool_call") {
      dialect ??= "framework";
      if (!chunk.closed) {
        issues.push("tool_call block is not closed (truncated)");
        continue;
      }
      if (chunk.content.length > TEXT_PROTOCOL_MAX_BLOCK_CHARS) {
        issues.push(`tool call block exceeds ${TEXT_PROTOCOL_MAX_BLOCK_CHARS} characters`);
        continue;
      }
      const result = parseJsonCall(chunk.content.trim(), knownTools, "framework", {
        requireArguments: false,
        intent: "explicit",
      });
      issues.push(...result.issues);
      if (result.call) calls.push(result.call);
      continue;
    }
    // 非定版 fence（如 ```json）：内容恰为已知工具调用形才认
    // （bare-json 方言），否则是正文示例，原样保留。
    if (chunk.closed && chunk.content.length <= TEXT_PROTOCOL_MAX_BLOCK_CHARS) {
      const result = parseJsonCall(chunk.content.trim(), knownTools, "bare-json", {
        requireArguments: true,
        intent: "shape",
      });
      if (result.intent) {
        dialect ??= "bare-json";
        issues.push(...result.issues);
        if (result.call) calls.push(result.call);
        continue;
      }
    }
    proseParts.push(chunk.raw);
  }

  if (calls.length > TEXT_PROTOCOL_MAX_CALLS) {
    issues.push(
      `too many tool calls in one message: ${calls.length} > ${TEXT_PROTOCOL_MAX_CALLS}`,
    );
  }
  if (issues.length > 0) {
    return { kind: "malformed", issues, ...(dialect ? { dialect } : {}) };
  }
  if (calls.length === 0) return { kind: "none" };
  const prose = proseParts.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { kind: "calls", calls, prose };
}

/**
 * 伪调用形态检测（供原生工具形态下识别「模型把调用写成了正文」）：
 * 整段正文主体是一个调用块（定版 fence / XML 形 / 裸调用 JSON）
 * 时 true；长篇讨论中嵌一个示例块时 false。判据：剔除调用块后
 * prose <= 200 字符或 <= 全文 20%。无已知工具表可用，故裸 JSON
 * 只按形状（{name:字符串, arguments:对象}）判，不验工具名。
 */
export function looksLikeTextProtocolAttempt(rawText: string): boolean {
  const text = normalizeDsmlDialect(rawText);
  const spans: Array<{ start: number; end: number }> = [];
  // 定版 fence：按行定位开/闭围栏。
  const lines = text.split("\n");
  let offset = 0;
  let fenceStart = -1;
  let fenceLen = 0;
  for (const line of lines) {
    const lineEnd = offset + line.length;
    if (fenceStart < 0) {
      const open = /^[ \t]{0,3}(`{3,})([^`]*)$/.exec(line);
      if (open && open[2]!.trim().toLowerCase() === "tool_call") {
        fenceStart = offset;
        fenceLen = open[1]!.length;
      }
    } else {
      const close = /^[ \t]{0,3}(`{3,})[ \t]*$/.exec(line);
      if (close && close[1]!.length >= fenceLen) {
        spans.push({ start: fenceStart, end: lineEnd });
        fenceStart = -1;
      }
    }
    offset = lineEnd + 1;
  }
  if (fenceStart >= 0) spans.push({ start: fenceStart, end: text.length });
  for (const m of text.matchAll(XML_TOOL_CALL_RE)) {
    spans.push({ start: m.index, end: m.index + m[0].length });
  }
  for (const m of text.matchAll(XML_FUNCTION_CALLS_RE)) {
    spans.push({ start: m.index, end: m.index + m[0].length });
  }
  // 裸调用 JSON 段落（形状判据）。
  let cursor = 0;
  for (const part of text.split(/(\n[ \t]*\n)/)) {
    const trimmed = part.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (
          isPlainObject(parsed) &&
          typeof parsed.name === "string" &&
          isPlainObject(parsed.arguments)
        ) {
          const start = text.indexOf(trimmed, cursor);
          if (start >= 0) spans.push({ start, end: start + trimmed.length });
        }
      } catch {
        // 坏 JSON 段落不作形态证据（无工具表无法区分正文示例）。
      }
    }
    cursor += part.length;
  }
  if (spans.length === 0) return false;
  spans.sort((a, b) => a.start - b.start);
  let prose = "";
  let pos = 0;
  for (const span of spans) {
    if (span.start < pos) continue;
    prose += text.slice(pos, span.start);
    pos = span.end;
  }
  prose += text.slice(pos);
  const proseLen = prose.trim().length;
  return proseLen <= 200 || proseLen <= text.length * 0.2;
}
