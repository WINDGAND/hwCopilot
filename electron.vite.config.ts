import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

const r = (p: string) => resolve(process.cwd(), p);

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: r('src/main/index.ts'),
          ingestWorker: r('src/main/rag/ingestWorker.ts')
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: { input: r('src/preload/index.ts') }
    }
  },
  renderer: {
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          main: r('src/renderer/index.html'),
          overlay: r('src/renderer/overlay.html'),
          input: r('src/renderer/input.html'),
          panel: r('src/renderer/panel.html'),
          orb: r('src/renderer/orb.html')
        }
      }
    }
  }
});
