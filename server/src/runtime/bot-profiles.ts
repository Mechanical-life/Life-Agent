// Bot 五页签请求档案（T-33 G3）：Bot 资料页五页签（主题/主动规则/
// 路由/生成参数/自定义请求）的数据面——与 BotRegistry（名册本体）
// 分开存：名册走事件日志折叠，档案是低频配置，走计划文件 JSON
// （与 ProviderInstanceStore 同纪律：临时文件＋rename 原子写、
// 损坏响亮报错不静默回空）。写入一律经 sanitize：类型夹紧、
// 未知键丢弃，坏输入不落盘。头像（T-40 自定义层）也住在这里，
// 形状与 runtime/avatars.ts 的 normalizeAvatar 对齐。

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { normalizeAvatar, type Avatar } from "./avatars.js";
import { parseModelKey } from "../access/model-key.js";
import { isRecord } from "./is-plain-object.js"; /* D76 */
import { minuteOfDayOption } from "./int-option.js"; /* D160 */
import { prettyJson } from "./pretty-json.js"; /* D197 */
import { clampOneCap } from "./clamp-one-cap.js"; /* D199 */
import { structuredCloneValue } from "./structured-clone-value.js"; /* D208 */
import { objectFromEntries } from "./object-from-entries.js"; /* D262 */

export type ImageInputMode = "inline" | "vision-first" | "both" | "mention-only";
export const IMAGE_INPUT_MODES: readonly ImageInputMode[] = [
  "inline",
  "vision-first",
  "both",
  "mention-only",
];

/**
 * 暴露清单（T-84 第二波批二十，W2-20）：bot 的可见面三维度——
 * 工具／目录／数据源。叶缺省＝该维度不限制（与未接线时行为逐字
 * 一致）；叶在册＝白名单权威，仅列名项可见，**空数组＝该维度
 * 全拒**（显式全关，fail-closed，不许与缺省混同）。判定纯函数在
 * runtime/exposure.ts；变更走审批（protocol/exposure-changes.ts）。
 */
export interface ExposureList {
  tools?: string[];
  dirs?: string[];
  sources?: string[];
}

export type ThinkingBudget = "off" | "unlimited" | "light" | "medium" | "high" | "extreme";
export const THINKING_BUDGETS: readonly ThinkingBudget[] = [
  "off",
  "unlimited",
  "light",
  "medium",
  "high",
  "extreme",
];

