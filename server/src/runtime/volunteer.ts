// 志愿者计划（SA 迁移补迁批，M-35/D-4；源 SA v3 口径：纯志愿、
// 无报酬，前端文案绝不出现回报字样）。即时所得只有一样：用自家
// 设备/端点做本地开发时——
//   - 「平台本地模型」pick：本人回合用自带端点或自选本地模型，
//     按志愿者口径计量（平台不为这部分算力买单也不收费）；
//   - 端点注册表：每人上限（默认 3），只服务注册者本人回合。
// SSRF 纪律（v0.15.7＋条 156 F-02）：字面私网主机注册即拒；
// 公网名注册/编辑/探活都过「解析后任一答案私网即拒」的复验；
// 名字型 pick 在每一轮服务前再复验一次，DNS 重绑定窗口压到
// fetch 本身。复验的解析动作经注入（assertPublicUrl），本层
// 只持有判定与流程。

import { nowIso } from "./now-iso.js"; /* D129 */
import { coerceTrimmedString } from "./coerce-trimmed-string.js"; /* D196 */
import { mathRandom } from "./math-random.js"; /* D219 */
import { includesColon } from "./includes-colon.js"; /* D275 */
import { endsWithDotLocal } from "./ends-with-dot-local.js"; /* D277 */
import { startsWithFc } from "./starts-with-fc.js"; /* D289 */
import { startsWithFd } from "./starts-with-fd.js"; /* D290 */
import { toStringThirtySix } from "./to-string-thirty-six.js"; /* D309 */

export class VolunteerError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}
const coded = (code: string): VolunteerError => new VolunteerError(code);

/**
 * 字面主机私网判定：loopback/私网/链路本地/CGNAT/.local 一律拒。
 * 注意它只判字面——公网名解析后落私网的情形由 assertPublicUrl
 * 复验兜住，两道缺一不可。
 */
export function isPrivateHost(hostname: string): boolean {
  const h = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!h || h === "localhost" || endsWithDotLocal(h, ".local")) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  }
  if (h === "::1" || h.startsWith("fe80:") || startsWithFc(h, "fc") || startsWithFd(h, "fd")) return true;
  return false;
}

export function isLiteralIpHost(hostname: string): boolean {
  const h = String(hostname || "").replace(/^\[|\]$/g, "");
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || includesColon(h, ":");
}

export interface VolunteerRecord {
  since: string;
  quotaTier: "volunteer";
}

export type LocalPick =
  | { type: "endpoint"; providerId: string }
  | { type: "model"; tag: string };

export interface VolunteerEndpoint {
  id: string;
  ownerId: string;
  name: string;
  baseUrl: string;
  localEndpoint: true;
  createdAt: string;
}


export class VolunteerRegistry {
  private readonly volunteers = new Map<string, VolunteerRecord>();
  private readonly picks = new Map<string, LocalPick>();
  private readonly endpoints = new Map<string, VolunteerEndpoint>();
  private readonly endpointLimit: number;
  /** 解析复验注入：给定 URL，任一解析答案私网即抛错。缺省不注入时只有字面判定。 */
  private readonly assertPublicUrl: ((url: string) => Promise<void>) | undefined;

  constructor(options: {
    endpointLimit?: number;
    assertPublicUrl?: (url: string) => Promise<void>;
  } = {}) {
    this.endpointLimit = options.endpointLimit ?? 3;
    this.assertPublicUrl = options.assertPublicUrl;
  }

  volunteerOf(userId: string): VolunteerRecord | null {
    const v = this.volunteers.get(userId);
    return v ? { ...v } : null;
  }

  get volunteerCount(): number {
    return this.volunteers.size;
  }

  /** 加入志愿者。无账号语义由装配层守（未知用户由调用方先行拒绝）。 */
  joinVolunteer(userId: string): VolunteerRecord {
    const cur = this.volunteers.get(userId);
    if (cur) return { ...cur };
    const rec: VolunteerRecord = { since: nowIso(), quotaTier: "volunteer" };
    this.volunteers.set(userId, rec);
    return { ...rec };
  }

  /**
   * 退会即撤件：清 pick＋删全部自有端点（留在注册表里的端点
   * 在退会后不应再被任何面解析出来）。
   */
  leaveVolunteer(userId: string): { endpointsRemoved: number } {
    const removed = this.revokeVolunteerArtifacts(userId);
    this.volunteers.delete(userId);
    return removed;
  }

  revokeVolunteerArtifacts(userId: string): { endpointsRemoved: number } {
    this.picks.delete(userId);
    let n = 0;
    for (const [id, ep] of this.endpoints) {
      if (ep.ownerId === userId) {
        this.endpoints.delete(id);
        n += 1;
      }
    }
    return { endpointsRemoved: n };
  }

  localPickOf(userId: string): LocalPick | null {
    const p = this.picks.get(userId);
    return p ? { ...p } : null;
  }

