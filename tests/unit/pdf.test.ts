import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { extractPdf, renderPageToPng } from '../../src/main/rag/pdf';
import { makeScannedPdf, makeTextPdf } from './fixtures/pdfFixture';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-pdf-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('extractPdf', () => {
  it('extracts text from a text pdf', async () => {
    const path = join(dir, 'text.pdf');
    await makeTextPdf(path);
    const result = await extractPdf(path);
    expect(result.pageCount).toBe(1);
    expect(result.pages[0].text).toContain('SEARCH_ENGINE_FIXTURE_TEXT');
    expect(result.pages[0].needsOcr).toBe(false);
  });

  it('marks image-only pages as needing ocr', async () => {
    const path = join(dir, 'scan.pdf');
    await makeScannedPdf(path);
    const result = await extractPdf(path);
    expect(result.pages[0].text.trim().length).toBeLessThan(20);
    expect(result.pages[0].needsOcr).toBe(true);
  });
});

describe('renderPageToPng', () => {
  it('renders a png buffer', async () => {
    const path = join(dir, 'text.pdf');
    await makeTextPdf(path);
    const buffer = await renderPageToPng(path, 1, 72);
    expect(buffer.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(true);
    expect(readFileSync(path).length).toBeGreaterThan(0);
  });
});
