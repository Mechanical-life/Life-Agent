// sqlite 单库开库+迁移脚手架共享叶（D94 去重）：memory/store 与
// protocol/store 原各一份逐字同构的 constructor+migrate（建目录
// 0700、开库、文件 chmod 0600 失败不阻塞、PRAGMA user_version
// 逐步事务迁移、版本过高响亮拒开、迁移失败回滚关库抛错）；差异
// 仅文件名、label、schema 版本常数、错误类（memory 的 message
// 不带 code 前缀、protocol 带——经 makeError 各面自持，逐字保
// 留）。现收口本叶，消费者 constructor 一行绑定、导出面零改。
// 零仓内依赖（仅 node 内置），不进 runtime/index.ts 公共面
// （内部接缝，同 D75 is-plain-object 口径）。tools/personal 的
// sqlite 用法异形（路径直给/:memory:/无迁移无 chmod），不并。
import { DatabaseSync } from "node:sqlite";
import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export interface SqliteMigration {
  version: number;
  up: (db: DatabaseSync) => void;
}

/** 开库并迁移到当前版本；返回 db 与迁移后的版本号。版本过高响亮抛错。 */
export function openSqliteStore(opts: {
  dir: string;
  file: string;
  label: string;
  schemaVersion: number;
  migrations: readonly SqliteMigration[];
  makeError: (code: string, message: string) => Error;
}): { db: DatabaseSync; schemaVersion: number } {
  mkdirSync(opts.dir, { recursive: true, mode: 0o700 });
  const path = join(opts.dir, opts.file);
  const db = new DatabaseSync(path);
  try {
    chmodSync(path, 0o600);
  } catch {
    // 权限收紧失败不阻塞打开（个别文件系统不支持），版本校验仍执行。
  }
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  let version = row.user_version;
  if (version > opts.schemaVersion) {
    db.close();
    throw opts.makeError(
      "schema-too-new",
      `${opts.label} db schema version ${version} is newer than this build supports (${opts.schemaVersion}); refusing to open`,
    );
  }
  for (const migration of opts.migrations) {
    if (migration.version <= version) continue;
    db.exec("BEGIN");
    try {
      migration.up(db);
      db.exec(`PRAGMA user_version = ${migration.version}`);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      db.close();
      throw opts.makeError(
        "migration-failed",
        `${opts.label} db migration to v${migration.version} failed and was rolled back: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    version = migration.version;
  }
  return { db, schemaVersion: version };
}
