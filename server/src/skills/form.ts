// 技能结构化启动表单（T-231 B6）：技能可在 SKILL.md frontmatter
// 用单行 JSON 声明 launch-form（字段/类型/必填/选项/模板），站点
// 按 schema 渲染启动面，提交把表单值填入模板组装成一条用户消息
// 走现行 send 链。纪律：
//   - schema 严格校验：未知键/未知类型/越界一律非法，非法不拒
//     技能注册、降级为纯对话启动并明示 formError（不许假表单）；
//   - 表单不产生新权限面：凭据/令牌类字段（键名或标签命中敏感
//     词表、或 password 类型）整表非法；
//   - 模板占位符只许引用已声明字段，必填字段必须被模板引用
//     （填了不用＝假字段）；
//   - 组装是纯函数：值校验（必填/选项/长度/数值界）与模板填充
//     同一份口径，站点客户端镜像同一校验、服务端投影再校验。

export const SKILL_FORM_FIELDS_CAP = 8;
export const SKILL_FORM_TEMPLATE_CAP = 2000;

export type SkillFormFieldType = "text" | "textarea" | "select" | "segment" | "number";

export interface SkillFormField {
  key: string;
  label: string;
  type: SkillFormFieldType;
  required: boolean;
  options?: string[];
  placeholder?: string;
  maxLength?: number;
  min?: number;
  max?: number;
}

export interface SkillFormSchema {
  version: 1;
  template: string;
  fields: SkillFormField[];
}

export interface SkillFormParse {
  form: SkillFormSchema | null;
  /** 非法声明的原因（人话短句）；无声明或合法时为 null。 */
  formError: string | null;
}

const FIELD_TYPES: ReadonlySet<string> = new Set(["text", "textarea", "select", "segment", "number"]);
const FIELD_KEYS: ReadonlySet<string> = new Set([
  "key", "label", "type", "required", "options", "placeholder", "maxLength", "min", "max",
]);
const FORM_KEYS: ReadonlySet<string> = new Set(["version", "template", "fields"]);
const KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;
// 凭据类字段词表：键名或标签命中即整表非法——启动表单只收任务
// 参数，永不收秘密（秘密走保险库/审批，不走技能表单）。
const SENSITIVE_RE =
  /password|pass[_ -]?word|passwd|pwd|cookie|bearer|access[_ -]?key|secret|token|credential|api[_ -]?key|private[_ -]?key|otp|verification code|seed phrase|mnemonic|access code|signing key|\bauth\b|\bpin\b|密码|口令|密钥|令牌|凭据|验证码|短信码|私钥|助记词|种子短语|银行卡/i;

/* loop104: sensitive-word check runs on NFKC + invisible-stripped text
   and on a separator-compacted copy, so fullwidth ｐａｓｓｗｏｒｄ,
   zero-width pass\u200bword and spaced 密 码 cannot walk past the
   credential-field ban while rendering readably in the UI. */
function isSensitiveText(s: string): boolean {
  const norm = s.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF\u2060\u00AD\u202A-\u202E\u2066-\u2069]/g, "");
  if (SENSITIVE_RE.test(norm)) return true;
  const compact = norm.replace(/[\s_-]+/g, "");
  return /password|passwd|cookie|bearer|accesskey|secret|token|credential|apikey|privatekey|seedphrase|密码|口令|密钥|令牌|凭据|验证码|短信码|私钥|助记词|种子短语|银行卡/i.test(compact);
}

const SINGLE_LINE_BAD_RE = /[\u0000-\u001f\u007f\u202A-\u202E\u2066-\u2069]/;

function fail(formError: string): SkillFormParse {
  return { form: null, formError };
}

/** 从 frontmatter 解析 launch-form 声明；无声明返回双 null。 */
export function parseSkillForm(fm: Record<string, string | string[]>): SkillFormParse {
  const raw = fm["launch-form"] ?? fm["launch_form"];
  if (raw === undefined) return { form: null, formError: null };
  if (typeof raw !== "string" || !raw.trim()) return fail("launch-form must be a single-line JSON object");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return fail("launch-form is not valid JSON");
  }
  return validateSkillForm(parsed);
}

