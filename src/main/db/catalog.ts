import { randomUUID } from 'node:crypto';
import type { Db } from './database';
import type { DocumentRecord, DocumentStatus, LibraryRecord } from '../../shared/types';
import { normalize, toBlob } from '../rag/vector';

interface LibraryRow { id: string; name: string; created_at: number }
interface DocumentRow {
  id: string;
  library_id: string;
  title: string;
  file_path: string;
  sha256: string;
  page_count: number | null;
  status: DocumentStatus;
  error: string | null;
  created_at: number;
}

const toLibrary = (row: LibraryRow): LibraryRecord => ({
  id: row.id,
  name: row.name,
  createdAt: row.created_at
});

const toDocument = (row: DocumentRow): DocumentRecord => ({
  id: row.id,
  libraryId: row.library_id,
  title: row.title,
  filePath: row.file_path,
  sha256: row.sha256,
  pageCount: row.page_count,
  status: row.status,
  error: row.error,
  createdAt: row.created_at
});

export function createLibrary(db: Db, name: string): LibraryRecord {
  const row: LibraryRow = { id: randomUUID(), name, created_at: Date.now() };
  db.raw
    .prepare('INSERT INTO libraries(id, name, created_at) VALUES (?, ?, ?)')
    .run(row.id, row.name, row.created_at);
  return toLibrary(row);
}

export function listLibraries(db: Db): LibraryRecord[] {
  const rows = db.raw
    .prepare('SELECT id, name, created_at FROM libraries ORDER BY created_at ASC')
    .all() as LibraryRow[];
  return rows.map(toLibrary);
}

export function renameLibrary(db: Db, id: string, name: string): void {
  db.raw.prepare('UPDATE libraries SET name = ? WHERE id = ?').run(name, id);
}

export function deleteLibrary(db: Db, id: string): void {
  const tx = db.raw.transaction(() => {
    db.raw
      .prepare('DELETE FROM vec_chunks WHERE rowid IN (SELECT c.id FROM chunks c JOIN documents d ON d.id = c.document_id WHERE d.library_id = ?)')
      .run(id);
    db.raw.prepare('DELETE FROM libraries WHERE id = ?').run(id);
  });
  tx();
}

export function countChunks(db: Db): number {
  const row = db.raw.prepare('SELECT COUNT(*) AS c FROM chunks').get() as { c: number };
  return row.c;
}

export function countDocuments(db: Db, libraryId: string): number {
  const row = db.raw
    .prepare('SELECT COUNT(*) AS c FROM documents WHERE library_id = ?')
    .get(libraryId) as { c: number };
  return row.c;
}

