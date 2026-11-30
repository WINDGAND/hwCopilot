import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runIngestPipeline, type PipelineDeps } from '../../src/main/rag/pipeline';
import { persistIngestResult } from '../../src/main/rag/persist';
import { Db } from '../../src/main/db/database';
import { createDocument, createLibrary, searchVectors } from '../../src/main/db/catalog';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-pipe-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function deps(overrides: Partial<PipelineDeps> = {}): PipelineDeps {
  return {
    extractPdf: async () => ({
      pageCount: 2,
      pages: [
        { pageNumber: 1, text: '第一页文本内容足够长，可以跳过 OCR。', needsOcr: false },
        { pageNumber: 2, text: '', needsOcr: true }
      ]
    }),
    renderPageToPng: async () => Buffer.from([1, 2, 3]),
    transcribeImage: async () => '第二页 OCR 文本',
    embedTexts: async ({ input }) => input.map(() => [1, 0, 0, 0]),
    ...overrides
  };
}

const baseInput = {
  filePath: 'C:/tmp/book.pdf',
  chunkChars: 600,
  overlapRatio: 0.15,
  ocrDpi: 144,
  ocr: { baseUrl: 'http://x/v1', apiKey: 'k', model: 'vl' },
  embedding: { baseUrl: 'http://x/v1', apiKey: 'k', model: 'emb' }
};

describe('runIngestPipeline', () => {
  it('ocrs scanned pages and embeds chunks', async () => {
    const stages: string[] = [];
    const result = await runIngestPipeline(baseInput, deps(), (stage) => stages.push(stage));
    expect(result.pageCount).toBe(2);
    expect(result.chunks.map((chunk) => chunk.text)).toEqual([
      '第一页文本内容足够长，可以跳过 OCR。',
      '第二页 OCR 文本'
    ]);
    expect(result.vectors).toHaveLength(2);
    expect(stages).toContain('parse');
    expect(stages).toContain('ocr');
    expect(stages).toContain('embed');
  });

  it('skips ocr when no vision model is configured', async () => {
    const result = await runIngestPipeline(
      { ...baseInput, ocr: null },
      deps({ transcribeImage: async () => 'should not be called' })
    );
    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0].text).toContain('第一页');
  });

  it('batches embeddings', async () => {
    const pages = Array.from({ length: 20 }, (_, i) => ({
      pageNumber: i + 1,
      text: `第${i}页内容`,
      needsOcr: false
    }));
    let calls = 0;
    await runIngestPipeline(
      baseInput,
      deps({
        extractPdf: async () => ({ pageCount: 20, pages }),
        embedTexts: async ({ input }) => {
          calls += 1;
          return input.map(() => [1, 0, 0, 0]);
        }
      })
    );
    expect(calls).toBe(2);
  });

  it('persists chunks, vectors and document status', async () => {
    const db = new Db(join(dir, 'ingest.db'), 4);
    const lib = createLibrary(db, '库');
    const document = createDocument(db, {
      libraryId: lib.id,
      title: 'book.pdf',
      filePath: 'C:/tmp/book.pdf',
      sha256: 'h',
      pageCount: null
    });
    persistIngestResult(db, document.id, {
      pageCount: 2,
      chunks: [
        { pageFrom: 1, pageTo: 1, seq: 0, text: 'a' },
        { pageFrom: 2, pageTo: 2, seq: 1, text: 'b' }
      ],
      vectors: [
        [1, 0, 0, 0],
        [0, 1, 0, 0]
      ]
    });
    const rows = searchVectors(db, [0, 1, 0, 0], 1);
    expect(rows).toHaveLength(1);
    const status = db.raw.prepare('SELECT status, page_count FROM documents WHERE id = ?').get(document.id) as {
      status: string;
      page_count: number;
    };
    expect(status.status).toBe('ready');
    expect(status.page_count).toBe(2);
    db.close();
  });
});
