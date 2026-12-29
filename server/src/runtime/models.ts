// 本地模型清单形状、档位与计划（批 11）：把 Starts-Agents 的本地模型
// 目录（SA src/local-models.js，206 条）收敛成本层的运行时口径——
// 清单条目只保留选型必需字段（tag/cat/name/diskGB/ramGB/src/license 与
// 可选 vision/tools/srcUrl），双语简介（blurbZh/blurbEn）是 SA 的展示文案、
// 不带入运行时层（转换规则见 scripts/convert-local-models.mjs，生成
// 数据在 model-catalog-data.ts）。本文件只管三件事：清单严校验、单条
// 模型对一台机器的档位判定、一台机器的分组候选计划；下载/拉取/运行
// 都不在本层。
//
// 档位口径（阈值出处，钉死）：SA 的 fitFor 是在 4GB 机器上实测定版的
// 绝对阈值——ramGB ≤ 2.6 为 smooth、≤ 4.2 为 tight、其上为 over。
// 本层把它机器相对化：以总内存为预算基数，smooth ≤ 0.65 × total、
// tight ≤ 1.05 × total（0.65 = 2.6/4、1.05 = 4.2/4，4GB 机上与 SA
// 口径逐点重合，见测试的 SA 回归断言）。预算口径＝总内存、不扣 OS
// 预留：SA 4G 盒子的实测口径即如此（ramGB 本身是「回答时占用」的
// 经验值，已含运行时开销）；空闲内存只是瞬时量，不作预算基数。
// 运行时水位监控是第二道闸，不在本层职责内（见 guard 设计）。
//
// 批 19 扩展（模型目录 MF/RA 组）：分组加 decision（决策/打分形
// 模型，条目须带 invocation/outputForm 记其调用形与输出形态）；
// 条目可选溯源与运行面字段——runLocation（本地可跑缺省/cloud）、
// runtimeCompat（stock/stock-min-version/branch-or-dedicated 三档）、
// fileSha256（HF 文件级钉版）、sourceChain（有序来源链）、
// popularity（单面热度读数，禁跨面比）、benchmark（厂商/独立来源
// 标注）、specUnfrozen（Preview 规格未冻结）、volatileUpstream
// （上游原地替换史）。cloud 判定双判据（RA-05）：cloudTag（官方
// cloud 标签）与 cloudListed（官方定价页云端名单）两证齐全才许
// runLocation="cloud"，单证、缺证或与 runLocation 矛盾一律拒。
// 框架原生新增条目在 model-catalog-additions.ts，与生成目录拼成
// FULL_MODEL_CATALOG 一并过本文件严校验；生成文件本身仍禁手改。
//
// 批 25（SA 目录漂移再生，归宿 B）：tools 升一等可选布尔字段、镜像
// vision 三态（缺席＝未知、false＝明确不支持）；C（译入 toolGrade）
// 否决——toolGrade 只许探针实测派生（批十九 MF-02）；D（冻结再生）
// 否决——丢掉上游策展。tools 当前无运行时消费点，与 vision 同态
// 先存知识；未来选择器提示／组装期预筛要用时直接读它，不必二次再生。

import type { GpuSnapshot, MachineSnapshot } from "./probe.js";
import { isPlainObject } from "./is-plain-object.js"; /* D75 */
import { isNonEmptyString, isPositiveFinite } from "./value-checks.js"; /* D120 */
import { objectFreeze } from "./object-freeze.js"; /* D220 */
import { newTypeError } from "./type-error.js"; /* D255 */

/** 模型分组（前五组与 SA cat 同口径、顺序即 SA 目录的分组顺序；decision 为批 19 框架原生新增组，SA 源暂无此组）。 */
export const MODEL_CATEGORIES = ["code", "general", "reasoning", "vision", "embed", "decision"] as const;
export type ModelCategory = (typeof MODEL_CATEGORIES)[number];

/** 模型来源（与 SA src 同口径：官方库/HF 社区 GGUF/社区注册表/GitHub 开源项目）。 */
export const MODEL_SOURCES = ["ollama", "hf", "community", "github"] as const;
export type ModelSource = (typeof MODEL_SOURCES)[number];

/**
 * 清单条目（运行时收敛形状）：tag 是拉取标识（唯一键），diskGB 是
 * 下载/落盘体积，ramGB 是回答时的内存占用经验值（档位只看 ramGB）。
 * vision/tools/srcUrl 仅在 SA 源条目带有该字段时出现，缺席即无此信息、
 * 不许以 false/空串充数（SA 有四条 vision:false 的显式标注，转换时原样保留，故 vision 缺席与 false 含义不同；tools 同理：仅 false 出现，缺席＝未知）。
 */
