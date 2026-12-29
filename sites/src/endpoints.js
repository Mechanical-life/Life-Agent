// Internal endpoint constants (decouple D1, 2026-12-23): the single
// source for loopback service addresses used as code defaults in
// sites. Operator overrides still win everywhere they did before
// (cfg.botworkApiUrl / cfg.ollamaBaseUrl from env > config.json);
// these constants only replace the repeated literal fallbacks.
// Zero imports on purpose: any module may import this without
// creating a dependency cycle. User-facing documentation copy
// (src/i18n/*) intentionally keeps the literal default address —
// it documents the self-hosted runtime for readers, it is not a
// code path. Registry: DEPENDENCY-REGISTRY.md (decouple-d01).
export const FW_BASE_URL = 'http://127.0.0.1:8787';
export const OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
