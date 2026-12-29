// 导入钉源（G-63 余项②；K-68 在导入侧的补环）：从外部来源（GitHub
// 等）导入技能/插件时，把来源在导入那一刻的 commit 钉进记录并冻
// 结。此后任何一次拉取见到的 commit 与钉定值不一致都必须显式告
// 警——不许静默跟随已被替换的内容（与 K-68 扫描侧「未钉 warn」
// 衔接成闭环：扫描侧管文档里的引用有没有钉，导入侧管导入的那一
// 份有没有冻）。
// 本模块是无状态纯函数面：钉定值的形状、校验、从来源引用里提取
// commit、以及「钉定值 vs 本次所见」的比对判定。记录与告警的落
// 点在各导入路径自身（skills/store 的 importSkill、plugins/host
// 的 install），不在这里另建存储。

/** commit 钉定值：全 40 位小写十六进制（与 Grok 市场钉法同口径）。 */
export const COMMIT_SHA_RE = /^[0-9a-f]{40}$/;

export function isCommitSha(value: unknown): value is string {
  return typeof value === "string" && COMMIT_SHA_RE.test(value);
}

export interface SourcePin {
  /** 被钉死的源 commit（40 位小写十六进制）。 */
  commit: string;
  /** 来源引用（URL/路径/市场条目名——只是出处标注，不作信任依据）。 */
  source: string;
  /** 钉定时刻（epoch 毫秒）。 */
  pinnedAt: number;
}

/** 造钉：形状不合响亮抛错——把分支/标签名冒充 commit 钉进来是静默降级，不许。 */
export function makeSourcePin(commit: string, source: string, now: number = Date.now()): SourcePin {
  if (!isCommitSha(commit)) {
    throw new Error(`source pin: "${String(commit).slice(0, 48)}" is not a full 40-char lowercase commit sha`);
  }
  return { commit, source: String(source || ""), pinnedAt: now };
}

/**
 * 从来源引用（URL/路径/裸串）里提取 commit：整串即 sha，或串中出
 * 现一段被非十六进制字符包围的 40 位十六进制（/tree/<sha>、
 * /commit/<sha>、archive/<sha>.tar.gz 等形状）。64 位内容哈希里
 * 的 40 位子串不算（边界字符仍是十六进制，天然排除）。
 */
export function extractCommitFromRef(text: unknown): string | null {
  const raw = String(text || "").trim();
  if (!raw) return null;
  if (isCommitSha(raw)) return raw;
  const m = /(?:^|[^0-9a-f])([0-9a-f]{40})(?:[^0-9a-f]|$)/.exec(raw);
  return m ? (m[1] as string) : null;
}

export type SourcePinCheck =
  /** 记录上没有钉定值——本次所见无从比对（不是通过，只是无钉）。 */
  | { status: "no-pin" }
  /** 本次所见与钉定值一致。 */
  | { status: "match"; pin: SourcePin }
  /** 本次所见与钉定值不一致——显式告警面，调用方必须让用户看见。 */
  | { status: "changed"; pin: SourcePin; seenCommit: string }
  /** 记录有钉，但本次拉取没有携带 commit——按未钉处理并告警（K-68 口径）。 */
  | { status: "unpinned-fetch"; pin: SourcePin };

/** 钉定值 vs 本次所见的比对判定（纯函数）。seenCommit 形状不合视同未携带。 */
export function checkSourcePin(pin: SourcePin | undefined, seenCommit: string | null | undefined): SourcePinCheck {
  if (!pin) return { status: "no-pin" };
  if (!seenCommit || !isCommitSha(seenCommit)) return { status: "unpinned-fetch", pin };
  if (seenCommit === pin.commit) return { status: "match", pin };
  return { status: "changed", pin, seenCommit };
}
