// 团队文件导入/导出（SA 迁移批二，M-22）：SA team.js 的框架移植。
// Markdown 团队文件＝一份可手改、可版本管理的名册快照：只带
// 名字/引擎/模型/人设——**永不带凭据**（凭据只经保险库 ref）。
// SA 审计课两条钉死在本实现里：
//   1. persona 块先行解析（块内形似结构行的文本不得劫持结构）；
//   2. 限额在共享正文折入之后整检（不得借共享段绕过人设上限），
//      任一超限整文件响亮拒绝，绝不截断收下；
//   3. 单行字段导出时折行消毒（防伪造 frontmatter 注入）。

export const TEAM_LIMITS = {
  maxBots: 50,
  maxPersonaChars: 20_000,
  maxModelChars: 200,
  maxEngineChars: 64,
  maxNameChars: 200,
  maxTeamNameChars: 200,
  maxFileChars: 1024 * 1024,
} as const;

export interface TeamFileBot {
  name: string;
  engine: string;
  model: string;
  persona: string;
}

export interface TeamFile {
  name: string;
  bots: TeamFileBot[];
}

export function parseTeamFile(md: string, defaultEngine = "echo"): TeamFile {
  const text = String(md || "").replace(/\r\n/g, "\n");
  if (text.length > TEAM_LIMITS.maxFileChars) {
    throw new Error(`team file too large (max ${TEAM_LIMITS.maxFileChars} characters)`);
  }
  const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) throw new Error("team file must start with a --- frontmatter block");
  const fm = m[1] as string;
  const body = m[2] as string;
  const team: TeamFile = { name: "Imported team", bots: [] };
  let cur: TeamFileBot | null = null;
  let inPersona = false;
  for (const line of fm.split("\n")) {
    if (inPersona && cur && (line.trim() === "" || line.startsWith("      "))) {
      cur.persona += (cur.persona ? "\n" : "") + line.replace(/^\s{6}/, "");
      continue;
    }
    inPersona = false;
    if (/^team:\s*/.test(line)) {
      team.name = line.replace(/^team:\s*/, "").trim() || team.name;
      continue;
    }
    if (/^bots:\s*$/.test(line)) continue;
    const item = line.match(/^ {2}-\s*name:\s*(.+)$/);
    if (item) {
      cur = { name: (item[1] as string).trim(), engine: defaultEngine, model: "", persona: "" };
      team.bots.push(cur);
      continue;
    }
    if (!cur) continue;
    const kv = line.match(/^ {4}(engine|model):\s*(.*)$/);
    if (kv) {
      cur[kv[1] as "engine" | "model"] = (kv[2] as string).trim();
      continue;
    }
    if (/^ {4}persona:\s*\|/.test(line)) {
      inPersona = true;
      continue;
    }
  }
  const shared = body.trim();
  if (shared) {
    for (const b of team.bots) b.persona = (b.persona ? b.persona + "\n\n" : "") + shared;
  }
  team.bots = team.bots.filter((b) => b.name);
  if (!team.bots.length) throw new Error("no bots found in team file");
  if (team.name.length > TEAM_LIMITS.maxTeamNameChars) {
    throw new Error(`team name too long (max ${TEAM_LIMITS.maxTeamNameChars} characters)`);
  }
  if (team.bots.length > TEAM_LIMITS.maxBots) {
    throw new Error(`too many bots in team file (max ${TEAM_LIMITS.maxBots})`);
  }
  for (const b of team.bots) {
    if (b.name.length > TEAM_LIMITS.maxNameChars) {
      throw new Error(`bot name too long (max ${TEAM_LIMITS.maxNameChars} characters)`);
    }
    if (String(b.engine || "").length > TEAM_LIMITS.maxEngineChars) {
      throw new Error(`engine name too long (max ${TEAM_LIMITS.maxEngineChars} characters)`);
    }
    if (String(b.model || "").length > TEAM_LIMITS.maxModelChars) {
      throw new Error(`model name too long (max ${TEAM_LIMITS.maxModelChars} characters)`);
    }
    if (String(b.persona || "").length > TEAM_LIMITS.maxPersonaChars) {
      throw new Error(`persona too long for bot "${b.name}" (max ${TEAM_LIMITS.maxPersonaChars} characters)`);
    }
  }
  return team;
}

const oneLine = (v: unknown): string => String(v ?? "").replace(/[\r\n]+/g, " ").trim();

export function serializeTeamFile(name: string, bots: readonly TeamFileBot[]): string {
  const lines = ["---", "team: " + (oneLine(name) || "My team"), "bots:"];
  for (const b of bots) {
    lines.push("  - name: " + oneLine(b.name));
    lines.push("    engine: " + (oneLine(b.engine) || "echo"));
    if (b.model) lines.push("    model: " + oneLine(b.model));
    lines.push("    persona: |");
    for (const l of String(b.persona || "").split("\n")) lines.push("      " + l);
  }
  lines.push("---", "");
  return lines.join("\n");
}
