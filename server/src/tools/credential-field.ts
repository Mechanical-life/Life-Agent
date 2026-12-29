// credential-field 共享叶（D78 去重）：凭据字段名判定正则原在
// tools/capability107–121 十五处各一份（CREDENTIALnnn 一行、后缀外
// 逐字同形，锚定 alternation、仅 i 标志），现收口本叶，各模块
// import 时改名回原名，调用点（仅 .test(k)，共十八处）零改、导出
// 面零改（原副本均未导出）。十五模块共享同一 RegExp：无 g/y 标志，
// .test() 不读不推进 lastIndex（unit-d78 钉死）。异形不并：
// mcp-elicitation SENSITIVE_FIELD、mcp-tasks AUDIT_DENY、eco
// CARD_FORBIDDEN_KEY 等未锚定/语义不同（登记见 REPORT122-decouple）。
// 零依赖，不进 tools/index.ts 公共面（内部接缝，同 D77 tz-format）。

export const CREDENTIAL_FIELD = /^(api[-_]?key|access[-_]?token|auth|authorization|bearer|client[-_]?secret|cookie|cookies|credential|credentials|otp|password|passwd|private[-_]?key|secret|token)$/i;
