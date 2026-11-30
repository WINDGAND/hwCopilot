import { createCanvas } from '@napi-rs/canvas';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface ExtractedPage {
  pageNumber: number;
  text: string;
  needsOcr: boolean;
}

type PdfjsModule = {
  getDocument: (options: {
    data: Uint8Array;
    useSystemFonts?: boolean;
    isEvalSupported?: boolean;
  }) => { promise: Promise<any> };
};

let pdfjsPromise: Promise<PdfjsModule> | null = null;

function loadPdfjs(): Promise<PdfjsModule> {
  if (!pdfjsPromise) {
    const specifier =
      typeof __dirname === 'string' && __dirname.includes('app.asar')
        ? pathToFileURL(
            join(
              process.resourcesPath,
              'app.asar.unpacked',
              'node_modules',
              'pdfjs-dist',
              'legacy',
              'build',
              'pdf.mjs'
            )
          ).href
        : 'pdfjs-dist/legacy/build/pdf.mjs';
    // Keep import() out of the bundler's CJS transform: Node supports dynamic
    // import of ESM from CommonJS, which is how Electron's main/worker runs.
    const dynamicImport = new Function('specifier', 'return import(specifier)') as (
      value: string
    ) => Promise<PdfjsModule>;
    // Test runners evaluate modules in a VM context that has no dynamic
    // import callback; their SSR transform can still resolve this fallback.
    pdfjsPromise = dynamicImport(specifier).catch((error: unknown) => {
      if (error instanceof Error && error.message.includes('dynamic import callback')) {
        return import(specifier) as Promise<PdfjsModule>;
      }
      throw error;
    });
  }
  return pdfjsPromise;
}

async function openDocument(filePath: string) {
  const pdfjs = await loadPdfjs();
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
      .map((item: { str?: string; hasEOL?: boolean }) => {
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
