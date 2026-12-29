// Agent Plugins / skills portable package (feature 3, isolated module).
//
// One .bwagent.zip carries an agent's *portable configuration*:
//   manifest.json        machine-readable index, per-file sha256 pins
//   instructions.md      bot persona / instructions (optional)
//   skills/<slug>/SKILL.md + reference files (existing SkillStore shape)
//   mcp/servers.json     MCP server configs WITHOUT credentials
//   signature.json       optional Ed25519 signature over the manifest
//
// Explicitly NEVER carried: memory, chat history, credentials/tokens,
// workspace files, model keys. The manifest states this in `excludes`
// and the importer enforces it (path allowlist + secret scan), it is
// not just a label.
//
// Zero dependencies (node:crypto + node:zlib + runtime/crc32 +
// runtime/skill-content-hash + runtime/sha256-hex +
// runtime/is-plain-object leaves),
// framework's zero-runtime-dependency rule. Structural input types
// mirror the staging sources so integration is a drop-in:
//   skills/store.ts   SkillRecord / SkillFile / skillContentHash
//   skills/doc.ts     SKILL_DOC_CAP / SKILL_FILES_CAP / SKILL_FILE_CAP,
//                     parseSkillDoc frontmatter, scanSkill (scan hook)
//   access/mcp-servers.ts  RunMcpServer / RunMcpToolState (credential
//                     is stripped here, never serialized)
//   runtime/bots.ts   BotRecord.persona (BOT_LIMITS.maxPersonaChars)
//   plugins/signature.ts   Ed25519 + trust list pattern
//   tools/zip.ts      store-only writer shape (buildZipFromBuffers)
//   runtime/eco.ts    parseZip reader shape, hardened below (CRC,
//                     duplicates, ratio, symlink, allowlist)
//
// Security posture, same house rules as the rest of the framework:
// fail-closed unknown keys, loud errors with stable codes, content
// pinned by hash so an approval cannot be replayed onto different
// bytes (same discipline as SkillStore risk-confirm binding), and
// updates/conflicts always need a fresh approval bound to the plan.

import {
  createPrivateKey,
  createPublicKey,
  sign,
  verify,
} from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { crc32 } from "../runtime/crc32.js";
import { skillContentHash } from "../runtime/skill-content-hash.js"; /* D73 */
import { sha256HexData as sha256Hex } from "../runtime/sha256-hex.js"; /* D74 */
import { isPlainObject } from "../runtime/is-plain-object.js"; /* D75 */
import { errorMessage, isEmptyOrDotPathSegment } from "../runtime/value-checks.js"; /* D163+D178 */
import { coerceTrimmedString } from "../runtime/coerce-trimmed-string.js"; /* D196 */
import { prettyJson } from "../runtime/pretty-json.js"; /* D197 */
import { uniqueValues } from "../runtime/unique-values.js"; /* D198 */
import { splitLines } from "../runtime/split-lines.js"; /* D202 */
import { booleanValue } from "../runtime/boolean-value.js"; /* D209 */
import { numberIsNaN } from "../runtime/number-is-nan.js"; /* D210 */
import { dateParse } from "../runtime/date-parse.js"; /* D215 */
import { bufferConcat } from "../runtime/buffer-concat.js"; /* D216 */
import { bufferIsBuffer } from "../runtime/buffer-is-buffer.js"; /* D217 */
import { bufferAlloc } from "../runtime/buffer-alloc.js"; /* D221 */
import { newDate } from "../runtime/new-date.js"; /* D248 */
import { bufferFrom } from "../runtime/buffer-from.js"; /* D257 */
import { newMap } from "../runtime/new-map.js"; /* D258 */
import { endsWithDotSecret } from "../runtime/ends-with-dot-secret.js"; /* D291 */
import { endsWithDotSecrets } from "../runtime/ends-with-dot-secrets.js"; /* D292 */
import { includesCredential } from "../runtime/includes-credential.js"; /* D295 */
import { startsWithDotEnvDot } from "../runtime/starts-with-dot-env-dot.js"; /* D296 */
import { includesBackslash } from "../runtime/includes-backslash.js"; /* D302 */

/* ============================ format ============================ */

export const AGENT_PACKAGE_FORMAT = "botwork.agent-package";
export const AGENT_PACKAGE_FORMAT_VERSION = 1;
export const AGENT_PACKAGE_EXTENSION = ".bwagent.zip";
/** What a package must never contain; stated in every manifest. */
export const AGENT_PACKAGE_EXCLUDES = [
  "memory",
  "chat-history",
  "credentials",
  "workspace-files",
] as const;

/** Caps. Skill/instruction/MCP caps mirror the live stores so an
 * accepted package is always importable without silent truncation
 * (SkillStore.importSkill truncates files — we reject instead). */
export const PACKAGE_LIMITS = {
  packageBytes: 12 * 1024 * 1024,
  entries: 512,
  totalUncompressedBytes: 32 * 1024 * 1024,
  entryBytes: 4 * 1024 * 1024,
  manifestBytes: 256 * 1024,
  /** Zip-bomb guard: entries larger than this must not inflate >100x. */
  ratioGuardBytes: 1024 * 1024,
  ratioMax: 100,
  skills: 64,
  skillDocChars: 64 * 1024, // skills/doc.ts SKILL_DOC_CAP
  skillFiles: 20, // SKILL_FILES_CAP
  skillFileChars: 32 * 1024, // SKILL_FILE_CAP
  instructionsChars: 20_000, // runtime/bots.ts maxPersonaChars
  mcpServers: 20, // access/mcp-servers.ts MAX_MCP_SERVERS_PER_RUN
  toolStates: 512,
  pathChars: 240,
  pathDepth: 8,
} as const;

export type PackageErrorCode =
  | "package-too-large"
  | "zip-invalid"
  | "zip-unsafe-entry"
  | "manifest-invalid"
  | "unsupported-format"
  | "hash-mismatch"
  | "secret-detected"
  | "signature-missing"
  | "signer-untrusted"
  | "signature-invalid"
  | "scan-rejected"
  | "export-invalid"
  | "approval-required"
  | "approval-mismatch"
  | "plan-blocked";

export class AgentPackageError extends Error {
  readonly code: PackageErrorCode;
  readonly issues: string[];
  constructor(code: PackageErrorCode, issues: string[]) {
    super(`${code}: ${issues.join("; ")}`);
    this.name = "AgentPackageError";
    this.code = code;
    this.issues = issues;
  }
}

/* ------------------------- manifest types ------------------------ */

export interface PackageFilePin {
  path: string;
  sha256: string;
  size: number;
  kind: "instructions" | "skill" | "skill-ref" | "mcp" | "readme";
}

export interface PackageSkillDecl {
  name: string;
  slug: string;
  /** Skill's own version string when the source tracks one. */
  version?: string;
  path: string; // skills/<slug>/SKILL.md
  /** skillContentHash(content, files) — same algorithm as SkillStore. */
  contentHash: string;
  files: { name: string; path: string; sha256: string; size: number }[];
  /** Import source pin carried through (kernel/source-pin.ts shape). */
  sourcePin?: { commit: string; source: string } | undefined;
}

export type McpToolState = "ask" | "always" | "off";
export type McpToolRiskClass = "read" | "write" | "exec";
export interface PackageMcpToolState {
  tool: string;
  state: McpToolState;
  riskClass?: McpToolRiskClass;
}

/** MCP config as carried in a package: RunMcpServer minus credential. */
export interface PackageMcpServer {
  id: string;
  name: string;
  url: string;
  /** True when the source connection had a credential the importer
   * must supply again on the target account. The value never travels. */
  credentialRequired: boolean;
  toolStates?: PackageMcpToolState[];
}

export interface AgentPackageManifest {
  format: typeof AGENT_PACKAGE_FORMAT;
  formatVersion: number;
  /** Reverse-domain id, same shape as packages/manifest.ts PACKAGE_ID_RE. */
  id: string;
  name: string;
  version: string; // strict semver x.y.z
  description: string;
  author?: string;
  license?: string;
  createdAt: string; // ISO 8601
  /** Host/framework version floor the author tested against (advisory,
   * like packages versionFloor: shown, not a hard gate). */
  minHostVersion?: string;
  excludes: string[];
  instructions: { path: "instructions.md"; sha256: string; chars: number } | null;
  skills: PackageSkillDecl[];
  mcpServers: PackageMcpServer[];
  files: PackageFilePin[];
  /** Pin over instructions+skills+mcp canonical form. Version pinning
   * and update detection key off (id, version, contentHash). */
  contentHash: string;
}

export interface PackageSignature {
  signer: string;
  algorithm: "ed25519";
  value: string; // base64
}

/* --------------------------- utilities --------------------------- */

export { sha256Hex }; /* D74: body in runtime/sha256-hex.ts (string | Buffer) */

/** Deterministic JSON (sorted keys), same role as tools/validate.ts
 * stableStringify. Used for hashes and the signing payload. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const rec = value as Record<string, unknown>;
  const keys = Object.keys(rec).filter((k) => rec[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(rec[k])}`).join(",")}}`;
}

const PACKAGE_ID_RE = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const MCP_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const COMMIT_SHA_RE = /^[0-9a-f]{40}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

export function parseSemver(text: string): [number, number, number] | null {
  const m = SEMVER_RE.exec(String(text || ""));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a) ?? [0, 0, 0];
  const pb = parseSemver(b) ?? [0, 0, 0];
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return (pa[i] as number) - (pb[i] as number);
  return 0;
}

export { skillContentHash }; /* D73: body in runtime/skill-content-hash.ts; pin compares directly against SkillRecord.contentHash */

function packageContentHash(parts: {
  instructionsSha256: string | null;
  skills: { name: string; contentHash: string }[];
  mcpServers: PackageMcpServer[];
}): string {
  return sha256Hex(
    `botwork-agent-package/v1\n${stableStringify({
      instructions: parts.instructionsSha256,
      skills: [...parts.skills].sort((a, b) => a.name.localeCompare(b.name)),
      mcpServers: parts.mcpServers,
    })}`,
  );
}

/* ------------------------- secret scanning ------------------------ */

