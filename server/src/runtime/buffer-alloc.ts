// buffer-alloc 共享叶（D221 去重）：零填充新 Buffer
// Buffer.alloc(EXPR) 内联原在 stage 内九面二十二处代码
// 各一份（runtime/channel 7、runtime/png-encode 4、
// packages/agent-package 3、runtime/relay 2、browser/png
// 2、runtime/image-normalize 1、tools/builtins 1、
// tools/eye 1、tools/peer-fetch 1；二十二处皆恰单实参、
// 无 fill/encoding 第二三实参形，EXPR 含字面量 0 十处
// （空 Buffer 占位）与常量/算术尺寸十二处（13/22/30/46、
// 8 + data.length + 4、(width * 4 + 1) * height、
// width * height * 4 二处、stride、64 * 1024、
// MAX_FILE_FRAME86 + 1、PEER_FETCH_MAX_FILE_BYTES + 1），
// 实参表达式原样留在调用点恰求值一次）。现收口本叶单
// 本体，九面各加一条边到本零 import 叶（runtime 内 ./
// 四条、../runtime 五条），调用结构与九面导出面零改，
// 签名 (size: number): Buffer<ArrayBuffer> 与
// @types/node 的 alloc(size, fill?, encoding?) 声明在
// 单实参实例化处一致（stage 无 fill 调用，可选参未被
// 触及），单实参调用到达成员时仍恰一实参。
// 口径逐字保留不借去重收紧：由同一成员调用分配（每次
// 回全新零填充 Buffer、互不共享底层字节，不做填充值、
// 不拷贝、不校验入参——除该调用本身）；被 patch 的
// 成员照常以 this 为 Buffer、单实参被调用，返回与抛错
// 全同，负数/NaN/±Infinity 保持原生 RangeError、
// 非整数尺寸保持原生截断、非数字入参保持原生
// TypeError。选形登记（统计先行）：
// 同等干净的确定性邻形更小或异形（Promise.race stage
// 七面十二处异步可迭代泛型形、Promise.resolve 七面
// 十处零/一实参混形、Array.from 七面十处二实参
// mapFn 形、Promise.reject 四面五处、
// Promise.allSettled 三面三处、Object.getPrototypeOf 三面
// 三处、Math.sqrt 二面四处、Math.log 二面二处、
// Math.pow 代码二面二处加叶头注一处），登记不取；
// 更大形超干净单批（Math.round stage 24/61、
// Buffer.from 21/73 多重载、JSON.parse 38/94、
// Math.min 45/97、JSON.stringify 49/130、Math.floor
// 50/129、Date.now 54/168、Array.isArray 78/381），
// 巨面形（Math.ceil 112/223、Math.abs 114/127、
// Object.fromEntries 114/119、Object.assign
// 108/1354、Number.isInteger 133/172、Object.keys
// 136/173、Object.entries 135/276、Math.max
// 168/374、Number.isFinite 181/375）非干净单批，
// 登记不取。
// 异形不并：未入 stage 面同成员内联四十一处（十四面：
// browser/rfb 14、tools/capability56 5 含全量树唯一
// 二实参 fill 形、browser/ws 5、tools/zip 3、
// runtime/image-decode 3、tools/lsp 2、runtime/
// visual-buffer 2、tools/capability49 1、tools/
// capability50 1、runtime/utterance 1、protocol/faces
// 1、protocol/push 1、sandbox/runner 1、sandbox/
// windows-job 1），留原面登记；该成员的非调用提及
// stage 与全量树皆仅 buffer-concat 与 buffer-is-buffer
// 两叶头注各一处；其余 Buffer 成员为异形（stage/全量
// 代码 面/处：from 21/73、56/193 多重载；byteLength
// 2/4、14/21；isBuffer 1/2、8/18 已是叶 runtime/
// buffer-is-buffer；concat 1/2、19/41 已是叶 runtime/
// buffer-concat；allocUnsafe/allocUnsafeSlow/compare/
// isEncoding/poolSize 皆 0/0）；sites JS 零处，未碰
// sites。
// 零 import（Buffer 全局）、不进 runtime/index 公共面
// （同 D220 口径）。

export function bufferAlloc(size: number): Buffer<ArrayBuffer> {
  return Buffer.alloc(size);
}
