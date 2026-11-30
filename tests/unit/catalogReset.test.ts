import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Db } from '../../src/main/db/database';
import {
  createDocument,
  createLibrary,
  insertChunks,
  insertVectors,
  listAllDocuments,
  resetLibraryIndex
} from '../../src/main/db/catalog';

let dir: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-reset-'));
  db = new Db(join(dir, 'r.db'), 4);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('resetLibraryIndex', () => {
  it('clears chunks and vectors for one library only', () => {
    const a = createLibrary(db, 'A');
    const b = createLibrary(db, 'B');
    const docA = createDocument(db, { libraryId: a.id, title: 'a.pdf', filePath: 'a', sha256: 'a', pageCount: 1 });
    const docB = createDocument(db, { libraryId: b.id, title: 'b.pdf', filePath: 'b', sha256: 'b', pageCount: 1 });
    const idsA = insertChunks(db, docA.id, [{ pageFrom: 1, pageTo: 1, seq: 0, text: 'a' }]);
    const idsB = insertChunks(db, docB.id, [{ pageFrom: 1, pageTo: 1, seq: 0, text: 'b' }]);
    insertVectors(db, idsA, [[1, 0, 0, 0]]);
    insertVectors(db, idsB, [[1, 0, 0, 0]]);

    resetLibraryIndex(db, a.id);

    expect(db.raw.prepare('SELECT COUNT(*) AS c FROM chunks').get()).toEqual({ c: 1 });
    expect(db.raw.prepare('SELECT COUNT(*) AS c FROM vec_chunks').get()).toEqual({ c: 1 });
    expect(listAllDocuments(db).find((doc) => doc.id === docA.id)?.status).toBe('pending');
    expect(listAllDocuments(db).find((doc) => doc.id === docB.id)?.status).toBe('pending');
  });
});
