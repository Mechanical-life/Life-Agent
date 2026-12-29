// A2A Agent Card（T-31 F5 / D4-1）：以 AgentCapabilityDescriptor
// 为内部真源（形状不改、契约已锁定），Card 专属线字段全部在适配
// 层由装配配置补齐——Card 再换代只动本层。
// 签名：JWS（alg=EdDSA）over JCS 规范化卡面。签名密钥是 bot 的
// 身份面密钥，与插件验签密钥分开（装配注入，不在此生成/持有）。
// 诚实注记：签名只证明发布者，不证明 skill 陈述真实——消费方
// 必须把远端 skill 陈述按不可信数据对待（见 client.ts）。

import { createPrivateKey, createPublicKey, sign, verify, type KeyObject } from "node:crypto";
import type { AgentCapabilityDescriptor } from "../kernel/loop/types.js";
import { canonicalizeJson } from "./jcs.js";

export interface A2aSupportedInterface {
  url: string;
  protocolBinding: "JSON-RPC";
  protocolVersion: "1.0";
}

export interface A2aAgentCard {
  name: string;
  description?: string;
  /** 卡面版本（bot 的发布版本，与迭代账本的版本线分开，防混淆）。 */
  version: string;
  provider: { organization: string; url?: string };
  supportedInterfaces: A2aSupportedInterface[];
  capabilities: { streaming: boolean; pushNotifications: boolean };
  defaultInputModes: string[];
  defaultOutputModes: string[];
  skills: {
    id: string;
    name: string;
    description?: string;
    inputModes: string[];
    outputModes: string[];
  }[];
  /** 安全方案声明：本方入站授权走自家策略层/保险库，带内不收凭据。 */
  securitySchemes: Record<string, { type: "http"; scheme: "bearer"; description: string }>;
}

export interface A2aCardConfig {
  /** 公开 base URL（Card 与 JSON-RPC 端点的对外根）。 */
  baseUrl: string;
  /** 卡面版本（装配给，与 descriptor 分开管理）。 */
  version: string;
  provider?: { organization: string; url?: string };
  /** SSE 流式实现有无——如实填，没有就 false，不许虚报。 */
  streaming?: boolean;
}

const DEFAULT_MODE = "text/plain";

export function buildAgentCard(
  descriptor: AgentCapabilityDescriptor,
  config: A2aCardConfig,
): A2aAgentCard {
  const inputModes = new Set<string>();
  const outputModes = new Set<string>();
  const skills = descriptor.skills.map((skill) => {
    const skillInputs = skill.inputModes?.length ? skill.inputModes : [DEFAULT_MODE];
    const skillOutputs = skill.outputModes?.length ? skill.outputModes : [DEFAULT_MODE];
    for (const mode of skillInputs) inputModes.add(mode);
    for (const mode of skillOutputs) outputModes.add(mode);
    return {
      id: skill.id,
      name: skill.name,
      ...(skill.description ? { description: skill.description } : {}),
      inputModes: skillInputs,
      outputModes: skillOutputs,
    };
  });
  return {
    name: descriptor.name,
    ...(descriptor.description ? { description: descriptor.description } : {}),
    version: config.version,
    provider: {
      organization: config.provider?.organization ?? "Bot Work",
      ...(config.provider?.url ? { url: config.provider.url } : {}),
    },
    supportedInterfaces: [
      {
        url: `${config.baseUrl.replace(/\/$/, "")}/a2a`,
        protocolBinding: "JSON-RPC",
        protocolVersion: "1.0",
      },
    ],
    capabilities: { streaming: config.streaming ?? false, pushNotifications: false },
    defaultInputModes: [...inputModes].length ? [...inputModes] : [DEFAULT_MODE],
    defaultOutputModes: [...outputModes].length ? [...outputModes] : [DEFAULT_MODE],
    skills,
    securitySchemes: {
      bearer: {
        type: "http",
        scheme: "bearer",
        description:
          "Callers authenticate out-of-band; credentials are never carried in task messages (AUTH_REQUIRED is not implemented by design).",
      },
    },
  };
}

function base64url(data: Buffer | string): string {
  return Buffer.from(data)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64url(text: string): Buffer {
  return Buffer.from(text.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

/**
 * 给 Card 签名（JWS 紧凑形）：payload 是 JCS 规范化后的卡面，
 * alg=EdDSA。签名密钥由装配注入（bot 身份面密钥，Ed25519）。
 */
export function signAgentCard(card: A2aAgentCard, privateKeyPem: string): string {
  const header = base64url(JSON.stringify({ alg: "EdDSA", typ: "JWT" }));
  const payload = base64url(canonicalizeJson(card));
  const signingInput = `${header}.${payload}`;
  const key: KeyObject = createPrivateKey(privateKeyPem);
  const signature = sign(null, Buffer.from(signingInput, "ascii"), key);
  return `${signingInput}.${base64url(signature)}`;
}

/**
 * 验一张已签名 Card：签名可验才返回卡面；任何不符（签名错、载荷
 * 被改、算法不对）返回 undefined——调用方按治理旋钮 a2aTrust
 * 决定拒绝还是告警，验签本身不许含糊。
 */
export function verifySignedAgentCard(
  compactJws: string,
  publicKeyPem: string,
): A2aAgentCard | undefined {
  const parts = compactJws.split(".");
  if (parts.length !== 3) return undefined;
  try {
    const header = JSON.parse(fromBase64url(parts[0]!).toString("utf8")) as { alg?: string };
    if (header.alg !== "EdDSA") return undefined;
    const key: KeyObject = createPublicKey(publicKeyPem);
    const ok = verify(
      null,
      Buffer.from(`${parts[0]}.${parts[1]}`, "ascii"),
      key,
      fromBase64url(parts[2]!),
    );
    if (!ok) return undefined;
    const card = JSON.parse(fromBase64url(parts[1]!).toString("utf8")) as A2aAgentCard;
    // 载荷必须逐字等于其 JCS 规范化再编码（防「验了签名、读了别份」）。
    if (base64url(canonicalizeJson(card)) !== parts[1]) return undefined;
    return card;
  } catch {
    return undefined;
  }
}

/** 已签名 Card 的发布形状：卡面本体＋签名（/.well-known/agent-card.json 的 signatures 面）。 */
export interface SignedAgentCard extends A2aAgentCard {
  signatures: { protected: string; signature: string }[];
}

/** 把紧凑 JWS 拆成 A2A 发布形状（卡面＋signatures 数组）。 */
export function signedCardDocument(card: A2aAgentCard, privateKeyPem: string): SignedAgentCard {
  const compact = signAgentCard(card, privateKeyPem);
  const [header, , signature] = compact.split(".") as [string, string, string];
  return { ...card, signatures: [{ protected: header, signature }] };
}

/** 从发布形状验签：重组紧凑形后走 verifySignedAgentCard。 */
export function verifySignedCardDocument(
  document: SignedAgentCard,
  publicKeyPem: string,
): A2aAgentCard | undefined {
  const signature = document.signatures?.[0];
  if (!signature) return undefined;
  const { signatures: _ignored, ...card } = document;
  const payload = base64url(canonicalizeJson(card));
  return verifySignedAgentCard(
    `${signature.protected}.${payload}.${signature.signature}`,
    publicKeyPem,
  );
}
