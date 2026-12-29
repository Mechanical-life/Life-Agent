// 纠正三落点 v1（loop301，human-fit P0-5）：用户纠正不再只靠
// 提示词让模型自觉记住——框架确定性识别纠正回合，落三处：
// ①当轮按纠正重做并明示假设（注记进首条 user 消息）；②长期
// 偏好/事实更新写入常驻记忆块的标记行（可见 memory_block_get、
// 可改 memory_block_set、可删：说「忘掉那条偏好」走撤销通道，
// 或直接改块）；③常驻块每轮注入系统提示＝同类任务默认已更新。
// 确认口径：只有用户明说长期（以后/别再/记住/always/never…）
// 或明说事实已变（我已经搬到/现在是…）才入库，入库必在注记里
// 要求模型当轮告知用户已记住且可撤销——不静默永久化；含糊纠
// 正只当一次性（当轮重做、不入库）；钱/删除/外发/密钥类纠正
// 永不自动落默认，注记要求先确认。纯函数零 import 叶，识别只
// 认短回合（长文粘贴/任务规格不误判），问句形（对不对/哪里错
// 了）不算纠正。

export type CorrectionKind301 = "one-off" | "preference" | "fact" | "retract";

export interface CorrectionPlan301 {
  kind: CorrectionKind301;
  /** 清洗后的用户纠正原文（单行、封顶），入库行与注记共用。 */
  text: string;
  /** 是否应写入长期记忆（偏好/事实且非敏感类）。 */
  store: boolean;
  /** 钱/删除/外发/密钥类：不自动落默认，须先向用户确认。 */
  confirmRequired: boolean;
  /** 命中的识别信号（入账可查，不进人话）。 */
  signals: string[];
}

export interface CorrectionSinkResult301 {
  stored: boolean;
  /** retract 时实际删掉的标记行数。 */
  removed?: number;
  detail?: string;
}

/** 装配侧记忆落点口：loop 只给计划，写哪块由装配侧决定。 */
export type CorrectionSink301 = (info: {
  sessionId: string;
  actor?: { userId?: string; botId?: string };
  plan: CorrectionPlan301;
}) => Promise<CorrectionSinkResult301>;

/** 纠正回合长度上限：超过视为任务规格/粘贴长文，不识别。 */
export const CORRECTION_MAX_CHARS301 = 800;
/** 入库行正文封顶（常驻块限额内的单行纪律）。 */
export const CORRECTION_LINE_MAX301 = 200;

const RETRACT_RE =
  /(忘掉|忘记|删掉|删除|取消|撤销|不要记住|别记住|别记了).{0,16}(偏好|那条|刚才|记住|默认|纠正|习惯)|forget\s+(that|the)\s+(preference|correction|default)|remove\s+(that|the)\s+(preference|correction)/i;
// loop310 P2-12: 长期/记住信号扩 15 语（假设条一键改的纠正句
// 各语言都要落三落点，不能只有中英用户说一次被记住）。
const LONG_TERM_RE =
  /以后|今后|往后|下次|每次|总是|永远|别再|不要再|记住|记着|默认(就|都|用|是)|from now on|always|never|remember\s+(that|to)|in future|every time|以後|今後|記住|以後ずっと|覚えて|앞으로|항상|기억해|en adelante|siempre|recuerda|désormais|toujours|souviens|ab jetzt|immer|merk dir|отныне|всегда|запомни|daqui em diante|sempre|lembre|d'ora in poi|ricorda|من الآن|دائمًا|تذكّر|आगे से|हमेशा|याद रखो|mulai sekarang|selalu|ingat|từ nay|luôn|ghi nhớ/i;
const CORRECTION_RE =
  /不对|不是这样|不是这个|不是我要的|搞错|弄错|说错|我说的是|我的意思是|应该是|改成|换成|别这样|不要这样|that'?s wrong|that'?s not right|not what i|i meant|instead\b|^no[,，]|不對|換成|違う|に変えて|아니야|로 바꿔|no es eso|cambia .{1,40} a |en vez de|ce n'est pas ça|change .{1,40} pour |au lieu de|das stimmt nicht|ändere .{1,40} zu |stattdessen|не так|измени .{1,40} на |вместо|não é isso|muda .{1,40} para |em vez de|non è così|cambia .{1,40} in |invece|ليس هذا|غيّر .{1,40} إلى|بدلاً من|यह नहीं|बदलकर|के बजाय|bukan itu|ubah .{1,40} jadi |gantinya|không phải vậy|đổi .{1,40} thành |thay vì/i;
