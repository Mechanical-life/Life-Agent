// Ollama 拉取管理面（SA 迁移补迁批，M-15/D-1；源 SA server.js 的
// 本地模型管理段）：单飞拉取＋NDJSON 进度状态、已装列表、删除、
// 选用能力闸。补迁前框架只有探活（probing.ts 的 probeOllama）
// 与静态目录（runtime/models.ts），缺的正是这一段管理面：
//   - 同一时刻只许一个 pull 在跑（第二个请求回 busy，不排队）；
//   - 未知 tag（不在本地目录）先拒，不把任意串递给 Ollama；
//   - 进度状态是单例快照面：{ tag, status, phase, completed,
//     total, error, at }，UI 轮询读它；
//   - 拉完回调 onPulled（装配侧据此淘汰该 tag 的能力缓存并审计）；
//   - 选用闸：未装拒、embed/非聊天类拒（选了也聊不了），
//     无 tools 能力只警告不拦（纯聊天仍可用，带警告随响应走）。
// fetch 经注入（默认全局 fetch），流式读取走 reader 逐行解析。

export class OllamaManageError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}
const coded = (code: string): OllamaManageError => new OllamaManageError(code);

export interface PullState {
  tag: string;
  status: "pulling" | "done" | "error";
  phase: string;
  completed: number;
  total: number;
  error: string | null;
  at: number;
}

export interface InstalledModel {
  name: string;
  size: number;
  digest: string;
  modifiedAt: string;
  installing?: boolean;
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export class OllamaPullManager {
  private readonly baseUrl: string;
  private readonly fetchFn: FetchLike;
  private readonly knownTag: (tag: string) => boolean;
  private readonly onPulled: ((tag: string) => void) | undefined;
  private state: PullState | null = null;
  private running: Promise<void> | null = null;

  constructor(options: {
    baseUrl: string;
    fetchFn?: FetchLike;
    /** 本地目录判定：未知 tag 先拒。 */
    knownTag: (tag: string) => boolean;
    onPulled?: (tag: string) => void;
  }) {
    this.baseUrl = String(options.baseUrl || "").replace(/\/+$/, "");
    this.fetchFn = options.fetchFn ?? ((url, init) => fetch(url, init));
    this.knownTag = options.knownTag;
    this.onPulled = options.onPulled;
  }

  pullState(): PullState | null {
    return this.state ? { ...this.state } : null;
  }

  get pulling(): boolean {
    return this.state?.status === "pulling";
  }

  /**
   * 发起拉取。同步段先判 busy/未知并占位（并发第二发立刻拿到
   * errPullBusy），流式段异步推进状态；返回初始状态快照。
   */
  startPull(tag: string): PullState {
    const clean = String(tag || "").trim();
    if (this.pulling) throw coded("errPullBusy");
    if (!clean || !this.knownTag(clean)) throw coded("errLocalUnknownModel");
    this.state = {
      tag: clean,
      status: "pulling",
      phase: "starting",
      completed: 0,
      total: 0,
      error: null,
      at: Date.now(),
    };
    this.running = this.runPull(clean).catch(() => {
      /* runPull 内部已把失败写进 state */
    });
    return { ...this.state };
  }

  /** 等当前拉取收尾（测试/装配优雅关闭用）。 */
  async waitIdle(): Promise<void> {
    if (this.running) await this.running;
  }

  private async runPull(tag: string): Promise<void> {
    const fail = (message: string) => {
      if (this.state && this.state.tag === tag) {
        this.state = { ...this.state, status: "error", error: message.slice(0, 200), at: Date.now() };
      }
    };
    try {
      const res = await this.fetchFn(`${this.baseUrl}/api/pull`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: tag, stream: true }),
      });
      if (!res.ok) return fail(`pull HTTP ${res.status}`);
      const body = res.body as unknown as {
        getReader?: () => { read: () => Promise<{ done: boolean; value?: Uint8Array }>; releaseLock?: () => void };
      } | null;
      if (!body || typeof body.getReader !== "function") {
        // 无流式体的 fetch 实现：整段读完按行处理（同一解析口径）。
        const text = await res.text();
        for (const line of text.split("\n")) this.applyLine(tag, line);
      } else {
        const reader = body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, idx);
            buf = buf.slice(idx + 1);
            this.applyLine(tag, line);
          }
        }
        if (buf.trim()) this.applyLine(tag, buf);
      }
      if (this.state && this.state.tag === tag && this.state.status === "pulling") {
        this.state = { ...this.state, status: "done", phase: "done", at: Date.now() };
        try {
          this.onPulled?.(tag);
        } catch {
          /* 完成回调故障不改拉取结论 */
        }
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    }
  }

  private applyLine(tag: string, line: string): void {
    const s = line.trim();
    if (!s) return;
    let j: { status?: string; completed?: number; total?: number; error?: string };
    try {
      j = JSON.parse(s) as typeof j;
    } catch {
      return;
    }
    if (!this.state || this.state.tag !== tag) return;
    if (j.error) {
      this.state = { ...this.state, status: "error", error: String(j.error).slice(0, 200), at: Date.now() };
      return;
    }
    this.state = {
      ...this.state,
      phase: String(j.status || this.state.phase),
      completed: Number(j.completed) || this.state.completed,
      total: Number(j.total) || this.state.total,
      at: Date.now(),
    };
  }

  /** 已装列表（/api/tags 直读）；正在拉的 tag 若尚未落盘也标出进度行。 */
  async listInstalled(): Promise<InstalledModel[]> {
    const res = await this.fetchFn(`${this.baseUrl}/api/tags`);
    if (!res.ok) throw coded("errLocalListFailed");
    const data = (await res.json()) as {
      models?: Array<{ name?: string; size?: number; digest?: string; modified_at?: string }>;
    };
    const out: InstalledModel[] = (data.models ?? []).map((m) => ({
      name: String(m.name || ""),
      size: Number(m.size) || 0,
      digest: String(m.digest || ""),
      modifiedAt: String(m.modified_at || ""),
    }));
    if (this.state?.status === "pulling" && !out.some((m) => m.name === (this.state as PullState).tag)) {
      out.push({
        name: this.state.tag,
        size: 0,
        digest: "",
        modifiedAt: "",
        installing: true,
      });
    }
    return out;
  }

  async deleteModel(tag: string): Promise<void> {
    const res = await this.fetchFn(`${this.baseUrl}/api/delete`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: String(tag || "") }),
    });
    if (!res.ok) throw coded("errLocalDeleteFailed");
  }

  /**
   * 选用闸：返回可读结论而不是抛错——未装/非聊天是拒绝，无工具
   * 是警告（聊天可用、工具任务会降级，警告随响应回前端明示）。
   */
  useGate(input: {
    tag: string;
    installed: readonly string[];
    catalogOf: (tag: string) => { cat: string } | null;
    toolsSupported: (tag: string) => boolean | null;
  }): { ok: boolean; error?: string; warning?: string } {
    const tag = String(input.tag || "");
    if (!input.installed.includes(tag)) return { ok: false, error: "errLocalNotInstalled" };
    const cat = input.catalogOf(tag);
    if (cat && (cat.cat === "embed" || cat.cat === "notchat")) {
      return { ok: false, error: "errLocalNotChat" };
    }
    if (input.toolsSupported(tag) === false) {
      return { ok: true, warning: "warnLocalNoTools" };
    }
    return { ok: true };
  }
}
