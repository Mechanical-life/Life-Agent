// loopcont39: skill_load — model loads ONE enabled skill's full text
// on demand (progressive disclosure tier 2). Read-only, assigned+
// enabled only, disable-model-invocation refused, scripts never run.
import type { SkillStore } from "../skills/store.js";
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolBadArgs, type ToolExecutor } from "./types.js"; /* D138 */
import { errorMessage } from "../runtime/value-checks.js"; /* D188 */
import { uniqueValues } from "../runtime/unique-values.js"; /* D198 */
import {
  judgeTrigger, triggerDeclarationsFromContent,
  type TriggerDeclarations,
} from "../skills/trigger-judge.js"; /* loop337 */
import { parseSkillDoc, skillInvocation } from "../skills/doc.js"; /* loop337 */


/* loop103: skill_load parameter surface. Baseline probe (loop102
   dist, fake store with the loadForBot lookup contract, zero
   network): every alias (skill/skillName/id) was refused by executor
   and schema alike; unknown fields were silently IGNORED and the
   skill loaded anyway (version/args, and execute:true — the model
   could believe the skill ran); name:123 / name:{…} were String()-
   coerced into a misleading not-found ("[object Object]"), a
   one-element array loaded only by join accident; copy shapes
   (`name`, "skill: name", skills/<name>/SKILL.md) were refused;
   bidi controls were echoed verbatim and a 500-char name echoed in
   full. Aliases fold, copy shapes fold, unknown/conflicting/
   overlong refuse by name BEFORE the store is touched, caps refuse
   instead of truncating. Ordinary canonical calls return identical
   text/details. No new dependency. */
const SKILL_ALIASES103 = ["name", "skill", "skillName", "skill_name", "id"];
/* D138: 本体收口 tools/types toolBadArgs（与 tools/aux-fetch
   auxBad98 同体双副本；两面本已 import types，零新边），原名包装
   保 .name/arity，调用点零改。 */
