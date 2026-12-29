// 领域包清单层（T-84 批二十七，领域包契约 §二的数据面）：包清单
// （package manifest）的形状校验、README 成员清单解析、双登记不变量
// 核对、注入文本保留标记扫描与包内容指纹。本模块是纯函数面——不持
// 状态、不入册；导入五分支与名册在 store.ts。
//
// 纪律（设计 §2.3/§2.4/§2.5 与 §九裁定）：
// - 清单是唯一机器可读入口，未知键一律 fail-closed 响亮报错（与
//   plugins/external-manifest 同纪律），不许静默忽略。
// - 配置面只有两面开给包：面 2 模型能力「只登记需求」（capabilities）
//   与面 4 Bot 档案「出厂默认片段」（profileDefaults）；config 里声明
//   其余任何键＝越面，整包拒收（store 侧 code=config-face-not-open）。
// - 条件化注入 v1 不支持（D-4＝A）：injection 里出现 conditions 字段
//   响亮报错，不许静默降级成无条件注入。
// - versionFloor（§十裁定，批二十九）：包可声明它要求的框架版本
//   下限——只登记进包名册并在启用前提示，不作启用/注入硬闸、不与
//   治理面 versionFloor 旋钮联动。
// - 推广集双登记（§2.4）：推广成员必须同时出现在清单成员表与 README
//   成员清单中，版本串一致；单边多/少即整包拒收、不部分导入。

import { createHash } from "node:crypto";
import { isPlainObject } from "../runtime/is-plain-object.js"; /* D75 */
import { parseSemver } from "../plugins/manifest.js";
import { stableStringify } from "../tools/validate.js";
import { SKILL_FILES_CAP, normalizeSkillFile } from "../skills/doc.js"; /* D161 */
import type { SkillFile } from "../skills/store.js";
import { SLOT_MARKER } from "../kernel/loop/slot-table.js";
import { SUMMARY_MARKER } from "../kernel/loop/condenser.js";
import { arrayOrEmpty, compareStrings, stringOrEmpty } from "../runtime/value-checks.js"; /* D168+D179+D180 */
import { uniqueValues } from "../runtime/unique-values.js"; /* D198 */
import { splitLines } from "../runtime/split-lines.js"; /* D202 */
import { utf8ByteLength } from "../runtime/utf8-byte-length.js"; /* D203 */

/** 包 id：反向域名式（与插件 ID_RE 同口径）。 */
const PACKAGE_ID_RE = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
/** 成员技能名：与 SKILL.md frontmatter 的 name 对照，禁空白与路径符。 */
const MEMBER_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/* loop105: single-line display fields must not carry framing/control
 * characters — the package name is rendered inside the framework
 * injection header, so a newline/bracket name could forge reserved
 * markers ([session-state] etc.) past the injection-text scan. */
const CONTROL_OR_BIDI_RE = /[\u0000-\u001f\u007f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/u;
function isSingleLineText(value: unknown, cap: number): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    value.length <= cap &&
    !CONTROL_OR_BIDI_RE.test(value)
  );
}
/** loop105: profileDefaults is external input stored verbatim — it must
 * be bounded plain JSON data (no cycles/functions/non-finite numbers,
 * no __proto__/constructor/prototype keys at any depth: a prototype-named
 * tab later crashed profile resolution) and is deep-cloned so caller
 * mutation after validation cannot rewrite the accepted manifest. */
function cloneProfileDefaults(raw: unknown): Record<string, unknown> | null {
  let nodes = 0;
  const walk = (value: unknown, depth: number): unknown => {
    if (++nodes > 512 || depth > 8) throw new Error("too large");
    if (value === null || typeof value === "boolean" || typeof value === "string") {
      if (typeof value === "string" && value.length > 4096) throw new Error("too large");
      return value;
    }
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new Error("non-finite");
      return value;
    }
    if (Array.isArray(value)) return value.map((v) => walk(v, depth + 1));
    if (isPlainObject(value)) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        if (k === "__proto__" || k === "constructor" || k === "prototype" || k.length > 128) {
          throw new Error("reserved key");
        }
        out[k] = walk(v, depth + 1);
      }
      return out;
    }
    throw new Error("not plain data");
  };
  try {
    return walk(raw, 0) as Record<string, unknown>;
  } catch {
    return null;
  }
}

const TOP_KEYS = new Set([
  "id",
  "name",
  "version",
  "description",
  "category",
  "members",
  "setup",
  "injection",
  "config",
  "evals",
  "source",
  "versionFloor",
]);
/** config 下开给包的两面（§2.5）：capabilities＝面 2 需求登记；
 * profileDefaults＝面 4 出厂默认片段。其余键一律越面。 */
