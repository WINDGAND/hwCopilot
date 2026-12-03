import { describe, expect, it, vi } from 'vitest';
import { IngestManager, type IngestChild } from '../../src/main/rag/ingestManager';
import type { IngestWorkerOut } from '../../src/main/rag/ingestProtocol';
import type { DocumentRecord, ModelConfig } from '../../src/shared/types';

function fakeChild(): {
  child: IngestChild;
  emit: (message: IngestWorkerOut) => void;
  exit: (code?: number) => void;
} {
  let onMessage: ((message: IngestWorkerOut) => void) | null = null;
  let onExit: ((code: number) => void) | null = null;
  return {
    child: {
      postMessage: vi.fn(),
      onMessage: (listener) => (onMessage = listener),
      onExit: (listener) => (onExit = listener),
      kill: vi.fn()
    },
    emit: (message) => onMessage?.(message),
    exit: (code = 0) => onExit?.(code)
  };
}

const models: ModelConfig = {
  baseUrl: 'http://x/v1',
  chatModel: 'chat',
  visionModel: 'vl',
  embeddingModel: 'emb',
  embeddingDim: 4
};

function document(id: string): DocumentRecord {
  return {
    id,
    libraryId: 'lib',
    title: `${id}.pdf`,
    filePath: `C:/tmp/${id}.pdf`,
    sha256: id,
    pageCount: 1,
    status: 'pending',
    error: null,
    createdAt: 1
  };
}

describe('IngestManager', () => {
  it('processes documents one at a time in queue order', () => {
    const children: Array<ReturnType<typeof fakeChild>> = [];
    const results: string[] = [];
    const manager = new IngestManager({
      workerPath: 'worker.js',
      spawn: () => {
        const fake = fakeChild();
        children.push(fake);
        return fake.child;
      },
      getDocument: (id) => document(id),
      getModels: () => models,
      getApiKey: () => 'key',
      onProgress: () => undefined,
      onResult: (id) => results.push(id),
      onError: () => undefined
    });

    manager.enqueue('a');
    manager.enqueue('b');
    expect(children).toHaveLength(1);

    children[0].emit({
      type: 'result',
      documentId: 'a',
      pageCount: 1,
      chunks: [],
      vectors: []
    });
    expect(results).toEqual(['a']);
    expect(children).toHaveLength(2);

    children[1].emit({
      type: 'result',
      documentId: 'b',
      pageCount: 1,
      chunks: [],
      vectors: []
    });
    expect(results).toEqual(['a', 'b']);
  });

  it('reports worker errors and continues', () => {
    const children: Array<ReturnType<typeof fakeChild>> = [];
    const errors: string[] = [];
    const manager = new IngestManager({
      workerPath: 'worker.js',
      spawn: () => {
        const fake = fakeChild();
        children.push(fake);
        return fake.child;
      },
      getDocument: (id) => document(id),
      getModels: () => models,
      getApiKey: () => 'key',
      onProgress: () => undefined,
      onResult: () => undefined,
      onError: (id, message) => errors.push(`${id}:${message}`)
    });

    manager.enqueue('a');
    children[0].emit({ type: 'error', documentId: 'a', message: 'boom' });
    expect(errors).toEqual(['a:boom']);
  });

  it('fails when the worker exits without a result', () => {
    const fake = fakeChild();
    const errors: string[] = [];
    const manager = new IngestManager({
      workerPath: 'worker.js',
      spawn: () => fake.child,
      getDocument: (id) => document(id),
      getModels: () => models,
      getApiKey: () => 'key',
      onProgress: () => undefined,
      onResult: () => undefined,
      onError: (id, message) => errors.push(`${id}:${message}`)
    });

    manager.enqueue('a');
    fake.exit(1);
    expect(errors[0]).toContain('a:');
    expect(errors[0]).toContain('exited');
  });

  it('cancelAll kills the active worker, clears the queue and suppresses its error', () => {
    const children: Array<ReturnType<typeof fakeChild>> = [];
    const results: string[] = [];
    const errors: string[] = [];
    const manager = new IngestManager({
      workerPath: 'worker.js',
      spawn: () => {
        const fake = fakeChild();
        children.push(fake);
        return fake.child;
      },
      getDocument: (id) => document(id),
      getModels: () => models,
      getApiKey: () => 'key',
      onProgress: () => undefined,
      onResult: (id) => results.push(id),
      onError: (id, message) => errors.push(`${id}:${message}`)
    });

    manager.enqueue('a');
    manager.enqueue('b');
    expect(children).toHaveLength(1);

    manager.cancelAll();

    expect(children[0].child.kill).toHaveBeenCalledTimes(1);
    expect(manager.size).toBe(0);

    // The cancelled worker's exit/message must not report an error or restart.
    children[0].exit(1);
    children[0].emit({ type: 'result', documentId: 'a', pageCount: 1, chunks: [], vectors: [] });
    expect(errors).toEqual([]);
    expect(results).toEqual([]);
    expect(children).toHaveLength(1);
  });

  it('reports an error and frees the queue when postMessage throws', () => {
    const fake = fakeChild();
    fake.child.postMessage = vi.fn(() => {
      throw new Error('worker channel closed');
    });
    const errors: string[] = [];
    const manager = new IngestManager({
      workerPath: 'worker.js',
      spawn: () => fake.child,
      getDocument: (id) => document(id),
      getModels: () => models,
      getApiKey: () => 'key',
      onProgress: () => undefined,
      onResult: () => undefined,
      onError: (id, message) => errors.push(`${id}:${message}`)
    });

    manager.enqueue('a');
    expect(errors).toEqual(['a:worker channel closed']);
    expect(manager.size).toBe(0);
    expect(fake.child.kill).toHaveBeenCalledTimes(1);
  });

  it('fails fast when embedding model is missing', () => {
    let spawned = 0;
    const errors: string[] = [];
    const manager = new IngestManager({
      workerPath: 'worker.js',
      spawn: () => {
        spawned += 1;
        return fakeChild().child;
      },
      getDocument: (id) => document(id),
      getModels: () => ({ ...models, embeddingModel: '' }),
      getApiKey: () => 'key',
      onProgress: () => undefined,
      onResult: () => undefined,
      onError: (_id, message) => errors.push(message)
    });

    manager.enqueue('a');
    expect(spawned).toBe(0);
    expect(errors[0]).toContain('embedding model');
  });
});
