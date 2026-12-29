// run 级模型凭据覆盖（T-108 托管结合批，2026-11-18 用户拍板：
// 托管 run ＝平台钥兜底＋用户自带钥结合）：网关→框架的 run 发起
// 请求可带可选 modelCred——本 run 改用这把钥出网（原生厂商走其
// 官方端点、openai-compatible 凭 baseUrl 直连 OpenAI 格式端点，
// 覆盖 Fable/Mwapi 类中转）。anthropic 例外（2026-11-22 托管池切
// Anthropic 格式前置批）：亦可带 baseUrl 指向说原生 Messages 协议
// 的中转端点——托管池改走 Anthropic 原生轨后提示缓存断点才生效；
// 其余原生厂商带 baseUrl 仍拒（见 BASE_URL_NATIVE_PROVIDERS）。
// 凭据解析收敛在本文件一个入口：校验
// （validateModelCred）、链条目成形（modelCredChainEntry）、缓存
// 指纹（modelCredFingerprint）。
//
// 红线（与全仓凭据纪律同源）：
// - 只在本 run 生效：不落盘、不写日志、不进事件流与错误信息——
//   key 只随链条目在进程内传递（网关日志只记 ref＝<vendor>#run-cred
//   与指纹，见 gateway.ts）；本文件的校验问题串只许提 provider/
//   model/baseUrl，永不回显 key 值。
// - 非法即拒（错误码 model-cred-invalid），绝不静默回退 env 钥——
//   回退会把用户的 run 记到平台账上（串钥烧错账），方向必须收紧。
// - 缺省（请求无 modelCred）：本地/自托管 actor ＝ env/配置装配
//   行为逐字不变（运营者自己的钥）；托管租户 actor（bw: 票据）
//   停托管批起在协议受理面以 byok-required 拒绝，绝不回落
//   env/vault 平台钥——TG 等不带 modelCred 的面靠发送方注入
//   账号钥（同样以 modelCred 形态到达）复活。
import { createHash } from "node:crypto";
import { VENDOR_SPECS, defaultTrackForVendor } from "./vendors.js";
import { protocolEntry } from "./protocol-registry.js";
import type { VendorAdapter } from "./types.js";
import { USAGE_DIALECT_TOTAL_INCLUDES_CACHE, type UsageDialect } from "../gateway/billing.js";

/** 凭 baseUrl 直连 OpenAI 格式端点的通用凭据 provider id。 */
export const OPENAI_COMPATIBLE_PROVIDER = "openai-compatible";

/**
 * 允许凭据自带 baseUrl 的原生厂商名单：anthropic——其中转生态
 * （Fable 类）说原生 Messages 协议，改端点不改线形状，与
 * openai-compatible 的「凭 baseUrl 直连」同理。其余原生厂商的
 * 协议怪癖与官方端点绑定，带 baseUrl 仍按形状外输入拒绝（防
 * 调用方误以为端点已改写、实际打到官方端点造成误账/误判）。
 */
export const BASE_URL_NATIVE_PROVIDERS: ReadonlySet<string> = new Set(["anthropic"]);

/** 契约错误码：modelCred 形状/取值非法时 run 受理面以此回绝。 */
export const MODEL_CRED_INVALID = "model-cred-invalid";

/**
 * 契约错误码（停托管批）：托管租户 run 未带任何自有凭据
 * （modelCred/modelCreds 皆缺席）时受理面以此回绝（HTTP 402）。
 * 发送方（站点/TG/MiniApp/ext/A2A）须把用户自有/账号钥以
 * modelCred 注入，或把本码映射为「请先配置自己的 API」引导；
 * 框架永不以平台 env/vault 钥替租户跑。
 */
export const BYOK_REQUIRED = "byok-required";

/**
 * 一份已校验的 run 级凭据。key 是明文——只许在进程内随链条目/
 * 工厂参数传递，永不落盘/入日志/进事件（见文件头红线）。
 */
export interface RunModelCred {
  /** 原生厂商 id（VENDOR_SPECS 的键）或 "openai-compatible"。 */
  provider: string;
  model: string;
  key: string;
  /**
   * 端点覆盖（已规范化：无尾随斜杠）：openai-compatible 必填；
   * anthropic 可选——指向 Anthropic 格式中转端点（如 Fable 中转的
   * /v1），缺省走官方端点；其余原生厂商不许带（校验拒绝）。
   */
  baseUrl?: string;
  /**
   * 用量方言（用量口径批）：该凭据端点的 usage 口径标记——
   * "total-includes-cache"＝Anthropic 形回执的 input_tokens 为
   * 总量口径（Fable 类中转，见 gateway/billing.ts）。缺省缺席＝
   * 官方口径。随链条目入网关、随账本入账，不是秘密（可进指纹，
   * 不进日志明文要求之外与 key 同纪律处理即可）。
   */
  usageDialect?: UsageDialect;
  /** 显式协议选择（ForgeMind 批）：protocol-registry 的 id，须与
   * provider 对位（如 google+gemini-native→原生轨）；缺省走厂商
   * 缺省轨。未知/错位响亮拒绝，不静默回落。 */
  protocol?: string;
}