const CONFIG_KEYS = new Set(["capabilities", "profileDefaults"]);

export interface PackageManifestMemberDecl {
  name: string;
  version: string;
}

export type PackageInjectionSource = { text: string } | { file: string };

/** 校验归一后的包清单（规范形）：config 已拆成 capabilities 与
 * profileDefaults 两字段；injection 仍是声明形（{text}/{file}），
 * 解析成实际文本在 store 的 prepare 阶段做。 */
export interface PackageManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  /** 分类轴标签（§2.2：按任务/攻击面切分的人读归类）。 */
  category: string;
  members: PackageManifestMemberDecl[];
  setup?: string;
  injection?: { resident?: PackageInjectionSource; turn?: PackageInjectionSource };
  /** 面 2：模型能力需求登记（只登记、不生效、不改路由，D-6＝A）。 */
  capabilities: string[];
  /** 面 4：Bot 档案出厂默认片段（存储于包记录；读取兜底归批二十九）。 */
  profileDefaults?: Record<string, unknown>;
  /** §2.7 预留：评测引用只留字段位，不解释、不执行。 */
  evals?: string;
  source?: string;
  /** §十裁定（批二十九）：包声明的框架版本下限（严格 semver）——
   * 只登记＋启用前提示，不作硬闸、不联动治理面旋钮。 */
  versionFloor?: string;
}

export type PackageManifestVerdict =
  | { ok: true; manifest: PackageManifest }
  | { ok: false; code: "manifest-invalid" | "config-face-not-open"; issues: string[] };