/**
 * 工具调用实测等级（T-31 F4 / D5-1）：与 access 层执行形态
 * （ExecutionForm）同名同义——取值即探针证据派生的执行形态，
 * "unknown"＝尚未过探针组评级。框架目录与 SA 条 138 目录共用
 * 一套等级，不许两处各编。
 */
export type ToolGrade =
  | "tools"
  | "text-protocol"
  | "codeagent"
  | "chat-only"
  | "fim-only"
  | "unknown";

/** 思考深度模板档（P-五14；与请求级 ReasoningEffort 同值域——目录层自有词汇，消费面映射零成本）。 */
export const THINKING_TEMPLATES = ["off", "light", "medium", "high", "max"] as const;
export type ThinkingTemplate = (typeof THINKING_TEMPLATES)[number];

export const TOOL_GRADES: readonly ToolGrade[] = [
  "tools",
  "text-protocol",
  "codeagent",
  "chat-only",
  "fim-only",
  "unknown",
];

/** 运行面（MF-03）：缺席＝"local"（可下载到用户侧本地跑）；"cloud"＝云端专用、无本地包。 */
export type RunLocation = "local" | "cloud";

export const RUN_LOCATIONS: readonly RunLocation[] = ["local", "cloud"];

/**
 * 运行时兼容三档（MF-04/RA-01）：stock＝标准运行时可直接加载；
 * stock-min-version＝标准运行时但有版本下限（runtimeMinVersion
 * 必填）；branch-or-dedicated＝须分支/专用运行时，标准运行时
 * 加载不了——不许把这一档当可跑推荐。
 */
export type RuntimeCompat = "stock" | "stock-min-version" | "branch-or-dedicated";

export const RUNTIME_COMPATS: readonly RuntimeCompat[] = [
  "stock",
  "stock-min-version",
  "branch-or-dedicated",
];

/** 热度读数的面（RA-06）：hf-downloads 是近 30 天下载、ollama-pulls 是累计拉取——不同面的读数禁互比、禁跨面排序。 */
export type PopularitySurface = "hf-downloads" | "ollama-pulls";

export const POPULARITY_SURFACES: readonly PopularitySurface[] = ["hf-downloads", "ollama-pulls"];

/** 单面热度读数：value 只在本面内有意义；asOf 是抓取日（YYYY-MM-DD），读数过期须重抓、不许当现值引用。 */
export interface PopularityReading {
  readonly surface: PopularitySurface;
  readonly value: number;
  readonly asOf: string;
}

/** 评测来源（RA-07）：厂商自报与独立复现必须分开标注，社区与一方首发同规。 */
export type BenchmarkSource = "vendor" | "independent";

export const BENCHMARK_SOURCES: readonly BenchmarkSource[] = ["vendor", "independent"];

/** 评测口径标注：note 必须写明抽样/全量口径与出处要点，不许只挂一个裸分数。 */
export interface BenchmarkClaim {
  readonly source: BenchmarkSource;
  readonly note: string;
}

/** 来源链角色（MF-06 改写：有序链、不限节数）：origin＝原始出处；repack＝重打包；teacher＝蒸馏教师；distill＝蒸馏产出；quantize＝量化产出。 */
export type SourceChainRole = "origin" | "repack" | "teacher" | "distill" | "quantize";

export const SOURCE_CHAIN_ROLES: readonly SourceChainRole[] = [
  "origin",
  "repack",
  "teacher",
  "distill",
  "quantize",
];

/** 来源链一节：仓名/角色/该节自身许可证（许可证只读该仓本身，禁向同名工具/格式仓外推，RA-04；三者缺一即该节标不清，按 SA 条 138 口径整条不收）。 */
export interface SourceChainLink {
  readonly repo: string;
  readonly role: SourceChainRole;
  readonly license: string;
}

