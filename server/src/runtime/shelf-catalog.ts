// 货架策展目录（T-84 特色批九，P-马09）：框架出厂精选条目——
// 全部由仓库内既有资产**程序化派生**，不手抄正文、不编造不存
// 在的包（本机下载写盘 EPERM，远程拉取不在本批，见设计 §一）：
//   · skill 条目：随附技能 detective-method 原文（skills/bundled）；
//   · package 条目：批三十七验证过的首个真实包同形组装（成员＝
//     detective-method 原文、注入＝正文规范节逐字摘录）；
//   · mcp 条目：tools/mcp-presets 的出厂预设两条（只引形状，凭据
//     本体永远经保险库 ref 在连接时解析，目录里没有秘密）。
//
// 钉（pin）＝内容摘要，三类各用名册自己的尺，装后可与名册记录
// 逐字对位（设计 §四）：skill 用 skillContentHash、package 用
// packageContentHash、mcp 用预设形状的规范序列化 sha256。摘要在
// 本模块派生时现场计算、不手填——改了上游正文，摘要随动，已装
// 台账随即呈漂移（更新不偷换的读面在 ShelfService）。
//
// 权限声明纪律：skill/package 的声明由框架对真实字节现场派生
// （扫描＋声明解析），verified=true；MCP 没有可验的权限声明
// （深探结构性结论）——只列可证事实（传输/端点/鉴权）＋一条
// verified=false 的能力警示，不许编造能力清单。

import { createHash } from "node:crypto";
import { DETECTIVE_SKILL_MD } from "../skills/bundled.js";
import { declaredPermissions, parseSkillDoc, scanSkill } from "../skills/doc.js";
import { skillContentHash, type SkillFile } from "../skills/store.js";
import {
  packageContentHash,
  validatePackageManifest,
  type PackageManifest,
} from "../packages/manifest.js";
import type { PackageBundle } from "../packages/store.js";
import {
  OFFICIAL_PACK_COMMIT,
  OFFICIAL_PACK_REPO,
  OFFICIAL_PACK_SKILLS,
  officialPackShelfFiles,
  type OfficialPackSkillEntry,
} from "../skills/official-pack.js";
import { MCP_SERVER_PRESETS, type McpServerPreset } from "../tools/mcp-presets.js";
import { stableStringify } from "../tools/validate.js";

export type ShelfKind = "skill" | "package" | "mcp";

/** MCP 连接规格（台账快照与装配缝共用形状）：只含形状，永不含凭据本体。 */
export interface ShelfMcpSpec {
  id: string;
  name: string;
  transport: "http" | "stdio";
  url?: string;
  command?: string;
  args?: readonly string[];
  authType: "none" | "token" | "oauth"; /* loopcont38 */
  /** 保险库 ref（token 鉴权时）：连接时解析，规格里只有 ref 名。 */
  credentialRef?: string;
  /** 字面环境变量（非秘密）；秘密一律走 envRefs（身体 B2）。 */
  env?: Record<string, string>;
  /** 环境变量 ← 保险库 ref：连接时解析注入，规格里只有 ref 名。 */
  envRefs?: Record<string, string>;
  timeoutSec?: number;
  /** 出厂预设来源（策展条目）：连接走 createPresetTransport 原路。 */
  presetId?: string;
}

/** 权限/事实声明一条：verified=false 表示框架无法核验、只是如实标注。 */
export interface ShelfPermissionDecl {
  label: string;
  detail: string;
  verified: boolean;
}

export type ShelfPayload =
  | { kind: "skill"; content: string; files: SkillFile[] }
  | { kind: "package"; bundle: PackageBundle }
  | { kind: "mcp"; spec: ShelfMcpSpec };

export interface ShelfCatalogEntry {
  id: string;
  kind: ShelfKind;
  name: string;
  version: string;
  /** 人读来源（出处文本，进预览与台账）。 */
  source: string;
  summary: string;
  /** 内容摘要（钉）：派生时现场计算，见文件头。 */
  digest: string;
  permissions: ShelfPermissionDecl[];
  payload: ShelfPayload;
}

