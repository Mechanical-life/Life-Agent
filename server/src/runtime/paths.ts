// 桌面路径解析（批 10）：Bot Work 在用户设备上的落点——数据目录、
// 日志目录与各平台的服务注册目录。全部函数为纯函数：平台/环境/主目录
// 显式入参，不读 process 全局——这样在 Linux 构建机上也能为 Windows/
// macOS 生成与断言正确路径（部署侧真机验证是另一回事，见批次口径）。
// 路径拼接按**目标平台**的分隔符走（win32 用反斜杠），不借宿主的
// node:path——宿主分隔符与目标平台无关。

export type DesktopPlatform = "win32" | "darwin" | "linux";

export function currentPlatform(): DesktopPlatform {
  if (process.platform === "win32") return "win32";
  if (process.platform === "darwin") return "darwin";
  return "linux";
}

export function platformSeparator(platform: DesktopPlatform): string {
  return platform === "win32" ? "\\" : "/";
}

/** 按目标平台分隔符拼接路径段：首段的根语义（盘符根 C:\ 或 POSIX /）保留，段内分隔符归一到目标平台。 */
export function joinForPlatform(platform: DesktopPlatform, ...parts: string[]): string {
  const sep = platformSeparator(platform);
  const rest = [...parts];
  let prefix = "";
  const first = rest[0];
  if (first !== undefined && platform === "win32" && /^[A-Za-z]:/u.test(first)) {
    prefix = `${first.slice(0, 2)}${sep}`;
    rest[0] = first.slice(2);
  } else if (first !== undefined && platform !== "win32" && first.startsWith("/")) {
    prefix = sep;
    rest[0] = first.slice(1);
  }
  const cleaned = rest
    .map((part) => part.replace(/[\\/]+/gu, sep).replace(/^[/\\]+|[/\\]+$/gu, ""))
    .filter((part) => part.length > 0);
  return prefix + cleaned.join(sep);
}

export interface PathEnv {
  [key: string]: string | undefined;
}

/**
 * 默认数据目录（可被 --data-dir / BOTWORK_DATA_DIR 覆盖，见 entry.ts）：
 * - Windows：%LOCALAPPDATA%\BotWork（缺 env 时回落 ~/AppData/Local/BotWork）
 * - macOS：~/Library/Application Support/BotWork
 * - Linux：$XDG_DATA_HOME/botwork（缺 env 时 ~/.local/share/botwork）
 */
export function resolveDataDir(platform: DesktopPlatform, env: PathEnv, homeDir: string): string {
  if (platform === "win32") {
    const localAppData = env.LOCALAPPDATA;
    if (localAppData) return joinForPlatform(platform, localAppData, "BotWork");
    return joinForPlatform(platform, homeDir, "AppData", "Local", "BotWork");
  }
  if (platform === "darwin") {
    return joinForPlatform(platform, homeDir, "Library", "Application Support", "BotWork");
  }
  const xdgData = env.XDG_DATA_HOME;
  if (xdgData) return joinForPlatform(platform, xdgData, "botwork");
  return joinForPlatform(platform, homeDir, ".local", "share", "botwork");
}

/** 守护进程日志目录（常驻进程的 stdout/stderr 落点）：<dataDir>/logs。 */
export function resolveLogsDir(platform: DesktopPlatform, dataDir: string): string {
  return joinForPlatform(platform, dataDir, "logs");
}

/** Linux systemd user unit 目录：$XDG_CONFIG_HOME/systemd/user（缺 env 时 ~/.config/systemd/user）。 */
export function resolveSystemdUserDir(env: PathEnv, homeDir: string): string {
  const xdgConfig = env.XDG_CONFIG_HOME;
  const base = xdgConfig ? xdgConfig : joinForPlatform("linux", homeDir, ".config");
  return joinForPlatform("linux", base, "systemd", "user");
}

/** macOS LaunchAgent 目录：~/Library/LaunchAgents。 */
export function resolveLaunchAgentsDir(homeDir: string): string {
  return joinForPlatform("darwin", homeDir, "Library", "LaunchAgents");
}
