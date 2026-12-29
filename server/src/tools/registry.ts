// 工具注册表：定义与执行器成对登记，名称唯一。
// MCP 工具强制命名空间 `mcp.<serverId>.<tool>`——与内置工具同名冒充
// 在注册期就不可能（批 3 威胁面 T-3-11）。

import type { ToolDef, ToolExecutor } from "./types.js";
import {
  buildToolCatalog,
  validateToolMeta,
  type ToolCatalogEntry,
  type ToolCatalogOptions,
} from "./registry-meta.js";

/** 合法风险类（U-4 注册期校验的枚举源，与 sandbox 的 RiskClass 同集）。 */
const RISK_CLASSES: ReadonlySet<string> = new Set(["read", "write", "exec", "external"]);
const TOOL_SOURCES: ReadonlySet<string> = new Set(["builtin", "mcp", "plugin"]);

export interface RegisteredTool {
  def: ToolDef;
  executor: ToolExecutor;
}

export class ToolRegistry {
  protected tools = new Map<string, RegisteredTool>();

  register(def: ToolDef, executor: ToolExecutor): void {
    // loopcont26: 动态构造的定义（MCP/插件 JSON 面）形状先验——
    // 空名/非函数执行器/缺 parameters 此前能注册成功，调用时才
    // 在管线深处爆成无结局异常；serverId/pluginId 只许命名空间
    // 形状（插件 id 本就是反域名带点，点合法；斜杠/空白/首尾点拒）。
    if (!def || typeof def.name !== "string" || !def.name.trim() || /\s/.test(def.name)) {
      throw new Error("ToolRegistry: tool name must be a non-empty string without whitespace");
    }
    if (typeof executor !== "function") {
      throw new Error(`ToolRegistry: tool "${def.name}" executor must be a function`);
    }
    if (!def.parameters || typeof def.parameters !== "object" || Array.isArray(def.parameters)) {
      throw new Error(`ToolRegistry: tool "${def.name}" parameters must be a schema object`);
    }
    for (const [label, id] of [["serverId", def.serverId], ["pluginId", def.pluginId]] as const) {
      if (id !== undefined && (typeof id !== "string" || !id || id.startsWith(".") || id.endsWith(".") || id.includes("..") || id.includes("/") || /\s/.test(id))) {
        throw new Error(`ToolRegistry: tool "${def.name}" ${label} must be a namespace id without slashes or whitespace`);
      }
    }
    if (this.tools.has(def.name)) {
      throw new Error(`ToolRegistry: duplicate tool name "${def.name}"`);
    }
    // 分级校验（T-84 批七，U-4）：riskClass 缺失或枚举外，注册
    // 直接拒绝（fail-closed at register）——不给默认值蒙混。TS
    // 类型管不住动态构造的定义（MCP/插件 JSON 面），运行时必须
    // 再验一道；运行期仍漏网的由管线按 write+ask 兜底。
    if (!RISK_CLASSES.has(def.riskClass as string)) {
      throw new Error(
        `ToolRegistry: tool "${def.name}" has a missing or invalid riskClass (${String(def.riskClass)}); expected one of read/write/exec/external`,
      );
    }
    if (!TOOL_SOURCES.has(def.source as string)) {
      throw new Error(
        `ToolRegistry: tool "${def.name}" has a missing or invalid source (${String(def.source)}); expected one of builtin/mcp/plugin`,
      );
    }
    if (def.source === "mcp") {
      if (!def.serverId) throw new Error(`ToolRegistry: MCP tool "${def.name}" lacks serverId`);
      const expectedPrefix = `mcp.${def.serverId}.`;
      if (!def.name.startsWith(expectedPrefix)) {
        throw new Error(
          `ToolRegistry: MCP tool name "${def.name}" must live under "${expectedPrefix}"`,
        );
      }
    }
    if (def.source === "plugin") {
      if (!def.pluginId) throw new Error(`ToolRegistry: plugin tool "${def.name}" lacks pluginId`);
      const expectedPrefix = `plugin.${def.pluginId}.`;
      if (!def.name.startsWith(expectedPrefix)) {
        throw new Error(
          `ToolRegistry: plugin tool name "${def.name}" must live under "${expectedPrefix}"`,
        );
      }
    }
    // Declared metadata is validated fail-closed (U0/B0): a malformed
    // category or a hand-claimed "ready" availability never registers.
    // Absent metadata is allowed for legacy builtins (catalog marks
    // them unclassified/unclaimable); the unit-test source scan fails
    // CI for any new builtin without a BUILTIN_TOOL_META row.
    if (def.meta !== undefined) {
      const problems = validateToolMeta(def.name, def.meta);
      if (problems.length > 0) {
        throw new Error(`ToolRegistry: invalid tool meta: ${problems.join("; ")}`);
      }
    }
    if (def.source === "builtin" && def.name.includes(".")) {
      throw new Error(`ToolRegistry: builtin tool name "${def.name}" must not contain "."`);
    }
    this.tools.set(def.name, { def, executor });
  }

  /** 注销（批 7 插件贡献回收用）：不存在返回 false，不抛错。 */
  unregister(name: string): boolean {
    return this.tools.delete(name);
  }

  get(name: string): RegisteredTool | undefined {
    return this.tools.get(name);
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  list(): ToolDef[] {
    return [...this.tools.values()].map((entry) => entry.def);
  }

  /**
   * Catalog export (U0/B0): defs joined with registry metadata, the
   * single source for tool-centre UI, framework knowledge and tool
   * search. Read-only; stored defs are not mutated.
   */
  catalog(options: ToolCatalogOptions = {}): ToolCatalogEntry[] {
    return buildToolCatalog(this.list(), options);
  }

  get size(): number {
    return this.tools.size;
  }
}

/**
 * 覆盖层注册表（T-170 链接器一期·框架侧，2026-12-02）：一个 loop 的
 * 私有工具视图——自有条目叠加在 base（进程级全局注册表）之上，读
 * 实时委托 base（全局面后续注册/注销照常可见），写只落自有层、
 * 永不回写 base。run 级 MCP 连接（tools/mcp-run.ts）只注册进本层：
 * 隔离是构造性事实——别的 loop 拿的是 base 或自己的覆盖层，从任
 * 何路径都看不见本层的条目（停批报告 §一.5 全局注册串租户的反面）。
 * 自有条目与 base 同名时自有优先（本 loop 内遮蔽全局同名件，如
 * run 连接 id 与货架服务器 id 撞名时只遮蔽本 loop 的视图）。
 */
export class OverlayToolRegistry extends ToolRegistry {
  constructor(private readonly base: ToolRegistry) {
    super();
  }

  override get(name: string): RegisteredTool | undefined {
    return this.tools.get(name) ?? this.base.get(name);
  }

  override has(name: string): boolean {
    return this.tools.has(name) || this.base.has(name);
  }

  override list(): ToolDef[] {
    const own = [...this.tools.values()].map((entry) => entry.def);
    if (this.tools.size === 0) return this.base.list();
    const shadowed = new Set(own.map((def) => def.name));
    return [...this.base.list().filter((def) => !shadowed.has(def.name)), ...own];
  }

  override get size(): number {
    return this.list().length;
  }

  /** 本层自有条目数（不含 base 委托面；隔离断言/诊断用）。 */
  get ownSize(): number {
    return this.tools.size;
  }

  /** 本层自有条目的定义清单（不含 base 委托面）。 */
  ownList(): ToolDef[] {
    return [...this.tools.values()].map((entry) => entry.def);
  }
}
