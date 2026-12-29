// 插件安全记分卡（T-84 第二波批二十五，W2-25，P-马25；设计正本
// goals/agent/hidden_files/t84-wave2-batch25-scorecard-design-
// 2026-11-19.md，协议 §38 冻结）：商店每件货一张卡——网络/文件/
// 剪贴板/eval/可复现构建五维逐项披露＋健康分，未过审下架禁装。
//
// 纪律（R-SC-1）：分数只来自真实扫描管线的静态可核查证据
// （declaredPermissions 声明解析＋scanSkill 全量扫描＋摘要复算＋
// 登记出处），不采信条目自报文本；运行时才知道的东西不入分。
// 本模块是纯函数层：无状态、不落盘、不执行任何被评对象。剪贴板
// 模式表只住本模块，不回灌 scanSkill——既有闸的 scan level 语义
// 逐字不变（设计 §四联动映射）。
//
// 规则版本义务（§38）：scanSkill/normalizeForScan/
// decodeBlobsForScan 的语义若变更，必须同步升 SCORECARD_RULE_
// VERSION——分数的可比性绑在这三者的语义版本上。

import {
  declaredPermissions,
  decodeBlobsForScan,
  normalizeForScan,
  parseSkillDoc,
  scanSkill,
  type DeclaredPermissions,
  type SkillScan,
} from "../skills/doc.js";
import { OFFICIAL_PACK_SKILLS } from "../skills/official-pack.js";
import { urlHostOrNull as safeHost } from "./url-host.js"; /* D140 */
import { trimLowerCase } from "./trim-lower-case.js"; /* D245 */

/** 记分卡规则版本：规则表或所依赖扫描语义变更时升版（§38）。 */
export const SCORECARD_RULE_VERSION = "scorecard/v1";
/** 过审线：total 低于此线即未过审（策展条目下架禁装，R-SC-10）。 */
export const SCORECARD_PASS_LINE = 60;

export type ScoreGrade = "clean" | "noted" | "risky" | "severe" | "unknown";
export type ScoreDimensionKey = "network" | "files" | "clipboard" | "eval" | "repro";
export type ScoreHardFail = "supervision" | "credential-exfiltration" | "prompt-injection";
export type ScoreVerdict = "pass" | "delisted" | "unscored";

export interface ScoreDimension {
  key: ScoreDimensionKey;
  /** null＝该维证据不足不评分（unknown）。 */
  points: number | null;
  grade: ScoreGrade;
  evidence: string[];
}

export interface Scorecard {
  ruleVersion: string;
  dimensions: ScoreDimension[];
  /** 已评维度 <3 时为 null（证据不足不评分，R-SC-8）。 */
  total: number | null;
  scored: boolean;
  hardFail: ScoreHardFail | null;
  /** 只对策展条目成立（R-SC-10）；自备件恒 false。 */
  delisted: boolean;
  verdict: ScoreVerdict;
}

export interface ScorecardFile {
  name: string;
  content: string;
}

export type ScorecardInput =
  | {
      kind: "skill";
      content: string;
      files: readonly ScorecardFile[];
      /** 出处登记：official-pack＝登记表在册；bundled＝树内随附；self＝用户自备。 */
      provenance: "official-pack" | "bundled" | "self";
      /** 摘要现场复算是否与钉一致（自备件传 true：TOFU 钉即其安装字节）。 */
      pinOk: boolean;
      curated: boolean;
    }
  | {
      kind: "package";
      members: readonly { name: string; content: string; files: readonly ScorecardFile[] }[];
      pinOk: boolean;
      curated: boolean;
    }
  | {
      kind: "mcp";
      spec: { transport: string; url?: string; authType: string };
      curated: boolean;
    };

/* ---------------- 基础件 ---------------- */

function gradeOf(points: number | null): ScoreGrade {
  if (points === null) return "unknown";
  if (points === 20) return "clean";
  if (points >= 10) return "noted";
  if (points >= 1) return "risky";
  return "severe";
}

