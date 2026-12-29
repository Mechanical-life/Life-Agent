// 钉源周期复核（T-84 批二十四，R-3；收批十一 §5 留账 4）：
// 批十一交付了钉源的判定面（kernel/source-pin.ts 的 checkSourcePin
// 与技能/插件两路的只读比对），但「谁周期性重拉、与钉不符怎么留
// 痕」属装配层，一直没有宿主——钉住之后再无人复核，来源在上游
// 被替换（仓库易主/强推/镜像污染）时框架侧毫无察觉。本模块补
// 调度面：目标清单与「按来源重拉当前 commit」的拉取面都由装配
// 侧注入，本层只做判定编排与发现去重。
//
// 纪律（与批十一钉源纪律同源）：
// - 复核永不移动钉。钉的移动只归批十一的显式安装/更新路径；
//   复核见到不一致只产出发现（finding），不许静默换源跟随。
// - fail-closed：重拉失败、重拉未携带 commit、与钉不一致——
//   三种都产出发现留痕，不许静默吞掉当作无事发生。
// - 发现去重：同一目标同一发现签名（状态＋钉值＋所见值）只报
//   一次；恢复一致（match）后签名清除，再犯再报。周期调度不
//   制造事件洪流，但状态迁移一次不漏。
// - 拉取面与判定面分离：本层不认识 GitHub/网络细节，生产拉取
//   实现（createGithubHeadFetcher）只是注入的一种。
import { checkSourcePin, isCommitSha, type SourcePin, type SourcePinCheck } from "./source-pin.js";

/** 一条复核目标：记录身份＋钉＋该记录自家的只读比对面。 */
export interface SourcePinRecheckTarget {
  /** 记录族（"skill"／"plugin"／…，只作发现标注）。 */
  kind: string;
  /** 记录 id（技能 id／插件 id）。 */
  id: string;
  /** 钉定值（装配侧自记录读出；与 check 内部所读应为同一份）。 */
  pin: SourcePin;
  /** 记录自家的只读比对（SkillStore.checkSourcePin／PluginHost.verifySourcePin）。 */
  check: (seenCommit: string | null) => SourcePinCheck;
}

/**
 * 拉取结果：ok＋commit＝本次拉到的当前 commit（null＝拉到了源
 * 但源没有携带 commit 信息）；ok:false＝拉取本身失败（网络/
 * 上游错误/响应形状不合）。两者在发现面严格区分——失败不是
 * 「未携带」，不许混成一个状态。
 */
export type SourcePinFetchResult =
  | { ok: true; commit: string | null }
  | { ok: false; error: string };

export type SourcePinFetcher = (source: string) => Promise<SourcePinFetchResult>;

export type SourcePinRecheckFindingStatus = "changed" | "unpinned-fetch" | "fetch-failed";

export interface SourcePinRecheckFinding {
  kind: string;
  id: string;
  status: SourcePinRecheckFindingStatus;
  /** 钉定值（发现时刻的快照）。 */
  pinnedCommit: string;
  /** 本次所见 commit（changed 时有值）。 */
  seenCommit?: string;
  /** 来源引用（出处标注）。 */
  source: string;
  detail: string;
  at: number;
}

export interface SourcePinRecheckSummary {
  at: number;
  /** 本轮目标数（带钉记录数）。 */
  targets: number;
  /** 与钉一致的目标数。 */
  matched: number;
  /** 本轮新产出的发现（去重后）。 */
  findings: SourcePinRecheckFinding[];
}

export interface SourcePinRecheckerOptions {
  /** 目标清单提供面：每轮现读（记录增删/钉移动后下一轮自动跟上）。 */
  targets: () => readonly SourcePinRecheckTarget[];
  fetch: SourcePinFetcher;
  /** 发现出口（装配侧接事件日志/告警）；抛错不影响复核本身。 */
  onFinding?: (finding: SourcePinRecheckFinding) => void;
  now?: () => number;
}

export class SourcePinRechecker {
  private readonly targetsOf: SourcePinRecheckerOptions["targets"];
  private readonly fetch: SourcePinFetcher;
  private readonly onFinding: SourcePinRecheckerOptions["onFinding"];
  private readonly now: () => number;
  /** 已报发现签名（kind:id → status|pinned|seen）；match 时清除。 */
  private readonly reported = new Map<string, string>();

  constructor(options: SourcePinRecheckerOptions) {
    this.targetsOf = options.targets;
    this.fetch = options.fetch;
    this.onFinding = options.onFinding;
    this.now = options.now ?? Date.now;
  }

