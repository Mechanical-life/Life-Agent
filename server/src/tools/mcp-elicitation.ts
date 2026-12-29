// Elicitation, URL mode only for anything sensitive (OAuth etc.).
//
// Rule (Liam-approved): credentials NEVER travel through the client.
// Form-mode elicitation that asks for credential-shaped fields is
// refused outright; the server must use URL mode, where the user
// interacts directly with the authorization server in a browser and
// BotWork only ever sees: the URL to present, and a completion signal
// carrying no credential material.
//
// Lifecycle: create (validate URL, bind to task+caller+connection,
// mint one-time state, set expiry) -> present to user with consent
// card -> user completes in browser -> completion validated
// (state match, not expired, not replayed, same caller/connection)
// -> task may resume. Every failure is fail-closed and distinct.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { McpTaskError, ownerKey, type CallerIdentity } from "./mcp-tasks.js";

export const DEFAULT_ELICITATION_TTL_MS = 600_000; // 10 minutes
export const MAX_ELICITATION_TTL_MS = 1_800_000;   // 30 minutes hard cap

const SENSITIVE_FIELD = /password|passwd|secret|token|api[-_]?key|credential|private[-_]?key|otp|pin\b/i;

export interface ElicitationCreateParams {
  mode?: string;
  message?: string;
  url?: string;
  elicitationId?: string;
  /** Form-mode schema (requestedSchema) — inspected only to refuse
   *  credential collection through the client. */
  requestedSchema?: { properties?: Record<string, unknown> };
  [key: string]: unknown;
}

export interface PendingElicitation {
  elicitationId: string;
  taskId: string;
  owner: string;
  connectionId: string;
  /** Host only — full URL (with OAuth params) is presented to the
   *  user once and never persisted or logged. */
  urlHost: string;
  message: string;
  /** sha256 of the one-time state; the raw state exists only in the
   *  presented URL / completion callback, never at rest. */
  stateHash: string;
  createdAt: number;
  expiresAt: number;
  consumedAt?: number;
}

export interface ElicitationStore {
  save(record: PendingElicitation): Promise<void>;
  get(elicitationId: string): Promise<PendingElicitation | undefined>;
  update(record: PendingElicitation): Promise<void>;
  delete(elicitationId: string): Promise<void>;
}

export class InMemoryElicitationStore implements ElicitationStore {
  private readonly rows = new Map<string, PendingElicitation>();
  async save(r: PendingElicitation): Promise<void> { this.rows.set(r.elicitationId, { ...r }); }
  async get(id: string): Promise<PendingElicitation | undefined> {
    const r = this.rows.get(id);
    return r ? { ...r } : undefined;
  }
  async update(r: PendingElicitation): Promise<void> { this.rows.set(r.elicitationId, { ...r }); }
  async delete(id: string): Promise<void> { this.rows.delete(id); }
}

/** Validate an elicitation URL before it is ever shown to a user. */
export function validateElicitationUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new McpTaskError("elicitation-url-invalid", "elicitation url is not a valid URL");
  }
  if (url.protocol !== "https:") {
    throw new McpTaskError(
      "elicitation-url-invalid",
      `elicitation url protocol "${url.protocol}" is refused — OAuth/credential flows require https`,
    );
  }
  if (url.username || url.password) {
    throw new McpTaskError("elicitation-url-invalid", "elicitation url must not embed credentials");
  }
  if (!url.hostname) throw new McpTaskError("elicitation-url-invalid", "elicitation url has no host");
  return url;
}

export interface CreatedElicitation {
  elicitationId: string;
  /** URL to present to the user (state appended). Show once; do not log. */
  presentUrl: string;
  urlHost: string;
  message: string;
  expiresAt: number;
}

export class ElicitationService {
  private readonly store: ElicitationStore;
  private readonly now: () => number;
  constructor(store: ElicitationStore, options: { now?: () => number } = {}) {
    this.store = store;
    this.now = options.now ?? Date.now;
  }

