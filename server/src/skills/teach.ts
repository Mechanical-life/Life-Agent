// Teach 录制（SA 迁移批三，M-32）：SA skills.js 的 teach 面——
// 浏览器操作事件录制→技能草稿。纪律两条钉死：
//   1. 事件在**记录时**就过脱敏（scrubTeachEvent）：密码字段的
//      值永不记录（只记「密码字段」标记），type 文本过密钥形状
//      脱敏＋长度封顶，URL 只留 origin+pathname（查询串不入册）；
//      存下来的录制从不持有秘密，不靠事后清洗补救。
//   2. 上限修剪：单录制 200 事件（保尾）、每用户 50 份录制
//      （开新录制时剪最旧的，新录制本身永不被剪）。
// 录制转草稿是确定性步骤清单（无模型参与声明），人再在草稿上
// 编辑批准——与任何其它草稿同一条准入路径。
// 生产接线（T-84 TeachRecorder 立项批）：recorder 经
// skills/teach-persistence.ts 落盘/载入、由 server-main 装配进
// faces 的 G5 技能组（/api/skills/teach/*）——本文件只管录制本
// 体与快照纪律，装配细节在接线模块。

import { randomUUID } from "node:crypto";
import { redactSecrets } from "../kernel/redact.js";
import { buildSkillDoc, parseSkillDoc } from "./doc.js";
import { notifyPersistHook } from "../runtime/persist-guard.js"; /* D151 */
import { uniqueValues } from "../runtime/unique-values.js"; /* D198 */
import { clampRange } from "../runtime/clamp-range.js"; /* D200 */
import { splitLines } from "../runtime/split-lines.js"; /* D202 */
import { structuredCloneValue } from "../runtime/structured-clone-value.js"; /* D208 */
import { newMap } from "../runtime/new-map.js"; /* D258 */

export const TEACH_EVENTS_CAP = 200;
export const TEACH_RECORDINGS_PER_USER = 50;

export type TeachEventKind = "click" | "type" | "key" | "scroll" | "navigate";

export interface TeachEvent {
  kind: TeachEventKind;
  url: string;
  at: number;
  nx?: number;
  ny?: number;
  label?: string;
  dy?: number;
  key?: string;
  text?: string;
  password?: boolean;
}

const round3 = (v: unknown): number => Math.round((Number(v) || 0) * 1000) / 1000;

/** 事件清洗：形状不合返回 null（丢弃，不入册）。 */
export function scrubTeachEvent(ev: unknown): TeachEvent | null {
  if (!ev || typeof ev !== "object") return null;
  const raw = ev as Record<string, unknown>;
  const kind = (["click", "type", "key", "scroll", "navigate"] as const).includes(raw.kind as TeachEventKind)
    ? (raw.kind as TeachEventKind)
    : null;
  if (!kind) return null;
  let url = "";
  try {
    const u = new URL(String(raw.url || ""));
    url = u.origin + u.pathname;
  } catch {
    url = String(raw.url || "").slice(0, 200);
  }
  const out: TeachEvent = { kind, url, at: Number(raw.at) || Date.now() };
  if (kind === "click") {
    out.nx = round3(raw.nx);
    out.ny = round3(raw.ny);
    if (raw.label) out.label = String(raw.label).slice(0, 60);
  }
  if (kind === "scroll") out.dy = clampRange(-5000, 5000, Number(raw.dy) || 0);
  if (kind === "key") out.key = String(raw.key || "").slice(0, 24);
  if (kind === "type") {
    if (raw.password) {
      out.text = "[password field — value not recorded]";
      out.password = true;
    } else {
      out.text = redactSecrets(String(raw.text || "")).slice(0, 120);
    }
  }
  return out;
}

export interface TeachRecording {
  id: string;
  userId: string;
  botId: string;
  stageId: string;
  status: "recording" | "stopped";
  events: TeachEvent[];
  createdAt: number;
  stoppedAt: number | null;
}

/**
 * 录制整表快照（T-84 TeachRecorder 立项批）：落盘形状——录制本体
 * 即全部状态（无版本表/绑定账），恢复纪律在 restoreFrom。
 */
export interface TeachRecorderSnapshot {
  version: 1;
  recordings: TeachRecording[];
}

export class TeachRecorder {
  private readonly recordings = new Map<string, TeachRecording>();
  private readonly onPersist: (() => void) | undefined;

