// D119: isTimeoutError 三副本收口叶 (access/http、access/connect
// 内联、tools/aux-video-parse 原各一份, 语义逐字同形)。零 import
// 叶, 不进 access/index 公共面; 调用点原名不变。
/** 超时/取消判定: Error 且 name 为 TimeoutError 或 AbortError。 */
export function isTimeoutError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}
