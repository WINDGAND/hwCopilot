import type { DocumentRecord, ModelConfig } from '../../shared/types';
import { LIMITS } from '../../shared/constants';
import type { IngestWorkerIn, IngestWorkerOut } from './ingestProtocol';
import type { PipelineResult, ProgressStage } from './pipeline';

export interface IngestChild {
  postMessage(message: IngestWorkerIn): void;
  onMessage(listener: (message: IngestWorkerOut) => void): void;
  onExit(listener: (code: number) => void): void;
  kill(): void;
}

export interface IngestManagerDeps {
  workerPath: string;
  spawn: (workerPath: string) => IngestChild;
  getDocument: (id: string) => DocumentRecord | null;
  getModels: () => ModelConfig;
  getApiKey: () => string;
  onProgress: (documentId: string, stage: ProgressStage, done: number, total: number) => void;
  onResult: (documentId: string, result: PipelineResult) => void;
  onError: (documentId: string, message: string) => void;
}

export class IngestManager {
  private queue: string[] = [];
  private active: { documentId: string; child: IngestChild } | null = null;

  constructor(private readonly deps: IngestManagerDeps) {}

  get size(): number {
    return this.queue.length + (this.active ? 1 : 0);
  }

  enqueue(documentId: string): void {
    if (this.active?.documentId === documentId || this.queue.includes(documentId)) return;
    this.queue.push(documentId);
    this.startNext();
  }

  enqueueMany(documentIds: string[]): void {
    for (const id of documentIds) this.enqueue(id);
  }

  private startNext(): void {
    if (this.active) return;
    const documentId = this.queue.shift();
    if (!documentId) return;

    const document = this.deps.getDocument(documentId);
    if (!document) {
      this.startNext();
      return;
    }

    const models = this.deps.getModels();
    if (!models.baseUrl || !models.embeddingModel) {
      this.deps.onError(documentId, 'embedding model is not configured');
      this.startNext();
      return;
    }

    const child = this.deps.spawn(this.deps.workerPath);
    this.active = { documentId, child };
    let settled = false;

    const finish = (action: () => void): void => {
      if (settled) return;
      settled = true;
      this.active = null;
      child.kill();
      action();
      this.startNext();
    };

    child.onMessage((message) => {
      if (message.type === 'progress') {
        this.deps.onProgress(message.documentId, message.stage, message.done, message.total);
        return;
      }
      if (message.type === 'result') {
        finish(() =>
          this.deps.onResult(message.documentId, {
            pageCount: message.pageCount,
            chunks: message.chunks,
            vectors: message.vectors
          })
        );
        return;
      }
      finish(() => this.deps.onError(message.documentId, message.message));
    });

    child.onExit(() => {
      finish(() => this.deps.onError(documentId, 'ingest worker exited unexpectedly'));
    });

    child.postMessage({
      type: 'ingest',
      documentId,
      filePath: document.filePath,
      chunkChars: LIMITS.CHUNK_CHARS,
      overlapRatio: LIMITS.CHUNK_OVERLAP,
      ocrDpi: LIMITS.OCR_DPI,
      ocr: models.visionModel
        ? { baseUrl: models.baseUrl, apiKey: this.deps.getApiKey(), model: models.visionModel }
        : null,
      embedding: { baseUrl: models.baseUrl, apiKey: this.deps.getApiKey(), model: models.embeddingModel }
    });
  }
}