  constructor(
    options: {
      /**
       * 持久化通知（T-84 立项批）：每次录制状态变更落定后调用一
       * 次，装配侧据此整表落盘（skills/teach-persistence.ts）。
       * 覆盖全部变更点：start（含留存修剪的连带删除）、
       * recordEvent 实际入册、stop。恢复（restoreFrom）是载入动
       * 作，不触发本钩子。与 SkillStore.onPersist 同纪律。
       */
      onPersist?: () => void;
    } = {},
  ) {
    this.onPersist = options.onPersist;
  }

  private notifyPersist(): void {
    notifyPersistHook(this, this.onPersist); /* D151 */
  }

  start(input: { userId: string; botId: string; stageId: string; now?: number }): TeachRecording {
    const record: TeachRecording = {
      id: `teach_${randomUUID().replace(/-/g, "").slice(0, 12)}`,
      userId: input.userId,
      botId: input.botId,
      stageId: String(input.stageId || ""),
      status: "recording",
      events: [],
      createdAt: input.now ?? Date.now(),
      stoppedAt: null,
    };
    this.recordings.set(record.id, record);
    // 留存修剪：每用户只留最近 50 份（新录制永不被剪）。
    const mine = [...this.recordings.values()]
      .filter((r) => r.userId === input.userId)
      .sort((a, b) => b.createdAt - a.createdAt);
    for (const old of mine.slice(TEACH_RECORDINGS_PER_USER)) {
      if (old.id !== record.id) this.recordings.delete(old.id);
    }
    this.notifyPersist();
    return { ...record, events: [...record.events] };
  }

  countForUser(userId: string): number {
    let n = 0;
    for (const r of this.recordings.values()) if (r.userId === userId) n++;
    return n;
  }

  get(id: string): TeachRecording | undefined {
    const found = this.recordings.get(id);
    return found ? { ...found, events: [...found.events] } : undefined;
  }

  activeFor(userId: string, stageId: string): TeachRecording | undefined {
    const found = [...this.recordings.values()]
      .filter((r) => r.userId === userId && r.stageId === String(stageId || "") && r.status === "recording")
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    return found ? { ...found, events: [...found.events] } : undefined;
  }

  /** 记一个事件：先清洗，清洗不过就当没发生（返回现状态）。 */
  recordEvent(id: string, ev: unknown): TeachRecording | undefined {
    const record = this.recordings.get(id);
    if (!record || record.status !== "recording") return record ? { ...record } : undefined;
    const clean = scrubTeachEvent(ev);
    if (!clean) return { ...record, events: [...record.events] };
    record.events = [...record.events, clean].slice(-TEACH_EVENTS_CAP);
    this.notifyPersist();
    return { ...record, events: [...record.events] };
  }

  stop(id: string, now: number = Date.now()): TeachRecording | undefined {
    const record = this.recordings.get(id);
    if (!record) return undefined;
    record.status = "stopped";
    record.stoppedAt = now;
    this.notifyPersist();
    return { ...record, events: [...record.events] };
  }