export interface BotProfile {
  botId: string;
  /** T-40 自定义层（缺省＝未自定义，走供应商 logo→自家 logo 兜底链）。 */
  avatar?: Avatar;
  theme: {
    /** 思考流呈现：carousel＝思考与行动轮播；plain＝纯行。 */
    thinkingStyle: "carousel" | "plain";
  };
  proactive: {
    enabled: boolean;
    /**
     * 打扰预算（T-84 第二波批十八，W2-18）：三叶全可选——静默窗起止
     * （本地分钟-of-day，0–1439，可跨午夜）与日发送上限（1–1000）。
     * 未设叶走 outbox 缺省（静默 22:00–08:00、日上限 20）；判定在
     * 发送时按发送当刻口径，见 kernel/outbox.ts 与 protocol §31。
     * 包默认不开放这三叶（预算是用户治理设定，不许第三方内容预
     * 置，与 behavior/cache 同理，见 profile-defaults 的 OPEN_LEAVES）。
     */
    quietStartMin?: number;
    quietEndMin?: number;
    dailyCap?: number;
  };
  route: {
    /** 跟随全局路由（关＝本 Bot 固定走自己的供应商/模型）。 */
    followGlobal: boolean;
    imageInputMode: ImageInputMode;
  };
  generation: {
    temperature?: number;
    topP?: number;
    maxTokens?: number;
    thinkingBudget?: ThinkingBudget | number;
    showReasoning: boolean;
    streaming: boolean;
    systemTime: "off" | "inject" | "relative";
    timeAwareness: boolean;
  };
  customRequest: {
    headers: Record<string, string>;
    body: Record<string, unknown>;
  };
  skills: { inherit: boolean };
  /**
   * 输出行为治理（T-84 第二波批五，W2-05）：三叶全可选——未设的叶
   * 不生效（与 generation 可缺省叶同一纪律）；缺省＝空对象（行为未
   * 装，run 组装与未接线时逐字一致）。包默认不开放本分区（治理设
   * 定不许第三方内容预置，见 profile-defaults 的 OPEN_LEAVES）。
   */
  behavior: {
    verbosity?: "concise" | "standard" | "detailed";
    scopeLock?: boolean;
    antiSycophancy?: boolean;
  };
  /**
   * 重复问答缓存（T-84 第二波批十四，W2-14）：两叶全可选——
   * enabled 缺省＝开（装配开关 env 才是必要条件）、ttlHours 缺省
   * ＝走部署默认 24h。缺省＝空对象。包默认不开放本分区（成本治
   * 理面不许第三方内容预置，与 behavior 同理）。
   */
  cache: {
    enabled?: boolean;
    ttlHours?: number;
  };
  /**
   * 晨间简报（T-84 第二波批十九，W2-19）：两叶全可选——enabled
   * 缺省＝开（但整体受 proactive 总闸辖制：proactive.enabled 关
   * 时不生成不投递），timeMin 缺省 480（08:00，恰在缺省静默窗结
   * 束点）。缺省＝空对象。包默认不开放本分区（治理设定不许第三
   * 方内容预置，与 proactive 预算叶同理）。
   */
  briefing: {
    enabled?: boolean;
    timeMin?: number;
  };
  /**
   * 暴露清单（W2-20）：缺省＝空对象（三叶全缺＝全维度不限制）。
   * 包默认不开放本分区（治理设定不许第三方内容预置，见
   * profile-defaults 的 OPEN_LEAVES——本分区刻意不在其中；将来
   * 开放前须先过审批面设计，见 exposure.ts 注释）。
   */
  exposure: ExposureList;
  /**
   * 限额接力名单（W2-28）：用户预先批准的接力目标 modelKey 有序
   * 数组（序即优先级），缺省＝空对象（未配置＝接力关闭，零事件
   * 零行为）。包默认不开放本分区（治理设定不许第三方内容预置，
   * 与 behavior/cache/exposure 同纪律，刻意不在 OPEN_LEAVES）。
   * 形状/sanitize 钉见 relayTargetList 与 protocol §41。
   */
  relay: {
    targets?: string[];
  };
  /**
   * 长期记忆抽取（1.6.3 补口）：extractFacts 叶缺省＝未设，跟随
   * 服务级全局抽取开关（缺省开）；显式 false＝本 bot 关闭轮末
   * 记忆抽取（秘书档案即此用：代回会话不沉淀长期记忆）；显式
   * true＝开启意愿，但仍受全局开关辖制（全局关时全关，per-bot
   * 不许越过全局闸）。有效判定在 memory/service 的装配谓词，
   * 本分区只存意愿。包默认不开放本分区（治理设定不许第三方
   * 内容预置，与 behavior/cache/exposure/relay 同纪律，刻意
   * 不在 OPEN_LEAVES）。
   */
  memory: {
    extractFacts?: boolean;
  };
  /**
   * 声音档案（五官一期，2026-11-28，设计 §3.4）：每 bot 一份，
   * 只存**偏好**——backend 缺省 builtin（框架内置 Kokoro，本地
   * 离线恒免费，B3）；voiceId 为后端内声线标识（builtin 档语
   * 法见 voice-catalog.parseVoiceId：精选声线名/「包:sid」二
   * 元组/legacy 裸号/"auto"，缺省即 Auto——语音实现批
   * 2026-11-30；slot/plugin 档仍按后端声线名原样透传）；speed
   * 夹紧 0.5–2.0；toneDefault 为缺省语气。临时覆盖（speak 的
   * voice 参数）绝不写回本分区（utterance 层纪律）。包默认不
   * 开放本分区（与 memory 同纪律，刻意不在 OPEN_LEAVES）。
   *
   * **器官无开关（2026-11-29 用户三令定版）**：嘴是固有器官、
   * 恒开——本分区**没有启用叶**。一期的 `enabled` 叶就此退役：
   * sanitize 见之即删（加载路径过 sanitize，存量档案自动清洗），
   * 任何消费方不许再读它作闸——存量档案里即使留着 enabled=false
   * 也不产生任何效力。人不应该把自己的眼睛弄瞎，器官不设开关、
   * 不收订阅闸。
   */
  voice: {
    backend?: string;
    voiceId?: string;
    speed?: number;
    toneDefault?: string;
  };
  /**
   * 持续看护订阅 eye_watch（五官二期，2026-11-29，设计 §2.4/Q6）：
   * **附加功能，不是器官**——按 T-152 分类定版（2026-11-29 用
   * 户三令）：器官（眼/嘴本身）固定开、无开关；eye_watch 这类
   * 「自动投递回合持续烧主模型积分」的可选能力才配有开关。故
   * 本分区只有 enabled 一叶：缺省关；用户可在设置面手动开关；
   * 机器人可经用户指令＋审批（eye_watch_feature 工具，parked）
   * 自翻。开关只辖「能不能新建订阅」，眼睛本身（eye_look 等）
   * 恒可用、不受本叶影响。包默认不开放本分区（治理设定不许第
   * 三方内容预置，与 voice/memory 同纪律，刻意不在 OPEN_LEAVES）。
   */
  watch: { enabled: boolean };
  updatedAt: number;
}