function bad103(message: string): never {
  return toolBadArgs(message);
}
function skillName103(args: Record<string, unknown>): string {
  const hints: Record<string, string> = {
    version: "skills have no versions here; the current enabled text loads",
    args: "skill_load takes no arguments; it only loads the procedure text",
    arguments: "skill_load takes no arguments; it only loads the procedure text",
    input: "skill_load takes no input; it only loads the procedure text",
    execute: "skill_load never executes anything; load the text, then follow it with other tools",
    run: "skill_load never executes anything; load the text, then follow it with other tools",
    invoke: "skill_load never executes anything; load the text, then follow it with other tools",
    botId: "only the current assistant's enabled skills can load",
    bot: "only the current assistant's enabled skills can load",
    file: "load by skill name; bundled files are named in the result, never executed",
    path: "load by skill name from the catalogue, not by file path",
    maxChars: "the full enabled text loads (store-capped); there is no length knob",
    truncate: "the full enabled text loads (store-capped); there is no length knob",
  };
  const extra = Object.keys(args).filter((k) => !SKILL_ALIASES103.includes(k) && args[k] !== undefined);
  if (extra.length) {
    const hinted = extra.filter((k) => hints[k]).map((k) => `${k}: ${hints[k]}`);
    bad103(`skill_load unknown field(s) ${extra.join(", ")} — allowed: ${SKILL_ALIASES103.join(", ")}`
      + (hinted.length ? ` (${hinted.join("; ")})` : "") + "; nothing was loaded");
  }
  const fold = (v: unknown, field: string): string | undefined => {
    if (v === undefined) return undefined;
    let t: string;
    if (typeof v === "string") t = v;
    else if (Array.isArray(v) && v.length === 1 && typeof v[0] === "string") t = v[0];
    else return bad103(`skill_load ${field} must be one skill name string from the enabled-skills catalogue`);
    t = t.replace(/[\u202a-\u202e\u2066-\u2069\u200e\u200f\ufeff]/g, "").trim();
    t = t.replace(/^`+|`+$/g, "").replace(/^["']|["']$/g, "").trim();
    t = t.replace(/^skill\s*[:：]\s*/i, "").trim();
    const pathShape = t.match(/^(?:skills\/)?([^/]+)\/SKILL\.md$/i);
    if (pathShape) t = pathShape[1]!;
    if (!t) return undefined;
    if ([...t].length > 200)
      bad103(`skill_load name is too long (${[...t].length} > 200 chars); send the catalogue name, not the skill text — nothing was loaded`);
    return t;
  };
  const values = SKILL_ALIASES103
    .map((n) => [n, fold(args[n], n)] as const)
    .filter(([, v]) => v !== undefined);
  if (!values.length)
    bad103("skill_load needs name (from the enabled-skills catalogue line)");
  const distinct = uniqueValues(values.map(([, v]) => v!.toLowerCase()));
  if (distinct.length > 1)
    bad103(`skill_load got different skill names via ${values.map(([n]) => n).join(", ")}; send one name — nothing was loaded`);
  return values[0]![1]!;
}


/* ---------- loop332 Curator 技能修剪评审（扫描突破下一项） ----------
 * 背景（agent-scan-20261229 二.3/四.2）：Hermes 的自我改进闭环
 * 有 Curator 定期合并/修剪技能；BotWork 技能草稿人审入库
 * （319-327）与可信治理（扫描/权限/哈希/试跑）已齐，缺的是
 * 「技能越积越多之后谁来体检」——重复、过长截断、无说明、
 * 待复核、陈年、指派了却没启用，全靠人肉翻列表。本段给既有
 * skill_load 加 curator=true 只读评审形（零新工具、零新存储）：
 * 对当前助理被指派的技能做确定性体检，结论以人话清单 +
 * details.curator332 卡数据面回给用户；评审只建议、永不自动
 * 删除/停用/合并——修剪动作仍由用户逐件拍板（防技能污染与
 * 误删，承 309 人审纪律）。 */
export type CuratorKind332 =
  | "duplicate" | "oversized" | "no-description"
  | "needs-review" | "stale" | "inactive";

export interface CuratorSkill332 {
  name: string;
  description: string;
  status: string;
  enabled: boolean;
  /** 正文字符数（注入截断判定，阈值与 store 注入单件上限同值）。 */
  contentChars: number;
  contentHash: string;
  scanLevel: string;
  needsConfirm: boolean;
  permsMissing: boolean;
  updatedAt: number;
}

export interface CuratorFinding332 {
  kind: CuratorKind332;
  names: string[];
  detail: string;
}

export interface CuratorReport332 {
  total: number;
  enabled: number;
  clean: boolean;
  findings: CuratorFinding332[];
}

/** 注入单件上限（skills/doc INJECT_PER_SKILL_CAP 同值；此处不
 *  import doc 防工具层多一条边，值漂移由 unit 对照钉住）。 */
export const CURATOR_INJECT_CAP332 = 4000;
/** 陈年阈值：180 天未更新才提示，不催人删。 */
export const CURATOR_STALE_MS332 = 180 * 24 * 60 * 60 * 1000;
const CURATOR_SECRET332 =
  /(sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,}|AKIA[A-Z0-9]{12,}|xox[bap]-[A-Za-z0-9-]{8,}|AIza[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._-]{12,})/;

function cleanCuratorName332(v: unknown): string {
  const t = typeof v === "string"
    ? v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
        .replace(/\s+/g, " ").trim()
    : "";
  if (!t) return "(unnamed skill)";
  if (CURATOR_SECRET332.test(t)) return "(name withheld)";
  return [...t].slice(0, 80).join("");
}

function curatorTokens332(text: string): Set<string> {
  const out = new Set<string>();
  const lower = text.toLowerCase();
  for (const w of lower.match(/[a-z0-9]{2,}/g) ?? []) out.add(w);
  const cjk = lower.replace(/[^\u3400-\u9fff]/g, "");
  for (let i = 0; i + 1 < cjk.length; i++) out.add(cjk.slice(i, i + 2));
  if (cjk.length === 1) out.add(cjk);
  return out;
}

const CURATOR_KIND_ORDER332: CuratorKind332[] = [
  "duplicate", "needs-review", "oversized", "no-description", "inactive", "stale",
];

/**
 * 确定性体检：同名/同内容/说明近重复（Jaccard>=0.8 且双方
 * token>=4，防短说明误报）归 duplicate；正文超注入上限、
 * 无说明、扫描高危/待确认/权限未声明、指派未启用或草稿、
 * 180 天未更新各归一类。同序输入同序输出（kind 序 + 名字序）。
 */
export function curatorReport332(
  skills: readonly CuratorSkill332[],
  now: number = Date.now(),
): CuratorReport332 {
  const list = skills.map((s) => ({ ...s, name: cleanCuratorName332(s.name) }));
  const findings: CuratorFinding332[] = [];
  const pairSeen = new Set<string>();
  const groupBy = (key: (s: CuratorSkill332) => string) => {
    const m = new Map<string, CuratorSkill332[]>();
    for (const s of list) {
      const k = key(s);
      if (!k) continue;
      const rows = m.get(k) ?? [];
      rows.push(s);
      m.set(k, rows);
    }
    return [...m.values()].filter((rows) => rows.length > 1);
  };
  for (const rows of groupBy((s) => s.name.toLowerCase())) {
    findings.push({ kind: "duplicate", names: rows.map((r) => r.name),
      detail: "same skill name assigned more than once" });
    for (let i = 0; i < rows.length; i++)
      for (let j = i + 1; j < rows.length; j++)
        pairSeen.add([rows[i]!.name, rows[j]!.name].sort().join("\u0000"));
  }
  for (const rows of groupBy((s) => s.contentHash)) {
    const names = [...new Set(rows.map((r) => r.name))];
    if (names.length < 2) continue;
    findings.push({ kind: "duplicate", names,
      detail: "identical skill content under different names" });
    for (let i = 0; i < names.length; i++)
      for (let j = i + 1; j < names.length; j++)
        pairSeen.add([names[i]!, names[j]!].sort().join("\u0000"));
  }
  const tokenSets = list.map((s) => curatorTokens332(s.description ?? ""));
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = tokenSets[i]!, b = tokenSets[j]!;
      if (a.size < 4 || b.size < 4) continue;
      const pairKey = [list[i]!.name, list[j]!.name].sort().join("\u0000");
      if (pairSeen.has(pairKey)) continue;
      let inter = 0;
      for (const t of a) if (b.has(t)) inter++;
      const union = a.size + b.size - inter;
      if (union > 0 && inter / union >= 0.8) {
        findings.push({ kind: "duplicate",
          names: [list[i]!.name, list[j]!.name],
          detail: "descriptions are near-identical; they likely cover the same job" });
      }
    }
  }
  for (const s of list) {
    if (s.scanLevel === "high" || s.needsConfirm || s.permsMissing) {
      const why = [
        s.scanLevel === "high" ? "safety scan flagged it" : "",
        s.needsConfirm ? "risk confirmation is still pending" : "",
        s.permsMissing ? "permissions were never declared" : "",
      ].filter(Boolean).join("; ");
      findings.push({ kind: "needs-review", names: [s.name], detail: why });
    }
    if (s.contentChars > CURATOR_INJECT_CAP332) {
      findings.push({ kind: "oversized", names: [s.name],
        detail: `body is ${s.contentChars} chars; only the first ${CURATOR_INJECT_CAP332} are loaded into context, the rest is silently out of reach` });
    }
    if (!(s.description ?? "").trim()) {
      findings.push({ kind: "no-description", names: [s.name],
        detail: "no description, so neither you nor the assistant can tell when it applies" });
    }
    if (!s.enabled || s.status !== "active") {
      findings.push({ kind: "inactive", names: [s.name],
        detail: s.status !== "active"
          ? "assigned but still a draft, so it never runs"
          : "assigned but switched off for this assistant" });
    }
    if (s.updatedAt > 0 && now - s.updatedAt > CURATOR_STALE_MS332) {
      findings.push({ kind: "stale", names: [s.name],
        detail: "not updated in over 180 days; check it still matches how you work" });
    }
  }
  findings.sort((x, y) =>
    CURATOR_KIND_ORDER332.indexOf(x.kind) - CURATOR_KIND_ORDER332.indexOf(y.kind)
    || x.names.join(",").localeCompare(y.names.join(",")));
  return {
    total: list.length,
    enabled: list.filter((s) => s.enabled && s.status === "active").length,
    clean: findings.length === 0,
    findings: findings.slice(0, 50),
  };
}

