---
name: tool_registry_availability
description: Use for tool catalog registry, availability states, three-end consistency. Skip designing one tool (mcp_tool_design_eval).
---

# Tool registry and availability matrix

## Registry truth
- One registry source; catalog/descriptions/i18n generated or cross-checked, counts reconciled, stale header dates flagged. Availability: ready/needs_probe/needs_config/experimental/unavailable per platform; registered != usable.
- Calc-family and near-duplicates grouped; resident set budgeted, rest via tool search.
## Consistency
- Same tool name/schema/result shape web/Android/Windows; backend-dependent tools listed with local equivalent or explicit drop; unregistered tools default closed.
## Verify
- Count diff = 0 across sources, probe sample per availability class, description 15-lang parity.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
