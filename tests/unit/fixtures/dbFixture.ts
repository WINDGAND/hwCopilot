import { createDocument, createLibrary, insertChunks } from '../../../src/main/db/catalog';
import type { Db } from '../../../src/main/db/database';

export function createSourceFixture(db: Db): { libraryId: string; documentId: string; chunkIds: number[] } {
  const lib = createLibrary(db, '高数');
  const doc = createDocument(db, {
    libraryId: lib.id,
    title: '上册.pdf',
    filePath: 'C:/tmp/上册.pdf',
    sha256: 'hash-1',
    pageCount: 120
  });
  const chunkIds = insertChunks(db, doc.id, [
    { pageFrom: 3, pageTo: 3, seq: 0, text: '极限的定义' },
    { pageFrom: 4, pageTo: 4, seq: 1, text: '导数与微分' },
    { pageFrom: 5, pageTo: 5, seq: 2, text: '中值定理' }
  ]);
  return { libraryId: lib.id, documentId: doc.id, chunkIds };
}