  /**
   * 按用户列举录制（T-84 立项批，列表面唯一读口）：恒只回该用户
   * 的录制，可按 botId/stageId/status 收窄；新→旧排序。跨用户的
   * 录制在本口不存在——隔离在读口层钉死，不靠面层自觉过滤。
   */
  listForUser(
    userId: string,
    filter: { botId?: string; stageId?: string; status?: "recording" | "stopped" } = {},
  ): TeachRecording[] {
    return [...this.recordings.values()]
      .filter((r) => r.userId === userId)
      .filter((r) => filter.botId === undefined || r.botId === filter.botId)
      .filter((r) => filter.stageId === undefined || r.stageId === filter.stageId)
      .filter((r) => filter.status === undefined || r.status === filter.status)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => ({ ...r, events: [...r.events] }));
  }

  /* ---------------- persistence seam（T-84 立项批） ---------------- */

  /** 导出整表快照（纯数据，可 JSON 序列化）。 */
  snapshot(): TeachRecorderSnapshot {
    return structuredCloneValue({
      version: 1 as const,
      recordings: [...this.recordings.values()],
    });
  }

  /**
   * 从快照恢复整表（要求本表为空，防静默合并）：先全量校验、全
   * 过才落表（与 SkillStore.restoreFrom 同纪律）。校验两层：
   *   · 结构层：id/userId/botId/stageId/status/时间戳形状任一非法
   *     或 id 重复 → 响亮抛错、整表不恢复（数据不可信不带病启
   *     动，fail-closed）；
   *   · 事件层：逐条重过 scrubTeachEvent（落盘内容不全信，纵深
   *     复洗），清洗不过的单事件丢弃——与运行时 recordEvent 同
   *     纪律，不因单事件损坏毁全表（差异理由见设计 §二裁定 8）。
   * 重启存续语义（设计 §二裁定 7）：恢复时仍为 recording 态的录
   * 制一律收尾为 stopped、stoppedAt＝恢复时刻——喂事件的舞台已
   * 随旧进程消失，保留 recording 态只会留下僵尸录制并让
   * activeFor 误报；已录事件完整保留。恢复是载入动作，不触发
   * onPersist。
   */
  restoreFrom(snapshot: TeachRecorderSnapshot, now: number = Date.now()): void {
    if (this.recordings.size > 0) {
      throw new Error("TeachRecorder: restoreFrom requires an empty recorder (no silent merge)");
    }
    if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.recordings)) {
      throw new Error("TeachRecorder: unrecognized snapshot shape (expected version 1)");
    }
    const seen = new Set<string>();
    const restored: TeachRecording[] = [];
    for (const raw of snapshot.recordings) {
      const fail = (why: string): never => {
        throw new Error(`TeachRecorder: persisted recording is invalid (${why}); refusing to restore`);
      };
      if (!raw || typeof raw !== "object") fail("entry is not an object");
      const entry = raw as unknown as Record<string, unknown>;
      const id = entry.id;
      if (typeof id !== "string" || !id) fail("id missing");
      if (seen.has(id as string)) fail(`duplicate id "${id}"`);
      seen.add(id as string);
      if (typeof entry.userId !== "string" || !entry.userId) fail(`"${entry.id}" userId missing`);
      if (typeof entry.botId !== "string") fail(`"${entry.id}" botId is not a string`);
      if (typeof entry.stageId !== "string") fail(`"${entry.id}" stageId is not a string`);
      if (entry.status !== "recording" && entry.status !== "stopped") {
        fail(`"${entry.id}" status is not recording|stopped`);
      }
      if (typeof entry.createdAt !== "number" || !Number.isFinite(entry.createdAt)) {
        fail(`"${entry.id}" createdAt is not a finite number`);
      }
      if (
        entry.status === "stopped" &&
        (typeof entry.stoppedAt !== "number" || !Number.isFinite(entry.stoppedAt))
      ) {
        fail(`"${entry.id}" is stopped but stoppedAt is not a finite number`);
      }
      if (!Array.isArray(entry.events)) fail(`"${entry.id}" events is not an array`);
      const events: TeachEvent[] = [];
      for (const ev of entry.events as unknown[]) {
        const clean = scrubTeachEvent(ev);
        if (clean) events.push(clean);
      }
      const wasRecording = entry.status === "recording";
      restored.push({
        id: entry.id as string,
        userId: entry.userId as string,
        botId: entry.botId as string,
        stageId: entry.stageId as string,
        status: "stopped",
        events: events.slice(-TEACH_EVENTS_CAP),
        createdAt: entry.createdAt as number,
        stoppedAt: wasRecording ? now : (entry.stoppedAt as number),
      });
    }
    for (const record of restored) this.recordings.set(record.id, record);
  }

  /**
   * 录制→SKILL.md 草稿正文（确定性生成，无模型加工）。草稿卡是
   * 四段结构（G-62 余项①）：适用时机／步骤／检查点／何时先问人
   * ——后三段不是装饰：适用时机是触发评测（K-75）与人编辑的对
   * 位面，检查点与先问人是这份自学规程在运行时的人类护栏。步
   * 骤段逐字来自录制；其余三段由录制形状确定性派生（站点来源、
   * 页面跳转点、是否含密码步），人再在草稿上编辑批准。
   */
  recordingToSkillDraft(recording: TeachRecording, name: string): string {
    const origins = uniqueValues(recording.events.map((ev) => originOf(ev.url)).filter(Boolean));
    const hasPassword = recording.events.some((ev) => ev.password);
    const hasTypedText = recording.events.some((ev) => ev.kind === "type" && !ev.password);
    const lines: string[] = [
      `Recorded on ${recording.stageId || "a stage"} with ${recording.events.length} actions. Review and edit before enabling.`,
      "",
      "## When to use",
      "",
      origins.length
        ? `Use this when the task is to repeat the flow recorded on ${origins.join(", ")} — the same goal, on the same site, as the recording. (Edit this section: describe the situations where this procedure applies, and where it does not.)`
        : "Use this when the task is to repeat the recorded flow — the same goal as the recording. (Edit this section: describe the situations where this procedure applies, and where it does not.)",
      "",
      "## Steps",
      "",
    ];
    recording.events.forEach((ev, i) => {
      const step = (() => {
        switch (ev.kind) {
          case "navigate":
            return `Go to ${ev.url}`;
          case "click":
            return `Click ${ev.label ? `"${ev.label}" ` : ""}at (${ev.nx ?? 0}, ${ev.ny ?? 0}) on ${ev.url}`;
          case "type":
            return ev.password ? "Type into the password field (value not recorded)" : `Type "${ev.text ?? ""}"`;
          case "key":
            return `Press ${ev.key ?? ""}`;
          case "scroll":
            return `Scroll by ${ev.dy ?? 0}`;
        }
      })();
      lines.push(`${i + 1}. ${step}`);
    });
    lines.push("", "## Checkpoints", "");
    const seenNav = new Set<string>();
    recording.events.forEach((ev, i) => {
      if (ev.kind !== "navigate" || seenNav.has(ev.url)) return;
      seenNav.add(ev.url);
      lines.push(`- After step ${i + 1}: confirm ${ev.url} loaded and looks as expected before continuing.`);
    });
    lines.push(
      "- At the end: confirm the final state matches what the recording achieved. If anything differs, stop and report instead of improvising.",
      "",
      "## When to ask a human first",
      "",
      "- Before submitting, sending, publishing, purchasing or deleting anything the steps lead to — those effects are hard to undo.",
    );
    if (hasPassword) {
      lines.push("- This recording includes a password field step: never enter credentials without asking the human first.");
    }
    if (hasTypedText) {
      lines.push("- Before typing text that differs from what was recorded (names, amounts, recipients, messages), confirm the new text with the human.");
    }
    lines.push("- When a page does not match the recorded flow (layout changed, unexpected dialog, login expired), stop and ask instead of guessing.");
    return buildSkillDoc({
      name,
      description: `Taught procedure recorded from ${recording.events.length} actions (draft — review before enabling)`,
      body: lines.join("\n"),
      extra: { source: "teach" },
    });
  }
}