export function defaultBotProfile(botId: string): BotProfile {
  return {
    botId,
    theme: { thinkingStyle: "carousel" },
    proactive: { enabled: false },
    route: { followGlobal: true, imageInputMode: "inline" },
    generation: { showReasoning: true, streaming: true, systemTime: "off", timeAwareness: false },
    customRequest: { headers: {}, body: {} },
    skills: { inherit: true },
    behavior: {},
    cache: {},
    briefing: {},
    exposure: {},
    relay: {},
    memory: {},
    voice: {},
    watch: { enabled: false },
    updatedAt: 0,
  };
}

function clampNumber(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.min(max, Math.max(min, value));
}

/** 分钟-of-day 夹紧（W2-18 打扰预算）：整数 0–1439，非整数/越界丢叶。 */
function clampMinuteOfDay(value: unknown): number | undefined {
  return minuteOfDayOption(value); /* D160 */
}

/** 接力名单夹紧（W2-28）：只收形状为 vendor/track/model（三段
 * 非空，model 段可含斜杠——T-230 U2 R6 与入站面同口径）的
 * 字符串、去重、封顶 5 条（与 kernel/loop/relay.ts 的
 * RELAY_TARGETS_CAP 同值，两处单测对齐）；非数组回
 * undefined（＝删叶）。 */
function relayTargetList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!parseModelKey(trimmed)) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= 5) break;
  }
  return out;
}

/** 清单叶夹紧（W2-20）：只收字符串、去重、单项 ≤128 字符、每叶 ≤256 项；非数组回 undefined（＝该叶不设置）。 */
function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim().slice(0, 128);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= 256) break;
  }
  return out;
}

function stringRecord(value: unknown, cap = 32): Record<string, string> {
  if (!isRecord(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value).slice(0, cap)) {
    if (typeof item === "string" && key.length > 0 && key.length <= 128) out[key] = item.slice(0, 1024);
  }
  return out;
}

/**
 * 把任意输入夹成合法档案（部分更新语义：只覆盖给出的分区）。
 * base 给定时在其上合并，否则从缺省档案起。
 */
