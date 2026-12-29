---
name: model_tool_adaptation
description: Use for BYOK model capability probing, tool-call reliability, weak-model degradation, protocol switching. Skip single known model chat.
---

# Model-tool adaptation and probing

## Probe honestly
- Adequate token budget for reasoning endpoints; probe tool-call, structured output, vision, long context separately; re-probe before labelling chat-only; edit-bench scores must not poison endpoint cache; manual user choice never overwritten; auto-fill only conf>=0.7, unknown stated.
- Responses-only endpoints auto-switch protocol; one API filled once referenced by slots.
## Degradation ladder
- Full tools -> reduced resident set + tool search -> structured text protocol -> chat-only with explicit notice. Tools never silently 0. Validation gate before execution; error observation fed back with fix hint; circuit breaker same tool 3 fails / same args 2 retries.
- Transient retry backoff+idempotency, weak hint, error card after exhaustion; only explicit auth blames key; one retry action; resume unfinished only.
## Verify
- Golden tasks per model tier; probe accuracy measured, false chat-only = severe.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
