// GitHub PR 创建（审计跟进批 T-25，B4）：经 GitHub API 开 PR 的
// 工具面。SA 差距表核实结论：SA 无 PR 创建（githubApiBase 只用于
// OAuth 取 profile，推送靠 shell git）——本模块补齐。
// 纪律：凭据经 tokenProvider 注入、只进请求头，永不入日志/错误
// 文本/返回值；框架不内置任何 token。传输经 access 层 HttpTransport
// 注入（测试以假传输驱动）。失败一律人话化＋机器码（GitHubPrError）。

import { AccessError, type HttpTransport } from "../access/types.js";
import { ToolError, type ToolExecutor } from "./types.js";
import type { ToolRegistry } from "./registry.js";
import { cleanLineText as cleanGhLine81 } from "../runtime/clean-line-text.js"; /* D134 */
import { errorMessage } from "../runtime/value-checks.js"; /* D188 */
import { stripTrailingSlashes } from "../runtime/strip-trailing-slashes.js"; /* D191 */
import { encodeUriComponent } from "../runtime/encode-uri-component.js"; /* D212 */
import { includesColon } from "../runtime/includes-colon.js"; /* D275 */
import { startsWithDot } from "../runtime/starts-with-dot.js"; /* D300 */
import { endsWithDot } from "../runtime/ends-with-dot.js"; /* D301 */

export const GITHUB_API_BASE = "https://api.github.com";
const GITHUB_API_VERSION = "2022-11-28";

export class GitHubPrError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly retryable: boolean;
  constructor(code: string, message: string, options: { status?: number; retryable?: boolean } = {}) {
    super(message);
    this.name = "GitHubPrError";
    this.code = code;
    if (options.status !== undefined) this.status = options.status;
    this.retryable = options.retryable ?? false;
  }
}

export interface CreatePullRequestInput {
  owner: string;
  repo: string;
  title: string;
  body?: string;
  /** 头分支（从这个分支开 PR）。 */
  head: string;
  /** 目标分支（合入这个分支）。 */
  base: string;
  draft?: boolean;
}

export interface CreatedPullRequest {
  number: number;
  url: string;
  state: string;
  draft: boolean;
  title: string;
}

export interface GitHubPrClientOptions {
  transport: HttpTransport;
  /** 凭据注入：每次调用时取当前 token；返回 null 表示未配置凭据。 */
  tokenProvider: () => Promise<string | null> | string | null;
  apiBase?: string;
  timeoutMs?: number;
}

const OWNER_REPO_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;
const REPO_RE = /^[A-Za-z0-9._-]+$/;

/* loop81: model args and the upstream payload are untrusted shapes.
   A body object used to be silently dropped by the tool layer (PR
   opened without its body), draft:"true" silently meant not-draft
   there and draft in the client, head==base / illegal ref chars /
   a 100k body all travelled to GitHub for an opaque 422, and a
   success payload could hand back number:2.5 with a javascript:
   or off-host phishing URL that the reply then presents as the PR. */
const scrubGh81 = (text: string, token: string): string =>
  cleanGhLine81(token && text.includes(token) ? text.split(token).join("[redacted]") : text, 300);