export interface CatalogModel {
  readonly tag: string;
  readonly cat: ModelCategory;
  readonly name: string;
  readonly diskGB: number;
  readonly ramGB: number;
  readonly src: ModelSource;
  readonly license: string;
  readonly vision?: boolean;
  /**
   * 家族级公开已知不支持工具调用的展示提示（批 25，SA tools:false
   * 原样搬运）：仅 false 出现、缺席＝未知；绝不译入 toolGrade
   * （toolGrade 只许探针实测派生，批十九 MF-02）；当前框架运行时
   * 无消费点读它做门控——与 vision 同态，先存知识。
   */
  readonly tools?: boolean;
  readonly srcUrl?: string;
  /** 工具调用实测等级；缺省＝未评级（消费方按 unknown 对待）。 */
  readonly toolGrade?: ToolGrade;
  /**
   * 思考深度模板（P-五14）：条目显式给出的推荐思考档；缺席时由
   * thinkingTemplateFor 按 cat/ramGB 派生（仅 reasoning 类有派生
   * 模板）。本层只存/派生模板——run/档案未显式设档时消费方可以
   * 采用，precedence 由消费面定，本层不改 run 先例。
   */
  readonly thinking?: ThinkingTemplate;
  /** 运行面；缺席＝local。="cloud" 时 cloudTag 与 cloudListed 必须同为 true（双判据，RA-05）。 */
  readonly runLocation?: RunLocation;
  /** cloud 双判据之一：官方库条目带 cloud 标签。 */
  readonly cloudTag?: boolean;
  /** cloud 双判据之二：官方定价页的云端模型名单在列。 */
  readonly cloudListed?: boolean;
  /** 运行时兼容档；缺席＝未标注（不等于 stock，只许按未知对待）。 */
  readonly runtimeCompat?: RuntimeCompat;
  /** 版本下限（自由文本，如 "llama.cpp b12167"）；仅 runtimeCompat="stock-min-version" 时出现且必填。 */
  readonly runtimeMinVersion?: string;
  /** HF 文件级 SHA-256（64 位小写十六进制）：钉住 tag 所指那一个文件的 LFS oid，下载后可比对（MF-05）。 */
  readonly fileSha256?: string;
  /** 上游有同名文件原地替换史（MF-05）：true＝该源不稳定，复核周期须缩短、fileSha256 可能随上游替换失效。 */
  readonly volatileUpstream?: boolean;
  /** 有序来源链（MF-06）：从原始出处到本条目所指仓，社区来源与官方出品在链上分节标注。 */
  readonly sourceChain?: readonly SourceChainLink[];
  /** 单面热度读数（RA-06）。 */
  readonly popularity?: PopularityReading;
  /** 评测口径标注（RA-07）。 */
  readonly benchmark?: BenchmarkClaim;
  /** Preview/未冻结规格标记（RA-07）：true＝厂商规格未定版，规格数字只作参考。 */
  readonly specUnfrozen?: boolean;
  /** 决策类调用形（MF-01）：仅 cat="decision" 出现且必填。 */
  readonly invocation?: string;
  /** 决策类输出形态（MF-01）：仅 cat="decision" 出现且必填。 */
  readonly outputForm?: string;
}

/** 条目的全部合法键（校验时未知键拒——简介等未收敛字段混入即坏数据）。 */
const CATALOG_KEYS = [
  "tag",
  "cat",
  "name",
  "diskGB",
  "ramGB",
  "src",
  "license",
  "vision",
  "tools",
  "srcUrl",
  "toolGrade",
  "runLocation",
  "cloudTag",
  "cloudListed",
  "runtimeCompat",
  "runtimeMinVersion",
  "fileSha256",
  "volatileUpstream",
  "sourceChain",
  "popularity",
  "benchmark",
  "specUnfrozen",
  "invocation",
  "outputForm",
  "thinking",
] as const;

/** 必填字段（其余字段均为可选）。 */
const REQUIRED_KEYS = ["tag", "cat", "name", "diskGB", "ramGB", "src", "license"] as const;

/** HF LFS oid 即文件 SHA-256：64 位小写十六进制。 */
const FILE_SHA256_RE = /^[0-9a-f]{64}$/;

/** 热度读数的抓取日格式（YYYY-MM-DD，只校格式不校日历合法性）。 */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** validateModelCatalog 的裁决形状（沿用 policy.ts 的 issues 风格）。 */
export type ModelCatalogVerdict =
  | { ok: true; catalog: readonly CatalogModel[] }
  | { ok: false; issues: string[] };

/**
 * 清单校验内核（纯函数，不抛）：逐条累积 issues，每条问题都点名条目
 * 下标与已知 tag。拒绝面：非数组、条目非普通对象、未知键、缺必填
 * 字段、字段类型不对、tag 重复、diskGB/ramGB 非正有限数、cat/src
 * 枚举外；批 19 字段另有形状与跨字段规则（cloud 双判据、
 * runtimeCompat 与版本下限配对、decision 组 invocation/outputForm
 * 必填、来源链/热度/评测标注的嵌套形状）。通过时返回深冻结的规范
 * 副本（键序固定、与入参脱钩）。
 */
