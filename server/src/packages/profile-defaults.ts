// 领域包面 4 读取兜底（T-84 批二十九，设计 §2.5 面 4／§四表三）：
// 包声明的 Bot 档案出厂默认片段（profileDefaults）只在**读取时**
// 兜底合成——永不写进 BotProfileStore、永不落盘进档案文件（防包
// 卸载/停用后，默认值残留成「用户自己设的值」）；包停用或卸载，
// 其默认在下一次读取即时消失（与注入注册表同为现读现算）。
//
// 生效范围与「未设值」的判定（操作化口径，理由见批二十九报告）：
// - 作用域＝包已装且对该 bot 已启用（与成员指派/注入同一启用集：
//   包未对某 bot 启用，它的任何效果都不该落到该 bot 头上）。
// - 开放页签只有三签（§2.5 建议开放）：主题 theme／主动规则
//   proactive／生成参数 generation；路由 route 与自定义请求
//   customRequest 两签不开放——片段里声明了也不生效，并在结果的
//   ignored 里留痕给操作者看（不静默吞）。其余顶层键同理留痕。
// - 已设值恒压过包默认（跨面总则 2）。但档案经 sanitizeBotProfile
//   归一后，标量字段恒带代码缺省值，事后无从分辨「用户亲手设成
//   缺省值」与「从未设过」——故兜底只落在两处：①该 bot 尚无自有
//   档案时，三签开放叶全部可兜底（合成＝代码缺省被包默认覆盖）；
//   ②该 bot 已有自有档案时，只兜底生成参数中本就可缺省的四叶
//   （temperature/topP/maxTokens/thinkingBudget——档案中为
//   undefined 才算未设），其余叶以自有档案为准。
// - 多包叠加按名册落册序：同叶后包覆盖先包（applied 记最终胜者）。
// - 片段值一律经 sanitizeBotProfile 夹紧后才生效（包声明是外部
//   输入，不许绕过档案面的类型/范围纪律）；夹紧后与自有值相同的
//   叶不记 applied（生效但无差别，不冒充改变）。

import {
  defaultBotProfile,
  sanitizeBotProfile,
  type BotProfile,
  type BotProfileStore,
} from "../runtime/bot-profiles.js";
import type { PackageStore } from "./store.js";
import { isRecord } from "../runtime/is-plain-object.js"; /* D76 */

/** §2.5 建议开放的三签（面 4 包默认可落的页签）。 */
export const PACKAGE_PROFILE_OPEN_TABS = ["theme", "proactive", "generation"] as const;

/** 三签内的合法叶（点路径后段）：与 BotProfile 形状逐一对位，
 * sanitize 之外的第二道形状闸——表外叶不进合成、记 ignored。 */
const OPEN_LEAVES: Readonly<Record<string, readonly string[]>> = {
  theme: ["thinkingStyle"],
  proactive: ["enabled"],
  generation: [
    "temperature",
    "topP",
    "maxTokens",
    "thinkingBudget",
    "showReasoning",
    "streaming",
    "systemTime",
    "timeAwareness",
  ],
};

/** 已有自有档案时仍可按键兜底的叶：生成参数中本就可缺省的四叶
 * （档案里 undefined＝未设，语义无歧义）。 */
const OPTIONAL_GENERATION_LEAVES: ReadonlySet<string> = new Set([
  "temperature",
  "topP",
  "maxTokens",
  "thinkingBudget",
]);

export interface PackageProfileResolution {
  botId: string;
  /** 合成后的有效档案（读取兜底的产物，不落盘）。 */
  profile: BotProfile;
  /** 该 bot 是否有自有档案（决定兜底口径是整表还是仅可选叶）。 */
  hasOwnProfile: boolean;
  /** 实际生效的包默认（来源包＋叶点路径），按胜者记。 */
  applied: { packageId: string; path: string }[];
  /** 被忽略的片段键（关闭页签/表外叶），操作者可见。 */
  ignored: { packageId: string; path: string }[];
}

function leafOf(profile: BotProfile, tab: string, leaf: string): unknown {
  const section = (profile as unknown as Record<string, unknown>)[tab];
  return isRecord(section) ? section[leaf] : undefined;
}

/**
 * 读取兜底合成：packages（名册）× profiles（档案库）→ 某 bot 的
 * 有效档案。纯读组合——不调用档案库的任何写方法，档案文件一字
 * 不动（有测试钉住：解析前后文件字节与 has() 状态不变）。
 */