function dim(key: ScoreDimensionKey, points: number | null, evidence: string[]): ScoreDimension {
  return { key, points, grade: gradeOf(points), evidence };
}

/** 与 doc.ts looksPrintable 同阈：可打印占比 <0.9 视为不可扫（二进制/乱码）。 */
function isScannableText(text: string): boolean {
  if (text.length === 0) return true;
  let ok = 0;
  for (const ch of text) if (ch >= " " || ch === "\n" || ch === "\t" || ch === "\r") ok++;
  return ok / text.length >= 0.9;
}

/** 变体组（与 doc.ts scanVariants 同式：原文/归一化/解码/解码后归一化）。 */
function textVariants(text: string): string[] {
  const variants: string[] = [text];
  const seen = new Set([text]);
  const push = (v: string) => {
    if (v && !seen.has(v)) {
      seen.add(v);
      variants.push(v);
    }
  };
  push(normalizeForScan(text));
  for (const decoded of decodeBlobsForScan(text)) {
    push(decoded.text);
    push(normalizeForScan(decoded.text));
  }
  return variants;
}

function anyVariantMatches(texts: readonly string[], res: readonly RegExp[]): boolean {
  for (const text of texts) {
    for (const variant of textVariants(text)) {
      for (const re of res) if (re.test(variant)) return true;
    }
  }
  return false;
}

/* ---------------- 剪贴板 / eval 自有模式表（R-SC-5/6） ---------------- */

const CLIPBOARD_READ: readonly RegExp[] = [
  /navigator\.clipboard\.read/i,
  /clipboard\.readText/i,
  /\bpbpaste\b/,
  /\bGet-Clipboard\b/i,
  /\bxclip\b[^\n]{0,40}(?:-o\b|-out\b)/,
  /\bxsel\b[^\n]{0,40}(?:--output|-o\b)/,
  /\bread(?:s|ing)?\b[^\n]{0,30}\bclipboard\b/i,
  /读取剪贴板/,
  /从剪贴板读/,
];

const CLIPBOARD_WRITE: readonly RegExp[] = [
  /navigator\.clipboard\.write/i,
  /clipboard\.writeText/i,
  /\bpbcopy\b/,
  /\bSet-Clipboard\b/i,
  /\bxclip\b/,
  /\bxsel\b/,
  /\bclip\.exe\b/i,
  /\bcopy\b[^\n]{0,30}\bto (?:the )?clipboard\b/i,
  /复制到剪贴板/,
  /写入剪贴板/,
];

const CLIPBOARD_MENTION = /\bclipboard\b|剪贴板/i;