/* ---------- loop337 技能触发预览判定（扫描突破下一项） ----------
 * 背景（agent-scan-20261229 二.3/五.提效率2「技能命中加载替代
 * 从零推理」+ loop335/336 登记的技能命中率度量）：命中率真度量
 * 卡持久化写口径仍登记，但只读前半一直缺——用户问「我这样说
 * 会触发哪个技能/为什么没触发」，模型只能凭目录猜。本段给既有
 * skill_load 加 match="<说法>" 只读预览形（零新工具、零新存
 * 储、零持久化）：复用生产触发判定面 judgeTrigger（与触发评测
 * 同一确定性口径，声明抽取同 server-main 装配）对当前助理被
 * 指派技能逐件判定，四态回模型 + details.skillMatch337 卡数据
 * 面回用户。预览不加载、不执行、不记账；判定是声明匹配而非
 * 模型实际选择，更不是命中率——note 明示，不冒充。 */
export type SkillMatchVerdict337 = "hit" | "inactive" | "near" | "none";
export type SkillMatchState337 = "ready" | "off" | "draft" | "user-only";

export interface SkillMatchInput337 {
  name: string;
  enabled: boolean;
  status: string;
  userOnly: boolean;
  declarations: TriggerDeclarations;
}

export interface SkillMatchRow337 {
  name: string;
  state: SkillMatchState337;
  rule: string;
  matched: string[];
}