export function sanitizeBotProfile(botId: string, input: unknown, base?: BotProfile): BotProfile {
  const out = base ? structuredCloneValue(base) : defaultBotProfile(botId);
  out.botId = botId;
  // 存量档案（watch 分区加入前落盘的 base）可能缺新分区：补缺省，
  // 不许消费方读到 undefined（与加载路径过 sanitize 的清洗同理）。
  out.watch ??= { enabled: false };
  if (!isRecord(input)) return out;

  if ("avatar" in input) {
    if (input.avatar === null || input.avatar === undefined) delete out.avatar;
    else {
      const avatar = normalizeAvatar(input.avatar);
      if (avatar) out.avatar = avatar;
    }
  }
  if (isRecord(input.theme)) {
    if (input.theme.thinkingStyle === "plain" || input.theme.thinkingStyle === "carousel") {
      out.theme.thinkingStyle = input.theme.thinkingStyle;
    }
  }
  if (isRecord(input.proactive)) {
    if (typeof input.proactive.enabled === "boolean") out.proactive.enabled = input.proactive.enabled;
    const quietStartMin = clampMinuteOfDay(input.proactive.quietStartMin);
    if (quietStartMin !== undefined) out.proactive.quietStartMin = quietStartMin;
    else if ("quietStartMin" in input.proactive) delete out.proactive.quietStartMin;
    const quietEndMin = clampMinuteOfDay(input.proactive.quietEndMin);
    if (quietEndMin !== undefined) out.proactive.quietEndMin = quietEndMin;
    else if ("quietEndMin" in input.proactive) delete out.proactive.quietEndMin;
    const dailyCap = clampNumber(input.proactive.dailyCap, 1, 1000);
    if (dailyCap !== undefined) out.proactive.dailyCap = Math.floor(dailyCap);
    else if ("dailyCap" in input.proactive) delete out.proactive.dailyCap;
  }
  if (isRecord(input.route)) {
    if (typeof input.route.followGlobal === "boolean") out.route.followGlobal = input.route.followGlobal;
    if (
      typeof input.route.imageInputMode === "string" &&
      (IMAGE_INPUT_MODES as readonly string[]).includes(input.route.imageInputMode)
    ) {
      out.route.imageInputMode = input.route.imageInputMode as ImageInputMode;
    }
  }
  if (isRecord(input.generation)) {
    const gen = input.generation;
    const temperature = clampNumber(gen.temperature, 0, 2);
    if (temperature !== undefined) out.generation.temperature = temperature;
    else if ("temperature" in gen) delete out.generation.temperature;
    const topP = clampNumber(gen.topP, 0, 1);
    if (topP !== undefined) out.generation.topP = topP;
    else if ("topP" in gen) delete out.generation.topP;
    const maxTokens = clampNumber(gen.maxTokens, 1, 1_000_000);
    if (maxTokens !== undefined) out.generation.maxTokens = Math.floor(maxTokens);
    else if ("maxTokens" in gen) delete out.generation.maxTokens;
    if ("thinkingBudget" in gen) {
      const budget = gen.thinkingBudget;
      if (typeof budget === "string" && (THINKING_BUDGETS as readonly string[]).includes(budget)) {
        out.generation.thinkingBudget = budget as ThinkingBudget;
      } else if (typeof budget === "number" && Number.isFinite(budget) && budget >= 0) {
        out.generation.thinkingBudget = Math.floor(budget);
      } else delete out.generation.thinkingBudget;
    }
    if (typeof gen.showReasoning === "boolean") out.generation.showReasoning = gen.showReasoning;
    if (typeof gen.streaming === "boolean") out.generation.streaming = gen.streaming;
    if (gen.systemTime === "off" || gen.systemTime === "inject" || gen.systemTime === "relative") {
      out.generation.systemTime = gen.systemTime;
    }
    if (typeof gen.timeAwareness === "boolean") out.generation.timeAwareness = gen.timeAwareness;
  }
  if (isRecord(input.customRequest)) {
    if ("headers" in input.customRequest) out.customRequest.headers = stringRecord(input.customRequest.headers);
    if ("body" in input.customRequest) {
      out.customRequest.body = isRecord(input.customRequest.body) ? input.customRequest.body : {};
    }
  }
  // mcp 分区已退役（ForgeMind 批）：per-bot MCP 开关真源是站点
  // mcp_bot_enables 三层开关，档案里旧 mcp.enabled 从未被消费——
  // sanitize 见之即删，存量档案自动清洗（同 voice.enabled 纪律）。
  delete (out as unknown as Record<string, unknown>).mcp;
  if (isRecord(input.watch)) {
    if (typeof input.watch.enabled === "boolean") out.watch.enabled = input.watch.enabled;
  }
  if (isRecord(input.skills)) {
    if (typeof input.skills.inherit === "boolean") out.skills.inherit = input.skills.inherit;
  }
  if (isRecord(input.behavior)) {
    const behavior = input.behavior;
    if ("verbosity" in behavior) {
      if (
        behavior.verbosity === "concise" ||
        behavior.verbosity === "standard" ||
        behavior.verbosity === "detailed"
      ) {
        out.behavior.verbosity = behavior.verbosity;
      } else delete out.behavior.verbosity;
    }
    if ("scopeLock" in behavior) {
      if (typeof behavior.scopeLock === "boolean") out.behavior.scopeLock = behavior.scopeLock;
      else delete out.behavior.scopeLock;
    }
    if ("antiSycophancy" in behavior) {
      if (typeof behavior.antiSycophancy === "boolean") {
        out.behavior.antiSycophancy = behavior.antiSycophancy;
      } else delete out.behavior.antiSycophancy;
    }
  }
  if (isRecord(input.cache)) {
    const cache = input.cache;
    if ("enabled" in cache) {
      if (typeof cache.enabled === "boolean") out.cache.enabled = cache.enabled;
      else delete out.cache.enabled;
    }
    if ("ttlHours" in cache) {
      // 失效时窗 clamp 1..720 小时（与 answer-cache 常量同口径，
      // 此处内联避免 runtime→kernel/loop 的反向依赖）。
      if (typeof cache.ttlHours === "number" && Number.isFinite(cache.ttlHours)) {
        out.cache.ttlHours = clampOneCap(720, Math.floor(cache.ttlHours));
      } else delete out.cache.ttlHours;
    }
  }
  if (isRecord(input.briefing)) {
    const briefing = input.briefing;
    if ("enabled" in briefing) {
      if (typeof briefing.enabled === "boolean") out.briefing.enabled = briefing.enabled;
      else delete out.briefing.enabled;
    }
    if ("timeMin" in briefing) {
      const timeMin = clampMinuteOfDay(briefing.timeMin);
      if (timeMin !== undefined) out.briefing.timeMin = timeMin;
      else delete out.briefing.timeMin;
    }
  }
  if (isRecord(input.relay)) {
    // 叶级部分更新：targets 给出即整表替换（名单是单一事实源，
    // 不做增量合并）；非数组（含 null）＝删叶（回到未配置）。
    if ("targets" in input.relay) {
      const list = relayTargetList(input.relay.targets);
      if (list !== undefined) out.relay.targets = list;
      else delete out.relay.targets;
    }
  }
  if (isRecord(input.memory)) {
    // 叶级部分更新（与 cache.enabled 同法）：布尔给出即设，
    // 非布尔（含 null）＝删叶（回到未设＝跟随全局）。
    out.memory ??= {};
    if ("extractFacts" in input.memory) {
      if (typeof input.memory.extractFacts === "boolean") {
        out.memory.extractFacts = input.memory.extractFacts;
      } else delete out.memory.extractFacts;
    }
  }
  if (isRecord(input.voice)) {
    // 叶级部分更新（与 memory 同法）：给出哪叶改哪叶；非法值＝删
    // 叶（回到缺省）。backend 只收 builtin／slot／plugin:<id> 三形。
    out.voice ??= {};
    const voice = input.voice;
    // 器官无开关（2026-11-29 定版）：一期 enabled 叶退役——无论
    // 来自补丁输入还是存量 base，一律删叶。嘴恒开，此叶不存、
    // 不读、不拦（偏好叶 backend/voiceId/speed/toneDefault 照常）。
    delete (out.voice as Record<string, unknown>).enabled;
    if ("backend" in voice) {
      if (
        voice.backend === "builtin" ||
        voice.backend === "slot" ||
        (typeof voice.backend === "string" && /^plugin:[A-Za-z0-9_-]{1,64}$/.test(voice.backend))
      ) {
        out.voice.backend = voice.backend;
      } else delete out.voice.backend;
    }
    if ("voiceId" in voice) {
      if (typeof voice.voiceId === "string" && voice.voiceId.length > 0 && voice.voiceId.length <= 64) {
        out.voice.voiceId = voice.voiceId;
      } else delete out.voice.voiceId;
    }
    if ("speed" in voice) {
      const speed = clampNumber(voice.speed, 0.5, 2);
      if (speed !== undefined) out.voice.speed = speed;
      else delete out.voice.speed;
    }
    if ("toneDefault" in voice) {
      if (
        voice.toneDefault === "warm" ||
        voice.toneDefault === "serious" ||
        voice.toneDefault === "cheerful" ||
        voice.toneDefault === "calm" ||
        voice.toneDefault === "whisper"
      ) {
        out.voice.toneDefault = voice.toneDefault;
      } else delete out.voice.toneDefault;
    }
  }
  if (isRecord(input.exposure)) {
    // 叶级部分更新：给出哪叶改哪叶；叶值非数组（含 null）＝删叶
    // （回到不限制）；空数组保留为空数组（全拒语义，不许删叶冒充）。
    out.exposure ??= {};
    const exposure = input.exposure;
    for (const leaf of ["tools", "dirs", "sources"] as const) {
      if (!(leaf in exposure)) continue;
      const list = stringList(exposure[leaf]);
      if (list !== undefined) out.exposure[leaf] = list;
      else delete out.exposure[leaf];
    }
  }
  return out;
}

