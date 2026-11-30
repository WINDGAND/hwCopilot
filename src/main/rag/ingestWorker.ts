import { embedTexts, transcribeImage } from '../api/openai';
import type { IngestWorkerIn, IngestWorkerOut } from './ingestProtocol';
import { extractPdf, renderPageToPng } from './pdf';
import { runIngestPipeline } from './pipeline';

interface ParentPort {
  on(event: 'message', listener: (event: { data: IngestWorkerIn }) => void): void;
  postMessage(message: IngestWorkerOut): void;
}

const port = (process as unknown as { parentPort?: ParentPort }).parentPort;

if (port) {
  port.on('message', async (event) => {
    const message = event.data;
    if (message.type !== 'ingest') return;

    try {
      const result = await runIngestPipeline(
        {
          filePath: message.filePath,
          chunkChars: message.chunkChars,
          overlapRatio: message.overlapRatio,
          ocrDpi: message.ocrDpi,
          ocr: message.ocr,
          embedding: message.embedding
        },
        { extractPdf, renderPageToPng, transcribeImage, embedTexts },
        (stage, done, total) =>
          port.postMessage({ type: 'progress', documentId: message.documentId, stage, done, total })
      );

      port.postMessage({
        type: 'result',
        documentId: message.documentId,
        pageCount: result.pageCount,
        chunks: result.chunks,
        vectors: result.vectors
      });
    } catch (error) {
      console.error('ingest failed', error);
      port.postMessage({
        type: 'error',
        documentId: message.documentId,
        message: error instanceof Error ? error.message : String(error)
      });
    }
  });
}