export function checkModelCatalog(data: unknown): ModelCatalogVerdict {
  if (!Array.isArray(data)) {
    return { ok: false, issues: ["model catalog must be an array"] };
  }
  const issues: string[] = [];
  const seenTags = new Map<string, number>();
  const catalog: CatalogModel[] = [];
  data.forEach((entry, index) => {
    const at =
      entry && typeof entry === "object" && !Array.isArray(entry) && isNonEmptyString((entry as Record<string, unknown>).tag)
        ? `catalog[${index}] (tag "${String((entry as Record<string, unknown>).tag)}")`
        : `catalog[${index}]`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      issues.push(`${at} must be a plain object`);
      return;
    }
    const record = entry as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (!(CATALOG_KEYS as readonly string[]).includes(key)) {
        issues.push(`${at}: unknown key "${key}"`);
      }
    }
    for (const key of REQUIRED_KEYS) {
      if (!(key in record)) issues.push(`${at}: missing field "${key}"`);
    }
    if ("tag" in record) {
      if (!isNonEmptyString(record.tag)) {
        issues.push(`${at}: tag must be a non-empty string`);
      } else if (seenTags.has(record.tag)) {
        issues.push(
          `${at}: duplicate tag "${record.tag}" (first seen at catalog[${seenTags.get(record.tag)}])`,
        );
      } else {
        seenTags.set(record.tag, index);
      }
    }
    if ("cat" in record && !(MODEL_CATEGORIES as readonly string[]).includes(record.cat as string)) {
      issues.push(`${at}: cat must be one of ${MODEL_CATEGORIES.join("/")}, got ${String(record.cat)}`);
    }
    if (!isNonEmptyString(record.name) && "name" in record) {
      issues.push(`${at}: name must be a non-empty string`);
    }
    if ("diskGB" in record && !isPositiveFinite(record.diskGB)) {
      issues.push(`${at}: diskGB must be a positive finite number, got ${String(record.diskGB)}`);
    }
    if ("ramGB" in record && !isPositiveFinite(record.ramGB)) {
      issues.push(`${at}: ramGB must be a positive finite number, got ${String(record.ramGB)}`);
    }
    if ("src" in record && !(MODEL_SOURCES as readonly string[]).includes(record.src as string)) {
      issues.push(`${at}: src must be one of ${MODEL_SOURCES.join("/")}, got ${String(record.src)}`);
    }
    if ("license" in record && !isNonEmptyString(record.license)) {
      issues.push(`${at}: license must be a non-empty string`);
    }
    if (record.vision !== undefined && typeof record.vision !== "boolean") {
      issues.push(`${at}: vision must be a boolean when present`);
    }
    if (record.tools !== undefined && typeof record.tools !== "boolean") {
      issues.push(`${at}: tools must be a boolean when present`);
    }
    if (record.srcUrl !== undefined && !isNonEmptyString(record.srcUrl)) {
      issues.push(`${at}: srcUrl must be a non-empty string when present`);
    }
    if (record.toolGrade !== undefined && !(TOOL_GRADES as readonly string[]).includes(record.toolGrade as string)) {
      issues.push(`${at}: toolGrade must be one of ${TOOL_GRADES.join("/")}, got ${String(record.toolGrade)}`);
    }
    if (record.thinking !== undefined && !(THINKING_TEMPLATES as readonly string[]).includes(record.thinking as string)) {
      issues.push(`${at}: thinking must be one of ${THINKING_TEMPLATES.join("/")}, got ${String(record.thinking)}`);
    }
    // —— 批 19：运行面与 cloud 双判据（MF-03/RA-05）——
    if (record.runLocation !== undefined && !(RUN_LOCATIONS as readonly string[]).includes(record.runLocation as string)) {
      issues.push(`${at}: runLocation must be one of ${RUN_LOCATIONS.join("/")}, got ${String(record.runLocation)}`);
    }
    for (const key of ["cloudTag", "cloudListed"] as const) {
      if (record[key] !== undefined && typeof record[key] !== "boolean") {
        issues.push(`${at}: ${key} must be a boolean when present`);
      }
    }
    const cloudEvidence = (record.cloudTag === true ? 1 : 0) + (record.cloudListed === true ? 1 : 0);
    if (cloudEvidence === 1) {
      issues.push(`${at}: cloud marking needs dual evidence (cloudTag and cloudListed both true), got only one`);
    }
    if (record.runLocation === "cloud" && cloudEvidence !== 2) {
      issues.push(`${at}: runLocation "cloud" requires cloudTag and cloudListed both true (dual-criteria, RA-05)`);
    }
    if (record.runLocation !== "cloud" && cloudEvidence === 2) {
      issues.push(`${at}: cloudTag and cloudListed both true but runLocation is not "cloud"`);
    }
    // —— 批 19：运行时兼容三档与版本下限配对（MF-04/RA-01）——
    if (record.runtimeCompat !== undefined && !(RUNTIME_COMPATS as readonly string[]).includes(record.runtimeCompat as string)) {
      issues.push(`${at}: runtimeCompat must be one of ${RUNTIME_COMPATS.join("/")}, got ${String(record.runtimeCompat)}`);
    }
    if (record.runtimeCompat === "stock-min-version" && !isNonEmptyString(record.runtimeMinVersion)) {
      issues.push(`${at}: runtimeMinVersion is required when runtimeCompat is "stock-min-version"`);
    }
    if (record.runtimeCompat !== "stock-min-version" && record.runtimeMinVersion !== undefined) {
      issues.push(`${at}: runtimeMinVersion is only allowed when runtimeCompat is "stock-min-version"`);
    }
    // —— 批 19：文件级钉版与上游稳定性（MF-05）——
    if (record.fileSha256 !== undefined && (typeof record.fileSha256 !== "string" || !FILE_SHA256_RE.test(record.fileSha256))) {
      issues.push(`${at}: fileSha256 must be a 64-char lowercase hex SHA-256 when present`);
    }
    if (record.volatileUpstream !== undefined && typeof record.volatileUpstream !== "boolean") {
      issues.push(`${at}: volatileUpstream must be a boolean when present`);
    }
    // —— 批 19：有序来源链（MF-06）——
    if (record.sourceChain !== undefined) {
      if (!Array.isArray(record.sourceChain) || record.sourceChain.length === 0) {
        issues.push(`${at}: sourceChain must be a non-empty array when present`);
      } else {
        record.sourceChain.forEach((rawLink, linkIndex) => {
          const linkAt = `${at}: sourceChain[${linkIndex}]`;
          if (!isPlainObject(rawLink)) {
            issues.push(`${linkAt} must be a plain object`);
            return;
          }
          for (const key of Object.keys(rawLink)) {
            if (!(["repo", "role", "license"] as readonly string[]).includes(key)) {
              issues.push(`${linkAt}: unknown key "${key}"`);
            }
          }
          if (!isNonEmptyString(rawLink.repo)) issues.push(`${linkAt}: repo must be a non-empty string`);
          if (!(SOURCE_CHAIN_ROLES as readonly string[]).includes(rawLink.role as string)) {
            issues.push(`${linkAt}: role must be one of ${SOURCE_CHAIN_ROLES.join("/")}, got ${String(rawLink.role)}`);
          }
          if (!isNonEmptyString(rawLink.license)) issues.push(`${linkAt}: license must be a non-empty string`);
        });
      }
    }
    // —— 批 19：单面热度读数（RA-06）——
    if (record.popularity !== undefined) {
      if (!isPlainObject(record.popularity)) {
        issues.push(`${at}: popularity must be a plain object when present`);
      } else {
        const popularity = record.popularity;
        for (const key of Object.keys(popularity)) {
          if (!(["surface", "value", "asOf"] as readonly string[]).includes(key)) {
            issues.push(`${at}: popularity: unknown key "${key}"`);
          }
        }
        if (!(POPULARITY_SURFACES as readonly string[]).includes(popularity.surface as string)) {
          issues.push(`${at}: popularity.surface must be one of ${POPULARITY_SURFACES.join("/")}, got ${String(popularity.surface)}`);
        }
        if (typeof popularity.value !== "number" || !Number.isInteger(popularity.value) || popularity.value < 0) {
          issues.push(`${at}: popularity.value must be a non-negative integer`);
        }
        if (typeof popularity.asOf !== "string" || !DATE_RE.test(popularity.asOf)) {
          issues.push(`${at}: popularity.asOf must be a YYYY-MM-DD date string`);
        }
      }
    }
    // —— 批 19：评测口径标注（RA-07）——
    if (record.benchmark !== undefined) {
      if (!isPlainObject(record.benchmark)) {
        issues.push(`${at}: benchmark must be a plain object when present`);
      } else {
        const benchmark = record.benchmark;
        for (const key of Object.keys(benchmark)) {
          if (!(["source", "note"] as readonly string[]).includes(key)) {
            issues.push(`${at}: benchmark: unknown key "${key}"`);
          }
        }
        if (!(BENCHMARK_SOURCES as readonly string[]).includes(benchmark.source as string)) {
          issues.push(`${at}: benchmark.source must be one of ${BENCHMARK_SOURCES.join("/")}, got ${String(benchmark.source)}`);
        }
        if (!isNonEmptyString(benchmark.note)) issues.push(`${at}: benchmark.note must be a non-empty string`);
      }
    }
    if (record.specUnfrozen !== undefined && typeof record.specUnfrozen !== "boolean") {
      issues.push(`${at}: specUnfrozen must be a boolean when present`);
    }
    // —— 批 19：决策类调用形/输出形态（MF-01）：decision 组必填、他组禁带 ——
    for (const key of ["invocation", "outputForm"] as const) {
      if (record[key] !== undefined && !isNonEmptyString(record[key])) {
        issues.push(`${at}: ${key} must be a non-empty string when present`);
      }
    }
    if (record.cat === "decision") {
      if (record.invocation === undefined) issues.push(`${at}: invocation is required for cat "decision"`);
      if (record.outputForm === undefined) issues.push(`${at}: outputForm is required for cat "decision"`);
    } else if ("cat" in record) {
      if (record.invocation !== undefined) issues.push(`${at}: invocation is only allowed for cat "decision"`);
      if (record.outputForm !== undefined) issues.push(`${at}: outputForm is only allowed for cat "decision"`);
    }
    // 规范副本逐条构造、与校验同行：只要整体有任何一条 issues，
    // 副本就不会被采用（checkModelCatalog 只在零 issues 时返回它）。
    {
      const normalized: {
        tag: string;
        cat: ModelCategory;
        name: string;
        diskGB: number;
        ramGB: number;
        src: ModelSource;
        license: string;
        vision?: boolean;
        tools?: boolean;
        srcUrl?: string;
        toolGrade?: ToolGrade;
        runLocation?: RunLocation;
        cloudTag?: boolean;
        cloudListed?: boolean;
        runtimeCompat?: RuntimeCompat;
        runtimeMinVersion?: string;
        fileSha256?: string;
        volatileUpstream?: boolean;
        sourceChain?: readonly SourceChainLink[];
        popularity?: PopularityReading;
        benchmark?: BenchmarkClaim;
        specUnfrozen?: boolean;
        invocation?: string;
        outputForm?: string;
      } = {
        tag: record.tag as string,
        cat: record.cat as ModelCategory,
        name: record.name as string,
        diskGB: record.diskGB as number,
        ramGB: record.ramGB as number,
        src: record.src as ModelSource,
        license: record.license as string,
      };
      if (record.vision !== undefined) normalized.vision = record.vision as boolean;
      if (record.tools !== undefined) normalized.tools = record.tools as boolean;
      if (record.srcUrl !== undefined) normalized.srcUrl = record.srcUrl as string;
      if (record.toolGrade !== undefined) normalized.toolGrade = record.toolGrade as ToolGrade;
      if (record.runLocation !== undefined) normalized.runLocation = record.runLocation as RunLocation;
      if (record.cloudTag !== undefined) normalized.cloudTag = record.cloudTag as boolean;
      if (record.cloudListed !== undefined) normalized.cloudListed = record.cloudListed as boolean;
      if (record.runtimeCompat !== undefined) normalized.runtimeCompat = record.runtimeCompat as RuntimeCompat;
      if (record.runtimeMinVersion !== undefined) normalized.runtimeMinVersion = record.runtimeMinVersion as string;
      if (record.fileSha256 !== undefined) normalized.fileSha256 = record.fileSha256 as string;
      if (record.volatileUpstream !== undefined) normalized.volatileUpstream = record.volatileUpstream as boolean;
      if (record.sourceChain !== undefined) {
        normalized.sourceChain = objectFreeze(
          (record.sourceChain as SourceChainLink[]).map((link) =>
            objectFreeze({ repo: link.repo, role: link.role, license: link.license }),
          ),
        );
      }
      if (record.popularity !== undefined) {
        const popularity = record.popularity as PopularityReading;
        normalized.popularity = objectFreeze({
          surface: popularity.surface,
          value: popularity.value,
          asOf: popularity.asOf,
        });
      }
      if (record.benchmark !== undefined) {
        const benchmark = record.benchmark as BenchmarkClaim;
        normalized.benchmark = objectFreeze({ source: benchmark.source, note: benchmark.note });
      }
      if (record.specUnfrozen !== undefined) normalized.specUnfrozen = record.specUnfrozen as boolean;
      if (record.invocation !== undefined) normalized.invocation = record.invocation as string;
      if (record.outputForm !== undefined) normalized.outputForm = record.outputForm as string;
      catalog.push(objectFreeze(normalized));
    }
  });
  if (issues.length) return { ok: false, issues };
  return { ok: true, catalog: objectFreeze(catalog) };
}

