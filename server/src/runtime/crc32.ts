// CRC32 共享叶（D52 去重）：同一 IEEE CRC32（多项式 0xedb88320、
// init/xorout 0xffffffff、256 项表）原在 tools/zip、packages/
// agent-package、tools/capability50/56、browser/png、runtime/
// image-normalize 六处各一份，现收口本叶；导出面模块原名再导出、
// 私用模块直接 import（capability56 以 crc32_56 别名），调用点
// 零改。零相对 import，不进 runtime/index.ts 公共面（内部接缝，
// 同 D32 zip-entries 口径）。表体取 tools/zip 副本逐字。

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = (CRC_TABLE[(crc ^ (data[i] as number)) & 0xff] as number) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