function validBranch81(ref: string, allowCrossRepo: boolean): boolean {
  if (!ref || ref.length > 512 || /[\s\u0000-\u001f\u007f~^?*[\\]/.test(ref)) return false;
  if (ref.includes("..") || ref.includes("@{") || ref.includes("//")) return false;
  if (ref.startsWith("/") || ref.endsWith("/") || ref.startsWith("-") || ref === "@") return false;
  if (endsWithDot(ref, ".") || ref.endsWith(".lock")) return false;
  const parts = ref.split("/");
  if (parts.some((p) => !p || startsWithDot(p, "."))) return false;
  if (includesColon(ref, ":")) {
    if (!allowCrossRepo) return false;
    const [who, ...rest] = ref.split(":");
    return !!who && OWNER_REPO_RE.test(who) && rest.length === 1 && validBranch81(rest[0]!, false);
  }
  return true;
}

/** Validate + normalise (trimmed, one-line title) or throw invalid-input. */
function validateInput(input: CreatePullRequestInput): CreatePullRequestInput {
  const bad = (field: string, why: string): GitHubPrError =>
    new GitHubPrError("invalid-input", `cannot create pull request: ${field} ${why}`);
  if (!input || typeof input !== "object" || Array.isArray(input)) throw bad("input", "must be an object");
  const owner = typeof input.owner === "string" ? input.owner.trim() : "";
  if (!OWNER_REPO_RE.test(owner) || owner.length > 39 || owner.includes("--")) {
    throw bad("owner", "must be a GitHub user/org name (1-39 chars, single hyphens)");
  }
  const repo = typeof input.repo === "string" ? input.repo.trim() : "";
  if (!REPO_RE.test(repo) || repo.length > 100 || /^\.+$/.test(repo) || repo.toLowerCase().endsWith(".git")) {
    throw bad("repo", "must be a repository name (no .git suffix)");
  }
  const title = cleanGhLine81(input.title, 300);
  if (!title) throw bad("title", "must not be empty");
  if (title.length > 256) throw bad("title", "must be at most 256 characters");
  if (input.body !== undefined && input.body !== null && typeof input.body !== "string") {
    throw bad("body", "must be a string");
  }
  if (typeof input.body === "string" && input.body.length > 65_536) {
    throw bad("body", "must be at most 65536 characters (GitHub limit)");
  }
  if (input.draft !== undefined && typeof input.draft !== "boolean") {
    throw bad("draft", "must be a boolean");
  }
  const head = typeof input.head === "string" ? input.head.trim() : "";
  const base = typeof input.base === "string" ? input.base.trim() : "";
  if (!validBranch81(head, true)) throw bad("head", "must be a valid branch name (or user:branch for a fork)");
  if (!validBranch81(base, false)) throw bad("base", "must be a valid branch name");
  if (head === base) throw bad("head", "and base are the same branch — there is nothing to merge");
  return {
    owner, repo, title, head, base,
    ...(typeof input.body === "string" ? { body: input.body } : {}),
    ...(input.draft === true ? { draft: true } : {}),
  };
}

/** GitHub 错误正文 → 人话 detail（只取 message 与 errors 首条，不回显任何凭据）。 */
function githubDetail(json: unknown, token = ""): string {
  if (!json || typeof json !== "object") return "";
  const record = json as { message?: unknown; errors?: unknown };
  const parts: string[] = [];
  /* loop81: upstream detail is one capped line and never echoes
     the credential back into model/user text. */
  if (typeof record.message === "string" && record.message) parts.push(scrubGh81(record.message, token));
  if (Array.isArray(record.errors)) {
    const first = record.errors.find(
      (e): e is Record<string, unknown> => !!e && typeof e === "object",
    );
    if (first) {
      const detail =
        typeof first.message === "string"
          ? first.message
          : [first.resource, first.field, first.code].filter((x) => typeof x === "string").join(" ");
      const clean = scrubGh81(detail, token);
      if (clean && clean !== parts[0]) parts.push(clean);
    }
  }
  return parts.join(" — ").slice(0, 300);
}

function mapHttpError(status: number, json: unknown, token = "", fallbackDetail = ""): GitHubPrError {
  const detail = githubDetail(json, token) || scrubGh81(fallbackDetail, token);
  const suffix = detail ? `: ${detail}` : "";
  switch (status) {
    case 401:
      return new GitHubPrError("github-unauthorized", `GitHub rejected the credential (401)${suffix}. Re-check the token configured for this workspace.`, { status });
    case 429:
      return new GitHubPrError("github-rate-limit", `GitHub rate limit hit (429)${suffix}. Wait and retry.`, { status, retryable: true });
    case 403: {
      const limited = /rate limit/i.test(detail);
      return new GitHubPrError(
        limited ? "github-rate-limit" : "github-forbidden",
        limited
          ? `GitHub rate limit hit (403)${suffix}. Wait and retry.`
          : `GitHub refused the request (403)${suffix}. The token likely lacks pull-request write permission on this repository.`,
        { status, retryable: limited },
      );
    }
    case 404:
      return new GitHubPrError(
        "github-not-found",
        `Repository not found (404)${suffix}. GitHub also answers 404 when the token cannot see the repository — check the owner/repo spelling and the token's repository access.`,
        { status },
      );
    case 422:
      return new GitHubPrError(
        "github-validation",
        `GitHub could not create the pull request (422)${suffix}. Common causes: the head branch does not exist, head and base have no differing commits, or an open PR for this head already exists.`,
        { status },
      );
    default:
      if (status >= 500) {
        return new GitHubPrError("github-upstream", `GitHub is having trouble (HTTP ${status})${suffix}. Retry later.`, { status, retryable: true });
      }
      return new GitHubPrError("github-client-error", `GitHub refused the request (HTTP ${status})${suffix}.`, { status });
  }
}

export class GitHubPrClient {
  private readonly transport: HttpTransport;
  private readonly tokenProvider: GitHubPrClientOptions["tokenProvider"];
  private readonly apiBase: string;
  private readonly timeoutMs: number;

  constructor(options: GitHubPrClientOptions) {
    this.transport = options.transport;
    this.tokenProvider = options.tokenProvider;
    this.apiBase = stripTrailingSlashes(options.apiBase ?? GITHUB_API_BASE) /* D191 */;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    /* loop81: the credential only ever travels to an https API base
       (loopback http allowed for local test doubles) with no
       userinfo/query/fragment smuggled into the request URL. */
    let apiOk = false;
    try {
      const u = new URL(this.apiBase);
      const loopback = u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "[::1]";
      apiOk = (u.protocol === "https:" || (u.protocol === "http:" && loopback))
        && !u.username && !u.password && !u.search && !u.hash;
    } catch { apiOk = false; }
    if (!apiOk) throw new Error("github_create_pr: apiBase must be an https URL without credentials/query/fragment");
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0 || this.timeoutMs > 300_000) {
      throw new Error("github_create_pr: timeoutMs must be a positive number up to 300000");
    }
    if (!options.transport || typeof options.transport.postJson !== "function") {
      throw new Error("github_create_pr: transport.postJson is required");
    }
    if (typeof options.tokenProvider !== "function") {
      throw new Error("github_create_pr: tokenProvider is required");
    }
  }

  async createPullRequest(rawInput: CreatePullRequestInput): Promise<CreatedPullRequest> {
    const input = validateInput(rawInput);
    const rawToken = await this.tokenProvider();
    const token = typeof rawToken === "string" ? rawToken.trim() : "";
    if (!token || /[\s\u0000-\u001f\u007f]/.test(token)) {
      throw new GitHubPrError(
        "github-token-missing",
        "No GitHub credential is configured for this workspace, so no pull request can be opened. Configure a token first (it is injected at call time and never stored in the framework).",
      );
    }
    const url = `${this.apiBase}/repos/${encodeUriComponent(input.owner)}/${encodeUriComponent(input.repo)}/pulls`;
    let status: number;
    let json: unknown;
    try {
      const response = await this.transport.postJson(url, {
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/vnd.github+json",
          "x-github-api-version": GITHUB_API_VERSION,
        },
        body: {
          title: input.title,
          ...(input.body !== undefined ? { body: input.body } : {}),
          head: input.head,
          base: input.base,
          ...(input.draft ? { draft: true } : {}),
        },
        timeoutMs: this.timeoutMs,
      });
      status = response.status;
      json = response.json;
    } catch (error) {
      // 默认 fetch 传输对非 2xx 抛 AccessError（带 status）：统一走映射；
      // 无 status 的是网络/超时类故障。
      if (error instanceof AccessError && typeof error.status === "number") {
        throw mapHttpError(error.status, null, token, error.message);
      }
      const message = scrubGh81(errorMessage(error) /* D188 */, token);
      throw new GitHubPrError("github-upstream", `Could not reach GitHub: ${message}. Retry later.`, { retryable: true });
    }
    if (status < 200 || status >= 300) throw mapHttpError(status, json, token);
    const record = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
    /* loop81: the returned link is presented to the user as the PR —
       it must be an https URL on the expected web host (api.github.com
       -> github.com; GHE api.<host> -> <host>), and the number a
       positive integer, or the success is not trusted. */
    let prUrl = "";
    try {
      const rawUrl81 = typeof record.html_url === "string" ? record.html_url.trim() : "";
      if (/[\s\u0000-\u001f\u007f]/.test(rawUrl81)) throw new Error("bad url");
      const u = new URL(rawUrl81);
      const apiHost = new URL(this.apiBase).hostname.toLowerCase();
      const webHost = apiHost.startsWith("api.") ? apiHost.slice(4) : apiHost;
      const loopback = u.hostname === "127.0.0.1" || u.hostname === "localhost";
      if ((u.protocol === "https:" || (u.protocol === "http:" && loopback))
        && !u.username && !u.password
        && (u.hostname.toLowerCase() === webHost || u.hostname.toLowerCase() === apiHost || loopback)) {
        prUrl = u.toString();
      }
    } catch { prUrl = ""; }
    if (!Number.isInteger(record.number) || (record.number as number) <= 0 || !prUrl) {
      throw new GitHubPrError("github-bad-response", "GitHub answered success but the response did not contain a valid pull request number/link; treating as not created.");
    }
    return {
      number: record.number as number,
      url: prUrl,
      state: cleanGhLine81(record.state, 40) || "open",
      draft: record.draft === true,
      title: cleanGhLine81(record.title, 256) || input.title,
    };
  }
}

