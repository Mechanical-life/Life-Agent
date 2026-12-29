// 框架原生新增目录条目（批 19，模型目录 MF/RA 组）：生成目录
// model-catalog-data.ts 由 SA 源转换而来、禁止手改；框架自己的
// 新增条目（新分组 decision 的样板、新模型家族、HF 钉版条目等）
// 住在本文件，与生成目录拼成 FULL_MODEL_CATALOG 一并过
// validateModelCatalog 严校验（跨集 tag 重复同样会被拒）。
//
// 收录口径（承 SA 条 138 ＋批 19 裁定）：
// - 准入看可拉取性：条目所指 tag/文件在官方库或 HF 仓真实存在；
//   作者/许可证标不清的不收；社区来源与官方出品以 src＋sourceChain
//   分开标注。
// - 数字只取一手页面（Ollama 库页/tags 页、HF API 的 cardData 与
//   tree 实测）；多源冲突按 RA-02 取值序（config/卡面＞官方库页＞
//   发布文）并在文件头留冲突注。价格一律不写（目录无价格字段）。
// - toolGrade 一律不带：该字段是探针实测派生（见 models.ts 与
//   access/execution-form.ts），厂商自标的能力边界不是实测——
//   缺席即 unknown，待探针组评级后再落。厂商自标边界记在本文件头
//   与批报告，不伪装成实测等级（MF-02 对位说明）。
// - cloud 条目本批不收（MF-03/RA-05 裁定「缺省不收」一支）：
//   双判据 schema 与校验已就位（models.ts），但裁定点名的
//   cloud-only 名字（kimi-k3.1-pro、minimax-m3.1-flash、
//   muse-spark-open、deepseek-v4.1-flash、glm-5.3）在存量 206 条
//   中零命中、无存量混入可清；新 cloud 条目的 diskGB/ramGB 无
//   本地含义，硬填即编造数字——待真要收录 cloud 面时另批处理。
//
// 本批数据核实记录（2026-11-13，browser 一手抓取）：
// - LFM3 全家：Ollama 官方库页 Model details 表（许可证四条同为
//   LFM Open License v1.0）＋各 tags 页 Size/Usage 区间钉
//   diskGB/ramGB（区间下限＝q4_K_M 下载体积、上限＝官方 usage）。
//   厂商自标边界（只记于此，不落 toolGrade）：lfm3 官方称约 1GB
//   内存可跑、明示不推荐 agentic coding 与复杂多步推理；lfm3-vl
//   不推荐 coding/多轮对话/复杂推理；lfm3-omni 明示 non-reasoning。
// - d3（vLLM Semantic Router 的决策模型）：Ollama 页明示
//   Apache 2.0、调用形 --ask/--choice、须 Ollama 0.40.9+；体积取
//   tags 页（4b latest 5.6GB），ramGB 取官方 loaded-memory 表
//   （MXFP8、4K 上下文、5.63GB）约数 5.6。
// - Gyro-Coder：HF API 直读 cardData——license_name 为
//   qwen-community-1.0（license 字段记 "other"）。绝不标 Apache：
//   Apache-2.0 是同名 Gyro 格式仓的许可证，RA-04 明令禁外推。
//   钉文件取舍（RA-02 冲突注）：仓内正文称 TQ2_0 为 19.92 GiB，
//   但 tree 实测无后缀 TQ2_0.gguf 为 75,796,732,256 B（70.58
//   GiB），19.93 GiB 的实为 TQ2_0-noPLE.gguf（21,396,471,008 B，
//   与正文「单张 24GB 卡」用例一致）——以 tree 实测为准钉 -noPLE
//   文件。volatileUpstream：该仓 2026-10-29 曾在同文件名下原地
//   替换 v1.2（MF-05 一手实证），fileSha256 随替换可能失效。
// - Jackrong 蒸馏仓：HF API 直读——本仓 Apache-2.0；四节来源链
//   许可证逐节以各仓 cardData 直读坐实（Qwen3.5-9B 与 unsloth
//   重打包同为 Apache-2.0、教师 DeepSeek-V4-Pro 为 MIT）。
//   钉 Q4_K_M 文件（5,780,092,000 B）。评测为厂商 500 题抽样、
//   自标 experimental（benchmark.note 已注）。
// - Ripple GGUF：HF 搜索/API 定位 AtomicChat 量化仓；基座
//   ricursiveAI/Ripple-65B-Preview 的 Apache-2.0 已经 RA 以
//   cardData＋仓内 LICENSE 双坐实，本仓 tags 同标
//   license:apache-2.0。钉 Q4_K_M 文件（38,798,820,576 B＝
//   36.13 GiB）。runtimeMinVersion 出处：新架构 ricursive 须
//   llama.cpp PR #31692 合入后的 b12167 或更新（RA-01）。
//   popularity 取本仓（AtomicChat GGUF 仓）HF downloads
//   100,818；基座仓的 7,667 是另一个仓的读数，不混用（RA-06）。
// - Flint：Ollama 页＋RA 双坐实 Apache 2.0、39.8B MoE（约 2.5B
//   激活）；tags 页 latest/40b 均 23GB。上下文冲突注（RA-02）：
//   发布文称 512K，卡面/config 与 Ollama readme 均为 262,144——
//   取 262,144（schema 无上下文字段，此注只留档）。ramGB 25 为
//   按目录惯例（disk×≈1.1）的规划估值，非厂商实测，待探针校准。
//   popularity 取 HF 面 51,087（RA 组 2026-11-13 记录）。