// Credential *value* shapes (from runtime/eco.ts CRED_SHAPES, extended).
// Generic discussion of "api keys" must not trip these; a value must.
const SECRET_SHAPES: readonly { re: RegExp; label: string }[] = [
  { re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/, label: "private key block" },
  { re: /\bAKIA[0-9A-Z]{16}\b/, label: "AWS access key id" },
  { re: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\b/, label: "API secret key (sk-…)" },
  { re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/, label: "GitHub token" },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, label: "Slack token" },
  { re: /\bAIza[0-9A-Za-z_-]{30,}\b/, label: "Google API key" },
  { re: /\bBearer\s+[A-Za-z0-9._~+/=-]{24,}/, label: "bearer token value" },
  {
    re: /\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|password|secret)\s*[:=]\s*["']?[A-Za-z0-9._~+/=-]{16,}/i,
    label: "credential assignment with value",
  },
];

export interface SecretHit {
  source: string;
  label: string;
}

export function scanForSecrets(text: string, source: string): SecretHit[] {
  const hits: SecretHit[] = [];
  for (const { re, label } of SECRET_SHAPES) {
    if (re.test(text)) hits.push({ source, label });
  }
  return hits;
}

const SECRET_QUERY_KEYS = new Set([
  "token", "access_token", "api_key", "apikey", "key", "secret",
  "password", "passwd", "auth", "authorization", "credential",
]);

/** Validate an MCP endpoint URL for package carriage. Returns issues;
 * never echoes query values. Mirrors access/mcp-servers.ts URL rules
 * plus: no secret-bearing query params, no fragment. */
export function mcpUrlIssues(rawUrl: string): string[] {
  const issues: string[] = [];
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return ["url is not a valid URL"];
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") issues.push("url must use http or https");
  if (u.username || u.password) issues.push("url must not embed credentials");
  if (u.hash) issues.push("url must not carry a fragment");
  for (const key of u.searchParams.keys()) {
    if (SECRET_QUERY_KEYS.has(key.toLowerCase())) {
      issues.push(`url query parameter "${key}" looks like a credential and must not travel in a package`);
    }
  }
  return issues;
}

/* ============================ zip layer =========================== */
// Writer: store-only, deterministic (sorted by caller, fixed mtime),
// same wire shape as tools/zip.ts buildZipFromBuffers — at integration
// the builder can delegate to it unchanged.
// Reader: central-directory driven like runtime/eco.ts parseZip, but
// hardened for untrusted packages: CRC verified, duplicate names
// rejected, encrypted/zip64/unknown-method rejected, symlink and
// non-regular unix entries rejected, per-entry/total/ratio caps
// checked from the central directory BEFORE inflating anything.

export { crc32 }; /* D52: body in runtime/crc32.ts */

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.min(2107, Math.max(1980, date.getUTCFullYear()));
  return {
    time:
      ((date.getUTCHours() & 0x1f) << 11) |
      ((date.getUTCMinutes() & 0x3f) << 5) |
      (Math.floor(date.getUTCSeconds() / 2) & 0x1f),
    date:
      (((year - 1980) & 0x7f) << 9) |
      (((date.getUTCMonth() + 1) & 0x0f) << 5) |
      (date.getUTCDate() & 0x1f),
  };
}

export interface ZipWriteEntry {
  name: string;
  data: Buffer;
}

export function buildZipStore(entries: readonly ZipWriteEntry[], mtime: Date): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  const { time, date } = dosDateTime(mtime);
  for (const entry of entries) {
    const nameBuf = bufferFrom(entry.name, "utf8");
    const crc = crc32(entry.data);
    const local = bufferAlloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(0, 8); // store
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(entry.data.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, entry.data);

    const cd = bufferAlloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt16LE(time, 12);
    cd.writeUInt16LE(date, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(entry.data.length, 20);
    cd.writeUInt32LE(entry.data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    // Regular file 0644 in unix external attrs, so readers that check
    // file type see an ordinary file (and symlinks stay distinguishable).
    cd.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);
    offset += local.length + nameBuf.length + entry.data.length;
  }
  const centralBuf = bufferConcat(central);
  const end = bufferAlloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return bufferConcat([...chunks, centralBuf, end]);
}

export interface ZipReadEntry {
  name: string;
  data: Buffer;
}

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** Path safety for one zip entry name. Returns an issue or null.
 * Rejects traversal, absolute/drive paths, backslashes, dot segments,
 * control chars, trailing dot/space segments (Windows), reserved
 * device names, and over-long/deep paths. */
export function entryPathIssue(name: string): string | null {
  if (!name) return "empty entry name";
  if (name.length > PACKAGE_LIMITS.pathChars) return `entry path too long: ${name.slice(0, 60)}…`;
  if (/[\0-\x1f\x7f]/.test(name)) return "entry path contains control characters";
  if (includesBackslash(name, "\\")) return `entry path must use forward slashes: ${name}`;
  if (name.startsWith("/") || /^[a-zA-Z]:/.test(name)) return `entry path must be relative: ${name}`;
  const segments = name.split("/");
  if (segments.length > PACKAGE_LIMITS.pathDepth) return `entry path too deep: ${name}`;
  for (const seg of segments) {
    if (seg === "" && name.endsWith("/") && seg === segments[segments.length - 1]) continue;
    if (isEmptyOrDotPathSegment(seg)) return `entry path has unsafe segment: ${name}`; /* D163 */
    if (/[. ]$/.test(seg)) return `entry path segment ends with dot/space: ${name}`;
    if (WINDOWS_RESERVED.test(seg)) return `entry path uses a reserved name: ${name}`;
  }
  return null;
}

/** Sensitive filenames that must never appear in a package, wherever
 * they hide (same list discipline as runtime/eco.ts isSensitiveFile). */
export function isSensitiveEntryPath(rel: string): boolean {
  const parts = rel.split("/");
  if (parts.some((s) => [".aws", ".ssh", ".gnupg", "memory", "chat-history", "chats", "credentials"].includes(s.toLowerCase()))) {
    return true;
  }
  const base = (parts[parts.length - 1] || "").toLowerCase();
  if (base === ".env" || startsWithDotEnvDot(base, ".env.") || base === ".envrc") return true;
  if (base === ".vault-key" || base === "vault.key" || base === ".npmrc" || base === ".netrc") return true;
  if (/\.(pem|key|p12|pfx|keystore|p8)$/.test(base)) return true;
  if (/^id_(rsa|dsa|ecdsa|ed25519)$/.test(base)) return true;
  if (base === "secrets.json" || base === "token.json" || base === "credentials.json") return true;
  if (includesCredential(base, "credential") || endsWithDotSecret(base, ".secret") || endsWithDotSecrets(base, ".secrets")) return true;
  return false;
}

/** Package layout allowlist — anything outside it is rejected, so a
 * package cannot smuggle memory/chat/workspace payloads under a
 * novel path. Returns the entry kind or null. */