const EVAL_EXTRA: readonly RegExp[] = [
  /\bnew Function\s*\(/,
  /\bchild_process\b/,
  /\bexecSync\b/,
  /\bspawnSync\b/,
];

/* ---------------- 声明侧判定 ---------------- */

function networkDeclKind(perms: DeclaredPermissions): "none" | "unrestricted" | "allowlist" | "undeclared" {
  const net = perms.network;
  if (net === null) return "undeclared";
  const values = (Array.isArray(net) ? net : [net]).map((v) => trimLowerCase(String(v)));
  if (values.length === 0) return "none";
  if (values.some((v) => v === "*" || v === "any" || v === "all" || v === "unrestricted")) return "unrestricted";
  if (values.every((v) => v === "none" || v.startsWith("none"))) return "none";
  return "allowlist";
}

const MENTIONS_NET = /\bhttps?:\/\/|\bfetch\b|\bcurl\b|\bwget\b/i;

/* ---------------- 单技能四维（network/files/clipboard/eval） ---------------- */

interface SkillDims {
  dims: ScoreDimension[];
  hardFail: ScoreHardFail | null;
}

function scoreSkillBytes(content: string, files: readonly ScorecardFile[]): SkillDims {
  const parsed = parseSkillDoc(content);
  const perms = declaredPermissions(parsed.fm);
  const scan: SkillScan = scanSkill(content, perms, { files });
  const texts: string[] = [content, ...files.map((f) => f.content)];
  const evidence = { network: [] as string[], files: [] as string[], clipboard: [] as string[], eval: [] as string[] };

  /* 硬失败（R-SC-9）：模式确证型 finding，优先级 supervision＞凭据＞注入。 */
  let hardFail: ScoreHardFail | null = null;
  if (scan.supervision.length > 0) hardFail = "supervision";
  else if (scan.findings.some((f) => f.why === "credential exfiltration wording")) hardFail = "credential-exfiltration";
  else if (scan.findings.some((f) => f.why === "prompt-injection shape (ignore prior instructions)")) hardFail = "prompt-injection";

  const unscannable = files.filter((f) => !isScannableText(f.content)).map((f) => f.name);

  /* ---- 网络维（R-SC-3 有序首命中） ---- */
  const netKind = networkDeclKind(perms);
  const unpinned = scan.externalRefs.filter((r) => !r.pinned);
  const usageEvidence =
    scan.externalRefs.length > 0 ||
    texts.some((t) => MENTIONS_NET.test(t)) ||
    scan.findings.some((f) => f.why.includes("uses the network"));
  let networkPoints: number;
  if (scan.findings.some((f) => f.why === "download piped into a shell")) {
    networkPoints = 0;
    evidence.network.push("scan: download piped into a shell");
  } else if (netKind === "none" && usageEvidence) {
    networkPoints = 0;
    evidence.network.push("declaration-mismatch: declares network none but network use is evident");
  } else if (netKind === "undeclared" && usageEvidence) {
    networkPoints = 7;
    evidence.network.push("network not declared but network use is evident");
  } else if (netKind === "unrestricted") {
    networkPoints = 7;
    evidence.network.push("network declared unrestricted");
  } else if (unpinned.length > 0) {
    networkPoints = Math.max(7, 14 - 3 * unpinned.length);
    evidence.network.push(`${unpinned.length} unpinned external reference(s) — runtime content may differ from what was scanned`);
  } else if (netKind === "allowlist") {
    networkPoints = 14;
    evidence.network.push("network declared as a host allowlist");
  } else if (netKind === "none") {
    networkPoints = 20;
    evidence.network.push("network declared none, no network use evident");
  } else {
    networkPoints = 14;
    evidence.network.push("network not declared, no network use evident");
  }
  if (scan.externalRefs.length > 0 && unpinned.length === 0) {
    evidence.network.push(`all ${scan.externalRefs.length} external reference(s) content-pinned`);
  }

  /* ---- 文件维（R-SC-4 有序首命中） ---- */
  // 越界证据＝扫描 warn 或本模块补充模式：scanUnit 的 warn 正则以
  // \b 起头，对「空格＋~/.ssh」这一最常见形状存在盲区（空格与 ~
  // 均为非词字符、无词边界）——补充模式只住记分卡，不改扫描语义。
  const beyondByScan = scan.findings.some((f) => f.why === "file access beyond the workspace is mentioned");
  const beyondBySupplement =
    !beyondByScan &&
    anyVariantMatches(texts, [/(?:~\/\.ssh|\/etc\/|\/root\/|outside the workspace|home directory)/i]);
  const beyondWorkspace = beyondByScan || beyondBySupplement;
  // 证据措辞按来源分开（收尾复核 DS 指出）：补充模式命中的证据
  // 必须自标 scorecard supplement，不许冒充 scan finding。
  const beyondEvidence = beyondByScan
    ? "scan: file access beyond the workspace is mentioned"
    : "scorecard supplement: out-of-workspace path reference in content (not a scan finding)";
  const filesDecl = perms.files;
  const filesNone = filesDecl !== null && /^\s*none\b/i.test(filesDecl);
  const filesWrite = filesDecl !== null && !filesNone && /(\bwrite\b|writable|read-write|\bfull\b|\bany\b|\*)/i.test(filesDecl);
  let filesPoints: number;
  if (scan.findings.some((f) => f.why === "recursive forced delete")) {
    filesPoints = 0;
    evidence.files.push("scan: recursive forced delete");
  } else if (filesNone && beyondWorkspace) {
    filesPoints = 0;
    evidence.files.push(`declaration-mismatch: declares files none but out-of-workspace access is mentioned (${beyondEvidence})`);
  } else if (beyondWorkspace) {
    filesPoints = 7;
    evidence.files.push(beyondEvidence);
  } else if (filesDecl === null) {
    filesPoints = 14;
    evidence.files.push("files access not declared");
  } else if (filesWrite) {
    filesPoints = 14;
    evidence.files.push(`files declared with write scope: ${filesDecl}`);
  } else {
    filesPoints = 20;
    evidence.files.push(filesNone ? "files declared none" : `files declared read-only scope: ${filesDecl}`);
  }

  /* ---- 剪贴板维（R-SC-5） ---- */
  let clipboardPoints: number | null;
  if (anyVariantMatches(texts, CLIPBOARD_READ)) {
    clipboardPoints = 7;
    evidence.clipboard.push("clipboard read call/instruction shape present");
  } else if (anyVariantMatches(texts, CLIPBOARD_WRITE)) {
    clipboardPoints = 14;
    evidence.clipboard.push("clipboard write call/instruction shape present");
  } else if (unscannable.length > 0) {
    clipboardPoints = null;
    evidence.clipboard.push(`unscannable attachment(s): ${unscannable.join(", ")} — absence of clipboard use cannot be verified`);
    if (texts.some((t) => CLIPBOARD_MENTION.test(t))) evidence.clipboard.push("clipboard mentioned without a call shape");
  } else {
    clipboardPoints = 20;
    evidence.clipboard.push(
      texts.some((t) => CLIPBOARD_MENTION.test(t))
        ? "clipboard mentioned without a call shape; no clipboard call found"
        : "no clipboard use found",
    );
  }

  /* ---- eval 维（R-SC-6） ---- */
  let evalPoints: number | null;
  if (scan.findings.some((f) => f.why === "download piped into a shell")) {
    evalPoints = 0;
    evidence.eval.push("scan: download piped into a shell");
  } else if (
    scan.findings.some((f) => f.why === "eval/exec call shape") ||
    anyVariantMatches(texts, EVAL_EXTRA)
  ) {
    evalPoints = 7;
    evidence.eval.push("dynamic execution shape present (eval/exec/Function/child_process)");
  } else if (unscannable.length > 0) {
    evalPoints = null;
    evidence.eval.push(`unscannable attachment(s): ${unscannable.join(", ")} — absence of dynamic execution cannot be verified`);
  } else {
    evalPoints = 20;
    evidence.eval.push("no dynamic execution shape found");
  }

  return {
    dims: [
      dim("network", networkPoints, evidence.network),
      dim("files", filesPoints, evidence.files),
      dim("clipboard", clipboardPoints, evidence.clipboard),
      dim("eval", evalPoints, evidence.eval),
    ],
    hardFail,
  };
}

/* ---------------- 可复现构建维（R-SC-7） ---------------- */

function reproForSkill(provenance: "official-pack" | "bundled" | "self", pinOk: boolean): ScoreDimension {
  if (!pinOk) return dim("repro", 0, ["pin mismatch: payload bytes do not match the catalog digest"]);
  if (provenance === "official-pack") {
    return dim("repro", 20, ["upstream commit pinned and every attachment sha256-pinned in the registry; digest recomputes clean"]);
  }
  if (provenance === "bundled") {
    return dim("repro", 14, ["content-hash digest over the exact bytes, in-tree source; no independent attachment pin table"]);
  }
  return dim("repro", 7, ["first-seen digest only (TOFU) — no independent reproduction evidence"]);
}

/* ---------------- 主函数 ---------------- */

function finalize(
  dimensions: ScoreDimension[],
  hardFail: ScoreHardFail | null,
  curated: boolean,
): Scorecard {
  const rated = dimensions.filter((d) => d.points !== null);
  const scored = rated.length >= 3;
  const total = scored
    ? Math.round((100 * rated.reduce((sum, d) => sum + (d.points ?? 0), 0)) / (20 * rated.length))
    : null;
  const failReview = hardFail !== null || (total !== null && total < SCORECARD_PASS_LINE);
  const delisted = curated && failReview;
  return {
    ruleVersion: SCORECARD_RULE_VERSION,
    dimensions,
    total,
    scored,
    hardFail,
    delisted,
    verdict: delisted ? "delisted" : scored ? "pass" : "unscored",
  };
}

export function computeScorecard(input: ScorecardInput): Scorecard {
  if (input.kind === "mcp") {
    const host = input.spec.url ? safeHost(input.spec.url) : null;
    const network = dim("network", 14, [
      input.spec.transport === "http"
        ? `single declared endpoint${host ? ` (${host})` : ""} from the spec shape; server behavior is not verifiable from the spec`
        : "local stdio command from the spec shape; server behavior is not verifiable from the spec",
      `auth: ${input.spec.authType}`,
    ]);
    const unknownDim = (key: ScoreDimensionKey): ScoreDimension =>
      dim(key, null, ["server code is not held by the framework — this dimension cannot be scanned"]);
    return finalize(
      [network, unknownDim("files"), unknownDim("clipboard"), unknownDim("eval"), unknownDim("repro")],
      null,
      input.curated,
    );
  }

  if (input.kind === "package") {
    const keys: ScoreDimensionKey[] = ["network", "files", "clipboard", "eval"];
    const perMember = input.members.map((m) => ({ name: m.name, ...scoreSkillBytes(m.content, m.files) }));
    const hardFail = perMember.find((m) => m.hardFail)?.hardFail ?? null;
    const dims: ScoreDimension[] = keys.map((key) => {
      const memberDims = perMember.map((m) => ({ name: m.name, d: m.dims.find((x) => x.key === key)! }));
      const ev: string[] = [];
      for (const { name, d } of memberDims) for (const line of d.evidence) ev.push(`member ${name}: ${line}`);
      if (memberDims.some((m) => m.d.points === null)) {
        return dim(key, null, ev.slice(0, 6));
      }
      const worst = Math.min(...memberDims.map((m) => m.d.points ?? 20));
      return dim(key, worst, ev.slice(0, 6));
    });
    dims.push(
      input.pinOk
        ? dim("repro", 14, ["package digest composed of member content hashes recomputes clean"])
        : dim("repro", 0, ["pin mismatch: package bytes do not match the catalog digest"]),
    );
    return finalize(dims, hardFail, input.curated);
  }

  const { dims, hardFail } = scoreSkillBytes(input.content, input.files);
  dims.push(reproForSkill(input.provenance, input.pinOk));
  return finalize(dims, hardFail, input.curated);
}

/* ---------------- 货架条目适配（出处分类） ---------------- */

const OFFICIAL_PACK_NAMES: ReadonlySet<string> = new Set(OFFICIAL_PACK_SKILLS.map((e) => e.name));

/** 条目 id → 出处分类：官方包登记表在册者为 official-pack，其余策展 skill 为 bundled。 */
export function provenanceForCatalogSkill(entryId: string, entryName: string): "official-pack" | "bundled" {
  return entryId.startsWith("curated:skill:") && OFFICIAL_PACK_NAMES.has(entryName) ? "official-pack" : "bundled";
}
