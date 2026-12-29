// 五官插件后端装配注册（接续批 C-M01 语音克隆插件后端／C-E02 插件档视觉转接）。
//
// 缺口定性（本批施工前实查）：契约层两件都已就位——语音侧
// PluginToolSpeechBackend（Q5 权利门＋B3 费率）、视觉侧 EyeRelay
// 契约＋证据桥适配器——但全仓只有单测构造它们，装配层没有注册
// 点：插件就算声明了后端也没有任何路径被接进 UtteranceService
// 的后端表／eye 的 relay 槽。本文件即注册点本体：
//
// - 语音：pluginSpeechBackendResolver 按 manifest 的
//   contributions.speechBackend 声明逐调用现构造后端（经
//   LazySlotBackendMap 的 plugin 解析口注入）；声明缺失/插件不
//   在册＝回 undefined，speak 如实报 backend-not-wired。
// - 视觉：createSensesVisionRelay 是惰性复合 relay——每次调用
//   当刻枚举在册插件的 visionRelay 声明；缺省证据桥优先（设计
//   §2.6 定版），env AF_VISION_RELAY_PREFERENCE=plugin-first 时
//   插件优先、证据桥兜底。插件转接的产出同样过
//   assertRelayComplete 双返回校验（证据＋原图 ref 缺一即失败），
//   不许插件档绕过契约。
//
// Q5 边界如实：框架钉的是「声明在场且合法」（清单校验期拒无声
// 明/非法声明）；授权证明原件的人工审核在站点侧市场终审，不在
// 本注册点——注册点只认已过清单校验的在册记录。

import type { PluginHost } from "../plugins/host.js";
import {
  PluginToolSpeechBackend,
  type SpeechBackend,
} from "./speech-backends.js";
import {
  assertRelayComplete,
  createEvidenceBridgeRelay,
  EyeRelayError,
  type EyeRelay,
  type EyeRelayInput,
  type EyeRelayResult,
} from "./eye-relay.js";
import type { ImageDescriber } from "../kernel/loop/types.js";

/** 插件语音后端解析器（LazySlotBackendMap 的 resolvePlugin 注入形态）。 */
export function pluginSpeechBackendResolver(
  host: PluginHost,
): (pluginId: string) => SpeechBackend | undefined {
  return (pluginId: string) => {
    const record = host.get(pluginId);
    const decl = record?.manifest.contributions.speechBackend;
    if (!record || !decl) return undefined;
    return new PluginToolSpeechBackend({
      pluginId,
      voiceRights: decl.voiceRights,
      creditsPer1000Chars: decl.creditsPer1000Chars,
      // 后端契约的 callTool 收全名（plugin.<id>.<tool>）：拆名后
      // 经宿主公开口调用（全套调用期复核不绕）。
      callTool: async (name, args) => {
        const match = /^plugin\.([^.]+)\.(.+)$/.exec(name);
        if (!match || match[1] !== pluginId) {
          throw new Error(`plugin speech backend call name "${name}" does not belong to plugin "${pluginId}"`);
        }
        return host.callPluginTool(pluginId, match[2]!, args);
      },
      ready: () => {
        const live = host.get(pluginId);
        return live
          ? { ready: true, detail: `plugin "${pluginId}" speech backend (declared in manifest)` }
          : { ready: false, detail: `plugin "${pluginId}" is not installed` };
      },
    });
  };
}

/** 在册插件里第一个声明 visionRelay 的插件 id（当刻枚举，不缓存）。 */
export function findVisionRelayPluginId(host: PluginHost): string | undefined {
  for (const record of host.list()) {
    if (record.manifest.contributions.visionRelay) return record.id;
  }
  return undefined;
}

/** 单个插件的视觉转接 relay：调 vision_relay 工具取证据，双返回校验同契约。 */
export function createPluginVisionRelay(host: PluginHost, pluginId: string): EyeRelay {
  return {
    async relay(input: EyeRelayInput): Promise<EyeRelayResult> {
      if (!input.imageRef) {
        throw new EyeRelayError(
          "relay-incomplete",
          "plugin vision relay cannot run: the image has no published ref in this assembly, so the dual-return contract (evidence + original image ref) cannot be honored",
        );
      }
      const result = await host.callPluginTool(pluginId, "vision_relay", {
        imageDataUrl: input.imageDataUrl,
        ...(input.question ? { question: input.question } : {}),
      });
      // 工具回文形态两许：纯文本＝证据本体；JSON {"evidence": …}
      // ＝结构化证据。其余形状（JSON 无 evidence）按纯文本处理，
      // 由 assertRelayComplete 的非空校验兜底判失败。
      let evidence = result.text;
      try {
        const parsed = JSON.parse(result.text) as { evidence?: unknown };
        if (typeof parsed?.evidence === "string" && parsed.evidence.trim()) evidence = parsed.evidence;
      } catch {
        // 非 JSON 即纯文本证据，原样用。
      }
      return assertRelayComplete({ evidence, imageRef: input.imageRef });
    },
  };
}

/**
 * 复合视觉转接（装配注入 eye 的 relay 槽）：证据桥缺省优先；
 * preference="plugin-first" 且有插件声明时插件优先、插件失败
 * 回落证据桥（回落留痕在错误链：两边都失败时抛插件侧错误并附
 * 桥侧错误信息，不许静默吞一侧）。
 */
export function createSensesVisionRelay(deps: {
  host: PluginHost;
  describe: ImageDescriber;
  preference?: string;
}): EyeRelay {
  const bridge = createEvidenceBridgeRelay({ describe: deps.describe });
  const pluginFirst = deps.preference === "plugin-first";
  return {
    async relay(input: EyeRelayInput): Promise<EyeRelayResult> {
      const pluginId = findVisionRelayPluginId(deps.host);
      if (!pluginFirst || !pluginId) return bridge.relay(input);
      try {
        return await createPluginVisionRelay(deps.host, pluginId).relay(input);
      } catch (pluginError) {
        try {
          return await bridge.relay(input);
        } catch (bridgeError) {
          throw new EyeRelayError(
            "relay-failed",
            `plugin vision relay (${pluginId}) failed: ${pluginError instanceof Error ? pluginError.message : String(pluginError)}; evidence bridge fallback also failed: ${bridgeError instanceof Error ? bridgeError.message : String(bridgeError)}`,
          );
        }
      }
    },
  };
}
