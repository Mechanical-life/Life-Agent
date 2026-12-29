// 迭代产物版本化＋采用/回滚账本（批 9）：自我迭代飞轮的账本接口。
// 语义：迭代产物（技能/策略/流程/单次产出/模型适配）从提案→评估→
// 采用/拒绝/回滚全程版本化、可回溯；状态不落独立字段文件，而是由
// 账本条目折叠推导——artifacts.jsonl 只存提案元数据，ledger.jsonl
// 是状态迁移的单一事实源，content/<id>.bin 存内容原件供哈希复验。
// 红线（规划书）：采用闸门随爆炸半径升级——技能（skill）与模型适配
// （model-adapter）的 adopt 必须人工（actor "human"），agent 不得
// 自行采用；策略/流程/产出可由 agent 采用。评估标准与权限边界本身
// 不在本账本可动范围内：本模块只记账与守迁移，不定义评估口径。
// 纪律（借 event-log.ts 既有形态）：账本只追加（JSONL）、哈希链防篡改
// ——hash = sha256(prevHash + stableStringify(本条除 hash 外字段))，
// stableStringify 复用 tools/validate.ts 的稳定序列化；所有变更方法
// 先校验、后落盘、再更新内存折叠，校验不过不产生任何落盘副作用。
// 本批只做接口＋文件实现，不接真实迭代循环（批 12 接线）。

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { stableStringify } from "../tools/validate.js";
import { sha256Hex, sha256HexData } from "./sha256-hex.js"; /* D137 D183 */
import { bufferIsBuffer } from "./buffer-is-buffer.js"; /* D217 */
import { bufferFrom } from "./buffer-from.js"; /* D257 */

export type IterationArtifactKind =
  | "skill"
  | "strategy"
  | "workflow"
  | "output"
  | "model-adapter"
  // T-31 F7（裁定 D3-1）：记忆整理变更集——Dreaming 整理者只产提案、
  // 过记忆回归集评估闸后由宿主应用；agent 可采用（评估闸＋整库
  // 快照回滚兜底），但涉及 persona 块整合时升人工确认（见 adopt）。
  | "memory-changeset";
export type IterationStatus = "proposed" | "evaluating" | "adopted" | "rejected" | "rolled-back";

export interface IterationArtifact {
  id: string; // `${name}@${version}`
  kind: IterationArtifactKind;
  name: string;
  version: string; // version 须 /^\d+\.\d+\.\d+/
  parentVersion?: string;
  /**
   * 仅 memory-changeset 有意义：本变更集是否涉及 persona 块整合。
   * true 时 adopt 升人工闸（persona 是身份面，爆炸半径类比 skill）。
   * 提案方（整理者）必须如实标注；漏标属提案方事故，账本只按标裁。
   */
  touchesPersona?: boolean;
  contentHash: string; // sha256 hex（原始内容字节）
  provenance: { runId?: string; trajectorySessionId?: string; evalRunId?: string; proposedBy: "agent" | "human" };
  status: IterationStatus;
  createdAt: number;
}

export interface LedgerEntry {
  seq: number;
  time: number;
  action: "propose" | "begin-evaluation" | "adopt" | "reject" | "rollback";
  artifactId: string;
  actor: "agent" | "human" | "system";
  note?: string;
  evalRunId?: string;
  prevHash: string;
  hash: string; // 哈希链：hash = sha256(prevHash + stableStringify(本条除 hash 外字段))
}

/** 内容哈希：原始内容字节的 sha256 hex（字符串按 utf8 编码）。
 * D137: 本体收口 runtime/sha256-hex sha256HexData（与
 * kernel/loop/canvas canvasHash 同体双副本），原名包装保
 * .name/arity/导出面，调用点零改。 */
export function computeContentHash(content: string | Buffer): string {
  return sha256HexData(content);
}

