import { describe, expect, it } from 'vitest';
import { chunkPages } from '../../src/main/rag/chunker';

describe('chunkPages', () => {
  it('keeps a short page as one chunk', () => {
    const chunks = chunkPages([{ pageNumber: 2, text: '短文本' }]);
    expect(chunks).toEqual([{ pageFrom: 2, pageTo: 2, seq: 0, text: '短文本' }]);
  });

  it('splits long pages with overlap and forward progress', () => {
    const text = Array.from({ length: 2000 }, (_, i) => String(i % 10)).join('');
    const chunks = chunkPages([{ pageNumber: 5, text }], { maxChars: 600, overlapRatio: 0.15 });
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((chunk) => chunk.pageFrom === 5 && chunk.pageTo === 5)).toBe(true);
    expect(chunks.every((chunk) => chunk.text.length <= 600)).toBe(true);
    expect(chunks[1].text.startsWith(chunks[0].text.slice(-90))).toBe(true);
  });

  it('skips empty pages and increments seq across pages', () => {
    const chunks = chunkPages([
      { pageNumber: 1, text: '   ' },
      { pageNumber: 2, text: '第二页' },
      { pageNumber: 3, text: '第三页' }
    ]);
    expect(chunks.map((chunk) => chunk.text)).toEqual(['第二页', '第三页']);
    expect(chunks.map((chunk) => chunk.seq)).toEqual([0, 1]);
  });
});
