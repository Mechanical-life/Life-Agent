// 审批卡人话摘要（SA 迁移批一，M-06）：对位 SA shell-summary.js
// （条 118-2 的裁定）——审批卡上只许出现「分类短语＋结构旗标」，
// **原始命令/代码正文永不上卡**：批准的人要能看懂将要发生什么，
// 但卡面不是原文的泄漏面。分类只看命令段的头词与重定向算子，
// 不看参数值（写目标等参数值一律不进摘要）。
// 本模块产出管线 summary 的「人话形态」；tools/pipeline.ts 的
// summarize() 在 shell_exec/code_run 上改走本模块，其余工具沿
// 既有「工具名＋关键参数」形态（文件路径属工作区内相对面，与
// SA 工具行口径一致）。

import { OSINT_SITES } from "../access/osint-sites-data.js";

const MAX_SUMMARY_CHARS = 160;

/** 结构旗标（顺序钉死，与 SA FLAG_ORDER 同口径：删/网/装/写）。 */
export type SummaryFlag = "deletes" | "network" | "installs" | "writes";

const DELETE_HEADS = new Set(["rm", "rmdir", "shred", "truncate"]);
const NET_HEADS = new Set(["curl", "wget", "nc", "ncat", "ssh", "scp", "sftp", "ftp", "telnet"]);
const WRITE_HEADS = new Set(["tee", "cp", "mv", "mkdir", "touch", "dd", "ln", "install"]);
const INSTALL_HEADS = new Set(["npm", "pnpm", "yarn", "pip", "pip3", "apt", "apt-get", "brew", "gem", "cargo", "go"]);

/** 头词→人话动作短语（固定词表；不在表内回落「run a command」）。 */
const HEAD_PHRASES: Record<string, string> = {
  ls: "list files",
  cat: "read a file",
  head: "read a file",
  tail: "read a file",
  grep: "search file contents",
  rg: "search file contents",
  find: "find files",
  pwd: "show the working directory",
  echo: "print text",
  printf: "print text",
  git: "work with the git repository",
  npm: "work with the node package setup",
  pnpm: "work with the node package setup",
  yarn: "work with the node package setup",
  node: "run a node script",
  python3: "run a python script",
  python: "run a python script",
  pip: "work with python packages",
  pip3: "work with python packages",
  make: "build the project",
  cargo: "work with the rust project",
  go: "work with the go project",
  curl: "fetch from the network",
  wget: "fetch from the network",
  rm: "delete files",
  rmdir: "delete a directory",
  cp: "copy files",
  mv: "move or rename files",
  mkdir: "create a directory",
  touch: "create or update a file",
  sed: "edit file contents in place",
  awk: "process text",
  tar: "work with an archive",
  zip: "pack an archive",
  unzip: "unpack an archive",
  chmod: "change file permissions",
  chown: "change file ownership",
  kill: "stop a process",
  ps: "list processes",
  env: "show environment variables",
  export: "set an environment variable",
  test: "check a condition",
  bash: "run a shell script",
  sh: "run a shell script",
  zsh: "run a shell script",
  docker: "work with docker containers",
  systemctl: "work with system services",
  npx: "fetch and run a package",
  uv: "work with python packages",
  pipx: "work with python packages",
  poetry: "work with python packages",
};

function tokenize(segment: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: string | null = null;
  for (const ch of segment) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur) {
        out.push(cur);
        cur = "";
      }
      continue;
    }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/** 命令段头词与次词：跳过 VAR=val 前缀与 sudo，头词取可执行名（去路径）。 */