export interface IterationLedger {
  propose(input: {
    kind: IterationArtifactKind;
    name: string;
    version: string;
    parentVersion?: string;
    touchesPersona?: boolean;
    content: string | Buffer;
    provenance: IterationArtifact["provenance"];
  }): IterationArtifact;
  beginEvaluation(id: string, evalRunId: string): IterationArtifact; // proposed -> evaluating，记 evalRunId
  adopt(id: string, actor: "agent" | "human"): IterationArtifact; // evaluating -> adopted；kind 为 skill/model-adapter 时 actor 必须 "human"，否则抛错（人工闸）；memory-changeset 的 touchesPersona 变更集同闸
  reject(id: string, note?: string): IterationArtifact; // proposed|evaluating -> rejected
  rollback(id: string, actor: "agent" | "human"): IterationArtifact; // adopted -> rolled-back
  get(id: string): IterationArtifact | null;
  currentAdopted(name: string): IterationArtifact | null; // 该 name 最新 adopted 且未 rolled-back 者
  verifyContent(id: string): boolean; // 重算内容文件哈希与记录比对
  entries(): readonly LedgerEntry[];
  verifyChain(): { ok: true } | { ok: false; atSeq: number };
}

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const ARTIFACT_KINDS: ReadonlySet<string> = new Set([
  "skill",
  "strategy",
  "workflow",
  "output",
  "model-adapter",
  "memory-changeset",
]);
/** 哈希链起点：首条的 prevHash（全零占位，与任何真实 sha256 区分）。 */
const GENESIS_HASH = "0".repeat(64);
/**
 * adopt 必须人工的产物类别（爆炸半径大：技能可执行、模型适配改
 * 推理面）。memory-changeset 不在此列（agent 可采用，评估闸兜底），
 * 但 touchesPersona 的变更集在 adopt() 里单独升人工闸。
 */
const HUMAN_GATE_KINDS: ReadonlySet<IterationArtifactKind> = new Set(["skill", "model-adapter"]);

/** 哈希链单条哈希：sha256(prevHash + stableStringify(除 hash 外字段))。 */
function computeEntryHash(entry: Omit<LedgerEntry, "hash">): string {
  return sha256Hex(entry.prevHash + stableStringify(entry)); /* D183 */
}

function cloneProvenance(provenance: IterationArtifact["provenance"]): IterationArtifact["provenance"] {
  const cloned: IterationArtifact["provenance"] = { proposedBy: provenance.proposedBy };
  if (provenance.runId !== undefined) cloned.runId = provenance.runId;
  if (provenance.trajectorySessionId !== undefined) cloned.trajectorySessionId = provenance.trajectorySessionId;
  if (provenance.evalRunId !== undefined) cloned.evalRunId = provenance.evalRunId;
  return cloned;
}

function cloneArtifact(artifact: IterationArtifact): IterationArtifact {
  const cloned: IterationArtifact = {
    id: artifact.id,
    kind: artifact.kind,
    name: artifact.name,
    version: artifact.version,
    contentHash: artifact.contentHash,
    provenance: cloneProvenance(artifact.provenance),
    status: artifact.status,
    createdAt: artifact.createdAt,
  };
  if (artifact.parentVersion !== undefined) cloned.parentVersion = artifact.parentVersion;
  if (artifact.touchesPersona !== undefined) cloned.touchesPersona = artifact.touchesPersona;
  return cloned;
}

export class FileIterationLedger implements IterationLedger {
  private readonly dir: string;
  private readonly ledgerPath: string;
  private readonly artifactsPath: string;
  private readonly contentDir: string;
  /** 提案元数据＋折叠状态，键为产物 id；Map 保持提案插入序。 */
  private readonly artifacts = new Map<string, IterationArtifact>();
  /** 内存中的账本条目（与 ledger.jsonl 一一对应，构造时回放）。 */
  private readonly ledgerEntries: LedgerEntry[] = [];
  /** 每件产物最近一次 adopt 条目的 seq：currentAdopted 的「最新」口径。 */
  private readonly adoptedSeq = new Map<string, number>();

  /**
   * 打开（或新建）一个账本目录。落盘布局：
   * `<dir>/ledger.jsonl`（条目追加、哈希链）、`<dir>/artifacts.jsonl`
   * （提案记录，只存提案元数据）、`<dir>/content/<id>.bin`（内容原件）。
   * 构造时回放两账重建状态：先读提案元数据，再按 ledger 条目顺序折叠
   * 出每件产物的当前状态；文件不存在视为空账。
   */
  constructor(dir: string) {
    this.dir = dir;
    this.ledgerPath = join(dir, "ledger.jsonl");
    this.artifactsPath = join(dir, "artifacts.jsonl");
    this.contentDir = join(dir, "content");
    mkdirSync(this.contentDir, { recursive: true });
    this.replayArtifacts();
    this.replayLedger();
  }

  // ---- 回放（构造时重建） ----