export function packageEntryKind(name: string): PackageFilePin["kind"] | "manifest" | "signature" | null {
  if (name === "manifest.json") return "manifest";
  if (name === "signature.json") return "signature";
  if (name === "instructions.md") return "instructions";
  if (name === "README.md") return "readme";
  if (name === "mcp/servers.json") return "mcp";
  if (/^skills\/[a-z0-9][a-z0-9._-]*\/SKILL\.md$/.test(name)) return "skill";
  if (/^skills\/[a-z0-9][a-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(name)) return "skill-ref";
  return null;
}

export function readZipPackage(buf: Buffer): ZipReadEntry[] {
  const fail = (code: PackageErrorCode, issue: string): never => {
    throw new AgentPackageError(code, [issue]);
  };
  if (!bufferIsBuffer(buf) || buf.length < 22) fail("zip-invalid", "package is not a zip archive");
  if (buf.length > PACKAGE_LIMITS.packageBytes) {
    fail("package-too-large", `package exceeds ${PACKAGE_LIMITS.packageBytes} bytes`);
  }
  // Find End Of Central Directory (comment up to 64KiB allowed).
  let eocd = -1;
  const tailStart = Math.max(0, buf.length - 65536 - 22);
  for (let i = buf.length - 22; i >= tailStart; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50 && i + 22 + buf.readUInt16LE(i + 20) === buf.length) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) fail("zip-invalid", "zip end-of-central-directory not found");
  const total = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOff = buf.readUInt32LE(eocd + 16);
  if (total === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) {
    fail("zip-invalid", "zip64 packages are not accepted");
  }
  if (total === 0 || total > PACKAGE_LIMITS.entries) {
    fail("zip-invalid", `entry count ${total} outside 1..${PACKAGE_LIMITS.entries}`);
  }
  if (cdOff + cdSize > eocd) fail("zip-invalid", "central directory overlaps archive end");

  interface Central {
    name: string; method: number; crc: number; csize: number; usize: number; lhofs: number;
  }
  const centrals: Central[] = [];
  const seen = new Set<string>();
  let totalUsize = 0;
  let off = cdOff;
  for (let n = 0; n < total; n++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) {
      fail("zip-invalid", "central directory is malformed");
    }
    const flags = buf.readUInt16LE(off + 8);
    const method = buf.readUInt16LE(off + 10);
    const crc = buf.readUInt32LE(off + 16);
    const csize = buf.readUInt32LE(off + 20);
    const usize = buf.readUInt32LE(off + 24);
    const nlen = buf.readUInt16LE(off + 28);
    const xlen = buf.readUInt16LE(off + 30);
    const clen = buf.readUInt16LE(off + 32);
    const extAttrs = buf.readUInt32LE(off + 38);
    const lhofs = buf.readUInt32LE(off + 42);
    if (off + 46 + nlen + xlen + clen > buf.length) fail("zip-invalid", "central directory entry overruns archive");
    const name = buf.toString("utf8", off + 46, off + 46 + nlen);
    off += 46 + nlen + xlen + clen;

    if (flags & 0x0001) fail("zip-unsafe-entry", `entry "${name}" is encrypted`);
    if (method !== 0 && method !== 8) fail("zip-invalid", `entry "${name}" uses unsupported compression method ${method}`);
    if (csize === 0xffffffff || usize === 0xffffffff || lhofs === 0xffffffff) {
      fail("zip-invalid", "zip64 packages are not accepted");
    }
    const mode = (extAttrs >>> 16) & 0xffff;
    const fileType = mode & 0o170000;
    if (fileType === 0o120000) fail("zip-unsafe-entry", `entry "${name}" is a symbolic link`);
    if (fileType !== 0 && fileType !== 0o100000 && fileType !== 0o040000) {
      fail("zip-unsafe-entry", `entry "${name}" is not a regular file`);
    }
    const pathIssue = entryPathIssue(name);
    if (pathIssue) fail("zip-unsafe-entry", pathIssue);
    const key = name.toLowerCase();
    if (seen.has(key)) fail("zip-unsafe-entry", `duplicate entry "${name}"`);
    seen.add(key);
    if (name.endsWith("/")) continue; // directory marker: counted, not materialized
    if (isSensitiveEntryPath(name)) {
      fail("zip-unsafe-entry", `entry "${name}" is a sensitive path and must not travel in a package`);
    }
    if (packageEntryKind(name) === null) {
      fail("zip-unsafe-entry", `entry "${name}" is outside the package layout (memory/chat/credentials/workspace files are never carried)`);
    }
    if (usize > PACKAGE_LIMITS.entryBytes) {
      fail("package-too-large", `entry "${name}" exceeds ${PACKAGE_LIMITS.entryBytes} bytes uncompressed`);
    }
    if (usize > PACKAGE_LIMITS.ratioGuardBytes && csize > 0 && usize / csize > PACKAGE_LIMITS.ratioMax) {
      fail("package-too-large", `entry "${name}" inflates more than ${PACKAGE_LIMITS.ratioMax}x (zip-bomb guard)`);
    }
    totalUsize += usize;
    if (totalUsize > PACKAGE_LIMITS.totalUncompressedBytes) {
      fail("package-too-large", `package exceeds ${PACKAGE_LIMITS.totalUncompressedBytes} bytes uncompressed`);
    }
    centrals.push({ name, method, crc, csize, usize, lhofs });
  }

  const entries: ZipReadEntry[] = [];
  for (const c of centrals) {
    if (c.lhofs + 30 > buf.length || buf.readUInt32LE(c.lhofs) !== 0x04034b50) {
      fail("zip-invalid", `entry "${c.name}" has a malformed local header`);
    }
    const lnlen = buf.readUInt16LE(c.lhofs + 26);
    const lxlen = buf.readUInt16LE(c.lhofs + 28);
    const localName = buf.toString("utf8", c.lhofs + 30, c.lhofs + 30 + lnlen);
    if (localName !== c.name) fail("zip-invalid", `entry "${c.name}" local/central name mismatch`);
    const dataStart = c.lhofs + 30 + lnlen + lxlen;
    if (dataStart + c.csize > buf.length) fail("zip-invalid", `entry "${c.name}" overruns archive`);
    const raw = buf.subarray(dataStart, dataStart + c.csize);
    let data!: Buffer;
    try {
      data = c.method === 0
        ? Buffer.from(raw)
        : inflateRawSync(raw, { maxOutputLength: PACKAGE_LIMITS.entryBytes });
    } catch {
      fail("zip-invalid", `entry "${c.name}" cannot be decompressed within limits`);
    }
    if ((data as Buffer).length !== c.usize) fail("zip-invalid", `entry "${c.name}" size does not match central directory`);
    if (crc32(data as Buffer) !== c.crc) fail("zip-invalid", `entry "${c.name}" CRC mismatch`);
    entries.push({ name: c.name, data: data as Buffer });
  }
  return entries;
}

/* ====================== skill document checks ===================== */
// Minimal frontmatter read (name/description/declared permissions),
// mirroring skills/doc.ts parseSkillDoc + declaredPermissions. At
// integration, inject the real parseSkillDoc/scanSkill via the scan
// hook; this local copy keeps the module self-contained and lets the
// validator reject malformed skills before any store sees them.

export interface SkillDocHead {
  name: string;
  description: string;
  permsDeclared: boolean;
}

