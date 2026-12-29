// ssh_exec — open-source stub.
//
// The operator build of this module hardcodes the production SSH targets,
// the dedicated key path, and an allowlist of read-only diagnostics plus
// named deploy scripts. None of that belongs in a public tree, so this
// staged copy ships the same public surface with no targets configured:
// every call is refused loudly instead of silently pretending to work.
// Self-hosters who want this tool should implement their own target
// allowlist, key handling, and approval wiring behind this interface.

import type { ToolRegistry } from "./registry.js";
import { ToolError, type ToolExecutor } from "./types.js";

/** No SSH targets are configured in the open-source build. */
export const SSH_TARGETS = {} as const;
export type SshTargetId = keyof typeof SSH_TARGETS;

export interface SshCommandMatch {
  ok: boolean;
  remoteCommand?: string;
  write?: boolean;
  reason?: string;
}

export function matchSshCommand(_target: SshTargetId, _rawCommand: string): SshCommandMatch {
  return {
    ok: false,
    reason: "ssh_exec has no configured targets in this build; all commands are refused.",
  };
}

export interface SshExecCallEntry {
  target: SshTargetId;
  host: string;
  outcome: "ok" | "refused" | "error";
  exitCode?: number;
}

export interface SshExecOptions {
  keyPath?: string;
  knownHostsPath?: string;
  timeoutMs?: number;
  /** Completion hook for egress accounting: metadata only, never command text. */
  onCall?: (entry: SshExecCallEntry) => void;
}

export function registerSshExecTool(registry: ToolRegistry, _options: SshExecOptions): void {
  const executor: ToolExecutor = async () => {
    throw new ToolError(
      "ssh-exec-not-configured",
      "ssh_exec is not configured in this build: no operator SSH targets are bundled. " +
        "Configure your own allowlisted targets before enabling it.",
    );
  };
  registry.register(
    {
      name: "ssh_exec",
      description:
        "Run an allowlisted diagnostic command on a configured operator server over SSH. " +
        "Not configured in this build: every call is refused until the operator wires up " +
        "their own targets, key, and command allowlist.",
      parameters: {
        type: "object",
        properties: {
          target: { type: "string", description: "Configured target id." },
          command: { type: "string", description: "Allowlisted command to run." },
        },
        required: ["target", "command"],
      },
      source: "builtin",
      riskClass: "exec",
    },
    executor,
  );
}