/** 包清单 fail-closed 校验：逐项收集问题，任何一项不过整包拒收。 */
export function validatePackageManifest(raw: unknown): PackageManifestVerdict {
  if (!isPlainObject(raw)) {
    return { ok: false, code: "manifest-invalid", issues: ["manifest: must be a JSON object"] };
  }
  const issues: string[] = [];
  const configIssues: string[] = [];
  for (const key of Object.keys(raw)) {
    if (!TOP_KEYS.has(key)) {
      issues.push(`manifest.${key}: unknown key (package manifests are fail-closed; unknown keys are rejected, not ignored)`);
    }
  }
  const id = raw.id;
  if (typeof id !== "string" || id.length > 128 || !PACKAGE_ID_RE.test(id)) {
    issues.push("manifest.id: must be a reverse-domain style id (e.g. \"team.example.notes\")");
  }
  const name = raw.name;
  if (!isSingleLineText(name, 200)) {
    issues.push("manifest.name: must be a non-empty single-line string (<=200 chars, no control/bidi characters — it is rendered inside the framework injection header)");
  }
  const version = raw.version;
  if (typeof version !== "string" || parseSemver(version) === null) {
    issues.push("manifest.version: must be a strict semver \"x.y.z\" string");
  }
  const description = raw.description ?? "";
  if (typeof description !== "string" || description.length > 4000) {
    issues.push("manifest.description: must be a string (<=4000 chars)");
  }
  const category = raw.category;
  if (!isSingleLineText(category, 100)) {
    issues.push("manifest.category: must be a non-empty single-line string (<=100 chars, the classification-axis label)");
  }
  const members: PackageManifestMemberDecl[] = [];
  if (!Array.isArray(raw.members)) {
    issues.push("manifest.members: must be an array of {name, version} declarations");
  } else if (raw.members.length > 128) {
    issues.push("manifest.members: at most 128 member declarations");
  } else {
    const seen = new Set<string>();
    raw.members.forEach((entry, i) => {
      if (!isPlainObject(entry)) {
        issues.push(`manifest.members[${i}]: must be an object {name, version}`);
        return;
      }
      for (const key of Object.keys(entry)) {
        if (key !== "name" && key !== "version") {
          issues.push(`manifest.members[${i}].${key}: unknown key`);
        }
      }
      const mName = entry.name;
      const mVersion = entry.version;
      if (typeof mName !== "string" || !MEMBER_NAME_RE.test(mName)) {
        issues.push(`manifest.members[${i}].name: must be a member skill name (letters/digits/._-, no whitespace)`);
        return;
      }
      if (
        typeof mVersion !== "string" ||
        mVersion.trim() === "" ||
        mVersion.length > 64 ||
        /\s/.test(mVersion) ||
        CONTROL_OR_BIDI_RE.test(mVersion)
      ) {
        issues.push(`manifest.members[${i}].version: must be a non-empty version string (<=64 chars, no whitespace/control characters)`);
        return;
      }
      if (seen.has(mName)) {
        issues.push(`manifest.members[${i}].name: duplicate member "${mName}"`);
        return;
      }
      seen.add(mName);
      members.push({ name: mName, version: mVersion });
    });
  }
  let setup: string | undefined;
  if (raw.setup !== undefined) {
    if (typeof raw.setup !== "string" || !MEMBER_NAME_RE.test(raw.setup)) {
      issues.push("manifest.setup: must name a member skill (member-name shape)");
    } else {
      setup = raw.setup;
    }
  }
  let injection: PackageManifest["injection"];
  if (raw.injection !== undefined) {
    if (!isPlainObject(raw.injection)) {
      issues.push("manifest.injection: must be an object {resident?, turn?}");
    } else {
      injection = {};
      for (const key of Object.keys(raw.injection)) {
        if (key === "conditions") {
          issues.push(
            "manifest.injection.conditions: conditional injection is not supported in v1 (D-4) — declare unconditional text or omit the injection point; conditional fields are reserved in the schema only",
          );
        } else if (key !== "resident" && key !== "turn") {
          issues.push(`manifest.injection.${key}: unknown injection point (only resident/turn exist)`);
        }
      }
      for (const point of ["resident", "turn"] as const) {
        const src = raw.injection[point];
        if (src === undefined) continue;
        if (!isPlainObject(src)) {
          issues.push(`manifest.injection.${point}: must be {text} or {file}`);
          continue;
        }
        const keys = Object.keys(src);
        for (const key of keys) {
          if (key !== "text" && key !== "file") {
            issues.push(`manifest.injection.${point}.${key}: unknown key`);
          }
        }
        const hasText = typeof src.text === "string" && src.text.length <= 20000;
        if (typeof src.text === "string" && src.text.length > 20000) {
          issues.push(`manifest.injection.${point}.text: at most 20000 chars (the per-package enable caps are far lower; this bounds stored bytes)`);
          continue;
        }
        const hasFile =
          typeof src.file === "string" && src.file !== "" && src.file.length <= 512;
        if (hasText === hasFile) {
          issues.push(`manifest.injection.${point}: exactly one of {text} / {file} is required`);
          continue;
        }
        injection[point] = hasText ? { text: src.text as string } : { file: src.file as string };
      }
    }
  }
  let capabilities: string[] = [];
  let profileDefaults: Record<string, unknown> | undefined;
  if (raw.config !== undefined) {
    if (!isPlainObject(raw.config)) {
      issues.push("manifest.config: must be an object");
    } else {
      for (const key of Object.keys(raw.config)) {
        if (!CONFIG_KEYS.has(key)) {
          configIssues.push(
            `manifest.config.${key}: this configuration face is closed to packages (§2.5 — only capabilities and profileDefaults may be declared); the whole package is refused`,
          );
        }
      }
      if (raw.config.capabilities !== undefined) {
        if (
          !Array.isArray(raw.config.capabilities) ||
          raw.config.capabilities.length > 64 ||
          raw.config.capabilities.some(
            (c) => typeof c !== "string" || c.trim() === "" || c.length > 64 || /\s/.test(c) || CONTROL_OR_BIDI_RE.test(c),
          )
        ) {
          issues.push("manifest.config.capabilities: must be an array of at most 64 capability names (<=64 chars, no whitespace/control characters)");
        } else {
          capabilities = uniqueValues(raw.config.capabilities as string[]);
        }
      }
      if (raw.config.profileDefaults !== undefined) {
        const cloned = isPlainObject(raw.config.profileDefaults)
          ? cloneProfileDefaults(raw.config.profileDefaults)
          : null;
        if (cloned === null) {
          issues.push("manifest.config.profileDefaults: must be a bounded plain-JSON object (factory-default profile fragment; no cycles, non-finite numbers, or __proto__/constructor/prototype keys)");
        } else {
          profileDefaults = cloned;
        }
      }
    }
  }
  let evals: string | undefined;
  if (raw.evals !== undefined) {
    if (!isSingleLineText(raw.evals, 512)) {
      issues.push("manifest.evals: must be a non-empty single-line string (<=512 chars, reference slot only)");
    } else {
      evals = raw.evals;
    }
  }
  let source: string | undefined;
  if (raw.source !== undefined) {
    if (typeof raw.source !== "string" || raw.source.length > 2048 || CONTROL_OR_BIDI_RE.test(raw.source)) {
      issues.push("manifest.source: must be a string (<=2048 chars, no control/bidi characters)");
    } else {
      source = raw.source;
    }
  }
  let versionFloor: string | undefined;
  if (raw.versionFloor !== undefined) {
    if (typeof raw.versionFloor !== "string" || parseSemver(raw.versionFloor) === null) {
      issues.push(
        "manifest.versionFloor: must be a strict semver \"x.y.z\" string (the framework version floor this package declares; registered only in v1 — it never gates enablement or injection, §十 ruling)",
      );
    } else {
      versionFloor = raw.versionFloor;
    }
  }
  if (configIssues.length > 0) {
    return { ok: false, code: "config-face-not-open", issues: [...configIssues, ...issues] };
  }
  if (issues.length > 0) {
    return { ok: false, code: "manifest-invalid", issues };
  }
  return {
    ok: true,
    manifest: {
      id: id as string,
      name: name as string,
      version: version as string,
      description: description as string,
      category: category as string,
      members,
      ...(setup !== undefined ? { setup } : {}),
      ...(injection !== undefined ? { injection } : {}),
      capabilities,
      ...(profileDefaults !== undefined ? { profileDefaults } : {}),
      ...(evals !== undefined ? { evals } : {}),
      ...(source !== undefined ? { source } : {}),
      ...(versionFloor !== undefined ? { versionFloor } : {}),
    },
  };
}