/** MCP 规格摘要：策展与自备共用同一把尺（设计 §四）。 */
export function mcpSpecDigest(spec: ShelfMcpSpec): string {
  const shape = {
    id: spec.id,
    transport: spec.transport,
    url: spec.url ?? null,
    command: spec.command ?? null,
    args: spec.args ? [...spec.args] : [],
    authType: spec.authType,
    credentialRef: spec.credentialRef ?? null,
    env: spec.env ?? null,
    envRefs: spec.envRefs ?? null,
  };
  const hash = createHash("sha256");
  hash.update("botwork-shelf-mcp/v1\n", "utf8");
  hash.update(stableStringify(shape), "utf8");
  return hash.digest("hex");
}

/** 载荷摘要（钉的复算口）：预览/安装/漂移视图都经此函数，不许各算各的。 */
export function shelfPayloadDigest(payload: ShelfPayload): string {
  if (payload.kind === "skill") {
    return skillContentHash(payload.content, payload.files);
  }
  if (payload.kind === "mcp") {
    return mcpSpecDigest(payload.spec);
  }
  const bundle = payload.bundle;
  const verdict = validatePackageManifest(bundle.manifest);
  if (!verdict.ok) {
    throw new Error(`shelf catalog: package bundle manifest is invalid (${verdict.issues.join("; ")})`);
  }
  const manifest = verdict.manifest;
  const memberHashes = Object.entries(bundle.members).map(([name, member]) => ({
    name,
    contentHash: skillContentHash(member.content, normalizeBundleFiles(member.files)),
  }));
  return packageContentHash({
    manifest,
    memberHashes,
    ...(manifest.injection?.resident && "text" in manifest.injection.resident
      ? { resident: manifest.injection.resident.text }
      : {}),
    ...(manifest.injection?.turn && "text" in manifest.injection.turn
      ? { turn: manifest.injection.turn.text }
      : {}),
  });
}

function normalizeBundleFiles(
  files: readonly { name?: string; content?: string }[] | undefined,
): SkillFile[] {
  return (files ?? []).map((f) => ({
    name: String(f?.name || "file").split(/[\\/]/).pop() || "file",
    content: String(f?.content || ""),
  }));
}

/* ---------------- skill 条目 ---------------- */

function skillPermissions(content: string, files: SkillFile[]): ShelfPermissionDecl[] {
  const parsed = parseSkillDoc(content);
  const perms = declaredPermissions(parsed.fm);
  const scan = scanSkill(content, perms, { files });
  const decls: ShelfPermissionDecl[] = [
    {
      label: "tools",
      detail: perms.tools.length ? perms.tools.join(", ") : "none declared",
      verified: true,
    },
    {
      label: "network",
      detail:
        perms.network === null
          ? "not declared"
          : Array.isArray(perms.network)
            ? perms.network.join(", ")
            : perms.network,
      verified: true,
    },
    { label: "files", detail: perms.files ?? "not declared", verified: true },
    { label: "scan", detail: `static scan level: ${scan.level}`, verified: true },
  ];
  return decls;
}

function detectiveSkillEntry(): ShelfCatalogEntry {
  const payload: ShelfPayload = { kind: "skill", content: DETECTIVE_SKILL_MD, files: [] };
  const parsed = parseSkillDoc(DETECTIVE_SKILL_MD);
  return {
    id: "curated:skill:detective-method",
    kind: "skill",
    name: parsed.name,
    version: "1.0.0",
    source: "src/skills/bundled.ts (in-tree bundled asset, T-34)",
    summary: parsed.description,
    digest: shelfPayloadDigest(payload),
    permissions: skillPermissions(DETECTIVE_SKILL_MD, []),
    payload,
  };
}

/* ---------------- package 条目（批三十七真实包同形） ---------------- */

const DETECTIVE_PACKAGE_ID = "botwork.investigation.detective";
const DETECTIVE_PACKAGE_SOURCE = "src/skills/bundled.ts (in-tree bundled asset)";

