/**
 * 确定性格式噪音分类器（T-84 第二波批二十九，W2-29）。
 *
 * watch 内容变化先过这一层：新旧文本（已过 normalizeWatchContent）
 * 之间的差异若**完全**能被格式模式解释（JSON 键序、行重排、易变
 * 片段掩码），判 noise 不唤醒、不烧判官调用；解释不了整份判非
 * 噪音、放行给目标判官（goal-judge）。保守原则是本模块的立身之
 * 本：任一不同行解释不了 ⇒ 整份非噪音。确定性层对真实信号的
 * 误吞率必须为 0——口径与冻结样本集见 trigger-noise-samples.ts
 * 与 docs/protocol.md §42。
 *
 * 本模块是纯函数：无 IO、无状态、无时钟。掩码集冻结在本文件，
 * 改掩码＝改判噪口径，必须同步样本集与 protocol。
 */
import { canonicalJson } from "./automations.js";

export type FormatNoisePattern =
  | "normalized-equal"
  | "json-reorder"
  | "line-reorder"
  | "volatile-lines";

export interface FormatNoiseVerdict {
  noise: boolean;
  /** noise=true 时命中的模式；noise=false 时缺省。 */
  pattern?: FormatNoisePattern;
}

/* ---------------- 易变片段掩码（冻结集） ----------------
 * 每类易变片段掩成带类别标记的占位符：类别不同不许互相抵消
 * （日期变 UUID 不是噪音）。替换顺序有讲究：追踪参数先行（其
 * 值可能含长串）、UUID 先于裸 hex（UUID 末段是 12 位 hex）、
 * 日期时间先于时刻/日期、13 位时间戳先于 10 位。 */

const TRACKING_PARAM_RE =
  /([?&](?:utm_[A-Za-z0-9_-]+|fbclid|gclid|sid|sessionid|ts|_t)=)[^&#\s]*/g;
const UUID_RE =
  /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g;
const ISO_DATETIME_RE =
  /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?/g;
const ISO_DATE_RE = /\d{4}-\d{2}-\d{2}/g;
const EPOCH_MS_RE = /(?<![0-9])(?:1|2)[0-9]{12}(?![0-9])/g;
const EPOCH_S_RE = /(?<![0-9])(?:1|2)[0-9]{9}(?![0-9])/g;
const CLOCK_RE = /\b\d{1,2}:\d{2}(:\d{2})?\b/g;
// loop91：hex 掩码须含字母——纯数字长串是金额/编号/大整数，不是 hex
// 令牌（9007199254740993 与 …992 曾被当 hex 掩成噪音）。
const HEX_RE = /\b(?=[0-9a-fA-F]*[a-fA-F])[0-9a-fA-F]{12,}\b/g;
const ALNUM_TOKEN_RE = /\b(?=[A-Za-z0-9]{20,}\b)(?=[A-Za-z0-9]*[A-Za-z])(?=[A-Za-z0-9]*[0-9])[A-Za-z0-9]+\b/g;

/** 日期合法性（loop91）：2026-99-99 不是日期，不许被日期掩码吞。 */
function validDate(y: number, m: number, d: number): boolean {
  return m >= 1 && m <= 12 && d >= 1 && d <= (m === 2 ? 29 : [4, 6, 9, 11].includes(m) ? 30 : 31) && y >= 1900 && y <= 2999;
}

function maskVolatile(line: string): string {
  return line
    // 占位符防撞（loop91）：原文自带 \u0001 时先转义，免与掩码占位符
    // 互相抵消把真变化判成噪音。
    .replace(/\u0001/g, "\u0001X")
    .replace(TRACKING_PARAM_RE, "$1\u0001T\u0001")
    .replace(UUID_RE, "\u0001U\u0001")
    .replace(ISO_DATETIME_RE, (s) =>
      validDate(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10)) &&
      +s.slice(11, 13) <= 23 && +s.slice(14, 16) <= 59
        ? "\u0001D\u0001"
        : s,
    )
    .replace(ISO_DATE_RE, (s) =>
      validDate(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10)) ? "\u0001D\u0001" : s,
    )
    .replace(EPOCH_MS_RE, "\u0001E\u0001")
    .replace(EPOCH_S_RE, "\u0001E\u0001")
    // 时刻合法性（loop91）：99:99/88:88 是版本/比分形，不是时刻。
    .replace(CLOCK_RE, (s) => {
      const parts = s.split(":").map(Number);
      return parts[0]! <= 23 && parts[1]! <= 59 && (parts[2] === undefined || parts[2] <= 59)
        ? "\u0001D\u0001"
        : s;
    })
    .replace(HEX_RE, "\u0001H\u0001")
    .replace(ALNUM_TOKEN_RE, "\u0001A\u0001");
}

/* ---------------- 目标词守卫 ----------------
 * goal 里的词是用户钉死的信号词：不同行命中目标词就不许走
 * volatile 判定（防「截止日期」这类时间形信号被日期掩码吞掉）。
 * 拉丁词按整词（≥2 字符）；CJK 连续段按二元组切（中文无词间
 * 空格，整段当一词永远命不中行内短语）。 */

const CJK_RUN_RE = /[一-鿿]+/g;
const WORD_RE = /[A-Za-z0-9]+/g;

