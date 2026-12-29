// 工具参数校验：JSON Schema 子集（自研；仅依赖 runtime/ 叶：
// is-plain-object 的 isRecord 别名 D76、set-own D133、
// unique-values D198）。
// fail-closed 口径：声明了 properties 的对象默认拒绝未声明键；类型、
// 必填、枚举、范围、长度、pattern 任一不过即整体拒绝并逐条给因。
// 管线第一阶段（校验）专用——不过校验的调用不进审批、不执行。
//
// 子集整形（T-230 U4 第三段）：外部 schema（MCP 工具定义、插件清单、
// 入站客户端 tools）入网时原样携带完整 JSON Schema 关键字面，校验器
// 只认下方子集——未知关键字静默忽略、type 数组形静默全过、
// additionalProperties 对象形被读得比原 schema 更严，三者都是「校验
// 语义与声明语义悄悄分叉」。subsetSchema() 在注册/组装期把外部
// schema 映射进子集（映射表见其注释），每处语义降级逐条留痕
// （SchemaSubsetDegradation），调用方落事件/日志——降级必留痕，
// 不许静默。关键字清单 SUBSET_SCHEMA_KEYWORDS 是校验器与整形器
// 共用的唯一真源：校验器新增关键字必须先入清单，整形器据清单
// 判定剥离，两面不许再分叉。

import { isRecord } from "../runtime/is-plain-object.js"; /* D76 */
import { setOwn as setOwn77 } from "../runtime/set-own.js"; /* D133 */
import { uniqueValues } from "../runtime/unique-values.js"; /* D198 */
import { hasOwn } from "../runtime/has-own.js"; /* D201 */
import { objectIs } from "../runtime/object-is.js"; /* D231 */
import { newRegExp } from "../runtime/new-regexp.js"; /* D253 */
import { decodeUriComponent } from "../runtime/decode-uri-component.js"; /* D256 */

/** 校验器子集关键字清单（与 JsonSchema 字段逐一对应）。 */
export const SUBSET_SCHEMA_KEYWORDS = [
  "type",
  "properties",
  "required",
  "items",
  "enum",
  "additionalProperties",
  "minLength",
  "maxLength",
  "minimum",
  "maximum",
  "minItems",
  "maxItems",
  "pattern",
  "description",
  // loop304 human-fit P1-6: examples/default 是纯注解关键字
  // （机器可读示例值/真实缺省），校验器忽略、不参与判定；
  // 入子集清单使外部 schema 整形时透传而非剥离留痕。
  "examples",
  "default",
] as const;

export interface JsonSchema {
  type?: "string" | "number" | "integer" | "boolean" | "object" | "array";
  properties?: Readonly<Record<string, JsonSchema>>;
  required?: readonly string[];
  items?: JsonSchema;
  enum?: readonly unknown[];
  additionalProperties?: boolean;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  pattern?: string;
  description?: string;
  /** 注解：合法示例值（根级为完整参数骨架）；校验器忽略。 */
  examples?: readonly unknown[];
  /** 注解：执行器真实缺省值；校验器忽略、不填参。 */
  default?: unknown;
}

export type ValidationVerdict = { ok: true } | { ok: false; issues: string[] };

/* D112: mcp typeName106 与本面 typeOf 逐字同体双副本收口本
   本体导出 (mcp 本已 import 本模块, 零新边零新文件; 同 D111
   口径): 消费者改名 import 回原名 typeName106, 调用点零改。
   口径逐字保留: null->"null"、数组->"array"、其余 typeof
   (undefined/function/symbol/bigint 原样)。内部接缝, 不进
   tools/index 公共面。 */
