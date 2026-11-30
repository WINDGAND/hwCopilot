import BetterSqlite3 from 'better-sqlite3';
import * as sqliteVec from 'sqlite-vec';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { SCHEMA, vectorTableSql } from './schema';

export class EmbeddingDimensionMismatchError extends Error {
  constructor(public readonly stored: number, public readonly requested: number) {
    super(`embedding dimension mismatch: stored=${stored}, requested=${requested}`);
    this.name = 'EmbeddingDimensionMismatchError';
  }
}

export class Db {
  readonly raw: BetterSqlite3.Database;

  constructor(file: string, dimensions: number) {
    mkdirSync(dirname(file), { recursive: true });
    this.raw = new BetterSqlite3(file);
    this.raw.pragma('journal_mode = WAL');
    this.raw.pragma('foreign_keys = ON');
    this.raw.pragma('busy_timeout = 5000');
    // In a packaged app the extension lives in app.asar.unpacked, and SQLite's
    // dlopen cannot read through asar, so rewrite the path before loading.
    const extensionPath = sqliteVec.getLoadablePath().replace('app.asar', 'app.asar.unpacked');
    this.raw.loadExtension(extensionPath);
    this.raw.exec(SCHEMA);

    const stored = this.raw
      .prepare("SELECT value FROM settings WHERE key = 'embedding_dim'")
      .get() as { value: string } | undefined;
    if (stored && Number(stored.value) !== dimensions) {
      this.raw.close();
      throw new EmbeddingDimensionMismatchError(Number(stored.value), dimensions);
    }

    this.raw.exec(vectorTableSql(dimensions));
    this.raw
      .prepare("INSERT OR IGNORE INTO settings(key, value) VALUES('embedding_dim', ?)")
      .run(String(dimensions));
  }

  close(): void {
    this.raw.close();
  }
}

export function recreateVectorTable(db: Db, dimensions: number): void {
  const tx = db.raw.transaction(() => {
    db.raw.exec('DROP TABLE IF EXISTS vec_chunks');
    db.raw.exec('DELETE FROM chunks');
    db.raw.exec(vectorTableSql(dimensions));
    db.raw
      .prepare("INSERT INTO settings(key, value) VALUES('embedding_dim', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(String(dimensions));
    db.raw.prepare("UPDATE documents SET status = 'pending', error = NULL").run();
  });
  tx();
}
