import { createCanvas } from '@napi-rs/canvas';
import { readFile } from 'node:fs/promises';
// The legacy build works under Electron's Node runtime. pdfjs-dist v4 ships
// only the ESM file at this path (there is no legacy/build/pdf.js).
// @ts-ignore pdfjs-dist does not publish types for this deep build path.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

export interface ExtractedPage {
  pageNumber: number;
  text: string;
  needsOcr: boolean;
}

async function openDocument(filePath: string) {
  const data = new Uint8Array(await readFile(filePath));
  return pdfjs.getDocument({ data, useSystemFonts: true, isEvalSupported: false }).promise;
}

export async function extractPdf(filePath: string): Promise<{ pageCount: number; pages: ExtractedPage[] }> {
  const doc = await openDocument(filePath);
  const pageCount = doc.numPages;
  const pages: ExtractedPage[] = [];

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const page = await doc.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => {
        if (!('str' in item)) return '';
        return item.str + (item.hasEOL ? '\n' : '');
      })
      .join('')
      .trim();
    pages.push({ pageNumber, text, needsOcr: text.length < 20 });
    page.cleanup();
  }

  await doc.destroy();
  return { pageCount, pages };
}

export async function renderPageToPng(filePath: string, pageNumber: number, dpi = 144): Promise<Buffer> {
  const doc = await openDocument(filePath);
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: dpi / 72 });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const context = canvas.getContext('2d');

  await page.render({
    canvasContext: context as unknown as CanvasRenderingContext2D,
    viewport
  } as never).promise;

  const png = canvas.toBuffer('image/png');
  page.cleanup();
  await doc.destroy();
  return png;
}
