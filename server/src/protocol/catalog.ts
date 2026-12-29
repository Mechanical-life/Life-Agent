// Fixed Schema 组件目录（批 5，生成式 UI 第三档的注册机制）：
// agent 只能从**预注册**目录里挑组件并按其 props schema 供数据，
// 目录外不生成、不下发组件代码（定版 §2.3 三档纪律）。
// 渲染请求经 render_ui 工具进入：目录校验通过才入 protocol/render
// 账并下发前端；不通过以工具错误回写，模型据此自纠。
import { EventTypes } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import { ToolError } from "../tools/types.js";
import { validateArgs, type JsonSchema } from "../tools/validate.js";
import { type ToolRegistry } from "../tools/registry.js";

export interface CatalogComponent {
  id: string;
  description: string;
  /** 入参 schema（JSON Schema 子集，与工具参数同校验器）。 */
  propsSchema: JsonSchema;
}

export type RenderVerdict =
  | { ok: true; component: CatalogComponent }
  | { ok: false; issues: string[] };

export class ComponentCatalog {
  private readonly components = new Map<string, CatalogComponent>();

  register(component: CatalogComponent): void {
    if (!/^[a-z][a-z0-9-]*$/.test(component.id)) {
      throw new Error(`ComponentCatalog: invalid component id "${component.id}"`);
    }
    if (this.components.has(component.id)) {
      throw new Error(`ComponentCatalog: duplicate component id "${component.id}"`);
    }
    this.components.set(component.id, component);
  }

  has(id: string): boolean {
    return this.components.has(id);
  }

  get(id: string): CatalogComponent | undefined {
    return this.components.get(id);
  }

  /** 目录 id 清单（进共享状态的 catalog 视图，顺序＝注册顺序）。 */
  ids(): string[] {
    return [...this.components.keys()];
  }

  list(): CatalogComponent[] {
    return [...this.components.values()];
  }

  /** 渲染请求校验：组件必须在目录内、入参必须合其 schema。 */
  validateRender(componentId: unknown, props: unknown): RenderVerdict {
    if (typeof componentId !== "string" || !componentId) {
      return { ok: false, issues: ["component must be a non-empty string"] };
    }
    const component = this.components.get(componentId);
    if (!component) {
      return {
        ok: false,
        issues: [
          `component "${componentId}" is not in the registered catalog (catalog: ${this.ids().join(", ") || "empty"}); unregistered components are never rendered`,
        ],
      };
    }
    if (!props || typeof props !== "object" || Array.isArray(props)) {
      return { ok: false, issues: ["props must be a plain object"] };
    }
    const verdict = validateArgs(component.propsSchema, props as Record<string, unknown>);
    if (!verdict.ok) return { ok: false, issues: verdict.issues };
    return { ok: true, component };
  }
}

/** 首批目录组件（壳级通用件；扩容是后续批次的事，本批只落机制）。 */
export const DEFAULT_COMPONENTS: readonly CatalogComponent[] = [
  {
    id: "notice-card",
    description: "一条带标题的提示卡（info/warn 两种语气）。",
    propsSchema: {
      type: "object",
      additionalProperties: false,
      required: ["title", "body"],
      properties: {
        title: { type: "string" },
        body: { type: "string" },
        tone: { type: "string", enum: ["info", "warn"] },
      },
    },
  },
  {
    id: "kv-card",
    description: "键值汇总卡：把一组事实以键值行呈现。",
    propsSchema: {
      type: "object",
      additionalProperties: false,
      required: ["title", "entries"],
      properties: {
        title: { type: "string" },
        entries: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["k", "v"],
            properties: { k: { type: "string" }, v: { type: "string" } },
          },
        },
      },
    },
  },
  {
    id: "link-card",
    description: "链接卡：标题＋URL＋可选说明。",
    propsSchema: {
      type: "object",
      additionalProperties: false,
      required: ["title", "url"],
      properties: {
        title: { type: "string" },
        url: { type: "string" },
        description: { type: "string" },
      },
    },
  },
] as const;

export function createDefaultCatalog(): ComponentCatalog {
  const catalog = new ComponentCatalog();
  for (const component of DEFAULT_COMPONENTS) catalog.register(component);
  return catalog;
}

/**
 * 把 render_ui 工具注册进工具注册表（riskClass=read：无工作区副作用，
 * 策略默认放行；其效果是入账＋下发渲染事件，不是执行任意代码）。
 * 目录外/入参不合 → ToolError 回写，模型自纠；成功 → protocol/render 入账。
 */
export function registerRenderTool(
  registry: ToolRegistry,
  deps: { catalog: ComponentCatalog; log: EventLog },
): void {
  registry.register(
    {
      name: "render_ui",
      description:
        "Render a pre-registered UI component card for the user. Only components from the fixed catalog are allowed; props must match the component schema.",
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["component", "props"],
        properties: {
          component: { type: "string" },
          // props 是自由袋：由目标组件的 Fixed Schema 在执行器内校验，
          // 工具层 schema 必须显式开放（校验器默认封闭未声明属性）。
          props: { type: "object", additionalProperties: true },
        },
      },
      source: "builtin",
      riskClass: "read",
    },
    async (args, context) => {
      const verdict = deps.catalog.validateRender(args.component, args.props);
      if (!verdict.ok) {
        throw new ToolError(
          "render-rejected",
          `render_ui rejected: ${verdict.issues.join("; ")}`,
        );
      }
      deps.log.append(
        context.sessionId,
        EventTypes.ProtocolRender,
        { component: verdict.component.id, props: args.props, callId: context.callId },
        context.actor,
      );
      return { text: `Rendered component "${verdict.component.id}" for the user.` };
    },
  );
}