function originOf(url: string): string {
  const m = /^https?:\/\/[^/]+/i.exec(String(url || ""));
  return m ? m[0] : "";
}

/* ---------------- 草稿卡四段结构（G-62 余项①） ---------------- */

/** 四段的规范标题（草稿生成与解析共用同一份常量，不许两处各写一份）。 */
export const TEACH_CARD_HEADINGS = {
  whenToUse: "When to use",
  steps: "Steps",
  checkpoints: "Checkpoints",
  askFirst: "When to ask a human first",
} as const;

export type TeachCardSectionKey = keyof typeof TEACH_CARD_HEADINGS;

export interface TeachCardSections {
  whenToUse: string;
  steps: string;
  checkpoints: string;
  askFirst: string;
  /** 缺失或为空的段（规范键名）——旧草稿只有步骤段，其余三段在此如实列缺。 */
  missing: TeachCardSectionKey[];
}

/**
 * 从技能正文里抽四段卡结构（呈现与准入信息面）：按 `## 标题` 切
 * 分，标题大小写不敏感；抽不到的段记入 missing，不拿别段内容冒充。
 */
export function parseTeachCardSections(body: string): TeachCardSections {
  const wanted = newMap<string, TeachCardSectionKey>(
    Object.entries(TEACH_CARD_HEADINGS).map(([key, heading]) => [heading.toLowerCase(), key as TeachCardSectionKey]),
  );
  const found = new Map<TeachCardSectionKey, string[]>();
  let current: TeachCardSectionKey | null = null;
  for (const line of splitLines(String(body || ""))) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      current = wanted.get((heading[1] as string).toLowerCase()) ?? null;
      if (current && !found.has(current)) found.set(current, []);
      continue;
    }
    if (current) (found.get(current) as string[]).push(line);
  }
  const take = (key: TeachCardSectionKey): string => (found.get(key) ?? []).join("\n").trim();
  const sections: TeachCardSections = {
    whenToUse: take("whenToUse"),
    steps: take("steps"),
    checkpoints: take("checkpoints"),
    askFirst: take("askFirst"),
    missing: [],
  };
  for (const key of Object.keys(TEACH_CARD_HEADINGS) as TeachCardSectionKey[]) {
    if (!sections[key]) sections.missing.push(key);
  }
  return sections;
}

/** 一份 SKILL.md 是否为 teach 草稿（frontmatter 的 source: teach 是其出生标记）。 */
export function isTeachDraftContent(content: string): boolean {
  try {
    return String(parseSkillDoc(content).fm.source || "") === "teach";
  } catch {
    return false;
  }
}

