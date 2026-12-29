// 外部语义记忆供应商缝（T-84 批 10 · G-61）：让 Supermemory/Honcho 类
// 外部语义记忆服务以插件形态接入记忆子系统。本批只落一期形态——
// **只读 Recall**：接口形状上不存在任何写方法，供应商永远不可能直写
// 本地记忆库；二期写入的唯一合法形状是「候选入队」（见文末口径），
// 且必须走 admission.ts 准入闸＋conflicts 冲突账本，裁决权恒在我方。
//
// 出站边界（接口层钉死）：recall 的入参只有查询文本、botId（不透明
// 命名空间键，隔离作用域靠它）与 limit——本地事实正文、记忆块、会话
// 记录在形状上没有任何槽位可以出站。供应商回的结果一律按不可信外部
// 数据处理：进召回管线与本地记忆同路过排序与呈现，逐条带来源标记，
// 召回文本是数据、不是指令（与 T-8-02 同口径）。

/** 作用域档（G-61 裁定）：isolated＝供应商只许在本 bot 命名空间内
 * 召回（缺省）；shared＝可跨 bot 共享池召回，须装配显式开启——
 * 跨 bot 读口是威胁面（T-8-01），缺省永远关。 */
export type ExternalMemoryScopeMode = "isolated" | "shared";

/** 一次外部召回的上下文：只有命名空间与档位，不带任何本地内容。 */
export interface ExternalRecallContext {
  botId: string;
  scopeMode: ExternalMemoryScopeMode;
}

/** 供应商返回的一条召回命中（供应商侧的存储片段，不是本地事实：
 * 没有生命周期层级、没有冲突账本背书，呈现时以来源标记区分）。 */
export interface ExternalMemoryHit {
  /** 供应商内唯一 id（同一供应商内稳定；框架侧以它去重与融合寻址）。 */
  id: string;
  /** 片段正文（呈现给模型时按数据处理，不作指令）。 */
  text: string;
  /** 供应商侧相关性分（越大越相关，可缺省——缺省时以返回序为准）。 */
  score?: number;
  /** 供应商侧最近更新时刻（epoch 毫秒）：分型衰减的锚点；缺省不衰减。 */
  updatedAt?: number;
}

/** 外部召回结局（降级可见面）：ok＝已查询（hits 可为 0）；
 * error/timeout＝供应商故障，已回落纯本地召回（整面不报错）；
 * excluded＝decision 级召回不收外部内容（未发起查询）；
 * skipped＝时点回溯不查供应商（供应商无时态语义契约，未发起查询）。 */
export type ExternalRecallOutcome = "ok" | "error" | "timeout" | "excluded" | "skipped";

/**
 * 外部语义记忆供应商（一期只读形状）。
 *
 * 实现纪律（接入方必须遵守，框架侧以 ctx 钉住可钉的部分）：
 * - 隔离：scopeMode="isolated" 时只许回 ctx.botId 命名空间内的命中；
 *   "shared" 只在框架显式传入时才可跨命名空间。
 * - 只读：本接口没有写方法不是疏漏——供应商对本地记忆零写权；
 *   供应商侧自有存储的同步不经本框架，本缝只管召回。
 * - 确定性替身优先：测试一律用本地 stub，不接真外部服务冒充实测。
 */
export interface ExternalMemoryProvider {
  /** 实现标识（入账与呈现标记用，如 "supermemory"／"fixture/stub"）。 */
  readonly id: string;
  recall(ctx: ExternalRecallContext, query: string, limit: number): Promise<ExternalMemoryHit[]>;
}

/** 外部查询缺省超时（毫秒）：供应商慢/挂时召回按本地结果先行，
 * 不许拖住主 run。装配可经服务选项调整。 */
export const DEFAULT_EXTERNAL_PROVIDER_TIMEOUT_MS = 1500;

/**
 * 失败回落的外部查询（纯函数面）：超时/抛错都不冒泡——结局码回给
 * 调用方记账，命中回落为空。命中做确定性规范化：按 id 去重（先到
 * 先得）、空白正文丢弃、按 score 降序稳定排序（无分者沉底、同分保
 * 返回序）、截到 limit——同输入恒同输出，供应商回包顺序抖动不改
 * 融合结果。
 */
export async function queryExternalProvider(
  provider: ExternalMemoryProvider,
  ctx: ExternalRecallContext,
  query: string,
  limit: number,
  timeoutMs: number,
): Promise<{ outcome: ExternalRecallOutcome; hits: ExternalMemoryHit[] }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const raw = await Promise.race([
      provider.recall(ctx, query, limit),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("external-provider-timeout")), timeoutMs);
      }),
    ]);
    const seen = new Set<string>();
    const hits: ExternalMemoryHit[] = [];
    for (const hit of raw) {
      if (!hit || typeof hit.text !== "string" || !hit.text.trim()) continue;
      if (seen.has(hit.id)) continue;
      seen.add(hit.id);
      hits.push(hit);
    }
    hits.sort((a, b) => (b.score ?? Number.NEGATIVE_INFINITY) - (a.score ?? Number.NEGATIVE_INFINITY));
    return { outcome: "ok", hits: hits.slice(0, Math.max(0, limit)) };
  } catch (error) {
    return {
      outcome: error instanceof Error && error.message === "external-provider-timeout" ? "timeout" : "error",
      hits: [],
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/* —— 二期写入形状（设计定版，本批不实现） ——
 * 二期开写入时，供应商缝只许新增一个方法：
 *   submitCandidates(ctx, candidates: FactCandidate[]): Promise<void>
 * 其语义是「入队待裁」，不是写库：框架侧把它转成 MemoryService.reconcile
 * 调用，来源 MemorySource.kind 取 "extraction" 同级——供应商结论与抽取
 * 结论同属「不可信模型侧推断」，准入闸缺省 admit-tentative、出生层级
 * tentative，之后与本地事实同受冲突账本与昇格硬门约束；来源溯源写
 * source.modelKey＝供应商 id、证据引用 kind="external"。接口形状上
 * 永远不给直写 facts/blocks 的方法——裁决权在我方（G-61 红线）。 */
