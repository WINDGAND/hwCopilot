import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Db, EmbeddingDimensionMismatchError } from '../../src/main/db/database';
import {
  createDocument,
  createLibrary,
  deleteLibrary,
  getChunksWithSource,
  insertVectors,
  listDocuments,
  searchVectors
} from '../../src/main/db/catalog';
import { createChat, getChatLibraries } from '../../src/main/db/chats';
import { insertMessage, searchMessages } from '../../src/main/db/messages';
import { createSourceFixture } from './fixtures/dbFixture';

let dir: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-db-'));
  db = new Db(join(dir, 'test.db'), 4);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('database', () => {
  it('stores libraries and documents', () => {
    const lib = createLibrary(db, '高数');
    expect(lib.name).toBe('高数');

    const doc = createDocument(db, {
      libraryId: lib.id,
      title: '上册.pdf',
      filePath: 'C:/tmp/上册.pdf',
      sha256: 'abc',
      pageCount: 120
    });
    expect(doc.status).toBe('pending');
    expect(listDocuments(db, lib.id)).toHaveLength(1);
  });

  it('returns nearest vector and cosine similarity', () => {
    const { chunkIds } = createSourceFixture(db);
    insertVectors(db, chunkIds, [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0.6, 0.8, 0, 0]
    ]);
    const rows = searchVectors(db, [0.6, 0.8, 0, 0], 2);
    expect(rows[0].chunkId).toBe(chunkIds[2]);
    expect(rows[0].distance).toBeLessThan(0.01);

    const source = getChunksWithSource(db, [chunkIds[2]]);
    expect(source[0].libraryName).toBe('高数');
    expect(source[0].fileName).toBe('上册.pdf');
    expect(source[0].pageFrom).toBe(5);
  });

  it('cascades library delete and clears vectors', () => {
    const { libraryId, chunkIds } = createSourceFixture(db);
    insertVectors(db, chunkIds, [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0]
    ]);
    const count = (table: 'chunks' | 'vec_chunks'): number =>
      (db.raw.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
    expect(count('vec_chunks')).toBe(3);
    deleteLibrary(db, libraryId);
    expect(count('chunks')).toBe(0);
    expect(count('vec_chunks')).toBe(0);
  });

  it('searches chinese message text with fts5 trigram', () => {
    const lib = createLibrary(db, '高数');
    const chat = createChat(db, [lib.id]);
    expect(getChatLibraries(db, chat.id)[0].name).toBe('高数');
    insertMessage(db, {
      chatId: chat.id,
      role: 'assistant',
      answer: '傅里叶级数的展开',
      status: 'ok'
    });
    const hits = searchMessages(db, '傅里叶');
    expect(hits).toHaveLength(1);
    expect(hits[0].answer).toContain('傅里叶');
  });

  it('rejects embedding dimension mismatch', () => {
    const file = join(dir, 'mismatch.db');
    const first = new Db(file, 4);
    first.close();
    expect(() => new Db(file, 8)).toThrow(EmbeddingDimensionMismatchError);
  });
});