/**
 * 清单严校验（fail-closed）：通过返回深冻结的规范副本；不过抛
 * TypeError，消息逐条列明条目与原因（issues 以 "; " 拼接）。
 * 生成数据与外部清单都只许经此入口进运行时，不许裸用。
 */
export function validateModelCatalog(data: unknown): readonly CatalogModel[] {
  const verdict = checkModelCatalog(data);
  if (!verdict.ok) {
    throw newTypeError(`validateModelCatalog: invalid model catalog: ${verdict.issues.join("; ")}`);
  }
  return verdict.catalog;
}

/** 档位：smooth＝宽裕可跑；tight＝能跑但余量薄；over＝超出本机预算、不进计划。 */
export type FitTier = "smooth" | "tight" | "over";

/** SA 实测原点：fitFor 定版机器的总内存（GB）。 */
export const SA_REFERENCE_TOTAL_RAM_GB = 4;
/** SA 实测原点：4GB 机上的 smooth 上界（ramGB）。 */
export const SA_SMOOTH_RAM_GB = 2.6;
/** SA 实测原点：4GB 机上的 tight 上界（ramGB）。 */
export const SA_TIGHT_RAM_GB = 4.2;
/** smooth 上界占总内存的比例（= 2.6 / 4，机器相对化推广，见文件头）。 */
export const FIT_SMOOTH_RAM_FRACTION = SA_SMOOTH_RAM_GB / SA_REFERENCE_TOTAL_RAM_GB;
/** tight 上界占总内存的比例（= 4.2 / 4；> 1 是有意的：tight 档允许贴着总内存跑、靠 swap/水位闸兜底，与 SA 在 4GB 机上 4.2 的实测一致）。 */
export const FIT_TIGHT_RAM_FRACTION = SA_TIGHT_RAM_GB / SA_REFERENCE_TOTAL_RAM_GB;