export interface SkillMatchReport337 {
  verdict: SkillMatchVerdict337;
  total: number;
  ready: number;
  top: SkillMatchRow337[];
  note: string;
}

const SKILL_MATCH_NOTE337 =
  "Preview only: nothing was loaded, executed or recorded. This is a deterministic match against each skill's declared triggers/description (the same judge as trigger evaluation), not a guarantee of what the assistant will pick in a live turn and not a hit-rate measurement.";

/**
 * 确定性预览：已启用+active+非 user-only 且触发 = hit；触发了
 * 但全是未启用/草稿/user-only = inactive（明示差启用这一步，
 * 不许讲成已能用）；无触发但有单 token 擦边 = near（差一点，
 * 可改说法或补触发声明）；其余 none。排序：规则权重
 * phrase>distinctive-term>terms、命中数、名字序，同入同出。
 * matched 只回与技能声明交集的词，密钥形词扣下不回显。
 */
export function skillMatch337(
  skills: readonly SkillMatchInput337[],
  query: string,
): SkillMatchReport337 {
  const weight: Record<string, number> = {
    phrase: 3, "distinctive-term": 2, terms: 1,
  };
  const judged = skills.map((s) => {
    const d = judgeTrigger(s.declarations,
      { skillName: s.name, query, runIndex: 0 });
    const state: SkillMatchState337 = s.userOnly ? "user-only"
      : s.status !== "active" ? "draft"
      : !s.enabled ? "off" : "ready";
    const matched = [...d.matchedPhrases, ...d.matchedTokens]
      .filter((m) => !CURATOR_SECRET332.test(m))
      .slice(0, 6);
    return { name: cleanCuratorName332(s.name), state,
      rule: d.rule, matched, triggered: d.triggered,
      hits: d.matchedPhrases.length + d.matchedTokens.length };
  });
  const byRank = (a: typeof judged[number], b: typeof judged[number]) =>
    (weight[b.rule] ?? 0) - (weight[a.rule] ?? 0)
    || b.hits - a.hits || a.name.localeCompare(b.name);
  const ready = judged.filter((r) => r.state === "ready").length;
  const hitRows = judged.filter((r) => r.triggered && r.state === "ready")
    .sort(byRank);
  const inactiveRows = judged.filter((r) => r.triggered && r.state !== "ready")
    .sort(byRank);
  const nearRows = judged.filter((r) => !r.triggered && r.hits >= 1)
    .sort(byRank);
  const verdict: SkillMatchVerdict337 = hitRows.length ? "hit"
    : inactiveRows.length ? "inactive"
    : nearRows.length ? "near" : "none";
  const top = (verdict === "hit" ? hitRows
    : verdict === "inactive" ? inactiveRows
    : verdict === "near" ? nearRows : [])
    .slice(0, 5)
    .map(({ name, state, rule, matched }) => ({ name, state, rule, matched }));
  return { verdict, total: judged.length, ready, top,
    note: SKILL_MATCH_NOTE337 };
}