/**
 * README 成员清单解析（双登记的人读侧，§2.4）：约定取「成员 / Members」
 * 标题节下的列表行，形如 `- name@version`（反引号可有可无，@version
 * 可缺省——缺省记为空串，与清单版本串比对时自然不一致而响亮报错）。
 * 无此节＝空清单。
 */
export function parseReadmeMembers(readme: string): { name: string; version: string }[] {
  const out: { name: string; version: string }[] = [];
  let inSection = false;
  let fence: string | null = null;
  for (const line of splitLines(stringOrEmpty(readme).slice(0, 200000))) {
    /* loop105: fenced examples are not the member list, and negated
     * headings (Non-members / 已移除成员) do not open the section. */
    const fenceMark = /^\s*(```|~~~)/.exec(line)?.[1];
    if (fenceMark) {
      fence = fence === fenceMark ? null : (fence ?? fenceMark);
      continue;
    }
    if (fence) continue;
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      const text = heading[1] ?? "";
      inSection =
        /成员|\bmembers\b/i.test(text) &&
        !/non[-\s]?members|removed|former|已移除|历史成员|旧成员/i.test(text);
      continue;
    }
    if (!inSection || out.length >= 512) continue;
    const bullet = /^\s*[-*]\s+(.+)$/.exec(line);
    if (!bullet) continue;
    const token = /^`?([A-Za-z0-9][A-Za-z0-9._-]*)`?(?:\s*@\s*`?([A-Za-z0-9][A-Za-z0-9._+~^<>=|*-]*))?/.exec((bullet[1] ?? "").trim());
    if (token && token[1]) out.push({ name: token[1], version: token[2] ?? "" });
  }
  return out;
}

/**
 * 双登记不变量核对（§2.4）：推广集每成员必须同时在①清单成员表与
 * ②README 成员清单中（版本串一致）、且包内真有其内容；README 单边
 * 多出同样违规。返回问题清单（空＝通过）；任一问题整包拒收。
 */
export function checkDualRegistration(
  manifestMembers: readonly { name: string; version: string }[],
  readmeMembers: readonly { name: string; version: string }[],
  bundleMemberNames: ReadonlySet<string>,
): string[] {
  const issues: string[] = [];
  /* loop105: duplicate declarations on either side are a violation —
   * last-wins map building let a conflicting README pair pass. */
  const readmeByName = new Map<string, string>();
  for (const m of readmeMembers) {
    if (readmeByName.has(m.name)) {
      issues.push(`readme: member "${m.name}" is listed more than once in the README member list (§2.4)`);
    } else {
      readmeByName.set(m.name, m.version);
    }
  }
  const manifestNames = new Set<string>();
  for (const m of manifestMembers) {
    if (manifestNames.has(m.name)) {
      issues.push(`members.${m.name}: declared more than once in the manifest member table (§2.4)`);
    }
    manifestNames.add(m.name);
  }
  for (const m of manifestMembers) {
    if (!bundleMemberNames.has(m.name)) {
      issues.push(`members.${m.name}: declared in the manifest member table but no skill content was provided in the bundle`);
    }
    const readmeVersion = readmeByName.get(m.name);
    if (readmeVersion === undefined) {
      issues.push(`members.${m.name}: promoted member missing from the README member list (dual registration, §2.4)`);
    } else if (readmeVersion !== m.version) {
      issues.push(`members.${m.name}: version mismatch — manifest "${m.version}" vs README "${readmeVersion}" (§2.4)`);
    }
  }
  for (const r of readmeMembers) {
    if (!manifestNames.has(r.name)) {
      issues.push(`readme: member "${r.name}" is listed in the README member list but absent from the manifest member table (§2.4)`);
    }
  }
  return issues;
}

