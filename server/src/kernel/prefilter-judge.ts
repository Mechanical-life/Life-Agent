// 预过滤第二层·轻量模型判定（T-84 批二十四，R-5）：批四交付了
// Prefilter 的两层骨架与判定口（PrefilterJudge），但生产装配从
// 未注入实现——Router 在 server-main 里一直以「无规则、无判定」
// 的缺省 Prefilter 运行。本模块补判定口的生产实现：把一整批
// 规则层放行事件交小模型逐条二判（wake/drop＋理由），与 B3 的
// 合并窗口配套（一批判一次，不逐条烧调用）。
//
// 纪律（与 prefilter.ts 的成本闸门口径一致）：
// - 本层只产判定，不吞异常：模型调用失败/回包不可解析 → 抛错，
//   由 Prefilter 收敛为整批 drop＋degraded 标记（不确定就不唤
//   醒，降级必须可见）。不许在这里 catch 后伪造放行。
// - 回包逐条校验：id 必须在本批集合内、wake 必须是布尔；形状
//   不合的条目丢弃——漏判的事件由 Prefilter 按 judge-no-verdict
//   drop，不许缺省补成 wake。
// - 输入有界：正文摘录截断（省 token 且不把整封邮件喂进判定），
//   事件元信息（来源/发件人/主题）原样带上，那是判定的主要依据。
import type { PrefilterEvent, PrefilterJudge, PrefilterJudgeVerdict } from "./prefilter.js";

/** 文本补全口（装配侧以 createEngineIntentModel 同式从网关引擎构造）。 */
export type PrefilterJudgeModelFn = (prompt: string) => Promise<string>;

export interface ModelPrefilterJudgeOptions {
  model: PrefilterJudgeModelFn;
  /** 单条事件喂给判定模型的正文摘录上限（字符）；缺省 500（与 Router 事件摘录同值）。 */
  excerptChars?: number;
}

const JUDGE_SYSTEM =
  "You are a strict triage filter for an agent inbox. For each event, decide whether it " +
  "warrants waking the main agent (wake=true) or should be dropped (wake=false). " +
  "Wake only events that plausibly need the agent's action or attention: direct requests, " +
  "questions, failures, deadlines, mentions of the user or their projects. Drop noise: " +
  "bulk mail, notifications with no action, digests, marketing, automated receipts. " +
  "When unsure, drop (wake=false) — a missed wake is cheaper than a spurious one. " +
  "Answer with a JSON array only, one object per event: " +
  '[{"id":"<event id>","wake":true|false,"reason":"<short reason>"}]. No prose outside the JSON.';

export function buildPrefilterJudgePrompt(
  events: readonly PrefilterEvent[],
  excerptChars: number,
): string {
  const blocks = events.map((event, index) => {
    const text = event.text.length > excerptChars ? event.text.slice(0, excerptChars) + "…" : event.text;
    return [
      `--- event ${index + 1}`,
      `id: ${event.id}`,
      `source: ${event.source}`,
      ...(event.from ? [`from: ${event.from}`] : []),
      ...(event.subject ? [`subject: ${event.subject}`] : []),
      `text: ${text}`,
    ].join("\n");
  });
  return `${JUDGE_SYSTEM}\n\n${blocks.join("\n")}`;
}

/** 从模型回包里抽出判定数组：容忍 ```json 围栏与前后杂文，其余一律判不可解析。 */
export function parsePrefilterJudgeReply(
  reply: string,
  events: readonly PrefilterEvent[],
): ReadonlyMap<string, PrefilterJudgeVerdict> {
  const start = reply.indexOf("[");
  const end = reply.lastIndexOf("]");
  if (start < 0 || end <= start) {
    throw new Error("prefilter judge: reply carries no JSON array");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(reply.slice(start, end + 1));
  } catch {
    throw new Error("prefilter judge: reply JSON is not parseable");
  }
  if (!Array.isArray(parsed)) {
    throw new Error("prefilter judge: reply is not an array");
  }
  const known = new Set(events.map((event) => event.id));
  const out = new Map<string, PrefilterJudgeVerdict>();
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    if (typeof rec.id !== "string" || !known.has(rec.id)) continue;
    if (typeof rec.wake !== "boolean") continue;
    out.set(rec.id, {
      wake: rec.wake,
      ...(typeof rec.reason === "string" && rec.reason
        ? { reason: rec.reason.slice(0, 200) }
        : {}),
    });
  }
  return out;
}

/** 生产判定口：整批一次模型调用，解析纪律见文件头。 */
export function createModelPrefilterJudge(options: ModelPrefilterJudgeOptions): PrefilterJudge {
  const excerptChars = options.excerptChars ?? 500;
  if (!Number.isFinite(excerptChars) || excerptChars <= 0) {
    throw new RangeError(`createModelPrefilterJudge: excerptChars must be positive, got ${excerptChars}`);
  }
  return async (events) => {
    const reply = await options.model(buildPrefilterJudgePrompt(events, excerptChars));
    return parsePrefilterJudgeReply(reply, events);
  };
}