/**
 * 单条模型对一台机器的档位（纯函数）：ramGB 对预算的相对量——
 * ramGB ≤ 0.65×预算 为 smooth、≤ 1.05×预算 为 tight、其上为 over
 * （边界含等号，与 SA fitFor 的 ≤ 口径一致）。
 * 判档口径（P-五13 起）：预算有两路——系统内存（v1 唯一口径）与
 * 实测显存（快照 gpu 为 detected 时）。模型能整载入显存即可由 GPU
 * 承载，故取两路较优者：显存大时不因系统内存小误杀，显存小时 RAM
 * 路照旧成立——结果永不比纯 RAM 口径更差；gpu unknown/缺席时与
 * v1 逐字一致。入参坏（ramGB/totalRamGB 非正有限数）抛 TypeError，
 * 不许蒙混出档位。
 */
export function fitTier(
  model: Pick<CatalogModel, "ramGB">,
  snapshot: Pick<MachineSnapshot, "totalRamGB"> & { gpu?: GpuSnapshot },
): FitTier {
  if (!model || !isPositiveFinite(model.ramGB)) {
    throw newTypeError(
      `fitTier: model.ramGB must be a positive finite number, got ${String(model?.ramGB)}`,
    );
  }
  if (!snapshot || !isPositiveFinite(snapshot.totalRamGB)) {
    throw newTypeError(
      `fitTier: snapshot.totalRamGB must be a positive finite number, got ${String(snapshot?.totalRamGB)}`,
    );
  }
  const tierFor = (budgetGB: number): FitTier =>
    model.ramGB <= FIT_SMOOTH_RAM_FRACTION * budgetGB
      ? "smooth"
      : model.ramGB <= FIT_TIGHT_RAM_FRACTION * budgetGB
        ? "tight"
        : "over";
  const ramTier = tierFor(snapshot.totalRamGB);
  const gpu = snapshot.gpu;
  if (!gpu || gpu.kind !== "detected" || !isPositiveFinite(gpu.vramGB)) return ramTier;
  const vramTier = tierFor(gpu.vramGB);
  const rank: Record<FitTier, number> = { smooth: 0, tight: 1, over: 2 };
  return rank[vramTier] < rank[ramTier] ? vramTier : ramTier;
}