import { MODEL_CATALOG } from "./model-catalog-data.js";
import type { CatalogModel } from "./models.js";

/** 批 19 新增条目（手维护）：每条数字的出处见文件头核实记录。 */
export const MODEL_CATALOG_ADDITIONS: readonly CatalogModel[] = [
  // —— LFM3 全家（MF-02 样板组，src=ollama 官方库）——
  { tag: "lfm3", cat: "general", name: "LFM3 1.7B", diskGB: 1.1, ramGB: 1.7, src: "ollama", license: "LFM Open License v1.0" },
  { tag: "lfm3-vl", cat: "vision", name: "LFM3-VL 2B", diskGB: 1.5, ramGB: 1.7, src: "ollama", license: "LFM Open License v1.0", vision: true },
  { tag: "lfm3-audio", cat: "general", name: "LFM3-Audio 2B", diskGB: 1.7, ramGB: 2.1, src: "ollama", license: "LFM Open License v1.0" },
  { tag: "lfm3-omni", cat: "vision", name: "LFM3-Omni 2B", diskGB: 2, ramGB: 2.4, src: "ollama", license: "LFM Open License v1.0", vision: true },
  // —— decision 分组样板（MF-01）：只记调用形与输出形态 ——
  {
    tag: "d3:4b",
    cat: "decision",
    name: "D3 4B",
    diskGB: 5.6,
    ramGB: 5.6,
    src: "ollama",
    license: "Apache-2.0",
    vision: true,
    invocation: "--ask \"<question>\" --choice \"<option>\" [--choice \"<option>\" ...] (Ollama CLI/API, requires Ollama 0.40.9+)",
    outputForm: "scores/probabilities over the caller-supplied choices (choice ranking, yes/no, ratings); produces no conversational answer text",
    benchmark: {
      source: "vendor",
      note: "Quality scores are the publisher's Jev Decision Index measured on the original checkpoints, not on the Ollama packaging; evaluation scope as published by the vendor (checked 2026-11-13)",
    },
  },
  // —— HF 钉版条目（MF-04/MF-05/MF-06/RA-01）——
  {
    tag: "hf.co/agentionai/Qwen3.8-Flash-Next-Gyro-Coder-GGUF:TQ2_0-noPLE",
    cat: "code",
    name: "Qwen3.8-Flash-Next Gyro-Coder TQ2_0 (noPLE)",
    diskGB: 19.9,
    ramGB: 22,
    src: "hf",
    license: "qwen-community-1.0",
    srcUrl: "https://huggingface.co/agentionai/Qwen3.8-Flash-Next-Gyro-Coder-GGUF",
    runtimeCompat: "branch-or-dedicated",
    fileSha256: "b6cfcfb0e85c7f714e0e4d9f57253bb9b21b99b794b933f5ed578cc1300cb92e",
    volatileUpstream: true,
    sourceChain: [
      { repo: "Qwen/Qwen3.8-Flash-Next", role: "origin", license: "qwen-community-1.0" },
      { repo: "agentionai/Qwen3.8-Flash-Next-Gyro-Coder-GGUF", role: "quantize", license: "qwen-community-1.0" },
    ],
    popularity: { surface: "hf-downloads", value: 51912, asOf: "2026-11-13" },
  },
  {
    tag: "hf.co/Jackrong/DeepSeek-V4-Pro-Qwen3.5-9B-MTP-GGUF:Q4_K_M",
    cat: "reasoning",
    name: "DeepSeek-V4-Pro Distilled Qwen3.5-9B MTP Q4_K_M",
    diskGB: 5.4,
    ramGB: 5.9,
    src: "hf",
    license: "Apache-2.0",
    srcUrl: "https://huggingface.co/Jackrong/DeepSeek-V4-Pro-Qwen3.5-9B-MTP-GGUF",
    fileSha256: "afa0567da6353443c40b2560c20f52ed743a7a105dedf288fb26be00fb78e176",
    sourceChain: [
      { repo: "Qwen/Qwen3.5-9B", role: "origin", license: "Apache-2.0" },
      { repo: "unsloth/Qwen3.5-9B", role: "repack", license: "Apache-2.0" },
      { repo: "deepseek-ai/DeepSeek-V4-Pro", role: "teacher", license: "MIT" },
      { repo: "Jackrong/DeepSeek-V4-Pro-Qwen3.5-9B-MTP-GGUF", role: "distill", license: "Apache-2.0" },
    ],
    popularity: { surface: "hf-downloads", value: 168074, asOf: "2026-11-13" },
    benchmark: {
      source: "vendor",
      note: "Publisher-reported scores from a 500-question sample; the publisher labels this series experimental (checked 2026-11-13)",
    },
  },
  {
    tag: "hf.co/AtomicChat/Ripple-65B-Preview-GGUF:Q4_K_M",
    cat: "code",
    name: "Ripple 65B Preview Q4_K_M",
    diskGB: 36.1,
    ramGB: 39,
    src: "hf",
    license: "Apache-2.0",
    srcUrl: "https://huggingface.co/AtomicChat/Ripple-65B-Preview-GGUF",
    runtimeCompat: "stock-min-version",
    runtimeMinVersion: "llama.cpp b12167",
    fileSha256: "51de49f0833201d82e624c1273a0316dca6c281616371770213f0c6d277b8652",
    specUnfrozen: true,
    sourceChain: [
      { repo: "ricursiveAI/Ripple-65B-Preview", role: "origin", license: "Apache-2.0" },
      { repo: "AtomicChat/Ripple-65B-Preview-GGUF", role: "quantize", license: "Apache-2.0" },
    ],
    popularity: { surface: "hf-downloads", value: 100818, asOf: "2026-11-13" },
    benchmark: {
      source: "vendor",
      note: "Terminal-Bench 2.1 score 80.52 is publisher-reported with zero independent replication; vendor specs are self-contradictory (1M vs 2M context) (checked 2026-11-13)",
    },
  },
  // —— Ollama 官方库新条目（RA-02 冲突注见文件头）——
  {
    tag: "flint",
    cat: "code",
    name: "Flint 40B MoE",
    diskGB: 23,
    ramGB: 25,
    src: "ollama",
    license: "Apache-2.0",
    popularity: { surface: "hf-downloads", value: 51087, asOf: "2026-11-13" },
    benchmark: {
      source: "vendor",
      note: "Publisher-reported release evaluations (Terminal-Bench 2.1 54.9%, SWE-bench family); sampling scope not stated by the publisher (checked 2026-11-13)",
    },
  },
];

/**
 * 完整目录＝生成目录（206 条）＋框架原生新增：运行时缺省用此目录
 * （runtime.ts），使用前仍过 validateModelCatalog 严校验——拼合本身
 * 不豁免校验，跨集重复 tag 会在校验处被拒。
 */
export const FULL_MODEL_CATALOG: readonly CatalogModel[] = Object.freeze([
  ...MODEL_CATALOG,
  ...MODEL_CATALOG_ADDITIONS,
]);