export type ModelCredVerdict =
  | { ok: true; cred: RunModelCred }
  | { ok: false; code: typeof MODEL_CRED_INVALID; issues: string[] };

const MAX_MODEL_CHARS = 512;
const MAX_KEY_CHARS = 8192;
const MAX_BASE_URL_CHARS = 2048;

/**
 * 校验请求体里的 modelCred 原始值。入参为 unknown（JSON 已解析）；
 * 成功返回规范化凭据（key/model 去首尾空白、baseUrl 去尾随斜杠）；
 * 失败返回问题清单——清单只描述字段与取值类属，永不含 key 值。
 */
export function validateModelCred(raw: unknown): ModelCredVerdict {
  const issues: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, code: MODEL_CRED_INVALID, issues: ["modelCred must be an object"] };
  }
  const rec = raw as Record<string, unknown>;

  let provider: string | undefined;
  if (typeof rec.provider !== "string" || !rec.provider.trim()) {
    issues.push("provider is required");
  } else {
    provider = rec.provider.trim();
    // loopcont27: 只认自有键——"toString"/"constructor" 此前经原型链
    // 冒充已登记厂商过校验，链成形时才爆/或被当规格读。
    if (provider !== OPENAI_COMPATIBLE_PROVIDER && !Object.hasOwn(VENDOR_SPECS, provider)) {
      issues.push(`unknown provider "${provider}"`);
    }
  }

  let model: string | undefined;
  if (typeof rec.model !== "string" || !rec.model.trim()) {
    issues.push("model is required");
  } else if (rec.model.trim().length > MAX_MODEL_CHARS) {
    issues.push("model is too long");
  } else if (/[\u0000-\u001f\u007f]/.test(rec.model.trim())) {
    // loopcont27: 型号带控制字符（粘贴串行/日志注入）响亮拒绝。
    issues.push("model must not contain control characters");
  } else {
    model = rec.model.trim();
  }

  let key: string | undefined;
  if (typeof rec.key !== "string" || !rec.key.trim()) {
    issues.push("key is required");
  } else if (rec.key.length > MAX_KEY_CHARS) {
    issues.push("key is too long");
  } else if (/\s/.test(rec.key.trim())) {
    // loopcont27: 钥内含空白/换行多为粘贴串行，进鉴权头会爆或串头；
    // 首尾空白仍按既有口径 trim，内部空白响亮拒绝（不回显钥值）。
    issues.push("key must not contain whitespace");
  } else {
    key = rec.key.trim();
  }

  let baseUrl: string | undefined;
  const rawBase = rec.baseUrl;
  const hasBase = typeof rawBase === "string" && rawBase.trim() !== "";
  // baseUrl 形状校验（openai-compatible 与可带端点的原生厂商共用
  // 一套口径）：合法 URL＋http/https＋长度上限，通过后剥尾随斜杠
  // ——适配器以 `${base}${path}` 拼址，尾随斜杠会拼出双斜杠
  // （路径本体保留）。
  const checkBaseUrl = (candidate: string): void => {
    if (candidate.length > MAX_BASE_URL_CHARS) {
      issues.push("baseUrl is too long");
      return;
    }
    let parsed: URL | undefined;
    try {
      parsed = new URL(candidate);
    } catch {
      issues.push("baseUrl is not a valid URL");
    }
    if (!parsed) return;
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      issues.push("baseUrl must use http or https");
    } else if (parsed.username || parsed.password) {
      // loopcont27: 端点内嵌凭据会随 URL 进日志/错误面，且与
      // Authorization 头双凭据语义冲突（imageCred 同口径已拒）。
      issues.push("baseUrl must not embed credentials");
    } else if (parsed.search || parsed.hash) {
      // loopcont27: 适配器以 `${base}${path}` 拼址，query/fragment
      // 会让路径落进查询串/片段，实际打错端点还以为已改写。
      issues.push("baseUrl must not contain a query string or fragment");
    } else if (!parsed.hostname) {
      issues.push("baseUrl has no host");
    } else {
      baseUrl = candidate.replace(/\/+$/, "");
    }
  };
  if (rawBase !== undefined && typeof rawBase !== "string") {
    issues.push("baseUrl must be a string");
  } else if (provider === OPENAI_COMPATIBLE_PROVIDER) {
    if (!hasBase) {
      issues.push("baseUrl is required for provider openai-compatible");
    } else {
      checkBaseUrl((rawBase as string).trim());
    }
  } else if (provider !== undefined && BASE_URL_NATIVE_PROVIDERS.has(provider)) {
    // 名单内原生厂商（anthropic）可带 baseUrl，但可选：不带＝走
    // 官方端点、行为不变；带了按同一套形状口径校验。
    if (hasBase) checkBaseUrl((rawBase as string).trim());
  } else if (provider !== undefined && hasBase) {
    // 契约写死：baseUrl 只对 openai-compatible 与名单内原生厂商
    // （anthropic）有意义。其余原生厂商带非空 baseUrl＝形状外
    // 输入，响亮拒绝而不是默默忽略——忽略会让调用方以为端点已
    // 改写、实际打到官方端点（误账/误判）。
    issues.push("baseUrl is only allowed for providers openai-compatible and anthropic");
  }

  // 用量方言：可选，只认已登记的唯一值；其余取值（含非字符串）
  // 一律响亮拒绝而不是默默忽略——忽略会让调用方以为口径已按
  // 总量归一、实际仍按官方口径重复计入（误账方向与 baseUrl 同理）。
  let usageDialect: UsageDialect | undefined;
  if (rec.usageDialect !== undefined) {
    if (rec.usageDialect === USAGE_DIALECT_TOTAL_INCLUDES_CACHE) {
      usageDialect = USAGE_DIALECT_TOTAL_INCLUDES_CACHE;
    } else {
      issues.push(`usageDialect must be "${USAGE_DIALECT_TOTAL_INCLUDES_CACHE}" when present`);
    }
  }

  let protocol: string | undefined;
  if (rec.protocol !== undefined) {
    if (typeof rec.protocol !== "string" || !protocolEntry(rec.protocol)) {
      issues.push("protocol must be a registered protocol id");
    } else if (provider !== undefined && protocolEntry(rec.protocol)!.vendor !== provider) {
      issues.push(`protocol "${rec.protocol}" does not belong to provider "${provider}"`);
    } else {
      protocol = rec.protocol;
    }
  }

  if (issues.length > 0) return { ok: false, code: MODEL_CRED_INVALID, issues };
  return {
    ok: true,
    cred: {
      provider: provider!,
      model: model!,
      key: key!,
      ...(baseUrl !== undefined ? { baseUrl } : {}),
      ...(usageDialect !== undefined ? { usageDialect } : {}),
      ...(protocol !== undefined ? { protocol } : {}),
    },
  };
}

