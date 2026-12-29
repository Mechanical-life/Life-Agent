// parseJsonBody 共享叶（D145 去重）：同一私有 parseJsonBody 原在
// runtime/channel（DeviceChannelServer）与 runtime/relay
// （RelayService）逐字同体——空体回 {}、utf8 JSON.parse、解析失败
// 或非对象（含数组/null/标量）明拒。failure 两面同形
// {status, code, error} 但名义类型异（ChannelFailure/
// RelayFailure），故 failure 作参数注入、原定义留原面，抛形逐字
// 不变。异形不并：dispatch/server 字符串入参、失败回 rpcError
// 且无对象形校验，留原面登记。零 import（不进 runtime/index.ts
// 公共面，内部接缝，同 D144 xml-texts 口径）。

export function parseJsonBody(
  body: Buffer,
  failure: (status: number, code: string, error: string) => unknown,
): Record<string, unknown> {
  if (body.length === 0) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.toString("utf8"));
  } catch {
    throw failure(400, "request-malformed", "request body is not valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw failure(400, "request-malformed", "request body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}