  setLocalPick(userId: string, pick: LocalPick | null): LocalPick | null {
    if (!this.volunteers.has(userId)) throw coded("errVolunteerOnly");
    if (!pick) {
      this.picks.delete(userId);
      return null;
    }
    if (pick.type === "endpoint") {
      const rec = this.endpoints.get(pick.providerId);
      if (!rec || rec.ownerId !== userId) throw coded("errVolunteerPickForeign");
      this.picks.set(userId, { type: "endpoint", providerId: pick.providerId });
    } else {
      const tag = coerceTrimmedString(pick.tag);
      if (!tag) throw coded("errVolunteerPickBad");
      this.picks.set(userId, { type: "model", tag });
    }
    return this.localPickOf(userId);
  }

  listEndpoints(userId: string): VolunteerEndpoint[] {
    return [...this.endpoints.values()]
      .filter((e) => e.ownerId === userId)
      .map((e) => ({ ...e }));
  }

  getEndpoint(id: string): VolunteerEndpoint | null {
    const ep = this.endpoints.get(id);
    return ep ? { ...ep } : null;
  }

  /**
   * 公网校验全流程：字面私网先拒，注入的解析复验再兜解析面。
   * 注册/编辑/探活三面共用。
   */
  async endpointPublic(baseUrl: string): Promise<boolean> {
    let host = "";
    try {
      host = new URL(String(baseUrl || "")).hostname;
    } catch {
      /* 无效 URL */
    }
    if (!host || isPrivateHost(host)) return false;
    if (this.assertPublicUrl) {
      try {
        await this.assertPublicUrl(baseUrl);
      } catch {
        return false;
      }
    }
    return true;
  }

  async registerEndpoint(input: {
    ownerId: string;
    name: string;
    baseUrl: string;
  }): Promise<VolunteerEndpoint> {
    if (!this.volunteers.has(input.ownerId)) throw coded("errVolunteerOnly");
    if (this.listEndpoints(input.ownerId).length >= this.endpointLimit) {
      throw coded("errVolunteerEndpointLimit");
    }
    const baseUrl = coerceTrimmedString(input.baseUrl);
    if (!(await this.endpointPublic(baseUrl))) throw coded("errVolunteerEndpointPrivate");
    const ep: VolunteerEndpoint = {
      id: "vep_" + toStringThirtySix(mathRandom(), 36).slice(2, 10) + toStringThirtySix(Date.now(), 36),
      ownerId: input.ownerId,
      name: String(input.name || "").slice(0, 80),
      baseUrl,
      localEndpoint: true,
      createdAt: nowIso(),
    };
    this.endpoints.set(ep.id, ep);
    return { ...ep };
  }

  async updateEndpoint(
    id: string,
    ownerId: string,
    patch: { name?: string; baseUrl?: string },
  ): Promise<VolunteerEndpoint | null> {
    const ep = this.endpoints.get(id);
    if (!ep || ep.ownerId !== ownerId) return null;
    if (patch.baseUrl !== undefined) {
      const baseUrl = coerceTrimmedString(patch.baseUrl);
      if (!(await this.endpointPublic(baseUrl))) throw coded("errVolunteerEndpointPrivate");
      ep.baseUrl = baseUrl;
    }
    if (patch.name !== undefined) ep.name = String(patch.name || "").slice(0, 80);
    return { ...ep };
  }

  removeEndpoint(id: string, ownerId: string): boolean {
    const ep = this.endpoints.get(id);
    if (!ep || ep.ownerId !== ownerId) return false;
    this.endpoints.delete(id);
    const pick = this.picks.get(ownerId);
    if (pick?.type === "endpoint" && pick.providerId === id) this.picks.delete(ownerId);
    return true;
  }

  /**
   * 当前有效 pick：仍是志愿者＋端点记录仍属本人，双验不过即无
   * pick。model 型只回 tag——是否已下载由 Ollama 探活面判。
   */
  resolveVolunteerPick(userId: string): { type: "endpoint"; rec: VolunteerEndpoint } | { type: "model"; tag: string } | null {
    if (!userId || !this.volunteers.has(userId)) return null;
    const pick = this.picks.get(userId);
    if (!pick) return null;
    if (pick.type === "endpoint") {
      const rec = this.endpoints.get(pick.providerId);
      if (rec && rec.ownerId === userId) return { type: "endpoint", rec: { ...rec } };
      return null;
    }
    return { type: "model", tag: pick.tag };
  }

  /**
   * 服务前复验（条 156 F-02）：名字型端点 pick 每轮重过
   * endpointPublic；字面 IP 是写路径已钉死的固定地址，无需重解析。
   * 复验不过 → 本轮拒用该 pick（调用方拒绝本轮并提示改选）。
   */
  async pickServable(userId: string): Promise<boolean> {
    const resolved = this.resolveVolunteerPick(userId);
    if (!resolved) return true; // 无 pick 不是错误
    if (resolved.type !== "endpoint") return true;
    let host = "";
    try {
      host = new URL(resolved.rec.baseUrl).hostname;
    } catch {
      return false;
    }
    if (isLiteralIpHost(host)) return !isPrivateHost(host);
    return this.endpointPublic(resolved.rec.baseUrl);
  }
}