  /**
   * Handle elicitation/create. Only URL mode is accepted here;
   * form mode is refused (non-sensitive form elicitation, if ever
   * wanted, is a separate channel — it must not share this door,
   * or a server could downgrade an OAuth ask into a password form).
   */
  async create(
    params: ElicitationCreateParams,
    binding: { taskId: string; caller: CallerIdentity; ttlMs?: number },
  ): Promise<CreatedElicitation> {
    if (params.mode !== "url") {
      const fields = Object.keys(params.requestedSchema?.properties ?? {});
      const sensitive = fields.filter((f) => SENSITIVE_FIELD.test(f));
      throw new McpTaskError(
        "elicitation-form-refused",
        sensitive.length > 0
          ? `form-mode elicitation asking for credential fields (${sensitive.join(", ")}) is refused — credentials never pass through the client; use URL mode`
          : "only URL-mode elicitation is supported on this channel; form mode is refused",
      );
    }
    if (typeof params.message !== "string" || !params.message.trim()) {
      throw new McpTaskError("elicitation-invalid", "elicitation message is required (shown to the user for consent)");
    }
    if (typeof params.url !== "string" || !params.url) {
      throw new McpTaskError("elicitation-invalid", "URL-mode elicitation requires a url");
    }
    const url = validateElicitationUrl(params.url);
    const elicitationId =
      typeof params.elicitationId === "string" && params.elicitationId
        ? params.elicitationId
        : `elic-${randomBytes(12).toString("hex")}`;
    if (await this.store.get(elicitationId)) {
      throw new McpTaskError("elicitation-exists", `elicitation ${elicitationId} already exists`);
    }
    const ttlMs = Math.min(binding.ttlMs ?? DEFAULT_ELICITATION_TTL_MS, MAX_ELICITATION_TTL_MS);
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      throw new McpTaskError("elicitation-invalid", "elicitation ttl must be positive");
    }
    // One-time state: binds this browser round-trip to this task and
    // caller. Appended to the presented URL; only its hash is stored.
    const state = randomBytes(32).toString("base64url");
    url.searchParams.set("state", state);
    const now = this.now();
    await this.store.save({
      elicitationId,
      taskId: binding.taskId,
      owner: ownerKey(binding.caller),
      connectionId: binding.caller.connectionId,
      urlHost: url.hostname,
      message: params.message.trim(),
      stateHash: createHash("sha256").update(state).digest("hex"),
      createdAt: now,
      expiresAt: now + ttlMs,
    });
    return {
      elicitationId,
      presentUrl: url.toString(),
      urlHost: url.hostname,
      message: params.message.trim(),
      expiresAt: now + ttlMs,
    };
  }

  /**
   * Validate a completion (notifications/elicitation/complete or the
   * browser return). Checks, in order: exists, same owner+connection,
   * not expired, not already consumed (one-time), state matches
   * (constant-time). Any credential-shaped field in the completion
   * payload is refused — completion carries proof of *finishing*,
   * never the credential itself. On success the record is consumed
   * before returning, so a replay races against a spent record.
   */
  async complete(
    elicitationId: string,
    presentedState: string,
    caller: CallerIdentity,
    payload: Record<string, unknown> = {},
  ): Promise<PendingElicitation> {
    for (const key of Object.keys(payload)) {
      if (SENSITIVE_FIELD.test(key) || /^(code|access_token|refresh_token|id_token)$/i.test(key)) {
        throw new McpTaskError(
          "elicitation-credential-refused",
          `elicitation completion must not carry "${key}" — credentials never pass through the client`,
        );
      }
    }
    const record = await this.store.get(elicitationId);
    if (!record || record.owner !== ownerKey(caller) || record.connectionId !== caller.connectionId) {
      throw new McpTaskError("elicitation-not-found", `elicitation ${elicitationId} not found`);
    }
    if (record.consumedAt !== undefined) {
      throw new McpTaskError("elicitation-replayed", `elicitation ${elicitationId} was already completed; state is one-time`);
    }
    if (this.now() > record.expiresAt) {
      await this.store.delete(elicitationId);
      throw new McpTaskError("elicitation-expired", `elicitation ${elicitationId} expired before completion`);
    }
    const presentedHash = createHash("sha256").update(presentedState ?? "").digest();
    const expectedHash = Buffer.from(record.stateHash, "hex");
    if (presentedHash.length !== expectedHash.length || !timingSafeEqual(presentedHash, expectedHash)) {
      throw new McpTaskError("elicitation-state-mismatch", "elicitation state does not match; completion refused");
    }
    const consumed = { ...record, consumedAt: this.now() };
    await this.store.update(consumed);
    return consumed;
  }

  /** User declined / task cancelled: burn the pending elicitation. */
  async revoke(elicitationId: string, caller: CallerIdentity): Promise<void> {
    const record = await this.store.get(elicitationId);
    if (record && record.owner === ownerKey(caller)) await this.store.delete(elicitationId);
  }
}

/**
 * Present-URL vault (2026-12-14 auth-card wiring): the full
 * authorization URL (one-time state inside) must reach exactly one
 * person — the run's owner — exactly once, and must never enter the
 * interrupt detail (which is event-logged and persisted), the card
 * payload, or any log. So it lives here, in memory only, keyed by
 * elicitationId and bound to the owner identity captured when the
 * elicitation was created. Reveal is one-time (the row burns on
 * read), expiry burns it too, and a wrong owner gets the same
 * not-found as a missing id (no existence leak). Process restart
 * drops every pending URL — the card then fails closed and the
 * user re-runs the tool for a fresh authorization round.
 */
export interface PresentVaultOwner {
  userId?: string;
  botId?: string;
  sessionId: string;
}

interface PresentRow {
  url: string;
  owner: PresentVaultOwner;
  expiresAt: number;
}

export class ElicitationPresentVault {
  private readonly rows = new Map<string, PresentRow>();
  private readonly now: () => number;
  constructor(options: { now?: () => number } = {}) {
    this.now = options.now ?? Date.now;
  }
  put(elicitationId: string, url: string, owner: PresentVaultOwner, expiresAt: number): void {
    this.rows.set(elicitationId, { url, owner: { ...owner }, expiresAt });
  }
  /** One-time reveal for the bound owner only. Burns the row either
   * way once it is read by its owner or found expired. */
  reveal(elicitationId: string, actor: { userId?: string; botId?: string }): string {
    const row = this.rows.get(elicitationId);
    const owned =
      row !== undefined &&
      ((row.owner.userId !== undefined && actor.userId === row.owner.userId) ||
        (row.owner.userId === undefined &&
          row.owner.botId !== undefined &&
          actor.botId === row.owner.botId));
    if (!row || !owned) {
      throw new McpTaskError("elicitation-not-found", "authorization link not found");
    }
    this.rows.delete(elicitationId);
    if (this.now() > row.expiresAt) {
      throw new McpTaskError("elicitation-expired", "authorization link expired; run the tool again for a fresh one");
    }
    return row.url;
  }
  burn(elicitationId: string): void {
    this.rows.delete(elicitationId);
  }
  /** Test/ops introspection: count only, never contents. */
  get size(): number {
    return this.rows.size;
  }
}

/** Process-wide vault shared by the MCP client (writer) and the
 * protocol reveal route (reader). Memory only by construction. */
export const elicitationPresentVault = new ElicitationPresentVault();