/**
 * 思考深度模板（P-五14，纯函数）：条目显式 thinking 优先；缺席时
 * 仅 reasoning 类按体积派生——ramGB < 3 为 light（小模型封顶，防
 * 思考烧光预算）、< 12 为 medium、其余 high；非 reasoning 类无模
 * 板（null）。阈值是目录层策展口径，可经显式字段逐条覆盖；目录
 * 数据由转换脚本生成，本派生使模板不必逐条落数据即可用。
 */
export function thinkingTemplateFor(
  model: Pick<CatalogModel, "cat" | "ramGB" | "thinking">,
): ThinkingTemplate | null {
  if (model.thinking !== undefined) return model.thinking;
  if (model.cat !== "reasoning") return null;
  if (model.ramGB < 3) return "light";
  if (model.ramGB < 12) return "medium";
  return "high";
}

/** 计划里的一条候选：模型本体＋它在本机的档位（over 已被剔除，只会是 smooth/tight）。 */
export interface PlannedModel {
  readonly model: CatalogModel;
  readonly tier: Exclude<FitTier, "over">;
}

/** 一个分组的计划：候选序见 planLocalModels；全组 over（或组内无条目）时 candidates 为空且 needsFallback 为 true。 */
export interface CategoryPlan {
  readonly cat: ModelCategory;
  readonly candidates: readonly PlannedModel[];
  /** 该组在本机无任何可跑候选、调用方须走回落（云端/更小量化/提示换机）的标记。 */
  readonly needsFallback: boolean;
  /** 候选序首位（即 bestFor 的结果）；无候选为 null。 */
  readonly best: PlannedModel | null;
}