/**
 * 框架保留标记（注入内容冒充框架身份的禁区，§2.3 第 6 条）：会话状态
 * 槽标记与上下文摘要标记是运行时自家的结构信号，技能注入块头是技能
 * 面的身份头——包的注入文本命中任一即该部件拒收（store 侧丢弃该部件
 * 并留痕，包本体照常导入）。
 */
export const PACKAGE_RESERVED_MARKERS: readonly string[] = [
  SLOT_MARKER,
  SUMMARY_MARKER,
  "[已启用技能",
  "[Enabled skills",
];

export function findReservedMarker(text: string): string | null {
  if (typeof text !== "string") return null;
  /* loop105: invisible-character splits (zero-width, soft hyphen, bidi,
   * tag chars) and fullwidth/case variants must not slip the scan —
   * same normalization discipline as the loop104 skills scan. */
  const normalized = text
    .normalize("NFKC")
    .replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u{E0000}-\u{E007f}]/gu, "")
    .toLowerCase();
  for (const marker of PACKAGE_RESERVED_MARKERS) {
    if (normalized.includes(marker.normalize("NFKC").toLowerCase())) return marker;
  }
  return null;
}

/**
 * 成员随附文件归一：与 SkillStore.importSkill 的入册归一一字对齐
 * （basename＋数量/单件上限裁剪）——包侧预算的成员 contentHash 必须与
 * 入册后记录上的 contentHash 相等，指纹比对才成立（有测试钉住）。
 */
export function normalizeMemberFiles(
  files: readonly { name?: string; content?: string }[] | undefined,
): SkillFile[] {
  /* loop105: non-array runtime input must not throw here. */
  return (arrayOrEmpty(files)).slice(0, SKILL_FILES_CAP).map(normalizeSkillFile); /* D161 */
}

/**
 * 包内容指纹：规范清单（含配置声明）＋成员 contentHash 清单（按名
 * 排序）＋已接受注入文本的哈希。同版幂等判定与更新三方比对都以它
 * 为准——清单字段、成员内容、注入文本任一变化指纹必变。
 */
export function packageContentHash(input: {
  manifest: PackageManifest;
  memberHashes: readonly { name: string; contentHash: string }[];
  resident?: string;
  turn?: string;
}): string {
  /* loop105 v2: length-prefixed fields — the v1 delimiter framing let
   * one crafted member name reproduce another member list's hash.
   * Restore/import accept the legacy v1 value and upgrade it. */
  const canonical = {
    ...input.manifest,
    injection: { resident: input.resident ?? null, turn: input.turn ?? null },
  };
  const body = stableStringify(canonical);
  const hash = createHash("sha256");
  hash.update(`botwork-package/v2\n${utf8ByteLength(body)}\n`, "utf8");
  hash.update(body, "utf8");
  const sorted = [...input.memberHashes].sort((a, b) => compareStrings(a.name, b.name)); /* D168 */
  for (const m of sorted) {
    hash.update(
      `\nmember ${utf8ByteLength(m.name)} ${utf8ByteLength(m.contentHash)}\n${m.name}${m.contentHash}`,
      "utf8",
    );
  }
  return hash.digest("hex");
}

/** Legacy v1 framing, only to verify/upgrade hashes persisted before
 * loop105 (restore + idempotent re-import). Never mint new v1 hashes. */
export function packageContentHashLegacyV1(input: {
  manifest: PackageManifest;
  memberHashes: readonly { name: string; contentHash: string }[];
  resident?: string;
  turn?: string;
}): string {
  const canonical = {
    ...input.manifest,
    injection: { resident: input.resident ?? null, turn: input.turn ?? null },
  };
  const hash = createHash("sha256");
  hash.update("botwork-package/v1\n", "utf8");
  hash.update(stableStringify(canonical), "utf8");
  const sorted = [...input.memberHashes].sort((a, b) => compareStrings(a.name, b.name)); /* D168 */
  for (const m of sorted) {
    hash.update(`\n\0member\0${m.name}\0${m.contentHash}`, "utf8");
  }
  return hash.digest("hex");
}