const FACT_RE =
  /我已经|我现在|现在是|搬到|搬家|换了(工作|手机|号码|邮箱|地址)|改名|新(地址|号码|邮箱|工作|住址)|i (moved|changed|now live)|my .{1,24} is now/i;
const PREFERENCE_RE =
  /喜欢|不喜欢|偏好|习惯|用中文|用英文|简短|详细一点|别问|别再问|不要问|不要再问|先问我|格式|风格|语气|prefer|shorter|longer|in chinese|in english/i;
const SENSITIVE_RE =
  /付款|支付|转账|退款|汇款|删除|删掉|外发|发给|发送给|密钥|密码|口令|token|api\s?key|pay(ment)?\b|transfer|delete|send\s+(it|this|them|to)\b|password|secret/i;
const QUESTION_RE = /(对不对|是不是|行不行|哪里错|为什么错|怎么错|错在哪)/;

function cleanText301(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, CORRECTION_LINE_MAX301);
}

/**
 * 确定性识别纠正回合；非纠正回 null（组装与未接线时逐字一致）。
 * intentCorrection（接入层已标记的意图纠正）至少按一次性处理。
 */
export function detectCorrection301(
  task: unknown,
  opts?: { intentCorrection?: boolean },
): CorrectionPlan301 | null {
  if (typeof task !== "string") return null;
  const text = task.trim();
  if (!text || text.length > CORRECTION_MAX_CHARS301) return null;
  if (QUESTION_RE.test(text) && !LONG_TERM_RE.test(text)) return null;
  const signals: string[] = [];
  const hit = (name: string, re: RegExp): boolean => {
    const yes = re.test(text);
    if (yes) signals.push(name);
    return yes;
  };
  const retract = hit("retract", RETRACT_RE);
  const longTerm = hit("long-term", LONG_TERM_RE);
  const correction = hit("correction", CORRECTION_RE);
  const fact = hit("fact", FACT_RE);
  const preference = hit("preference", PREFERENCE_RE);
  const sensitive = hit("sensitive", SENSITIVE_RE);
  if (opts?.intentCorrection) signals.push("intent-correction");

  let kind: CorrectionKind301 | null = null;
  if (retract) kind = "retract";
  else if (fact && (correction || longTerm || /已经|现在|搬|换了|改名|moved|changed/.test(text))) kind = "fact";
  else if (longTerm && (correction || preference || sensitive || /记住|记着|記住|覚えて|기억|recuerda|souviens|merk dir|запомни|lembre|ricorda|تذكّر|याद रखो|ingat|ghi nhớ|remember/.test(text))) kind = "preference";
  else if (correction || opts?.intentCorrection) kind = "one-off";
  if (!kind) return null;

  const confirmRequired = sensitive && kind !== "retract";
  return {
    kind,
    text: cleanText301(text),
    // 敏感类永不自动入库/落默认；一次性不入库；撤销走删除通道。
    store: (kind === "preference" || kind === "fact") && !confirmRequired,
    confirmRequired,
    signals,
  };
}

/** 记忆块标记行：可见、可改、可删的入库形态。 */
export function correctionLine301(plan: CorrectionPlan301): string {
  return `- [correction:${plan.kind}] ${plan.text}`;
}

const CORRECTION_LINE_RE = /^- \[correction:(preference|fact)\] (.*)$/;

