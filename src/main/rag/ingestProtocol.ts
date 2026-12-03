import type { TextChunk } from './chunker';
import type { ProgressStage } from './pipeline';

export interface IngestOcrConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface IngestEmbeddingConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export type IngestWorkerIn = {
  type: 'ingest';
  documentId: string;
  filePath: string;
  chunkChars: number;
  overlapRatio: number;
  ocrDpi: number;
  ocr: IngestOcrConfig | null;
  embedding: IngestEmbeddingConfig;
};

export type IngestWorkerOut =
  | { type: 'progress'; documentId: string; stage: ProgressStage; done: number; total: number }
  | {
      type: 'result';
      documentId: string;
      pageCount: number;
      chunks: TextChunk[];
      vectors: number[][];
    }
  | { type: 'error'; documentId: string; message: string };