function skillSection(heading: string): string {
  const body = DETECTIVE_SKILL_MD.replace(/^---\n[\s\S]*?\n---\n/, "");
  const start = body.indexOf(heading);
  if (start < 0) throw new Error(`shelf catalog: section ${heading} missing from bundled skill`);
  const next = body.indexOf("\n## ", start + heading.length);
  return body.slice(start, next < 0 ? undefined : next).trimEnd();
}

function detectivePackageEntry(): ShelfCatalogEntry {
  const resident = `${skillSection("## 第三步")}\n\n${skillSection("## 红线")}`;
  const turn = skillSection("## 出报告的形状");
  const bundle: PackageBundle = {
    manifest: {
      id: DETECTIVE_PACKAGE_ID,
      name: "Detective Methods",
      version: "1.0.0",
      description:
        "侦查式检索方法论：从单一标识符出发做线索扩展、多源交叉核对与证据链推理；成员为框架随附技能 detective-method 原文，注入为其规范节逐字摘录",
      category: "investigation",
      members: [{ name: "detective-method", version: "1.0.0" }],
      injection: { resident: { text: resident }, turn: { text: turn } },
      config: {
        capabilities: ["tool-calling"],
        profileDefaults: { generation: { temperature: 0.2 } },
      },
      versionFloor: "1.0.0",
      source: DETECTIVE_PACKAGE_SOURCE,
    },
    readme: [
      "# Detective Methods",
      "",
      "框架出厂的侦查式检索方法论领域包：成员技能为框架随附技能",
      "detective-method 原文（src/skills/bundled.ts，T-34），注入文本",
      "为该技能正文规范节的逐字摘录（常驻＝三态分拣＋红线，轮次＝",
      "出报告的形状）。",
      "",
      "## 成员 Members",
      "",
      "- detective-method@1.0.0",
      "",
    ].join("\n"),
    members: { "detective-method": { content: DETECTIVE_SKILL_MD } },
    sourceDetail: DETECTIVE_PACKAGE_SOURCE,
  };
  const payload: ShelfPayload = { kind: "package", bundle };
  const verdict = validatePackageManifest(bundle.manifest);
  if (!verdict.ok) {
    throw new Error(`shelf catalog: detective package manifest invalid (${verdict.issues.join("; ")})`);
  }
  const manifest: PackageManifest = verdict.manifest;
  const permissions: ShelfPermissionDecl[] = [
    { label: "capabilities", detail: manifest.capabilities.join(", ") || "none", verified: true },
    {
      label: "members",
      detail: manifest.members.map((m) => `${m.name}@${m.version}`).join(", "),
      verified: true,
    },
    {
      label: "injection",
      detail: `resident ${resident.length} chars, turn ${turn.length} chars`,
      verified: true,
    },
    ...skillPermissions(DETECTIVE_SKILL_MD, []).map((decl) => ({
      ...decl,
      label: `member ${decl.label}`,
    })),
  ];
  return {
    id: `curated:package:${DETECTIVE_PACKAGE_ID}`,
    kind: "package",
    name: manifest.name,
    version: manifest.version,
    source: DETECTIVE_PACKAGE_SOURCE,
    summary: manifest.description,
    digest: shelfPayloadDigest(payload),
    permissions,
    payload,
  };
}

/* ---------------- mcp 条目（出厂预设） ---------------- */

