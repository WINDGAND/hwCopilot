import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Db } from '../../src/main/db/database';
import { createDocument, createLibrary, insertChunks, insertVectors } from '../../src/main/db/catalog';
import { retrieveChunks } from '../../src/main/rag/retrieval';

let dir: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-ret-'));
  db = new Db(join(dir, 'r.db'), 4);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function addBook(libraryName: string, fileName: string, vectors: number[][], pages: number[]): string {
  const lib = createLibrary(db, libraryName);
  const doc = createDocument(db, {
    libraryId: lib.id,
    title: fileName,
    filePath: `C:/tmp/${fileName}`,
    sha256: fileName,
    pageCount: 10
  });
  const ids = insertChunks(
    db,
    doc.id,
    pages.map((page, index) => ({
      pageFrom: page,
      pageTo: page,
      seq: index,
      text: `${libraryName}-${fileName}-第${page}页`
    }))
  );
  insertVectors(db, ids, vectors);
  return lib.id;
}

describe('retrieveChunks', () => {
  it('filters by mounted library and threshold, then dedupes pages', async () => {
    const libA = addBook('A', 'a.pdf', [[1, 0, 0, 0], [1, 0, 0, 0], [0, 1, 0, 0]], [1, 1, 2]);
    addBook('B', 'b.pdf', [[1, 0, 0, 0]], [1]);

    const results = await retrieveChunks({
      db,
      libraryIds: [libA],
      query: 'q',
      embed: async () => [1, 0, 0, 0]
    });

    expect(results).toHaveLength(1);
    expect(results[0].libraryName).toBe('A');
    expect(results[0].pageFrom).toBe(1);
    expect(results[0].similarity).toBeGreaterThan(0.99);
  });

  it('returns empty without mounted libraries and skips embedding', async () => {
    let called = 0;
    const results = await retrieveChunks({
      db,
      libraryIds: [],
      query: 'q',
      embed: async () => {
        called += 1;
        return [1, 0, 0, 0];
      }
    });
    expect(results).toEqual([]);
    expect(called).toBe(0);
  });

  it('considers all chunks so unmounted libraries cannot starve mounted ones', async () => {
    // More unmounted chunks than the legacy fixed pool (500), all perfectly
    // matching, inserted before the mounted chunk.
    const noise = Array.from({ length: 550 }, () => [1, 0, 0, 0]);
    addBook('B', 'noise.pdf', noise, noise.map((_v, index) => index + 1));
    const libA = addBook('A', 'mounted.pdf', [[1, 0, 0, 0]], [1]);

    const results = await retrieveChunks({
      db,
      libraryIds: [libA],
      query: 'q',
      embed: async () => [1, 0, 0, 0]
    });

    expect(results).toHaveLength(1);
    expect(results[0].libraryName).toBe('A');
  });

  it('honors topK after sorting by similarity', async () => {
    const lib = addBook(
      'A',
      'a.pdf',
      [[1, 0, 0, 0], [0.9, 0.1, 0, 0], [0.7, 0.3, 0, 0]],
      [1, 2, 3]
    );
    const results = await retrieveChunks({
      db,
      libraryIds: [lib],
      query: 'q',
      embed: async () => [1, 0, 0, 0],
      topK: 2
    });
    expect(results).toHaveLength(2);
    expect(results[0].similarity).toBeGreaterThanOrEqual(results[1].similarity);
  });
});