/** 凭据组上限（主条目＋站点侧备用条目；平台兜底条目不占此额）。 */
export const MAX_MODEL_CRED_GROUP = 8;

export type ModelCredGroupVerdict =
  | { ok: true; creds: RunModelCred[] }
  | { ok: false; code: typeof MODEL_CRED_INVALID; issues: string[] };

/**
 * 校验请求体里的 modelCreds 凭据组（503 真兜底批）：协议契约把
 * 单 modelCred 扩为凭据组——数组逐条过 validateModelCred，任一
 * 条非法整组拒绝（不许静默丢条：丢条会让调用方以为备用通道在
 * 场、实际没有）。首条＝主条目，余为站点侧备用条目；平台兜底
 * 条目由装配侧在 buildLoop 拼入、不经本契约下发。
 */
export function validateModelCreds(raw: unknown): ModelCredGroupVerdict {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, code: MODEL_CRED_INVALID, issues: ["modelCreds must be a non-empty array"] };
  }
  if (raw.length > MAX_MODEL_CRED_GROUP) {
    return {
      ok: false,
      code: MODEL_CRED_INVALID,
      issues: [`modelCreds has too many entries (max ${MAX_MODEL_CRED_GROUP})`],
    };
  }
  const creds: RunModelCred[] = [];
  const issues: string[] = [];
  raw.forEach((item, index) => {
    const verdict = validateModelCred(item);
    if (!verdict.ok) {
      for (const issue of verdict.issues) issues.push(`modelCreds[${index}]: ${issue}`);
    } else {
      creds.push(verdict.cred);
    }
  });
  if (issues.length > 0) return { ok: false, code: MODEL_CRED_INVALID, issues };
  return { ok: true, creds };
}

/**
 * 功能分槽（model-slots batch1，2026-12-19）：auxCreds 按功能名
 * 下发副调用凭据（快速/记忆整理/翻译/图片识别），每槽一条
 * RunModelCred 形状，槽名白名单，任一非法整 run 拒绝（与
 * modelCred/imageCred 同纪律：不静默换钥、不回落平台池/HQ 钥）。
 * 回落链由发送方（sites）解析完毕才下发——框架只消费最终凭据，
 * 缺席槽位＝该功能未配置/已关闭，消费者诚实停用。凭据只活
 * 内存：永不落盘/入日志/进事件/进上下文。
 */
