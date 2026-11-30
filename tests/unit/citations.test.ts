import { describe, expect, it } from 'vitest';
import { sourcesFromChunks, validateCitations } from '../../src/main/answer/citations';
import type { CitationSource, RetrievedChunk } from '../../src/shared/types';

const sources: CitationSource[] = [
  { libraryName: '高数', fileName: '上册.pdf', pages: [3, 4, 5] },
  { libraryName: '线代', fileName: '笔记.pdf', pages: [10] }
];

describe('validateCitations', () => {
  it('accepts citations that exist in sources', () => {
    const result = validateCitations('- 高数/上册.pdf 第 3 页', sources);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ valid: true, libraryName: '高数', fileName: '上册.pdf', pages: [3] });
  });

  it('accepts multiple pages and keeps valid ones only', () => {
    const result = validateCitations('- 高数/上册.pdf 第 4, 99 页', sources);
    expect(result[0].valid).toBe(true);
    expect(result[0].pages).toEqual([4]);
  });

  it('matches by file name when library prefix is omitted and unique', () => {
    const result = validateCitations('- 笔记.pdf 第 10 页', sources);
    expect(result[0].valid).toBe(true);
    expect(result[0].libraryName).toBe('线代');
  });

  it('rejects unknown files', () => {
    const result = validateCitations('- 高数/下册.pdf 第 3 页', sources);
    expect(result[0].valid).toBe(false);
  });

  it('rejects pages outside the sources', () => {
    const result = validateCitations('- 高数/上册.pdf 第 99 页', sources);
    expect(result[0].valid).toBe(false);
  });

  it('returns empty for 无', () => {
    expect(validateCitations('无', sources)).toEqual([]);
  });

  it('deduplicates repeated citations', () => {
    const result = validateCitations('- 高数/上册.pdf 第 3 页\n- 高数/上册.pdf 第 3 页', sources);
    expect(result).toHaveLength(1);
  });

  it('drops lines without a page number', () => {
    expect(validateCitations('- 高数/上册.pdf', sources)).toEqual([]);
  });
});

describe('sourcesFromChunks', () => {
  it('groups pages by file', () => {
    const chunks: RetrievedChunk[] = [
      {
        chunkId: 1,
        documentId: 'd1',
        libraryId: 'l1',
        libraryName: '高数',
        fileName: '上册.pdf',
        pageFrom: 3,
        pageTo: 4,
        text: 'a',
        similarity: 0.9
      },
      {
        chunkId: 2,
        documentId: 'd1',
        libraryId: 'l1',
        libraryName: '高数',
        fileName: '上册.pdf',
        pageFrom: 4,
        pageTo: 5,
        text: 'b',
        similarity: 0.8
      }
    ];
    expect(sourcesFromChunks(chunks)).toEqual([
      { libraryName: '高数', fileName: '上册.pdf', pages: [3, 4, 5] }
    ]);
  });
});
