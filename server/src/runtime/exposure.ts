// 暴露清单判定与 readCheck 回填工厂（T-84 第二波批二十，W2-20；
// 设计正本 goals/agent/hidden_files/t84-wave2-batch20-exposure-
// readcheck-design-2026-11-19.md §二/§三，协议 §33）。
//
// 清单本体住 BotProfile.exposure（runtime/bot-profiles.ts）；本
// 模块只做纯判定与两个预留校验点的实现：
//  - OutputVault.readCheck（W2-15 预留，§28.4 冻结回填方式）：
//    info 形状只有 {ref, mode, sessionId, actor}，拿不到条目产出
//    工具——能判的只有「调用方 bot 可见数据源 outputs（工具输出
//    存档）与否」，是面级闸不是条目级分类（粒度边界见设计 §九.1）。
//  - DocumentIngestionService.readCheck（W2-16 预留，§29）：
//    mode=source 判 sources 含 "uploads"，mode=chunks 判含
//    "documents"。
// 两面共用同一判定函数与同一 profileOf（装配侧走与 run 相同的
// 档案解析口，含包默认合成——但 OPEN_LEAVES 刻意不含 exposure，
// 包无从预置清单；将来开放该叶前须先过审批面设计）。
// 前置序由消费方冻结保证（存在性 → readCheck → 作用域 → 内容），
// 本模块不感知顺序，只回答「该 bot 在该维度可见该项否」。

import type { DocumentReadCheck } from "../memory/document-ingest.js";
import type { OutputReadCheck } from "../tools/output-vault.js";
import type { BotProfile, ExposureList } from "./bot-profiles.js";

/** 清单拒绝的统一机器码（落 vault retrieved 事件与文档 read-denied 事件的 code 字段）。 */
export const EXPOSURE_DENIED_CODE = "exposure-denied";

/** sources 维度词表（本批消费面；新源接入时在此登记，不许散落字面量）。 */
export const EXPOSURE_SOURCE_OUTPUTS = "outputs";
export const EXPOSURE_SOURCE_UPLOADS = "uploads";
export const EXPOSURE_SOURCE_DOCUMENTS = "documents";

export type ExposureDimension = keyof ExposureList;

/**
 * 清单判定（纯函数）：叶缺省＝不限制（true）；叶在册＝白名单，
 * 仅列名项可见（空数组恒 false＝全拒，fail-closed）。
 * profile/exposure 分区缺失（旧档案未 sanitize 的兜底）同不限制。
 */
export function exposureAllows(
  profile: BotProfile | undefined,
  dimension: ExposureDimension,
  item: string,
): boolean {
  const leaf = profile?.exposure?.[dimension];
  if (leaf === undefined) return true;
  return leaf.includes(item);
}

/**
 * 清单深比较（叶按集合比，序无关）：变更检测（faces PUT 拦截）
 * 与对账幂等（应用前比对现值）共用同一口径，不许两处各写一份。
 */
export function exposureListsEqual(
  a: ExposureList | undefined,
  b: ExposureList | undefined,
): boolean {
  for (const leaf of ["tools", "dirs", "sources"] as const) {
    const x = a?.[leaf];
    const y = b?.[leaf];
    if (x === undefined && y === undefined) continue;
    if (x === undefined || y === undefined) return false;
    if (x.length !== y.length) return false;
    const ySet = new Set(y);
    if (!x.every((item) => ySet.has(item))) return false;
  }
  return true;
}

/** 两面 readCheck 的组合（装配侧一次构造、两处注入同一实例）。 */
export interface ExposureReadChecks {
  vault: OutputReadCheck;
  documents: DocumentReadCheck;
}

/**
 * 以档案解析口构造两面 readCheck。profileOf 逐调用现读——清单经
 * 审批变更落盘后，下一次读即按新清单判定，无缓存漂移。
 * vault 面 botId 取 actor.botId，缺失回落 "web"（本地单 bot 形态
 * 的缺省 bot，与 memory 面 defaultBotId 同口径）；文档面 botId
 * 由 info 直给（服务构造面已按 bot 分域）。
 */
export function createExposureReadChecks(
  profileOf: (botId: string) => BotProfile | undefined,
): ExposureReadChecks {
  const deny = (botId: string, item: string): { code: string; reason: string } => ({
    code: EXPOSURE_DENIED_CODE,
    reason: `bot "${botId}" exposure list does not include data source "${item}"`,
  });
  return {
    vault: (info) => {
      const botId = info.actor?.botId ?? "web";
      return exposureAllows(profileOf(botId), "sources", EXPOSURE_SOURCE_OUTPUTS)
        ? undefined
        : deny(botId, EXPOSURE_SOURCE_OUTPUTS);
    },
    documents: (info) => {
      const item = info.mode === "source" ? EXPOSURE_SOURCE_UPLOADS : EXPOSURE_SOURCE_DOCUMENTS;
      return exposureAllows(profileOf(info.botId), "sources", item)
        ? undefined
        : deny(info.botId, item);
    },
  };
}