function mcpEntry(preset: McpServerPreset): ShelfCatalogEntry {
  const spec: ShelfMcpSpec = {
    id: preset.id,
    name: preset.name,
    transport: preset.transport,
    ...(preset.url ? { url: preset.url } : {}),
    ...(preset.command ? { command: preset.command } : {}),
    ...(preset.args ? { args: preset.args } : {}),
    authType: preset.authType,
    ...(preset.credentialRef ? { credentialRef: preset.credentialRef } : {}),
    ...(preset.env ? { env: preset.env } : {}),
    ...(preset.envRefs ? { envRefs: preset.envRefs } : {}),
    ...(preset.timeoutSec !== undefined ? { timeoutSec: preset.timeoutSec } : {}),
    presetId: preset.id,
  };
  const payload: ShelfPayload = { kind: "mcp", spec };
  return {
    id: `curated:mcp:${preset.id}`,
    kind: "mcp",
    name: preset.name,
    version: "1.0.0",
    source: "src/tools/mcp-presets.ts (factory preset)",
    summary:
      preset.transport === "http"
        ? `MCP server over HTTP at ${preset.url ?? ""} (factory preset; tools join the shared registry on install)`
        : `MCP server over stdio (factory preset; tools join the shared registry on install)`,
    digest: shelfPayloadDigest(payload),
    permissions: [
      { label: "transport", detail: preset.transport, verified: true },
      ...(preset.url ? [{ label: "endpoint", detail: preset.url, verified: true }] : []),
      ...(preset.command
        ? [{ label: "command", detail: [preset.command, ...(preset.args ?? [])].join(" "), verified: true }]
        : []),
      {
        label: "auth",
        detail:
          preset.authType === "token"
            ? `token via vault ref "${preset.credentialRef ?? ""}" (the secret itself is resolved at connect time and never stored in the catalog)`
            : preset.authType === "oauth"
              ? `OAuth sign-in required (${preset.guideUrl ?? "official guide"}); not connected until you complete it`
              : "none",
        verified: true,
      },
      ...(preset.env
        ? Object.entries(preset.env).map(([name, value]) => ({
            label: "env",
            detail: `${name}=${value}`,
            verified: true,
          }))
        : []),
      ...(preset.envRefs
        ? Object.entries(preset.envRefs).map(([name, ref]) => ({
            label: "env",
            detail: `${name} via vault ref "${ref}" (the value is resolved at connect time and never stored in the catalog)`,
            verified: true,
          }))
        : []),
      ...(preset.note ? [{ label: "note", detail: preset.note, verified: true }] : []),
      {
        label: "capabilities",
        detail:
          "not pre-declarable: an MCP server's tools are whatever it serves at connect time; every call still passes the framework pipeline (risk class + approvals) and tool-definition changes trigger the existing invalidation chain",
        verified: false,
      },
    ],
    payload,
  };
}

/* ---------------- 官方技能包条目（W2-24 移植） ---------------- */

/**
 * 官方包 14 条：由登记表（src/skills/official-pack.ts）程序化派生，
 * 与 detective 条目同式同管线——摘要现场复算、权限由真实字节派生、
 * payload 文件＝逐字附件＋NOTICE＋评测集。出处文本带仓库/路径/
 * commit/许可证，装后 enableGate 先回风险确认码、不指派（R-OFF-5）。
 */
function officialPackSkillEntry(entry: OfficialPackSkillEntry): ShelfCatalogEntry {
  const files = officialPackShelfFiles(entry);
  const payload: ShelfPayload = { kind: "skill", content: entry.content, files };
  const parsed = parseSkillDoc(entry.content);
  return {
    id: `curated:skill:${entry.name}`,
    kind: "skill",
    name: parsed.name,
    version: "1.0.0",
    source: `${OFFICIAL_PACK_REPO} ${entry.upstreamPath} @ ${OFFICIAL_PACK_COMMIT.slice(0, 12)} (Apache-2.0; adapted in BotWork W2-24, see docs/official-skills.md)`,
    summary: parsed.description,
    digest: shelfPayloadDigest(payload),
    permissions: skillPermissions(entry.content, files),
    payload,
  };
}

/** 策展目录全表（派生一次、进程内恒定）：条目增删只许改本模块。 */
export const SHELF_CATALOG: readonly ShelfCatalogEntry[] = [
  detectiveSkillEntry(),
  detectivePackageEntry(),
  ...MCP_SERVER_PRESETS.map(mcpEntry),
  ...OFFICIAL_PACK_SKILLS.map(officialPackSkillEntry),
];

export function getShelfCatalogEntry(id: string): ShelfCatalogEntry | undefined {
  return SHELF_CATALOG.find((entry) => entry.id === id);
}
