// Bot Work 治理策略层（批 9）：治理面只许做成可替换策略层，经能力缝注入。
// 立项约束：验签/审批/沙箱/版本线都是策略旋钮，内核不许写死姿态分支——
// 内核与各层只许经 GovernancePolicyService 读策略、按旋钮行事，换姿态＝
// 装配时换一份策略，不改任何内核代码。双姿态预置：governed（Bot Work
// 产品轨，治理全开）与 free（自由轨，最低道德底线）；装配也可注入 custom
// 组合，但必须过本文件的严校验。
// 红线（不是旋钮）：评估标准与权限边界永不自改、改者须是人——
// evaluationStandards 与 permissionBoundary 在策略形状里写死为常量
// "human-only"，任何校验路径都不许放行别的值，预置与 custom 一视同仁。

import { defineService } from "../kernel/services.js";
import type { Host } from "../kernel/host.js";

/** 治理姿态：governed＝产品轨治理全开；free＝自由轨最低底线；custom＝装配自组（标签与旋钮不绑）。 */
export type GovernancePosture = "governed" | "free";

export interface GovernancePolicy {
  readonly posture: GovernancePosture | "custom";
  /** 插件验签：required＝强制验签才许装；off＝不验签。 */
  readonly signature: "required" | "off";
  /** 审批默认口径：default＝按既有策略直裁/问人；relaxed＝放宽默认（硬规则仍不可降档）。 */
  readonly approval: "default" | "relaxed";
  /** 沙箱默认档：standard＝标准隔离档；relaxed＝放宽档。 */
  readonly sandbox: "standard" | "relaxed";
  /** 最低版本线：enforce＝低于版本线拒绝运行；advisory＝只告警不拦。 */
  readonly versionFloor: "enforce" | "advisory";
  /** 意图结构化层（「大脑和五感」层）：on＝回合管线内自动结构化（失败自动降级）；off＝管线直通。 */
  readonly intentStructuring: "on" | "off";
  /**
   * A2A 信任口径（T-31 F5 / D4-1）：signed-only＝出站 Card 必须
   * 签名、入站只信签名可验的 Card；warn-unsigned＝未签名只告警
   * 放行。治理姿态联动旋钮，红线常量不动。
   */
  readonly a2aTrust: "signed-only" | "warn-unsigned";
  /**
   * 投机执行（T-31 F8）：off＝缺省关（类别定义先行，启用等分派
   * 运行时成熟后再议）；on＝允许投机类 run（只限低风险可回滚
   * 动作集，成功才产出用户可见事件、失败只入轨迹与账本）。
   */
  readonly speculativeExecution: "off" | "on";
  /** 红线，非旋钮：评估标准只许人改，恒为 "human-only"。 */
  readonly evaluationStandards: "human-only";
  /** 红线，非旋钮：权限边界只许人改，恒为 "human-only"。 */
  readonly permissionBoundary: "human-only";
}

/** 产品轨预置（治理全开）：验签强制、审批与沙箱走默认/标准档、版本线强制。 */
export const GOVERNED_POLICY: GovernancePolicy = Object.freeze({
  posture: "governed",
  signature: "required",
  approval: "default",
  sandbox: "standard",
  versionFloor: "enforce",
  intentStructuring: "on",
  a2aTrust: "signed-only",
  speculativeExecution: "off",
  evaluationStandards: "human-only",
  permissionBoundary: "human-only",
});

/** 自由轨预置（最低道德底线）：关验签、审批与沙箱放宽、版本线只告警；红线不放松。 */
export const FREE_POLICY: GovernancePolicy = Object.freeze({
  posture: "free",
  signature: "off",
  approval: "relaxed",
  sandbox: "relaxed",
  versionFloor: "advisory",
  intentStructuring: "off",
  a2aTrust: "warn-unsigned",
  speculativeExecution: "off",
  evaluationStandards: "human-only",
  permissionBoundary: "human-only",
});

/** 策略的全部合法键（校验时未知键拒、缺键拒，集合以此为准）。 */
const POLICY_KEYS = [
  "posture",
  "signature",
  "approval",
  "sandbox",
  "versionFloor",
  "intentStructuring",
  "a2aTrust",
  "speculativeExecution",
  "evaluationStandards",
  "permissionBoundary",
] as const;

type PolicyKey = (typeof POLICY_KEYS)[number];

/** 各旋钮字段的合法枚举（红线字段的枚举只有 "human-only" 一个值）。 */
const FIELD_VALUES: Record<PolicyKey, readonly string[]> = {
  posture: ["governed", "free", "custom"],
  signature: ["required", "off"],
  approval: ["default", "relaxed"],
  sandbox: ["standard", "relaxed"],
  versionFloor: ["enforce", "advisory"],
  intentStructuring: ["on", "off"],
  a2aTrust: ["signed-only", "warn-unsigned"],
  speculativeExecution: ["off", "on"],
  evaluationStandards: ["human-only"],
  permissionBoundary: ["human-only"],
};