export function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function enumEquals77(a: unknown, b: unknown): boolean {
  if (objectIs(a, b)) return true;
  // loop77: enum/const members may be objects/arrays (external MCP
  // schemas); reference equality rejected every legal value.
  if (a && b && typeof a === "object" && typeof b === "object") {
    return stableStringify(a) === stableStringify(b);
  }
  return false;
}
function enumLabel77(item: unknown): string {
  try { return JSON.stringify(item) ?? String(item); } catch { return typeof item; }
}
function check(schema: JsonSchema, value: unknown, path: string, issues: string[], depth = 0): void {
  if (depth > 512) { issues.push(`${path}: nested too deeply to validate`); return; }
  if (schema.enum !== undefined && !schema.enum.some((item) => enumEquals77(item, value))) {
    issues.push(`${path}: must be one of ${schema.enum.map(enumLabel77).join(", ")}`);
    return;
  }
  switch (schema.type) {
    case "string": {
      if (typeof value !== "string") {
        issues.push(`${path}: expected string, got ${typeOf(value)}`);
        return;
      }
      const cpLength = [...value].length;
      if (schema.minLength !== undefined && cpLength < schema.minLength) {
        issues.push(`${path}: shorter than minLength ${schema.minLength}`);
      }
      if (schema.maxLength !== undefined && cpLength > schema.maxLength) {
        issues.push(`${path}: longer than maxLength ${schema.maxLength}`);
      }
      if (schema.pattern !== undefined) {
        // 整形期已剥离不可编译的 pattern；直达校验器的存量 schema
        // 若带坏 pattern，fail-closed 报因，绝不让 RegExp 构造抛错
        // 把校验面打成 500。
        let regex: RegExp | undefined;
        try {
          regex = newRegExp(schema.pattern, /\\[pP]\{/.test(schema.pattern) ? "u" : undefined);
        } catch {
          issues.push(`${path}: schema pattern is not a valid regular expression`);
        }
        if (regex && !regex.test(value)) {
          issues.push(`${path}: does not match pattern ${schema.pattern}`);
        }
      }
      return;
    }
    case "number":
    case "integer": {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        issues.push(`${path}: expected ${schema.type}, got ${typeOf(value)}`);
        return;
      }
      if (schema.type === "integer" && !Number.isInteger(value)) {
        issues.push(`${path}: expected integer, got ${value}`);
      }
      if (schema.minimum !== undefined && value < schema.minimum) {
        issues.push(`${path}: below minimum ${schema.minimum}`);
      }
      if (schema.maximum !== undefined && value > schema.maximum) {
        issues.push(`${path}: above maximum ${schema.maximum}`);
      }
      return;
    }
    case "boolean": {
      if (typeof value !== "boolean") issues.push(`${path}: expected boolean, got ${typeOf(value)}`);
      return;
    }
    case "array": {
      if (!Array.isArray(value)) {
        issues.push(`${path}: expected array, got ${typeOf(value)}`);
        return;
      }
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        issues.push(`${path}: fewer than minItems ${schema.minItems}`);
      }
      if (schema.maxItems !== undefined && value.length > schema.maxItems) {
        issues.push(`${path}: more than maxItems ${schema.maxItems}`);
      }
      if (schema.items) {
        value.forEach((item, index) => check(schema.items!, item, `${path}[${index}]`, issues, depth + 1));
      }
      return;
    }
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        issues.push(`${path}: expected object, got ${typeOf(value)}`);
        return;
      }
      const record = value as Record<string, unknown>;
      for (const key of schema.required ?? []) {
        // loopcont26: `in` 走原型链——required:["toString"] 对 {}
        // 也算在场；只认自有键。
        if (!hasOwn(record, key) || record[key] === undefined) {
          issues.push(`${path}.${key}: required but missing`);
        }
      }
      const properties = schema.properties ?? {};
      for (const [key, item] of Object.entries(record)) {
        // loopcont26: properties["toString"/"constructor"] 会取到
        // Object.prototype 成员冒充子 schema，未声明键借此绕过
        // unknown-property 拒绝；只认自有声明。
        const sub = hasOwn(properties, key)
          ? properties[key]
          : undefined;
        if (sub) {
          check(sub, item, `${path}.${key}`, issues, depth + 1);
        } else if (schema.additionalProperties !== true) {
          issues.push(`${path}.${key}: unknown property (not declared in the tool schema)`);
        }
      }
      return;
    }
    case undefined:
      // 无 type 子 schema＝无约束，这是整形后合法态（T-230 U4
      // 第三段钉死）：外部 schema 的高级构造（anyOf/$ref/not 等）
      // 已在注册/组装期经 subsetSchema 映射进子集或降级留痕，
      // 到校验器这里的无 type 节点只剩「声明即无约束」一种读法
      // （如 {} 或仅带 description/enum——enum 已在上方先行校验）。
      // 不许在此再猜 properties/required 的对象语义：猜了就与
      // 整形口径分叉。未整形的外部 schema 直达此处属调用方漏接
      // 整形，不是校验器的静默全过。
      return;
  }
}

export function validateArgs(schema: JsonSchema, args: unknown): ValidationVerdict {
  const issues: string[] = [];
  check(schema, args, "args", issues);
  return issues.length ? { ok: false, issues } : { ok: true };
}

