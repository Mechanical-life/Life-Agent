// memory 层装配：经批 1 能力缝挂载为 "memory" 服务，依赖 event-log 缝。
// 装配内容：SQLite 存储（<dataDir>/memory）＋抽取/嵌入/整合三模型面
// （全部可选注入，缺席即降级且经 status 可见）＋外部语义记忆供应商
// 只读缝（批 10 · G-61，可选注入、缺省未启用）＋定时整合调度（内核
// Scheduler，触发入既有 schedule 账）。工具注册走 registerTools（与
// browser 层同形态，由装配层在 tools 就绪后调用）。
import { join } from "node:path";
import { ScheduleFireStats, scheduleLogRecorder } from "../kernel/schedule-fire-stats.js";
import { Scheduler } from "../kernel/scheduler.js";
import { type EventLog } from "../kernel/event-log.js";
import { type Host, type PluginOptions } from "../kernel/host.js";
import type { ToolRegistry } from "../tools/registry.js";
import type { ExternalMemoryProvider, ExternalMemoryScopeMode } from "./provider.js";
import { MemoryService, type MemoryServiceOptions } from "./service.js";
import { MemoryStore } from "./store.js";
import { registerMemoryTools } from "./tools.js";
import type { BlockConsolidator, EmbeddingProvider, FactExtractor } from "./types.js";

export interface MemoryPluginOptions {
  dataDir: string;
  extractor?: FactExtractor;
  /** Per-bot 抽取关闭谓词（1.6.3）：透传 MemoryService，见其选项注释。 */
  extractionDisabledForBot?: (botId: string) => boolean;
  embedder?: EmbeddingProvider;
  consolidator?: BlockConsolidator;
  /** 睡眠巩固（W2-08）：透传给 MemoryService 的 dreaming 选项。 */
  dreaming?: MemoryServiceOptions["dreaming"];
  /* —— 外部语义记忆供应商（批 10 · G-61，只读 Recall） ——
   * 缺省不装配；装配了也缺省未启用（出站须显式开，见服务选项口径）。 */
  externalProvider?: ExternalMemoryProvider;
  externalProviderEnabled?: boolean;
  externalScopeMode?: ExternalMemoryScopeMode;
  externalProviderTimeoutMs?: number;
  profileTemplate?: "diary" | "list";
  chunkRetentionMs?: number;
  /** 镜像根目录（W2-22）：缺省 <dataDir>/memory-mirror；显式给则覆盖。 */
  mirrorRoot?: string;
  /** 定时整合：间隔＋目标 bot 清单（记忆按 bot 隔离，调度面必须由装配
   * 显式给出 bot 名单——存储层没有、也不许有跨 bot 枚举口）。
   * dreaming=true 时调度改调睡眠巩固（runDreaming，带变更单）；
   * 缺省仍走既有 consolidate() 兜底整合——同一 bot 只配一条路径
   * （设计 D-8 推荐口径）。 */
  consolidation?: { everyMs: number; botIds: readonly string[]; dreaming?: boolean };
}

export interface MemoryPluginService {
  memory: MemoryService;
  store: MemoryStore;
  registerTools: (registry: ToolRegistry) => void;
  /** 已注册的定时整合调度 id（未配置时为空）。 */
  consolidationScheduleIds: string[];
  /** 定时整合的触发聚合留痕（T-198）：fired 不再逐条落事件日志，
   * 计数与最近触发时刻经此面可查；未配整合调度时为空聚合。 */
  consolidationFireStats: ScheduleFireStats;
}

export interface MemoryPluginHandle {
  options: PluginOptions;
  service: () => MemoryPluginService;
}

