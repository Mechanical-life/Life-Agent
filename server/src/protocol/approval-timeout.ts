// 审批等待时长的形态分流（T-108 批三十三）：审批有两只必须同值的
// 钟——InterruptHub 的到期自解钟与 ApprovalGuard 的待批 TTL 钟。
// 两钟异值时先到点的那只会单方面落定（hub 已自解、票未过期，或
// 反之），故托管形态放长必须两钟同动。本模块是唯一的形态判定点：管线给
// guard 开票与 ProtocolApprover 给 hub 开中断时都经此解析，装配侧
// 不许再各写一份判断。
// 形态判定沿批三十口径：actor.userId 带托管前缀（bw:）＝托管会话，
// 其余（本地装配 actor、无 actor）一律本地形态——本地缺省不经本模块
// 改动，仍由 AF_APPROVAL_TIMEOUT_MS／1800000 缺省链决定（缺省值
// 本身经 T-84 批三与托管缺省一并放长至 30 分钟：推送到达＋人切回
// 页面裁决的余量按分钟计，120 秒窗不是推送能治的）。
import type { ActorRef } from "../kernel/events.js";
import { isHostedUserId } from "./hosted-ticket.js";

/** 托管形态审批等待缺省（毫秒）：30 分钟——真人收到推送、读长命令、切回页面裁决的余量（T-84 批三放长，原 300 秒）。 */
export const HOSTED_APPROVAL_TIMEOUT_DEFAULT_MS = 1_800_000;

/**
 * 解析某次审批应使用的等待时长覆盖值：托管 actor 返回 hostedMs
 * （装配经 AF_HOSTED_APPROVAL_TIMEOUT_MS 覆盖，缺省
 * HOSTED_APPROVAL_TIMEOUT_DEFAULT_MS）；本地形态返回 undefined＝
 * 沿用既有缺省链。hostedMs 非正/非有限视为未配置，回落缺省——
 * 配置写错不许把审批窗改成 0（那等于托管审批全灭，fail-closed
 * 的方向是回落到已知可用值并由装配侧响亮报错，见 server-main）。
 */
export function approvalTimeoutOverrideFor(
  actor: ActorRef | undefined,
  hostedMs?: number,
): number | undefined {
  if (!isHostedUserId(actor?.userId)) return undefined;
  // 上限 2^31-1（setTimeout 溢出界）、下限 1ms 取整：1e308/0.5 式
  // 配置视为未配置，回落已知可用缺省，不把等待窗改成永恒/瞬时。
  if (
    hostedMs !== undefined &&
    Number.isFinite(hostedMs) &&
    hostedMs >= 1 &&
    hostedMs <= 2_147_483_647
  ) {
    return Math.floor(hostedMs);
  }
  return HOSTED_APPROVAL_TIMEOUT_DEFAULT_MS;
}