/** 一处 schema 降级留痕：哪个工具、哪个节点、哪个关键字、怎么处置。 */
export interface SchemaSubsetDegradation {
  tool: string;
  /** 节点路径（根 "$"，子节点 "$.properties.x" / "$.items" 形）。 */
  path: string;
  keyword: string;
  /**
   * 处置：first-branch（anyOf/oneOf 取首支）/ first-non-null（type
   * 数组取首个非 null）/ widened-to-true（additionalProperties 对象
   * 形降 true）/ stripped（format/not/未知关键字剥离）/
   * stripped-invalid（关键字值形状非法剥离）/ merge-conflict-kept-first
   * （allOf 合并不了、保留首值）/ dropped-unconstrained（$ref 解析
   * 不了或超限、false schema、tuple items 降无约束 {}）。
   */
  action: string;
}

export interface SubsetSchemaResult {
  schema: JsonSchema;
  degradations: SchemaSubsetDegradation[];
}

/** $ref 内联嵌套深度上限（防递归 schema 无限展开）。 */
export const SUBSET_REF_MAX_DEPTH = 8;
/** $ref 展开节点总数上限（防分支型递归指数爆）。 */
export const SUBSET_EXPANDED_NODE_MAX = 256;
/** schema 嵌套深度上限（防敌意深嵌套打爆递归栈）。 */
const SUBSET_SCHEMA_MAX_DEPTH = 100;

const SUBSET_TYPES = new Set(["string", "number", "integer", "boolean", "object", "array"]);
const SUBSET_KEYWORD_SET: ReadonlySet<string> = new Set(SUBSET_SCHEMA_KEYWORDS);
/** 无语义损失的等价映射关键字（不记降级）：const→enum、$ref 内联、$defs 容器。 */
const EQUIVALENT_KEYWORDS = new Set(["const", "$ref", "$defs", "definitions"]);

interface SubsetContext {
  tool: string;
  root: unknown;
  degradations: SchemaSubsetDegradation[];
  expandedNodes: number;
}

function note(ctx: SubsetContext, path: string, keyword: string, action: string): void {
  ctx.degradations.push({ tool: ctx.tool, path, keyword, action });
}

/** 本地 JSON Pointer（"#/..."）解析到根 schema 内的目标；外部引用回 undefined。 */
function resolveLocalRef(root: unknown, ref: string): unknown {
  if (ref === "#") return root;
  if (!ref.startsWith("#/")) return undefined;
  let cursor: unknown = root;
  for (const rawSegment of ref.slice(2).split("/")) {
    let segment: string;
    try {
      segment = decodeUriComponent(rawSegment).replace(/~1/g, "/").replace(/~0/g, "~");
    } catch {
      return undefined;
    }
    if (Array.isArray(cursor)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= cursor.length) return undefined;
      cursor = cursor[index];
    } else if (isRecord(cursor)) {
      if (!hasOwn(cursor, segment)) return undefined;
      cursor = cursor[segment];
    } else {
      return undefined;
    }
  }
  return cursor;
}

/**
 * 两份已整形子集 schema 的 AND 合并（allOf 分支、anyOf/oneOf 首支
 * 与同级关键字、$ref 目标与同级关键字共用）：properties 逐键递归
 * 合并、required 取并集、数值界取交集、additionalProperties false
 * 胜 true、enum 取交集、integer 胜 number；合并不了的标量冲突
 * 保留首值并留痕（merge-conflict-kept-first）。
 */