/** 校验一份已解析的 schema 对象（站点投影复用同一口径的镜像）。 */
export function validateSkillForm(parsed: unknown): SkillFormParse {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return fail("launch-form must be a JSON object");
  }
  const obj = parsed as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!FORM_KEYS.has(key)) return fail(`launch-form has unknown key "${key}"`);
  }
  if (obj.version !== 1) return fail("launch-form version must be 1");
  const template = obj.template;
  if (typeof template !== "string" || !template.trim() || template.length > SKILL_FORM_TEMPLATE_CAP) {
    return fail("launch-form template is required (max 2000 chars)");
  }
  if (!Array.isArray(obj.fields) || obj.fields.length === 0 || obj.fields.length > SKILL_FORM_FIELDS_CAP) {
    return fail(`launch-form fields must be 1-${SKILL_FORM_FIELDS_CAP} entries`);
  }
  const fields: SkillFormField[] = [];
  const seenKeys = new Set<string>();
  for (const entry of obj.fields) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return fail("launch-form field must be an object");
    const f = entry as Record<string, unknown>;
    for (const key of Object.keys(f)) {
      if (!FIELD_KEYS.has(key)) return fail(`launch-form field has unknown key "${key}"`);
    }
    const key = f.key;
    const label = f.label;
    const type = f.type;
    if (typeof key !== "string" || !KEY_RE.test(key)) return fail("launch-form field key must be [a-z][a-z0-9_]{0,31}");
    if (seenKeys.has(key)) return fail(`launch-form field key "${key}" is duplicated`);
    seenKeys.add(key);
    if (typeof label !== "string" || !label.trim() || label.length > 60) {
      return fail(`launch-form field "${key}" label is required (max 60 chars)`);
    }
    if (isSensitiveText(key) || isSensitiveText(label) || SINGLE_LINE_BAD_RE.test(label)) {
      return fail(`launch-form field "${key}" looks like a credential field; launch forms never collect secrets`);
    }
    if (typeof type !== "string" || !FIELD_TYPES.has(type)) {
      return fail(`launch-form field "${key}" type must be text/textarea/select/segment/number`);
    }
    const field: SkillFormField = {
      key,
      label: label.trim(),
      type: type as SkillFormFieldType,
      required: f.required === true,
    };
    if (f.required !== undefined && typeof f.required !== "boolean") {
      return fail(`launch-form field "${key}" required must be boolean`);
    }
    if (type === "select" || type === "segment") {
      if (!Array.isArray(f.options) || f.options.length < 2 || f.options.length > 8) {
        return fail(`launch-form field "${key}" options must be 2-8 entries`);
      }
      const options: string[] = [];
      for (const option of f.options) {
        if (typeof option !== "string" || !option.trim() || option.trim().length > 40) {
          return fail(`launch-form field "${key}" option must be 1-40 chars`);
        }
        const trimmed = option.trim();
        if (isSensitiveText(trimmed) || SINGLE_LINE_BAD_RE.test(trimmed)) {
          return fail(`launch-form field "${key}" looks like a credential field; launch forms never collect secrets`);
        }
        if (options.includes(trimmed)) return fail(`launch-form field "${key}" options are duplicated`);
        options.push(trimmed);
      }
      field.options = options;
    } else if (f.options !== undefined) {
      return fail(`launch-form field "${key}" options only apply to select/segment`);
    }
    if (f.placeholder !== undefined) {
      if (typeof f.placeholder !== "string" || f.placeholder.length > 80) {
        return fail(`launch-form field "${key}" placeholder must be at most 80 chars`);
      }
      if (isSensitiveText(f.placeholder) || SINGLE_LINE_BAD_RE.test(f.placeholder)) {
        return fail(`launch-form field "${key}" looks like a credential field; launch forms never collect secrets`);
      }
      field.placeholder = f.placeholder;
    }
    if (f.maxLength !== undefined) {
      if (type !== "text" && type !== "textarea") return fail(`launch-form field "${key}" maxLength only applies to text/textarea`);
      if (!Number.isInteger(f.maxLength) || (f.maxLength as number) < 1 || (f.maxLength as number) > 2000) {
        return fail(`launch-form field "${key}" maxLength must be 1-2000`);
      }
      field.maxLength = f.maxLength as number;
    }
    for (const bound of ["min", "max"] as const) {
      if (f[bound] !== undefined) {
        if (type !== "number") return fail(`launch-form field "${key}" ${bound} only applies to number`);
        if (typeof f[bound] !== "number" || !Number.isFinite(f[bound])) {
          return fail(`launch-form field "${key}" ${bound} must be a finite number`);
        }
        field[bound] = f[bound] as number;
      }
    }
    if (field.min !== undefined && field.max !== undefined && field.min > field.max) {
      return fail(`launch-form field "${key}" min exceeds max`);
    }
    fields.push(field);
  }
  // 模板以用户消息身份发送：命令符号开头会触发命令面（/buy 商店
  // 流、/myApi 配置面、# 派活…），启动表单只许组装普通对话消息。
  if (/^[\s\u200B-\u200D\uFEFF\u2060]*[\/$#@+]/.test(template)) {
    return fail("launch-form template must not start with a command symbol (/ $ # @ +)");
  }
  if (isSensitiveText(template)) {
    return fail("launch-form template looks like it solicits a credential; launch forms never collect secrets");
  }
  const referenced = new Set<string>();
  let placeholderCount = 0;
  const openCount = (template.match(/\{\{/g) ?? []).length;
  for (const m of template.matchAll(/\{\{\s*([a-z][a-z0-9_]{0,31})\s*\}\}/g)) {
    referenced.add(m[1] as string);
    placeholderCount++;
  }
  if (placeholderCount > 32) return fail("launch-form template has too many placeholders (max 32)");
  if (openCount !== placeholderCount) return fail("launch-form template has a malformed placeholder");
  for (const key of referenced) {
    if (!seenKeys.has(key)) return fail(`launch-form template references undeclared field "${key}"`);
  }
  for (const field of fields) {
    if (!referenced.has(field.key)) {
      return fail(`launch-form field "${field.key}" is not used by the template`);
    }
  }
  return { form: { version: 1, template, fields }, formError: null };
}

export interface SkillFormAssemble {
  ok: boolean;
  text?: string;
  /** 首个校验失败的字段 key 与原因（人话短句）。 */
  errorKey?: string;
  error?: string;
}

/**
 * 把表单值填入模板组装启动消息。必填缺项/选项外/超长/数值越界
 * 响亮失败并指明字段；可选空字段占位符填空串。值一律按纯文本
 * 填入，不做任何转义魔法——组装结果就是一条普通用户消息。
 */
export function assembleSkillForm(
  form: SkillFormSchema,
  values: Record<string, unknown>,
): SkillFormAssemble {
  const clean = new Map<string, string>();
  for (const field of form.fields) {
    const raw = values?.[field.key];
    if (raw !== undefined && raw !== null && typeof raw !== "string" && typeof raw !== "number") {
      return { ok: false, errorKey: field.key, error: `${field.label} must be text` };
    }
    if (typeof raw === "number" && !Number.isFinite(raw)) {
      return { ok: false, errorKey: field.key, error: `${field.label} must be a number` };
    }
    const text = raw === undefined || raw === null ? "" : String(raw).trim();
    if (!text) {
      if (field.required) return { ok: false, errorKey: field.key, error: `${field.label} is required` };
      clean.set(field.key, "");
      continue;
    }
    if ((field.type === "select" || field.type === "segment") && !(field.options ?? []).includes(text)) {
      return { ok: false, errorKey: field.key, error: `${field.label} must be one of the listed options` };
    }
    if (field.type === "number") {
      if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text)) {
        return { ok: false, errorKey: field.key, error: `${field.label} must be a number` };
      }
      const n = Number(text);
      if (!Number.isFinite(n)) return { ok: false, errorKey: field.key, error: `${field.label} must be a number` };
      if (field.min !== undefined && n < field.min) return { ok: false, errorKey: field.key, error: `${field.label} must be at least ${field.min}` };
      if (field.max !== undefined && n > field.max) return { ok: false, errorKey: field.key, error: `${field.label} must be at most ${field.max}` };
      clean.set(field.key, String(n));
      continue;
    }
    const cap = field.maxLength ?? (field.type === "textarea" ? 2000 : 200);
    if ([...text].length > cap) return { ok: false, errorKey: field.key, error: `${field.label} is too long (max ${cap} chars)` };
    clean.set(field.key, text);
  }
  const text = form.template
    .replace(/\{\{\s*([a-z][a-z0-9_]{0,31})\s*\}\}/g, (_all, key: string) => clean.get(key) ?? "")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
  if (!text) return { ok: false, error: "assembled launch message is empty" };
  /* loop104: the template rule alone is not enough — a template that
     is just {{field}} let the field VALUE assemble into a command
     message (/buy…, @所有人…, #上交…). The assembled text is what
     rides the send chain, so it gets the same leading-symbol ban. */
  if (/^[\s\u200B-\u200D\uFEFF\u2060]*[\/$#@+]/.test(text)) {
    return { ok: false, error: "assembled launch message must not start with a command symbol (/ $ # @ +)" };
  }
  if ([...text].length > 8000) return { ok: false, error: "assembled launch message is too long (max 8000 chars)" };
  return { ok: true, text };
}
