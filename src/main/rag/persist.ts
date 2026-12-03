import type { Db } from '../db/database';
import { insertChunks, insertVectors, updateDocumentStatus } from '../db/catalog';
import type { TextChunk } from './chunker';

export function persistIngestResult(
  db: Db,
  documentId: string,
  result: { pageCount: number; chunks: TextChunk[]; vectors: number[][] }
): void {
  const tx = db.raw.transaction(() => {
    db.raw
      .prepare('DELETE FROM vec_chunks WHERE rowid IN (SELECT id FROM chunks WHERE document_id = ?)')
      .run(documentId);
    db.raw.prepare('DELETE FROM chunks WHERE document_id = ?').run(documentId);
    const ids = insertChunks(
      db,
      documentId,
      result.chunks.map((chunk) => ({
        pageFrom: chunk.pageFrom,
        pageTo: chunk.pageTo,
        seq: chunk.seq,
        text: chunk.text
      }))
    );
    insertVectors(db, ids, result.vectors);
    updateDocumentStatus(db, documentId, 'ready', null, result.pageCount);
  });
  tx();
}
