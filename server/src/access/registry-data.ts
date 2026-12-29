// 能力注册表静态种子（探测第一层）。数据源：调研 R6（model-native.md，
// 核对日期 2026-11-09）；R6 覆盖 DeepSeek/Qwen/Ollama 三家最深，Kimi/GLM/
// OpenRouter 未在 R6 逐项核读，只登记业界公认的 OpenAI 兼容基础面，其余
// 一律 unknown（fail-closed），并在 note 中如实标注，待后续复核批补齐。
// 有效期 30 天：模型 API 事实过期快（R6 抬头注），过期自动回落 unknown。
//
// T-237 续期批（2026-12-09）：R6 九条到期日逐条复核（官方文档对位＋
// DeepSeek/Fable 有钥匙实探），16 条续期至 2026-12-09（entryT237），
// kimi-k2 型号已退役、整条留过期不续（见该条 note）。复核口径：已登记
// 值被证伪的如实改；unknown 项即使文档已可证实、框架适配器未接线的
// 保持 unknown（登记 supported 会让能力门控误判可用），文档
// 发现记入 t237 报告作 U1 根治批输入。型号换代（deepseek-flash 现行名、
// qwen4-max、kimi-k3.1-pro、gpt-6-luna 等）不在本批新增登记，等 U1。
//
// T-230 U4 第二段缓存拆形：旧 context-cache 一键拆为
// context-cache-managed（托管断点）/ context-cache-auto（自动
// 前缀），种子停止登记旧键。迁移口径：anthropic×6 两键均
// supported（官方自动缓存与托管断点并存，如实登记）；
// deepseek×4＋qwen×2 auto=supported、managed=unsupported
// （自动前缀、无断点面）；ollama 两键 unsupported；其余
// unknown 群两键维持 unknown。各条 note 中的 context-cache
// 字样为历史复核记录，按拆形口径读。
import type { CapabilityEntry } from "./capabilities.js";

const CHECKED = "2026-11-09";
const VALID_DAYS = 30;

function entry(partial: Omit<CapabilityEntry, "checkedAt" | "validDays">): CapabilityEntry {
  return { ...partial, checkedAt: CHECKED, validDays: VALID_DAYS };
}

// T-76（2026-11-12）新增六家与 TTFT 批（2026-11-22）Anthropic
// 三条的 helper 已随 T-237 续期批退役：16 条全部迁 entryT237，
// 历史出处保留在各条 note 与 t237 报告。

// 用量口径批续期（2026-11-29）：仅托管池三型号条目用。checkedAt
// 推进到本次复核日——2026-11-29 诊断批直连 Fable 中转 Anthropic
// 轨实测复核（Haiku cache_read 4434、Sonnet 4329，见
// cache-and-shell-diagnosis-2026-11-29 件一）；validDays 400 使
// 到期日落在 2028-01-03（≥2027-12-31），避开 30 天短周期到期后
// 网关静默停发缓存断点的地雷（原条目 2026-12-22 到期）。Opus
// 本轮未单独直测，其 context-cache 仍按 4.5 家族官方口径＋同代
// 两型号同中转实测核定，note 已标明，下轮复核须补直测。
function entryPool(partial: Omit<CapabilityEntry, "checkedAt" | "validDays">): CapabilityEntry {
  return { ...partial, checkedAt: "2026-11-29", validDays: 400 };
}

// T-237 续期批（2026-12-09）：逐条复核后仍成立的条目用，checkedAt
// 推进到复核日；依据逐条写进各条 note（官方文档出处见 t237 报告
// 来源表，DeepSeek/Anthropic 另有当日实探）。kimi-k2 已退役不续、
// 仍走 entry() 留过期。
function entryT237(partial: Omit<CapabilityEntry, "checkedAt" | "validDays">): CapabilityEntry {
  return { ...partial, checkedAt: "2026-12-09", validDays: VALID_DAYS };
}

// T-230 U1（2026-12-09）：catalog/registry 错位收口新增条目。
// 口径：现行名补登记；官方文档明示的上下文窗口登记数值（出处见
// u1 报告来源表）；未实证的能力面一律 unknown——tool-calling
// unknown 会触发首用探针定级（capability-runtime），不是死登记。
function entryU1(partial: Omit<CapabilityEntry, "checkedAt" | "validDays">): CapabilityEntry {
  return { ...partial, checkedAt: "2026-12-09", validDays: VALID_DAYS };
}

// T-230 U3（2026-12-09）：窗口与 tokenizer 类别补登记。窗口只填
// 官方明示值（来源逐条见 U3 报告）；查不到官方明示的型号
// （deepseek-chat 退役旧名、grok-4、ollama 轨级通配）不填数值，
// 运行时按未知保守派生。tokenizer 类别按厂商中文计量口径与
// 实测族性登记：中文家 cjk-aware，其余 latin，本地轨随模型 unknown。