/** 蒸馏类内容判定（W2-22）：frontmatter source＝memory-distill。 */
export function isDistilledSkillContent(content: string): boolean {
  try {
    return String(parseSkillDoc(content).fm.source || "") === "memory-distill";
  } catch {
    return false;
  }
}

/** 生活包类内容判定（W2-23）：frontmatter source＝life-pack。 */
export function isLifePackSkillContent(content: string): boolean {
  try {
    return String(parseSkillDoc(content).fm.source || "") === "life-pack";
  } catch {
    return false;
  }
}

/**
 * 官方技能包移植的类判定（批二十四，R-OFF-1）：frontmatter
 * `source: official-pack`。与 teach/蒸馏/生活包三类各自独立、四路互不
 * 借用——类判定串味等于闸口径串味（批二十三设计 §六推演 1 的分工冻结，
 * 本批续守）。
 */
export function isOfficialPackSkillContent(content: string): boolean {
  try {
    return String(parseSkillDoc(content).fm.source || "") === "official-pack";
  } catch {
    return false;
  }
}

/** 是否任务后草稿类技能（loop324）：frontmatter source＝
 * task-draft309。与 teach/蒸馏/生活包/官方包各自独立、互不
 * 借用；同走功能闸（启用前试跑＋触发评测，见 store）。 */
export function isTaskDraftSkillContent(content: string): boolean {
  try {
    return String(parseSkillDoc(content).fm.source || "") === "task-draft309";
  } catch {
    return false;
  }
}

/* ---------------- 触发评测起步查询集（K-75 的 teach 侧） ---------------- */

export interface TeachStarterEvalQuery {
  query: string;
  shouldTrigger: boolean;
}

/** 起步集的构造主体（按站点 origin 派生；录制面与正文面共用同一份形状）。 */
function starterQueriesForOrigin(origin: string): TeachStarterEvalQuery[] {
  return [
    { query: `Do the same steps I recorded on ${origin} again`, shouldTrigger: true },
    { query: `Run my recorded flow on ${origin}`, shouldTrigger: true },
    { query: `Follow the procedure I taught you for ${origin}`, shouldTrigger: true },
    { query: `Carry out the recorded task on ${origin} like last time`, shouldTrigger: true },
    { query: `Open ${origin} and tell me what's new there today`, shouldTrigger: false },
    { query: `Change my account settings on ${origin}`, shouldTrigger: false },
    { query: `Delete my data on ${origin}`, shouldTrigger: false },
    { query: `Write an email summarising what ${origin} is about`, shouldTrigger: false },
  ];
}

/**
 * 由录制形状确定性派生的起步评测集（4 正＋4 反）：正例是「重演
 * 录制流程」的不同说法，反例全部是 near-miss——同一站点、不同
 * 任务（浏览汇总/改设置/删数据/写邮件）。这只是给人编辑的起
 * 步集，不是官方建议的约 20 条完整集；补足与标注由人负责，评
 * 测跑法在 skills/trigger-eval.ts。
 */
export function teachStarterEvalQueries(recording: TeachRecording): TeachStarterEvalQuery[] {
  const origin = originOf(recording.events[0]?.url ?? "") || "the site";
  return starterQueriesForOrigin(origin);
}

/**
 * 从技能正文派生同一形状的起步评测集（批二十三，R-2 接线）：录
 * 制对象在入册后不可得，faces 触发评测端点据此从草稿正文（步
 * 骤段优先，其次适用时机段，再次全正文）抽第一个 http(s) origin
 * 派生起步集——与 teachStarterEvalQueries 严格同形状。正文里抽
 * 不到任何 origin 时返回 undefined（端点据此响亮拒绝，不拿空集
 * 冒充评测过）。完整评测集仍以随附 evals/eval_queries.json 为准。
 */
export function starterEvalQueriesFromContent(content: string): TeachStarterEvalQuery[] | undefined {
  let body = String(content || "");
  try {
    body = parseSkillDoc(body).body;
  } catch {
    // 解析不了就按原文找——抽 origin 是尽力派生，形状校验在评测侧。
  }
  const sections = parseTeachCardSections(body);
  for (const text of [sections.steps, sections.whenToUse, body]) {
    const origin = originOf(text.match(/https?:\/\/[^\s"'`)\]]+/i)?.[0] ?? "");
    if (origin) return starterQueriesForOrigin(origin);
  }
  return undefined;
}