function normalizeLine301(line: string): string {
  return line.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * 把纠正行 upsert 进块正文：同文不重复（重放/预建不双写），
 * 其余行逐字保留。回新正文与是否真变更。
 */
export function upsertCorrectionLine301(
  blockValue: string,
  plan: CorrectionPlan301,
): { value: string; changed: boolean } {
  const line = correctionLine301(plan);
  const lines = blockValue ? blockValue.split("\n") : [];
  if (lines.some((l) => normalizeLine301(l) === normalizeLine301(line))) {
    return { value: blockValue, changed: false };
  }
  lines.push(line);
  return { value: lines.join("\n"), changed: true };
}

/**
 * 撤销：删与撤销话术有词面重叠的纠正标记行；无重叠时删最近
 * 一条（「忘掉刚才那条」口径）。只动标记行，用户手写行不动。
 */
export function removeCorrectionLines301(
  blockValue: string,
  retractText: string,
): { value: string; removed: number } {
  const lines = blockValue ? blockValue.split("\n") : [];
  const marked = lines
    .map((line, index) => ({ line, index, m: CORRECTION_LINE_RE.exec(line.trim()) }))
    .filter((x) => x.m);
  if (!marked.length) return { value: blockValue, removed: 0 };
  const probe = retractText.replace(RETRACT_RE, " ").trim();
  const tokens = probe
    .split(/[\s,，。;；:：、]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  let targets = marked.filter(({ m }) =>
    tokens.some((t) => (m![2] ?? "").includes(t)),
  );
  if (!targets.length) {
    // 话术点名类别时删该类最近一条（「忘掉那条偏好」不误删事实行）。
    const wantKind = /偏好|preference/i.test(retractText)
      ? "preference"
      : /事实|fact/i.test(retractText)
        ? "fact"
        : null;
    const pool = wantKind
      ? marked.filter(({ m }) => m![1] === wantKind)
      : marked;
    targets = [(pool.length ? pool : marked)[(pool.length ? pool : marked).length - 1]!];
  }
  const drop = new Set(targets.map((t) => t.index));
  return {
    value: lines.filter((_, i) => !drop.has(i)).join("\n"),
    removed: targets.length,
  };
}

/** 记忆块结构口（装配侧 MemoryService 满足，不反向依赖记忆层）。 */
export interface CorrectionMemory301 {
  getBlock(botId: string, label: string): { value: string } | undefined;
  setBlockValue(
    botId: string,
    label: string,
    value: string,
    source: { kind: "manual"; sessionId?: string; note?: string },
  ): Promise<unknown>;
}

/**
 * 装配侧落点工厂：偏好/事实 upsert 进常驻块标记行（落点②，
 * 常驻注入即落点③默认更新），撤销只删标记行。记忆缺席时
 * 如实回未存，注记据此不许模型声称已记住。
 */
export function createCorrectionSink301(
  memoryOrGetter:
    | CorrectionMemory301
    | undefined
    | (() => CorrectionMemory301 | undefined),
  blockLabel: string,
): CorrectionSink301 {
  return async ({ sessionId, actor, plan }) => {
    const memory =
      typeof memoryOrGetter === "function" ? memoryOrGetter() : memoryOrGetter;
    const botId = actor?.botId;
    if (!memory || !botId) return { stored: false, detail: "no-memory" };
    const current = memory.getBlock(botId, blockLabel)?.value ?? "";
    const source = { kind: "manual" as const, sessionId, note: "correction301" };
    if (plan.kind === "retract") {
      const { value, removed } = removeCorrectionLines301(current, plan.text);
      if (removed > 0) await memory.setBlockValue(botId, blockLabel, value, source);
      return { stored: false, removed };
    }
    const { value, changed } = upsertCorrectionLine301(current, plan);
    if (changed) await memory.setBlockValue(botId, blockLabel, value, source);
    return { stored: true, detail: changed ? "written" : "already-stored" };
  };
}

/**
 * 当轮注记（落点①＋②③状态告知）：附在首条 user 消息尾，
 * 历史可查。模型面英文正本，同 frugal/plan 注记口径；要求
 * 模型用用户语言转告入库与撤销方式，不许静默。
 */
export function correctionNote301(
  plan: CorrectionPlan301,
  result: CorrectionSinkResult301 | undefined,
): string {
  const head =
    "\n\n[Correction handling — the framework detected a user correction this turn. " +
    "Landing 1 (this turn): redo the affected work following the correction, and state " +
    "the assumption you are now using so the user can overturn it in one line. ";
  if (plan.kind === "retract") {
    const removed = result?.removed ?? 0;
    return (
      head +
      (removed > 0
        ? `Landing 2/3: ${removed} stored correction line(s) were removed from long-term memory, so the related default no longer applies. Tell the user briefly what was forgotten.]`
        : "Landing 2/3: no stored correction line matched, so nothing was removed from long-term memory. Tell the user plainly that there was nothing stored to forget; do not claim a deletion.]")
    );
  }
  if (plan.confirmRequired) {
    return (
      head +
      "This correction touches money/deletion/sending/credentials, so it was NOT stored " +
      "and must NOT become a standing default automatically. Apply it this turn only if " +
      "safe, and ask the user to confirm explicitly before treating it as a default.]"
    );
  }
  if (plan.store && result?.stored) {
    return (
      head +
      `Landing 2: this ${plan.kind} correction was stored in long-term memory as a visible, ` +
      "editable line. Landing 3: that memory is resident in future turns, so the related " +
      "default is updated from now on. Tell the user in their language, in one short line, " +
      "that you remembered it and that saying “forget that preference” removes it.]"
    );
  }
  if (plan.store && !result?.stored) {
    return (
      head +
      "Landing 2/3: storing this correction to long-term memory did not succeed, so it " +
      "applies to this turn only. Do not claim you will remember it; offer to note it if " +
      "the user wants.]"
    );
  }
  return (
    head +
    "This reads as a one-off correction: apply it this turn only, do not store it as a " +
    "preference and do not change standing defaults. If it should apply from now on, the " +
    "user can say so and it will be remembered then.]"
  );
}
