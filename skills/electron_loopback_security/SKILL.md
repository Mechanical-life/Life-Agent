---
name: electron_loopback_security
description: Electron + loopback server security for Life desktop local-first (token auth, preload bridge, ws tickets, origin checks). Skip generic web UI (modern-ui-design).
---

# Electron loopback security

## Loopback is not trusted
- Local server binds 127.0.0.1 only, random port, per-launch random token delivered to the renderer via preload bridge — never in URL, environment variable, command line, or log. Every HTTP route and WebSocket upgrade checks the token; ws uses a one-time short-lived ticket minted over the authenticated channel (key-in-URL is a defect).
- Validate Host and Origin headers to defeat DNS-rebinding and cross-site local requests; reject non-loopback Host even if the socket accepted it.
- Renderer: contextIsolation on, nodeIntegration off, sandbox on, strict CSP, navigation/window-open deny-by-default with external links handed to the system browser after scheme allowlist.

## Bridge surface
- Preload exposes a minimal named API, each method validating argument types/shapes in the main process; no generic invoke(channel, ...) passthrough, no filesystem paths accepted from renderer without main-side resolution and confinement.
- File dialogs and shell-open are main-process decisions; renderer requests intent, main confirms and executes.
- Secrets never cross into renderer storage; renderer asks main to perform the keyed operation (see platform_key_storage).

## Verify
- From another local process/browser: no-token, wrong-token, replayed ws ticket, rebound Host, cross-origin fetch — all rejected. DevTools console cannot reach Node or the token. Grep built package for token/key material = 0.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
