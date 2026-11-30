import { setPriority, constants as osConstants } from 'node:os';
import type { DocumentRecord, ModelConfig } from '../../shared/types';
import { LIMITS } from '../../shared/constants';
import type { IngestWorkerIn, IngestWorkerOut } from './ingestProtocol';
import type { PipelineResult, ProgressStage } from './pipeline';

export interface IngestChild {
  pid?: number;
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

const INGEST_TIMEOUT_MS = 10 * 60 * 1000;

export class IngestManager {
  private queue: string[] = [];
  private active: { documentId: string; child: IngestChild; cancel: () => void } | null = null;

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

  /**
   * Abort the running job and drop everything queued, without reporting the
   * cancelled document as failed. Used before a vector-table rebuild so an
   * in-flight worker cannot persist chunks into the dropped table.
   */
  cancelAll(): void {
    const active = this.active;
    this.queue = [];
    this.active = null;
    if (!active) return;
    active.cancel();
    active.child.kill();
  }

  private startNext(): void {
    if (this.active) return;
    const documentId = this.queue.shift();
    if (!documentId) return;

    let document: DocumentRecord | null;
    try {
      document = this.deps.getDocument(documentId);
    } catch (error) {
      this.safeError(documentId, error);
      this.startNext();
      return;
    }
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
    // PDF parsing is CPU-heavy; keep the UI responsive while it runs.
    if (typeof child.pid === 'number') {
      try {
        setPriority(child.pid, osConstants.priority.PRIORITY_BELOW_NORMAL);
      } catch {
        // Not fatal: the worker still runs at default priority.
      }
    }
    let settled = false;
    let timer: NodeJS.Timeout | null = null;

    const clearTimer = (): void => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const finish = (action: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimer();
      this.active = null;
      child.kill();
      action();
      this.startNext();
    };

    const cancel = (): void => {
      if (settled) return;
      settled = true;
      clearTimer();
    };

    this.active = { documentId, child, cancel };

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

    // A wedged worker must never keep the single-slot queue blocked forever.
    timer = setTimeout(() => {
      finish(() => this.deps.onError(documentId, 'ingest timeout'));
    }, INGEST_TIMEOUT_MS);
    timer.unref?.();

    try {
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
    } catch (error) {
      finish(() => this.safeError(documentId, error));
    }
  }

  private safeError(documentId: string, error: unknown): void {
    try {
      this.deps.onError(documentId, error instanceof Error ? error.message : String(error));
    } catch {
      // Never let a reporting failure wedge the queue.
    }
  }
}
