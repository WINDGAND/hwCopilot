import { utilityProcess } from 'electron';
import type { IngestChild } from './ingestManager';
import type { IngestWorkerIn, IngestWorkerOut } from './ingestProtocol';

export function spawnIngestWorker(workerPath: string): IngestChild {
  const child = utilityProcess.fork(workerPath, [], { stdio: 'inherit' });
  return {
    pid: child.pid,
    postMessage: (message: IngestWorkerIn) => child.postMessage(message),
    onMessage: (listener: (message: IngestWorkerOut) => void) =>
      child.on('message', (message) => listener(message as IngestWorkerOut)),
    onExit: (listener: (code: number) => void) => child.on('exit', (code) => listener(code)),
    kill: () => child.kill()
  };
}