/** "owner/name" 拆分（工具面入参形态）；形状不合返回 null。 */
export function splitRepoSlug(slug: string): { owner: string; repo: string } | null {
  if (typeof slug !== "string") return null;
  const parts = slug.trim().split("/").map((p) => p.trim());
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  return { owner: parts[0], repo: parts[1] };
}

export function registerGitHubPrTool(
  registry: ToolRegistry,
  options: GitHubPrClientOptions,
): GitHubPrClient {
  const client = new GitHubPrClient(options);
  const executor: ToolExecutor = async (args) => {
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      throw new ToolError("bad-args", "github_create_pr needs an arguments object");
    }
    const slug = splitRepoSlug(typeof args.repo === "string" ? args.repo : "");
    if (!slug) {
      throw new ToolError("bad-args", 'github_create_pr needs repo as "owner/name"');
    }
    /* loop81: explicit-but-wrong body/draft refuse instead of being
       silently dropped (a PR opened without its body, or not as the
       draft the model asked for). */
    if (args.body !== undefined && args.body !== null && typeof args.body !== "string") {
      throw new ToolError("bad-args", "github_create_pr body must be a string");
    }
    if (args.draft !== undefined && typeof args.draft !== "boolean") {
      throw new ToolError("bad-args", "github_create_pr draft must be a boolean");
    }
    try {
      const created = await client.createPullRequest({
        owner: slug.owner,
        repo: slug.repo,
        title: typeof args.title === "string" ? args.title : "",
        ...(typeof args.body === "string" ? { body: args.body } : {}),
        head: typeof args.head === "string" ? args.head : "",
        base: typeof args.base === "string" ? args.base : "",
        ...(args.draft === true ? { draft: true } : {}),
      });
      return {
        text: `Opened pull request #${created.number} in ${slug.owner}/${slug.repo}: ${created.url}${created.draft ? " (draft)" : ""}`,
        details: { pullRequest: created },
      };
    } catch (error) {
      if (error instanceof GitHubPrError) throw new ToolError(error.code, error.message);
      throw error;
    }
  };
  registry.register(
    {
      name: "github_create_pr",
      description:
        "Open a GitHub pull request: from the head branch into the base branch of the given repository (\"owner/name\"), with a title and optional body/draft flag. Uses the workspace's injected GitHub credential; fails with a plain-language reason when the credential is missing or GitHub refuses.",
      parameters: {
        type: "object",
        properties: {
          repo: { type: "string", minLength: 3, description: 'Repository as "owner/name"' },
          title: { type: "string", minLength: 1, maxLength: 256, description: "Pull request title" },
          body: { type: "string", description: "Pull request body (Markdown)" },
          head: { type: "string", minLength: 1, description: "Branch to merge from" },
          base: { type: "string", minLength: 1, description: "Branch to merge into" },
          draft: { type: "boolean", description: "Open as a draft pull request" },
        },
        required: ["repo", "title", "head", "base"],
      },
      source: "builtin",
      riskClass: "external",
    },
    executor,
  );
  return client;
}