function mergeSubsetSchemas(
  ctx: SubsetContext,
  path: string,
  base: JsonSchema,
  overlay: JsonSchema,
): JsonSchema {
  const merged: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [key, value] of Object.entries(overlay)) {
    const existing = merged[key];
    if (existing === undefined) {
      merged[key] = value;
      continue;
    }
    if (JSON.stringify(existing) === JSON.stringify(value)) continue;
    switch (key) {
      case "properties": {
        const props: Record<string, JsonSchema> = {
          ...(existing as Record<string, JsonSchema>),
        };
        for (const [prop, sub] of Object.entries(value as Record<string, JsonSchema>)) {
          setOwn77(props as Record<string, unknown>, prop,
            hasOwn(props, prop)
              ? mergeSubsetSchemas(ctx, `${path}.properties.${prop}`, props[prop]!, sub)
              : sub);
        }
        merged[key] = props;
        break;
      }
      case "required": {
        merged[key] = uniqueValues([...(existing as string[]), ...(value as string[])]);
        break;
      }
      case "items": {
        merged[key] = mergeSubsetSchemas(
          ctx,
          `${path}.items`,
          existing as JsonSchema,
          value as JsonSchema,
        );
        break;
      }
      case "enum": {
        const intersection = (existing as unknown[]).filter((item) =>
          (value as unknown[]).some((other) => objectIs(item, other)),
        );
        // loop77: empty intersection = no value satisfies both sides;
        // keeping the first enum silently allowed violating values.
        merged[key] = intersection;
        break;
      }
      case "additionalProperties": {
        merged[key] = existing === false || value === false ? false : true;
        break;
      }
      case "type": {
        const pair = new Set([existing, value]);
        if (pair.has("integer") && pair.has("number")) merged[key] = "integer";
        else note(ctx, path, "type", "merge-conflict-kept-first");
        break;
      }
      case "minimum":
      case "minLength":
      case "minItems": {
        merged[key] = Math.max(existing as number, value as number);
        break;
      }
      case "maximum":
      case "maxLength":
      case "maxItems": {
        merged[key] = Math.min(existing as number, value as number);
        break;
      }
      case "description":
      case "examples":
      case "default": {
        break; // 描述/注解保留首份，无语义冲突，不留痕。
      }
      default: {
        note(ctx, path, key, "merge-conflict-kept-first");
        break;
      }
    }
  }
  return merged as JsonSchema;
}