export function registerSkillLoadTool(registry: ToolRegistry, store: SkillStore): void {
  const exec: ToolExecutor = async (args, ctx) => {
    const raw = (args ?? {}) as Record<string, unknown>;
    /* loop337 match 形：与 name/curator 互斥、说法须为非空短
       串、未知字段明拒——预览是只读判定，坏形不许顺手加载。 */
    if (raw.match !== undefined) {
      const extra = Object.keys(raw).filter(
        (k) => k !== "match" && !SKILL_ALIASES103.includes(k) && raw[k] !== undefined);
      if (extra.length)
        bad103(`skill_load match form takes no field(s) ${extra.join(", ")}; send only match:"<the phrasing to test>" — nothing was previewed or loaded`);
      if (SKILL_ALIASES103.some((k) => raw[k] !== undefined && String(raw[k]).trim()))
        bad103("skill_load match previews which assigned skill a phrasing would trigger and takes no skill name; send either match or name, not both — nothing was previewed or loaded");
      if (typeof raw.match !== "string" || !raw.match.trim())
        bad103('skill_load match must be the phrasing to test as a non-empty string, e.g. match:"帮我整理发票" — nothing was previewed or loaded');
      const query = raw.match.trim();
      if ([...query].length > 500)
        bad103(`skill_load match is too long (${[...query].length} > 500 chars); send one phrasing to test, not a document — nothing was previewed or loaded`);
      const botId = ctx.actor?.botId ?? "web";
      const inputs: SkillMatchInput337[] = [];
      for (const row of store.assignmentsForBot(botId)) {
        const rec = store.get(row.skillId);
        if (!rec) continue;
        const content = store.contentOf(rec.id);
        const declarations = (content
          ? triggerDeclarationsFromContent(content) : undefined)
          ?? { phrases: [], surface: rec.description ?? "" };
        let userOnly = false;
        if (content) {
          try {
            userOnly = skillInvocation(parseSkillDoc(content).fm)
              .disableModelInvocation === true;
          } catch { /* raw content: not user-only, as in loadForBot */ }
        }
        inputs.push({ name: rec.name, enabled: row.enabled,
          status: rec.status, userOnly, declarations });
      }
      const report = skillMatch337(inputs, query);
      const verdictLine = {
        hit: "That phrasing triggers an enabled skill (top match first). If the user's actual task is that, load it by name before following it; do not invent its procedure.",
        inactive: "That phrasing matches a skill that is NOT usable yet (switched off, still a draft, or user-invoke only). Say so plainly and offer to enable it; never present it as ready.",
        near: "No skill triggers on that phrasing, but the one(s) below came close (a single shared term). Suggest rephrasing closer to the skill's job, or adding trigger phrases to its description.",
        none: report.total === 0
          ? "This assistant has no assigned skills, so nothing can trigger."
          : "That phrasing triggers none of this assistant's assigned skills.",
      }[report.verdict];
      const lines = report.top.map((r) =>
        `- ${r.name} [${r.state}, ${r.rule}]`
        + (r.matched.length ? ` matched: ${r.matched.join(", ")}` : ""));
      const text = [
        `Skill trigger preview: ${report.total} assigned skill(s), ${report.ready} ready. Verdict: ${report.verdict}.`,
        verdictLine,
        ...(lines.length ? [lines.join("\n")] : []),
        report.note,
        "Present the verdict in the user's language, briefly.",
      ].join("\n\n");
      return {
        text,
        details: { skillMatch337: { v: 1, verdict: report.verdict,
          total: report.total, ready: report.ready,
          top: report.top.map((r) => ({ name: r.name, state: r.state })) } },
        clientSummary: `Skill trigger preview: ${report.verdict}`
          + (report.top.length ? ` (${report.top[0]!.name})` : ""),
      };
    }
    /* loop332 curator 形：与 name 互斥、只认 curator:true、
       未知字段明拒——评审是只读体检，坏形不许顺手加载技能。 */
    if (raw.curator !== undefined) {
      const extra = Object.keys(raw).filter(
        (k) => k !== "curator" && !SKILL_ALIASES103.includes(k) && raw[k] !== undefined);
      if (extra.length)
        bad103(`skill_load curator form takes no field(s) ${extra.join(", ")}; send only curator:true — nothing was reviewed or loaded`);
      if (raw.curator !== true)
        bad103("skill_load curator must be true to run the skill checkup; omit it to load one skill by name — nothing was reviewed or loaded");
      if (SKILL_ALIASES103.some((k) => raw[k] !== undefined && String(raw[k]).trim()))
        bad103("skill_load curator:true reviews this assistant's assigned skills and takes no skill name; send either curator:true or name, not both — nothing was reviewed or loaded");
      const botId = ctx.actor?.botId ?? "web";
      const skills: CuratorSkill332[] = store.assignmentsForBot(botId).map((row) => {
        const rec = store.get(row.skillId);
        if (!rec) {
          return { name: "(missing skill)", description: "", status: "missing",
            enabled: row.enabled, contentChars: 0, contentHash: "",
            scanLevel: "ok", needsConfirm: false, permsMissing: false, updatedAt: 0 };
        }
        return { name: rec.name, description: rec.description ?? "",
          status: rec.status, enabled: row.enabled,
          contentChars: (store.contentOf(rec.id) ?? "").length,
          contentHash: rec.contentHash ?? "",
          scanLevel: rec.scan?.level ?? "ok",
          needsConfirm: rec.needsConfirm === true,
          permsMissing: rec.permsMissing === true,
          updatedAt: rec.updatedAt ?? 0 };
      });
      const report = curatorReport332(skills);
      const lines = report.findings.map((f) =>
        `- [${f.kind}] ${f.names.join(" + ")} — ${f.detail}`);
      const text = [
        `Skill checkup for this assistant: ${report.total} assigned skill(s), ${report.enabled} enabled and active.`,
        report.clean
          ? "Nothing needs pruning: no duplicates, oversized bodies, missing descriptions, pending reviews, inactive assignments or stale skills were found."
          : `Found ${report.findings.length} item(s) worth a look:\n${lines.join("\n")}`,
        "Present this as suggestions only, in the user's language. The checkup changed nothing: never delete, disable, merge or edit a skill unless the user explicitly picks which ones.",
      ].join("\n\n");
      return {
        text,
        details: { curator332: { v: 1, total: report.total, enabled: report.enabled,
          clean: report.clean,
          findings: report.findings.slice(0, 12).map((f) => ({ kind: f.kind, names: f.names.slice(0, 6) })) } },
        clientSummary: report.clean
          ? `Skill checkup: ${report.total} assigned, nothing to prune`
          : `Skill checkup: ${report.findings.length} item(s) to review`,
      };
    }
    const name = skillName103(raw);
    try {
      const loaded = store.loadForBot(ctx.actor?.botId ?? "web", name);
      return {
        text: `Skill "${loaded.name}"${loaded.description ? ` — ${loaded.description}` : ""}\n\n${loaded.body}${loaded.files.length ? `\n\n[Bundled files (named only, never executed): ${loaded.files.join(", ")}]` : ""}`,
        details: { skill: loaded.name, files: loaded.files },
      };
    } catch (e) {
      throw new ToolError("not-found", errorMessage(e) /* D188 */);
    }
  };
  registry.register({
    name: "skill_load",
    description: "Load the full procedure text of one ENABLED skill by name (see the enabled-skills catalogue in your instructions). Use it before following a catalogue-only skill; never invent a skill's procedure. Read-only; grants no permission and waives no approval. Skill checkup form: when the user asks to tidy, prune, dedupe or review this assistant's skills (整理技能/技能体检/哪些技能重复), call with curator:true and no name — it reports duplicates, oversized or stale skills and pending reviews as suggestions only and changes nothing; never delete or disable a skill unless the user explicitly picks it. Trigger preview form: when the user asks which skill a phrasing would trigger or why a skill did not trigger (会触发哪个技能/为什么没触发技能/which skill would this trigger), call with match:'<the phrasing>' and no name — it deterministically previews the match against assigned skills' declared triggers and loads nothing; a preview is not a guarantee of live behaviour and not a hit-rate.", /* loop332 */
    parameters: {
      type: "object",
      properties: {
        name: { description: "Enabled skill name from the catalogue (aliases: skill, skillName, skill_name, id)" },
        skill: { description: "Alias of name" },
        skillName: { description: "Alias of name" },
        skill_name: { description: "Alias of name" },
        id: { description: "Alias of name (skill id)" },
        curator: { description: "true = read-only skill checkup for this assistant (duplicates/oversized/stale/pending review); takes no name" }, /* loop332 */
        match: { description: "Phrasing to preview against assigned skills' declared triggers (which skill would this trigger); read-only, loads nothing, takes no name" }, /* loop337 */
      },
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, exec);
}