  private replayArtifacts(): void {
    if (!existsSync(this.artifactsPath)) return;
    const text = readFileSync(this.artifactsPath, "utf8");
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        throw new Error(`FileIterationLedger: corrupt line in artifacts.jsonl: ${line.slice(0, 80)}`);
      }
      const artifact = parsed as IterationArtifact;
      // 提案记录只存元数据：状态一律从 proposed 起，由账本条目折叠推导，
      // 不信任 artifacts.jsonl 里可能残留的 status 字段。
      const restored = cloneArtifact({ ...artifact, status: "proposed" });
      this.artifacts.set(restored.id, restored);
    }
  }

  private replayLedger(): void {
    if (!existsSync(this.ledgerPath)) return;
    const text = readFileSync(this.ledgerPath, "utf8");
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        throw new Error(`FileIterationLedger: corrupt line in ledger.jsonl: ${line.slice(0, 80)}`);
      }
      const entry = parsed as LedgerEntry;
      this.ledgerEntries.push({ ...entry });
      this.fold(entry);
    }
  }

  /** 把一条账本条目折叠到对应产物的内存状态上（adopt 另记采用序）。 */
  private fold(entry: LedgerEntry): void {
    const artifact = this.artifacts.get(entry.artifactId);
    if (!artifact) return; // 账本引用了无提案记录的产物：回放期不凭空造产物，verifyChain 仍可查链
    switch (entry.action) {
      case "propose":
        artifact.status = "proposed";
        break;
      case "begin-evaluation":
        artifact.status = "evaluating";
        if (entry.evalRunId !== undefined) artifact.provenance.evalRunId = entry.evalRunId;
        break;
      case "adopt":
        artifact.status = "adopted";
        this.adoptedSeq.set(artifact.id, entry.seq);
        break;
      case "reject":
        artifact.status = "rejected";
        break;
      case "rollback":
        artifact.status = "rolled-back";
        break;
    }
  }

  // ---- 内部工具 ----

  private contentPath(id: string): string {
    return join(this.contentDir, `${id}.bin`);
  }

  private lastHash(): string {
    const last = this.ledgerEntries[this.ledgerEntries.length - 1];
    return last ? last.hash : GENESIS_HASH;
  }

  /** 取产物或抛错：错误信息写明 from→to（not-found 视为 from）。 */
  private requireArtifact(id: string, to: IterationStatus): IterationArtifact {
    const artifact = this.artifacts.get(id);
    if (!artifact) {
      throw new Error(`FileIterationLedger: cannot move ${id}: not-found -> ${to} (no such artifact)`);
    }
    return artifact;
  }

  /** 校验状态迁移起点，非法迁移抛错并写明 from→to。 */
  private assertStatus(artifact: IterationArtifact, allowed: readonly IterationStatus[], to: IterationStatus): void {
    if (!allowed.includes(artifact.status)) {
      throw new Error(
        `FileIterationLedger: cannot move ${artifact.id}: ${artifact.status} -> ${to} (illegal transition)`,
      );
    }
  }

  /**
   * 追加一条账本条目：先落盘、再入内存并折叠。哈希在落盘前算好，
   * 条目对象自含 prevHash/hash，文件行与内存条目逐字同源。
   */
  private appendEntry(input: {
    action: LedgerEntry["action"];
    artifactId: string;
    actor: LedgerEntry["actor"];
    time: number;
    note?: string;
    evalRunId?: string;
  }): LedgerEntry {
    const withoutHash: Omit<LedgerEntry, "hash"> = {
      seq: this.ledgerEntries.length + 1,
      time: input.time,
      action: input.action,
      artifactId: input.artifactId,
      actor: input.actor,
      prevHash: this.lastHash(),
    };
    if (input.note !== undefined) withoutHash.note = input.note;
    if (input.evalRunId !== undefined) withoutHash.evalRunId = input.evalRunId;
    const entry: LedgerEntry = { ...withoutHash, hash: computeEntryHash(withoutHash) };
    appendFileSync(this.ledgerPath, JSON.stringify(entry) + "\n", "utf8");
    this.ledgerEntries.push(entry);
    this.fold(entry);
    return entry;
  }

  // ---- 变更方法（先校验、后落盘、再更新内存折叠） ----

  propose(input: {
    kind: IterationArtifactKind;
    name: string;
    version: string;
    parentVersion?: string;
    touchesPersona?: boolean;
    content: string | Buffer;
    provenance: IterationArtifact["provenance"];
  }): IterationArtifact {
    // 校验：类别/名称/版本格式/提案人/父版本存在性/同 id 不重复。
    if (!ARTIFACT_KINDS.has(input.kind)) {
      throw new Error(`FileIterationLedger: cannot propose ${input.name}@${input.version}: unknown kind "${String(input.kind)}"`);
    }
    if (input.touchesPersona !== undefined && input.kind !== "memory-changeset") {
      throw new Error(
        `FileIterationLedger: cannot propose ${input.name}@${input.version}: touchesPersona is only meaningful for kind "memory-changeset"`,
      );
    }
    if (typeof input.name !== "string" || !input.name) {
      throw new Error("FileIterationLedger: cannot propose: name must be a non-empty string");
    }
    if (!VERSION_PATTERN.test(input.version)) {
      throw new Error(
        `FileIterationLedger: cannot propose ${input.name}@${input.version}: (none) -> proposed (invalid version "${input.version}", expected /^\\d+\\.\\d+\\.\\d+$/)`,
      );
    }
    if (!input.provenance || (input.provenance.proposedBy !== "agent" && input.provenance.proposedBy !== "human")) {
      throw new Error(`FileIterationLedger: cannot propose ${input.name}@${input.version}: provenance.proposedBy must be "agent" or "human"`);
    }
    const id = `${input.name}@${input.version}`;
    const existing = this.artifacts.get(id);
    if (existing) {
      throw new Error(
        `FileIterationLedger: cannot propose ${id}: ${existing.status} -> proposed (duplicate id)`,
      );
    }
    if (input.parentVersion !== undefined) {
      const parentId = `${input.name}@${input.parentVersion}`;
      if (!this.artifacts.has(parentId)) {
        throw new Error(
          `FileIterationLedger: cannot propose ${id}: (none) -> proposed (parentVersion "${input.parentVersion}" does not exist for name "${input.name}")`,
        );
      }
    }
    const bytes: Buffer = bufferIsBuffer(input.content) ? input.content : bufferFrom(input.content, "utf8");
    const now = Date.now();
    const artifact: IterationArtifact = {
      id,
      kind: input.kind,
      name: input.name,
      version: input.version,
      contentHash: computeContentHash(bytes),
      provenance: cloneProvenance(input.provenance),
      status: "proposed",
      createdAt: now,
    };
    if (input.parentVersion !== undefined) artifact.parentVersion = input.parentVersion;
    if (input.touchesPersona !== undefined) artifact.touchesPersona = input.touchesPersona;
    // 落盘：内容原件 → 提案记录 → 账本条目，三者齐了才更新内存。
    writeFileSync(this.contentPath(id), bytes);
    appendFileSync(this.artifactsPath, JSON.stringify(artifact) + "\n", "utf8");
    this.artifacts.set(id, artifact);
    this.appendEntry({ action: "propose", artifactId: id, actor: input.provenance.proposedBy, time: now });
    return cloneArtifact(artifact);
  }

  beginEvaluation(id: string, evalRunId: string): IterationArtifact {
    const artifact = this.requireArtifact(id, "evaluating");
    this.assertStatus(artifact, ["proposed"], "evaluating");
    if (typeof evalRunId !== "string" || !evalRunId) {
      throw new Error(`FileIterationLedger: cannot move ${id}: proposed -> evaluating (evalRunId must be a non-empty string)`);
    }
    // 无调用方 actor 入参：评估开启记为 system 动作，evalRunId 同时进条目与 provenance。
    this.appendEntry({ action: "begin-evaluation", artifactId: id, actor: "system", time: Date.now(), evalRunId });
    return cloneArtifact(artifact);
  }

  adopt(id: string, actor: "agent" | "human"): IterationArtifact {
    const artifact = this.requireArtifact(id, "adopted");
    this.assertStatus(artifact, ["evaluating"], "adopted");
    if (actor !== "agent" && actor !== "human") {
      throw new Error(`FileIterationLedger: cannot move ${id}: evaluating -> adopted (actor must be "agent" or "human")`);
    }
    // 人工闸（红线）：技能/模型适配爆炸半径大，agent 不得自行采用。
    if (HUMAN_GATE_KINDS.has(artifact.kind) && actor !== "human") {
      throw new Error(
        `FileIterationLedger: cannot move ${id}: evaluating -> adopted (kind "${artifact.kind}" requires human actor, got "${actor}")`,
      );
    }
    // 人工闸（D3-1）：变更集涉及 persona 块整合时升人工确认——
    // persona 是身份面；普通 memory-changeset 由 agent 采用
    // （记忆回归集评估闸＋整库快照回滚兜底，不在此重复设闸）。
    if (artifact.kind === "memory-changeset" && artifact.touchesPersona === true && actor !== "human") {
      throw new Error(
        `FileIterationLedger: cannot move ${id}: evaluating -> adopted (memory-changeset touching persona requires human actor, got "${actor}")`,
      );
    }
    this.appendEntry({ action: "adopt", artifactId: id, actor, time: Date.now() });
    return cloneArtifact(artifact);
  }

  reject(id: string, note?: string): IterationArtifact {
    const artifact = this.requireArtifact(id, "rejected");
    this.assertStatus(artifact, ["proposed", "evaluating"], "rejected");
    this.appendEntry({
      action: "reject",
      artifactId: id,
      actor: "system",
      time: Date.now(),
      ...(note !== undefined ? { note } : {}),
    });
    return cloneArtifact(artifact);
  }

  rollback(id: string, actor: "agent" | "human"): IterationArtifact {
    const artifact = this.requireArtifact(id, "rolled-back");
    this.assertStatus(artifact, ["adopted"], "rolled-back");
    if (actor !== "agent" && actor !== "human") {
      throw new Error(`FileIterationLedger: cannot move ${id}: adopted -> rolled-back (actor must be "agent" or "human")`);
    }
    // 回滚不设人工闸：止损优先，agent 与 human 均可回滚已采用产物。
    this.appendEntry({ action: "rollback", artifactId: id, actor, time: Date.now() });
    return cloneArtifact(artifact);
  }

  // ---- 查询与校验 ----

  get(id: string): IterationArtifact | null {
    const artifact = this.artifacts.get(id);
    return artifact ? cloneArtifact(artifact) : null;
  }

  currentAdopted(name: string): IterationArtifact | null {
    // 最新口径＝最近一次 adopt 条目的 seq 最大者；已 rolled-back 的状态
    // 已折叠为 rolled-back、不在 adopted 集合内，故回滚后自然回落到上一版。
    let best: IterationArtifact | null = null;
    let bestSeq = -1;
    for (const artifact of this.artifacts.values()) {
      if (artifact.name !== name || artifact.status !== "adopted") continue;
      const seq = this.adoptedSeq.get(artifact.id) ?? 0;
      if (seq > bestSeq) {
        best = artifact;
        bestSeq = seq;
      }
    }
    return best ? cloneArtifact(best) : null;
  }

  verifyContent(id: string): boolean {
    const artifact = this.artifacts.get(id);
    if (!artifact) return false;
    const path = this.contentPath(id);
    if (!existsSync(path)) return false;
    // 每次现读内容原件重算，不信任内存：文件被改即返回 false。
    return computeContentHash(readFileSync(path)) === artifact.contentHash;
  }

  entries(): readonly LedgerEntry[] {
    return this.ledgerEntries.map((entry) => ({ ...entry }));
  }

  verifyChain(): { ok: true } | { ok: false; atSeq: number } {
    // 现读落盘账本逐条复验（不只看内存）：外部改过任何一行都能定位。
    // 校验三件事：seq 自 1 连续、prevHash 与上一条 hash 衔接（首条对
    // GENESIS_HASH）、每条 hash 与重算值一致；首个失败条目的 seq 即 atSeq。
    if (!existsSync(this.ledgerPath)) return { ok: true };
    const text = readFileSync(this.ledgerPath, "utf8");
    let prevHash = GENESIS_HASH;
    let expectedSeq = 1;
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        return { ok: false, atSeq: expectedSeq };
      }
      const entry = parsed as LedgerEntry;
      const atSeq = typeof entry.seq === "number" ? entry.seq : expectedSeq;
      if (entry.seq !== expectedSeq) return { ok: false, atSeq };
      if (entry.prevHash !== prevHash) return { ok: false, atSeq };
      const { hash, ...rest } = entry;
      if (computeEntryHash(rest) !== hash) return { ok: false, atSeq };
      prevHash = hash;
      expectedSeq++;
    }
    return { ok: true };
  }
}
