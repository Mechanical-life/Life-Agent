// 技能内容指纹共享叶（D73 去重）：同一 skillContentHash 原在
// skills/store（K-65 风险确认绑定）与 packages/agent-package
// （包内技能钉，须与 SkillRecord.contentHash 同尺）各一份逐字
// 同形实现，现收口本叶；两原模块原名再导出，调用点零改。零
// 内部依赖（仅 node:crypto），不进 runtime/index.ts 公共面
// （内部接缝，同 D52 crc32 口径）：agent-package 隔离形态不变
// （node: 内置＋runtime 叶），skills/store 增一条至本叶的边。

import { createHash } from "node:crypto";

export interface SkillFile {
  name: string;
  content: string;
}

/**
 * 技能内容指纹（K-65）：SKILL.md 全文＋随附文件（名＋内容，入册
 * 顺序）的 SHA-256。风险确认绑定到（技能＋版本＋此指纹）——内容
 * 任何一处变了，指纹就变，旧确认自动失效（TOCTOU 封口：确认过的
 * 内容与启用的内容必须是同一份字节）。
 */
export function skillContentHash(content: string, files: readonly SkillFile[]): string {
  const hash = createHash("sha256");
  hash.update("botwork-skill/v1\n");
  hash.update(content);
  for (const file of files) {
    hash.update("\n\0file\0");
    hash.update(file.name);
    hash.update("\0");
    hash.update(file.content);
  }
  return hash.digest("hex");
}