export function resolveBotProfileWithPackageDefaults(
  packages: PackageStore,
  profiles: BotProfileStore,
  botId: string,
): PackageProfileResolution {
  const own = profiles.get(botId);
  const hasOwnProfile = profiles.has(botId);
  const applied: { packageId: string; path: string }[] = [];
  const ignored: { packageId: string; path: string }[] = [];

  // 逐包按落册序收集胜者叶：Map<点路径, {packageId, value}>。
  const winners = new Map<string, { packageId: string; tab: string; leaf: string; value: unknown }>();
  for (const record of packages.list()) {
    if (record.status !== "installed") continue;
    if (!packages.isEnabledForBot(botId, record.id)) continue;
    const fragment = record.profileDefaults;
    if (!fragment) continue;
    for (const [tab, tabValue] of Object.entries(fragment)) {
      /* loop105: own-key check — "constructor"/"__proto__"/"toString"
       * tabs passed the `in` test and crashed on .includes. */
      if (!Object.hasOwn(OPEN_LEAVES, tab)) {
        ignored.push({ packageId: record.id, path: tab });
        continue;
      }
      if (!isRecord(tabValue)) {
        ignored.push({ packageId: record.id, path: tab });
        continue;
      }
      for (const [leaf, value] of Object.entries(tabValue)) {
        const path = `${tab}.${leaf}`;
        if (!(OPEN_LEAVES[tab] as readonly string[]).includes(leaf)) {
          ignored.push({ packageId: record.id, path });
          continue;
        }
        // 已有自有档案时，非可选叶一律以自有档案为准（不记
        // ignored——那是口径内的「被自有值压过」，不是形状问题）。
        if (hasOwnProfile && !(tab === "generation" && OPTIONAL_GENERATION_LEAVES.has(leaf))) {
          continue;
        }
        if (hasOwnProfile && leafOf(own, tab, leaf) !== undefined) continue;
        winners.set(path, { packageId: record.id, tab, leaf, value });
      }
    }
  }

  if (winners.size === 0) {
    return { botId, profile: own, hasOwnProfile, applied, ignored };
  }
  // 胜者叶组装成部分更新形状，经档案面同一道 sanitize 夹紧后叠
  // 在基准档案上（无自有档案时基准＝代码缺省档案）。
  const layer: Record<string, Record<string, unknown>> = {};
  for (const winner of winners.values()) {
    (layer[winner.tab] ??= {})[winner.leaf] = winner.value;
  }
  const base = hasOwnProfile ? own : defaultBotProfile(botId);
  const resolved = sanitizeBotProfile(botId, layer, base);
  for (const winner of winners.values()) {
    const path = `${winner.tab}.${winner.leaf}`;
    if (leafOf(resolved, winner.tab, winner.leaf) !== leafOf(own, winner.tab, winner.leaf)) {
      applied.push({ packageId: winner.packageId, path });
    }
  }
  return { botId, profile: resolved, hasOwnProfile, applied, ignored };
}

/** 请求级推理档位（与 access 层 ReasoningEffort 同值域；本层不
 * import access，值域在此钉死同形）。 */
export type ProfileReasoningEffort = "off" | "light" | "medium" | "high" | "max";

/** 生效档案 → 请求级生成参数（T-84 批四十二，G-04 的映射点）：
 * run 侧消费的唯一映射——generation 四叶中可缺省的三叶直映
 * （temperature→temperature、topP→topP、maxTokens→maxOutputTokens），
 * thinkingBudget 只映字符串档（off/light/medium/high 同名直映，
 * extreme→max、unlimited→max——请求级档位到 max 封顶，两档在此
 * 收敛，明示不冒充可区分）。**数字型 thinkingBudget 没有请求级
 * 表示：不映射**——它是 token 预算语义，硬塞进档位会失真；该叶
 * 仍在生效档案与展示面里如实在场，只是本映射不产出对应参数
 * （批四十二报告明示此缺口，不静默吞）。packageAppliedPaths＝
 * 合成来源账中落在 generation 签的叶路径（供 run 留痕区分「自
 * 有档案设的」与「包默认兜的」）。 */
export interface EffectiveGenerationParams {
  botId: string;
  temperature?: number;
  topP?: number;
  maxOutputTokens?: number;
  reasoningEffort?: ProfileReasoningEffort;
  packageAppliedPaths: string[];
}

const THINKING_BUDGET_EFFORT: Readonly<Record<string, ProfileReasoningEffort>> = {
  off: "off",
  light: "light",
  medium: "medium",
  high: "high",
  extreme: "max",
  unlimited: "max",
};

export function effectiveGenerationParams(
  resolution: PackageProfileResolution,
): EffectiveGenerationParams {
  const generation = resolution.profile.generation;
  const params: EffectiveGenerationParams = {
    botId: resolution.botId,
    packageAppliedPaths: [
      ...new Set(
        resolution.applied
          .map((entry) => entry.path)
          .filter((path) => path.startsWith("generation.")),
      ),
    ],
  };
  /* loop105: only finite, in-range values map to request params;
   * prototype-named budgets ("constructor") must not resolve through
   * the lookup object's prototype chain. */
  if (typeof generation.temperature === "number" && Number.isFinite(generation.temperature)) {
    params.temperature = generation.temperature;
  }
  if (typeof generation.topP === "number" && Number.isFinite(generation.topP)) {
    params.topP = generation.topP;
  }
  if (
    typeof generation.maxTokens === "number" &&
    Number.isFinite(generation.maxTokens) &&
    generation.maxTokens > 0
  ) {
    params.maxOutputTokens = Math.floor(generation.maxTokens);
  }
  if (
    typeof generation.thinkingBudget === "string" &&
    Object.hasOwn(THINKING_BUDGET_EFFORT, generation.thinkingBudget)
  ) {
    params.reasoningEffort = THINKING_BUDGET_EFFORT[generation.thinkingBudget] as ProfileReasoningEffort;
  }
  return params;
}