interface BotProfileFile {
  version: 1;
  profiles: Record<string, BotProfile>;
}

/** 计划文件档案库：构造时加载（缺文件＝空库），每次写入整表落盘。 */
export class BotProfileStore {
  private readonly filePath: string;
  private profiles = new Map<string, BotProfile>();

  constructor(filePath: string) {
    this.filePath = filePath;
    if (existsSync(filePath)) {
      const parsed = JSON.parse(readFileSync(filePath, "utf8")) as BotProfileFile;
      if (parsed.version !== 1 || !isRecord(parsed.profiles)) {
        throw new Error(`bot profile store: unrecognized file shape at ${filePath}`);
      }
      for (const [botId, profile] of Object.entries(parsed.profiles)) {
        this.profiles.set(botId, sanitizeBotProfile(botId, profile));
      }
    }
  }

  get(botId: string): BotProfile {
    return this.profiles.get(botId) ?? defaultBotProfile(botId);
  }

  has(botId: string): boolean {
    return this.profiles.has(botId);
  }

  /** 部分更新：input 只覆盖给出的分区；返回落盘后的档案。 */
  update(botId: string, input: unknown): BotProfile {
    const next = sanitizeBotProfile(botId, input, this.get(botId));
    next.updatedAt = Date.now();
    this.profiles.set(botId, next);
    this.flush();
    return next;
  }

  remove(botId: string): boolean {
    if (!this.profiles.delete(botId)) return false;
    this.flush();
    return true;
  }

  private flush(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const payload: BotProfileFile = {
      version: 1,
      profiles: objectFromEntries(this.profiles),
    };
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, `${prettyJson(payload)}\n`, "utf8");
    renameSync(tmp, this.filePath);
  }
}
