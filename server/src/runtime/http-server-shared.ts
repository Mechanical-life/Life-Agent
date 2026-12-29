// HTTP 服务共享叶（D152+D156 去重）：runtime/channel
// （DeviceChannelServer）与 runtime/relay（RelayService）原各
// 一份逐字同体 failure/address/stop/sendFailure/readBody，
// 现单本体居
// 此。口径逐字保留不借去重统一：
// - httpFailure 回 {status, code, error} 纯对象（两面名义类型
//   ChannelFailure/RelayFailure 留原面，结构同形）；
// - boundAddress 回 bound 浅拷贝或 null（改返回值不回写内部）；
// - sendHttpFailure 经调用方 sendJson 回 {ok:false, code,
//   error}——两面 sendJson 求值序异（channel 先 stringify 再
//   writeHead、relay 先 writeHead 再 stringify）属异形不并，
//   故 sendJson 作参数注入、原定义留原面；
// - stopHttpServer 序钉死：server 为 null 直接 resolve 且不
//   动状态（clearState 不跑）；否则先 clearState（原形
//   this.server/bound 置 null）再逐个 destroy 在连 socket、
//   clear 集合、最后 server.close 回调 resolve。destroy 抛错
//   同原形同步上抛（状态已清、余 socket 未断、close 未达）；
//   close 同步抛错同原形经 Promise executor 转 reject。
// 不进 runtime/index.ts 公共面，内部接缝，同 D145
// json-body 口径；D216 起 import buffer-concat 叶。
import { bufferConcat } from "./buffer-concat.js"; /* D216 */
import { promiseResolve } from "./promise-resolve.js"; /* D223 */
import { newPromise } from "./new-promise.js"; /* D259 */

export interface HttpFailure {
  status: number;
  code: string;
  error: string;
}

export function httpFailure(status: number, code: string, error: string): HttpFailure {
  return { status, code, error };
}

export function boundAddress(
  bound: { host: string; port: number } | null,
): { host: string; port: number } | null {
  return bound ? { ...bound } : null;
}

export function sendHttpFailure<R>(
  sendJson: (res: R, status: number, body: unknown) => void,
  res: R,
  f: HttpFailure,
): void {
  sendJson(res, f.status, { ok: false, code: f.code, error: f.error });
}

/**
 * 有界请求体读取 (D156 双面收口): channel readBody (limit 入参,
 * 缺省 MAX_CHANNEL_BODY_BYTES) 与 relay readBody (恒
 * MAX_RELAY_BODY_BYTES) 原各一份逐字同形逐块累计。口径逐字
 * 保留不借去重统一:
 * - chunk 原样 cast Buffer 不转换: 字符串 chunk 以字符数累计、
 *   入列后 Buffer.concat 同原形抛 TypeError; Uint8Array 同原形
 *   被 concat 接受; length getter 抛错/脏 limit (NaN 恒不超限、
 *   对象 valueOf/toString 求值) 均同原形;
 * - 超限在 push 前抛 httpFailure(413, "payload-too-large",
 *   `request body exceeds ${limit} bytes`) 纯对象 (两面原
 *   failure 即 httpFailure 别名), for-await 同原形调 iterator
 *   return 清理; 恰等 limit 不抛;
 * - 空体回 bufferConcat([]) 空 Buffer, 不传 totalLength。
 * 异形不并: protocol/http-body readRawBody (字符串 chunk 转换、
 * cap 合法性校验、Error("body-too-large"))、readJsonBody
 * (UTF-8/JSON 形)、update-fetch readBodyLimited 与 relay
 * readResponseText (web ReadableStream reader + cancel 形)。
 * 两面 wrapper 刻意非 async 直回本函数 Promise: 本体 async
 * 调用即同步起跑至首 await, 与原 async 方法同序同微任务时序
 * (async wrapper 转发会多一层 Promise adoption)。
 */
export async function readHttpBody(req: AsyncIterable<Buffer>, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    total += buf.length;
    if (total > limit) {
      throw httpFailure(413, "payload-too-large", `request body exceeds ${limit} bytes`);
    }
    chunks.push(buf);
  }
  return bufferConcat(chunks);
}

export function stopHttpServer(
  server: { close: (callback: () => void) => unknown } | null,
  sockets: Iterable<{ destroy: () => unknown }> & { clear: () => void },
  clearState: () => void,
): Promise<void> {
  if (!server) return promiseResolve();
  clearState();
  for (const socket of sockets) socket.destroy();
  sockets.clear();
  return newPromise((resolve) => server.close(() => resolve()));
}