export const REGISTRY_SEED: readonly CapabilityEntry[] = [
  // —— DeepSeek（OpenAI 兼容 Chat 轨；strict 在 /beta；Search/Fetch 为独立工具 API）——
  entryT237({
    vendor: "deepseek",
    track: "chat",
    model: "deepseek-v4-flash",
    contextWindowTokens: 1_000_000,
    tokenizerClass: "cjk-aware",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "supported",
      // strict 为 Beta 且要求全部属性 required + additionalProperties:false
      "tool-strict": "partial",
      "tool-lazy-load": "unsupported",
      // 独立 REST 工具 API（/v1/tools/search|fetch），框架组装进上下文
      "hosted-search": "supported",
      "hosted-fetch": "supported",
      "hosted-code-interpreter": "unsupported",
      "file-retrieval": "unsupported",
      // 无原生 citations，框架自拼标注等级
      citations: "unsupported",
      // 全自动磁盘 KV 缓存
      "context-cache-managed": "unsupported",
      "context-cache-auto": "supported",
      "server-session": "unsupported",
      "deep-research": "unsupported",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "supported",
      streaming: "supported",
      thinking: "supported",
    },
    note: "T-237 复核（官方文档＋当日实探）：现行名 deepseek-flash（V4.1-Flash 承接），本旧名仍可调、served_model 回读 deepseek-flash；thinking/工具/图入（实探答 Red）/磁盘缓存（复探 cache_hit 640）/beta strict 均实证。厂商新增模型内 web 工具（带 citations）、文件解析、延迟工具加载（仅 Anthropic/Responses 轨）——框架适配器未接线，citations/file-retrieval/tool-lazy-load 保持 unsupported 待 U1；带 tools 时历史 reasoning_content 必须全量回送；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  entryT237({
    vendor: "deepseek",
    track: "chat",
    model: "deepseek-v4-pro",
    contextWindowTokens: 1_000_000,
    tokenizerClass: "cjk-aware",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "supported",
      "tool-strict": "partial",
      "tool-lazy-load": "unsupported",
      "hosted-search": "supported",
      "hosted-fetch": "supported",
      "hosted-code-interpreter": "unsupported",
      "file-retrieval": "unsupported",
      // T-237：citations 证据全在 Flash web 工具，Pro 的 Responses
      // web_search 是否回 citations 官方未明示，unsupported 改 unknown。
      citations: "unknown",
      "context-cache-managed": "unsupported",
      "context-cache-auto": "supported",
      "server-session": "unsupported",
      "deep-research": "unsupported",
      "computer-use": "unknown",
      batch: "unknown",
      // Pro 纯文本（R6 §②-7 两档不一致，按型号记；T-237 文档复核：
      // 官方明示 Pro 不处理图片、替换为 [Unsupported Image]）
      "image-input": "unsupported",
      streaming: "supported",
      thinking: "supported",
    },
    note: "T-237 文档复核（未实打，flash-only 口径）：Pro 纯文输入、延迟工具加载不可用、文件解析仅 Flash；hosted-search/fetch 靠独立 REST 工具 API 成立，模型内读链官方只给 Flash；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // —— DeepSeek 兜底型号（503 真兜底批补登）：deepseek-chat 是平台
  // 兜底条目的钉死型号——catalog/pricing 早有登记，registry 此前
  // 只有 v4-flash/pro 两条、本条补齐三表对齐（不动既有两条）。
  // 能力按 DeepSeek Chat 官方口径保守登记：工具调用/流式/上下文
  // 缓存为公开面，纯文本输入（无图入、无思考回送）。
  entryT237({
    vendor: "deepseek",
    track: "chat",
    model: "deepseek-chat",
    tokenizerClass: "cjk-aware",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "unknown",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "supported",
      "tool-strict": "partial",
      "tool-lazy-load": "unsupported",
      "hosted-search": "unsupported",
      "hosted-fetch": "unsupported",
      "hosted-code-interpreter": "unsupported",
      "file-retrieval": "unsupported",
      citations: "unsupported",
      "context-cache-managed": "unsupported",
      "context-cache-auto": "supported",
      "server-session": "unsupported",
      "deep-research": "unsupported",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "unsupported",
      streaming: "supported",
      thinking: "unsupported",
    },
    note: "T-237 复核：官方文档称 deepseek-chat 已于 2026-07-24 完全退役，但当日实探仍 200、served_model 回读 deepseek-flash（别名路由未断，平台兜底仍钉此名故保留登记）；能力值按兜底保守口径不变，实际能力上限同 Flash（思考/图入均有，未登记 supported 是防兜底路径误判）；文档与实况不一致已记 t237 报告，兜底改钉 deepseek-flash 待主会话裁定；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // —— DeepSeek 现行名（T-230 U1）：deepseek-flash 为官方现行
  // 推荐名（V4.1-Flash-1017 承接，上下文官方写作 1M、默认思考
  // 开）；能力面同 v4-flash 已实证登记（T-237 实探 served_model
  // 即本名）。平台兜底本批改钉本名（见 server-main）。
  entryU1({
    vendor: "deepseek",
    track: "chat",
    model: "deepseek-flash",
    version: "u1-2026-12-09",
    capabilities: {
      "tool-calling": "supported",
      "tool-parallel": "supported",
      "tool-strict": "partial",
      "tool-lazy-load": "unsupported",
      "hosted-search": "supported",
      "hosted-fetch": "supported",
      "hosted-code-interpreter": "unsupported",
      "file-retrieval": "unsupported",
      citations: "unsupported",
      "context-cache-managed": "unsupported",
      "context-cache-auto": "supported",
      "server-session": "unsupported",
      "deep-research": "unsupported",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "supported",
      streaming: "supported",
      thinking: "supported",
      "context-window": "supported",
      "tokenizer-class": "supported",
    },
    contextWindowTokens: 1_000_000,
    tokenizerClass: "cjk-aware",
    evidenceSource: "static-prior",
    note: "T-230 U1 新增：官方现行名（api-docs.deepseek.com 定价页 2026-12-09 核，上下文官方写作 1M 按 1,000,000 登记、最大输出 384K、默认思考开 effort high）；能力面同 v4-flash T-237 实证（实探 served_model 回读本名）；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // —— Qwen（Chat 轨）——
  entryT237({
    vendor: "qwen",
    track: "chat",
    model: "qwen3.8-max",
    contextWindowTokens: 1_000_000,
    tokenizerClass: "cjk-aware",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "supported",
      // T-237：工具级 strict 官方查不到（strict 是结构化输出 JSON
      // Schema 模式），partial 改 unknown。
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      // 内置工具只在 Responses 轨；Chat 轨 enable_search 联网搜索
      // 官方已有，但框架适配器未接线，保持 unsupported 待 U1。
      "hosted-search": "unsupported",
      "hosted-fetch": "unsupported",
      "hosted-code-interpreter": "unsupported",
      "file-retrieval": "partial",
      // T-237：官方联网搜索表 Chat 轨「返回搜索来源/引用标记」均不支持。
      citations: "unsupported",
      "context-cache-managed": "unsupported",
      "context-cache-auto": "supported",
      "server-session": "unsupported",
      "deep-research": "unsupported",
      "computer-use": "unknown",
      batch: "supported",
      "image-input": "supported",
      streaming: "supported",
      thinking: "partial",
    },
    note: "T-237 文档复核（未实打）：工具/并行/缓存（隐式自动＋显式 1024 起）/图入成立；batch 限北京/新加坡地域；同档新款 qwen4-max 已出，新增登记等 U1；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // —— Qwen（Responses 轨）——
  entryT237({
    vendor: "qwen",
    track: "responses",
    model: "qwen3.8-max",
    contextWindowTokens: 1_000_000,
    tokenizerClass: "cjk-aware",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "supported",
      // T-237：同 Chat 轨，工具级 strict 查不到，partial 改 unknown。
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      "hosted-search": "supported",
      "hosted-fetch": "supported",
      // 与 function calling 同请求互斥（适配器出网前校验）；T-237
      // 复核属实且须开思考，web_extractor 须与 web_search 同开。
      "hosted-code-interpreter": "supported",
      "file-retrieval": "partial",
      // T-237：无正文引用标记，但 web_search_call.action.sources
      // 回来源 URL 列表，unknown 改 partial。
      citations: "partial",
      "context-cache-managed": "unsupported",
      "context-cache-auto": "supported",
      // previous_response_id 有效期仅 7 天，框架自存全量历史兜底
      "server-session": "supported",
      // qwen-deep-research 仅北京地域＋DashScope Python SDK，兼容轨不可达 → partial 且梯子不可用
      "deep-research": "partial",
      "computer-use": "unknown",
      batch: "supported",
      "image-input": "supported",
      streaming: "supported",
      thinking: "partial",
    },
    note: "T-237 文档复核（未实打）：内置工具清单/互斥/previous_response_id 7 天/deep-research 仅北京＋DashScope SDK 均属实；Session 缓存须 x-dashscope-session-cache 头（默认关）；batch 限北京/新加坡；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // —— Kimi / Moonshot（OpenAI 兼容轨；型号已退役，整条留过期）——
  entry({
    vendor: "kimi",
    track: "chat",
    model: "kimi-k2",
    version: "seed-2026-11-09",
    capabilities: {
      "tool-calling": "supported",
      "tool-parallel": "supported",
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unsupported",
      "file-retrieval": "unknown",
      citations: "unknown",
      "context-cache-managed": "unknown",
      "context-cache-auto": "unknown",
      "server-session": "unsupported",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "unknown",
      streaming: "supported",
    },
    note: "T-237 复核：kimi-k2 已不在 Moonshot 官方模型清单（在售 kimi-k3.1-pro/k3，k2.6/k2.7-code 2026-12 底退役），登记对象失效——整条留过期 fail-closed、不续期；换 kimi-k3.1-pro 重登记等 U1（catalog 预置 kimi-k2-0711-preview 同属退役线，一并处理）",
  }),
  // —— GLM / 智谱（OpenAI 兼容 v4 轨；R6 未逐项覆盖，保守登记）——
  entryT237({
    vendor: "glm",
    track: "chat",
    model: "glm-4.6",
    contextWindowTokens: 200_000,
    tokenizerClass: "cjk-aware",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      // T-237：官方未承诺单轮并行生成多个调用（无 parallel 字样），
      // supported 降 partial。
      "tool-parallel": "partial",
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unsupported",
      "file-retrieval": "unknown",
      citations: "unknown",
      "context-cache-managed": "unknown",
      "context-cache-auto": "unknown",
      "server-session": "unsupported",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      // T-237：官方型号页 Input Modalities 明示仅 Text（图入用
      // GLM-4.6V），unknown 改 unsupported。
      "image-input": "unsupported",
      streaming: "supported",
    },
    note: "T-237 文档复核（未实打）：型号仍在售、工具/流式成立；厂商已有 Web Search in Chat 与上下文缓存（cached_tokens），框架未接线故 hosted-search/context-cache 保持 unknown 待 U1；同档新款 GLM-4.7/5.x 已出；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // —— OpenRouter（聚合轨：能力随底层模型，轨级只能给下限）——
  entryT237({
    vendor: "openrouter",
    track: "chat",
    model: "deepseek/deepseek-chat",
    contextWindowTokens: 163_840,
    tokenizerClass: "cjk-aware",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "partial",
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unsupported",
      "file-retrieval": "unknown",
      citations: "unknown",
      "context-cache-managed": "unknown",
      "context-cache-auto": "unknown",
      "server-session": "unsupported",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      // T-237：目录镜像记录 input modalities 仅 text（V3 老 slug），
      // partial 改 unsupported；官方目录 API 原文待 U1 当场复核。
      "image-input": "unsupported",
      streaming: "supported",
    },
    note: "聚合轨能力随底层模型分裂：轨级条目只作下限，具体型号接入时须逐个登记。批二十 MF-12：OpenRouter 专属成形面已接线（provider 路由全表＋service_tier＋:nitro/:floor 变体，规格正本 openrouter.ts；/key 对账通道 openrouter-reconcile.ts）。T-237 文档复核（未实打）：平台新增 server tools（web_search/web_fetch/tool_search/shell，beta、Responses/Messages 轨），框架未接线保持 unknown；本 slug 为 V3 老线，换 V4 系 slug 等 U1；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // —— Ollama（本地轨：能力随所载模型，静态表只给运行时已知的下限，
  //    其余由探活层 /api/show 填充覆盖层）——
  entryT237({
    vendor: "ollama",
    track: "local",
    model: "*",
    tokenizerClass: "unknown",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "unknown",
      "tokenizer-class": "unknown",
      "tool-calling": "unknown",
      "tool-parallel": "unknown",
      "tool-strict": "unknown",
      "tool-lazy-load": "unsupported",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unsupported",
      "file-retrieval": "unsupported",
      citations: "unsupported",
      "context-cache-managed": "unsupported",
      "context-cache-auto": "unsupported",
      "server-session": "unsupported",
      "deep-research": "unsupported",
      "computer-use": "unsupported",
      batch: "unsupported",
      "image-input": "unknown",
      streaming: "supported",
      thinking: "unknown",
      // T-31 F4 新键：轨级一律 unknown，由第 0 层模板检查在探活
      // 覆盖层逐型号定（fim-only 的 tool-calling 强制 unsupported）。
      "fim-completion": "unknown",
      "chat-template": "unknown",
    },
    note: "R6 §①-6：能力是模型的不是运行时的；/api/show 探活后以覆盖层逐型号登记（model='*' 为轨级兜底）。T-237 文档复核：/api/show 现回 capabilities 数组＋thinking 对象＋template 元数据，探活口径更丰富；context-cache/batch/server-session 的 unsupported 已有官方明示背书；云端 web_search/web_fetch 与 Anthropic 兼容轨 defer_loading 非本地轨本体，不改本条；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // —— T-76 新增六家（官方文档基础面；细节未逐项核读处一律 unknown）——
  // OpenAI（原生 Chat Completions；文档：platform.openai.com/docs）
  entryT237({
    vendor: "openai",
    track: "chat",
    model: "gpt-4o",
    contextWindowTokens: 128_000,
    tokenizerClass: "latin",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "supported",
      "tool-strict": "supported",
      // T-237：官方明示 tool_search 仅 gpt-5.4 及以后支持。
      "tool-lazy-load": "unsupported",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unknown",
      "file-retrieval": "unknown",
      citations: "unknown",
      "context-cache-managed": "unknown",
      "context-cache-auto": "unknown",
      "server-session": "unsupported",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "supported",
      streaming: "supported",
      thinking: "unknown",
    },
    note: "T-237 文档复核（未实打）：登记值全部成立；型号已标 Deprecated、2027-01-14 shutdown，官方推荐替代 gpt-6-luna，新增登记等 U1；context-cache/batch 文档已可证实，框架未接线保持 unknown；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // Anthropic（原生 Messages API；文档：docs.anthropic.com/en/api/messages）
  entryT237({
    vendor: "anthropic",
    track: "chat",
    model: "claude-sonnet-4-5",
    contextWindowTokens: 200_000,
    tokenizerClass: "latin",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "supported",
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unknown",
      "file-retrieval": "unknown",
      citations: "unknown",
      "context-cache-managed": "supported",
      "context-cache-auto": "supported",
      // T-237：默认仍无状态，新增 beta message threads（短时
      // best-effort、非持久），unsupported 改 partial。
      "server-session": "partial",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "supported",
      // U4：原生 tool_result image 块是官方线形（Messages API），本型号登记 supported；其余轨无实证一律不登记（unknown→注记降级，待探针/实测升格）。
      "tool-result-image": "supported",
      streaming: "supported",
      // 批十八（R-9）接线：本型号（4.5 代）只认 enabled＋
      // budget_tokens，adaptive 反 400（官方逐模型配置表）。
      thinking: "supported",
      "thinking-adaptive": "unsupported",
      "thinking-enabled": "supported",
    },
    note: "T-237 复核（官方文档＋Fable 中转实探）：思考三形与官方逐模型表吻合；本型号已于 2026-12-01 在 Anthropic 自营平台退役（合作方/中转仍可供），能力值本身仍成立故保留续期；厂商 tool-strict/lazy-load/hosted-search/fetch/code-interpreter/file-retrieval/citations 文档均已可证实，框架适配器未接线保持 unknown 待 U1。context-cache：官方 Prompt caching 文档＋2026-11-22 Fable 中转 Anthropic 格式实测（cache_read 6633 token）核定 supported；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // Anthropic 4.6 代：adaptive 为官方推荐形，enabled 容忍但已
  // deprecated（登记 partial：可用但不该新发），批十八补登。
  entryT237({
    vendor: "anthropic",
    track: "chat",
    model: "claude-sonnet-4-6",
    contextWindowTokens: 1_000_000,
    tokenizerClass: "latin",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "supported",
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unknown",
      "file-retrieval": "unknown",
      citations: "unknown",
      "context-cache-managed": "supported",
      "context-cache-auto": "supported",
      // T-237：beta message threads（同 sonnet-4-5 条），改 partial。
      "server-session": "partial",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "supported",
      // U4：原生 tool_result image 块是官方线形（Messages API），本型号登记 supported；其余轨无实证一律不登记（unknown→注记降级，待探针/实测升格）。
      "tool-result-image": "supported",
      streaming: "supported",
      thinking: "supported",
      "thinking-adaptive": "supported",
      "thinking-enabled": "partial",
    },
    note: "批十八（R-9）：思考三形按官方逐模型配置表登记。T-237 复核：三形吻合；当日经 Fable 中转实探工具/图入/context-cache（cache_read 1002）成立——中转对思考形态全放行（归一化），原生轨形态以官方文档为准；厂商托管工具族文档已可证实、适配器未接线保持 unknown 待 U1。context-cache：官方 Prompt caching 文档＋2026-11-22 Fable 中转 Anthropic 格式实测（cache_read 6633 token）核定 supported；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // Anthropic 4.7 代：只认 adaptive，enabled 直接 400，批十八补登。
  entryT237({
    vendor: "anthropic",
    track: "chat",
    model: "claude-opus-4-7",
    contextWindowTokens: 1_000_000,
    tokenizerClass: "latin",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "supported",
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unknown",
      "file-retrieval": "unknown",
      citations: "unknown",
      "context-cache-managed": "supported",
      "context-cache-auto": "supported",
      // T-237：beta message threads（同 sonnet-4-5 条），改 partial。
      "server-session": "partial",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "supported",
      // U4：原生 tool_result image 块是官方线形（Messages API），本型号登记 supported；其余轨无实证一律不登记（unknown→注记降级，待探针/实测升格）。
      "tool-result-image": "supported",
      streaming: "supported",
      thinking: "supported",
      "thinking-adaptive": "supported",
      "thinking-enabled": "unsupported",
    },
    note: "批十八（R-9）：思考三形按官方逐模型配置表登记。T-237 复核：三形吻合（只认 adaptive）；context-cache 官方最小长度 2048 token；厂商托管工具族文档已可证实、适配器未接线保持 unknown 待 U1；同档新款 opus-4-8/5/5-5 已出，新增登记等 U1。context-cache：官方 Prompt caching 文档＋2026-11-22 Fable 中转 Anthropic 格式实测（cache_read 6633 token）核定 supported；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // —— 托管池三档型号（2026-11-22 切 Anthropic 格式前置批补登）——
  // 托管池在 Fable 中转侧的实际供应 id：注册表按精确型号匹配、
  // 无通配兜底（anthropic 轨无 "*" 条目），缺条目时网关的
  // context-cache 门控查不到 supported、提示缓存断点不下发——
  // 三条与上方 claude-sonnet-4-5 同面登记（同代际 4.5：思考只认
  // enabled＋budget_tokens；context-cache 依据官方 Prompt caching
  // 文档对 4.5 家族的覆盖＋同代 Sonnet 型号经中转 Anthropic 格式
  // 实测 cache_read 6633）。三型号经 Fable 中转实测可达（200）。
  // Ucode 档 2026-12-13 升 claude-fable-5-2（Liam 指定最新最强；
  // Fable 中转模型表实测在列、chat/completions 直测 200 返回本型号，
  // 上下文 1M。思考 adaptive 常开、enabled/budget_tokens 400，
  // 故 thinking-enabled unsupported；强制 tool_choice 400 未建模，
  // tool-strict 保持 unknown。Scode/free 档型号不变。）
  entryPool({
    vendor: "anthropic",
    track: "chat",
    model: "claude-fable-5-2",
    contextWindowTokens: 1_000_000,
    tokenizerClass: "latin",
    evidenceSource: "static-prior",
    version: "anthropic-pool-2026-12-13",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "supported",
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unknown",
      "file-retrieval": "unknown",
      citations: "unknown",
      "context-cache-managed": "supported",
      "context-cache-auto": "supported",
      "server-session": "partial",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "supported",
      "tool-result-image": "supported",
      streaming: "supported",
      thinking: "supported",
      "thinking-adaptive": "supported",
      "thinking-enabled": "unsupported",
    },
    note: "托管池 Ucode 档（2026-12-13 由 claude-opus-4-5 升 claude-fable-5-2）：Fable 中转模型表在列、直测 200；官方标价 $8/$40、缓存读 $0.20、5 分钟写 $10，价格表已同步。context-cache 按官方 Prompt caching 口径登记 supported，中转 Anthropic 轨 cache_read 待下轮直测复核。",
  }),
  // Scode 档 2026-12-14 升 claude-opus-5-5（Liam 指定；中转模型表在列、
  // 直测 200、上下文 1M。Ucode fable-5-2 / free haiku 不变。）
  entryPool({
    vendor: "anthropic",
    track: "chat",
    model: "claude-opus-5-5",
    contextWindowTokens: 1_000_000,
    tokenizerClass: "latin",
    evidenceSource: "static-prior",
    version: "anthropic-pool-2026-12-14",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "supported",
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unknown",
      "file-retrieval": "unknown",
      citations: "unknown",
      "context-cache-managed": "supported",
      "context-cache-auto": "supported",
      "server-session": "partial",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "supported",
      "tool-result-image": "supported",
      streaming: "supported",
      thinking: "supported",
      "thinking-adaptive": "supported",
      "thinking-enabled": "unsupported",
    },
    note: "托管池 Scode 档（2026-12-14 由 claude-sonnet-4-5-20250929 升 claude-opus-5-5，Liam 指定）：Fable 中转模型表在列（context_length 1M）、chat/completions 直测 200 返回本型号；官方标价 $4/$20、缓存读 $0.20、5 分钟写 $5，价格表已同步两轨。brand 映射 opus-5-5 例外归 SCode/mainstream/scode。thinking 按 5.5 代 adaptive 登记，enabled unsupported（同 opus-4-7/fable 口径，中转 openai 轨两种形态均 200 未分辨）。",
  }),
  entryPool({
    vendor: "anthropic",
    track: "chat",
    model: "claude-opus-4-5",
    contextWindowTokens: 200_000,
    tokenizerClass: "latin",
    evidenceSource: "static-prior",
    version: "anthropic-pool-2026-11-29",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "supported",
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unknown",
      "file-retrieval": "unknown",
      citations: "unknown",
      "context-cache-managed": "supported",
      "context-cache-auto": "supported",
      "server-session": "partial",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "supported",
      // U4：原生 tool_result image 块是官方线形（Messages API），本型号登记 supported；其余轨无实证一律不登记（unknown→注记降级，待探针/实测升格）。
      "tool-result-image": "supported",
      streaming: "supported",
      thinking: "supported",
      "thinking-adaptive": "unsupported",
      "thinking-enabled": "supported",
    },
    note: "托管池 Opus 档（Ucode）：与 Sonnet 4.5 同代际同面登记；Fable 中转实测可达（200），context-cache 按 4.5 家族官方口径＋同代实测核定 supported。2026-11-29 续期：同代 Haiku/Sonnet 经同中转 Anthropic 轨直测复核（cache_read 4434/4329），本型号本轮未单独直测、下轮复核须补；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  entryPool({
    vendor: "anthropic",
    track: "chat",
    model: "claude-sonnet-4-5-20250929",
    contextWindowTokens: 200_000,
    tokenizerClass: "latin",
    evidenceSource: "static-prior",
    version: "anthropic-pool-2026-11-29",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "supported",
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unknown",
      "file-retrieval": "unknown",
      citations: "unknown",
      "context-cache-managed": "supported",
      "context-cache-auto": "supported",
      "server-session": "partial",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "supported",
      // U4：原生 tool_result image 块是官方线形（Messages API），本型号登记 supported；其余轨无实证一律不登记（unknown→注记降级，待探针/实测升格）。
      "tool-result-image": "supported",
      streaming: "supported",
      thinking: "supported",
      "thinking-adaptive": "unsupported",
      "thinking-enabled": "supported",
    },
    note: "托管池 Sonnet 档（SCode）：claude-sonnet-4-5 的带日期后缀供应 id，与无后缀条目同一型号同面；注册表精确匹配覆盖不到后缀 id 故单列；本 id 经 Fable 中转 Anthropic 格式实测 cache_read 6633。2026-11-29 续期复核：同中转 Anthropic 轨直测 cache_read 4329；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  entryPool({
    vendor: "anthropic",
    track: "chat",
    model: "claude-haiku-4-5-20251001",
    contextWindowTokens: 200_000,
    tokenizerClass: "latin",
    evidenceSource: "static-prior",
    version: "anthropic-pool-2026-11-29",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "supported",
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unknown",
      "file-retrieval": "unknown",
      citations: "unknown",
      "context-cache-managed": "supported",
      "context-cache-auto": "supported",
      "server-session": "partial",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "supported",
      // U4：原生 tool_result image 块是官方线形（Messages API），本型号登记 supported；其余轨无实证一律不登记（unknown→注记降级，待探针/实测升格）。
      "tool-result-image": "supported",
      streaming: "supported",
      thinking: "supported",
      "thinking-adaptive": "unsupported",
      "thinking-enabled": "supported",
    },
    note: "托管池 Haiku 档（Huil）：Haiku 4.5 的带日期后缀供应 id；能力照 4.5 代际官方口径登记，Fable 中转实测可达（200），context-cache 按 4.5 家族官方口径核定 supported。2026-11-29 续期复核：同中转 Anthropic 轨直测 cache_read 4434；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // Google（走官方 OpenAI 兼容端点；文档：ai.google.dev/gemini-api/docs/openai）
  entryT237({
    vendor: "google",
    track: "chat",
    model: "gemini-2.5-flash",
    contextWindowTokens: 1_048_576,
    tokenizerClass: "latin",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "supported",
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unknown",
      "file-retrieval": "unknown",
      citations: "unknown",
      "context-cache-managed": "unknown",
      "context-cache-auto": "unknown",
      "server-session": "unsupported",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "supported",
      streaming: "supported",
      thinking: "unknown",
    },
    note: "T-237 文档复核（未实打）：兼容端点工具/图入/流式成立；据二手转述本型号 2026-12-01 起请求自动重定向 gemini-3.5-flash-lite（官方弃用页原文未直接核到），登记能力面与应答型号可能已名实不符，换登记等 U1；thinking/batch/context-cache 文档已可证实、未接线保持 unknown。原生 generateContent 独有能力不在本轨；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // xAI（OpenAI 兼容；文档：docs.x.ai）
  entryT237({
    vendor: "xai",
    track: "chat",
    model: "grok-4",
    tokenizerClass: "latin",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "unknown",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "unknown",
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unknown",
      "file-retrieval": "unknown",
      citations: "unknown",
      "context-cache-managed": "unknown",
      "context-cache-auto": "unknown",
      "server-session": "unsupported",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "unknown",
      streaming: "supported",
      thinking: "unknown",
    },
    note: "T-237 文档复核（未实打）：grok-4 系 slug 已于 2026-05-15 退休、请求重定向 grok-4.3 计费（裸名 grok-4 是否同等重定向官方未逐字点名）；登记的工具/流式对现应答型号仍成立故续期保 BYOK 不断，其余 unknown 不拿 4.3 文档回填，换登记等 U1；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // Mistral AI（OpenAI 兼容形状；文档：docs.mistral.ai）
  entryT237({
    vendor: "mistral",
    track: "chat",
    model: "mistral-large-latest",
    contextWindowTokens: 256_000,
    tokenizerClass: "latin",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      "tool-parallel": "unknown",
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      "hosted-search": "unknown",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unknown",
      "file-retrieval": "unknown",
      citations: "unknown",
      "context-cache-managed": "unknown",
      "context-cache-auto": "unknown",
      "server-session": "unsupported",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "unknown",
      streaming: "supported",
      thinking: "unknown",
    },
    note: "T-237 文档复核（未实打）：工具/流式成立；别名据二手转述已滚动指向 Mistral Large 4（官方原文未直接核到别名行），别名登记会随指向漂移，改固定 ID 等 U1；并行/图入/缓存/batch 文档已可证实、未接线保持 unknown；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // Cohere（走官方兼容 API /compatibility/v1；文档：docs.cohere.com/docs/compatibility-api）
  entryT237({
    vendor: "cohere",
    track: "chat",
    model: "command-a-03-2025",
    contextWindowTokens: 256_000,
    tokenizerClass: "latin",
    evidenceSource: "static-prior",
    version: "t237-2026-12-09",
    capabilities: {
      "context-window": "supported",
      "tokenizer-class": "supported",
      "tool-calling": "supported",
      // T-237：兼容面不支持参数表明列 parallel_tool_calls。
      "tool-parallel": "unsupported",
      "tool-strict": "unknown",
      "tool-lazy-load": "unknown",
      // T-237：Cohere 专有 connectors/documents/citation_options
      // 在兼容面明列不支持，三项 unknown 改 unsupported。
      "hosted-search": "unsupported",
      "hosted-fetch": "unknown",
      "hosted-code-interpreter": "unknown",
      "file-retrieval": "unsupported",
      citations: "unsupported",
      "context-cache-managed": "unknown",
      "context-cache-auto": "unknown",
      "server-session": "unsupported",
      "deep-research": "unknown",
      "computer-use": "unknown",
      batch: "unknown",
      "image-input": "unknown",
      streaming: "supported",
      thinking: "unknown",
    },
    note: "T-237 文档复核（未实打）：型号仍 Live、工具/流式成立；兼容面 reasoning_effort 仅 none/high（low/medium 不支持仍成立），stream_options 官方两表均未明示、维持原注；tool-strict 文档已可证实 supported、未接线保持 unknown；图入官方自相矛盾（总览 Text vs 单页 Image Inputs）保持 unknown；同档新款 command-a-plus-05-2026 已 Live。原生 /v2 能力不在本轨；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  // —— T-230 U1 错位收口：catalog 现行名此前无条目 fail-closed
  // ——（gpt-5 为 OpenAI 预置默认、grok-4.3 为 xAI 现行、kimi-
  // k3.1-pro 为 Kimi 现行）。只登记官方明示的上下文窗口，能力面
  // 全 unknown 待首用探针定级（tool-calling unknown 触发探针）。
  entryU1({
    vendor: "openai",
    track: "chat",
    model: "gpt-5",
    version: "u1-2026-12-09",
    capabilities: { "context-window": "supported", "tokenizer-class": "supported" },
    contextWindowTokens: 400_000,
    tokenizerClass: "latin",
    evidenceSource: "static-prior",
    note: "T-230 U1 新增：上下文 400,000/最大输出 128,000 出 OpenAI 官方模型页（2026-12-09 核）；能力面未实证全 unknown，首用探针定级；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  entryU1({
    vendor: "xai",
    track: "chat",
    model: "grok-4.3",
    version: "u1-2026-12-09",
    capabilities: { "context-window": "supported", "tokenizer-class": "supported" },
    contextWindowTokens: 1_000_000,
    tokenizerClass: "latin",
    evidenceSource: "static-prior",
    note: "T-230 U1 新增：上下文 1,000,000 出 xAI 官方文档（2026-12-09 核）；grok-4 已退休重定向本名（T-237）；能力面未实证全 unknown，首用探针定级；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
  entryU1({
    vendor: "kimi",
    track: "chat",
    model: "kimi-k3.1-pro",
    version: "u1-2026-12-09",
    capabilities: { "context-window": "supported", "tokenizer-class": "supported" },
    contextWindowTokens: 1_048_576,
    tokenizerClass: "cjk-aware",
    evidenceSource: "static-prior",
    note: "T-230 U1 新增：上下文 1,048,576 出 Kimi 官方定价页（2026-12-09 核，模型列表页写作 1M-token）；kimi-k2 已退役留过期；能力面未实证全 unknown，首用探针定级；T-230 U3 窗口/tokenizer 登记依据见 U3 报告来源表",
  }),
];