  /** 跑一轮复核。单目标失败收敛为该目标的发现，不拖垮整轮。 */
  async runOnce(): Promise<SourcePinRecheckSummary> {
    const at = this.now();
    const targets = this.targetsOf();
    const findings: SourcePinRecheckFinding[] = [];
    let matched = 0;
    for (const target of targets) {
      const key = `${target.kind}:${target.id}`;
      let result: SourcePinFetchResult;
      try {
        result = await this.fetch(target.pin.source);
      } catch (error) {
        result = {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
      if (!result.ok) {
        this.emit(findings, key, {
          kind: target.kind,
          id: target.id,
          status: "fetch-failed",
          pinnedCommit: target.pin.commit,
          source: target.pin.source,
          detail: `source pin recheck could not refetch the source: ${result.error}`,
          at,
        });
        continue;
      }
      const verdict = target.check(result.commit);
      if (verdict.status === "match") {
        matched += 1;
        this.reported.delete(key);
        continue;
      }
      if (verdict.status === "no-pin") {
        // 目标清单与比对面读到的不是同一份记录（清单读时有钉、
        // 比对时钉已被显式路径移除）：不是发现，清签名即可。
        this.reported.delete(key);
        continue;
      }
      if (verdict.status === "changed") {
        this.emit(findings, key, {
          kind: target.kind,
          id: target.id,
          status: "changed",
          pinnedCommit: verdict.pin.commit,
          seenCommit: verdict.seenCommit,
          source: target.pin.source,
          detail:
            `source now resolves to commit ${verdict.seenCommit}, pinned at ${verdict.pin.commit}; ` +
            "the pin was NOT moved — re-import or update explicitly to accept the new source",
          at,
        });
      } else {
        this.emit(findings, key, {
          kind: target.kind,
          id: target.id,
          status: "unpinned-fetch",
          pinnedCommit: verdict.pin.commit,
          source: target.pin.source,
          detail:
            `refetch of the source carried no commit to compare against the pin ${verdict.pin.commit}; ` +
            "treated as unverified, not as a match",
          at,
        });
      }
    }
    return { at, targets: targets.length, matched, findings };
  }

  private emit(
    out: SourcePinRecheckFinding[],
    key: string,
    finding: SourcePinRecheckFinding,
  ): void {
    const signature = `${finding.status}|${finding.pinnedCommit}|${finding.seenCommit ?? ""}`;
    if (this.reported.get(key) === signature) return;
    this.reported.set(key, signature);
    out.push(finding);
    try {
      this.onFinding?.(finding);
    } catch {
      // 发现出口（日志/告警）抛错不回滚复核结论；签名已记下去重
      // 不会因出口抖动重复刷屏，摘要里仍有本条发现可查。
    }
  }
}

/* ---------------- production fetcher: GitHub HEAD ---------------- */

export interface GithubHeadFetcherOptions {
  /** API 基址（GitHub Enterprise/测试桩可换）；缺省官方。 */
  apiBase?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

/** 从来源引用里解析 github.com 的 owner/repo（https/ssh 两形）。 */
export function parseGithubRepo(source: string): { owner: string; repo: string } | null {
  const text = String(source || "").trim();
  const https = /github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/.exec(text);
  if (https) {
    return { owner: https[1] as string, repo: (https[2] as string).replace(/\.git$/, "") };
  }
  const ssh = /git@github\.com:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/.exec(text);
  if (ssh) {
    return { owner: ssh[1] as string, repo: (ssh[2] as string).replace(/\.git$/, "") };
  }
  return null;
}

/**
 * 生产拉取面：GitHub 来源经官方 API 读默认分支 HEAD 的 commit。
 * 非 GitHub 来源回 ok＋commit:null（拉取面不认识该来源的当前
 * 值——按「未携带 commit」走 unpinned-fetch 发现，fail-closed
 * 不冒充一致）。响应 sha 形状不合（非 40 位小写十六进制）按
 * 拉取失败处理，不降格成未携带。
 */
export function createGithubHeadFetcher(options: GithubHeadFetcherOptions = {}): SourcePinFetcher {
  const apiBase = (options.apiBase ?? "https://api.github.com").replace(/\/+$/, "");
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  return async (source) => {
    const repo = parseGithubRepo(source);
    if (!repo) return { ok: true, commit: null };
    let response: Response;
    try {
      response = await fetchFn(`${apiBase}/repos/${repo.owner}/${repo.repo}/commits/HEAD`, {
        headers: {
          accept: "application/vnd.github+json",
          "user-agent": "botwork-source-pin-recheck",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      return {
        ok: false,
        error: `github head fetch failed: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    if (!response.ok) {
      return { ok: false, error: `github head fetch: HTTP ${response.status}` };
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return { ok: false, error: "github head fetch: response is not JSON" };
    }
    const sha = (body as { sha?: unknown } | null)?.sha;
    if (typeof sha !== "string" || !isCommitSha(sha)) {
      return { ok: false, error: "github head fetch: response sha is not a full commit sha" };
    }
    return { ok: true, commit: sha };
  };
}

/** 判定面直用 helper（装配/测试以裸钉编排时用；记录面优先用自家 check）。 */
export function checkWithPin(pin: SourcePin): (seenCommit: string | null) => SourcePinCheck {
  return (seenCommit) => checkSourcePin(pin, seenCommit);
}