const WRAPPER_ARG_FLAGS77: Record<string, Set<string>> = {
  sudo: new Set(["-u", "-g", "-h", "-p", "-C", "-T", "-D", "--user", "--group", "--host", "--prompt", "--chdir"]),
  env: new Set(["-u", "--unset", "-C", "--chdir", "-S", "--split-string"]),
  nice: new Set(["-n", "--adjustment"]),
  timeout: new Set(["-k", "--kill-after", "-s", "--signal"]),
  xargs: new Set(["-I", "-i", "-n", "-P", "-L", "-s", "-d", "-a", "-E", "-e", "--max-args", "--max-procs", "--max-lines", "--max-chars", "--delimiter", "--arg-file", "--eof", "--replace"]),
  stdbuf: new Set(["-i", "-o", "-e", "--input", "--output", "--error"]),
  ionice: new Set(["-c", "-n", "-p", "--class", "--data", "--pid"]),
};
const WRAPPERS77 = new Set(["sudo", "env", "nice", "nohup", "command", "exec", "builtin", "time", "setsid", "busybox", "stdbuf", "ionice", "xargs"]);
function segmentHead(segment: string): { head: string; second: string; tokens: string[]; headIndex: number } {
  const tokens = tokenize(segment);
  let i = 0;
  // loop77: shell grouping/keyword prefixes and wrappers hid the real
  // head from the approval card ("(rm x)", "then rm x", "sudo -u bob
  // rm x", "env FOO=1 rm x", "timeout 5 rm x" all read as benign).
  for (;;) {
    while (i < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i] as string)) i++;
    const raw = (tokens[i] ?? "").replace(/^[({!]+/, "").replace(/^\\/, "");
    const word = (raw.split("/").pop() ?? "").toLowerCase();
    if (["then", "do", "else", "elif"].includes(word)) { i++; continue; }
    if (word === "timeout") {
      i++;
      while (i < tokens.length && (tokens[i] as string).startsWith("-")) {
        const flag = tokens[i] as string; i++;
        if (WRAPPER_ARG_FLAGS77.timeout!.has(flag) && !flag.includes("=")) i++;
      }
      if (i < tokens.length && /^[0-9.]+[smhd]?$/.test(tokens[i] as string)) i++;
      continue;
    }
    if (WRAPPERS77.has(word)) {
      i++;
      const argFlags = WRAPPER_ARG_FLAGS77[word];
      while (i < tokens.length && (tokens[i] as string).startsWith("-") && tokens[i] !== "-") {
        const flag = tokens[i] as string; i++;
        if (argFlags?.has(flag) && !flag.includes("=")) i++;
      }
      continue;
    }
    break;
  }
  const rawHead = (tokens[i] ?? "").replace(/^[({!]+/, "").replace(/^\\/, "");
  return {
    head: (rawHead.split("/").pop() ?? "").toLowerCase(),
    second: (tokens[i + 1] ?? "").toLowerCase(),
    tokens: tokens.slice(i),
    headIndex: i,
  };
}

/** 粗分段：&&、||、;、| 切分（引号内的算子不切，与 SA 口径一致地保守）。 */
function splitSegments(command: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: string | null = null;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i] as string;
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if ((ch === "&" && command[i + 1] === "&") || (ch === "|" && command[i + 1] === "|")) {
      out.push(cur);
      cur = "";
      i++;
      continue;
    }
    if (ch === ";" || ch === "|" || ch === "\n" || ch === "\r") {
      out.push(cur);
      cur = "";
      continue;
    }
    // loop77: a bare & backgrounds a whole second command; >& and &>
    // are redirections, not separators.
    if (ch === "&" && command[i - 1] !== ">" && command[i + 1] !== ">") {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

export interface ShellSummary {
  /** 人话短语（上卡正文）。 */
  phrase: string;
  flags: SummaryFlag[];
  segments: number;
}

/** shell 命令的人话摘要：首段分类短语＋全段结构旗标＋段数。 */
function innerCommands77(command: string): string[] {
  // loop77: $(...), backticks and `bash -c '...'` run real commands
  // the card must flag ("echo $(rm -rf x)" read as "print text").
  const out: string[] = [];
  for (let i = 0; i < command.length; i++) {
    if (command[i] === "$" && command[i + 1] === "(" && command[i + 2] !== "(") {
      let depth = 1; let j = i + 2;
      while (j < command.length && depth > 0) {
        if (command[j] === "(") depth++;
        else if (command[j] === ")") depth--;
        j++;
      }
      out.push(command.slice(i + 2, depth === 0 ? j - 1 : j));
      i = j - 1;
    } else if (command[i] === "`") {
      const end = command.indexOf("`", i + 1);
      if (end > i) { out.push(command.slice(i + 1, end)); i = end; }
    }
  }
  return out;
}
export function summarizeShellCommand(command: string): ShellSummary {
  const text = String(command ?? "");
  const segments = splitSegments(text);
  const heads = segments.map(segmentHead);
  // Inner commands contribute flags (and shell -c bodies), not phrases.
  const innerHeads: ReturnType<typeof segmentHead>[] = [];
  const queue = [...innerCommands77(text)];
  for (const { head, tokens } of heads) {
    if (["bash", "sh", "zsh", "dash"].includes(head)) {
      const cAt = tokens.findIndex((t) => t === "-c" || /^-[a-z]*c[a-z]*$/.test(t));
      if (cAt >= 0 && tokens[cAt + 1]) queue.push(tokens[cAt + 1] as string);
    }
  }
  while (queue.length && innerHeads.length < 32) {
    const inner = queue.shift() as string;
    for (const seg of splitSegments(inner)) innerHeads.push(segmentHead(seg));
    queue.push(...innerCommands77(inner));
  }
  const flags = new Set<SummaryFlag>();
  [...heads, ...innerHeads].forEach(({ head, second, tokens }) => {
    const rest = tokens.slice(1).map((t) => t.toLowerCase());
    if (DELETE_HEADS.has(head)) flags.add("deletes");
    if (NET_HEADS.has(head)) flags.add("network");
    if (WRITE_HEADS.has(head)) flags.add("writes");
    if (INSTALL_HEADS.has(head) && (second === "install" || second === "add" || second === "i")) {
      flags.add("installs");
    }
    if (head === "npx" || head === "bunx") { flags.add("network"); flags.add("installs"); }
    if ((head === "uv" && rest[0] === "pip" && rest[1] === "install") ||
        (head === "uv" && (second === "add" || second === "sync")) ||
        (head === "pipx" && second === "install") ||
        (head === "poetry" && (second === "add" || second === "install"))) flags.add("installs");
    if ((head === "python" || head === "python3") && rest[0] === "-m" && rest[1] === "pip" && rest[2] === "install") flags.add("installs");
    if (head === "sed" && rest.some((t) => t === "-i" || t.startsWith("-i") || t === "--in-place")) flags.add("writes");
    if (head === "find") {
      if (rest.includes("-delete")) flags.add("deletes");
      const execAt = rest.findIndex((t) => t === "-exec" || t === "-execdir");
      if (execAt >= 0) {
        const inner = (rest[execAt + 1] ?? "").split("/").pop() ?? "";
        if (DELETE_HEADS.has(inner)) flags.add("deletes");
        if (NET_HEADS.has(inner)) flags.add("network");
        if (WRITE_HEADS.has(inner)) flags.add("writes");
      }
    }
    if (head === "git") {
      if (["clean", "rm"].includes(second)) flags.add("deletes");
      if (second === "reset" && rest.includes("--hard")) flags.add("deletes");
      if (["push", "fetch", "pull", "clone", "ls-remote"].includes(second)) flags.add("network");
      if (["checkout", "restore", "mv", "commit", "merge", "rebase", "stash"].includes(second)) flags.add("writes");
    }
    if (head === "docker" && ["rm", "rmi", "prune"].includes(second)) flags.add("deletes");
    if (head === "tar" && rest.some((t) => /^-[a-z]*x/.test(t) || t === "-x")) flags.add("writes");
    if (head === "unzip") flags.add("writes");
  });
  // 重定向写：只看算子、不看目标值（SA 卡面契约）。loop77: quote-aware
  // and attached forms count ("echo hi>file" writes; "echo 'a > b'"
  // does not; fd dups and /dev/null are not writes).
  const unquoted = text.replace(/'[^']*'/g, "''").replace(/"([^"\\]|\\.)*"/g, '""');
  for (const m of unquoted.matchAll(/(?:^|[\s;&|])(?:\d*>>?|&>>?)\s*([^\s;&|]+)/g)) {
    const target = m[1] as string;
    if (target.startsWith("&") || target === "/dev/null") continue;
    flags.add("writes");
  }
  for (const m of unquoted.matchAll(/[^\s;&|<>=](>>?)([^\s;&|]+)/g)) {
    const target = m[2] as string;
    if (target.startsWith("&") || target === "/dev/null") continue;
    flags.add("writes");
  }
  const order: SummaryFlag[] = ["deletes", "network", "installs", "writes"];
  const sortedFlags = order.filter((f) => flags.has(f));
  const firstHead = heads[0]?.head ?? "";
  let phrase = HEAD_PHRASES[firstHead] ?? "run a command";
  // 安装类把首语义说清（npm install … → install packages）。
  if (sortedFlags.includes("installs") && (firstHead === "npm" || firstHead === "pnpm" || firstHead === "yarn" || firstHead === "pip" || firstHead === "pip3")) {
    phrase = "install packages";
  }
  if (segments.length > 1) phrase += ` (+${segments.length - 1} more step${segments.length > 2 ? "s" : ""})`;
  if (sortedFlags.length) phrase += ` — ${sortedFlags.join(", ")}`;
  return { phrase, flags: sortedFlags, segments: segments.length };
}

/** code_run 的人话摘要：只说语言与行数，代码正文永不上卡。 */
export function summarizeCodeRun(language: string, code: string): string {
  const lines = String(code ?? "").split("\n").length;
  return `run a ${language} snippet (${lines} line${lines === 1 ? "" : "s"})`;
}

/**
 * 管线 summary 的人话形态分发：shell_exec/code_run 走本模块；
 * 其余工具返回 undefined（调用方沿既有形态）。
 */
export function plainLanguageSummary(tool: string, args: Record<string, unknown>): string | undefined {
  if (tool === "shell_exec" && typeof args.command === "string") {
    const { phrase } = summarizeShellCommand(args.command);
    return `shell_exec — ${phrase}`.slice(0, MAX_SUMMARY_CHARS);
  }
  if (tool === "code_run" && typeof args.code === "string") {
    const language = typeof args.language === "string" && /^[A-Za-z][A-Za-z0-9+#.-]{0,19}$/.test(args.language)
      ? args.language : "code";
    return `code_run — ${summarizeCodeRun(language, args.code)}`.slice(0, MAX_SUMMARY_CHARS);
  }
  if (tool === "osint_username_search") {
    // T-34：卡面只给人话——查谁、查多少站、只判存在性不读内容；
    // 站点 URL 列表与参数原文永不上卡（条 51/53 纪律）。
    // loop77: the username is the one model-supplied string on the
    // card; quotes/newlines in it must not forge card text.
    const username = (typeof args.username === "string" ? args.username : "?")
      .replace(/["\u0000-\u001f\u007f]/g, "").slice(0, 64) || "?";
    const count = Array.isArray(args.sites) && args.sites.length ? args.sites.length : OSINT_SITES.length;
    return `osint_username_search — check whether the username "${username}" is registered on ${count} public websites (existence probes only, no profile content is read)`.slice(0, MAX_SUMMARY_CHARS);
  }
  return undefined;
}