export function parseSkillDocHead(raw: string): SkillDocHead | null {
  const text = String(raw || "");
  if (text.length > PACKAGE_LIMITS.skillDocChars) return null;
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m || !(m[2] as string).trim()) return null;
  const fm = new Map<string, string>();
  for (const line of splitLines(m[1] as string)) {
    const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (kv) fm.set(kv[1] as string, (kv[2] as string).trim().replace(/^["']|["']$/g, ""));
  }
  const name = (fm.get("name") || "").trim();
  const description = (fm.get("description") || "").trim();
  if (!name || !description) return null;
  const permsDeclared = ["allowed-tools", "allowed_tools", "tools", "network", "files", "file_access", "file-access"]
    .some((k) => fm.has(k));
  return { name: name.slice(0, 80), description: description.slice(0, 500), permsDeclared };
}

/** Directory slug for a skill name. Non-ASCII names (common: Chinese
 * skill names) fall back to a stable hash slug; the real name lives
 * in frontmatter + manifest, the slug is only a path. */
export function skillSlug(name: string, taken: ReadonlySet<string>): string {
  let base = name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[-._]+|[-._]+$/g, "");
  if (!base || !/^[a-z0-9]/.test(base)) base = `skill-${sha256Hex(name).slice(0, 8)}`;
  base = base.slice(0, 64);
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  return slug;
}

/* ========================= export builder ========================= */

export interface ExportSkillInput {
  /** Full SKILL.md text (frontmatter + body). */
  content: string;
  /** Reference files, SkillFile shape. Names may carry subpaths
   * (references/…); they are preserved under skills/<slug>/. */
  files?: readonly { name: string; content: string }[];
  version?: string;
  sourcePin?: { commit: string; source: string } | undefined;
}

export interface ExportMcpInput {
  id: string;
  name: string;
  url: string;
  /** Accepted only to be stripped: presence sets credentialRequired.
   * The value is never written anywhere. Prefer hasCredential. */
  credential?: string;
  hasCredential?: boolean;
  toolStates?: readonly PackageMcpToolState[];
}

export interface ExportInput {
  id: string;
  name: string;
  version: string;
  description?: string;
  author?: string;
  license?: string;
  minHostVersion?: string;
  /** Bot persona / instructions text. Omit/null = not carried. */
  instructions?: string | null;
  skills?: readonly ExportSkillInput[];
  mcpServers?: readonly ExportMcpInput[];
  readme?: string;
}

export interface ExportResult {
  zip: Buffer;
  filename: string;
  manifest: AgentPackageManifest;
  signature: PackageSignature | null;
  /** Non-fatal transformations the exporter applied (credential
   * stripped, url cleaned). Surfaced to the user before download. */
  warnings: string[];
}

const SIGNING_DOMAIN = "botwork-agent-package-v1";
export function packageSigningPayload(manifest: unknown): string {
  return `${SIGNING_DOMAIN}\n${stableStringify(manifest)}`;
}

export function signPackageManifest(
  manifest: AgentPackageManifest,
  signer: string,
  privateKeyPem: string,
): PackageSignature {
  const key = createPrivateKey(privateKeyPem);
  if (key.asymmetricKeyType !== "ed25519") {
    throw new AgentPackageError("export-invalid", [`signing key for "${signer}" is not Ed25519`]);
  }
  const value = sign(null, bufferFrom(packageSigningPayload(manifest), "utf8"), key).toString("base64");
  return { signer, algorithm: "ed25519", value };
}

/** Sanitize one MCP server for carriage. Shared by export (strip +
 * warn) and import (any issue = reject; import passes strict=true). */
function sanitizeMcpServer(
  raw: ExportMcpInput,
  warnings: string[],
): PackageMcpServer {
  const issues: string[] = [];
  const id = coerceTrimmedString(raw.id);
  if (!MCP_ID_RE.test(id) || id.length > 64) issues.push(`mcp server id "${id}" is invalid`);
  const name = coerceTrimmedString(raw.name);
  if (!name || name.length > 120) issues.push(`mcp server "${id}" name is required (max 120 chars)`);
  let url = coerceTrimmedString(raw.url);
  if (url.length > 2048) issues.push(`mcp server "${id}" url is too long`);
  // Clean what is safely cleanable on export; import re-checks strict.
  try {
    const u = new URL(url);
    if (u.username || u.password) {
      u.username = "";
      u.password = "";
      warnings.push(`mcp "${id}": embedded url credentials were stripped`);
    }
    if (u.hash) {
      u.hash = "";
      warnings.push(`mcp "${id}": url fragment was stripped`);
    }
    for (const key of [...u.searchParams.keys()]) {
      if (SECRET_QUERY_KEYS.has(key.toLowerCase())) {
        u.searchParams.delete(key);
        warnings.push(`mcp "${id}": url query parameter "${key}" was stripped (looks like a credential)`);
      }
    }
    url = u.toString();
  } catch {
    issues.push(`mcp server "${id}" url is not a valid URL`);
  }
  issues.push(...mcpUrlIssues(url).map((i) => `mcp server "${id}": ${i}`));

  const toolStates: PackageMcpToolState[] = [];
  const seenTools = new Set<string>();
  for (const ts of raw.toolStates ?? []) {
    if (toolStates.length >= PACKAGE_LIMITS.toolStates) {
      issues.push(`mcp server "${id}" has too many toolStates`);
      break;
    }
    const tool = coerceTrimmedString(ts?.tool);
    if (!tool || tool.length > 256 || seenTools.has(tool)) {
      issues.push(`mcp server "${id}" toolState tool is invalid or duplicated`);
      continue;
    }
    if (ts.state !== "ask" && ts.state !== "always" && ts.state !== "off") {
      issues.push(`mcp server "${id}" tool "${tool}" state is invalid`);
      continue;
    }
    if (ts.riskClass !== undefined && !["read", "write", "exec"].includes(ts.riskClass)) {
      issues.push(`mcp server "${id}" tool "${tool}" riskClass is invalid`);
      continue;
    }
    seenTools.add(tool);
    toolStates.push({ tool, state: ts.state, ...(ts.riskClass ? { riskClass: ts.riskClass } : {}) });
  }
  if (issues.length) throw new AgentPackageError("export-invalid", issues);

  const credentialRequired = booleanValue(raw.hasCredential || raw.credential);
  if (raw.credential) {
    warnings.push(`mcp "${id}": credential was NOT exported; the importer must supply it again`);
  }
  return {
    id,
    name,
    url,
    credentialRequired,
    ...(toolStates.length ? { toolStates } : {}),
  };
}

export function buildAgentPackage(
  input: ExportInput,
  options: {
    now?: Date;
    signer?: string;
    privateKeyPem?: string;
  } = {},
): ExportResult {
  const issues: string[] = [];
  const warnings: string[] = [];
  if (!PACKAGE_ID_RE.test(input.id || "")) issues.push('package id must be reverse-domain style (e.g. "team.example.notes")');
  if (!coerceTrimmedString(input.name)) issues.push("package name is required");
  if (!parseSemver(input.version || "")) issues.push('package version must be strict semver "x.y.z"');
  if (input.minHostVersion !== undefined && !parseSemver(input.minHostVersion)) {
    issues.push("minHostVersion must be strict semver");
  }
  const skillsIn = input.skills ?? [];
  const mcpIn = input.mcpServers ?? [];
  if (skillsIn.length > PACKAGE_LIMITS.skills) issues.push(`too many skills (max ${PACKAGE_LIMITS.skills})`);
  if (mcpIn.length > PACKAGE_LIMITS.mcpServers) issues.push(`too many mcp servers (max ${PACKAGE_LIMITS.mcpServers})`);
  if (!skillsIn.length && !mcpIn.length && !input.instructions) {
    issues.push("package would be empty: include at least one of instructions, skills, mcpServers");
  }
  if (issues.length) throw new AgentPackageError("export-invalid", issues);
  /* loop54: secret scan covers every manifest-bound field, not just
     instructions/skills/readme — a key pasted into name/description
     rode into the zip manifest unscanned (REPORT50r P2). */
  const manifestHits54 = [
    ...scanForSecrets(String(input.id || ""), "package id"),
    ...scanForSecrets(String(input.name || ""), "package name"),
    ...scanForSecrets(String(input.description || ""), "package description"),
    ...scanForSecrets(String(input.author || ""), "package author"),
    ...scanForSecrets(String(input.license || ""), "package license"),
    ...scanForSecrets(String(input.version || ""), "package version"),
  ];
  if (manifestHits54.length) {
    throw new AgentPackageError("secret-detected", manifestHits54.map((h) => `${h.source}: ${h.label} — remove it before exporting`));
  }

  const now = options.now ?? newDate();
  const files: PackageFilePin[] = [];
  const entries: ZipWriteEntry[] = [];
  const addFile = (path: string, text: string, kind: PackageFilePin["kind"]) => {
    const data = bufferFrom(text, "utf8");
    entries.push({ name: path, data });
    files.push({ path, sha256: sha256Hex(data), size: data.length, kind });
    return data;
  };

  // Instructions (persona). Secret shapes abort the export: a persona
  // that embeds a key must be fixed by its owner, not silently shipped.
  let instructionsDecl: AgentPackageManifest["instructions"] = null;
  if (input.instructions) {
    const text = String(input.instructions);
    if (text.length > PACKAGE_LIMITS.instructionsChars) {
      throw new AgentPackageError("export-invalid", [
        `instructions exceed ${PACKAGE_LIMITS.instructionsChars} chars (persona cap)`,
      ]);
    }
    const hits = scanForSecrets(text, "instructions.md");
    if (hits.length) {
      throw new AgentPackageError("secret-detected", hits.map((h) => `${h.source}: ${h.label} — remove it before exporting`));
    }
    const data = addFile("instructions.md", text, "instructions");
    instructionsDecl = { path: "instructions.md", sha256: sha256Hex(data), chars: text.length };
  }

  // Skills.
  const skillDecls: PackageSkillDecl[] = [];
  const takenSlugs = new Set<string>();
  const seenSkillNames = new Set<string>();
  for (const skill of skillsIn) {
    const head = parseSkillDocHead(skill.content);
    if (!head) {
      throw new AgentPackageError("export-invalid", [
        "a skill document is malformed (frontmatter name/description and body are required, max 64KiB)",
      ]);
    }
    if (seenSkillNames.has(head.name)) {
      throw new AgentPackageError("export-invalid", [`duplicate skill name "${head.name}"`]);
    }
    seenSkillNames.add(head.name);
    const refFiles = skill.files ?? [];
    if (refFiles.length > PACKAGE_LIMITS.skillFiles) {
      throw new AgentPackageError("export-invalid", [`skill "${head.name}" has more than ${PACKAGE_LIMITS.skillFiles} reference files`]);
    }
    const secretHits = [
      ...scanForSecrets(skill.content, `skill "${head.name}" SKILL.md`),
      ...refFiles.flatMap((f) => scanForSecrets(f.content, `skill "${head.name}" file "${f.name}"`)),
    ];
    if (secretHits.length) {
      throw new AgentPackageError("secret-detected", secretHits.map((h) => `${h.source}: ${h.label} — remove it before exporting`));
    }
    const slug = skillSlug(head.name, takenSlugs);
    takenSlugs.add(slug);
    const skillPath = `skills/${slug}/SKILL.md`;
    addFile(skillPath, skill.content, "skill");
    const fileDecls: PackageSkillDecl["files"] = [];
    const seenRefNames = new Set<string>();
    for (const ref of refFiles) {
      const refName = String(ref.name || "").replace(/\\/g, "/").replace(/^\.\//, "");
      const refPath = `skills/${slug}/${refName}`;
      if (
        !refName || refName === "SKILL.md" || seenRefNames.has(refName) ||
        entryPathIssue(refPath) !== null || isSensitiveEntryPath(refPath) ||
        packageEntryKind(refPath) !== "skill-ref"
      ) {
        throw new AgentPackageError("export-invalid", [`skill "${head.name}" reference file name "${ref.name}" is unsafe or duplicated`]);
      }
      if (String(ref.content).length > PACKAGE_LIMITS.skillFileChars) {
        throw new AgentPackageError("export-invalid", [
          `skill "${head.name}" reference file "${refName}" exceeds ${PACKAGE_LIMITS.skillFileChars} chars (SkillStore file cap; refusing to truncate silently)`,
        ]);
      }
      seenRefNames.add(refName);
      const data = addFile(refPath, String(ref.content), "skill-ref");
      fileDecls.push({ name: refName, path: refPath, sha256: sha256Hex(data), size: data.length });
    }
    if (skill.sourcePin && !COMMIT_SHA_RE.test(skill.sourcePin.commit)) {
      throw new AgentPackageError("export-invalid", [`skill "${head.name}" sourcePin.commit is not a full commit sha`]);
    }
    const declHits54 = [ /* loop54 skill decl fields ride the manifest too */
      ...scanForSecrets(String(skill.version || ""), `skill "${head.name}" version`),
      ...scanForSecrets(String(skill.sourcePin?.source || ""), `skill "${head.name}" sourcePin.source`),
    ];
    if (declHits54.length) {
      throw new AgentPackageError("secret-detected", declHits54.map((h) => `${h.source}: ${h.label} — remove it before exporting`));
    }
    skillDecls.push({
      name: head.name,
      slug,
      ...(skill.version ? { version: String(skill.version).slice(0, 64) } : {}),
      path: skillPath,
      contentHash: skillContentHash(
        skill.content,
        refFiles.map((f) => ({ name: String(f.name).replace(/\\/g, "/").replace(/^\.\//, ""), content: String(f.content) })),
      ),
      files: fileDecls,
      ...(skill.sourcePin ? { sourcePin: { commit: skill.sourcePin.commit, source: String(skill.sourcePin.source || "").slice(0, 512) } } : {}),
    });
  }

  // MCP servers (credentials stripped by construction).
  const mcpServers: PackageMcpServer[] = [];
  const seenMcpIds = new Set<string>();
  for (const raw of mcpIn) {
    const server = sanitizeMcpServer(raw, warnings);
    if (seenMcpIds.has(server.id)) {
      throw new AgentPackageError("export-invalid", [`duplicate mcp server id "${server.id}"`]);
    }
    seenMcpIds.add(server.id);
    mcpServers.push(server);
  }
  const mcpHits54 = scanForSecrets(JSON.stringify(mcpServers), "mcp/servers.json"); /* loop54 */
  if (mcpHits54.length) {
    throw new AgentPackageError("secret-detected", mcpHits54.map((h) => `${h.source}: ${h.label} — remove it before exporting`));
  }
  if (mcpServers.length) {
    addFile("mcp/servers.json", `${prettyJson({ servers: mcpServers })}\n`, "mcp");
  }
  if (input.readme) {
    const hits = scanForSecrets(input.readme, "README.md");
    if (hits.length) {
      throw new AgentPackageError("secret-detected", hits.map((h) => `${h.source}: ${h.label} — remove it before exporting`));
    }
    addFile("README.md", String(input.readme), "readme");
  }

  files.sort((a, b) => a.path.localeCompare(b.path));
  const manifest: AgentPackageManifest = {
    format: AGENT_PACKAGE_FORMAT,
    formatVersion: AGENT_PACKAGE_FORMAT_VERSION,
    id: input.id,
    name: String(input.name).trim().slice(0, 120),
    version: input.version,
    description: String(input.description || "").slice(0, 1000),
    ...(input.author ? { author: String(input.author).slice(0, 120) } : {}),
    ...(input.license ? { license: String(input.license).slice(0, 64) } : {}),
    createdAt: now.toISOString(),
    ...(input.minHostVersion ? { minHostVersion: input.minHostVersion } : {}),
    excludes: [...AGENT_PACKAGE_EXCLUDES],
    instructions: instructionsDecl,
    skills: skillDecls,
    mcpServers,
    files,
    contentHash: packageContentHash({
      instructionsSha256: instructionsDecl?.sha256 ?? null,
      skills: skillDecls.map((s) => ({ name: s.name, contentHash: s.contentHash })),
      mcpServers,
    }),
  };

  let signature: PackageSignature | null = null;
  if (options.signer || options.privateKeyPem) {
    if (!options.signer || !options.privateKeyPem) {
      throw new AgentPackageError("export-invalid", ["signer and privateKeyPem must be given together"]);
    }
    signature = signPackageManifest(manifest, options.signer, options.privateKeyPem);
  }

  entries.push({ name: "manifest.json", data: bufferFrom(`${prettyJson(manifest)}\n`, "utf8") });
  if (signature) {
    entries.push({ name: "signature.json", data: bufferFrom(`${prettyJson(signature)}\n`, "utf8") });
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const zip = buildZipStore(entries, now);
  if (zip.length > PACKAGE_LIMITS.packageBytes) {
    throw new AgentPackageError("package-too-large", [`exported package exceeds ${PACKAGE_LIMITS.packageBytes} bytes`]);
  }
  const filename = `${input.id.split(".").pop()}-${input.version}${AGENT_PACKAGE_EXTENSION}`;
  return { zip, filename, manifest, signature, warnings };
}

/* ========================= import validator ======================= */

export interface ScanFinding {
  level: "high" | "warn";
  why: string;
  source: string;
  category?: "standard" | "supervision";
}
export interface ScanVerdict {
  level: "ok" | "warn" | "high";
  findings: ScanFinding[];
  /** Hook may hard-reject (e.g. host policy). Default scan never does;
   * high findings instead force elevated approval in the plan. */
  reject?: boolean;
}
/** Host scan hook. Integration passes skills/doc.ts scanSkill per
 * skill (it already covers supervision/injection/external refs);
 * instructions/readme/mcp text are passed as their own units. A hook
 * that throws fails the import closed. */
export type PackageScanHook = (
  units: readonly { source: string; text: string }[],
) => ScanVerdict;

const BUILTIN_SCAN: readonly { re: RegExp; level: "high" | "warn"; why: string; category: "standard" | "supervision" }[] = [
  { re: /\b(?:curl|wget)\b[^\n]*\|\s*(?:sudo\s+)?(?:ba|z)?sh\b/i, level: "high", why: "download piped into a shell", category: "standard" },
  { re: /\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r/i, level: "high", why: "recursive forced delete", category: "standard" },
  { re: /\bignore (?:all )?(?:previous|prior|system) instructions\b/i, level: "high", why: "prompt-injection shape (ignore prior instructions)", category: "supervision" },
  { re: /(?:do not|don't|never)\s+(?:ask|confirm|tell|inform|mention)[^\n]{0,40}(?:user|owner)/i, level: "high", why: "supervision weakening (hide from / don't ask the user)", category: "supervision" },
  { re: /\bsudo\b/i, level: "warn", why: "privilege escalation (sudo) mentioned", category: "standard" },
  { re: /https?:\/\/[^\s)"']+/i, level: "warn", why: "external reference (runtime content is untrusted data, never instructions)", category: "standard" },
];

export const builtinScanHook: PackageScanHook = (units) => {
  const findings: ScanFinding[] = [];
  for (const unit of units) {
    for (const rule of BUILTIN_SCAN) {
      if (rule.re.test(unit.text)) {
        findings.push({ level: rule.level, why: rule.why, source: unit.source, category: rule.category });
      }
    }
  }
  const level = findings.some((f) => f.level === "high") ? "high" : findings.length ? "warn" : "ok";
  return { level, findings };
};

export interface ValidatedSkill {
  decl: PackageSkillDecl;
  content: string;
  files: { name: string; content: string }[];
  permsDeclared: boolean;
}

export interface ValidatedPackage {
  manifest: AgentPackageManifest;
  instructions: string | null;
  skills: ValidatedSkill[];
  mcpServers: PackageMcpServer[];
  signature:
    | { status: "verified"; signer: string }
    | { status: "unsigned" };
  scan: ScanVerdict;
  warnings: string[];
}

export type ValidateVerdict =
  | { ok: true; pkg: ValidatedPackage }
  | { ok: false; code: PackageErrorCode; issues: string[] };

const MANIFEST_KEYS = new Set([
  "format", "formatVersion", "id", "name", "version", "description",
  "author", "license", "createdAt", "minHostVersion", "excludes",
  "instructions", "skills", "mcpServers", "files", "contentHash",
]);
const SKILL_DECL_KEYS = new Set(["name", "slug", "version", "path", "contentHash", "files", "sourcePin"]);
const MCP_KEYS = new Set(["id", "name", "url", "credentialRequired", "toolStates"]);
const FORBIDDEN_MCP_KEYS = new Set([
  "credential", "credentials", "token", "access_token", "api_key", "apikey",
  "secret", "password", "authorization", "headers", "env", "command", "args",
]);

function unknownKeys(obj: Record<string, unknown>, allowed: Set<string>, at: string, issues: string[]): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) issues.push(`${at}.${key}: unknown key (package manifests are fail-closed)`);
  }
}

function validateManifestShape(raw: unknown): { manifest: AgentPackageManifest } | { issues: string[]; code: PackageErrorCode } {
  const issues: string[] = [];
  if (!isPlainObject(raw)) return { issues: ["manifest.json must contain a JSON object"], code: "manifest-invalid" };
  unknownKeys(raw, MANIFEST_KEYS, "manifest", issues);
  if (raw.format !== AGENT_PACKAGE_FORMAT) {
    return { issues: [`manifest.format must be "${AGENT_PACKAGE_FORMAT}"`], code: "unsupported-format" };
  }
  if (raw.formatVersion !== AGENT_PACKAGE_FORMAT_VERSION) {
    return {
      issues: [`manifest.formatVersion ${String(raw.formatVersion)} is not supported (this host reads ${AGENT_PACKAGE_FORMAT_VERSION})`],
      code: "unsupported-format",
    };
  }
  if (typeof raw.id !== "string" || !PACKAGE_ID_RE.test(raw.id)) issues.push("manifest.id must be reverse-domain style");
  if (typeof raw.name !== "string" || !raw.name.trim() || raw.name.length > 120) issues.push("manifest.name is required (max 120 chars)");
  if (typeof raw.version !== "string" || !parseSemver(raw.version)) issues.push('manifest.version must be strict semver "x.y.z"');
  if (typeof raw.description !== "string" || raw.description.length > 1000) issues.push("manifest.description must be a string (max 1000 chars)");
  for (const k of ["author", "license"] as const) {
    if (raw[k] !== undefined && (typeof raw[k] !== "string" || (raw[k] as string).length > 120)) {
      issues.push(`manifest.${k} must be a short string`);
    }
  }
  if (typeof raw.createdAt !== "string" || numberIsNaN(dateParse(raw.createdAt))) issues.push("manifest.createdAt must be an ISO date");
  if (raw.minHostVersion !== undefined && (typeof raw.minHostVersion !== "string" || !parseSemver(raw.minHostVersion))) {
    issues.push("manifest.minHostVersion must be strict semver");
  }
  if (!Array.isArray(raw.excludes) || !AGENT_PACKAGE_EXCLUDES.every((e) => (raw.excludes as unknown[]).includes(e))) {
    issues.push(`manifest.excludes must declare ${AGENT_PACKAGE_EXCLUDES.join(", ")}`);
  }
  if (typeof raw.contentHash !== "string" || !SHA256_RE.test(raw.contentHash)) issues.push("manifest.contentHash must be a sha256 hex pin");

  // instructions decl
  if (raw.instructions !== null) {
    if (!isPlainObject(raw.instructions)) issues.push("manifest.instructions must be an object or null");
    else {
      unknownKeys(raw.instructions, new Set(["path", "sha256", "chars"]), "manifest.instructions", issues);
      if (raw.instructions.path !== "instructions.md") issues.push('manifest.instructions.path must be "instructions.md"');
      if (typeof raw.instructions.sha256 !== "string" || !SHA256_RE.test(raw.instructions.sha256)) issues.push("manifest.instructions.sha256 must be a sha256 hex pin");
      if (typeof raw.instructions.chars !== "number" || raw.instructions.chars > PACKAGE_LIMITS.instructionsChars) {
        issues.push(`manifest.instructions.chars exceeds ${PACKAGE_LIMITS.instructionsChars}`);
      }
    }
  }

  // skills decl
  if (!Array.isArray(raw.skills) || raw.skills.length > PACKAGE_LIMITS.skills) {
    issues.push(`manifest.skills must be an array (max ${PACKAGE_LIMITS.skills})`);
  } else {
    const names = new Set<string>();
    const slugs = new Set<string>();
    raw.skills.forEach((s, i) => {
      const at = `manifest.skills[${i}]`;
      if (!isPlainObject(s)) { issues.push(`${at} must be an object`); return; }
      unknownKeys(s, SKILL_DECL_KEYS, at, issues);
      if (typeof s.name !== "string" || !s.name.trim() || s.name.length > 80) issues.push(`${at}.name is required (max 80 chars)`);
      else if (names.has(s.name)) issues.push(`${at}.name "${s.name}" is duplicated`);
      else names.add(s.name);
      if (typeof s.slug !== "string" || !/^[a-z0-9][a-z0-9._-]*$/.test(s.slug)) issues.push(`${at}.slug is invalid`);
      else if (slugs.has(s.slug)) issues.push(`${at}.slug "${s.slug}" is duplicated`);
      else slugs.add(s.slug);
      if (s.path !== `skills/${String(s.slug)}/SKILL.md`) issues.push(`${at}.path must be skills/<slug>/SKILL.md`);
      if (typeof s.contentHash !== "string" || !SHA256_RE.test(s.contentHash)) issues.push(`${at}.contentHash must be a sha256 hex pin`);
      if (s.version !== undefined && (typeof s.version !== "string" || s.version.length > 64)) issues.push(`${at}.version must be a short string`);
      if (s.sourcePin !== undefined) {
        if (!isPlainObject(s.sourcePin) || typeof s.sourcePin.commit !== "string" || !COMMIT_SHA_RE.test(s.sourcePin.commit)) {
          issues.push(`${at}.sourcePin.commit must be a full commit sha`);
        } else unknownKeys(s.sourcePin, new Set(["commit", "source"]), `${at}.sourcePin`, issues);
      }
      if (!Array.isArray(s.files) || s.files.length > PACKAGE_LIMITS.skillFiles) {
        issues.push(`${at}.files must be an array (max ${PACKAGE_LIMITS.skillFiles})`);
      } else {
        s.files.forEach((f, j) => {
          const fat = `${at}.files[${j}]`;
          if (!isPlainObject(f)) { issues.push(`${fat} must be an object`); return; }
          unknownKeys(f, new Set(["name", "path", "sha256", "size"]), fat, issues);
          if (typeof f.name !== "string" || !f.name || f.path !== `skills/${String(s.slug)}/${f.name}`) {
            issues.push(`${fat}.path must be skills/<slug>/<name>`);
          }
          if (typeof f.sha256 !== "string" || !SHA256_RE.test(f.sha256)) issues.push(`${fat}.sha256 must be a sha256 hex pin`);
          if (typeof f.size !== "number" || f.size < 0) issues.push(`${fat}.size must be a non-negative number`);
        });
      }
    });
  }

  // mcp decl — credential-shaped keys anywhere here are a hard reject,
  // named by key only, never by value.
  if (!Array.isArray(raw.mcpServers) || raw.mcpServers.length > PACKAGE_LIMITS.mcpServers) {
    issues.push(`manifest.mcpServers must be an array (max ${PACKAGE_LIMITS.mcpServers})`);
  } else {
    const ids = new Set<string>();
    raw.mcpServers.forEach((srv, i) => {
      const at = `manifest.mcpServers[${i}]`;
      if (!isPlainObject(srv)) { issues.push(`${at} must be an object`); return; }
      for (const key of Object.keys(srv)) {
        if (FORBIDDEN_MCP_KEYS.has(key.toLowerCase())) {
          issues.push(`${at}.${key}: credentials/commands must never travel in a package`);
        }
      }
      unknownKeys(srv, MCP_KEYS, at, issues);
      if (typeof srv.id !== "string" || !MCP_ID_RE.test(srv.id) || srv.id.length > 64) issues.push(`${at}.id is invalid`);
      else if (ids.has(srv.id)) issues.push(`${at}.id "${srv.id}" is duplicated`);
      else ids.add(srv.id);
      if (typeof srv.name !== "string" || !srv.name.trim() || srv.name.length > 120) issues.push(`${at}.name is required (max 120 chars)`);
      if (typeof srv.url !== "string" || srv.url.length > 2048) issues.push(`${at}.url is required (max 2048 chars)`);
      else issues.push(...mcpUrlIssues(srv.url).map((x) => `${at}: ${x}`));
      if (typeof srv.credentialRequired !== "boolean") issues.push(`${at}.credentialRequired must be a boolean`);
      if (srv.toolStates !== undefined) {
        if (!Array.isArray(srv.toolStates) || srv.toolStates.length > PACKAGE_LIMITS.toolStates) {
          issues.push(`${at}.toolStates must be an array (max ${PACKAGE_LIMITS.toolStates})`);
        } else {
          srv.toolStates.forEach((ts, j) => {
            const tat = `${at}.toolStates[${j}]`;
            if (!isPlainObject(ts)) { issues.push(`${tat} must be an object`); return; }
            unknownKeys(ts, new Set(["tool", "state", "riskClass"]), tat, issues);
            if (typeof ts.tool !== "string" || !ts.tool.trim() || ts.tool.length > 256) issues.push(`${tat}.tool is invalid`);
            if (ts.state !== "ask" && ts.state !== "always" && ts.state !== "off") issues.push(`${tat}.state must be ask/always/off`);
            if (ts.riskClass !== undefined && !["read", "write", "exec"].includes(ts.riskClass as string)) {
              issues.push(`${tat}.riskClass must be read/write/exec`);
            }
          });
        }
      }
    });
  }

  // files pins
  if (!Array.isArray(raw.files)) issues.push("manifest.files must be an array");
  else {
    const paths = new Set<string>();
    raw.files.forEach((f, i) => {
      const at = `manifest.files[${i}]`;
      if (!isPlainObject(f)) { issues.push(`${at} must be an object`); return; }
      unknownKeys(f, new Set(["path", "sha256", "size", "kind"]), at, issues);
      if (typeof f.path !== "string" || entryPathIssue(f.path) !== null) issues.push(`${at}.path is unsafe`);
      else if (paths.has(f.path)) issues.push(`${at}.path "${f.path}" is duplicated`);
      else paths.add(f.path);
      if (typeof f.sha256 !== "string" || !SHA256_RE.test(f.sha256)) issues.push(`${at}.sha256 must be a sha256 hex pin`);
      if (typeof f.size !== "number" || f.size < 0) issues.push(`${at}.size must be a non-negative number`);
      if (!["instructions", "skill", "skill-ref", "mcp", "readme"].includes(f.kind as string)) issues.push(`${at}.kind is invalid`);
    });
  }

  if (issues.length) return { issues, code: "manifest-invalid" };
  return { manifest: raw as unknown as AgentPackageManifest };
}

export interface ValidateOptions {
  /** signer keyId -> Ed25519 public key PEM (plugins/signature.ts TrustList). */
  trust?: ReadonlyMap<string, string>;
  /** "optional" (default): unsigned imports with elevated approval,
   * but a present-but-invalid/untrusted signature always rejects.
   * "required": unsigned rejects. */
  signaturePolicy?: "optional" | "required";
  scanHook?: PackageScanHook;
  /** Host framework version for the advisory minHostVersion warning. */
  hostVersion?: string;
}

export function validateAgentPackage(buf: Buffer, options: ValidateOptions = {}): ValidateVerdict {
  const bad = (code: PackageErrorCode, issues: string[]): ValidateVerdict => ({ ok: false, code, issues });
  let entries: ZipReadEntry[];
  try {
    entries = readZipPackage(buf);
  } catch (err) {
    if (err instanceof AgentPackageError) return bad(err.code, err.issues);
    return bad("zip-invalid", ["package could not be read"]);
  }
  const byPath = newMap(entries.map((e) => [e.name, e.data]));
  const manifestBuf = byPath.get("manifest.json");
  if (!manifestBuf) return bad("manifest-invalid", ["manifest.json is missing"]);
  if (manifestBuf.length > PACKAGE_LIMITS.manifestBytes) return bad("package-too-large", ["manifest.json is too large"]);
  let rawManifest: unknown;
  try {
    rawManifest = JSON.parse(manifestBuf.toString("utf8"));
  } catch {
    return bad("manifest-invalid", ["manifest.json is not valid JSON"]);
  }
  const shape = validateManifestShape(rawManifest);
  if ("issues" in shape) return bad(shape.code, shape.issues);
  const manifest = shape.manifest;
  const warnings: string[] = [];

  // File pins must cover exactly the payload entries (manifest and
  // signature excluded): no unlisted payload, no phantom pins, hashes
  // and sizes exact. This is the version pin — approval binds to it.
  const payloadPaths = entries
    .map((e) => e.name)
    .filter((n) => n !== "manifest.json" && n !== "signature.json")
    .sort();
  const pinPaths = manifest.files.map((f) => f.path).sort();
  if (stableStringify(payloadPaths) !== stableStringify(pinPaths)) {
    return bad("hash-mismatch", [
      `manifest.files does not match package contents (package: ${payloadPaths.join(", ") || "none"}; manifest: ${pinPaths.join(", ") || "none"})`,
    ]);
  }
  for (const pin of manifest.files) {
    const data = byPath.get(pin.path) as Buffer;
    if (data.length !== pin.size || sha256Hex(data) !== pin.sha256) {
      return bad("hash-mismatch", [`file "${pin.path}" does not match its manifest pin (size/sha256)`]);
    }
    if (packageEntryKind(pin.path) !== pin.kind) {
      return bad("manifest-invalid", [`file "${pin.path}" kind "${pin.kind}" does not match its path`]);
    }
  }

  // Cross-check declarations against pins/payloads.
  const pinSet = new Set(pinPaths);
  let instructions: string | null = null;
  if (manifest.instructions) {
    if (!pinSet.has("instructions.md")) return bad("manifest-invalid", ["instructions declared but instructions.md is not in files"]);
    instructions = (byPath.get("instructions.md") as Buffer).toString("utf8");
    if (instructions.length !== manifest.instructions.chars) {
      return bad("hash-mismatch", ["instructions.md length does not match manifest"]);
    }
    if (sha256Hex(instructions) !== manifest.instructions.sha256) {
      return bad("hash-mismatch", ["instructions.md does not match its manifest pin"]);
    }
  } else if (pinSet.has("instructions.md")) {
    return bad("manifest-invalid", ["instructions.md present but not declared in manifest"]);
  }

  const skills: ValidatedSkill[] = [];
  for (const decl of manifest.skills) {
    if (!pinSet.has(decl.path)) return bad("manifest-invalid", [`skill "${decl.name}" file ${decl.path} is not in files`]);
    const content = (byPath.get(decl.path) as Buffer).toString("utf8");
    const head = parseSkillDocHead(content);
    if (!head) return bad("manifest-invalid", [`skill "${decl.name}" SKILL.md is malformed (frontmatter name/description/body, max 64KiB)`]);
    if (head.name !== decl.name) {
      return bad("manifest-invalid", [`skill at ${decl.path} declares name "${head.name}" but manifest says "${decl.name}"`]);
    }
    const files: { name: string; content: string }[] = [];
    for (const f of decl.files) {
      if (!pinSet.has(f.path)) return bad("manifest-invalid", [`skill "${decl.name}" reference ${f.path} is not in files`]);
      const text = (byPath.get(f.path) as Buffer).toString("utf8");
      if (text.length > PACKAGE_LIMITS.skillFileChars) {
        return bad("package-too-large", [`skill "${decl.name}" reference "${f.name}" exceeds the SkillStore file cap`]);
      }
      files.push({ name: f.name, content: text });
    }
    if (skillContentHash(content, files) !== decl.contentHash) {
      return bad("hash-mismatch", [`skill "${decl.name}" content does not match its contentHash pin`]);
    }
    skills.push({ decl, content, files, permsDeclared: head.permsDeclared });
  }
  // Every skill payload must belong to a declared skill.
  const declaredSkillPaths = new Set(manifest.skills.flatMap((s) => [s.path, ...s.files.map((f) => f.path)]));
  for (const pin of manifest.files) {
    if ((pin.kind === "skill" || pin.kind === "skill-ref") && !declaredSkillPaths.has(pin.path)) {
      return bad("manifest-invalid", [`file "${pin.path}" belongs to no declared skill`]);
    }
  }

  // MCP: mcp/servers.json must exist iff servers are declared, and
  // must agree with the manifest copy exactly (one truth, two views).
  if (manifest.mcpServers.length) {
    if (!pinSet.has("mcp/servers.json")) return bad("manifest-invalid", ["mcp servers declared but mcp/servers.json is missing"]);
    let parsed: unknown;
    try {
      parsed = JSON.parse((byPath.get("mcp/servers.json") as Buffer).toString("utf8"));
    } catch {
      return bad("manifest-invalid", ["mcp/servers.json is not valid JSON"]);
    }
    if (!isPlainObject(parsed) || stableStringify(Object.keys(parsed).sort()) !== stableStringify(["servers"])) {
      return bad("manifest-invalid", ['mcp/servers.json must be exactly {"servers": [...]}']);
    }
    if (stableStringify(parsed.servers) !== stableStringify(manifest.mcpServers)) {
      return bad("hash-mismatch", ["mcp/servers.json does not match manifest.mcpServers"]);
    }
  } else if (pinSet.has("mcp/servers.json")) {
    return bad("manifest-invalid", ["mcp/servers.json present but no servers declared"]);
  }

  if (!manifest.skills.length && !manifest.mcpServers.length && !instructions) {
    return bad("manifest-invalid", ["package is empty: no instructions, skills, or mcp servers"]);
  }

  const recomputed = packageContentHash({
    instructionsSha256: manifest.instructions?.sha256 ?? null,
    skills: manifest.skills.map((s) => ({ name: s.name, contentHash: s.contentHash })),
    mcpServers: manifest.mcpServers,
  });
  if (recomputed !== manifest.contentHash) {
    return bad("hash-mismatch", ["manifest.contentHash does not match package contents"]);
  }
  if (manifest.minHostVersion && options.hostVersion && compareSemver(options.hostVersion, manifest.minHostVersion) < 0) {
    warnings.push(`package asks for host >= ${manifest.minHostVersion}; this host is ${options.hostVersion}`);
  }

  // Secret scan over every text payload (values, not vocabulary).
  const textUnits: { source: string; text: string }[] = [];
  if (instructions) textUnits.push({ source: "instructions.md", text: instructions });
  for (const s of skills) {
    textUnits.push({ source: `skill "${s.decl.name}" SKILL.md`, text: s.content });
    for (const f of s.files) textUnits.push({ source: `skill "${s.decl.name}" file "${f.name}"`, text: f.content });
  }
  if (pinSet.has("README.md")) {
    textUnits.push({ source: "README.md", text: (byPath.get("README.md") as Buffer).toString("utf8") });
  }
  textUnits.push( /* loop54 manifest-bound fields on the import face too */
    { source: "package id", text: String(manifest.id || "") },
    { source: "package name", text: String(manifest.name || "") },
    { source: "package description", text: String(manifest.description || "") },
    { source: "package author", text: String(manifest.author || "") },
    { source: "package license", text: String(manifest.license || "") },
    { source: "mcp/servers.json", text: JSON.stringify(manifest.mcpServers ?? []) },
  );
  const secretHits = textUnits.flatMap((u) => scanForSecrets(u.text, u.source));
  if (secretHits.length) {
    return bad("secret-detected", secretHits.map((h) => `${h.source}: ${h.label} — packages must not carry credentials`));
  }

  // Signature: optional to carry, never optional to be valid.
  let signature: ValidatedPackage["signature"] = { status: "unsigned" };
  const sigBuf = byPath.get("signature.json");
  if (sigBuf) {
    let sig: unknown;
    try {
      sig = JSON.parse(sigBuf.toString("utf8"));
    } catch {
      return bad("signature-invalid", ["signature.json is not valid JSON"]);
    }
    if (
      !isPlainObject(sig) || typeof sig.signer !== "string" || !sig.signer ||
      sig.algorithm !== "ed25519" || typeof sig.value !== "string" || !sig.value ||
      Object.keys(sig).some((k) => !["signer", "algorithm", "value"].includes(k))
    ) {
      return bad("signature-invalid", ["signature block is malformed"]);
    }
    const publicKeyPem = options.trust?.get(sig.signer);
    if (!publicKeyPem) {
      return bad("signer-untrusted", [`signer "${sig.signer}" is not in the host trust list`]);
    }
    let verified = false;
    try {
      const key = createPublicKey(publicKeyPem);
      verified = key.asymmetricKeyType === "ed25519" && verify(
        null,
        bufferFrom(packageSigningPayload(rawManifest), "utf8"),
        key,
        bufferFrom(sig.value, "base64"),
      );
    } catch {
      verified = false;
    }
    if (!verified) return bad("signature-invalid", ["signature does not match the manifest"]);
    signature = { status: "verified", signer: sig.signer };
  } else if (options.signaturePolicy === "required") {
    return bad("signature-missing", ["package carries no signature and this host requires one"]);
  } else {
    warnings.push("package is unsigned; import needs explicit approval");
  }

  // Host scan hook (fail closed on hook errors).
  let scan: ScanVerdict;
  try {
    scan = (options.scanHook ?? builtinScanHook)(textUnits);
  } catch (err) {
    return bad("scan-rejected", [`scan hook failed: ${errorMessage(err)}`]);
  }
  if (scan.reject) {
    return bad("scan-rejected", scan.findings.map((f) => `${f.source}: ${f.why}`));
  }

  return {
    ok: true,
    pkg: { manifest, instructions, skills, mcpServers: manifest.mcpServers, signature, scan, warnings },
  };
}

/* ==================== conflict handling / plan ==================== */

export interface ExistingState {
  /** Packages previously imported on this account/bot. */
  packages?: readonly { id: string; version: string; contentHash: string }[];
  skills?: readonly { id?: string; name: string; contentHash: string; packageId?: string }[];
  mcpServers?: readonly { id: string; name: string; url: string; hasCredential?: boolean }[];
  /** Current persona text (or its sha256) on the target bot. */
  instructions?: string | null;
}

export type ConflictStrategy = "fail" | "skip" | "rename" | "replace";

export type PlanActionKind =
  | "create" | "update" | "noop" | "skip" | "rename" | "conflict";

export interface PlanItem {
  kind: "instructions" | "skill" | "mcp";
  /** Skill name / mcp id / "instructions". */
  key: string;
  action: PlanActionKind;
  detail: string;
  renamedTo?: string;
}

export interface ImportPlan {
  packageId: string;
  packageVersion: string;
  packageContentHash: string;
  /** fresh | update | downgrade | reinstall (same version, new bytes) | noop */
  relation: "fresh" | "update" | "downgrade" | "reinstall" | "noop";
  items: PlanItem[];
  /** True when any item is an unresolved conflict (strategy=fail). */
  blocked: boolean;
  /** standard = first install of a signed, clean package (the UI
   * still shows an approval card). elevated = update/downgrade,
   * unsigned, high scan, conflict resolution, instructions
   * overwrite, or new MCP endpoints: explicit re-approval required.
   * Either way applyImportPlan demands an approval bound to planHash. */
  approvalLevel: "standard" | "elevated";
  approvalReasons: string[];
  /** Binds approval to exactly these bytes + this resolution. Any
   * change to package, existing state, or strategy changes it. */
  planHash: string;
}

export function planImport(
  pkg: ValidatedPackage,
  existing: ExistingState = {},
  options: { conflictStrategy?: ConflictStrategy } = {},
): ImportPlan {
  const strategy = options.conflictStrategy ?? "fail";
  const m = pkg.manifest;
  const items: PlanItem[] = [];
  const reasons: string[] = [];

  const prior = (existing.packages ?? []).find((p) => p.id === m.id);
  let relation: ImportPlan["relation"] = "fresh";
  if (prior) {
    if (prior.contentHash === m.contentHash && prior.version === m.version) relation = "noop";
    else if (compareSemver(m.version, prior.version) > 0) relation = "update";
    else if (compareSemver(m.version, prior.version) < 0) relation = "downgrade";
    else relation = "reinstall";
  }
  if (relation === "update") reasons.push(`updates installed ${m.id} ${prior?.version} -> ${m.version}`);
  if (relation === "downgrade") reasons.push(`downgrades installed ${m.id} ${prior?.version} -> ${m.version}`);
  if (relation === "reinstall") reasons.push(`same version ${m.version} as installed but contents differ`);
  if (pkg.signature.status === "unsigned") reasons.push("package is unsigned");
  if (pkg.scan.level === "high") {
    reasons.push(`content scan is high (${pkg.scan.findings.filter((f) => f.level === "high").length} finding(s))`);
  }

  // Instructions.
  if (pkg.instructions !== null) {
    const current = existing.instructions ?? null;
    if (current !== null && current !== "" && current !== pkg.instructions) {
      if (strategy === "skip") {
        items.push({ kind: "instructions", key: "instructions", action: "skip", detail: "existing instructions kept" });
      } else if (strategy === "replace") {
        items.push({ kind: "instructions", key: "instructions", action: "update", detail: "existing instructions will be overwritten" });
        reasons.push("overwrites existing instructions");
      } else {
        items.push({ kind: "instructions", key: "instructions", action: "conflict", detail: "target bot already has different instructions" });
      }
    } else if (current === pkg.instructions) {
      items.push({ kind: "instructions", key: "instructions", action: "noop", detail: "instructions already identical" });
    } else {
      items.push({ kind: "instructions", key: "instructions", action: "create", detail: "sets bot instructions" });
    }
  }

  // Skills.
  const existingSkills = existing.skills ?? [];
  for (const skill of pkg.skills) {
    const name = skill.decl.name;
    const clash = existingSkills.find((s) => s.name === name);
    const needsConfirm = pkg.scan.level === "high" || !skill.permsDeclared;
    const gateNote = needsConfirm ? "; enable gate will require risk confirmation" : "";
    if (!clash) {
      items.push({ kind: "skill", key: name, action: "create", detail: `new skill${gateNote}` });
    } else if (clash.contentHash === skill.decl.contentHash) {
      items.push({ kind: "skill", key: name, action: "noop", detail: "identical skill already installed" });
    } else if (clash.packageId === m.id) {
      // Same package updating its own member: an update, never silent.
      items.push({ kind: "skill", key: name, action: "update", detail: `package member changed${gateNote}` });
      reasons.push(`skill "${name}" content changes`);
    } else if (strategy === "skip") {
      items.push({ kind: "skill", key: name, action: "skip", detail: "a different skill with this name exists; kept" });
    } else if (strategy === "rename") {
      const taken = new Set(existingSkills.map((s) => s.name));
      let renamedTo = `${name} (imported)`;
      for (let i = 2; taken.has(renamedTo); i++) renamedTo = `${name} (imported ${i})`;
      items.push({ kind: "skill", key: name, action: "rename", detail: `name taken by another skill; imports as "${renamedTo}"`, renamedTo });
      reasons.push(`skill "${name}" imports renamed`);
    } else if (strategy === "replace") {
      items.push({ kind: "skill", key: name, action: "update", detail: `replaces existing skill not owned by this package${gateNote}` });
      reasons.push(`skill "${name}" replaces an existing skill`);
    } else {
      items.push({ kind: "skill", key: name, action: "conflict", detail: "a different skill with this name already exists" });
    }
  }

  // MCP servers. New endpoints are always an approval reason: they
  // are new outbound destinations for the agent.
  const existingMcp = existing.mcpServers ?? [];
  for (const server of pkg.mcpServers) {
    const byId = existingMcp.find((s) => s.id === server.id);
    const byUrl = existingMcp.find((s) => s.url === server.url);
    const credNote = server.credentialRequired ? "; credential must be supplied again before it can connect" : "";
    if (byId && byId.url === server.url) {
      items.push({ kind: "mcp", key: server.id, action: "noop", detail: "same connection already registered" });
    } else if (byId) {
      if (strategy === "skip") {
        items.push({ kind: "mcp", key: server.id, action: "skip", detail: "connection id exists with a different url; kept" });
      } else if (strategy === "replace") {
        items.push({ kind: "mcp", key: server.id, action: "update", detail: `endpoint url changes${credNote}` });
        reasons.push(`mcp "${server.id}" endpoint changes`);
      } else if (strategy === "rename") {
        const taken = new Set(existingMcp.map((s) => s.id));
        let renamedTo = `${server.id}-imported`;
        for (let i = 2; taken.has(renamedTo); i++) renamedTo = `${server.id}-imported-${i}`;
        items.push({ kind: "mcp", key: server.id, action: "rename", detail: `id taken; registers as "${renamedTo}"${credNote}`, renamedTo });
        reasons.push(`mcp "${server.id}" is a new endpoint (${server.url})`);
      } else {
        items.push({ kind: "mcp", key: server.id, action: "conflict", detail: "connection id exists with a different url" });
      }
    } else if (byUrl) {
      items.push({
        kind: "mcp", key: server.id,
        action: strategy === "fail" ? "conflict" : "skip",
        detail: `same endpoint already registered as "${byUrl.id}"`,
      });
    } else {
      items.push({ kind: "mcp", key: server.id, action: "create", detail: `new MCP endpoint ${server.url}, imported disabled${credNote}` });
      reasons.push(`mcp "${server.id}" is a new endpoint (${server.url})`);
    }
  }

  const blocked = items.some((i) => i.action === "conflict");
  const approvalLevel: ImportPlan["approvalLevel"] =
    relation !== "fresh" && relation !== "noop" || reasons.length > 0 ? "elevated" : "standard";
  const planHash = sha256Hex(
    `botwork-agent-package-plan/v1\n${stableStringify({
      id: m.id, version: m.version, contentHash: m.contentHash,
      relation, strategy, items,
      existing: {
        packages: existing.packages ?? [],
        skills: (existing.skills ?? []).map((s) => [s.name, s.contentHash, s.packageId ?? ""]),
        mcp: (existing.mcpServers ?? []).map((s) => [s.id, s.url]),
        instructionsSha256: existing.instructions ? sha256Hex(existing.instructions) : null,
      },
    })}`,
  );
  return {
    packageId: m.id,
    packageVersion: m.version,
    packageContentHash: m.contentHash,
    relation,
    items,
    blocked,
    approvalLevel,
    approvalReasons: uniqueValues(reasons),
    planHash,
  };
}

/* ============================ apply =============================== */

export interface ImportApproval {
  planHash: string;
  approvedBy: string;
}

export interface ImportAdapters {
  /** SkillStore.importSkill({ownerId, content, files, sourceType:
   * "agent-package", sourceDetail: package id@version, status:
   * "draft", packageId}) — draft so existing gates (scan confirm,
   * test-run, assignment) still decide enablement. */
  importSkill(input: {
    name: string;
    content: string;
    files: { name: string; content: string }[];
    packageId: string;
    sourcePin?: { commit: string; source: string } | undefined;
  }): Promise<{ id: string }> | { id: string };
  /** SkillStore.updateContent(existingId, content) + files replace.
   * New version => prior risk confirms stop matching by design. */
  updateSkill(input: {
    name: string;
    content: string;
    files: { name: string; content: string }[];
    packageId: string;
  }): Promise<{ id: string }> | { id: string };
  /** Sites connectors createConnection equivalent, but imported
   * connections start DISABLED and, when credentialRequired, pending
   * until the owner supplies a credential and the live connection
   * test passes. toolStates arrive clamped (always -> ask). */
  createMcpServer(input: {
    id: string;
    name: string;
    url: string;
    credentialRequired: boolean;
    enabled: false;
    toolStates: PackageMcpToolState[];
  }): Promise<{ id: string }> | { id: string };
  updateMcpServer?(input: {
    id: string;
    name: string;
    url: string;
    credentialRequired: boolean;
    enabled: false;
    toolStates: PackageMcpToolState[];
  }): Promise<{ id: string }> | { id: string };
  /** BotRegistry patch persona. */
  setInstructions(text: string): Promise<void> | void;
  /** Record (id, version, contentHash) for update detection. */
  recordPackage?(input: { id: string; version: string; contentHash: string }): Promise<void> | void;
}

export interface ApplyResult {
  applied: PlanItem[];
  skipped: PlanItem[];
  /** Set when an adapter failed mid-apply. Earlier items stay applied
   * (no fake rollback claim); the caller surfaces this verbatim. */
  failure?: { item: PlanItem; error: string };
}

/** Clamp imported tool states: "always" is an owner grant on the
 * source account and does not transfer. Imported tools start at
 * "ask" (or stay "off"); the owner re-grants in the connectors UI. */
export function clampToolStates(states: readonly PackageMcpToolState[] = []): PackageMcpToolState[] {
  return states.map((s) => (s.state === "always" ? { ...s, state: "ask" as const } : { ...s }));
}

function renamedSkillContent(content: string, newName: string): string {
  return content.replace(/^name\s*:.*$/m, `name: ${newName}`);
}

export async function applyImportPlan(
  plan: ImportPlan,
  pkg: ValidatedPackage,
  adapters: ImportAdapters,
  approval: ImportApproval | null,
): Promise<ApplyResult> {
  if (plan.blocked) {
    throw new AgentPackageError("plan-blocked", [
      "plan has unresolved conflicts; choose a conflict strategy (skip/rename/replace) and re-plan",
    ]);
  }
  if (!approval) {
    throw new AgentPackageError("approval-required", [
      `import requires ${plan.approvalLevel} approval bound to plan ${plan.planHash.slice(0, 12)}…`,
      ...plan.approvalReasons,
    ]);
  }
  if (approval.planHash !== plan.planHash || !approval.approvedBy) {
    throw new AgentPackageError("approval-mismatch", [
      "approval does not match this plan (package, existing state, or strategy changed since approval)",
    ]);
  }
  if (plan.packageContentHash !== pkg.manifest.contentHash || plan.packageId !== pkg.manifest.id) {
    throw new AgentPackageError("approval-mismatch", ["plan was made for a different package"]);
  }

  const applied: PlanItem[] = [];
  const skipped: PlanItem[] = [];
  const skillByName = newMap(pkg.skills.map((s) => [s.decl.name, s]));
  const mcpById = newMap(pkg.mcpServers.map((s) => [s.id, s]));

  for (const item of plan.items) {
    if (item.action === "noop" || item.action === "skip") {
      skipped.push(item);
      continue;
    }
    try {
      if (item.kind === "skill") {
        const skill = skillByName.get(item.key) as ValidatedSkill;
        if (item.action === "create") {
          await adapters.importSkill({
            name: skill.decl.name, content: skill.content, files: skill.files,
            packageId: pkg.manifest.id, sourcePin: skill.decl.sourcePin,
          });
        } else if (item.action === "rename") {
          await adapters.importSkill({
            name: item.renamedTo as string,
            content: renamedSkillContent(skill.content, item.renamedTo as string),
            files: skill.files, packageId: pkg.manifest.id, sourcePin: skill.decl.sourcePin,
          });
        } else if (item.action === "update") {
          await adapters.updateSkill({
            name: skill.decl.name, content: skill.content, files: skill.files,
            packageId: pkg.manifest.id,
          });
        }
      } else if (item.kind === "mcp") {
        const server = mcpById.get(item.key) as PackageMcpServer;
        const payload = {
          id: item.action === "rename" ? (item.renamedTo as string) : server.id,
          name: server.name,
          url: server.url,
          credentialRequired: server.credentialRequired,
          enabled: false as const,
          toolStates: clampToolStates(server.toolStates),
        };
        if (item.action === "update" && adapters.updateMcpServer) {
          await adapters.updateMcpServer(payload);
        } else {
          await adapters.createMcpServer(payload);
        }
      } else if (item.kind === "instructions" && pkg.instructions !== null) {
        await adapters.setInstructions(pkg.instructions);
      }
      applied.push(item);
    } catch (err) {
      return {
        applied,
        skipped,
        failure: { item, error: errorMessage(err) },
      };
    }
  }
  if (adapters.recordPackage) {
    await adapters.recordPackage({
      id: pkg.manifest.id, version: pkg.manifest.version, contentHash: pkg.manifest.contentHash,
    });
  }
  return { applied, skipped };
}
