import { createCanvas } from '@napi-rs/canvas';
import { existsSync } from 'node:fs';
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
    cMapUrl?: string;
    cMapPacked?: boolean;
    standardFontDataUrl?: string;
  }) => { promise: Promise<any> };
};

interface PdfResources {
  cMapUrl?: string;
  standardFontDataUrl?: string;
}

function toDirUrl(directory: string): string {
  return `${pathToFileURL(directory).href.replace(/\/+$/, '')}/`;
}

/**
 * Locate pdfjs-dist's CMap and standard-font assets. CJK PDFs need the CMaps;
 * without them glyphs that rely on a predefined CMap are dropped. Paths differ
 * between dev (node_modules) and the packaged app (asar.unpacked).
 */
function pdfResources(): PdfResources {
  const packaged =
    typeof __dirname === 'string' && __dirname.includes('app.asar')
      ? join(process.resourcesPath, 'app.asar.unpacked', 'node_modules', 'pdfjs-dist')
      : null;
  const candidates = packaged
    ? [packaged]
    : [
        join(__dirname, '../../node_modules/pdfjs-dist'),
        join(__dirname, '../../../node_modules/pdfjs-dist'),
        join(process.cwd(), 'node_modules/pdfjs-dist')
      ];

  for (const base of candidates) {
    const cMaps = join(base, 'cmaps');
    const fonts = join(base, 'standard_fonts');
    if (!existsSync(cMaps) && !existsSync(fonts)) continue;
    return {
      cMapUrl: existsSync(cMaps) ? toDirUrl(cMaps) : undefined,
      standardFontDataUrl: existsSync(fonts) ? toDirUrl(fonts) : undefined
    };
  }
  return {};
}

let pdfjsPromise: Promise<PdfjsModule> | null = null;

/**
 * pdf.js decides at module-evaluation time whether it runs under Node by
 * checking `process.type`. Electron's main process reports "browser", but an
 * ingest utilityProcess reports "utility", which pdf.js treats as a web page
 * and then touches `document` — throwing "document is not defined" before any
 * page is parsed. Force the Node branch while the module evaluates, then put
 * the original value back.
 */
async function importPdfjs(specifier: string): Promise<PdfjsModule> {
  // Keep import() out of the bundler's CJS transform: Node supports dynamic
  // import of ESM from CommonJS, which is how Electron's main/worker runs.
  const dynamicImport = new Function('specifier', 'return import(specifier)') as (
    value: string
  ) => Promise<PdfjsModule>;

  const originalType = process.type;
  const forceNode = Boolean(process.versions.electron && originalType && originalType !== 'browser');
  if (forceNode) {
    try {
      Object.defineProperty(process, 'type', { value: 'browser', configurable: true });
    } catch {
      // Leave it alone; pdf.js will surface its own environment error.
    }
  }
  try {
    try {
      return await dynamicImport(specifier);
    } catch (error) {
      // Test runners evaluate modules in a VM context that has no dynamic
      // import callback; their SSR transform can still resolve this fallback.
      if (error instanceof Error && error.message.includes('dynamic import callback')) {
        return (await import(specifier)) as PdfjsModule;
      }
      throw error;
    }
  } finally {
    if (forceNode) {
      try {
        Object.defineProperty(process, 'type', { value: originalType, configurable: true });
      } catch {
        // The worker process does not rely on process.type after this point.
      }
    }
  }
}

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
    pdfjsPromise = importPdfjs(specifier);
  }
  return pdfjsPromise;
}

async function openDocument(filePath: string) {
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(await readFile(filePath));
  return pdfjs.getDocument({
    data,
    useSystemFonts: true,
    isEvalSupported: false,
    cMapPacked: true,
    ...pdfResources()
  }).promise;
}

export async function extractPdf(filePath: string): Promise<{ pageCount: number; pages: ExtractedPage[] }> {
  const doc = await openDocument(filePath);
  try {
    const pageCount = doc.numPages;
    const pages: ExtractedPage[] = [];

    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        const text = content.items
          .map((item: { str?: string; hasEOL?: boolean }) => {
            if (!('str' in item)) return '';
            return item.str + (item.hasEOL ? '\n' : '');
          })
          .join('')
          .trim();
        pages.push({ pageNumber, text, needsOcr: text.length < 20 });
      } finally {
        page.cleanup();
      }
    }

    return { pageCount, pages };
  } finally {
    await doc.destroy();
  }
}

export async function renderPageToPng(filePath: string, pageNumber: number, dpi = 144): Promise<Buffer> {
  const doc = await openDocument(filePath);
  try {
    const page = await doc.getPage(pageNumber);
    try {
      const viewport = page.getViewport({ scale: dpi / 72 });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const context = canvas.getContext('2d');

      await page.render({
        canvasContext: context as unknown as CanvasRenderingContext2D,
        viewport
      } as never).promise;

      return canvas.toBuffer('image/png');
    } finally {
      page.cleanup();
    }
  } finally {
    await doc.destroy();
  }
}
