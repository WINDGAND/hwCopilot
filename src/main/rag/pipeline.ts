import { chunkPages, type TextChunk } from './chunker';
import type { ExtractedPage } from './pdf';

export interface OcrOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface EmbeddingOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface PipelineInput {
  filePath: string;
  chunkChars: number;
  overlapRatio: number;
  ocrDpi: number;
  ocr: OcrOptions | null;
  embedding: EmbeddingOptions;
}

export interface PipelineDeps {
  extractPdf: (filePath: string) => Promise<{ pageCount: number; pages: ExtractedPage[] }>;
  renderPageToPng: (filePath: string, pageNumber: number, dpi: number) => Promise<Buffer>;
  transcribeImage: (options: OcrOptions & { imageDataUrl: string }) => Promise<string>;
  embedTexts: (
    options: EmbeddingOptions & { input: string[] }
  ) => Promise<number[][]>;
}

export interface PipelineResult {
  pageCount: number;
  chunks: TextChunk[];
  vectors: number[][];
}

export type ProgressStage = 'parse' | 'ocr' | 'chunk' | 'embed';
type Progress = (stage: ProgressStage, done: number, total: number) => void;

export async function runIngestPipeline(
  input: PipelineInput,
  deps: PipelineDeps,
  onProgress: Progress = () => undefined
): Promise<PipelineResult> {
  onProgress('parse', 0, 1);
  const extracted = await deps.extractPdf(input.filePath);
  onProgress('parse', 1, 1);

  const pages = [...extracted.pages];
  if (input.ocr) {
    const needsOcr = pages.filter((page) => page.needsOcr);
    for (let index = 0; index < needsOcr.length; index += 1) {
      const page = needsOcr[index];
      const png = await deps.renderPageToPng(input.filePath, page.pageNumber, input.ocrDpi);
      const text = await deps.transcribeImage({
        ...input.ocr,
        imageDataUrl: `data:image/png;base64,${png.toString('base64')}`
      });
      page.text = text.trim();
      onProgress('ocr', index + 1, needsOcr.length);
    }
  }

  onProgress('chunk', 0, 1);
  const chunks = chunkPages(pages, { maxChars: input.chunkChars, overlapRatio: input.overlapRatio });
  onProgress('chunk', 1, 1);

  const vectors: number[][] = [];
  const texts = chunks.map((chunk) => chunk.text);
  for (let offset = 0; offset < texts.length; offset += 16) {
    const batch = texts.slice(offset, offset + 16);
    const embedded = await deps.embedTexts({ ...input.embedding, input: batch });
    vectors.push(...embedded);
    onProgress('embed', Math.min(offset + batch.length, texts.length), texts.length);
  }

  if (vectors.length !== chunks.length) {
    throw new Error(`embedding count mismatch: chunks=${chunks.length}, vectors=${vectors.length}`);
  }

  return { pageCount: extracted.pageCount, chunks, vectors };
}