export function goalGuardTokens(goal: string): string[] {
  const tokens = new Set<string>();
  for (const word of goal.match(WORD_RE) ?? []) {
    const w = word.toLowerCase();
    if (w.length >= 2) tokens.add(w);
  }
  for (const run of goal.match(CJK_RUN_RE) ?? []) {
    if (run.length === 1) tokens.add(run);
    for (let i = 0; i + 2 <= run.length; i++) tokens.add(run.slice(i, i + 2));
  }
  return [...tokens];
}

function lineHitsGoal(line: string, tokens: readonly string[]): boolean {
  if (!tokens.length) return false;
  const lower = line.toLowerCase();
  return tokens.some((token) => lower.includes(token));
}

/* ---------------- 主分类 ---------------- */

function splitLines(text: string): string[] {
  const lines = text.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function tryParseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(trimmed) as unknown };
  } catch {
    return { ok: false };
  }
}

/**
 * 判定新旧文本差异是否纯属格式噪音。入参应已过
 * normalizeWatchContent；未过也无妨（normalized-equal 模式会
 * 先兜住逐字相同，行尾空白类由调用方的哈希层负责）。
 */
/**
 * JSON 有损形态（loop91）：重复键（JSON.parse 后写覆盖）与 16+ 位整数
 * （超出安全整数、解析即丢精度）下，规范化相等不代表原文相等——
 * {"a":1,"a":2} 与 {"a":2}、9007199254740993 与 …992 不许判噪音。
 * 入参已 JSON.parse 成功，此处只做结构扫描。
 */
function jsonLossy(text: string): boolean {
  let i = 0;
  const skipWs = () => { while (i < text.length && " \t\n\r".includes(text[i]!)) i++; };
  const scanString = (): string => {
    const start = i;
    i++;
    while (i < text.length) {
      if (text[i] === "\\") { i += 2; continue; }
      if (text[i] === '"') { i++; break; }
      i++;
    }
    try { return JSON.parse(text.slice(start, i)) as string; } catch { return text.slice(start, i); }
  };
  const scanValue = (): boolean => {
    skipWs();
    const ch = text[i];
    if (ch === "{") {
      i++;
      const keys = new Set<string>();
      skipWs();
      if (text[i] === "}") { i++; return false; }
      for (;;) {
        skipWs();
        const key = scanString();
        if (keys.has(key)) return true;
        keys.add(key);
        skipWs();
        i++; // :
        if (scanValue()) return true;
        skipWs();
        if (text[i] === ",") { i++; continue; }
        i++; // }
        return false;
      }
    }
    if (ch === "[") {
      i++;
      skipWs();
      if (text[i] === "]") { i++; return false; }
      for (;;) {
        if (scanValue()) return true;
        skipWs();
        if (text[i] === ",") { i++; continue; }
        i++; // ]
        return false;
      }
    }
    if (ch === '"') { scanString(); return false; }
    const m = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(i));
    if (m) {
      i += m[0].length;
      const intPart = m[0].replace("-", "").split(/[.eE]/)[0]!;
      return intPart.length > 15;
    }
    while (i < text.length && !" ,}]\t\n\r".includes(text[i]!)) i++;
    return false;
  };
  try { return scanValue(); } catch { return true; }
}

export function classifyFormatNoise(
  previous: string,
  next: string,
  goal?: string,
): FormatNoiseVerdict {
  if (previous === next) return { noise: true, pattern: "normalized-equal" };

  // JSON 键序：两边都解析得通且规范化后相等。
  const prevJson = tryParseJson(previous);
  const nextJson = tryParseJson(next);
  if (
    prevJson.ok && nextJson.ok &&
    !jsonLossy(previous.trim()) && !jsonLossy(next.trim()) &&
    canonicalJson(prevJson.value) === canonicalJson(nextJson.value)
  ) {
    return { noise: true, pattern: "json-reorder" };
  }

  const prevLines = splitLines(previous);
  const nextLines = splitLines(next);
  if (prevLines.length !== nextLines.length) return { noise: false };

  // 行重排：行多重集相等（逐字比，不掩码）。
  const counts = new Map<string, number>();
  for (const line of prevLines) counts.set(line, (counts.get(line) ?? 0) + 1);
  let multisetEqual = true;
  for (const line of nextLines) {
    const left = counts.get(line) ?? 0;
    if (left <= 0) {
      multisetEqual = false;
      break;
    }
    counts.set(line, left - 1);
  }
  const tokens = goal ? goalGuardTokens(goal) : [];
  // 行重排同样过目标词守卫（loop91）：命中目标词的行换位可能是排名/
  // 优先级信号，不许确定性层吞掉，放行判官。冻结样本行不命中目标词。
  if (multisetEqual && !prevLines.some((line) => lineHitsGoal(line, tokens))) {
    return { noise: true, pattern: "line-reorder" };
  }

  // 易变行：每一对不同行经掩码后必须相等，且不命中目标词守卫。
  let sawDifference = false;
  for (let i = 0; i < prevLines.length; i++) {
    const a = prevLines[i]!;
    const b = nextLines[i]!;
    if (a === b) continue;
    sawDifference = true;
    if (lineHitsGoal(a, tokens) || lineHitsGoal(b, tokens)) return { noise: false };
    if (maskVolatile(a) !== maskVolatile(b)) return { noise: false };
  }
  if (sawDifference) return { noise: true, pattern: "volatile-lines" };
  return { noise: true, pattern: "normalized-equal" };
}