function subsetNode(
  ctx: SubsetContext,
  node: unknown,
  path: string,
  refDepth: number,
  schemaDepth: number,
  inExpansion: boolean,
): JsonSchema {
  if (inExpansion) {
    ctx.expandedNodes++;
    if (ctx.expandedNodes > SUBSET_EXPANDED_NODE_MAX) {
      note(ctx, path, "$ref", "dropped-unconstrained");
      return {};
    }
  }
  if (schemaDepth > SUBSET_SCHEMA_MAX_DEPTH) {
    note(ctx, path, "(depth)", "dropped-unconstrained");
    return {};
  }
  if (node === true) return {};
  if (node === false || !isRecord(node)) {
    note(ctx, path, "(schema)", "dropped-unconstrained");
    return {};
  }

  // —— 组合关键字：先把分支整形成基底，同级关键字作 overlay 合并 ——
  let base: JsonSchema | undefined;
  const siblings: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === "anyOf" || key === "oneOf") {
      if (Array.isArray(value) && value.length > 0) {
        // 取首支：收窄语义（其余分支的合法形态会被校验器拒），
        // 属降级，必须留痕。
        note(ctx, path, key, "first-branch");
        const branch = subsetNode(ctx, value[0], path, refDepth, schemaDepth + 1, inExpansion);
        base = base ? mergeSubsetSchemas(ctx, path, base, branch) : branch;
      } else {
        note(ctx, path, key, "stripped-invalid");
      }
    } else if (key === "allOf") {
      if (Array.isArray(value) && value.length > 0) {
        for (const branchNode of value) {
          const branch = subsetNode(ctx, branchNode, path, refDepth, schemaDepth + 1, inExpansion);
          base = base ? mergeSubsetSchemas(ctx, path, base, branch) : branch;
        }
      } else {
        note(ctx, path, key, "stripped-invalid");
      }
    } else if (key === "$ref") {
      if (typeof value !== "string" || refDepth >= SUBSET_REF_MAX_DEPTH) {
        note(ctx, path, "$ref", "dropped-unconstrained");
        base = base ?? {};
      } else {
        const target = resolveLocalRef(ctx.root, value);
        if (target === undefined) {
          // 外部引用不抓取、解析不了不猜：降无约束并留痕。
          note(ctx, path, "$ref", "dropped-unconstrained");
          base = base ?? {};
        } else {
          const expanded = subsetNode(ctx, target, path, refDepth + 1, schemaDepth + 1, true);
          base = base ? mergeSubsetSchemas(ctx, path, base, expanded) : expanded;
        }
      }
    } else {
      setOwn77(siblings, key, value);
    }
  }

  // —— 同级关键字逐项映射进子集 ——
  const own: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(siblings)) {
    switch (key) {
      case "type": {
        if (typeof value === "string" && SUBSET_TYPES.has(value)) {
          own.type = value;
        } else if (value === "null") {
          // 子集无 null 类型；enum [null] 等价保留，不记降级。
          // loop77: intersect with any enum/const already seen (and the
          // enum/const cases below intersect back) — key order in the
          // source schema must not change the meaning.
          own.enum = own.enum === undefined ? [null]
            : (own.enum as unknown[]).filter((i) => i === null);
        } else if (Array.isArray(value)) {
          const candidates = value.filter(
            (item): item is string => typeof item === "string" && item !== "null",
          );
          const first = candidates.find((item) => SUBSET_TYPES.has(item));
          if (first) {
            note(ctx, path, "type", "first-non-null");
            own.type = first;
          } else if (value.length > 0 && value.every((item) => item === "null")) {
            own.enum = own.enum === undefined ? [null]
              : (own.enum as unknown[]).filter((i) => i === null);
          } else {
            note(ctx, path, "type", "stripped-invalid");
          }
        } else {
          note(ctx, path, "type", "stripped-invalid");
        }
        break;
      }
      case "properties": {
        if (isRecord(value)) {
          const props: Record<string, JsonSchema> = {};
          for (const [prop, sub] of Object.entries(value)) {
            setOwn77(props as Record<string, unknown>, prop, subsetNode(
              ctx,
              sub,
              `${path}.properties.${prop}`,
              refDepth,
              schemaDepth + 1,
              inExpansion,
            ));
          }
          own.properties = props;
        } else {
          note(ctx, path, key, "stripped-invalid");
        }
        break;
      }
      case "required": {
        if (Array.isArray(value)) {
          const names = value.filter((item): item is string => typeof item === "string");
          if (names.length !== value.length) note(ctx, path, key, "stripped-invalid");
          own.required = uniqueValues(names);
        } else {
          note(ctx, path, key, "stripped-invalid");
        }
        break;
      }
      case "items": {
        if (Array.isArray(value)) {
          // tuple 形（旧草案数组 items）：子集无位置语义，降无约束。
          note(ctx, path, key, "dropped-unconstrained");
        } else {
          own.items = subsetNode(ctx, value, `${path}.items`, refDepth, schemaDepth + 1, inExpansion);
        }
        break;
      }
      case "enum": {
        if (Array.isArray(value)) {
          // const 已先行落 enum 时取交集（AND 语义），不覆盖。
          own.enum =
            own.enum === undefined
              ? [...value]
              : (own.enum as unknown[]).filter((item) =>
                  value.some((other) => enumEquals77(item, other)),
                );
        } else note(ctx, path, key, "stripped-invalid");
        break;
      }
      case "const": {
        // 等价映射 enum [const]，不记降级（与既有 enum 并存时取交集
        // 由下方合并统一处理：此处先落 own，合并段再交）。
        // loop77: const ANDs with enum/type-null whichever key came
        // first; a conflict yields enum [] (nothing validates), never
        // a silently widened first-wins enum.
        own.enum = own.enum === undefined ? [value]
          : (own.enum as unknown[]).filter((i) => enumEquals77(i, value));
        break;
      }
      case "additionalProperties": {
        if (typeof value === "boolean") {
          own.additionalProperties = value;
        } else if (isRecord(value)) {
          // 对象形在校验器里会被读成「拒绝未声明键」，比原 schema
          // 更严（原意是「额外键按此 schema 校验」）；降 true 放宽
          // 回不更严的一侧并留痕。
          note(ctx, path, key, "widened-to-true");
          own.additionalProperties = true;
        } else {
          note(ctx, path, key, "stripped-invalid");
        }
        break;
      }
      case "minLength":
      case "maxLength":
      case "minItems":
      case "maxItems": {
        if (typeof value === "number" && Number.isInteger(value) && value >= 0) own[key] = value;
        else note(ctx, path, key, "stripped-invalid");
        break;
      }
      case "minimum":
      case "maximum": {
        if (typeof value === "number" && Number.isFinite(value)) own[key] = value;
        else note(ctx, path, key, "stripped-invalid");
        break;
      }
      case "pattern": {
        if (typeof value === "string") {
          try {
            newRegExp(value, /\\[pP]\{/.test(value) ? "u" : undefined);
            own.pattern = value;
          } catch {
            note(ctx, path, key, "stripped-invalid");
          }
        } else {
          note(ctx, path, key, "stripped-invalid");
        }
        break;
      }
      case "description": {
        if (typeof value === "string") own.description = value;
        else note(ctx, path, key, "stripped-invalid");
        break;
      }
      case "examples": {
        // 注解透传：须为数组（JSON Schema 口径），否则剥离留痕。
        if (Array.isArray(value)) own.examples = [...value];
        else note(ctx, path, key, "stripped-invalid");
        break;
      }
      case "default": {
        // 注解透传：任意 JSON 值（含 null/false/0 都是合法缺省）。
        own.default = value;
        break;
      }
      case "$defs":
      case "definitions": {
        // 容器本身无语义：被引用的定义已在 $ref 处内联，未被引用
        // 的剥离无损失，不记降级。
        break;
      }
      default: {
        // format / not / if-then-else / patternProperties / title /
        // x-* 注解等一切子集外关键字：剥离并留痕（examples/default
        // 自 loop304 起为子集注解关键字，透传不剥离）。
        if (!SUBSET_KEYWORD_SET.has(key) && !EQUIVALENT_KEYWORDS.has(key)) {
          note(ctx, path, key, "stripped");
        }
        break;
      }
    }
  }

  if (!base) return own as JsonSchema;
  return mergeSubsetSchemas(ctx, path, base, own as JsonSchema);
}

