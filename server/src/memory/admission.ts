// 准入裁决层（批 9 · 规格 §1）：候选落库前先过闸——决定一条候选
// 配不配成为 durable memory、以什么生命周期层级落库。
// 纪律（规格 §1.3）：确定性规则先行（形状/凭据形状/来源信任类），
// 本层不调模型；每次裁决由调用方写 memory/admission 事件留痕
// （被拒也要留痕，防投毒无声）。裁决只看候选＋来源，不读事实正文
// 之外的状态——冲突检查在 reconcile 内、按 §3 分界处理。
import { createHash } from "node:crypto";
import { hasUnsafeFieldChars, looksLikeSecret, MAX_FIELD_CHARS, MAX_OBJECT_CHARS } from "./extract.js";
import { factKeyPart } from "./store.js";
import type { AdmissionVerdict, FactCandidate, MemorySource } from "./types.js";

export interface AdmissionDecision {
  verdict: AdmissionVerdict;
  /** 本版裁决恒由确定性规则给出（模型裁决只处理规则放行的模糊带，
   * 冲突面已由账本承接，本层不引入模型裁决）。 */
  decidedBy: "rule";
  reasonCode: string;
  /** 候选内容摘要（subject/predicate/object 规范化后 sha256 前 16 位）：
   * 入账留痕用，不落正文。 */
  candidateDigest: string;
}

export function candidateDigest(candidate: FactCandidate): string {
  // JSON 数组材料：无分隔拼接会让 (ab,c,d) 与 (a,bc,d) 摘要碰撞。
  const material = JSON.stringify([
    factKeyPart(typeof candidate.subject === "string" ? candidate.subject : ""),
    factKeyPart(typeof candidate.predicate === "string" ? candidate.predicate : ""),
    factKeyPart(typeof candidate.object === "string" ? candidate.object : ""),
  ]);
  return createHash("sha256").update(material).digest("hex").slice(0, 16);
}

/** 来源信任类 → 缺省生命周期（规格 §1.4）。 */
function foldKind(kind: unknown): string {
  return typeof kind === "string" ? kind.normalize("NFKC").trim().toLowerCase() : "";
}

export function lifecycleForSource(kind: MemorySource["kind"]): "tentative" | "confirmed" | null {
  switch (foldKind(kind)) {
    case "manual":
    case "seed":
      return "confirmed";
    case "extraction":
    case "tool":
      return "tentative";
    case "consolidation":
      return null; // 整合不直接产新事实（hold）
    default:
      return null; // 未知来源不给生命周期（fail-closed，不落 undefined）
  }
}

/** 出生证据量（规格 §1.5）：有证据引用按引用数；无引用时
 * manual/seed 记 1（人亲手写即一份证据），其余记 0。 */
export function birthEvidenceCount(kind: MemorySource["kind"], evidenceRefs: number): number {
  if (typeof evidenceRefs === "number" && Number.isFinite(evidenceRefs) && evidenceRefs > 0) {
    return Math.min(1000, Math.floor(evidenceRefs));
  }
  const folded = foldKind(kind);
  return folded === "manual" || folded === "seed" ? 1 : 0;
}

export class AdmissionGate {
  /** 对一条 assert 候选裁决。retract 不经本闸（撤回是时态操作）。 */
  decide(candidate: FactCandidate, source: MemorySource): AdmissionDecision {
    const digest = candidateDigest(candidate);
    const done = (verdict: AdmissionVerdict, reasonCode: string): AdmissionDecision => ({
      verdict,
      decidedBy: "rule",
      reasonCode,
      candidateDigest: digest,
    });
    // 形状规则先行：字段缺失/空白的断言不落库（直接 reconcile 的调用方
    // 不经 validateCandidates，本闸是最后一道形状线）。
    const subject = (typeof candidate.subject === "string" ? candidate.subject : "").trim();
    const predicate = (typeof candidate.predicate === "string" ? candidate.predicate : "").trim();
    const object = (typeof candidate.object === "string" ? candidate.object : "").trim();
    if (!subject || !predicate || !object
      || [...subject].length > MAX_FIELD_CHARS || [...predicate].length > MAX_FIELD_CHARS
      || [...object].length > MAX_OBJECT_CHARS
      || hasUnsafeFieldChars(subject) || hasUnsafeFieldChars(predicate) || hasUnsafeFieldChars(object)) {
      return done("reject", "malformed-candidate");
    }
    // 凭据形状（与抽取校验同一口径）：形状级过滤、不冒充 DLP。
    if (looksLikeSecret(subject) || looksLikeSecret(predicate) || looksLikeSecret(object)) {
      return done("reject", "secret-shaped");
    }
    switch (foldKind(source?.kind)) {
      case "extraction":
        return done("admit-tentative", "extraction-default");
      case "tool":
        return done("admit-tentative", "tool-default");
      case "manual":
        return done("admit-confirmed", "manual-trusted");
      case "seed":
        return done("admit-confirmed", "seed-trusted");
      case "consolidation":
        // 整合只许提议晋级/降格，不许无中生有新事实（规格 §1.4）。
        return done("hold", "consolidation-no-new-facts");
      default:
        // 未知/拼写变体来源：明拒留痕，永不落 undefined 裁决。
        return done("reject", "unknown-source");
    }
  }
}