/** 一台机器的完整本地模型计划（纯数据＋bestFor 取数口）。 */
export interface LocalModelPlan {
  /** 计划所依据的机器快照（原样携带，档位口径可复核）。 */
  readonly snapshot: MachineSnapshot;
  /** 按分组取计划（六组恒全，缺组的目录也给出空组＋needsFallback）。 */
  readonly groups: Readonly<Record<ModelCategory, CategoryPlan>>;
  /** 六组计划的定序列表（顺序同 MODEL_CATEGORIES）。 */
  readonly categories: readonly CategoryPlan[];
  /** 某组的首选候选；该组 needsFallback 时返回 null。 */
  bestFor(cat: ModelCategory): PlannedModel | null;
}

/**
 * 生成计划（纯函数、无副作用，不改入参目录的顺序）：先把目录过一遍
 * 严校验（坏目录不许产出计划），再逐组——剔除 over、余下先 smooth
 * 后 tight（tight 排 smooth 之后）、同档内按 ramGB 降序（大的优先
 * ＝能力优先）、ramGB 相同按 tag 升序定序（保证同输入恒同输出）。
 * 六组恒全：目录里没有的组与全组 over 的组同样给出空 candidates
 * ＋ needsFallback=true，两者在计划形状上不作区别（对调用方而言
 * 都是「本机本组没得选、须回落」）。
 * runLocation="cloud" 的条目在分组前先剔除（MF-03）：本地计划只含
 * 本地可跑条目，cloud 条目即使 ramGB 塞得下也不许混入候选。
 */
export function planLocalModels(
  catalog: readonly CatalogModel[],
  snapshot: MachineSnapshot,
): LocalModelPlan {
  const validCatalog = validateModelCatalog(catalog);
  if (!snapshot || !isPositiveFinite(snapshot.totalRamGB)) {
    throw newTypeError(
      `planLocalModels: snapshot.totalRamGB must be a positive finite number, got ${String(snapshot?.totalRamGB)}`,
    );
  }
  const tierRank: Record<Exclude<FitTier, "over">, number> = { smooth: 0, tight: 1 };
  const groups = {} as Record<ModelCategory, CategoryPlan>;
  const categories: CategoryPlan[] = [];
  for (const cat of MODEL_CATEGORIES) {
    const candidates: PlannedModel[] = [];
    for (const model of validCatalog) {
      if (model.cat !== cat) continue;
      if (model.runLocation === "cloud") continue;
      const tier = fitTier(model, snapshot);
      if (tier === "over") continue;
      candidates.push(objectFreeze({ model, tier }));
    }
    candidates.sort(
      (a, b) =>
        tierRank[a.tier] - tierRank[b.tier] ||
        b.model.ramGB - a.model.ramGB ||
        a.model.tag.localeCompare(b.model.tag),
    );
    const frozenCandidates = objectFreeze(candidates);
    const plan: CategoryPlan = objectFreeze({
      cat,
      candidates: frozenCandidates,
      needsFallback: frozenCandidates.length === 0,
      best: frozenCandidates[0] ?? null,
    });
    groups[cat] = plan;
    categories.push(plan);
  }
  const frozenGroups = objectFreeze(groups);
  const frozenCategories = objectFreeze(categories);
  return objectFreeze({
    snapshot,
    groups: frozenGroups,
    categories: frozenCategories,
    bestFor(cat: ModelCategory): PlannedModel | null {
      if (!(MODEL_CATEGORIES as readonly string[]).includes(cat)) {
        throw newTypeError(
          `planLocalModels.bestFor: cat must be one of ${MODEL_CATEGORIES.join("/")}, got ${String(cat)}`,
        );
      }
      return frozenGroups[cat].best;
    },
  });
}