export function memoryPlugin(host: Host, pluginOptions: MemoryPluginOptions): MemoryPluginHandle {
  let service: MemoryPluginService | undefined;
  const options: PluginOptions = {
    name: "memory",
    inject: ["event-log"],
    apply: (fiber) => {
      const log = fiber.use<EventLog>("event-log");
      const store = new MemoryStore(join(pluginOptions.dataDir, "memory"));
      const memory = new MemoryService({
        store,
        log,
        ...(pluginOptions.extractor ? { extractor: pluginOptions.extractor } : {}),
        ...(pluginOptions.extractionDisabledForBot
          ? { extractionDisabledForBot: pluginOptions.extractionDisabledForBot }
          : {}),
        ...(pluginOptions.embedder ? { embedder: pluginOptions.embedder } : {}),
        ...(pluginOptions.consolidator ? { consolidator: pluginOptions.consolidator } : {}),
        ...(pluginOptions.profileTemplate ? { profileTemplate: pluginOptions.profileTemplate } : {}),
        ...(pluginOptions.chunkRetentionMs !== undefined
          ? { chunkRetentionMs: pluginOptions.chunkRetentionMs }
          : {}),
        ...(pluginOptions.externalProvider ? { externalProvider: pluginOptions.externalProvider } : {}),
        ...(pluginOptions.externalProviderEnabled !== undefined
          ? { externalProviderEnabled: pluginOptions.externalProviderEnabled }
          : {}),
        ...(pluginOptions.externalScopeMode ? { externalScopeMode: pluginOptions.externalScopeMode } : {}),
        ...(pluginOptions.externalProviderTimeoutMs !== undefined
          ? { externalProviderTimeoutMs: pluginOptions.externalProviderTimeoutMs }
          : {}),
        ...(pluginOptions.dreaming ? { dreaming: pluginOptions.dreaming } : {}),
        mirrorRoot: pluginOptions.mirrorRoot ?? join(pluginOptions.dataDir, "memory-mirror"),
      });
      const scheduleIds: string[] = [];
      let scheduler: Scheduler | undefined;
      // 触发聚合留痕（T-198）：与 server-main 两处调度同接法——
      // fired 只进聚合（落 <dataDir>/schedule-fires-memory.json），
      // registered/cancelled/schedule/error 仍落 "memory" 会话账。
      const fireStats = new ScheduleFireStats({
        filePath: join(pluginOptions.dataDir, "schedule-fires-memory.json"),
      });
      if (pluginOptions.consolidation) {
        const { everyMs, botIds, dreaming } = pluginOptions.consolidation;
        scheduler = new Scheduler({
          record: scheduleLogRecorder({ log, sessionId: "memory", stats: fireStats }),
          onError: (error, id) => {
            log.append("memory", "schedule/error", {
              id,
              error: (error instanceof Error ? error.message : String(error)).slice(0, 200),
            });
          },
        });
        for (const botId of botIds) {
          const id = `memory-consolidate-${botId}`;
          scheduler.every(id, everyMs, () => {
            // loopcont25: 定时整合的异步失败必须落账——此前 void
            // 无 catch，runDreaming/consolidate 一抛错就是 unhandled
            // rejection（Node 缺省可终止进程），且无人知道整合没跑。
            const run = dreaming
              ? memory.runDreaming(botId, { trigger: "scheduled" })
              : memory.consolidate(botId);
            void run.catch((error: unknown) => {
              try {
                log.append("memory", "schedule/error", {
                  id,
                  error: (error instanceof Error ? error.message : String(error)).slice(0, 200),
                });
              } catch {
                // 落账失败只丢账面，不许再抛回调度器。
              }
            });
          });
          scheduleIds.push(id);
        }
      }
      service = {
        memory,
        store,
        registerTools: (registry) => registerMemoryTools(registry, memory),
        consolidationScheduleIds: scheduleIds,
        consolidationFireStats: fireStats,
      };
      host.provide(fiber, "memory", service);
      return () => {
        scheduler?.close();
        store.close();
      };
    },
  };
  return {
    options,
    service: () => {
      if (!service) throw new Error("memory plugin not started yet");
      return service;
    },
  };
}