/**
 * 外部 JSON Schema → 校验器子集（映射表，T-230 U4 第三段裁定）：
 * anyOf/oneOf 取首支；allOf 合并 properties/required 等（冲突保留
 * 首值留痕）；$ref/$defs 本地内联（深度上限 8、展开节点上限 256，
 * 超限或解析不了降无约束 {} 留痕，防递归爆）；format 剥离；type
 * 数组取首个非 null（纯 null 等价 enum [null]）；additionalProperties
 * 对象形降 true；not 与一切未知关键字剥离；const 等价 enum。
 * 每处语义降级记 {tool,path,keyword,action}，调用方必须落账
 * （事件/日志），不许丢弃 degradations 静默整形。
 */
export function subsetSchema(input: unknown, tool = ""): SubsetSchemaResult {
  const ctx: SubsetContext = { tool, root: input, degradations: [], expandedNodes: 0 };
  const schema = subsetNode(ctx, input, "$", 0, 0, false);
  return { schema, degradations: ctx.degradations };
}

/**
 * 稳定序列化（键递归排序）：参数摘要哈希与审批绑定的输入。
 * loopcont26: 非 JSON 值必须彼此可区分——此前 undefined/NaN/
 * Infinity/函数一律落 "null"，{a:undefined} 与 {a:null} 摘要
 * 相同，审批绑定分不清批的是哪份参数；BigInt 直接抛、循环引用
 * 爆栈，都会把管线打成无结局异常。现各给带类型标记的编码，
 * 循环引用以路径标记收口（不抛、不爆栈）。
 */
export function stableStringify(value: unknown): string {
  const seen = new Set<object>();
  const encode = (v: unknown, depth = 0): string => {
    if (depth > 512) return '"\u0000depth"';
    if (v === undefined) return '"\u0000undefined"';
    if (typeof v === "number" && objectIs(v, -0)) return '"\u0000number:-0"';
    if (v instanceof Date) return `"\u0000date:${v.getTime()}"`;
    if (v instanceof RegExp) return `"\u0000regexp:${v.source}/${v.flags}"`;
    if (v instanceof Map) return `"\u0000map:[${[...v.entries()].map(([k, val]) => `${encode(k, depth + 1)}:${encode(val, depth + 1)}`).join(",")}]"`;
    if (v instanceof Set) return `"\u0000set:[${[...v.values()].map((val) => encode(val, depth + 1)).join(",")}]"`;
    if (typeof v === "bigint") return `"\u0000bigint:${v.toString()}"`;
    if (typeof v === "function" || typeof v === "symbol") {
      return `"\u0000${typeof v}"`;
    }
    if (typeof v === "number" && !Number.isFinite(v)) {
      return `"\u0000number:${String(v)}"`;
    }
    if (Array.isArray(v)) {
      if (seen.has(v)) return '"\u0000circular"';
      seen.add(v);
      const out = `[${v.map((item) => encode(item, depth + 1)).join(",")}]`;
      seen.delete(v);
      return out;
    }
    if (v && typeof v === "object") {
      if (seen.has(v)) return '"\u0000circular"';
      seen.add(v);
      const record = v as Record<string, unknown>;
      const keys = Object.keys(record).sort();
      const out = `{${keys.map((key) => `${JSON.stringify(key)}:${encode(record[key], depth + 1)}`).join(",")}}`;
      seen.delete(v);
      return out;
    }
    return JSON.stringify(v) ?? "null";
  };
  return encode(value);
}
