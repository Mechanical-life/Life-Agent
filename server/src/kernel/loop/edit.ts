// 编辑模型（批 4；定版 §2.1/调研 R4 §6.5）：SEARCH/REPLACE 为主格式、
// 整文件为兜底，格式按模型登记。`code_edit` 工具与内置 file_edit 的
// 分工：file_edit 是裸的精确替换；code_edit 是**带硬门的编程编辑**——
// ①锚点必须唯一命中（多命中/零命中结构化报错，不猜）；②语法门：候选
// 内容先过语法校验，**校验不过不落盘**，错误结构化回给模型自纠；
// ③落盘后回显改动摘要。格式裁定由 edit-bench 双格式对照成绩登记
// （T-230 U5 接线）：系统提示只教登记格式，工具面 description 如实
// 声明两种载荷都收（执行器不按登记格式拒载荷——登记是引导不是
// 硬门，file_edit 旁路恒在，硬门收益有限，U5 裁定不做）。
import { execFile } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WorkspaceError, type WorkspaceGuard } from "../../sandbox/workspace.js";
import { ToolError, type ToolExecutor } from "../../tools/types.js";
import type { ToolRegistry } from "../../tools/registry.js";
import { trackWildcardKey } from "../../access/model-key.js";
import type { EditFormat } from "../../access/capabilities.js";

export type { EditFormat };

/** 按模型登记编辑格式（键 "vendor/track/model"，支持 "vendor/track/*"）。 */
export class EditFormatRegistry {
  private formats = new Map<string, EditFormat>();

  register(modelKey: string, format: EditFormat): void {
    this.formats.set(modelKey, format);
  }

  /** 未登记者默认主格式 search-replace（定版口径）。通配键经共享
   * 解析派生（T-230 U2 R6），型号含斜杠不截假轨。 */
  formatFor(modelKey: string): EditFormat {
    const exact = this.formats.get(modelKey);
    if (exact) return exact;
    const wildcard = trackWildcardKey(modelKey);
    if (wildcard) {
      const registered = this.formats.get(wildcard);
      if (registered) return registered;
    }
    return "search-replace";
  }
}

export interface SyntaxVerdict {
  ok: boolean;
  error?: string;
}

const SYNTAX_CHECK_EXTENSIONS = new Set([".js", ".mjs", ".cjs"]);

/**
 * 语法门：JS 家族以 `node --check` 在临时文件上校验（不执行代码）；
 * JSON 以 JSON.parse 校验；其余扩展名不在本门范围（ok＋note），项目级
 * 校验由 run_tests 承担。临时文件在系统 tmp、用后即删。
 */
export async function syntaxCheck(path: string, content: string): Promise<SyntaxVerdict> {
  const lower = path.toLowerCase();
  if (lower.endsWith(".json")) {
    try {
      JSON.parse(content);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: `invalid JSON: ${error instanceof Error ? error.message : String(error)}` };
    }
  }
  const extension = [...SYNTAX_CHECK_EXTENSIONS].find((ext) => lower.endsWith(ext));
  if (!extension) return { ok: true };
  const probe = join(tmpdir(), `af-syntax-${process.pid}-${Math.random().toString(36).slice(2)}${extension}`);
  writeFileSync(probe, content, "utf8");
  try {
    const failure = await new Promise<string | null>((resolve) => {
      execFile(process.execPath, ["--check", probe], (error, _stdout, stderr) => {
        resolve(error ? String(stderr || error.message) : null);
      });
    });
    if (failure) {
      // 临时文件路径换回逻辑路径，错误才对模型有意义。
      return { ok: false, error: failure.split(probe).join(path).trim().split("\n").slice(0, 6).join("\n") };
    }
    return { ok: true };
  } finally {
    rmSync(probe, { force: true });
  }
}

export interface CodeEditDeps {
  guard: WorkspaceGuard;
}

/** code_edit 的执行器（登记进工具注册表后与内置工具同管线同审批）。 */
export function createCodeEditExecutor(deps: CodeEditDeps): ToolExecutor {
  const { guard } = deps;
  return async (args) => {
    const path = String(args.path);
    const hasSearch = typeof args.search === "string";
    const hasContent = typeof args.content === "string";
    if (hasSearch === hasContent) {
      throw new ToolError(
        "edit-shape",
        "provide exactly one form: {search, replace} for a targeted edit or {content} for a whole-file write",
      );
    }
    let abs: string;
    try {
      abs = guard.resolveWrite(path);
    } catch (error) {
      if (error instanceof WorkspaceError) throw new ToolError(error.code, error.message);
      throw error;
    }
    let next: string;
    let summary: string;
    if (hasSearch) {
      const search = String(args.search);
      const replace = String(args.replace ?? "");
      if (!existsSync(abs)) throw new ToolError("not-found", `file not found: ${path}`);
      const current = readFileSync(abs, "utf8");
      const occurrences = search === "" ? 0 : current.split(search).length - 1;
      if (occurrences === 0) {
        throw new ToolError(
          "edit-anchor-missing",
          `search text does not occur in ${path}; no edit applied — re-read the file and anchor on its exact current content`,
        );
      }
      if (occurrences > 1) {
        throw new ToolError(
          "edit-anchor-ambiguous",
          `search text occurs ${occurrences} times in ${path}; refusing to guess — widen the anchor until it is unique`,
        );
      }
      next = current.replace(search, replace);
      summary = `edited ${guard.relative(abs)} (search/replace, ${search.split("\n").length} lines → ${replace.split("\n").length} lines)`;
    } else {
      next = String(args.content);
      summary = `${existsSync(abs) ? "rewrote" : "created"} ${guard.relative(abs)} (whole file, ${next.split("\n").length} lines)`;
    }
    const verdict = await syntaxCheck(path, next);
    if (!verdict.ok) {
      throw new ToolError(
        "syntax-gate",
        `edit NOT applied: candidate content for ${path} fails the syntax gate:\n${verdict.error}\nFix the edit and retry.`,
      );
    }
    writeFileSync(abs, next, "utf8");
    return { text: `${summary}; syntax gate passed` };
  };
}

/** 把 code_edit 登记进注册表（已登记则跳过，工厂可重复调用）。 */
export function registerCodeEditTool(registry: ToolRegistry, deps: CodeEditDeps): boolean {
  if (registry.has("code_edit")) return false;
  registry.register(
    {
      name: "code_edit",
      description:
        "Edit code with hard gates: either {path, search, replace} (search must match exactly once) or {path, content} (whole file). The edit is syntax-checked before it lands; a failing edit is not applied.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", minLength: 1 },
          search: { type: "string", minLength: 1 },
          replace: { type: "string" },
          content: { type: "string", maxLength: 1024 * 1024 },
        },
        required: ["path"],
      },
      source: "builtin",
      riskClass: "write",
    },
    createCodeEditExecutor(deps),
  );
  return true;
}
