// 无障碍树裁剪（批 6）：借 Stagehand 的设计（台账 #23，只借设计、
// 实现自研）——把 Accessibility.getFullAXTree 的全量树裁到「可行动
// 元素＋语义锚点」，给每个可行动元素分配稳定引用（e1、e2…），
// 模型据引用 act、据裁剪树 observe；原始全树不进上下文（信噪比纪律）。
// 签名（role＋name＋同签名序号）是动作缓存的键面：页面重载后凭签名
// 在新树里重新定位同一元素，backendDOMNodeId 本身不跨载入稳定。

export interface A11yElement {
  /** 本次 observe 内的引用（e1 起；导航/重新 observe 后重新分配）。 */
  ref: string;
  role: string;
  name: string;
  value?: string;
  backendDOMNodeId?: number;
  /** 同签名序号（同 role＋name 的第几个，0 起）——签名的一部分。 */
  ordinal: number;
  depth: number;
}

export interface PrunedTree {
  elements: A11yElement[];
  /** 给模型的紧凑序列化（缩进表层级，引用内嵌）。 */
  text: string;
  /** 页面纯文本摘要的来源行（heading/text 节点），extract 复用。 */
  textNodes: string[];
}

interface AxNode {
  nodeId?: string;
  backendDOMNodeId?: number;
  ignored?: boolean;
  role?: { value?: string };
  name?: { value?: string };
  properties?: { name: string; value?: { value?: unknown } }[];
  childIds?: string[];
}

const ACTIONABLE_ROLES = new Set([
  "link", "button", "textbox", "searchbox", "checkbox", "radio", "combobox",
  "listbox", "option", "menuitem", "menuitemcheckbox", "menuitemradio",
  "tab", "switch", "slider", "spinbutton", "menu", "treeitem",
]);
const CONTEXT_ROLES = new Set(["heading", "StaticText", "paragraph", "listitem", "cell", "columnheader", "rowheader"]);
const MAX_TEXT_NODES = 120;
const MAX_ELEMENTS = 200;

function propValue(node: AxNode, name: string): unknown {
  return node.properties?.find((prop) => prop.name === name)?.value?.value;
}

/** 把 CDP 的 AX 节点数组裁剪为 PrunedTree（纯函数，unit 可测）。 */
export function pruneAxTree(nodes: readonly AxNode[]): PrunedTree {
  const byId = new Map<string, AxNode>();
  for (const node of nodes) {
    if (node.nodeId) byId.set(node.nodeId, node);
  }
  const childIdsOf = new Set<string>();
  for (const node of nodes) {
    for (const child of node.childIds ?? []) childIdsOf.add(child);
  }
  const roots = nodes.filter((node) => node.nodeId && !childIdsOf.has(node.nodeId));
  const elements: A11yElement[] = [];
  const textNodes: string[] = [];
  const lines: string[] = [];
  const signatureCounts = new Map<string, number>();

  const visit = (node: AxNode, depth: number): void => {
    // ignored 节点（如 html/body 结构包装层，role=none）只跳过自身
    // 发射——其子节点仍是真实内容，必须继续遍历（Chromium 语义）。
    const role = typeof node.role?.value === "string" ? node.role.value : "";
    const name = typeof node.name?.value === "string" ? node.name.value.trim() : "";
    let emitted = false;
    if (!node.ignored && ACTIONABLE_ROLES.has(role) && elements.length < MAX_ELEMENTS) {
      const signature = `${role}\n${name}`;
      const ordinal = signatureCounts.get(signature) ?? 0;
      signatureCounts.set(signature, ordinal + 1);
      const ref = `e${elements.length + 1}`;
      const valueRaw = propValue(node, "value");
      const element: A11yElement = {
        ref,
        role,
        name,
        ordinal,
        depth,
        ...(typeof valueRaw === "string" && valueRaw ? { value: valueRaw } : {}),
        ...(typeof node.backendDOMNodeId === "number"
          ? { backendDOMNodeId: node.backendDOMNodeId }
          : {}),
      };
      elements.push(element);
      const indent = "  ".repeat(Math.min(depth, 8));
      lines.push(`${indent}[${ref}] ${role}${name ? ` "${name}"` : ""}${element.value ? ` = "${element.value}"` : ""}`);
      emitted = true;
    } else if (!node.ignored && CONTEXT_ROLES.has(role) && name) {
      if (textNodes.length < MAX_TEXT_NODES) {
        textNodes.push(name);
        const indent = "  ".repeat(Math.min(depth, 8));
        lines.push(`${indent}${role === "heading" ? "# " : ""}${name}`);
        emitted = true;
      }
    }
    void emitted;
    for (const childId of node.childIds ?? []) {
      const child = byId.get(childId);
      if (child) visit(child, depth + 1);
    }
  };
  for (const root of roots) visit(root, 0);
  return { elements, text: lines.join("\n"), textNodes };
}

/** 元素签名（动作缓存键）：role＋name＋同签名序号。 */
export function elementSignature(element: Pick<A11yElement, "role" | "name" | "ordinal">): string {
  return `${element.role}\n${element.name}\n${element.ordinal}`;
}

/** 在新树里按签名找元素（缓存重定位用）。 */
export function findBySignature(tree: PrunedTree, signature: string): A11yElement | undefined {
  return tree.elements.find((element) => elementSignature(element) === signature);
}

/**
 * 登录表单在 AX 树里不可靠定位（密码框的 role 同为 textbox），故登录
 * 三件（用户名/密码/提交）的定位在 session 层以 DOM `type=password`
 * 复核为准（见 session.ts 的 detectLoginForm）；本模块只管树面。
 */