export const AUX_SLOTS = ["fast", "memory", "translate", "ocr"] as const;
export type AuxSlot = (typeof AUX_SLOTS)[number];
export type AuxCreds = Partial<Record<AuxSlot, RunModelCred>>;
export type AuxCredsVerdict =
  | { ok: true; creds: AuxCreds }
  | { ok: false; code: typeof MODEL_CRED_INVALID; issues: string[] };

export function validateAuxCreds(raw: unknown): AuxCredsVerdict {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, code: MODEL_CRED_INVALID, issues: ["auxCreds must be an object keyed by slot"] };
  }
  const creds: AuxCreds = {};
  const issues: string[] = [];
  for (const [slot, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!(AUX_SLOTS as readonly string[]).includes(slot)) {
      issues.push(`auxCreds: unknown slot "${slot}"`);
      continue;
    }
    const verdict = validateModelCred(value);
    if (!verdict.ok) {
      for (const issue of verdict.issues) issues.push(`auxCreds[${slot}]: ${issue}`);
    } else {
      creds[slot as AuxSlot] = verdict.cred;
    }
  }
  if (issues.length > 0) return { ok: false, code: MODEL_CRED_INVALID, issues };
  return { ok: true, creds };
}

/**
 * 凭据指纹（sha256 十六进制）：供协议服按（会话, 指纹）缓存 loop
 * 实例——同会话换钥即换 loop，不串钥；指纹本身不可逆推 key，可
 * 安全留在内存键与诊断面（永不与 key 同现于日志）。
 */
export function modelCredFingerprint(cred: RunModelCred): string {
  return createHash("sha256")
    .update(JSON.stringify([cred.provider, cred.model, cred.baseUrl ?? "", cred.key, cred.usageDialect ?? "", cred.protocol ?? ""]))
    .digest("hex");
}

/**
 * 凭据 → 网关链条目（形状与 gateway 的 ChainEntry 同构，多出
 * apiKey/baseUrl 两个 run 级覆盖字段，见 gateway.ts 的字段注记）。
 * track 按适配器注册表解析（defaultTrackForVendor，与全仓口径
 * 一致：多轨优先 chat、ollama 落 local）；openai-compatible 恒
 * chat 轨（createAllAdapters 注册的通用兼容适配器）。厂商无适配
 * 器时响亮抛错——校验已挡未知 provider，此处只剩注册表漂移。
 */
export function modelCredChainEntry(
  cred: RunModelCred,
  adapters: ReadonlyMap<string, VendorAdapter>,
): { vendor: string; track: string; model: string; apiKey: string; baseUrl?: string; usageDialect?: UsageDialect } {
  if (cred.provider === OPENAI_COMPATIBLE_PROVIDER) {
    return {
      vendor: cred.provider,
      track: "chat",
      model: cred.model,
      apiKey: cred.key,
      baseUrl: cred.baseUrl!,
      ...(cred.usageDialect !== undefined ? { usageDialect: cred.usageDialect } : {}),
    };
  }
  const track = cred.protocol
    ? protocolEntry(cred.protocol)?.track
    : defaultTrackForVendor(cred.provider, adapters);
  if (!track) {
    throw new Error(`model cred: no adapter registered for provider "${cred.provider}"`);
  }
  return {
    vendor: cred.provider,
    track,
    model: cred.model,
    apiKey: cred.key,
    // anthropic 凭据自带的中转端点随条目入网关：baseFor 优先于
    // 适配器官方端点消费、cred 尝试的出网作用域据此声明。不带
    // 时条目无此键，行为逐字不变。
    ...(cred.baseUrl !== undefined ? { baseUrl: cred.baseUrl } : {}),
    // 用量方言随条目入网关（结算归一与账本对账同口径）；不带
    // 时条目无此键，行为逐字不变。
    ...(cred.usageDialect !== undefined ? { usageDialect: cred.usageDialect } : {}),
  };
}

/** 凭据组指纹：逐条指纹拼接再哈希（顺序敏感——主条目换位即换 loop）。 */
export function modelCredGroupFingerprint(creds: readonly RunModelCred[]): string {
  return createHash("sha256")
    .update(creds.map((cred) => modelCredFingerprint(cred)).join("\n"))
    .digest("hex");
}

/** 凭据对应的 loop modelKey（<provider>/<track>/<model>，不含 key）。 */
export function modelCredModelKey(
  cred: RunModelCred,
  adapters: ReadonlyMap<string, VendorAdapter>,
): string {
  const entry = modelCredChainEntry(cred, adapters);
  return `${entry.vendor}/${entry.track}/${entry.model}`;
}