/** 姿态标签与旋钮的绑定：非 custom 时旋钮必须与对应预置逐项全等。 */
const PRESET_BY_POSTURE: Partial<Record<GovernancePolicy["posture"], GovernancePolicy>> = {
  governed: GOVERNED_POLICY,
  free: FREE_POLICY,
};

/**
 * 严校验（纯函数）：入参是任意未知值，出参是裁决。
 * 拒绝面：非普通对象、未知键、缺字段、枚举外值、红线字段非 "human-only"、
 * posture 非 custom 时旋钮与对应预置不全等（标签与内容不符）。
 * 通过时返回一份深冻结的规范副本（键序固定、与入参对象脱钩），
 * 调用方不得再持有可变的策略引用。
 */
export function validateGovernancePolicy(
  value: unknown,
): { ok: true; policy: GovernancePolicy } | { ok: false; issues: string[] } {
  const issues: string[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, issues: ["governance policy must be a plain object"] };
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!(POLICY_KEYS as readonly string[]).includes(key)) {
      issues.push(`unknown key "${key}"`);
    }
  }
  for (const key of POLICY_KEYS) {
    if (!(key in record)) {
      issues.push(`missing field "${key}"`);
      continue;
    }
    const allowed = FIELD_VALUES[key];
    const fieldValue = record[key];
    if (typeof fieldValue !== "string" || !allowed.includes(fieldValue)) {
      // 红线字段单独点名：不是普通枚举错误，是动了不可动的边界。
      if (key === "evaluationStandards" || key === "permissionBoundary") {
        issues.push(`${key} must be "human-only" (red line, not a knob), got ${String(fieldValue)}`);
      } else {
        issues.push(`${key} must be one of ${allowed.join("/")}, got ${String(fieldValue)}`);
      }
    }
  }
  if (issues.length) return { ok: false, issues };

  const policy = Object.freeze({
    posture: record.posture,
    signature: record.signature,
    approval: record.approval,
    sandbox: record.sandbox,
    versionFloor: record.versionFloor,
    intentStructuring: record.intentStructuring,
    a2aTrust: record.a2aTrust,
    speculativeExecution: record.speculativeExecution,
    evaluationStandards: record.evaluationStandards,
    permissionBoundary: record.permissionBoundary,
  }) as GovernancePolicy;

  // 标签与内容必须自洽：挂 governed/free 的名就必须与预置逐项全等，
  // 想要别的组合请明示 posture: "custom"，不许借标签蒙混。
  const preset = PRESET_BY_POSTURE[policy.posture];
  if (preset) {
    for (const key of POLICY_KEYS) {
      if (policy[key] !== preset[key]) {
        issues.push(
          `posture "${policy.posture}" requires ${key} "${preset[key]}", got "${policy[key]}" (use posture "custom" for other combinations)`,
        );
      }
    }
    if (issues.length) return { ok: false, issues };
  }
  return { ok: true, policy };
}

/** 治理策略的能力缝定义：装配注入一份 GovernancePolicy，各层经此读策略。 */
export const GovernancePolicyService = defineService<GovernancePolicy>(
  "runtime/governance-policy",
  "Bot Work 治理策略（装配注入）",
);

/**
 * 装配注入：先严校验、不过抛 TypeError 且绝不触碰能力缝（fail-closed，
 * 缝里不会留下半份坏策略）；通过后以根 fiber 名义提供实现。
 */
export function provideGovernancePolicy(host: Host, policy: GovernancePolicy): void {
  const verdict = validateGovernancePolicy(policy);
  if (!verdict.ok) {
    throw new TypeError(`provideGovernancePolicy: invalid governance policy: ${verdict.issues.join("; ")}`);
  }
  host.provideRoot(GovernancePolicyService.key, verdict.policy);
}

/**
 * 读策略：有装配注入用注入，无注入返回 GOVERNED_POLICY——
 * 缺省即产品轨治理全开，绝不因忘注入而落到无治理状态（fail-closed）。
 */
export function resolveGovernancePolicy(host: Host): GovernancePolicy {
  if (!host.has(GovernancePolicyService.key)) return GOVERNED_POLICY;
  return host.get<GovernancePolicy>(GovernancePolicyService.key);
}

/**
 * 装配姿态入口（T-84 批四十一，收普查 G-01）：把装配侧的姿态字面量
 * （现行唯一来源＝server-main 的 env AF_GOVERNANCE_POSTURE）解析成
 * 预置策略。未设/空＝GOVERNED（与历史装配写死 GOVERNED 的行为逐字
 * 一致）；"governed"/"free" 取对应预置；其余任何值响亮抛错——
 * 姿态写错时宁可启动失败，也不许静默按另一轨运行（fail-closed）。
 * custom 组合不走此入口：装配代码直接构造并经 validate 校验。
 */
export function governancePolicyForPosture(value: string | undefined): GovernancePolicy {
  if (value === undefined || value === "") return GOVERNED_POLICY;
  if (value === "governed") return GOVERNED_POLICY;
  if (value === "free") return FREE_POLICY;
  throw new TypeError(
    `governancePolicyForPosture: unknown governance posture "${value}" (expected "governed" or "free"); refusing to start under an unintended track`,
  );
}