export function createDocument(
  db: Db,
  input: { libraryId: string; title: string; filePath: string; sha256: string; pageCount: number | null }
): DocumentRecord {
  const row: DocumentRow = {
    id: randomUUID(),
    library_id: input.libraryId,
    title: input.title,
    file_path: input.filePath,
    sha256: input.sha256,
    page_count: input.pageCount,
    status: 'pending',
    error: null,
    created_at: Date.now()
  };
  db.raw
    .prepare(
      `INSERT INTO documents(id, library_id, title, file_path, sha256, page_count, status, error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      row.id,
      row.library_id,
      row.title,
      row.file_path,
      row.sha256,
      row.page_count,
      row.status,
      row.error,
      row.created_at
    );
  return toDocument(row);
}

export function findDocumentByHash(db: Db, libraryId: string, sha256: string): DocumentRecord | null {
  const row = db.raw
    .prepare('SELECT * FROM documents WHERE library_id = ? AND sha256 = ?')
    .get(libraryId, sha256) as DocumentRow | undefined;
  return row ? toDocument(row) : null;
}

export function listDocuments(db: Db, libraryId: string): DocumentRecord[] {
  const rows = db.raw
    .prepare('SELECT * FROM documents WHERE library_id = ? ORDER BY created_at ASC')
    .all(libraryId) as DocumentRow[];
  return rows.map(toDocument);
}

export function updateDocumentStatus(
  db: Db,
  id: string,
  status: DocumentStatus,
  error: string | null = null,
  pageCount?: number
): void {
  if (pageCount === undefined) {
    db.raw.prepare('UPDATE documents SET status = ?, error = ? WHERE id = ?').run(status, error, id);
  } else {
    db.raw
      .prepare('UPDATE documents SET status = ?, error = ?, page_count = ? WHERE id = ?')
      .run(status, error, pageCount, id);
  }
}

export function deleteDocument(db: Db, id: string): void {
  const tx = db.raw.transaction(() => {
    db.raw
      .prepare('DELETE FROM vec_chunks WHERE rowid IN (SELECT id FROM chunks WHERE document_id = ?)')
      .run(id);
    db.raw.prepare('DELETE FROM documents WHERE id = ?').run(id);
  });
  tx();
}

export function resetProcessingToPending(db: Db): void {
  db.raw.prepare("UPDATE documents SET status = 'pending', error = NULL WHERE status = 'processing'").run();
}

export function insertChunks(
  db: Db,
  documentId: string,
  chunks: Array<{ pageFrom: number; pageTo: number; seq: number; text: string }>
): number[] {
  const insert = db.raw.prepare(
    'INSERT INTO chunks(document_id, page_from, page_to, seq, text, char_count) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const tx = db.raw.transaction(() =>
    chunks.map((chunk) =>
      Number(
        insert.run(documentId, chunk.pageFrom, chunk.pageTo, chunk.seq, chunk.text, chunk.text.length)
          .lastInsertRowid
      )
    )
  );
  return tx();
}

export function insertVectors(db: Db, chunkIds: number[], vectors: number[][]): void {
  if (chunkIds.length !== vectors.length) {
    throw new Error('chunkIds and vectors length mismatch');
  }
  const insert = db.raw.prepare('INSERT INTO vec_chunks(rowid, embedding) VALUES (?, ?)');
  const tx = db.raw.transaction(() => {
    for (let i = 0; i < chunkIds.length; i += 1) {
      // sqlite-vec requires an INTEGER rowid, and better-sqlite3 binds JS numbers
      // as REAL, so the rowid must be bound as BigInt.
      insert.run(BigInt(chunkIds[i]), toBlob(normalize(vectors[i])));
    }
  });
  tx();
}

export function searchVectors(db: Db, query: number[], k: number): Array<{ chunkId: number; distance: number }> {
  const rows = db.raw
    .prepare('SELECT rowid AS chunkId, distance FROM vec_chunks WHERE embedding MATCH ? AND k = ? ORDER BY distance')
    .all(toBlob(normalize(query)), k) as Array<{ chunkId: number; distance: number }>;
  return rows;
}

export interface SourceChunk {
  chunkId: number;
  documentId: string;
  libraryId: string;
  libraryName: string;
  fileName: string;
  pageFrom: number;
  pageTo: number;
  text: string;
}

export function getDocument(db: Db, id: string): DocumentRecord | null {
  const row = db.raw.prepare('SELECT * FROM documents WHERE id = ?').get(id) as DocumentRow | undefined;
  return row ? toDocument(row) : null;
}

export function listAllDocuments(db: Db): DocumentRecord[] {
  const rows = db.raw.prepare('SELECT * FROM documents ORDER BY created_at ASC').all() as DocumentRow[];
  return rows.map(toDocument);
}

export function resetLibraryIndex(db: Db, libraryId: string): void {
  const tx = db.raw.transaction(() => {
    db.raw
      .prepare(
        'DELETE FROM vec_chunks WHERE rowid IN (SELECT c.id FROM chunks c JOIN documents d ON d.id = c.document_id WHERE d.library_id = ?)'
      )
      .run(libraryId);
    db.raw
      .prepare('DELETE FROM chunks WHERE document_id IN (SELECT id FROM documents WHERE library_id = ?)')
      .run(libraryId);
    db.raw
      .prepare("UPDATE documents SET status = 'pending', error = NULL WHERE library_id = ?")
      .run(libraryId);
  });
  tx();
}

export function getChunksWithSource(db: Db, chunkIds: number[]): SourceChunk[] {
  if (chunkIds.length === 0) return [];
  const placeholders = chunkIds.map(() => '?').join(', ');
  const rows = db.raw
    .prepare(
      `SELECT c.id AS chunkId, c.document_id AS documentId, c.page_from AS pageFrom, c.page_to AS pageTo,
              c.text AS text, d.library_id AS libraryId, d.title AS fileName, l.name AS libraryName
       FROM chunks c
       JOIN documents d ON d.id = c.document_id
       JOIN libraries l ON l.id = d.library_id
       WHERE c.id IN (${placeholders})`
    )
    .all(...chunkIds) as SourceChunk[];
  return rows;
}
