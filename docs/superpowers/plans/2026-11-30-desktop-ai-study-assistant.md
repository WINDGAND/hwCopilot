# 桌面 AI 学习助手实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 Windows 上交付一个托盘常驻的 AI 学习助手：热键框选截图，结合本地 PDF 资料库作答，答案段自动写入剪贴板，浮层完全透明且不打扰。

**Architecture:** Electron 主进程持有全部关键状态（窗口、热键、剪贴板、SQLite、模型调用、流式解析），渲染进程只做界面；PDF 解析/OCR/embedding 在 `utilityProcess` 中执行，结果回传主进程落库。资料库按库隔离，每库 ≤ 50 个 PDF；检索使用 sqlite-vec，回答按「答案 / 解析 / 引用」三段流式解析，答案段完成即写剪贴板。

**Tech Stack:** Electron 32、electron-vite、TypeScript、React 18、better-sqlite3、sqlite-vec、pdfjs-dist、@napi-rs/canvas、Vitest、Playwright、electron-builder。

## Global Constraints

- 平台：Windows 10/11 x64。
- 所有资料、历史、截图保存在 `%APPDATA%/SearchEngine/`，不做遥测。
- 模型接口一律 OpenAI 兼容：`{baseUrl}/chat/completions`、`{baseUrl}/embeddings`；Key 用 `safeStorage` 加密。
- 每库文件上限 50；每库独立计数。
- 检索默认：候选 500、阈值 0.30、返回 12、进入提示词最多 8 条。
- 切块：约 600 字、重叠 15%、不跨页。
- 请求超时 60 s，自动重试 1 次（仅在未收到任何分片时重试）。
- `pdfjs-dist` 固定 4.10.38（ESM）；Electron 主进程与 worker 为 CJS，必须通过运行时动态 `import()` 加载；打包时必须 `asarUnpack` 整个 `pdfjs-dist`。
- 不实现任何反监测、反截屏、伪装或规避性功能。
- 每个任务结束时测试必须全绿；**若用户暂不允许 git 提交，跳过 commit 步骤，但不得跳过测试与构建验证**。
- 代码注释与提交信息使用英文，界面文案使用中文。

---

## 文件结构总览

```
package.json / electron.vite.config.ts / tsconfig.json / vitest.config.ts
scripts/generate-icons.mjs
resources/tray.png, build/icon.png          # 由脚本生成
src/shared/types.ts                         # 跨进程类型
src/shared/constants.ts                     # 默认配置与限制
src/shared/ipc.ts                           # IPC 通道与负载类型
src/main/index.ts                           # 生命周期入口
src/main/config.ts                          # 配置读写
src/main/secrets.ts                         # API Key 加密存储
src/main/db/database.ts                     # SQLite 打开、schema、向量表
src/main/db/schema.ts                       # SQL
src/main/db/catalog.ts                      # 库/文档/切块/向量
src/main/db/chats.ts                        # 会话
src/main/db/messages.ts                     # 消息与搜索
src/main/db/settings.ts                     # 键值设置
src/main/rag/vector.ts                      # 归一化、相似度、BLOB
src/main/rag/chunker.ts                     # 页内切块
src/main/rag/pdf.ts                         # 文本抽取、页面渲染
src/main/rag/pipeline.ts                    # 解析→OCR→切块→embedding
src/main/rag/ingestWorker.ts                # utilityProcess 入口
src/main/rag/ingestManager.ts               # 队列与落库
src/main/rag/retrieval.ts                   # 向量检索
src/main/api/openai.ts                      # 流式聊天、embedding、识题/OCR
src/main/answer/parser.ts                   # 三段式流式解析
src/main/answer/citations.ts                # 引用校验
src/main/answer/prompt.ts                   # 系统提示词与消息组装
src/main/answer/orchestrator.ts             # 一次提问的完整编排
src/main/answer/clipboard.ts                # 剪贴板写入适配器
src/main/color/contrast.ts                  # 亮度与字色判定（纯函数）
src/main/color/sampling.ts                  # 抓屏采样环带
src/main/capture.ts                         # 多屏抓屏与裁剪
src/main/windows/overlay.ts                 # 框选层
src/main/windows/input.ts                   # 输入条
src/main/windows/panel.ts                   # 结果浮层
src/main/windows/main.ts                    # 主窗
src/main/hotkeys.ts                         # 全局热键
src/main/tray.ts                            # 托盘
src/main/ipc/handlers.ts                    # IPC 处理
src/main/appState.ts                        # 活动聊天、待发送截图、窗口引用
src/preload/index.ts                        # contextBridge API
src/renderer/index.html                     # 主窗页面
src/renderer/overlay.html / input.html / panel.html
src/renderer/src/main-window.tsx
src/renderer/src/overlay.tsx
src/renderer/src/input.tsx
src/renderer/src/panel.tsx
src/renderer/src/styles.css
tests/unit/*.test.ts
tests/e2e/app.spec.ts
```

---

## Task 1: 项目脚手架与测试运行器

**Files:**
- Create: `package.json`, `electron.vite.config.ts`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`
- Create: `scripts/generate-icons.mjs`
- Create: `src/shared/types.ts`, `src/shared/constants.ts`
- Create: `src/main/index.ts`, `src/preload/index.ts`
- Create: `src/renderer/index.html`, `src/renderer/src/main-window.tsx`, `src/renderer/src/styles.css`
- Test: `tests/unit/smoke.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces: `AppConfig`、`ModelConfig`、`AppearanceConfig`、`HotkeyConfig`、`LibraryRecord`、`DocumentRecord`、`ChatRecord`、`MessageRecord`、`RetrievedChunk`、`Citation`、`CitationSource`、`PanelState`、`QuestionInfo`、`AnswerResult`、`QuestionType`、`DocumentStatus`、`MessageStatus`、`TextColor`、`Rect`、`Rgb`、`ContentPart`、`ChatMessage`；`DEFAULT_CONFIG`、`LIMITS`、`MARKERS`；测试命令 `npm test`（在 Electron 的 Node ABI 下运行 Vitest）。

- [ ] **Step 1: 创建工程配置文件**

`package.json`：

```json
{
  "name": "searchengine",
  "version": "0.1.0",
  "private": true,
  "main": "out/main/index.js",
  "scripts": {
    "dev": "electron-vite dev",
    "build": "electron-vite build",
    "start": "electron-vite preview",
    "typecheck": "tsc --noEmit",
    "test": "cross-env ELECTRON_RUN_AS_NODE=1 electron ./node_modules/vitest/vitest.mjs run",
    "test:watch": "cross-env ELECTRON_RUN_AS_NODE=1 electron ./node_modules/vitest/vitest.mjs",
    "e2e": "playwright test",
    "icons": "node scripts/generate-icons.mjs",
    "postinstall": "electron-builder install-app-deps && npm run icons",
    "dist": "npm run build && electron-builder"
  },
  "dependencies": {
    "@napi-rs/canvas": "^0.1.56",
    "better-sqlite3": "^11.5.0",
    "pdfjs-dist": "^4.7.76",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "sqlite-vec": "^0.1.6"
  },
  "devDependencies": {
    "@playwright/test": "^1.48.0",
    "@types/better-sqlite3": "^7.6.11",
    "@types/node": "^22.7.5",
    "@types/react": "^18.3.11",
    "@types/react-dom": "^18.3.1",
    "@vitejs/plugin-react": "^4.3.2",
    "cross-env": "^7.0.3",
    "electron": "^32.2.0",
    "electron-builder": "^25.1.8",
    "electron-vite": "^2.3.0",
    "pdf-lib": "^1.17.1",
    "typescript": "^5.6.3",
    "vite": "^5.4.10",
    "vitest": "^2.1.4"
  }
}
```

`electron.vite.config.ts`：

```ts
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

const r = (p: string) => resolve(process.cwd(), p);

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: { index: r('src/main/index.ts') }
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
        input: { main: r('src/renderer/index.html') }
      }
    }
  }
});
```

`tsconfig.json`：

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "allowSyntheticDefaultImports": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "types": ["node"],
    "noEmit": true
  },
  "include": ["src", "tests", "scripts"]
}
```

`vitest.config.ts`：

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    pool: 'threads',
    testTimeout: 30000
  }
});
```

`.gitignore`：

```
node_modules/
out/
dist/
resources/*.png
build/icon.png
*.log
```

- [ ] **Step 2: 图标生成脚本**

`scripts/generate-icons.mjs`：

```js
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';

mkdirSync('resources', { recursive: true });
mkdirSync('build', { recursive: true });

function draw(size) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#111111';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size * 0.46, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${Math.round(size * 0.52)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('S', size / 2, size / 2 + size * 0.02);
  return canvas.toBuffer('image/png');
}

writeFileSync('resources/tray.png', draw(32));
writeFileSync('build/icon.png', draw(512));
console.log('icons generated');
```

- [ ] **Step 3: 共享类型与常量**

`src/shared/types.ts`：

```ts
export type QuestionType = 'mcq' | 'fill' | 'short' | 'calc' | 'proof' | 'judge' | 'other';
export type TextColor = 'white' | 'black';
export type DocumentStatus = 'pending' | 'processing' | 'ready' | 'failed';
export type MessageStatus = 'ok' | 'incomplete' | 'error';

export interface Rect { x: number; y: number; width: number; height: number }
export interface Rgb { r: number; g: number; b: number }

export interface ModelConfig {
  baseUrl: string;
  chatModel: string;
  visionModel: string;
  embeddingModel: string;
  embeddingDim: number;
}

export interface AppearanceConfig {
  backdropOpacity: number;
  textColorMode: 'auto' | 'white' | 'black';
  panelAutoHideMs: number | null;
  panelMargin: number;
  panelMaxWidth: number;
}

export interface HotkeyConfig { capture: string; input: string }

export interface AppConfig {
  models: ModelConfig;
  appearance: AppearanceConfig;
  hotkeys: HotkeyConfig;
}

export interface LibraryRecord { id: string; name: string; createdAt: number }

export interface DocumentRecord {
  id: string;
  libraryId: string;
  title: string;
  filePath: string;
  sha256: string;
  pageCount: number | null;
  status: DocumentStatus;
  error: string | null;
  createdAt: number;
}

export interface ChatRecord { id: string; title: string | null; createdAt: number; updatedAt: number }

export interface Citation {
  raw: string;
  libraryName: string | null;
  fileName: string;
  pages: number[];
  valid: boolean;
}

export interface CitationSource { libraryName: string; fileName: string; pages: number[] }

export interface RetrievedChunk {
  chunkId: number;
  documentId: string;
  libraryId: string;
  libraryName: string;
  fileName: string;
  pageFrom: number;
  pageTo: number;
  text: string;
  similarity: number;
}

export interface MessageRecord {
  id: string;
  chatId: string;
  role: 'user' | 'assistant';
  text: string | null;
  imagePath: string | null;
  questionType: QuestionType | null;
  answer: string | null;
  analysis: string | null;
  citations: Citation[] | null;
  model: string | null;
  status: MessageStatus;
  createdAt: number;
}

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

export interface QuestionInfo { type: QuestionType; questionText: string }

export interface AnswerResult {
  answer: string | null;
  analysis: string;
  citations: Citation[];
  status: MessageStatus;
  raw: string;
}

export interface PanelState {
  messageId: string;
  answer: string;
  analysis: string;
  citations: Citation[];
  phase: 'streaming' | 'ok' | 'incomplete' | 'error';
  copied: boolean;
  error?: string;
}
```

`src/shared/constants.ts`：

```ts
import type { AppConfig } from './types';

export const DEFAULT_CONFIG: AppConfig = {
  models: {
    baseUrl: 'https://api.ohmygpt.com/v1',
    chatModel: '',
    visionModel: '',
    embeddingModel: '',
    embeddingDim: 1024
  },
  appearance: {
    backdropOpacity: 0,
    textColorMode: 'auto',
    panelAutoHideMs: null,
    panelMargin: 24,
    panelMaxWidth: 420
  },
  hotkeys: { capture: 'Alt+Q', input: 'Alt+E' }
};

export const LIMITS = {
  FILES_PER_LIBRARY: 50,
  TOP_K: 12,
  PROMPT_CHUNKS: 8,
  MIN_SIMILARITY: 0.3,
  CANDIDATE_K: 500,
  CHUNK_CHARS: 600,
  CHUNK_OVERLAP: 0.15,
  OCR_DPI: 144,
  REQUEST_TIMEOUT_MS: 60000,
  QUESTION_TIMEOUT_MS: 30000,
  EMBED_BATCH: 16
} as const;

export const MARKERS = {
  answer: '【答案】',
  analysis: '【解析】',
  citations: '【引用】'
} as const;
```

- [ ] **Step 4: 最小主进程、preload 与渲染入口**

`src/main/index.ts`：

```ts
import { app, BrowserWindow, ipcMain } from 'electron';
import { join } from 'node:path';

let mainWindow: BrowserWindow | null = null;

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  win.once('ready-to-show', () => win.show());
  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/index.html`);
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'));
  }
  return win;
}

app.whenReady().then(() => {
  ipcMain.handle('app:ping', () => 'pong');
  mainWindow = createMainWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

export { mainWindow };
```

`src/preload/index.ts`：

```ts
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
  ping: (): Promise<string> => ipcRenderer.invoke('app:ping')
});
```

`src/renderer/index.html`：

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>SearchEngine</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main-window.tsx"></script>
  </body>
</html>
```

`src/renderer/src/main-window.tsx`：

```tsx
import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

function App(): JSX.Element {
  return <main className="shell">SearchEngine</main>;
}

createRoot(document.getElementById('root')!).render(<App />);
```

`src/renderer/src/styles.css`：

```css
:root {
  color-scheme: light;
  font-family: 'Segoe UI', 'Microsoft YaHei UI', sans-serif;
}
* { box-sizing: border-box; }
body { margin: 0; background: #f6f6f4; color: #1a1a1a; }
.shell { padding: 24px; font-size: 15px; }
```

- [ ] **Step 5: 冒烟测试**

`tests/unit/smoke.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { LIMITS, MARKERS, DEFAULT_CONFIG } from '../../src/shared/constants';

describe('shared constants', () => {
  it('locks the agreed limits', () => {
    expect(LIMITS.FILES_PER_LIBRARY).toBe(50);
    expect(LIMITS.TOP_K).toBe(12);
    expect(LIMITS.MIN_SIMILARITY).toBe(0.3);
    expect(MARKERS.answer).toBe('【答案】');
    expect(MARKERS.analysis).toBe('【解析】');
    expect(MARKERS.citations).toBe('【引用】');
  });

  it('has complete default config', () => {
    expect(DEFAULT_CONFIG.models.embeddingDim).toBe(1024);
    expect(DEFAULT_CONFIG.appearance.backdropOpacity).toBe(0);
    expect(DEFAULT_CONFIG.hotkeys.capture).toBe('Alt+Q');
  });
});
```

- [ ] **Step 6: 安装依赖并跑测试**

Run: `npm install`
Expected: 安装成功；`postinstall` 生成 `resources/tray.png` 与 `build/icon.png`。

Run: `npm test`
Expected: `2 passed`。

- [ ] **Step 7: 构建验证**

Run: `npm run build`
Expected: 生成 `out/main/index.js`、`out/preload/index.js`、`out/renderer/index.html`，无报错。

- [ ] **Step 8: 提交（如允许）**

```bash
git init
git add .
git commit -m "chore: scaffold electron app with shared types"
```

---

## Task 2: SQLite 数据层与向量表

**Files:**
- Create: `src/main/db/schema.ts`
- Create: `src/main/db/database.ts`
- Create: `src/main/db/catalog.ts`
- Create: `src/main/db/chats.ts`
- Create: `src/main/db/messages.ts`
- Create: `src/main/db/settings.ts`
- Create: `src/main/rag/vector.ts`
- Test: `tests/unit/db.test.ts`

**Interfaces:**
- Consumes: `LibraryRecord`、`DocumentRecord`、`ChatRecord`、`MessageRecord`、`Citation`、`DocumentStatus`、`QuestionType`、`MessageStatus`
- Produces:
  - `class Db { raw: BetterSqlite3.Database; constructor(file: string, dimensions: number); close(): void }`
  - `class EmbeddingDimensionMismatchError`
  - `recreateVectorTable(db: Db, dim: number): void`
  - `createLibrary(db, name: string): LibraryRecord`
  - `listLibraries(db): LibraryRecord[]`
  - `renameLibrary(db, id: string, name: string): void`
  - `deleteLibrary(db, id: string): void`
  - `countDocuments(db, libraryId: string): number`
  - `createDocument(db, input: { libraryId: string; title: string; filePath: string; sha256: string; pageCount: number | null }): DocumentRecord`
  - `findDocumentByHash(db, libraryId: string, sha256: string): DocumentRecord | null`
  - `listDocuments(db, libraryId: string): DocumentRecord[]`
  - `updateDocumentStatus(db, id: string, status: DocumentStatus, error?: string | null, pageCount?: number): void`
  - `deleteDocument(db, id: string): void`
  - `resetProcessingToPending(db): void`
  - `insertChunks(db, documentId: string, chunks: Array<{ pageFrom: number; pageTo: number; seq: number; text: string }>): number[]`
  - `insertVectors(db, chunkIds: number[], vectors: number[][]): void`
  - `searchVectors(db, query: number[], k: number): Array<{ chunkId: number; distance: number }>`
  - `getChunksWithSource(db, chunkIds: number[]): SourceChunk[]`
  - `createChat(db, libraryIds: string[]): ChatRecord`
  - `getChat(db, id: string): ChatRecord | null`
  - `listChats(db): ChatRecord[]`
  - `getChatLibraries(db, chatId: string): LibraryRecord[]`
  - `setChatLibraries(db, chatId: string, libraryIds: string[]): void`
  - `touchChat(db, id: string): void`
  - `deleteChat(db, id: string): void`
  - `insertMessage(db, input: NewMessage): MessageRecord`
  - `updateAssistantMessage(db, id: string, patch: { answer: string | null; analysis: string; citations: Citation[]; status: MessageStatus; model: string }): void`
  - `listMessages(db, chatId: string): MessageRecord[]`
  - `searchMessages(db, query: string, limit?: number): MessageRecord[]`
  - `getSetting(db, key: string): string | null`
  - `setSetting(db, key: string, value: string): void`

- [ ] **Step 1: 编写失败测试**

`tests/unit/db.test.ts`：

```ts
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Db, EmbeddingDimensionMismatchError } from '../../src/main/db/database';
import {
  createDocument,
  createLibrary,
  deleteLibrary,
  getChunksWithSource,
  insertChunks,
  insertVectors,
  listDocuments,
  searchVectors
} from '../../src/main/db/catalog';
import { createChat, getChatLibraries } from '../../src/main/db/chats';
import { insertMessage, searchMessages } from '../../src/main/db/messages';
import { createSourceFixture } from './fixtures/dbFixture';

let dir: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-db-'));
  db = new Db(join(dir, 'test.db'), 4);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('database', () => {
  it('stores libraries and documents', () => {
    const lib = createLibrary(db, '高数');
    expect(lib.name).toBe('高数');

    const doc = createDocument(db, {
      libraryId: lib.id,
      title: '上册.pdf',
      filePath: 'C:/tmp/上册.pdf',
      sha256: 'abc',
      pageCount: 120
    });
    expect(doc.status).toBe('pending');
    expect(listDocuments(db, lib.id)).toHaveLength(1);
  });

  it('returns nearest vector and cosine similarity', () => {
    const { chunkIds } = createSourceFixture(db);
    insertVectors(db, chunkIds, [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0.6, 0.8, 0, 0]
    ]);
    const rows = searchVectors(db, [0.6, 0.8, 0, 0], 2);
    expect(rows[0].chunkId).toBe(chunkIds[2]);
    expect(rows[0].distance).toBeLessThan(0.01);

    const source = getChunksWithSource(db, [chunkIds[2]]);
    expect(source[0].libraryName).toBe('高数');
    expect(source[0].fileName).toBe('上册.pdf');
    expect(source[0].pageFrom).toBe(5);
  });

  it('cascades library delete and clears vectors', () => {
    createSourceFixture(db);
    const libs = db.raw.prepare('SELECT id FROM libraries').all() as Array<{ id: string }>;
    deleteLibrary(db, libs[0].id);
    const chunks = db.raw.prepare('SELECT COUNT(*) AS c FROM chunks').get() as { c: number };
    const vectors = db.raw.prepare('SELECT COUNT(*) AS c FROM vec_chunks').get() as { c: number };
    expect(chunks.c).toBe(0);
    expect(vectors.c).toBe(0);
  });

  it('searches chinese message text with fts5 trigram', () => {
    const lib = createLibrary(db, '高数');
    const chat = createChat(db, [lib.id]);
    expect(getChatLibraries(db, chat.id)[0].name).toBe('高数');
    insertMessage(db, {
      chatId: chat.id,
      role: 'assistant',
      answer: '傅里叶级数的展开',
      status: 'ok'
    });
    const hits = searchMessages(db, '傅里叶');
    expect(hits).toHaveLength(1);
    expect(hits[0].answer).toContain('傅里叶');
  });

  it('rejects embedding dimension mismatch', () => {
    const file = join(dir, 'mismatch.db');
    const first = new Db(file, 4);
    first.close();
    expect(() => new Db(file, 8)).toThrow(EmbeddingDimensionMismatchError);
  });
});
```

`tests/unit/fixtures/dbFixture.ts`：

```ts
import { createDocument, createLibrary, insertChunks } from '../../../src/main/db/catalog';
import type { Db } from '../../../src/main/db/database';

export function createSourceFixture(db: Db): { libraryId: string; documentId: string; chunkIds: number[] } {
  const lib = createLibrary(db, '高数');
  const doc = createDocument(db, {
    libraryId: lib.id,
    title: '上册.pdf',
    filePath: 'C:/tmp/上册.pdf',
    sha256: 'hash-1',
    pageCount: 120
  });
  const chunkIds = insertChunks(db, doc.id, [
    { pageFrom: 3, pageTo: 3, seq: 0, text: '极限的定义' },
    { pageFrom: 4, pageTo: 4, seq: 1, text: '导数与微分' },
    { pageFrom: 5, pageTo: 5, seq: 2, text: '中值定理' }
  ]);
  return { libraryId: lib.id, documentId: doc.id, chunkIds };
}
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- tests/unit/db.test.ts`
Expected: FAIL，提示找不到 `src/main/db/database`。

- [ ] **Step 3: 实现 schema 与向量工具**

`src/main/rag/vector.ts`：

```ts
export function normalize(vec: number[]): Float32Array {
  let sum = 0;
  for (const v of vec) sum += v * v;
  const len = Math.sqrt(sum) || 1;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i += 1) out[i] = vec[i] / len;
  return out;
}

export function toBlob(vec: Float32Array): Buffer {
  return Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength);
}

export function cosineFromL2(distance: number): number {
  const value = 1 - (distance * distance) / 2;
  return Math.max(-1, Math.min(1, value));
}
```

`src/main/db/schema.ts`：

```ts
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS libraries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  file_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  page_count INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  error TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(library_id, sha256)
);

CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page_from INTEGER NOT NULL,
  page_to INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  text TEXT NOT NULL,
  char_count INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chunks_document ON chunks(document_id);

CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  title TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_libraries (
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  PRIMARY KEY(chat_id, library_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  text TEXT,
  image_path TEXT,
  question_type TEXT,
  answer TEXT,
  analysis TEXT,
  citations_json TEXT,
  model TEXT,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, created_at);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
  text, answer, analysis,
  content='messages',
  content_rowid='rowid',
  tokenize='trigram'
);

CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(rowid, text, answer, analysis)
  VALUES (new.rowid, new.text, new.answer, new.analysis);
END;

CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, text, answer, analysis)
  VALUES ('delete', old.rowid, old.text, old.answer, old.analysis);
END;

CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, text, answer, analysis)
  VALUES ('delete', old.rowid, old.text, old.answer, old.analysis);
  INSERT INTO messages_fts(rowid, text, answer, analysis)
  VALUES (new.rowid, new.text, new.answer, new.analysis);
END;
`;

export function vectorTableSql(dimensions: number): string {
  return `CREATE VIRTUAL TABLE IF NOT EXISTS vec_chunks USING vec0(embedding float[${dimensions}]);`;
}
```

- [ ] **Step 4: 实现数据库打开与维度校验**

`src/main/db/database.ts`：

```ts
import BetterSqlite3 from 'better-sqlite3';
import * as sqliteVec from 'sqlite-vec';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { SCHEMA, vectorTableSql } from './schema';

export class EmbeddingDimensionMismatchError extends Error {
  constructor(public readonly stored: number, public readonly requested: number) {
    super(`embedding dimension mismatch: stored=${stored}, requested=${requested}`);
    this.name = 'EmbeddingDimensionMismatchError';
  }
}

export class Db {
  readonly raw: BetterSqlite3.Database;

  constructor(file: string, dimensions: number) {
    mkdirSync(dirname(file), { recursive: true });
    this.raw = new BetterSqlite3(file);
    this.raw.pragma('journal_mode = WAL');
    this.raw.pragma('foreign_keys = ON');
    this.raw.pragma('busy_timeout = 5000');
    // In a packaged app the extension lives in app.asar.unpacked, and SQLite's
    // dlopen cannot read through asar, so rewrite the path before loading.
    const extensionPath = sqliteVec.getLoadablePath().replace('app.asar', 'app.asar.unpacked');
    this.raw.loadExtension(extensionPath);
    this.raw.exec(SCHEMA);

    const stored = this.raw
      .prepare("SELECT value FROM settings WHERE key = 'embedding_dim'")
      .get() as { value: string } | undefined;
    if (stored && Number(stored.value) !== dimensions) {
      this.raw.close();
      throw new EmbeddingDimensionMismatchError(Number(stored.value), dimensions);
    }

    this.raw.exec(vectorTableSql(dimensions));
    this.raw
      .prepare("INSERT OR IGNORE INTO settings(key, value) VALUES('embedding_dim', ?)")
      .run(String(dimensions));
  }

  close(): void {
    this.raw.close();
  }
}

export function recreateVectorTable(db: Db, dimensions: number): void {
  const tx = db.raw.transaction(() => {
    db.raw.exec('DROP TABLE IF EXISTS vec_chunks');
    db.raw.exec('DELETE FROM chunks');
    db.raw.exec(vectorTableSql(dimensions));
    db.raw
      .prepare("INSERT INTO settings(key, value) VALUES('embedding_dim', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(String(dimensions));
    db.raw.prepare("UPDATE documents SET status = 'pending', error = NULL").run();
  });
  tx();
}
```

- [ ] **Step 5: 实现 catalog（库、文档、切块、向量）**

`src/main/db/catalog.ts`：

```ts
import { randomUUID } from 'node:crypto';
import type { Db } from './database';
import type { DocumentRecord, DocumentStatus, LibraryRecord } from '../../shared/types';
import { normalize, toBlob } from '../rag/vector';

interface LibraryRow { id: string; name: string; created_at: number }
interface DocumentRow {
  id: string;
  library_id: string;
  title: string;
  file_path: string;
  sha256: string;
  page_count: number | null;
  status: DocumentStatus;
  error: string | null;
  created_at: number;
}

const toLibrary = (row: LibraryRow): LibraryRecord => ({
  id: row.id,
  name: row.name,
  createdAt: row.created_at
});

const toDocument = (row: DocumentRow): DocumentRecord => ({
  id: row.id,
  libraryId: row.library_id,
  title: row.title,
  filePath: row.file_path,
  sha256: row.sha256,
  pageCount: row.page_count,
  status: row.status,
  error: row.error,
  createdAt: row.created_at
});

export function createLibrary(db: Db, name: string): LibraryRecord {
  const row: LibraryRow = { id: randomUUID(), name, created_at: Date.now() };
  db.raw
    .prepare('INSERT INTO libraries(id, name, created_at) VALUES (?, ?, ?)')
    .run(row.id, row.name, row.created_at);
  return toLibrary(row);
}

export function listLibraries(db: Db): LibraryRecord[] {
  const rows = db.raw
    .prepare('SELECT id, name, created_at FROM libraries ORDER BY created_at ASC')
    .all() as LibraryRow[];
  return rows.map(toLibrary);
}

export function renameLibrary(db: Db, id: string, name: string): void {
  db.raw.prepare('UPDATE libraries SET name = ? WHERE id = ?').run(name, id);
}

export function deleteLibrary(db: Db, id: string): void {
  const tx = db.raw.transaction(() => {
    db.raw
      .prepare('DELETE FROM vec_chunks WHERE rowid IN (SELECT c.id FROM chunks c JOIN documents d ON d.id = c.document_id WHERE d.library_id = ?)')
      .run(id);
    db.raw.prepare('DELETE FROM libraries WHERE id = ?').run(id);
  });
  tx();
}

export function countDocuments(db: Db, libraryId: string): number {
  const row = db.raw
    .prepare('SELECT COUNT(*) AS c FROM documents WHERE library_id = ?')
    .get(libraryId) as { c: number };
  return row.c;
}

export function createDocument(
  db: Db,
  input: { libraryId: string; title: string; filePath: string; sha256: string; pageCount: number | null }
): DocumentRecord {
  const row: DocumentRow = {
    id: randomUUID(),
    library_id: input.libraryId,
    title: input.title,
    file_path: input.filePath,
    sha256: input.sha256,
    page_count: input.pageCount,
    status: 'pending',
    error: null,
    created_at: Date.now()
  };
  db.raw
    .prepare(
      `INSERT INTO documents(id, library_id, title, file_path, sha256, page_count, status, error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      row.id,
      row.library_id,
      row.title,
      row.file_path,
      row.sha256,
      row.page_count,
      row.status,
      row.error,
      row.created_at
    );
  return toDocument(row);
}

export function findDocumentByHash(db: Db, libraryId: string, sha256: string): DocumentRecord | null {
  const row = db.raw
    .prepare('SELECT * FROM documents WHERE library_id = ? AND sha256 = ?')
    .get(libraryId, sha256) as DocumentRow | undefined;
  return row ? toDocument(row) : null;
}

export function listDocuments(db: Db, libraryId: string): DocumentRecord[] {
  const rows = db.raw
    .prepare('SELECT * FROM documents WHERE library_id = ? ORDER BY created_at ASC')
    .all(libraryId) as DocumentRow[];
  return rows.map(toDocument);
}

export function updateDocumentStatus(
  db: Db,
  id: string,
  status: DocumentStatus,
  error: string | null = null,
  pageCount?: number
): void {
  if (pageCount === undefined) {
    db.raw.prepare('UPDATE documents SET status = ?, error = ? WHERE id = ?').run(status, error, id);
  } else {
    db.raw
      .prepare('UPDATE documents SET status = ?, error = ?, page_count = ? WHERE id = ?')
      .run(status, error, pageCount, id);
  }
}

export function deleteDocument(db: Db, id: string): void {
  const tx = db.raw.transaction(() => {
    db.raw
      .prepare('DELETE FROM vec_chunks WHERE rowid IN (SELECT id FROM chunks WHERE document_id = ?)')
      .run(id);
    db.raw.prepare('DELETE FROM documents WHERE id = ?').run(id);
  });
  tx();
}

export function resetProcessingToPending(db: Db): void {
  db.raw.prepare("UPDATE documents SET status = 'pending', error = NULL WHERE status = 'processing'").run();
}

export function insertChunks(
  db: Db,
  documentId: string,
  chunks: Array<{ pageFrom: number; pageTo: number; seq: number; text: string }>
): number[] {
  const insert = db.raw.prepare(
    'INSERT INTO chunks(document_id, page_from, page_to, seq, text, char_count) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const tx = db.raw.transaction(() =>
    chunks.map((chunk) =>
      Number(
        insert.run(documentId, chunk.pageFrom, chunk.pageTo, chunk.seq, chunk.text, chunk.text.length)
          .lastInsertRowid
      )
    )
  );
  return tx();
}

export function insertVectors(db: Db, chunkIds: number[], vectors: number[][]): void {
  if (chunkIds.length !== vectors.length) {
    throw new Error('chunkIds and vectors length mismatch');
  }
  const insert = db.raw.prepare('INSERT INTO vec_chunks(rowid, embedding) VALUES (?, ?)');
  const tx = db.raw.transaction(() => {
    for (let i = 0; i < chunkIds.length; i += 1) {
      insert.run(BigInt(chunkIds[i]), toBlob(normalize(vectors[i])));
    }
  });
  tx();
}

export function searchVectors(db: Db, query: number[], k: number): Array<{ chunkId: number; distance: number }> {
  const rows = db.raw
    .prepare('SELECT rowid AS chunkId, distance FROM vec_chunks WHERE embedding MATCH ? AND k = ? ORDER BY distance')
    .all(toBlob(normalize(query)), k) as Array<{ chunkId: number; distance: number }>;
  return rows;
}

export interface SourceChunk {
  chunkId: number;
  documentId: string;
  libraryId: string;
  libraryName: string;
  fileName: string;
  pageFrom: number;
  pageTo: number;
  text: string;
}

export function getChunksWithSource(db: Db, chunkIds: number[]): SourceChunk[] {
  if (chunkIds.length === 0) return [];
  const placeholders = chunkIds.map(() => '?').join(', ');
  const rows = db.raw
    .prepare(
      `SELECT c.id AS chunkId, c.document_id AS documentId, c.page_from AS pageFrom, c.page_to AS pageTo,
              c.text AS text, d.library_id AS libraryId, d.title AS fileName, l.name AS libraryName
       FROM chunks c
       JOIN documents d ON d.id = c.document_id
       JOIN libraries l ON l.id = d.library_id
       WHERE c.id IN (${placeholders})`
    )
    .all(...chunkIds) as SourceChunk[];
  return rows;
}
```

- [ ] **Step 6: 实现会话、消息与设置**

`src/main/db/chats.ts`：

```ts
import { randomUUID } from 'node:crypto';
import type { Db } from './database';
import type { ChatRecord, LibraryRecord } from '../../shared/types';

interface ChatRow { id: string; title: string | null; created_at: number; updated_at: number }

const toChat = (row: ChatRow): ChatRecord => ({
  id: row.id,
  title: row.title,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

export function createChat(db: Db, libraryIds: string[]): ChatRecord {
  const now = Date.now();
  const row: ChatRow = { id: randomUUID(), title: null, created_at: now, updated_at: now };
  const tx = db.raw.transaction(() => {
    db.raw
      .prepare('INSERT INTO chats(id, title, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(row.id, row.title, row.created_at, row.updated_at);
    const link = db.raw.prepare('INSERT INTO chat_libraries(chat_id, library_id) VALUES (?, ?)');
    for (const libraryId of libraryIds) link.run(row.id, libraryId);
  });
  tx();
  return toChat(row);
}

export function getChat(db: Db, id: string): ChatRecord | null {
  const row = db.raw.prepare('SELECT * FROM chats WHERE id = ?').get(id) as ChatRow | undefined;
  return row ? toChat(row) : null;
}

export function listChats(db: Db): ChatRecord[] {
  const rows = db.raw.prepare('SELECT * FROM chats ORDER BY updated_at DESC').all() as ChatRow[];
  return rows.map(toChat);
}

export function getChatLibraries(db: Db, chatId: string): LibraryRecord[] {
  const rows = db.raw
    .prepare(
      `SELECT l.id, l.name, l.created_at FROM libraries l
       JOIN chat_libraries cl ON cl.library_id = l.id
       WHERE cl.chat_id = ? ORDER BY l.created_at ASC`
    )
    .all(chatId) as Array<{ id: string; name: string; created_at: number }>;
  return rows.map((row) => ({ id: row.id, name: row.name, createdAt: row.created_at }));
}

export function setChatLibraries(db: Db, chatId: string, libraryIds: string[]): void {
  const tx = db.raw.transaction(() => {
    db.raw.prepare('DELETE FROM chat_libraries WHERE chat_id = ?').run(chatId);
    const link = db.raw.prepare('INSERT INTO chat_libraries(chat_id, library_id) VALUES (?, ?)');
    for (const libraryId of libraryIds) link.run(chatId, libraryId);
    touchChat(db, chatId);
  });
  tx();
}

export function touchChat(db: Db, id: string): void {
  db.raw.prepare('UPDATE chats SET updated_at = ? WHERE id = ?').run(Date.now(), id);
}

export function deleteChat(db: Db, id: string): void {
  db.raw.prepare('DELETE FROM chats WHERE id = ?').run(id);
}
```

`src/main/db/messages.ts`：

```ts
import { randomUUID } from 'node:crypto';
import type { Db } from './database';
import type { Citation, MessageRecord, MessageStatus, QuestionType } from '../../shared/types';

interface MessageRow {
  id: string;
  chat_id: string;
  role: 'user' | 'assistant';
  text: string | null;
  image_path: string | null;
  question_type: QuestionType | null;
  answer: string | null;
  analysis: string | null;
  citations_json: string | null;
  model: string | null;
  status: MessageStatus;
  created_at: number;
}

const toMessage = (row: MessageRow): MessageRecord => ({
  id: row.id,
  chatId: row.chat_id,
  role: row.role,
  text: row.text,
  imagePath: row.image_path,
  questionType: row.question_type,
  answer: row.answer,
  analysis: row.analysis,
  citations: row.citations_json ? (JSON.parse(row.citations_json) as Citation[]) : null,
  model: row.model,
  status: row.status,
  createdAt: row.created_at
});

export interface NewMessage {
  id?: string;
  chatId: string;
  role: 'user' | 'assistant';
  text?: string | null;
  imagePath?: string | null;
  questionType?: QuestionType | null;
  answer?: string | null;
  analysis?: string | null;
  citations?: Citation[] | null;
  model?: string | null;
  status?: MessageStatus;
  createdAt?: number;
}

export function insertMessage(db: Db, input: NewMessage): MessageRecord {
  const row: MessageRow = {
    id: input.id ?? randomUUID(),
    chat_id: input.chatId,
    role: input.role,
    text: input.text ?? null,
    image_path: input.imagePath ?? null,
    question_type: input.questionType ?? null,
    answer: input.answer ?? null,
    analysis: input.analysis ?? null,
    citations_json: input.citations ? JSON.stringify(input.citations) : null,
    model: input.model ?? null,
    status: input.status ?? 'ok',
    created_at: input.createdAt ?? Date.now()
  };
  db.raw
    .prepare(
      `INSERT INTO messages(id, chat_id, role, text, image_path, question_type, answer, analysis, citations_json, model, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      row.id,
      row.chat_id,
      row.role,
      row.text,
      row.image_path,
      row.question_type,
      row.answer,
      row.analysis,
      row.citations_json,
      row.model,
      row.status,
      row.created_at
    );
  return toMessage(row);
}

export function updateAssistantMessage(
  db: Db,
  id: string,
  patch: { answer: string | null; analysis: string; citations: Citation[]; status: MessageStatus; model: string }
): void {
  db.raw
    .prepare('UPDATE messages SET answer = ?, analysis = ?, citations_json = ?, status = ?, model = ? WHERE id = ?')
    .run(patch.answer, patch.analysis, JSON.stringify(patch.citations), patch.status, patch.model, id);
}

export function listMessages(db: Db, chatId: string): MessageRecord[] {
  const rows = db.raw
    .prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY created_at ASC')
    .all(chatId) as MessageRow[];
  return rows.map(toMessage);
}

export function searchMessages(db: Db, query: string, limit = 50): MessageRecord[] {
  const phrase = `"${query.replace(/"/g, '""')}"`;
  const rows = db.raw
    .prepare(
      `SELECT m.* FROM messages m
       JOIN messages_fts f ON f.rowid = m.rowid
       WHERE messages_fts MATCH ?
       ORDER BY rank
       LIMIT ?`
    )
    .all(phrase, limit) as MessageRow[];
  return rows.map(toMessage);
}
```

`src/main/db/settings.ts`：

```ts
import type { Db } from './database';

export function getSetting(db: Db, key: string): string | null {
  const row = db.raw.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : null;
}

export function setSetting(db: Db, key: string, value: string): void {
  db.raw
    .prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value);
}
```

- [ ] **Step 7: 运行测试确认通过**

Run: `npm test -- tests/unit/db.test.ts`
Expected: `5 passed`。

- [ ] **Step 8: 提交（如允许）**

```bash
git add src/main/db src/main/rag/vector.ts tests/unit/db.test.ts tests/unit/fixtures
git commit -m "feat: add sqlite schema, repositories and vector search"
```

---

## Task 3: 流式三段解析器与引用校验

**Files:**
- Create: `src/main/answer/parser.ts`
- Create: `src/main/answer/citations.ts`
- Test: `tests/unit/parser.test.ts`
- Test: `tests/unit/citations.test.ts`

**Interfaces:**
- Consumes: `MARKERS`、`Citation`、`CitationSource`、`RetrievedChunk`
- Produces:
  - `type ParserEvent`
  - `class AnswerStreamParser { feed(delta: string): ParserEvent[]; finish(): ParserEvent[]; readonly text: string }`
  - `validateCitations(text: string, sources: CitationSource[]): Citation[]`
  - `sourcesFromChunks(chunks: RetrievedChunk[]): CitationSource[]`

- [ ] **Step 1: 编写解析器失败测试**

`tests/unit/parser.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { AnswerStreamParser } from '../../src/main/answer/parser';

describe('AnswerStreamParser', () => {
  it('emits answer as soon as analysis marker arrives', () => {
    const parser = new AnswerStreamParser();
    const first = parser.feed('【答案】\nB\n\n【解析】\n选 B 因为…');
    expect(first).toEqual([{ type: 'answerReady', answer: 'B' }]);

    parser.feed('\n【引用】\n- 高数/上册.pdf 第 3 页');
    const end = parser.finish();
    expect(end).toContainEqual({ type: 'analysisReady', analysis: '选 B 因为…' });
    expect(end).toContainEqual({
      type: 'citationsReady',
      citationsText: '- 高数/上册.pdf 第 3 页'
    });
  });

  it('handles markers split across stream chunks', () => {
    const parser = new AnswerStreamParser();
    expect(parser.feed('【答')).toEqual([]);
    expect(parser.feed('案】\nx = 2\n\n【解')).toEqual([]);
    const events = parser.feed('析】\n移项即可。\n\n【引用】\n无');
    expect(events).toEqual([{ type: 'answerReady', answer: 'x = 2' }]);
    const end = parser.finish();
    expect(end).toEqual([
      { type: 'analysisReady', analysis: '移项即可。' },
      { type: 'citationsReady', citationsText: '无' }
    ]);
  });

  it('never emits answer when analysis marker is missing', () => {
    const parser = new AnswerStreamParser();
    parser.feed('【答案】\nB');
    const end = parser.finish();
    expect(end).toEqual([{ type: 'incomplete', reason: 'missing-analysis-marker' }]);
  });

  it('reports empty answer', () => {
    const parser = new AnswerStreamParser();
    const events = parser.feed('【答案】\n \n【解析】\n因为…');
    expect(events).toEqual([{ type: 'incomplete', reason: 'empty-answer' }]);
  });

  it('ignores preamble before the answer marker', () => {
    const parser = new AnswerStreamParser();
    const events = parser.feed('好的，下面是答案：\n【答案】\nC\n【解析】\n理由');
    expect(events).toEqual([{ type: 'answerReady', answer: 'C' }]);
  });

  it('reports missing answer marker on finish', () => {
    const parser = new AnswerStreamParser();
    parser.feed('这道题的答案是 B');
    expect(parser.finish()).toEqual([{ type: 'incomplete', reason: 'missing-answer-marker' }]);
  });

  it('emits analysis without citations when citations marker is missing', () => {
    const parser = new AnswerStreamParser();
    parser.feed('【答案】\nA\n【解析】\n说明');
    const end = parser.finish();
    expect(end).toEqual([
      { type: 'analysisReady', analysis: '说明' },
      { type: 'citationsReady', citationsText: '' }
    ]);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- tests/unit/parser.test.ts`
Expected: FAIL，找不到 `src/main/answer/parser`。

- [ ] **Step 3: 实现解析器**

`src/main/answer/parser.ts`：

```ts
import { MARKERS } from '../../shared/constants';

export type ParserEvent =
  | { type: 'answerReady'; answer: string }
  | { type: 'analysisReady'; analysis: string }
  | { type: 'citationsReady'; citationsText: string }
  | {
      type: 'incomplete';
      reason: 'missing-answer-marker' | 'missing-analysis-marker' | 'empty-answer';
    };

export class AnswerStreamParser {
  private raw = '';
  private answerEmitted = false;
  private analysisEmitted = false;
  private finished = false;

  get text(): string {
    return this.raw;
  }

  feed(delta: string): ParserEvent[] {
    if (this.finished) return [];
    this.raw += delta;
    return this.evaluate(false);
  }

  finish(): ParserEvent[] {
    if (this.finished) return [];
    return this.evaluate(true);
  }

  private evaluate(final: boolean): ParserEvent[] {
    const events: ParserEvent[] = [];
    const answerStart = this.raw.indexOf(MARKERS.answer);

    if (answerStart === -1) {
      if (final) {
        this.finished = true;
        events.push({ type: 'incomplete', reason: 'missing-answer-marker' });
      }
      return events;
    }

    const answerEnd = this.raw.indexOf(MARKERS.analysis, answerStart + MARKERS.answer.length);

    if (answerEnd !== -1 && !this.answerEmitted) {
      const answer = this.raw.slice(answerStart + MARKERS.answer.length, answerEnd).trim();
      this.answerEmitted = true;
      if (answer.length > 0) {
        events.push({ type: 'answerReady', answer });
      } else {
        events.push({ type: 'incomplete', reason: 'empty-answer' });
      }
    }

    if (answerEnd === -1) {
      if (final) {
        this.finished = true;
        events.push({ type: 'incomplete', reason: 'missing-analysis-marker' });
      }
      return events;
    }

    const citationsStart = this.raw.indexOf(MARKERS.citations, answerEnd + MARKERS.analysis.length);

    if (final) {
      this.finished = true;
      if (!this.analysisEmitted) {
        const end = citationsStart === -1 ? this.raw.length : citationsStart;
        const analysis = this.raw.slice(answerEnd + MARKERS.analysis.length, end).trim();
        this.analysisEmitted = true;
        events.push({ type: 'analysisReady', analysis });
      }
      const citationsText =
        citationsStart === -1 ? '' : this.raw.slice(citationsStart + MARKERS.citations.length).trim();
      events.push({ type: 'citationsReady', citationsText });
    }

    return events;
  }
}
```

- [ ] **Step 4: 运行解析器测试**

Run: `npm test -- tests/unit/parser.test.ts`
Expected: `7 passed`。

- [ ] **Step 5: 编写引用校验失败测试**

`tests/unit/citations.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { sourcesFromChunks, validateCitations } from '../../src/main/answer/citations';
import type { CitationSource, RetrievedChunk } from '../../src/shared/types';

const sources: CitationSource[] = [
  { libraryName: '高数', fileName: '上册.pdf', pages: [3, 4, 5] },
  { libraryName: '线代', fileName: '笔记.pdf', pages: [10] }
];

describe('validateCitations', () => {
  it('accepts citations that exist in sources', () => {
    const result = validateCitations('- 高数/上册.pdf 第 3 页', sources);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ valid: true, libraryName: '高数', fileName: '上册.pdf', pages: [3] });
  });

  it('accepts multiple pages and keeps valid ones only', () => {
    const result = validateCitations('- 高数/上册.pdf 第 4, 99 页', sources);
    expect(result[0].valid).toBe(true);
    expect(result[0].pages).toEqual([4]);
  });

  it('matches by file name when library prefix is omitted and unique', () => {
    const result = validateCitations('- 笔记.pdf 第 10 页', sources);
    expect(result[0].valid).toBe(true);
    expect(result[0].libraryName).toBe('线代');
  });

  it('rejects unknown files', () => {
    const result = validateCitations('- 高数/下册.pdf 第 3 页', sources);
    expect(result[0].valid).toBe(false);
  });

  it('rejects pages outside the sources', () => {
    const result = validateCitations('- 高数/上册.pdf 第 99 页', sources);
    expect(result[0].valid).toBe(false);
  });

  it('returns empty for 无', () => {
    expect(validateCitations('无', sources)).toEqual([]);
  });

  it('deduplicates repeated citations', () => {
    const result = validateCitations('- 高数/上册.pdf 第 3 页\n- 高数/上册.pdf 第 3 页', sources);
    expect(result).toHaveLength(1);
  });

  it('drops lines without a page number', () => {
    expect(validateCitations('- 高数/上册.pdf', sources)).toEqual([]);
  });
});

describe('sourcesFromChunks', () => {
  it('groups pages by file', () => {
    const chunks: RetrievedChunk[] = [
      {
        chunkId: 1,
        documentId: 'd1',
        libraryId: 'l1',
        libraryName: '高数',
        fileName: '上册.pdf',
        pageFrom: 3,
        pageTo: 4,
        text: 'a',
        similarity: 0.9
      },
      {
        chunkId: 2,
        documentId: 'd1',
        libraryId: 'l1',
        libraryName: '高数',
        fileName: '上册.pdf',
        pageFrom: 4,
        pageTo: 5,
        text: 'b',
        similarity: 0.8
      }
    ];
    expect(sourcesFromChunks(chunks)).toEqual([
      { libraryName: '高数', fileName: '上册.pdf', pages: [3, 4, 5] }
    ]);
  });
});
```

- [ ] **Step 6: 运行测试确认失败**

Run: `npm test -- tests/unit/citations.test.ts`
Expected: FAIL，找不到 `src/main/answer/citations`。

- [ ] **Step 7: 实现引用校验**

`src/main/answer/citations.ts`：

```ts
import type { Citation, CitationSource, RetrievedChunk } from '../../shared/types';

const LINE = /^(?:[-*•]\s*)?(.+?)\s+第\s*([0-9,，、\s]+)\s*页\s*$/;

function parsePages(value: string): number[] {
  return value
    .split(/[,，、\s]+/)
    .map((part) => Number(part))
    .filter((page) => Number.isInteger(page) && page > 0);
}

export function validateCitations(text: string, sources: CitationSource[]): Citation[] {
  const result: Citation[] = [];
  const seen = new Set<string>();

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line === '无' || line === '无。') continue;

    const match = line.match(LINE);
    if (!match) continue;

    const rawSource = match[1].trim();
    const pages = parsePages(match[2]);
    if (pages.length === 0) continue;

    const slash = rawSource.indexOf('/');
    const libraryName = slash >= 0 ? rawSource.slice(0, slash).trim() : null;
    const fileName = (slash >= 0 ? rawSource.slice(slash + 1) : rawSource).trim();

    const candidates = sources.filter((source) => source.fileName === fileName);
    const source = libraryName
      ? candidates.find((candidate) => candidate.libraryName === libraryName)
      : candidates.length === 1
        ? candidates[0]
        : undefined;

    const validPages = source ? pages.filter((page) => source.pages.includes(page)) : [];
    const key = `${source?.libraryName ?? libraryName ?? ''}/${fileName}/${pages.join(',')}`;
    if (seen.has(key)) continue;
    seen.add(key);

    result.push({
      raw: line,
      libraryName: source?.libraryName ?? libraryName,
      fileName,
      pages: validPages.length > 0 ? validPages : pages,
      valid: Boolean(source) && validPages.length > 0
    });
  }

  return result;
}

export function sourcesFromChunks(chunks: RetrievedChunk[]): CitationSource[] {
  const map = new Map<string, CitationSource>();
  for (const chunk of chunks) {
    const key = `${chunk.libraryName}/${chunk.fileName}`;
    const existing = map.get(key);
    if (existing) {
      for (let page = chunk.pageFrom; page <= chunk.pageTo; page += 1) {
        if (!existing.pages.includes(page)) existing.pages.push(page);
      }
    } else {
      const pages: number[] = [];
      for (let page = chunk.pageFrom; page <= chunk.pageTo; page += 1) pages.push(page);
      map.set(key, { libraryName: chunk.libraryName, fileName: chunk.fileName, pages });
    }
  }
  return Array.from(map.values());
}
```

- [ ] **Step 8: 运行全部测试**

Run: `npm test -- tests/unit/parser.test.ts tests/unit/citations.test.ts`
Expected: `16 passed`。

- [ ] **Step 9: 提交（如允许）**

```bash
git add src/main/answer/parser.ts src/main/answer/citations.ts tests/unit/parser.test.ts tests/unit/citations.test.ts
git commit -m "feat: add streaming answer parser and citation validation"
```

---

## Task 4: 提示词组装与字色判定

**Files:**
- Create: `src/main/answer/prompt.ts`
- Create: `src/main/color/contrast.ts`
- Test: `tests/unit/prompt.test.ts`
- Test: `tests/unit/contrast.test.ts`

**Interfaces:**
- Consumes: `ChatMessage`、`RetrievedChunk`、`Rgb`、`TextColor`
- Produces:
  - `SYSTEM_PROMPT: string`
  - `QUESTION_PROMPT: string`
  - `formatSourceBlocks(chunks: RetrievedChunk[]): string`
  - `buildAnswerMessages(input: { questionText: string; note: string; imageDataUrl?: string; chunks: RetrievedChunk[] }): ChatMessage[]`
  - `buildQuestionMessages(imageDataUrl: string): ChatMessage[]`
  - `relativeLuminance(rgb: Rgb): number`
  - `interface ColorDecision { color: TextColor; strongOutline: boolean; luminance: number }`
  - `decideTextColor(luminance: number, stdDev: number, previous: ColorDecision | null): ColorDecision`

- [ ] **Step 1: 编写提示词失败测试**

`tests/unit/prompt.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { buildAnswerMessages, buildQuestionMessages, formatSourceBlocks, SYSTEM_PROMPT } from '../../src/main/answer/prompt';
import type { RetrievedChunk } from '../../src/shared/types';

const chunk: RetrievedChunk = {
  chunkId: 1,
  documentId: 'd1',
  libraryId: 'l1',
  libraryName: '高数',
  fileName: '上册.pdf',
  pageFrom: 3,
  pageTo: 3,
  text: '重要极限 lim(x→0) sinx/x = 1',
  similarity: 0.8
};

describe('SYSTEM_PROMPT', () => {
  it('contains the three section markers used by the parser', () => {
    expect(SYSTEM_PROMPT).toContain('【答案】');
    expect(SYSTEM_PROMPT).toContain('【解析】');
    expect(SYSTEM_PROMPT).toContain('【引用】');
  });

  it('contains per-type answer rules', () => {
    expect(SYSTEM_PROMPT).toContain('选择题只写选项字母');
    expect(SYSTEM_PROMPT).toContain('证明题写完整证明过程');
    expect(SYSTEM_PROMPT).toContain('尽可能简短');
    expect(SYSTEM_PROMPT).toContain('【引用】写「无」');
  });
});

describe('formatSourceBlocks', () => {
  it('numbers sources with library, file and page', () => {
    expect(formatSourceBlocks([chunk])).toContain('[资料1] 来源：高数/上册.pdf 第 3 页');
    expect(formatSourceBlocks([chunk])).toContain('重要极限');
  });

  it('marks empty context explicitly', () => {
    expect(formatSourceBlocks([])).toBe('（无资料片段）');
  });
});

describe('buildAnswerMessages', () => {
  it('builds system plus multimodal user message', () => {
    const messages = buildAnswerMessages({
      questionText: '求极限',
      note: '用洛必达',
      imageDataUrl: 'data:image/png;base64,AAA',
      chunks: [chunk]
    });
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain('[资料1]');
    expect(messages[1].role).toBe('user');
    const content = messages[1].content as Array<{ type: string }>;
    expect(content[0].type).toBe('text');
    expect(content[1].type).toBe('image_url');
  });

  it('uses plain text when no image is present', () => {
    const messages = buildAnswerMessages({ questionText: '1+1=?', note: '', chunks: [] });
    expect(typeof messages[1].content).toBe('string');
    expect(messages[1].content).toContain('1+1=?');
  });
});

describe('buildQuestionMessages', () => {
  it('requests strict json with the expected keys', () => {
    const messages = buildQuestionMessages('data:image/png;base64,AAA');
    const content = messages[0].content as Array<{ type: string; text?: string }>;
    expect(content[0].text).toContain('"type"');
    expect(content[0].text).toContain('"question_text"');
    expect(content[1].type).toBe('image_url');
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- tests/unit/prompt.test.ts`
Expected: FAIL，找不到 `src/main/answer/prompt`。

- [ ] **Step 3: 实现提示词模块**

`src/main/answer/prompt.ts`：

```ts
import type { ChatMessage, RetrievedChunk } from '../../shared/types';

export const SYSTEM_PROMPT = `你是一名解题助手。用户会给你一张题目截图（可能附带补充要求），以及若干从用户资料库检索到的片段。请严格按以下格式输出，不要添加格式之外的内容：

【答案】
（可直接粘贴使用的完整答案）

【解析】
（尽可能简短的关键思路、易错点或替代解法）

【引用】
- 库名/文件名 第 N 页
（没有可用资料时写：无）

规则：
1. 【答案】必须是自包含、可原样粘贴的完整答案。
2. 选择题只写选项字母，多选用逗号分隔，如 A,C；不要复述题干或选项。
3. 填空题只写应填入的内容；多空用 ①② 分列。
4. 简答题写完整答案句，不要只写关键词。
5. 计算题写完整解题过程与最终结果；证明题写完整证明过程。这些内容就是【答案】，因为用户需要直接照抄。
6. 【解析】以讲清关键点为底线，尽可能简短；不得重复答案，不得写成第二份完整解答。
7. 【引用】只能使用下方资料片段中出现过的来源，格式为「库名/文件名 第 N 页」；不确定页码就不要写。
8. 资料不足或与题目无关时，照常依据自身知识作答，【引用】写「无」。
9. 不要用代码块包裹答案；不要在【答案】里写「答案：」。
10. 题干残缺或图片不清时尽力作答，并在【解析】中注明不确定之处。
11. 判断题写「正确/错误」并给出必要依据；其他题型按题目要求给出结论与必要依据。

示例一（带资料的选择题）：
【答案】
C

【解析】
C 项与资料中「选择透过性」的表述一致；A 项混淆了主动运输的耗能特征。

【引用】
- 生物必修一/生物必修一.pdf 第 87 页

示例二（带资料的计算题）：
【答案】
由牛顿第二定律：
a = F/m = 4/2 = 2 m/s²
v = a t = 2 × 3 = 6 m/s
∴ v = 6 m/s

【解析】
关键是从图像读出 F = 4 N、t = 3 s；也可用动能定理交叉验证。

【引用】
- 物理必修二/物理必修二.pdf 第 42 页

示例三（无相关资料）：
【答案】
x = 2

【解析】
移项后两边同除以 3 即可；注意定义域要求 x ≠ 0。

【引用】
无`;

export const QUESTION_PROMPT = `你是题目识别器。读取图片，提取题目文本并判断题型。
只输出 JSON，不要输出其他内容：
{"type":"mcq|fill|short|calc|proof|judge|other","question_text":"..."}
- mcq 选择题；fill 填空题；short 简答题；calc 计算题；proof 证明题；judge 判断题；other 其他。
- question_text 要完整转写题干与选项，保留公式的原始写法。`;

export function formatSourceBlocks(chunks: RetrievedChunk[]): string {
  if (chunks.length === 0) return '（无资料片段）';
  return chunks
    .map(
      (chunk, index) =>
        `[资料${index + 1}] 来源：${chunk.libraryName}/${chunk.fileName} 第 ${chunk.pageFrom} 页\n${chunk.text}`
    )
    .join('\n\n');
}

export function buildAnswerMessages(input: {
  questionText: string;
  note: string;
  imageDataUrl?: string;
  chunks: RetrievedChunk[];
}): ChatMessage[] {
  const system = `${SYSTEM_PROMPT}\n\n资料片段：\n${formatSourceBlocks(input.chunks)}`;
  const text = [`题目：\n${input.questionText || '（见截图）'}`, input.note ? `补充要求：\n${input.note}` : '']
    .filter(Boolean)
    .join('\n\n');

  if (input.imageDataUrl) {
    return [
      { role: 'system', content: system },
      {
        role: 'user',
        content: [
          { type: 'text', text },
          { type: 'image_url', image_url: { url: input.imageDataUrl } }
        ]
      }
    ];
  }

  return [
    { role: 'system', content: system },
    { role: 'user', content: text }
  ];
}

export function buildQuestionMessages(imageDataUrl: string): ChatMessage[] {
  return [
    {
      role: 'user',
      content: [
        { type: 'text', text: QUESTION_PROMPT },
        { type: 'image_url', image_url: { url: imageDataUrl } }
      ]
    }
  ];
}
```

- [ ] **Step 4: 运行提示词测试**

Run: `npm test -- tests/unit/prompt.test.ts`
Expected: `8 passed`。

- [ ] **Step 5: 编写字色判定失败测试**

`tests/unit/contrast.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { decideTextColor, relativeLuminance } from '../../src/main/color/contrast';

describe('relativeLuminance', () => {
  it('returns 0 for black and 1 for white', () => {
    expect(relativeLuminance({ r: 0, g: 0, b: 0 })).toBeCloseTo(0, 5);
    expect(relativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
  });
});

describe('decideTextColor', () => {
  it('uses white on dark backgrounds', () => {
    expect(decideTextColor(0.2, 0.05, null).color).toBe('white');
  });

  it('uses black on light backgrounds', () => {
    expect(decideTextColor(0.8, 0.05, null).color).toBe('black');
  });

  it('keeps white through the hysteresis band', () => {
    const previous = decideTextColor(0.2, 0.05, null);
    expect(decideTextColor(0.47, 0.05, previous).color).toBe('white');
  });

  it('keeps black through the hysteresis band', () => {
    const previous = decideTextColor(0.8, 0.05, null);
    expect(decideTextColor(0.47, 0.05, previous).color).toBe('black');
  });

  it('switches white to black above the upper threshold', () => {
    const previous = decideTextColor(0.2, 0.05, null);
    expect(decideTextColor(0.55, 0.05, previous).color).toBe('black');
  });

  it('switches black to white below the lower threshold', () => {
    const previous = decideTextColor(0.8, 0.05, null);
    expect(decideTextColor(0.35, 0.05, previous).color).toBe('white');
  });

  it('enables strong outline on busy backgrounds', () => {
    expect(decideTextColor(0.5, 0.2, null).strongOutline).toBe(true);
    expect(decideTextColor(0.5, 0.1, null).strongOutline).toBe(false);
  });
});
```

- [ ] **Step 6: 运行测试确认失败**

Run: `npm test -- tests/unit/contrast.test.ts`
Expected: FAIL，找不到 `src/main/color/contrast`。

- [ ] **Step 7: 实现字色判定**

`src/main/color/contrast.ts`：

```ts
import type { Rgb, TextColor } from '../../shared/types';

export interface ColorDecision {
  color: TextColor;
  strongOutline: boolean;
  luminance: number;
}

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(rgb: Rgb): number {
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

export function decideTextColor(
  luminance: number,
  stdDev: number,
  previous: ColorDecision | null
): ColorDecision {
  let color: TextColor;
  if (!previous) {
    color = luminance < 0.45 ? 'white' : 'black';
  } else if (previous.color === 'white') {
    color = luminance > 0.5 ? 'black' : 'white';
  } else {
    color = luminance < 0.4 ? 'white' : 'black';
  }
  return { color, strongOutline: stdDev > 0.18, luminance };
}
```

- [ ] **Step 8: 运行全部测试**

Run: `npm test -- tests/unit/prompt.test.ts tests/unit/contrast.test.ts`
Expected: `20 passed`。

- [ ] **Step 9: 提交（如允许）**

```bash
git add src/main/answer/prompt.ts src/main/color/contrast.ts tests/unit/prompt.test.ts tests/unit/contrast.test.ts
git commit -m "feat: add prompt builder and adaptive text color rules"
```

---

## Task 5: OpenAI 兼容客户端

**Files:**
- Create: `src/main/api/openai.ts`
- Test: `tests/unit/api.test.ts`

**Interfaces:**
- Consumes: `ChatMessage`、`QuestionInfo`、`buildQuestionMessages`
- Produces:
  - `class ApiError extends Error { status: number; body: string }`
  - `interface ApiOptions { baseUrl: string; apiKey: string; timeoutMs?: number }`
  - `interface ChatOptions extends ApiOptions { model: string; messages: ChatMessage[]; jsonMode?: boolean; signal?: AbortSignal }`
  - `streamChat(options: ChatOptions): AsyncGenerator<string>`
  - `streamChatWithRetry(options: ChatOptions, retries?: number): AsyncGenerator<string>`
  - `completeChat(options: ChatOptions): Promise<string>`
  - `embedTexts(options: ApiOptions & { model: string; input: string[]; signal?: AbortSignal }): Promise<number[][]>`
  - `extractQuestion(options: ApiOptions & { model: string; imageDataUrl: string }): Promise<QuestionInfo>`
  - `transcribeImage(options: ApiOptions & { model: string; imageDataUrl: string }): Promise<string>`

- [ ] **Step 1: 编写客户端失败测试**

`tests/unit/api.test.ts`：

```ts
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ApiError,
  completeChat,
  embedTexts,
  extractQuestion,
  streamChat,
  streamChatWithRetry
} from '../../src/main/api/openai';

let server: Server;
let baseUrl = '';
let chatRequests = 0;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => resolve(body));
  });
}

function textFromContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((part) => part && part.type === 'text')
      .map((part) => part.text)
      .join('\n');
  }
  return '';
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function sendSse(res: ServerResponse, deltas: string[]): void {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  let index = 0;
  const timer = setInterval(() => {
    if (index < deltas.length) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: deltas[index] } }] })}\n\n`);
      index += 1;
    } else {
      clearInterval(timer);
      res.end('data: [DONE]\n\n');
    }
  }, 5);
}

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const url = req.url ?? '';
    const body = JSON.parse((await readBody(req)) || '{}');
    if (req.headers.authorization !== 'Bearer test-key') {
      sendJson(res, 401, { error: 'unauthorized' });
      return;
    }
    if (url === '/v1/embeddings') {
      sendJson(res, 200, {
        data: body.input.map((_: string, i: number) => ({ embedding: [i + 1, 0, 0, 0] }))
      });
      return;
    }
    if (url === '/v1/chat/completions') {
      chatRequests += 1;
      if (body.response_format && body.model === 'json-reject') {
        sendJson(res, 400, { error: 'response_format not supported' });
        return;
      }
      const systemText = textFromContent(body.messages?.[0]?.content);
      const userText = textFromContent(body.messages?.[1]?.content ?? body.messages?.[0]?.content);
      if (body.stream) {
        if (body.model === 'retry-once' && chatRequests === 1) {
          sendJson(res, 500, { error: 'temporary' });
          return;
        }
        sendSse(res, ['【答案】', '\nB\n', '【解析】', '\n因为…', '【引用】', '\n无']);
        return;
      }
      if (userText.includes('题目识别器')) {
        sendJson(res, 200, {
          choices: [{ message: { content: '```json\n{"type":"mcq","question_text":"题干"}\n```' } }]
        });
        return;
      }
      sendJson(res, 200, {
        choices: [{ message: { content: '【答案】\nB\n【解析】\n理由\n【引用】\n无' } }]
      });
      return;
    }
    sendJson(res, 404, { error: 'not found' });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no port');
  baseUrl = `http://127.0.0.1:${address.port}/v1`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const auth = { get baseUrl() { return baseUrl; }, apiKey: 'test-key' };

describe('streamChat', () => {
  it('yields deltas from sse', async () => {
    const deltas: string[] = [];
    for await (const delta of streamChat({
      ...auth,
      model: 'm',
      messages: [{ role: 'user', content: 'hi' }]
    })) {
      deltas.push(delta);
    }
    expect(deltas.join('')).toBe('【答案】\nB\n【解析】\n因为…【引用】\n无');
  });

  it('throws ApiError on unauthorized', async () => {
    const iterator = streamChat({
      baseUrl,
      apiKey: 'wrong',
      model: 'm',
      messages: [{ role: 'user', content: 'hi' }]
    });
    await expect(iterator.next()).rejects.toBeInstanceOf(ApiError);
  });

  it('retries once before any delta', async () => {
    chatRequests = 0;
    const deltas: string[] = [];
    for await (const delta of streamChatWithRetry(
      { ...auth, model: 'retry-once', messages: [{ role: 'user', content: 'hi' }] },
      1
    )) {
      deltas.push(delta);
    }
    expect(deltas.join('')).toContain('【答案】');
    expect(chatRequests).toBe(2);
  });

  it('falls back when json mode is rejected', async () => {
    const deltas: string[] = [];
    for await (const delta of streamChat({
      ...auth,
      model: 'json-reject',
      messages: [{ role: 'user', content: 'hi' }],
      jsonMode: true
    })) {
      deltas.push(delta);
    }
    expect(deltas.join('')).toContain('【答案】');
  });
});

describe('completeChat', () => {
  it('returns the full content', async () => {
    const text = await completeChat({ ...auth, model: 'm', messages: [{ role: 'user', content: 'hi' }] });
    expect(text).toContain('【答案】');
  });
});

describe('embedTexts', () => {
  it('returns one vector per input', async () => {
    const vectors = await embedTexts({ ...auth, model: 'emb', input: ['a', 'b'] });
    expect(vectors).toHaveLength(2);
    expect(vectors[1]).toEqual([2, 0, 0, 0]);
  });
});

describe('extractQuestion', () => {
  it('parses fenced json into question info', async () => {
    const info = await extractQuestion({ ...auth, model: 'vision', imageDataUrl: 'data:image/png;base64,AAA' });
    expect(info).toEqual({ type: 'mcq', questionText: '题干' });
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- tests/unit/api.test.ts`
Expected: FAIL，找不到 `src/main/api/openai`。

- [ ] **Step 3: 实现客户端**

`src/main/api/openai.ts`：

```ts
import type { ChatMessage, QuestionInfo, QuestionType } from '../../shared/types';
import { buildQuestionMessages } from '../answer/prompt';

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly body: string) {
    super(`api error ${status}: ${body.slice(0, 200)}`);
    this.name = 'ApiError';
  }
}

export interface ApiOptions {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
}

export interface ChatOptions extends ApiOptions {
  model: string;
  messages: ChatMessage[];
  jsonMode?: boolean;
  signal?: AbortSignal;
}

const DEFAULT_TIMEOUT_MS = 60000;

function endpoint(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${path}`;
}

function requestSignal(options: ApiOptions, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function headers(apiKey: string): Record<string, string> {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };
}

async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line.startsWith('data:')) {
        const data = line.slice(5).trim();
        if (data) yield data;
      }
      index = buffer.indexOf('\n');
    }
  }
  const tail = buffer.trim();
  if (tail.startsWith('data:')) {
    const data = tail.slice(5).trim();
    if (data) yield data;
  }
}

export async function* streamChat(options: ChatOptions): AsyncGenerator<string> {
  const response = await fetch(endpoint(options.baseUrl, '/chat/completions'), {
    method: 'POST',
    headers: headers(options.apiKey),
    signal: requestSignal(options, options.signal),
    body: JSON.stringify({
      model: options.model,
      messages: options.messages,
      stream: true,
      ...(options.jsonMode ? { response_format: { type: 'json_object' } } : {})
    })
  });

  if (!response.ok) {
    const body = await response.text();
    if (options.jsonMode && response.status === 400) {
      yield* streamChat({ ...options, jsonMode: false });
      return;
    }
    throw new ApiError(response.status, body);
  }
  if (!response.body) throw new ApiError(0, 'empty response body');

  for await (const data of sseData(response.body)) {
    if (data === '[DONE]') return;
    const parsed = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> };
    const delta = parsed.choices?.[0]?.delta?.content;
    if (delta) yield delta;
  }
}

export async function* streamChatWithRetry(options: ChatOptions, retries = 1): AsyncGenerator<string> {
  for (let attempt = 0; ; attempt += 1) {
    let received = false;
    try {
      for await (const delta of streamChat(options)) {
        received = true;
        yield delta;
      }
      return;
    } catch (error) {
      if (received || attempt >= retries) throw error;
    }
  }
}

export async function completeChat(options: ChatOptions): Promise<string> {
  const response = await fetch(endpoint(options.baseUrl, '/chat/completions'), {
    method: 'POST',
    headers: headers(options.apiKey),
    signal: requestSignal(options, options.signal),
    body: JSON.stringify({
      model: options.model,
      messages: options.messages,
      stream: false,
      ...(options.jsonMode ? { response_format: { type: 'json_object' } } : {})
    })
  });

  if (!response.ok) {
    const body = await response.text();
    if (options.jsonMode && response.status === 400) {
      return completeChat({ ...options, jsonMode: false });
    }
    throw new ApiError(response.status, body);
  }

  const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new ApiError(0, 'missing message content');
  return content;
}

export async function embedTexts(
  options: ApiOptions & { model: string; input: string[]; signal?: AbortSignal }
): Promise<number[][]> {
  const response = await fetch(endpoint(options.baseUrl, '/embeddings'), {
    method: 'POST',
    headers: headers(options.apiKey),
    signal: requestSignal(options, options.signal),
    body: JSON.stringify({ model: options.model, input: options.input })
  });

  if (!response.ok) throw new ApiError(response.status, await response.text());

  const payload = (await response.json()) as { data?: Array<{ embedding: number[] }> };
  if (!payload.data || payload.data.length !== options.input.length) {
    throw new ApiError(0, 'embedding count mismatch');
  }
  return payload.data.map((item) => item.embedding);
}

const ALLOWED_TYPES: QuestionType[] = ['mcq', 'fill', 'short', 'calc', 'proof', 'judge', 'other'];

export async function extractQuestion(
  options: ApiOptions & { model: string; imageDataUrl: string }
): Promise<QuestionInfo> {
  const content = await completeChat({
    ...options,
    messages: buildQuestionMessages(options.imageDataUrl),
    jsonMode: true,
    timeoutMs: 30000
  });
  const cleaned = content
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
  const parsed = JSON.parse(cleaned) as { type?: string; question_text?: string };
  const type = ALLOWED_TYPES.includes(parsed.type as QuestionType)
    ? (parsed.type as QuestionType)
    : 'other';
  return { type, questionText: parsed.question_text ?? '' };
}

const TRANSCRIBE_PROMPT = '请忠实转写图片中的文字，用于资料索引。保留公式与符号，输出纯文本，不要解释、不要总结。';

export async function transcribeImage(
  options: ApiOptions & { model: string; imageDataUrl: string }
): Promise<string> {
  return completeChat({
    ...options,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: TRANSCRIBE_PROMPT },
          { type: 'image_url', image_url: { url: options.imageDataUrl } }
        ]
      }
    ]
  });
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npm test -- tests/unit/api.test.ts`
Expected: `7 passed`。

- [ ] **Step 5: 提交（如允许）**

```bash
git add src/main/api/openai.ts tests/unit/api.test.ts
git commit -m "feat: add openai-compatible streaming client"
```

---

## Task 6: 切块、PDF 抽取与 OCR 管线

**Files:**
- Create: `src/main/rag/chunker.ts`
- Create: `src/main/rag/pdf.ts`
- Create: `src/main/rag/pipeline.ts`
- Create: `src/main/rag/persist.ts`
- Test: `tests/unit/chunker.test.ts`
- Test: `tests/unit/pdf.test.ts`
- Test: `tests/unit/pipeline.test.ts`
- Test: `tests/unit/fixtures/pdfFixture.ts`

**Interfaces:**
- Consumes: `LIMITS`、`DocumentRecord`、`Db`、`insertChunks`、`insertVectors`、`updateDocumentStatus`、`extractPdf` 等
- Produces:
  - `interface PageText { pageNumber: number; text: string }`
  - `interface TextChunk { pageFrom: number; pageTo: number; seq: number; text: string }`
  - `chunkPages(pages: PageText[], options?: { maxChars?: number; overlapRatio?: number }): TextChunk[]`
  - `interface ExtractedPage { pageNumber: number; text: string; needsOcr: boolean }`
  - `extractPdf(filePath: string): Promise<{ pageCount: number; pages: ExtractedPage[] }>`
  - `renderPageToPng(filePath: string, pageNumber: number, dpi?: number): Promise<Buffer>`
  - `interface PipelineDeps { extractPdf; renderPageToPng; transcribeImage; embedTexts }`
  - `runIngestPipeline(input, deps, onProgress?): Promise<{ pageCount: number; chunks: TextChunk[]; vectors: number[][] }>`
  - `persistIngestResult(db: Db, documentId: string, result: { pageCount: number; chunks: TextChunk[]; vectors: number[][] }): void`

**实现备注（已落地，提交 1b8adf8）：** `src/main/rag/pdf.ts` 不使用静态 import，而是通过 `new Function('specifier', 'return import(specifier)')` 懒加载 `pdfjs-dist/legacy/build/pdf.mjs`，以适配 CJS 主进程/worker；打包路径指向 `app.asar.unpacked`。Task 15 必须保留 `pdfjs-dist` 的 asarUnpack。

- [ ] **Step 1: 编写切块失败测试**

`tests/unit/chunker.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { chunkPages } from '../../src/main/rag/chunker';

describe('chunkPages', () => {
  it('keeps a short page as one chunk', () => {
    const chunks = chunkPages([{ pageNumber: 2, text: '短文本' }]);
    expect(chunks).toEqual([{ pageFrom: 2, pageTo: 2, seq: 0, text: '短文本' }]);
  });

  it('splits long pages with overlap and forward progress', () => {
    const text = Array.from({ length: 2000 }, (_, i) => String(i % 10)).join('');
    const chunks = chunkPages([{ pageNumber: 5, text }], { maxChars: 600, overlapRatio: 0.15 });
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((chunk) => chunk.pageFrom === 5 && chunk.pageTo === 5)).toBe(true);
    expect(chunks.every((chunk) => chunk.text.length <= 600)).toBe(true);
    expect(chunks[1].text.startsWith(chunks[0].text.slice(-90))).toBe(true);
  });

  it('skips empty pages and increments seq across pages', () => {
    const chunks = chunkPages([
      { pageNumber: 1, text: '   ' },
      { pageNumber: 2, text: '第二页' },
      { pageNumber: 3, text: '第三页' }
    ]);
    expect(chunks.map((chunk) => chunk.text)).toEqual(['第二页', '第三页']);
    expect(chunks.map((chunk) => chunk.seq)).toEqual([0, 1]);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- tests/unit/chunker.test.ts`
Expected: FAIL，找不到 `src/main/rag/chunker`。

- [ ] **Step 3: 实现切块器**

`src/main/rag/chunker.ts`：

```ts
export interface PageText {
  pageNumber: number;
  text: string;
}

export interface TextChunk {
  pageFrom: number;
  pageTo: number;
  seq: number;
  text: string;
}

export function chunkPages(
  pages: PageText[],
  options: { maxChars?: number; overlapRatio?: number } = {}
): TextChunk[] {
  const maxChars = options.maxChars ?? 600;
  const overlap = Math.floor(maxChars * (options.overlapRatio ?? 0.15));
  const chunks: TextChunk[] = [];
  let seq = 0;

  for (const page of pages) {
    const text = page.text.trim();
    if (!text) continue;

    let start = 0;
    while (start < text.length) {
      let end = Math.min(start + maxChars, text.length);
      if (end < text.length) {
        const window = text.slice(start, end);
        const breakAt = Math.max(
          window.lastIndexOf('\n'),
          window.lastIndexOf('。'),
          window.lastIndexOf('. ')
        );
        if (breakAt >= Math.floor(maxChars * 0.5)) end = start + breakAt + 1;
      }

      const value = text.slice(start, end).trim();
      if (value) {
        chunks.push({ pageFrom: page.pageNumber, pageTo: page.pageNumber, seq, text: value });
        seq += 1;
      }
      if (end >= text.length) break;

      let next = end - overlap;
      if (next <= start) next = end;
      start = next;
    }
  }

  return chunks;
}
```

- [ ] **Step 4: 运行切块测试**

Run: `npm test -- tests/unit/chunker.test.ts`
Expected: `3 passed`。

- [ ] **Step 5: 编写 PDF 抽取失败测试**

`tests/unit/fixtures/pdfFixture.ts`：

```ts
import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument, StandardFonts } from 'pdf-lib';

export async function makeTextPdf(path: string): Promise<void> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([400, 300]);
  page.drawText('SEARCH_ENGINE_FIXTURE_TEXT', { x: 40, y: 200, size: 16, font });
  const bytes = await doc.save();
  const { writeFile } = await import('node:fs/promises');
  await writeFile(path, bytes);
}

export async function makeScannedPdf(path: string): Promise<void> {
  const canvas = createCanvas(400, 300);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 400, 300);
  ctx.fillStyle = '#000000';
  ctx.font = '28px sans-serif';
  ctx.fillText('SCANNED PAGE', 40, 150);
  const png = canvas.toBuffer('image/png');

  const doc = await PDFDocument.create();
  const image = await doc.embedPng(png);
  const page = doc.addPage([400, 300]);
  page.drawImage(image, { x: 0, y: 0, width: 400, height: 300 });
  const bytes = await doc.save();
  const { writeFile } = await import('node:fs/promises');
  await writeFile(path, bytes);
}
```

`tests/unit/pdf.test.ts`：

```ts
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { extractPdf, renderPageToPng } from '../../src/main/rag/pdf';
import { makeScannedPdf, makeTextPdf } from './fixtures/pdfFixture';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-pdf-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('extractPdf', () => {
  it('extracts text from a text pdf', async () => {
    const path = join(dir, 'text.pdf');
    await makeTextPdf(path);
    const result = await extractPdf(path);
    expect(result.pageCount).toBe(1);
    expect(result.pages[0].text).toContain('SEARCH_ENGINE_FIXTURE_TEXT');
    expect(result.pages[0].needsOcr).toBe(false);
  });

  it('marks image-only pages as needing ocr', async () => {
    const path = join(dir, 'scan.pdf');
    await makeScannedPdf(path);
    const result = await extractPdf(path);
    expect(result.pages[0].text.trim().length).toBeLessThan(20);
    expect(result.pages[0].needsOcr).toBe(true);
  });
});

describe('renderPageToPng', () => {
  it('renders a png buffer', async () => {
    const path = join(dir, 'text.pdf');
    await makeTextPdf(path);
    const buffer = await renderPageToPng(path, 1, 72);
    expect(buffer.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(true);
    expect(readFileSync(path).length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 6: 运行测试确认失败**

Run: `npm test -- tests/unit/pdf.test.ts`
Expected: FAIL，找不到 `src/main/rag/pdf`。

- [ ] **Step 7: 实现 PDF 模块**

`src/main/rag/pdf.ts`：

```ts
import { createCanvas } from '@napi-rs/canvas';
import { readFile } from 'node:fs/promises';
// The legacy CJS build works under Electron's CommonJS main process.
// @ts-ignore pdfjs-dist does not publish types for this deep CJS path.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.js';

export interface ExtractedPage {
  pageNumber: number;
  text: string;
  needsOcr: boolean;
}

async function openDocument(filePath: string) {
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
      .map((item) => {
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
```

- [ ] **Step 8: 运行 PDF 测试**

Run: `npm test -- tests/unit/pdf.test.ts`
Expected: `3 passed`。

- [ ] **Step 9: 编写管线与落库失败测试**

`tests/unit/pipeline.test.ts`：

```ts
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runIngestPipeline, type PipelineDeps } from '../../src/main/rag/pipeline';
import { persistIngestResult } from '../../src/main/rag/persist';
import { Db } from '../../src/main/db/database';
import { createDocument, createLibrary, searchVectors } from '../../src/main/db/catalog';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-pipe-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function deps(overrides: Partial<PipelineDeps> = {}): PipelineDeps {
  return {
    extractPdf: async () => ({
      pageCount: 2,
      pages: [
        { pageNumber: 1, text: '第一页文本内容足够长，可以跳过 OCR。', needsOcr: false },
        { pageNumber: 2, text: '', needsOcr: true }
      ]
    }),
    renderPageToPng: async () => Buffer.from([1, 2, 3]),
    transcribeImage: async () => '第二页 OCR 文本',
    embedTexts: async ({ input }) => input.map(() => [1, 0, 0, 0]),
    ...overrides
  };
}

const baseInput = {
  filePath: 'C:/tmp/book.pdf',
  chunkChars: 600,
  overlapRatio: 0.15,
  ocrDpi: 144,
  ocr: { baseUrl: 'http://x/v1', apiKey: 'k', model: 'vl' },
  embedding: { baseUrl: 'http://x/v1', apiKey: 'k', model: 'emb' }
};

describe('runIngestPipeline', () => {
  it('ocrs scanned pages and embeds chunks', async () => {
    const stages: string[] = [];
    const result = await runIngestPipeline(baseInput, deps(), (stage) => stages.push(stage));
    expect(result.pageCount).toBe(2);
    expect(result.chunks.map((chunk) => chunk.text)).toEqual([
      '第一页文本内容足够长，可以跳过 OCR。',
      '第二页 OCR 文本'
    ]);
    expect(result.vectors).toHaveLength(2);
    expect(stages).toContain('parse');
    expect(stages).toContain('ocr');
    expect(stages).toContain('embed');
  });

  it('skips ocr when no vision model is configured', async () => {
    const result = await runIngestPipeline(
      { ...baseInput, ocr: null },
      deps({ transcribeImage: async () => 'should not be called' })
    );
    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0].text).toContain('第一页');
  });

  it('batches embeddings', async () => {
    const pages = Array.from({ length: 20 }, (_, i) => ({
      pageNumber: i + 1,
      text: `第${i}页内容`,
      needsOcr: false
    }));
    let calls = 0;
    await runIngestPipeline(
      baseInput,
      deps({
        extractPdf: async () => ({ pageCount: 20, pages }),
        embedTexts: async ({ input }) => {
          calls += 1;
          return input.map(() => [1, 0, 0, 0]);
        }
      })
    );
    expect(calls).toBe(2);
  });

  it('persists chunks, vectors and document status', async () => {
    const db = new Db(join(dir, 'ingest.db'), 4);
    const lib = createLibrary(db, '库');
    const document = createDocument(db, {
      libraryId: lib.id,
      title: 'book.pdf',
      filePath: 'C:/tmp/book.pdf',
      sha256: 'h',
      pageCount: null
    });
    persistIngestResult(db, document.id, {
      pageCount: 2,
      chunks: [
        { pageFrom: 1, pageTo: 1, seq: 0, text: 'a' },
        { pageFrom: 2, pageTo: 2, seq: 1, text: 'b' }
      ],
      vectors: [
        [1, 0, 0, 0],
        [0, 1, 0, 0]
      ]
    });
    const rows = searchVectors(db, [0, 1, 0, 0], 1);
    expect(rows).toHaveLength(1);
    const status = db.raw.prepare('SELECT status, page_count FROM documents WHERE id = ?').get(document.id) as {
      status: string;
      page_count: number;
    };
    expect(status.status).toBe('ready');
    expect(status.page_count).toBe(2);
    db.close();
  });
});
```

- [ ] **Step 10: 实现管线与落库**

`src/main/rag/pipeline.ts`：

```ts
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
```

`src/main/rag/persist.ts`：

```ts
import type { Db } from '../db/database';
import { insertChunks, insertVectors, updateDocumentStatus } from '../db/catalog';
import type { TextChunk } from './chunker';

export function persistIngestResult(
  db: Db,
  documentId: string,
  result: { pageCount: number; chunks: TextChunk[]; vectors: number[][] }
): void {
  const tx = db.raw.transaction(() => {
    db.raw
      .prepare('DELETE FROM vec_chunks WHERE rowid IN (SELECT id FROM chunks WHERE document_id = ?)')
      .run(documentId);
    db.raw.prepare('DELETE FROM chunks WHERE document_id = ?').run(documentId);
    const ids = insertChunks(
      db,
      documentId,
      result.chunks.map((chunk) => ({
        pageFrom: chunk.pageFrom,
        pageTo: chunk.pageTo,
        seq: chunk.seq,
        text: chunk.text
      }))
    );
    insertVectors(db, ids, result.vectors);
    updateDocumentStatus(db, documentId, 'ready', null, result.pageCount);
  });
  tx();
}
```

- [ ] **Step 11: 运行管线测试**

Run: `npm test -- tests/unit/pipeline.test.ts`
Expected: `4 passed`。

- [ ] **Step 12: 运行全部测试并构建**

Run: `npm test`
Expected: 全部通过。

Run: `npm run build`
Expected: 构建成功。

- [ ] **Step 13: 提交（如允许）**

```bash
git add src/main/rag tests/unit/chunker.test.ts tests/unit/pdf.test.ts tests/unit/pipeline.test.ts tests/unit/fixtures/pdfFixture.ts
git commit -m "feat: add pdf extraction, chunking and ingestion pipeline"
```

---

## Task 7: 入库 worker 与任务管理

**Files:**
- Create: `src/main/rag/ingestProtocol.ts`
- Create: `src/main/rag/ingestWorker.ts`
- Create: `src/main/rag/ingestManager.ts`
- Modify: `electron.vite.config.ts`（main 入口增加 `ingestWorker`）
- Test: `tests/unit/ingestManager.test.ts`

**Interfaces:**
- Consumes: `DocumentRecord`、`ModelConfig`、`PipelineResult`、`LIMITS`、`runIngestPipeline`
- Produces:
  - `type IngestWorkerIn`、`type IngestWorkerOut`
  - `interface IngestChild { postMessage; onMessage; onExit; kill }`
  - `interface IngestManagerDeps`
  - `class IngestManager { enqueue(id: string): void; enqueueMany(ids: string[]): void; readonly size: number }`

- [ ] **Step 1: 编写管理器失败测试**

`tests/unit/ingestManager.test.ts`：

```ts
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- tests/unit/ingestManager.test.ts`
Expected: FAIL，找不到 `src/main/rag/ingestManager`。

- [ ] **Step 3: 定义 worker 协议**

`src/main/rag/ingestProtocol.ts`：

```ts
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
```

- [ ] **Step 4: 实现任务管理器**

`src/main/rag/ingestManager.ts`：

```ts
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
```

- [ ] **Step 5: 运行管理器测试**

Run: `npm test -- tests/unit/ingestManager.test.ts`
Expected: `4 passed`。

- [ ] **Step 6: 实现 worker 入口与真实 spawn 适配器**

`src/main/rag/ingestWorker.ts`：

```ts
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
      port.postMessage({
        type: 'error',
        documentId: message.documentId,
        message: error instanceof Error ? error.message : String(error)
      });
    }
  });
}
```

`src/main/rag/utilitySpawn.ts`：

```ts
import { utilityProcess } from 'electron';
import type { IngestChild } from './ingestManager';
import type { IngestWorkerIn, IngestWorkerOut } from './ingestProtocol';

export function spawnIngestWorker(workerPath: string): IngestChild {
  const child = utilityProcess.fork(workerPath, [], { stdio: 'inherit' });
  return {
    postMessage: (message: IngestWorkerIn) => child.postMessage(message),
    onMessage: (listener: (message: IngestWorkerOut) => void) =>
      child.on('message', (message) => listener(message as IngestWorkerOut)),
    onExit: (listener: (code: number) => void) => child.on('exit', (code) => listener(code)),
    kill: () => child.kill()
  };
}
```

- [ ] **Step 7: 注册 worker 入口到构建配置**

修改 `electron.vite.config.ts` 的 `main.build.rollupOptions.input`：

```ts
input: {
  index: r('src/main/index.ts'),
  ingestWorker: r('src/main/rag/ingestWorker.ts')
}
```

- [ ] **Step 8: 运行全部测试并构建**

Run: `npm test`
Expected: 全部通过。

Run: `npm run build`
Expected: 生成 `out/main/ingestWorker.js`。

- [ ] **Step 9: 提交（如允许）**

```bash
git add electron.vite.config.ts src/main/rag/ingestProtocol.ts src/main/rag/ingestWorker.ts src/main/rag/ingestManager.ts src/main/rag/utilitySpawn.ts tests/unit/ingestManager.test.ts
git commit -m "feat: add utility-process ingestion worker and queue"
```

---

## Task 8: 向量检索

**Files:**
- Create: `src/main/rag/retrieval.ts`
- Test: `tests/unit/retrieval.test.ts`

**Interfaces:**
- Consumes: `Db`、`searchVectors`、`getChunksWithSource`、`cosineFromL2`、`LIMITS`、`RetrievedChunk`
- Produces:
  - `retrieveChunks(input: { db: Db; libraryIds: string[]; query: string; embed: (text: string) => Promise<number[]>; topK?: number; threshold?: number; candidateK?: number }): Promise<RetrievedChunk[]>`

- [ ] **Step 1: 编写失败测试**

`tests/unit/retrieval.test.ts`：

```ts
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Db } from '../../src/main/db/database';
import { createDocument, createLibrary, insertChunks, insertVectors } from '../../src/main/db/catalog';
import { retrieveChunks } from '../../src/main/rag/retrieval';

let dir: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-ret-'));
  db = new Db(join(dir, 'r.db'), 4);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function addBook(libraryName: string, fileName: string, vectors: number[][], pages: number[]): string {
  const lib = createLibrary(db, libraryName);
  const doc = createDocument(db, {
    libraryId: lib.id,
    title: fileName,
    filePath: `C:/tmp/${fileName}`,
    sha256: fileName,
    pageCount: 10
  });
  const ids = insertChunks(
    db,
    doc.id,
    pages.map((page, index) => ({
      pageFrom: page,
      pageTo: page,
      seq: index,
      text: `${libraryName}-${fileName}-第${page}页`
    }))
  );
  insertVectors(db, ids, vectors);
  return lib.id;
}

describe('retrieveChunks', () => {
  it('filters by mounted library and threshold, then dedupes pages', async () => {
    const libA = addBook('A', 'a.pdf', [[1, 0, 0, 0], [1, 0, 0, 0], [0, 1, 0, 0]], [1, 1, 2]);
    addBook('B', 'b.pdf', [[1, 0, 0, 0]], [1]);

    const results = await retrieveChunks({
      db,
      libraryIds: [libA],
      query: 'q',
      embed: async () => [1, 0, 0, 0]
    });

    expect(results).toHaveLength(1);
    expect(results[0].libraryName).toBe('A');
    expect(results[0].pageFrom).toBe(1);
    expect(results[0].similarity).toBeGreaterThan(0.99);
  });

  it('returns empty without mounted libraries and skips embedding', async () => {
    let called = 0;
    const results = await retrieveChunks({
      db,
      libraryIds: [],
      query: 'q',
      embed: async () => {
        called += 1;
        return [1, 0, 0, 0];
      }
    });
    expect(results).toEqual([]);
    expect(called).toBe(0);
  });

  it('honors topK after sorting by similarity', async () => {
    const lib = addBook(
      'A',
      'a.pdf',
      [[1, 0, 0, 0], [0.9, 0.1, 0, 0], [0.7, 0.3, 0, 0]],
      [1, 2, 3]
    );
    const results = await retrieveChunks({
      db,
      libraryIds: [lib],
      query: 'q',
      embed: async () => [1, 0, 0, 0],
      topK: 2
    });
    expect(results).toHaveLength(2);
    expect(results[0].similarity).toBeGreaterThanOrEqual(results[1].similarity);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- tests/unit/retrieval.test.ts`
Expected: FAIL，找不到 `src/main/rag/retrieval`。

- [ ] **Step 3: 实现检索**

`src/main/rag/retrieval.ts`：

```ts
import type { Db } from '../db/database';
import { getChunksWithSource, searchVectors } from '../db/catalog';
import type { RetrievedChunk } from '../../shared/types';
import { LIMITS } from '../../shared/constants';
import { cosineFromL2 } from './vector';

export async function retrieveChunks(input: {
  db: Db;
  libraryIds: string[];
  query: string;
  embed: (text: string) => Promise<number[]>;
  topK?: number;
  threshold?: number;
  candidateK?: number;
}): Promise<RetrievedChunk[]> {
  if (input.libraryIds.length === 0 || !input.query.trim()) return [];

  const vector = await input.embed(input.query);
  if (!vector || vector.length === 0) return [];

  const math = LIMITS;
  const topK = input.topK ?? math.TOP_K;
  const threshold = input.threshold ?? math.MIN_SIMILARITY;
  const candidateK = input.candidateK ?? math.CANDIDATE_K;

  const candidates = searchVectors(input.db, vector, candidateK);
  if (candidates.length === 0) return [];

  const sources = getChunksWithSource(
    input.db,
    candidates.map((candidate) => candidate.chunkId)
  );
  const byId = new Map(sources.map((source) => [source.chunkId, source]));
  const allowed = new Set(input.libraryIds);

  const scored: RetrievedChunk[] = [];
  for (const candidate of candidates) {
    const source = byId.get(candidate.chunkId);
    if (!source || !allowed.has(source.libraryId)) continue;
    const similarity = cosineFromL2(candidate.distance);
    if (similarity < threshold) continue;
    scored.push({ ...source, similarity });
  }

  scored.sort((a, b) => b.similarity - a.similarity);

  const seen = new Set<string>();
  const deduped: RetrievedChunk[] = [];
  for (const chunk of scored) {
    const key = `${chunk.documentId}:${chunk.pageFrom}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(chunk);
    if (deduped.length >= topK) break;
  }

  return deduped;
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npm test -- tests/unit/retrieval.test.ts`
Expected: `3 passed`。

- [ ] **Step 5: 提交（如允许）**

```bash
git add src/main/rag/retrieval.ts tests/unit/retrieval.test.ts
git commit -m "feat: add library-scoped vector retrieval"
```

---

## Task 9: 问答编排器

**Files:**
- Create: `src/main/answer/orchestrator.ts`
- Create: `src/main/answer/clipboard.ts`
- Modify: `src/shared/types.ts`（`AnswerResult` 增加 `retrievalFailed`；`PanelState` 增加可选 `retrievalFailed`）
- Test: `tests/unit/orchestrator.test.ts`

**Interfaces:**
- Consumes: `Db`、`getChat`、`getChatLibraries`、`insertMessage`、`touchChat`、`retrieveChunks`、`buildAnswerMessages`、`AnswerStreamParser`、`validateCitations`、`sourcesFromChunks`、`LIMITS`
- Produces:
  - `interface OrchestratorDeps`
  - `type OrchestratorEvent`
  - `askQuestion(deps: OrchestratorDeps, input: AskQuestionInput, onEvent?: (event: OrchestratorEvent) => void): Promise<AnswerResult>`
  - `writeClipboard(text: string): void`

- [ ] **Step 1: 扩展共享类型**

在 `src/shared/types.ts` 中把 `AnswerResult` 改为：

```ts
export interface AnswerResult {
  answer: string | null;
  analysis: string;
  citations: Citation[];
  status: MessageStatus;
  raw: string;
  retrievalFailed: boolean;
}
```

在 `PanelState` 中增加一行：

```ts
  retrievalFailed?: boolean;
```

- [ ] **Step 2: 编写编排器失败测试**

`tests/unit/orchestrator.test.ts`：

```ts
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Db } from '../../src/main/db/database';
import { createDocument, createLibrary, insertChunks, insertVectors } from '../../src/main/db/catalog';
import { createChat } from '../../src/main/db/chats';
import { listMessages } from '../../src/main/db/messages';
import { askQuestion, type OrchestratorDeps } from '../../src/main/answer/orchestrator';
import type { ChatOptions } from '../../src/main/api/openai';
import type { ModelConfig } from '../../src/shared/types';

let dir: string;
let db: Db;

const models: ModelConfig = {
  baseUrl: 'http://x/v1',
  chatModel: 'chat-model',
  visionModel: 'vision-model',
  embeddingModel: 'emb-model',
  embeddingDim: 4
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-orch-'));
  db = new Db(join(dir, 'o.db'), 4);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function setup(libraryNames: string[] = ['库']) {
  const libraries = libraryNames.map((name) => createLibrary(db, name));
  for (const library of libraries) {
    const doc = createDocument(db, {
      libraryId: library.id,
      title: '上册.pdf',
      filePath: 'C:/tmp/上册.pdf',
      sha256: `hash-${library.id}`,
      pageCount: 10
    });
    const ids = insertChunks(db, doc.id, [
      { pageFrom: 1, pageTo: 1, seq: 0, text: '重要极限 lim(x→0) sinx/x = 1' }
    ]);
    insertVectors(db, ids, [[1, 0, 0, 0]]);
  }
  const chat = createChat(db, libraries.map((library) => library.id));
  return { chat, libraries };
}

function deps(overrides: Partial<OrchestratorDeps> = {}): OrchestratorDeps {
  return {
    db,
    getModels: () => models,
    getApiKey: () => 'key',
    streamChat: async function* () {
      yield '【答案】\nB\n【解析】\n理由\n【引用】\n- 库/上册.pdf 第 1 页';
    },
    embedTexts: async () => [[1, 0, 0, 0]],
    extractQuestion: async () => ({ type: 'mcq', questionText: '题干' }),
    writeClipboard: () => undefined,
    ...overrides
  };
}

const input = (chatId: string, note = '') => ({
  chatId,
  messageId: 'assistant-1',
  note,
  imageDataUrl: 'data:image/png;base64,AAA',
  imagePath: 'C:/tmp/shot.png'
});

describe('askQuestion', () => {
  it('writes the answer to clipboard, validates citations and persists messages', async () => {
    const { chat } = setup();
    const copied: string[] = [];
    const events: string[] = [];
    const result = await askQuestion(
      deps({ writeClipboard: (text) => copied.push(text) }),
      input(chat.id, '用重要极限'),
      (event) => events.push(event.type)
    );

    expect(copied).toEqual(['B']);
    expect(result.status).toBe('ok');
    expect(result.answer).toBe('B');
    expect(result.citations).toHaveLength(1);
    expect(result.citations[0].valid).toBe(true);
    expect(events).toEqual(['answer', 'analysis', 'citations', 'done']);

    const messages = listMessages(db, chat.id);
    expect(messages).toHaveLength(2);
    expect(messages[1]).toMatchObject({ role: 'assistant', answer: 'B', status: 'ok' });
  });

  it('never copies when the analysis marker is missing', async () => {
    const { chat } = setup();
    const copied: string[] = [];
    const result = await askQuestion(
      deps({
        streamChat: async function* () {
          yield '【答案】\nB';
        },
        writeClipboard: (text) => copied.push(text)
      }),
      input(chat.id)
    );
    expect(copied).toEqual([]);
    expect(result.status).toBe('incomplete');
    expect(result.answer).toBeNull();
  });

  it('persists an error status when the stream throws before any answer', async () => {
    const { chat } = setup();
    const copied: string[] = [];
    const events: string[] = [];
    const result = await askQuestion(
      deps({
        streamChat: async function* (): AsyncGenerator<string> {
          throw new Error('boom');
        },
        writeClipboard: (text) => copied.push(text)
      }),
      input(chat.id),
      (event) => events.push(event.type)
    );
    expect(copied).toEqual([]);
    expect(result.status).toBe('error');
    expect(events).toContain('error');
    const messages = listMessages(db, chat.id);
    expect(messages[1].status).toBe('error');
  });

  it('falls back to the note when question recognition fails', async () => {
    const { chat } = setup();
    let received: ChatOptions | null = null;
    let copied: string | null = null;
    await askQuestion(
      deps({
        extractQuestion: async () => {
          throw new Error('vision down');
        },
        streamChat: async function* (options) {
          received = options;
          yield '【答案】\nC\n【解析】\n理由\n【引用】\n无';
        },
        writeClipboard: (text) => (copied = text)
      }),
      input(chat.id, '只写最终答案')
    );
    expect(copied).toBe('C');
    expect(JSON.stringify(received?.messages)).toContain('只写最终答案');
  });

  it('rejects chats without mounted libraries', async () => {
    const chat = createChat(db, []);
    await expect(askQuestion(deps(), input(chat.id))).rejects.toThrow('no libraries mounted');
  });

  it('degrades when retrieval fails', async () => {
    const { chat } = setup();
    const events: string[] = [];
    const result = await askQuestion(
      deps({
        embedTexts: async () => {
          throw new Error('embedding down');
        }
      }),
      input(chat.id),
      (event) => events.push(event.type)
    );
    expect(result.status).toBe('ok');
    expect(result.retrievalFailed).toBe(true);
    expect(result.citations).toEqual([]);
    expect(events).toContain('done');
  });
});
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npm test -- tests/unit/orchestrator.test.ts`
Expected: FAIL，找不到 `src/main/answer/orchestrator`。

- [ ] **Step 4: 实现编排器与剪贴板适配器**

`src/main/answer/clipboard.ts`：

```ts
import { clipboard } from 'electron';

export function writeClipboard(text: string): void {
  clipboard.writeText(text);
}
```

`src/main/answer/orchestrator.ts`：

```ts
import type { AnswerResult, Citation, MessageStatus, ModelConfig, QuestionInfo, RetrievedChunk } from '../../shared/types';
import type { Db } from '../db/database';
import { getChat, getChatLibraries, touchChat } from '../db/chats';
import { insertMessage } from '../db/messages';
import { retrieveChunks } from '../rag/retrieval';
import { LIMITS } from '../../shared/constants';
import type { ChatOptions } from '../api/openai';
import { AnswerStreamParser, type ParserEvent } from './parser';
import { sourcesFromChunks, validateCitations } from './citations';
import { buildAnswerMessages } from './prompt';

export interface OrchestratorDeps {
  db: Db;
  getModels: () => ModelConfig;
  getApiKey: () => string;
  streamChat: (options: ChatOptions) => AsyncGenerator<string>;
  embedTexts: (options: {
    baseUrl: string;
    apiKey: string;
    model: string;
    input: string[];
  }) => Promise<number[][]>;
  extractQuestion: (options: {
    baseUrl: string;
    apiKey: string;
    model: string;
    imageDataUrl: string;
  }) => Promise<QuestionInfo>;
  writeClipboard: (text: string) => void;
}

export interface AskQuestionInput {
  chatId: string;
  messageId: string;
  note: string;
  imageDataUrl?: string;
  imagePath?: string | null;
}

export type OrchestratorEvent =
  | { type: 'answer'; answer: string }
  | { type: 'analysis'; analysis: string }
  | { type: 'citations'; citations: Citation[] }
  | { type: 'error'; message: string; partialAnswer: string | null }
  | { type: 'done'; result: AnswerResult };

export async function askQuestion(
  deps: OrchestratorDeps,
  input: AskQuestionInput,
  onEvent: (event: OrchestratorEvent) => void = () => undefined
): Promise<AnswerResult> {
  const chat = getChat(deps.db, input.chatId);
  if (!chat) throw new Error('chat not found');
  const libraries = getChatLibraries(deps.db, input.chatId);
  if (libraries.length === 0) throw new Error('no libraries mounted');

  const models = deps.getModels();
  const apiKey = deps.getApiKey();
  const hasImage = Boolean(input.imageDataUrl);

  let question: QuestionInfo | null = null;
  if (hasImage && models.visionModel) {
    try {
      question = await deps.extractQuestion({
        baseUrl: models.baseUrl,
        apiKey,
        model: models.visionModel,
        imageDataUrl: input.imageDataUrl as string
      });
    } catch {
      question = null;
    }
  }

  const questionText = question?.questionText?.trim() || input.note.trim();
  insertMessage(deps.db, {
    chatId: input.chatId,
    role: 'user',
    text: input.note || null,
    imagePath: input.imagePath ?? null,
    questionType: question?.type ?? null,
    status: 'ok'
  });

  let chunks: RetrievedChunk[] = [];
  let retrievalFailed = false;
  const query = [questionText, input.note].filter((value) => value.length > 0).join('\n').trim();

  if (query) {
    try {
      chunks = await retrieveChunks({
        db: deps.db,
        libraryIds: libraries.map((library) => library.id),
        query,
        embed: async (text) => {
          const vectors = await deps.embedTexts({
            baseUrl: models.baseUrl,
            apiKey,
            model: models.embeddingModel,
            input: [text]
          });
          return vectors[0] ?? [];
        }
      });
    } catch {
      retrievalFailed = true;
    }
  }

  const promptChunks = chunks.slice(0, LIMITS.PROMPT_CHUNKS);
  const messages = buildAnswerMessages({
    questionText,
    note: input.note,
    imageDataUrl: input.imageDataUrl,
    chunks: promptChunks
  });
  const answerModel = hasImage && models.visionModel ? models.visionModel : models.chatModel;

  const parser = new AnswerStreamParser();
  const state = { answer: null as string | null, analysis: '', citationsText: '', error: null as string | null };

  const handle = (events: ParserEvent[]): void => {
    for (const event of events) {
      if (event.type === 'answerReady') {
        state.answer = event.answer;
        try {
          deps.writeClipboard(event.answer);
        } catch {
          // Clipboard failures are non-fatal; the panel keeps a copy button.
        }
        onEvent({ type: 'answer', answer: event.answer });
      } else if (event.type === 'analysisReady') {
        state.analysis = event.analysis;
        onEvent({ type: 'analysis', analysis: event.analysis });
      } else if (event.type === 'citationsReady') {
        state.citationsText = event.citationsText;
      }
    }
  };

  try {
    for await (const delta of deps.streamChat({
      baseUrl: models.baseUrl,
      apiKey,
      model: answerModel,
      messages
    })) {
      handle(parser.feed(delta));
    }
    handle(parser.finish());
  } catch (error) {
    state.error = error instanceof Error ? error.message : String(error);
    handle(parser.finish());
  }

  const citations = validateCitations(state.citationsText, sourcesFromChunks(promptChunks));
  const status: MessageStatus = state.error ? 'error' : state.answer ? 'ok' : 'incomplete';

  insertMessage(deps.db, {
    id: input.messageId,
    chatId: input.chatId,
    role: 'assistant',
    answer: state.answer,
    analysis: state.analysis,
    citations,
    model: answerModel,
    status
  });
  touchChat(deps.db, input.chatId);

  if (state.error) {
    onEvent({ type: 'error', message: state.error, partialAnswer: state.answer });
  } else {
    onEvent({ type: 'citations', citations });
  }

  const result: AnswerResult = {
    answer: state.answer,
    analysis: state.analysis,
    citations,
    status,
    raw: parser.text,
    retrievalFailed
  };
  onEvent({ type: 'done', result });
  return result;
}
```

- [ ] **Step 5: 运行编排器测试**

Run: `npm test -- tests/unit/orchestrator.test.ts`
Expected: `6 passed`。

- [ ] **Step 6: 运行全部测试**

Run: `npm test`
Expected: 全部通过。

- [ ] **Step 7: 提交（如允许）**

```bash
git add src/main/answer/orchestrator.ts src/main/answer/clipboard.ts src/shared/types.ts tests/unit/orchestrator.test.ts
git commit -m "feat: orchestrate question recognition, retrieval, streaming and clipboard"
```

---

## Task 10: 配置、密钥、热键与托盘

**Files:**
- Create: `src/main/config.ts`
- Create: `src/main/secrets.ts`
- Create: `src/main/hotkeys.ts`
- Create: `src/main/tray.ts`
- Create: `src/main/appState.ts`
- Test: `tests/unit/config.test.ts`
- Test: `tests/unit/secrets.test.ts`
- Test: `tests/unit/hotkeys.test.ts`

**Interfaces:**
- Consumes: `AppConfig`、`DEFAULT_CONFIG`、`HotkeyConfig`
- Produces:
  - `loadConfig(file: string): AppConfig`
  - `saveConfig(file: string, config: AppConfig): void`
  - `interface CryptoLike`、`interface SecretStore`、`createSecretStore(file: string, crypto: CryptoLike): SecretStore`
  - `interface HotkeyRegistrar`、`class HotkeyManager { apply(config: HotkeyConfig, handlers: { capture: () => void; input: () => void }): { failed: string[] } }`
  - `createTray(iconPath: string, actions: { onNewChat; onOpenMain; onSettings; onQuit }): Tray`
  - `interface AppState`、`createAppState(): AppState`

- [ ] **Step 1: 编写配置与密钥失败测试**

`tests/unit/config.test.ts`：

```ts
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig, saveConfig } from '../../src/main/config';
import { DEFAULT_CONFIG } from '../../src/shared/constants';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-cfg-'));
  file = join(dir, 'config.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('config', () => {
  it('returns defaults when the file is missing', () => {
    expect(loadConfig(file)).toEqual(DEFAULT_CONFIG);
  });

  it('merges partial config with defaults', () => {
    writeFileSync(
      file,
      JSON.stringify({ models: { chatModel: 'gpt-4o' }, appearance: { backdropOpacity: 0.12 } })
    );
    const config = loadConfig(file);
    expect(config.models.chatModel).toBe('gpt-4o');
    expect(config.models.baseUrl).toBe(DEFAULT_CONFIG.models.baseUrl);
    expect(config.appearance.backdropOpacity).toBe(0.12);
    expect(config.hotkeys.capture).toBe('Alt+Q');
  });

  it('clamps backdrop opacity and round-trips', () => {
    saveConfig(file, { ...DEFAULT_CONFIG, appearance: { ...DEFAULT_CONFIG.appearance, backdropOpacity: 0.9 } });
    expect(loadConfig(file).appearance.backdropOpacity).toBe(0.3);
  });

  it('falls back to defaults on invalid json', () => {
    writeFileSync(file, '{oops');
    expect(loadConfig(file)).toEqual(DEFAULT_CONFIG);
  });
});
```

`tests/unit/secrets.test.ts`：

```ts
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSecretStore, type CryptoLike } from '../../src/main/secrets';

let dir: string;
let file: string;

const crypto: CryptoLike = {
  isEncryptionAvailable: () => true,
  encryptString: (plain) => Buffer.from(`enc:${plain}`),
  decryptString: (encrypted) => encrypted.toString().replace(/^enc:/, '')
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-sec-'));
  file = join(dir, 'secret.bin');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('secret store', () => {
  it('returns null when nothing is stored', () => {
    expect(createSecretStore(file, crypto).load()).toBeNull();
  });

  it('encrypts, saves and loads the key', () => {
    const store = createSecretStore(file, crypto);
    store.save('sk-123');
    expect(store.load()).toBe('sk-123');
  });

  it('throws when encryption is unavailable', () => {
    const store = createSecretStore(file, { ...crypto, isEncryptionAvailable: () => false });
    expect(() => store.save('sk-123')).toThrow('encryption unavailable');
  });

  it('clears the stored key', () => {
    const store = createSecretStore(file, crypto);
    store.save('sk-123');
    store.clear();
    expect(existsSync(file)).toBe(false);
    expect(store.load()).toBeNull();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- tests/unit/config.test.ts tests/unit/secrets.test.ts`
Expected: FAIL，找不到 `src/main/config` 与 `src/main/secrets`。

- [ ] **Step 3: 实现配置与密钥**

`src/main/config.ts`：

```ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_CONFIG } from '../shared/constants';
import type { AppConfig } from '../shared/types';

function mergeConfig(raw: unknown): AppConfig {
  const value = (raw ?? {}) as Partial<AppConfig>;
  return {
    models: { ...DEFAULT_CONFIG.models, ...(value.models ?? {}) },
    appearance: { ...DEFAULT_CONFIG.appearance, ...(value.appearance ?? {}) },
    hotkeys: { ...DEFAULT_CONFIG.hotkeys, ...(value.hotkeys ?? {}) }
  };
}

export function loadConfig(file: string): AppConfig {
  try {
    return mergeConfig(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

export function saveConfig(file: string, config: AppConfig): void {
  const normalized: AppConfig = {
    ...config,
    appearance: {
      ...config.appearance,
      backdropOpacity: Math.min(0.3, Math.max(0, config.appearance.backdropOpacity))
    }
  };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(normalized, null, 2), 'utf8');
}
```

`src/main/secrets.ts`：

```ts
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface CryptoLike {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export interface SecretStore {
  save(apiKey: string): void;
  load(): string | null;
  clear(): void;
}

export function createSecretStore(file: string, crypto: CryptoLike): SecretStore {
  return {
    save(apiKey: string): void {
      if (!crypto.isEncryptionAvailable()) throw new Error('encryption unavailable');
      mkdirSync(dirname(file), { recursive: true });
      const encrypted = crypto.encryptString(apiKey);
      writeFileSync(file, encrypted.toString('base64'), 'utf8');
    },
    load(): string | null {
      if (!existsSync(file)) return null;
      try {
        return crypto.decryptString(Buffer.from(readFileSync(file, 'utf8'), 'base64'));
      } catch {
        return null;
      }
    },
    clear(): void {
      if (existsSync(file)) rmSync(file);
    }
  };
}
```

- [ ] **Step 4: 运行配置与密钥测试**

Run: `npm test -- tests/unit/config.test.ts tests/unit/secrets.test.ts`
Expected: `8 passed`。

- [ ] **Step 5: 编写热键失败测试**

`tests/unit/hotkeys.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest';
import { HotkeyManager, type HotkeyRegistrar } from '../../src/main/hotkeys';

function registrar(results: Record<string, boolean> = {}): HotkeyRegistrar & {
  unregisterAll: ReturnType<typeof vi.fn>;
} {
  return {
    register: (accelerator: string) => results[accelerator] ?? true,
    unregisterAll: vi.fn()
  };
}

describe('HotkeyManager', () => {
  it('registers both hotkeys', () => {
    const reg = registrar();
    const manager = new HotkeyManager(reg);
    const result = manager.apply({ capture: 'Alt+Q', input: 'Alt+E' }, {
      capture: () => undefined,
      input: () => undefined
    });
    expect(result.failed).toEqual([]);
    expect(reg.unregisterAll).toHaveBeenCalledTimes(1);
  });

  it('reports accelerators rejected by the system', () => {
    const reg = registrar({ 'Alt+Q': false });
    const manager = new HotkeyManager(reg);
    const result = manager.apply({ capture: 'Alt+Q', input: 'Alt+E' }, {
      capture: () => undefined,
      input: () => undefined
    });
    expect(result.failed).toEqual(['Alt+Q']);
  });

  it('skips empty accelerators', () => {
    const reg = registrar();
    const manager = new HotkeyManager(reg);
    const register = vi.spyOn(reg, 'register');
    manager.apply({ capture: '', input: 'Alt+E' }, {
      capture: () => undefined,
      input: () => undefined
    });
    expect(register).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 6: 实现热键管理器与托盘**

`src/main/hotkeys.ts`：

```ts
import type { HotkeyConfig } from '../shared/types';

export interface HotkeyRegistrar {
  register(accelerator: string, callback: () => void): boolean;
  unregisterAll(): void;
}

export class HotkeyManager {
  constructor(private readonly registrar: HotkeyRegistrar) {}

  apply(
    config: HotkeyConfig,
    handlers: { capture: () => void; input: () => void }
  ): { failed: string[] } {
    this.registrar.unregisterAll();
    const failed: string[] = [];
    const pairs: Array<[string, () => void]> = [
      [config.capture, handlers.capture],
      [config.input, handlers.input]
    ];
    for (const [accelerator, callback] of pairs) {
      if (!accelerator) continue;
      if (!this.registrar.register(accelerator, callback)) failed.push(accelerator);
    }
    return { failed };
  }
}
```

`src/main/tray.ts`：

```ts
import { Menu, Tray, nativeImage } from 'electron';

export interface TrayActions {
  onNewChat: () => void;
  onOpenMain: () => void;
  onSettings: () => void;
  onQuit: () => void;
}

export function createTray(iconPath: string, actions: TrayActions): Tray {
  const tray = new Tray(nativeImage.createFromPath(iconPath));
  tray.setToolTip('SearchEngine');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '新建聊天', click: actions.onNewChat },
      { label: '打开主窗口', click: actions.onOpenMain },
      { label: '设置', click: actions.onSettings },
      { type: 'separator' },
      { label: '退出', click: actions.onQuit }
    ])
  );
  tray.on('click', actions.onOpenMain);
  return tray;
}
```

`src/main/appState.ts`：

```ts
import type { BrowserWindow } from 'electron';
import type { Db } from './db/database';
import type { IngestManager } from './rag/ingestManager';

export interface AppState {
  db: Db | null;
  activeChatId: string | null;
  pendingImage: { dataUrl: string; png: Buffer } | null;
  ingestManager: IngestManager | null;
  windows: {
    main: BrowserWindow | null;
    input: BrowserWindow | null;
    panel: BrowserWindow | null;
  };
}

export function createAppState(): AppState {
  return {
    db: null,
    activeChatId: null,
    pendingImage: null,
    ingestManager: null,
    windows: { main: null, input: null, panel: null }
  };
}
```

- [ ] **Step 7: 运行全部测试与类型检查**

Run: `npm test`
Expected: 全部通过。

Run: `npm run typecheck`
Expected: 无错误。

- [ ] **Step 8: 提交（如允许）**

```bash
git add src/main/config.ts src/main/secrets.ts src/main/hotkeys.ts src/main/tray.ts src/main/appState.ts tests/unit/config.test.ts tests/unit/secrets.test.ts tests/unit/hotkeys.test.ts
git commit -m "feat: add config, secret storage, hotkeys and tray"
```

---

## Task 11: 框选截图与输入条

**Files:**
- Create: `src/shared/geometry.ts`
- Create: `src/shared/ipc.ts`
- Create: `src/shared/api.ts`
- Create: `src/main/capture.ts`
- Create: `src/main/windows/overlay.ts`
- Create: `src/main/windows/input.ts`
- Create: `src/renderer/overlay.html`
- Create: `src/renderer/input.html`
- Create: `src/renderer/src/overlay.tsx`
- Create: `src/renderer/src/input.tsx`
- Create: `src/renderer/src/overlay.css`
- Create: `src/renderer/src/input.css`
- Create: `src/renderer/src/global.d.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/index.ts`
- Modify: `electron.vite.config.ts`（renderer 增加 overlay、input 入口）
- Test: `tests/unit/geometry.test.ts`

**Interfaces:**
- Consumes: `Rect`、`AppState`、`createTray`、`HotkeyManager`、`Db`、`loadConfig`、`createSecretStore`
- Produces:
  - `rectFromPoints(a: Point, b: Point): Rect`、`clampRect(rect: Rect, width: number, height: number): Rect`、`dipToPixel(rect: Rect, scaleFactor: number): Rect`
  - `CH` 通道常量、`OverlayInit`、`InputInit`、`PreloadApi`
  - `captureAllDisplays(): Promise<DisplayCapture[]>`、`cropCapture(capture, rect): { png: Buffer; dataUrl: string }`
  - `selectRegion(): Promise<{ dataUrl: string; png: Buffer } | null>`
  - `showInputWindow(state): void`、`hideInputWindow(state): void`、`registerInputIpc(state): void`

- [ ] **Step 1: 编写几何映射失败测试**

`tests/unit/geometry.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { clampRect, dipToPixel, rectFromPoints } from '../../src/shared/geometry';

describe('geometry', () => {
  it('normalizes drag direction', () => {
    expect(rectFromPoints({ x: 100, y: 80 }, { x: 20, y: 30 })).toEqual({
      x: 20,
      y: 30,
      width: 80,
      height: 50
    });
  });

  it('clamps a rect to display bounds', () => {
    expect(clampRect({ x: -10, y: 10, width: 120, height: 50 }, 100, 40)).toEqual({
      x: 0,
      y: 10,
      width: 100,
      height: 30
    });
  });

  it('maps dips to native pixels with rounding', () => {
    expect(dipToPixel({ x: 10, y: 20, width: 30, height: 40 }, 1.5)).toEqual({
      x: 15,
      y: 30,
      width: 45,
      height: 60
    });
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- tests/unit/geometry.test.ts`
Expected: FAIL，找不到 `src/shared/geometry`。

- [ ] **Step 3: 实现几何、IPC 类型与 preload API 定义**

`src/shared/geometry.ts`：

```ts
import type { Rect } from './types';

export interface Point {
  x: number;
  y: number;
}

export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y)
  };
}

export function clampRect(rect: Rect, width: number, height: number): Rect {
  const x1 = Math.max(0, Math.min(rect.x, width));
  const y1 = Math.max(0, Math.min(rect.y, height));
  const x2 = Math.max(0, Math.min(rect.x + rect.width, width));
  const y2 = Math.max(0, Math.min(rect.y + rect.height, height));
  return { x: x1, y: y1, width: Math.max(0, x2 - x1), height: Math.max(0, y2 - y1) };
}

export function dipToPixel(rect: Rect, scaleFactor: number): Rect {
  return {
    x: Math.round(rect.x * scaleFactor),
    y: Math.round(rect.y * scaleFactor),
    width: Math.round(rect.width * scaleFactor),
    height: Math.round(rect.height * scaleFactor)
  };
}
```

`src/shared/ipc.ts`：

```ts
export const CH = {
  overlayInit: 'overlay:get-init',
  overlayConfirm: 'overlay:confirm',
  overlayCancel: 'overlay:cancel',
  inputInit: 'input:get-init',
  inputShow: 'input:show',
  inputSend: 'input:send',
  inputCancel: 'input:cancel'
} as const;

export interface OverlayInit {
  displayId: number;
  dataUrl: string;
  width: number;
  height: number;
  scaleFactor: number;
}

export interface InputInit {
  imageDataUrl: string | null;
}
```

`src/shared/api.ts`：

```ts
import type { InputInit, OverlayInit } from './ipc';
import type { Rect } from './types';

export interface PreloadApi {
  overlay: {
    getInit(): Promise<OverlayInit | null>;
    confirm(rect: Rect): Promise<void>;
    cancel(): Promise<void>;
  };
  input: {
    getInit(): Promise<InputInit>;
    send(text: string): Promise<void>;
    cancel(): Promise<void>;
    onShow(callback: (init: InputInit) => void): () => void;
  };
}
```

`src/renderer/src/global.d.ts`：

```ts
import type { PreloadApi } from '../../shared/api';

declare global {
  interface Window {
    api: PreloadApi;
  }
}

export {};
```

- [ ] **Step 4: 实现多屏抓屏**

`src/main/capture.ts`：

```ts
import { desktopCapturer, screen } from 'electron';
import type { Rect } from '../shared/types';
import { clampRect, dipToPixel } from '../shared/geometry';

export interface DisplayCapture {
  displayId: number;
  bounds: Rect;
  scaleFactor: number;
  image: Electron.NativeImage;
  dataUrl: string;
}

export async function captureAllDisplays(): Promise<DisplayCapture[]> {
  const displays = screen.getAllDisplays();
  if (displays.length === 0) return [];

  const maxWidth = Math.max(...displays.map((display) => Math.ceil(display.size.width * display.scaleFactor)));
  const maxHeight = Math.max(...displays.map((display) => Math.ceil(display.size.height * display.scaleFactor)));
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: maxWidth, height: maxHeight }
  });

  return displays.map((display, index) => {
    const source =
      sources.find((candidate) => candidate.display_id === String(display.id)) ??
      sources[index] ??
      sources[0];
    return {
      displayId: display.id,
      bounds: {
        x: display.bounds.x,
        y: display.bounds.y,
        width: display.bounds.width,
        height: display.bounds.height
      },
      scaleFactor: display.scaleFactor,
      image: source.thumbnail,
      dataUrl: source.thumbnail.toDataURL()
    };
  });
}

export function cropCapture(
  capture: DisplayCapture,
  rect: Rect
): { png: Buffer; dataUrl: string } {
  const clamped = clampRect(rect, capture.bounds.width, capture.bounds.height);
  const pixel = dipToPixel(clamped, capture.scaleFactor);
  const size = capture.image.getSize();
  const x = Math.max(0, Math.min(pixel.x, size.width - 1));
  const y = Math.max(0, Math.min(pixel.y, size.height - 1));
  const width = Math.max(1, Math.min(pixel.width, size.width - x));
  const height = Math.max(1, Math.min(pixel.height, size.height - y));
  const image = capture.image.crop({ x, y, width, height });
  return { png: image.toPNG(), dataUrl: image.toDataURL() };
}
```

- [ ] **Step 5: 实现框选层窗口与选择流程**

`src/main/windows/overlay.ts`：

```ts
import { BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import { CH, type OverlayInit } from '../../shared/ipc';
import type { Rect } from '../../shared/types';
import { captureAllDisplays, cropCapture, type DisplayCapture } from '../capture';

interface PendingSelection {
  captures: Map<number, DisplayCapture>;
  windows: BrowserWindow[];
  resolve: (result: { dataUrl: string; png: Buffer } | null) => void;
  done: boolean;
}

let pending: PendingSelection | null = null;
let registered = false;

function finish(result: { dataUrl: string; png: Buffer } | null): void {
  if (!pending || pending.done) return;
  pending.done = true;
  const { windows, resolve } = pending;
  pending = null;
  for (const win of windows) {
    if (!win.isDestroyed()) win.destroy();
  }
  resolve(result);
}

export function registerOverlayIpc(): void {
  if (registered) return;
  registered = true;

  ipcMain.handle(CH.overlayInit, (event): OverlayInit | null => {
    const capture = pending?.captures.get(event.sender.id);
    if (!capture) return null;
    return {
      displayId: capture.displayId,
      dataUrl: capture.dataUrl,
      width: capture.bounds.width,
      height: capture.bounds.height,
      scaleFactor: capture.scaleFactor
    };
  });

  ipcMain.handle(CH.overlayConfirm, (event, rect: Rect) => {
    const capture = pending?.captures.get(event.sender.id);
    if (!pending || !capture) return;
    if (rect.width < 5 || rect.height < 5) return;
    const cropped = cropCapture(capture, rect);
    finish({ dataUrl: cropped.dataUrl, png: cropped.png });
  });

  ipcMain.handle(CH.overlayCancel, () => finish(null));
}

export async function selectRegion(): Promise<{ dataUrl: string; png: Buffer } | null> {
  if (pending) return null;
  const captures = await captureAllDisplays();
  if (captures.length === 0) return null;

  return new Promise((resolve) => {
    const windows: BrowserWindow[] = [];
    const map = new Map<number, DisplayCapture>();
    const current: PendingSelection = { captures: map, windows, resolve, done: false };
    pending = current;

    for (const capture of captures) {
      const win = new BrowserWindow({
        x: capture.bounds.x,
        y: capture.bounds.y,
        width: capture.bounds.width,
        height: capture.bounds.height,
        show: false,
        frame: false,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        backgroundColor: '#000000',
        webPreferences: {
          preload: join(__dirname, '../preload/index.js'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: false
        }
      });
      win.setAlwaysOnTop(true, 'screen-saver');
      map.set(win.webContents.id, capture);
      windows.push(win);

      win.once('ready-to-show', () => win.show());
      win.on('closed', () => {
        if (pending === current && !current.done) finish(null);
      });

      if (process.env.ELECTRON_RENDERER_URL) {
        void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/overlay.html`);
      } else {
        void win.loadFile(join(__dirname, '../renderer/overlay.html'));
      }
    }

    const cursor = screen.getCursorScreenPoint();
    const focusIndex = captures.findIndex(
      (capture) =>
        cursor.x >= capture.bounds.x &&
        cursor.x < capture.bounds.x + capture.bounds.width &&
        cursor.y >= capture.bounds.y &&
        cursor.y < capture.bounds.y + capture.bounds.height
    );
    const target = windows[focusIndex >= 0 ? focusIndex : 0];
    target?.once('ready-to-show', () => target.focus());
  });
}
```

- [ ] **Step 6: 实现输入条窗口**

`src/main/windows/input.ts`：

```ts
import { BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import { CH, type InputInit } from '../../shared/ipc';
import type { AppState } from '../appState';

let inputWindow: BrowserWindow | null = null;

function currentInit(state: AppState): InputInit {
  return { imageDataUrl: state.pendingImage?.dataUrl ?? null };
}

export function registerInputIpc(state: AppState): void {
  ipcMain.handle(CH.inputInit, () => currentInit(state));
  ipcMain.handle(CH.inputCancel, () => hideInputWindow(state));
}

export function showInputWindow(state: AppState): void {
  if (!inputWindow || inputWindow.isDestroyed()) {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const width = 560;
    const height = 190;
    const x = display.workArea.x + display.workArea.width - width - 24;
    const y = display.workArea.y + display.workArea.height - height - 24;

    inputWindow = new BrowserWindow({
      x,
      y,
      width,
      height,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });
    inputWindow.setAlwaysOnTop(true, 'screen-saver');
    state.windows.input = inputWindow;

    inputWindow.once('ready-to-show', () => {
      inputWindow?.webContents.send(CH.inputShow, currentInit(state));
      inputWindow?.show();
      inputWindow?.focus();
    });

    if (process.env.ELECTRON_RENDERER_URL) {
      void inputWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}/input.html`);
    } else {
      void inputWindow.loadFile(join(__dirname, '../renderer/input.html'));
    }
    return;
  }

  state.windows.input = inputWindow;
  inputWindow.webContents.send(CH.inputShow, currentInit(state));
  inputWindow.show();
  inputWindow.focus();
}

export function hideInputWindow(state: AppState): void {
  state.pendingImage = null;
  state.pendingNote = '';
  if (inputWindow && !inputWindow.isDestroyed()) inputWindow.hide();
}
```

- [ ] **Step 7: 更新 AppState 与主进程入口**

在 `src/main/appState.ts` 的 `AppState` 中增加字段：

```ts
  pendingNote: string;
```

并在 `createAppState` 返回值中加入 `pendingNote: ''`。

把 `src/main/index.ts` 替换为：

```ts
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, safeStorage, Tray } from 'electron';
import { join } from 'node:path';
import { loadConfig, saveConfig } from './config';
import { createSecretStore } from './secrets';
import { Db } from './db/database';
import { createAppState } from './appState';
import { createTray } from './tray';
import { HotkeyManager } from './hotkeys';
import { registerOverlayIpc, selectRegion } from './windows/overlay';
import { hideInputWindow, registerInputIpc, showInputWindow } from './windows/input';

const state = createAppState();
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('com.local.searchengine');

  const userDataPath = (...parts: string[]): string => join(app.getPath('userData'), ...parts);

  function createMainWindow(): BrowserWindow {
    const win = new BrowserWindow({
      width: 1100,
      height: 760,
      show: false,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });
    win.once('ready-to-show', () => win.show());
    win.on('close', (event) => {
      if (!quitting) {
        event.preventDefault();
        win.hide();
      }
    });
    if (process.env.ELECTRON_RENDERER_URL) {
      void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/index.html`);
    } else {
      void win.loadFile(join(__dirname, '../renderer/index.html'));
    }
    return win;
  }

  async function startCapture(): Promise<void> {
    const result = await selectRegion();
    if (!result) return;
    state.pendingImage = { dataUrl: result.dataUrl, png: result.png };
    showInputWindow(state);
  }

  app.whenReady().then(() => {
    const configFile = userDataPath('config.json');
    const config = loadConfig(configFile);
    saveConfig(configFile, config);
    const secrets = createSecretStore(userDataPath('secrets.bin'), safeStorage);
    void secrets;

    try {
      state.db = new Db(userDataPath('data.db'), config.models.embeddingDim);
    } catch (error) {
      dialog.showErrorBox('数据库初始化失败', error instanceof Error ? error.message : String(error));
    }

    registerOverlayIpc();
    registerInputIpc(state);
    ipcMain.handle('app:ping', () => 'pong');
    ipcMain.handle('input:send', (_event, text: string) => {
      const hasImage = Boolean(state.pendingImage);
      state.pendingNote = text;
      hideInputWindow(state);
      console.log('[input:send]', { text, hasImage });
    });

    mainWindow = createMainWindow();
    state.windows.main = mainWindow;

    const hotkeys = new HotkeyManager({
      register: (accelerator, callback) => globalShortcut.register(accelerator, callback),
      unregisterAll: () => globalShortcut.unregisterAll()
    });
    hotkeys.apply(config.hotkeys, {
      capture: () => void startCapture(),
      input: () => showInputWindow(state)
    });

    try {
      tray = createTray(join(app.getAppPath(), 'resources', 'tray.png'), {
        onNewChat: () => mainWindow?.show(),
        onOpenMain: () => mainWindow?.show(),
        onSettings: () => mainWindow?.show(),
        onQuit: () => {
          quitting = true;
          app.quit();
        }
      });
    } catch (error) {
      console.error('tray icon failed', error);
    }

    app.on('second-instance', () => mainWindow?.show());
  });

  app.on('before-quit', () => {
    quitting = true;
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    state.db?.close();
  });

  app.on('window-all-closed', () => undefined);
}
```

- [ ] **Step 8: 扩展 preload**

`src/preload/index.ts`：

```ts
import { contextBridge, ipcRenderer } from 'electron';
import { CH } from '../shared/ipc';

contextBridge.exposeInMainWorld('api', {
  overlay: {
    getInit: () => ipcRenderer.invoke(CH.overlayInit),
    confirm: (rect: unknown) => ipcRenderer.invoke(CH.overlayConfirm, rect),
    cancel: () => ipcRenderer.invoke(CH.overlayCancel)
  },
  input: {
    getInit: () => ipcRenderer.invoke(CH.inputInit),
    send: (text: string) => ipcRenderer.invoke(CH.inputSend, text),
    cancel: () => ipcRenderer.invoke(CH.inputCancel),
    onShow: (callback: (init: { imageDataUrl: string | null }) => void) => {
      const listener = (_event: unknown, init: { imageDataUrl: string | null }): void => callback(init);
      ipcRenderer.on(CH.inputShow, listener);
      return () => ipcRenderer.off(CH.inputShow, listener);
    }
  }
});
```

- [ ] **Step 9: 框选与输入条渲染**

`src/renderer/overlay.html`：

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <title>选择区域</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/overlay.tsx"></script>
  </body>
</html>
```

`src/renderer/src/overlay.tsx`：

```tsx
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { OverlayInit } from '../../shared/ipc';
import { rectFromPoints, type Point } from '../../shared/geometry';
import type { Rect } from '../../shared/types';
import './overlay.css';

function OverlayApp(): JSX.Element | null {
  const [init, setInit] = useState<OverlayInit | null>(null);
  const [start, setStart] = useState<Point | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);

  useEffect(() => {
    void window.api.overlay.getInit().then(setInit);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        void window.api.overlay.cancel();
      } else if (event.key === 'Enter' && rect && rect.width >= 5 && rect.height >= 5) {
        void window.api.overlay.confirm(rect);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rect]);

  if (!init) return null;

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        const point = { x: event.clientX, y: event.clientY };
        setStart(point);
        setRect({ ...point, width: 0, height: 0 });
      }}
      onMouseMove={(event) => {
        if (start) setRect(rectFromPoints(start, { x: event.clientX, y: event.clientY }));
      }}
      onMouseUp={() => setStart(null)}
    >
      <img className="shot" src={init.dataUrl} alt="" draggable={false} />
      {rect && rect.width > 0 && rect.height > 0 && (
        <div
          className="selection"
          style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
        >
          <span className="size">
            {Math.round(rect.width)} × {Math.round(rect.height)}
          </span>
        </div>
      )}
      <div className="hint">
        {rect && rect.width >= 5 ? 'Enter 确认 · Esc 取消 · 重新拖拽可调整' : '拖拽框选题目 · Esc 取消'}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<OverlayApp />);
```

`src/renderer/src/overlay.css`：

```css
* { box-sizing: border-box; }
html, body, #root { margin: 0; height: 100%; overflow: hidden; }
body { user-select: none; cursor: crosshair; }
.overlay { position: relative; width: 100vw; height: 100vh; }
.shot { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.selection {
  position: absolute;
  border: 1px solid #ffffff;
  box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.45);
}
.size {
  position: absolute;
  top: -24px;
  left: 0;
  padding: 2px 6px;
  background: rgba(0, 0, 0, 0.7);
  color: #ffffff;
  font: 12px 'Segoe UI', sans-serif;
  white-space: nowrap;
}
.hint {
  position: absolute;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  padding: 6px 12px;
  background: rgba(0, 0, 0, 0.6);
  color: #ffffff;
  border-radius: 6px;
  font: 13px 'Segoe UI', 'Microsoft YaHei UI', sans-serif;
}
```

`src/renderer/input.html`：

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <title>输入</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/input.tsx"></script>
  </body>
</html>
```

`src/renderer/src/input.tsx`：

```tsx
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { InputInit } from '../../shared/ipc';
import './input.css';

function InputApp(): JSX.Element {
  const [image, setImage] = useState<string | null>(null);
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);

  const focusField = (): void => {
    window.setTimeout(() => field.current?.focus(), 30);
  };

  useEffect(() => {
    void window.api.input.getInit().then((init: InputInit) => {
      setImage(init.imageDataUrl);
      focusField();
    });
    const off = window.api.input.onShow((init) => {
      setImage(init.imageDataUrl);
      setText('');
      focusField();
    });
    return off;
  }, []);

  const canSend = Boolean(text.trim() || image);
  const send = (): void => {
    if (!canSend) return;
    void window.api.input.send(text);
  };

  return (
    <div className="input-bar">
      {image && <img className="thumb" src={image} alt="" />}
      <div className="field">
        <textarea
          ref={field}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              send();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              void window.api.input.cancel();
            }
          }}
          placeholder="补充要求，回车发送"
        />
        <div className="hint">Enter 发送 · Shift+Enter 换行 · Esc 取消</div>
      </div>
      <button className="send" onClick={send} disabled={!canSend}>发送</button>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<InputApp />);
```

`src/renderer/src/input.css`：

```css
* { box-sizing: border-box; }
html, body, #root { margin: 0; height: 100%; background: transparent; overflow: hidden; }
body { -webkit-app-region: drag; }
.input-bar {
  display: flex;
  gap: 12px;
  align-items: stretch;
  height: 100%;
  padding: 14px;
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 10px;
  color: #ffffff;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
  font-family: 'Segoe UI', 'Microsoft YaHei UI', sans-serif;
}
.thumb {
  width: 96px;
  height: 100%;
  object-fit: cover;
  border-radius: 6px;
  opacity: 0.9;
  -webkit-app-region: no-drag;
}
.field { flex: 1; display: flex; flex-direction: column; -webkit-app-region: no-drag; }
textarea {
  flex: 1;
  resize: none;
  border: none;
  outline: none;
  background: transparent;
  color: #ffffff;
  font: 15px/1.5 'Segoe UI', 'Microsoft YaHei UI', sans-serif;
  caret-color: #ffffff;
}
textarea::placeholder { color: rgba(255, 255, 255, 0.65); }
.hint { font-size: 11px; opacity: 0.7; margin-top: 4px; }
.send {
  -webkit-app-region: no-drag;
  align-self: flex-end;
  padding: 6px 14px;
  border: 1px solid rgba(255, 255, 255, 0.5);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
  cursor: pointer;
  font: 13px 'Segoe UI', 'Microsoft YaHei UI', sans-serif;
}
```

- [ ] **Step 10: 注册新的渲染入口**

修改 `electron.vite.config.ts` 的 renderer 输入：

```ts
input: {
  main: r('src/renderer/index.html'),
  overlay: r('src/renderer/overlay.html'),
  input: r('src/renderer/input.html')
}
```

- [ ] **Step 11: 运行测试、类型检查与构建**

Run: `npm test`
Expected: 全部通过。

Run: `npm run typecheck`
Expected: 无错误。

Run: `npm run build`
Expected: `out/renderer/overlay.html`、`out/renderer/input.html` 均生成。

Run: `npm run dev`
Expected: 托盘出现；按 `Alt+Q` 出现框选层，框选后输入条出现并显示缩略图；回车后输入条关闭，控制台打印 `[input:send]`。

- [ ] **Step 12: 提交（如允许）**

```bash
git add src/shared src/main/capture.ts src/main/windows src/main/index.ts src/main/appState.ts src/preload src/renderer electron.vite.config.ts tests/unit/geometry.test.ts
git commit -m "feat: add region capture overlay and floating input bar"
```

---

## Task 12: 透明结果浮层与自适应字色

**Files:**
- Create: `src/main/color/sampling.ts`
- Create: `src/main/windows/panel.ts`
- Create: `src/renderer/panel.html`
- Create: `src/renderer/src/panel.tsx`
- Create: `src/renderer/src/panel.css`
- Modify: `src/shared/ipc.ts`（增加 panel 通道与 `PanelColor`）
- Modify: `src/shared/api.ts`（增加 `panel` 命名空间）
- Modify: `src/preload/index.ts`
- Modify: `src/main/appState.ts`（增加 `config: AppConfig | null`）
- Modify: `src/main/index.ts`（初始化 config、面板预览接线）
- Modify: `electron.vite.config.ts`（renderer 增加 panel 入口）
- Test: `tests/unit/sampling.test.ts`

**Interfaces:**
- Consumes: `Rect`、`PanelState`、`AppConfig`、`AppState`、`relativeLuminance`、`decideTextColor`、`ColorDecision`、`writeClipboard`
- Produces:
  - `interface SamplingStats { luminance: number; stdDev: number }`
  - `mapRectToThumbnail(rect, displayBounds, thumbWidth, thumbHeight): Rect`
  - `ringRects(panel: Rect, thickness?: number): Rect[]`
  - `statsFromBgra(bitmap: Buffer): SamplingStats`
  - `showPanelWindow(state: AppState, initial: PanelState): Promise<void>`
  - `updatePanelState(state: AppState, next: PanelState): void`
  - `hidePanelWindow(state: AppState): void`
  - `registerPanelIpc(state: AppState): void`

- [ ] **Step 1: 编写采样纯函数失败测试**

`tests/unit/sampling.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { mapRectToThumbnail, ringRects, statsFromBgra } from '../../src/main/color/sampling';

describe('mapRectToThumbnail', () => {
  it('maps screen dips into thumbnail pixels', () => {
    const mapped = mapRectToThumbnail(
      { x: 200, y: 100, width: 100, height: 50 },
      { x: 0, y: 0, width: 1000, height: 800 },
      500,
      400
    );
    expect(mapped).toEqual({ x: 100, y: 50, width: 50, height: 25 });
  });

  it('accounts for display offsets', () => {
    const mapped = mapRectToThumbnail(
      { x: 1100, y: 100, width: 100, height: 50 },
      { x: 1000, y: 0, width: 1000, height: 800 },
      500,
      400
    );
    expect(mapped).toEqual({ x: 50, y: 50, width: 50, height: 25 });
  });
});

describe('ringRects', () => {
  it('produces four strips around the panel', () => {
    const rings = ringRects({ x: 100, y: 100, width: 200, height: 100 }, 10);
    expect(rings).toEqual([
      { x: 90, y: 90, width: 220, height: 10 },
      { x: 90, y: 200, width: 220, height: 10 },
      { x: 90, y: 100, width: 10, height: 100 },
      { x: 300, y: 100, width: 10, height: 100 }
    ]);
  });
});

describe('statsFromBgra', () => {
  it('returns 0 luminance for black pixels', () => {
    const buffer = Buffer.alloc(4 * 4);
    const stats = statsFromBgra(buffer);
    expect(stats.luminance).toBeCloseTo(0, 3);
    expect(stats.stdDev).toBeCloseTo(0, 3);
  });

  it('returns 1 luminance for white pixels', () => {
    const buffer = Buffer.alloc(4 * 4, 255);
    const stats = statsFromBgra(buffer);
    expect(stats.luminance).toBeCloseTo(1, 3);
  });

  it('computes variance for mixed pixels', () => {
    const half = Buffer.alloc(4 * 2, 0);
    const white = Buffer.alloc(4 * 2, 255);
    const stats = statsFromBgra(Buffer.concat([half, white]));
    expect(stats.luminance).toBeCloseTo(0.5, 3);
    expect(stats.stdDev).toBeCloseTo(0.5, 3);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- tests/unit/sampling.test.ts`
Expected: FAIL，找不到 `src/main/color/sampling`。

- [ ] **Step 3: 实现采样纯函数**

`src/main/color/sampling.ts`：

```ts
import type { Rect } from '../../shared/types';
import { relativeLuminance } from './contrast';

export interface SamplingStats {
  luminance: number;
  stdDev: number;
}

export function mapRectToThumbnail(
  rect: Rect,
  displayBounds: Rect,
  thumbWidth: number,
  thumbHeight: number
): Rect {
  const sx = thumbWidth / displayBounds.width;
  const sy = thumbHeight / displayBounds.height;
  return {
    x: Math.max(0, Math.round((rect.x - displayBounds.x) * sx)),
    y: Math.max(0, Math.round((rect.y - displayBounds.y) * sy)),
    width: Math.max(1, Math.round(rect.width * sx)),
    height: Math.max(1, Math.round(rect.height * sy))
  };
}

export function ringRects(panel: Rect, thickness = 16): Rect[] {
  return [
    { x: panel.x - thickness, y: panel.y - thickness, width: panel.width + thickness * 2, height: thickness },
    { x: panel.x - thickness, y: panel.y + panel.height, width: panel.width + thickness * 2, height: thickness },
    { x: panel.x - thickness, y: panel.y, width: thickness, height: panel.height },
    { x: panel.x + panel.width, y: panel.y, width: thickness, height: panel.height }
  ];
}

export function statsFromBgra(bitmap: Buffer): SamplingStats {
  const values: number[] = [];
  let sum = 0;
  for (let index = 0; index + 3 < bitmap.length; index += 4) {
    const b = bitmap[index];
    const g = bitmap[index + 1];
    const r = bitmap[index + 2];
    const luminance = relativeLuminance({ r, g, b });
    values.push(luminance);
    sum += luminance;
  }
  if (values.length === 0) return { luminance: 0.5, stdDev: 0 };
  const mean = sum / values.length;
  const variance = values.reduce((acc, value) => acc + (value - mean) ** 2, 0) / values.length;
  return { luminance: mean, stdDev: Math.sqrt(variance) };
}
```

- [ ] **Step 4: 运行采样测试**

Run: `npm test -- tests/unit/sampling.test.ts`
Expected: `6 passed`。

- [ ] **Step 5: 扩展 IPC、preload 与 AppState**

在 `src/shared/ipc.ts` 的 `CH` 中增加：

```ts
  panelGetState: 'panel:get-state',
  panelState: 'panel:state',
  panelColor: 'panel:color',
  panelResize: 'panel:resize',
  panelInteractive: 'panel:interactive',
  panelCopy: 'panel:copy',
  panelClose: 'panel:close',
  panelOpenMain: 'panel:open-main'
```

并追加类型：

```ts
export interface PanelColor {
  color: 'white' | 'black';
  strongOutline: boolean;
  backdropOpacity: number;
}
```

在 `src/shared/api.ts` 的 `PreloadApi` 中增加：

```ts
  panel: {
    getState(): Promise<{ state: unknown; color: unknown }>;
    onState(callback: (state: unknown) => void): () => void;
    onColor(callback: (color: unknown) => void): () => void;
    resize(height: number): void;
    setInteractive(value: boolean): void;
    copy(): void;
    close(): void;
    openMain(): void;
  };
```

在 `src/main/appState.ts` 引入 `AppConfig`，`AppState` 增加：

```ts
  config: AppConfig | null;
```

`createAppState` 返回值增加 `config: null`。

在 `src/main/index.ts` 的 `app.whenReady()` 中，`config` 读取后加入：

```ts
    state.config = config;
```

在 preload 中增加：

```ts
  panel: {
    getState: () => ipcRenderer.invoke(CH.panelGetState),
    onState: (callback: (state: unknown) => void) => {
      const listener = (_event: unknown, state: unknown): void => callback(state);
      ipcRenderer.on(CH.panelState, listener);
      return () => ipcRenderer.off(CH.panelState, listener);
    },
    onColor: (callback: (color: unknown) => void) => {
      const listener = (_event: unknown, color: unknown): void => callback(color);
      ipcRenderer.on(CH.panelColor, listener);
      return () => ipcRenderer.off(CH.panelColor, listener);
    },
    resize: (height: number) => ipcRenderer.send(CH.panelResize, height),
    setInteractive: (value: boolean) => ipcRenderer.send(CH.panelInteractive, value),
    copy: () => ipcRenderer.send(CH.panelCopy),
    close: () => ipcRenderer.send(CH.panelClose),
    openMain: () => ipcRenderer.send(CH.panelOpenMain)
  }
```

- [ ] **Step 6: 实现浮层窗口、采样与穿透**

`src/main/windows/panel.ts`：

```ts
import { BrowserWindow, desktopCapturer, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import type { AppState } from '../appState';
import type { PanelState } from '../../shared/types';
import { CH, type PanelColor } from '../../shared/ipc';
import { decideTextColor, type ColorDecision } from '../color/contrast';
import { mapRectToThumbnail, ringRects, statsFromBgra } from '../color/sampling';
import { clampRect } from '../../shared/geometry';
import { writeClipboard } from '../answer/clipboard';

let panelWindow: BrowserWindow | null = null;
let currentState: PanelState | null = null;
let samplingTimer: NodeJS.Timeout | null = null;
let lastDecision: ColorDecision | null = null;
let lastColor: PanelColor | null = null;

function panelWidth(state: AppState): number {
  return state.config?.appearance.panelMaxWidth ?? 420;
}

function panelMargin(state: AppState): number {
  return state.config?.appearance.panelMargin ?? 24;
}

function displayForCursor(): Electron.Display {
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
}

function positionForHeight(state: AppState, height: number): { x: number; y: number; width: number } {
  const display = displayForCursor();
  const margin = panelMargin(state);
  const width = panelWidth(state);
  const x = display.workArea.x + display.workArea.width - width - margin;
  const y = display.workArea.y + display.workArea.height - height - margin;
  return { x, y, width };
}

function ensurePanelWindow(state: AppState): BrowserWindow {
  if (panelWindow && !panelWindow.isDestroyed()) return panelWindow;

  const height = 220;
  const position = positionForHeight(state, height);
  panelWindow = new BrowserWindow({
    x: position.x,
    y: position.y,
    width: position.width,
    height,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  panelWindow.setAlwaysOnTop(true, 'screen-saver');
  panelWindow.setIgnoreMouseEvents(true, { forward: true });
  state.windows.panel = panelWindow;

  if (process.env.ELECTRON_RENDERER_URL) {
    void panelWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}/panel.html`);
  } else {
    void panelWindow.loadFile(join(__dirname, '../renderer/panel.html'));
  }

  return panelWindow;
}

async function captureDisplayThumb(display: Electron.Display): Promise<Electron.NativeImage> {
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: {
      width: Math.max(1, Math.ceil(display.size.width / 2)),
      height: Math.max(1, Math.ceil(display.size.height / 2))
    }
  });
  const source =
    sources.find((candidate) => candidate.display_id === String(display.id)) ?? sources[0];
  return source.thumbnail;
}

async function sampleAndSend(state: AppState, win: BrowserWindow, initial: boolean): Promise<void> {
  const appearance = state.config?.appearance;
  if (!appearance) return;

  if (appearance.textColorMode !== 'auto') {
    const payload: PanelColor = {
      color: appearance.textColorMode,
      strongOutline: false,
      backdropOpacity: appearance.backdropOpacity
    };
    lastColor = payload;
    win.webContents.send(CH.panelColor, payload);
    return;
  }

  const display = screen.getDisplayMatching(win.getBounds());
  const thumb = await captureDisplayThumb(display);
  const size = thumb.getSize();
  const rects = initial ? [win.getBounds()] : ringRects(win.getBounds(), 16);

  let sum = 0;
  let stdMax = 0;
  let count = 0;
  for (const rect of rects) {
    const mapped = clampRect(mapRectToThumbnail(rect, display.bounds, size.width, size.height), size.width, size.height);
    if (mapped.width < 1 || mapped.height < 1) continue;
    const stats = statsFromBgra(thumb.crop(mapped).getBitmap());
    sum += stats.luminance;
    stdMax = Math.max(stdMax, stats.stdDev);
    count += 1;
  }
  if (count === 0) return;

  const decision = decideTextColor(sum / count, stdMax, lastDecision);
  lastDecision = decision;
  const payload: PanelColor = {
    color: decision.color,
    strongOutline: decision.strongOutline,
    backdropOpacity: appearance.backdropOpacity
  };
  lastColor = payload;
  win.webContents.send(CH.panelColor, payload);
}

function startSampling(state: AppState, win: BrowserWindow): void {
  if (samplingTimer) clearInterval(samplingTimer);
  samplingTimer = setInterval(() => {
    if (!win.isDestroyed() && win.isVisible()) void sampleAndSend(state, win, false);
  }, 2000);
}

export async function showPanelWindow(state: AppState, initial: PanelState): Promise<void> {
  currentState = initial;
  lastDecision = null;
  const win = ensurePanelWindow(state);
  const ready = !win.webContents.isLoadingMainFrame();
  const present = async (): Promise<void> => {
    await sampleAndSend(state, win, true);
    win.webContents.send(CH.panelState, currentState);
    win.showInactive();
    startSampling(state, win);
  };
  if (ready) await present();
  else win.once('ready-to-show', () => void present());
}

export function updatePanelState(state: AppState, next: PanelState): void {
  currentState = next;
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.webContents.send(CH.panelState, next);
  }
}

export function hidePanelWindow(state: AppState): void {
  if (samplingTimer) clearInterval(samplingTimer);
  samplingTimer = null;
  if (panelWindow && !panelWindow.isDestroyed()) panelWindow.hide();
  void state;
}

export function registerPanelIpc(state: AppState): void {
  ipcMain.handle(CH.panelGetState, () => ({ state: currentState, color: lastColor }));

  ipcMain.on(CH.panelResize, (_event, height: number) => {
    if (!panelWindow || panelWindow.isDestroyed()) return;
    const display = screen.getDisplayMatching(panelWindow.getBounds());
    const maxHeight = Math.floor(display.workArea.height * 0.6);
    const nextHeight = Math.max(80, Math.min(Math.round(height), maxHeight));
    const position = positionForHeight(state, nextHeight);
    panelWindow.setBounds({ x: position.x, y: position.y, width: position.width, height: nextHeight });
  });

  ipcMain.on(CH.panelInteractive, (_event, interactive: boolean) => {
    if (!panelWindow || panelWindow.isDestroyed()) return;
    if (interactive) panelWindow.setIgnoreMouseEvents(false);
    else panelWindow.setIgnoreMouseEvents(true, { forward: true });
  });

  ipcMain.on(CH.panelCopy, () => {
    if (currentState?.answer) {
      writeClipboard(currentState.answer);
      currentState = { ...currentState, copied: true };
      panelWindow?.webContents.send(CH.panelState, currentState);
    }
  });

  ipcMain.on(CH.panelClose, () => hidePanelWindow(state));
  ipcMain.on(CH.panelOpenMain, () => state.windows.main?.show());
}
```

在 `src/main/index.ts` 中引入并调用：

```ts
import { hidePanelWindow, registerPanelIpc, showPanelWindow } from './windows/panel';
```

在 `registerInputIpc(state)` 附近加入：

```ts
    registerPanelIpc(state);
```

把 `input:send` 处理器替换为面板预览（Task 14 会接入真实问答）：

```ts
    ipcMain.handle('input:send', (_event, text: string) => {
      const hasImage = Boolean(state.pendingImage);
      hideInputWindow(state);
      void showPanelWindow(state, {
        messageId: 'preview',
        answer: 'B',
        analysis: `预览：已收到${hasImage ? '截图' : '文字'}${text ? `，补充要求「${text}」` : ''}。接入问答后这里显示真实答案。`,
        citations: [],
        phase: 'ok',
        copied: false
      });
    });
```

- [ ] **Step 7: 浮层渲染**

`src/renderer/panel.html`：

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <title>答案</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/panel.tsx"></script>
  </body>
</html>
```

`src/renderer/src/panel.tsx`：

```tsx
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { PanelColor } from '../../shared/ipc';
import type { PanelState } from '../../shared/types';
import './panel.css';

function PanelApp(): JSX.Element {
  const [state, setState] = useState<PanelState | null>(null);
  const [color, setColor] = useState<PanelColor>({
    color: 'white',
    strongOutline: false,
    backdropOpacity: 0
  });
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const offState = window.api.panel.onState((value) => setState(value as PanelState));
    const offColor = window.api.panel.onColor((value) => setColor(value as PanelColor));
    void window.api.panel.getState().then((snapshot) => {
      if (snapshot.state) setState(snapshot.state as PanelState);
      if (snapshot.color) setColor(snapshot.color as PanelColor);
    });
    return () => {
      offState();
      offColor();
    };
  }, []);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      window.api.panel.resize(element.scrollHeight + 8);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onMove = (event: MouseEvent): void => {
      const target = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
      window.api.panel.setInteractive(Boolean(target?.closest('[data-interactive]')));
    };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, []);

  if (!state) return <div ref={root} />;

  const foreground = color.color === 'white' ? '#ffffff' : '#111111';
  const outline =
    color.color === 'white'
      ? color.strongOutline
        ? '0 0 1px rgba(0,0,0,0.95), 0 0 3px rgba(0,0,0,0.85)'
        : '0 1px 2px rgba(0,0,0,0.9)'
      : color.strongOutline
        ? '0 0 1px rgba(255,255,255,0.95), 0 0 3px rgba(255,255,255,0.85)'
        : '0 1px 2px rgba(255,255,255,0.9)';
  const scrim =
    color.color === 'white'
      ? `rgba(0, 0, 0, ${color.backdropOpacity})`
      : `rgba(255, 255, 255, ${color.backdropOpacity})`;

  return (
    <div
      ref={root}
      className="panel"
      style={{ color: foreground, textShadow: outline, background: scrim }}
    >
      <div className="controls" data-interactive>
        <button data-interactive onClick={() => window.api.panel.copy()}>复制</button>
        <button data-interactive onClick={() => window.api.panel.openMain()}>主窗</button>
        <button data-interactive onClick={() => window.api.panel.close()}>×</button>
      </div>

      {state.answer ? <div className="answer">{state.answer}</div> : null}
      {!state.answer && state.phase === 'streaming' ? <div className="status">识别、检索、生成中…</div> : null}
      {state.analysis ? <div className="analysis">{state.analysis}</div> : null}

      {state.citations.length > 0 ? (
        <div className="citations">
          {state.citations.map((citation, index) => (
            <button
              key={`${citation.fileName}-${index}`}
              data-interactive
              className={citation.valid ? 'citation' : 'citation invalid'}
              onClick={() => window.api.panel.openMain()}
            >
              {citation.libraryName ? `${citation.libraryName}/` : ''}
              {citation.fileName}
              {citation.pages.length > 0 ? ` 第 ${citation.pages.join(', ')} 页` : ''}
            </button>
          ))}
        </div>
      ) : null}

      {state.retrievalFailed ? <div className="status">检索失败，本回答未使用资料</div> : null}
      {state.copied ? <div className="status">已复制</div> : null}
      {state.phase === 'error' ? <div className="status error">{state.error ?? '生成失败'}</div> : null}
      {state.phase === 'incomplete' ? <div className="status error">答案不完整，未写入剪贴板</div> : null}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<PanelApp />);
```

`src/renderer/src/panel.css`：

```css
* { box-sizing: border-box; }
html, body, #root { margin: 0; background: transparent; overflow: hidden; }
.panel {
  position: relative;
  padding: 10px 12px 12px;
  font: 15px/1.6 'Segoe UI', 'Microsoft YaHei UI', sans-serif;
  word-break: break-word;
  overflow: hidden;
}
.controls {
  position: absolute;
  top: 0;
  right: 0;
  display: flex;
  gap: 4px;
  opacity: 0;
  transition: opacity 0.15s ease;
  background: rgba(0, 0, 0, 0.35);
  padding: 2px 4px;
  border-radius: 4px;
}
.panel:hover .controls { opacity: 1; }
.controls button {
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: 12px 'Segoe UI', 'Microsoft YaHei UI', sans-serif;
  padding: 2px 4px;
}
.answer { font-size: 17px; font-weight: 600; white-space: pre-wrap; margin-bottom: 6px; }
.analysis { font-size: 13px; opacity: 0.92; white-space: pre-wrap; }
.citations { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.citation {
  border: 1px solid currentColor;
  background: transparent;
  color: inherit;
  border-radius: 4px;
  padding: 1px 6px;
  font: 12px 'Segoe UI', 'Microsoft YaHei UI', sans-serif;
  cursor: pointer;
  opacity: 0.85;
}
.citation.invalid { text-decoration: line-through; opacity: 0.5; }
.status { font-size: 12px; opacity: 0.75; margin-top: 6px; }
.status.error { opacity: 0.95; }
```

- [ ] **Step 8: 注册 panel 渲染入口**

修改 `electron.vite.config.ts` 的 renderer 输入，追加：

```ts
  panel: r('src/renderer/panel.html')
```

- [ ] **Step 9: 运行测试、类型检查、构建与手动验证**

Run: `npm test`
Expected: 全部通过。

Run: `npm run typecheck`
Expected: 无错误。

Run: `npm run build`
Expected: 生成 `out/renderer/panel.html`。

Run: `npm run dev`
Expected: `Alt+Q` 框选 → 输入条 → 回车；右下角出现透明浮层，背后页面内容可见；深色背景字变白、浅色背景字变黑；鼠标悬停右上角出现控件；在浮层上点击时底层页面仍能响应（穿透）。

- [ ] **Step 10: 提交（如允许）**

```bash
git add src/main/color/sampling.ts src/main/windows/panel.ts src/main/index.ts src/main/appState.ts src/shared src/preload src/renderer electron.vite.config.ts tests/unit/sampling.test.ts
git commit -m "feat: add transparent result panel with adaptive text color"
```

---

## Task 13: 主窗、资料库管理与设置

**Files:**
- Create: `src/main/ipc/mainHandlers.ts`
- Create: `src/renderer/src/main/App.tsx`
- Create: `src/renderer/src/main/Onboarding.tsx`
- Create: `src/renderer/src/main/Libraries.tsx`
- Create: `src/renderer/src/main/Settings.tsx`
- Create: `src/renderer/src/main.css`
- Modify: `src/main/db/catalog.ts`（增加 `getDocument`、`listAllDocuments`、`resetLibraryIndex`）
- Modify: `src/shared/ipc.ts`（main 通道与负载类型）
- Modify: `src/shared/api.ts`（main 命名空间）
- Modify: `src/preload/index.ts`
- Modify: `src/main/index.ts`
- Modify: `src/renderer/src/main-window.tsx`
- Test: `tests/unit/catalogReset.test.ts`

**Interfaces:**
- Consumes: `Db`、`SecretStore`、`AppState`、`AppConfig`、`BootstrapState`、`IngestManager`、`completeChat`、`embedTexts`、`extractQuestion`
- Produces:
  - `registerMainIpc(deps: MainIpcDeps): void`
  - `interface MainIpcDeps { state; secrets; configFile; dataRoot; applyHotkeys; notify }`
  - `getDocument(db, id): DocumentRecord | null`
  - `listAllDocuments(db): DocumentRecord[]`
  - `resetLibraryIndex(db, libraryId): void`
  - 渲染组件 `App`、`Onboarding`、`Libraries`、`Settings`

- [ ] **Step 1: 编写库索引重置失败测试**

`tests/unit/catalogReset.test.ts`：

```ts
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Db } from '../../src/main/db/database';
import {
  createDocument,
  createLibrary,
  insertChunks,
  insertVectors,
  listAllDocuments,
  resetLibraryIndex
} from '../../src/main/db/catalog';

let dir: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-reset-'));
  db = new Db(join(dir, 'r.db'), 4);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('resetLibraryIndex', () => {
  it('clears chunks and vectors for one library only', () => {
    const a = createLibrary(db, 'A');
    const b = createLibrary(db, 'B');
    const docA = createDocument(db, { libraryId: a.id, title: 'a.pdf', filePath: 'a', sha256: 'a', pageCount: 1 });
    const docB = createDocument(db, { libraryId: b.id, title: 'b.pdf', filePath: 'b', sha256: 'b', pageCount: 1 });
    const idsA = insertChunks(db, docA.id, [{ pageFrom: 1, pageTo: 1, seq: 0, text: 'a' }]);
    const idsB = insertChunks(db, docB.id, [{ pageFrom: 1, pageTo: 1, seq: 0, text: 'b' }]);
    insertVectors(db, idsA, [[1, 0, 0, 0]]);
    insertVectors(db, idsB, [[1, 0, 0, 0]]);

    resetLibraryIndex(db, a.id);

    expect(db.raw.prepare('SELECT COUNT(*) AS c FROM chunks').get()).toEqual({ c: 1 });
    expect(db.raw.prepare('SELECT COUNT(*) AS c FROM vec_chunks').get()).toEqual({ c: 1 });
    expect(listAllDocuments(db).find((doc) => doc.id === docA.id)?.status).toBe('pending');
    expect(listAllDocuments(db).find((doc) => doc.id === docB.id)?.status).toBe('pending');
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- tests/unit/catalogReset.test.ts`
Expected: FAIL，`resetLibraryIndex` 未导出。

- [ ] **Step 3: 扩展 catalog**

在 `src/main/db/catalog.ts` 末尾追加：

```ts
export function getDocument(db: Db, id: string): DocumentRecord | null {
  const row = db.raw.prepare('SELECT * FROM documents WHERE id = ?').get(id) as DocumentRow | undefined;
  return row ? toDocument(row) : null;
}

export function listAllDocuments(db: Db): DocumentRecord[] {
  const rows = db.raw.prepare('SELECT * FROM documents ORDER BY created_at ASC').all() as DocumentRow[];
  return rows.map(toDocument);
}

export function resetLibraryIndex(db: Db, libraryId: string): void {
  const tx = db.raw.transaction(() => {
    db.raw
      .prepare(
        'DELETE FROM vec_chunks WHERE rowid IN (SELECT c.id FROM chunks c JOIN documents d ON d.id = c.document_id WHERE d.library_id = ?)'
      )
      .run(libraryId);
    db.raw
      .prepare('DELETE FROM chunks WHERE document_id IN (SELECT id FROM documents WHERE library_id = ?)')
      .run(libraryId);
    db.raw
      .prepare("UPDATE documents SET status = 'pending', error = NULL WHERE library_id = ?")
      .run(libraryId);
  });
  tx();
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npm test -- tests/unit/catalogReset.test.ts`
Expected: `1 passed`。

- [ ] **Step 5: 扩展共享类型、IPC 与 preload**

在 `src/shared/ipc.ts` 中引入：

```ts
import type {
  AppConfig,
  ChatRecord,
  DocumentRecord,
  LibraryRecord,
  MessageRecord
} from './types';
```

在 `CH` 中增加：

```ts
  mainBootstrap: 'main:bootstrap',
  mainStateChanged: 'main:state-changed',
  mainProgress: 'main:progress',
  mainCreateLibrary: 'main:create-library',
  mainRenameLibrary: 'main:rename-library',
  mainDeleteLibrary: 'main:delete-library',
  mainImportFiles: 'main:import-files',
  mainRetryDocument: 'main:retry-document',
  mainReindexLibrary: 'main:reindex-library',
  mainSaveConfig: 'main:save-config',
  mainSaveApiKey: 'main:save-api-key',
  mainTestConnection: 'main:test-connection'
```

追加类型：

```ts
export interface BootstrapState {
  config: AppConfig;
  hasApiKey: boolean;
  libraries: LibraryRecord[];
  documentsByLibrary: Record<string, DocumentRecord[]>;
  chats: ChatRecord[];
  activeChatId: string | null;
}

export interface ProgressEvent {
  documentId: string;
  stage: string;
  done: number;
  total: number;
}

export interface ImportResult {
  imported: number;
  skipped: number;
  failed: number;
}

export interface ConnectionResult {
  ok: boolean;
  message: string;
}

export interface SaveConfigResult {
  failedHotkeys: string[];
  reindexed: boolean;
}

export interface SearchResult {
  messages: MessageRecord[];
}
```

在 `src/shared/api.ts` 的 `PreloadApi` 中增加：

```ts
  main: {
    bootstrap(): Promise<import('./ipc').BootstrapState>;
    createLibrary(name: string): Promise<import('./types').LibraryRecord>;
    renameLibrary(id: string, name: string): Promise<void>;
    deleteLibrary(id: string): Promise<void>;
    importFiles(libraryId: string): Promise<import('./ipc').ImportResult>;
    retryDocument(id: string): Promise<void>;
    reindexLibrary(id: string): Promise<void>;
    saveConfig(config: import('./types').AppConfig): Promise<import('./ipc').SaveConfigResult>;
    saveApiKey(key: string): Promise<void>;
    testConnection(role: 'chat' | 'vision' | 'embedding'): Promise<import('./ipc').ConnectionResult>;
    onStateChanged(callback: () => void): () => void;
    onProgress(callback: (event: import('./ipc').ProgressEvent) => void): () => void;
  };
```

在 preload 中增加：

```ts
  main: {
    bootstrap: () => ipcRenderer.invoke(CH.mainBootstrap),
    createLibrary: (name: string) => ipcRenderer.invoke(CH.mainCreateLibrary, name),
    renameLibrary: (id: string, name: string) => ipcRenderer.invoke(CH.mainRenameLibrary, { id, name }),
    deleteLibrary: (id: string) => ipcRenderer.invoke(CH.mainDeleteLibrary, id),
    importFiles: (libraryId: string) => ipcRenderer.invoke(CH.mainImportFiles, libraryId),
    retryDocument: (id: string) => ipcRenderer.invoke(CH.mainRetryDocument, id),
    reindexLibrary: (id: string) => ipcRenderer.invoke(CH.mainReindexLibrary, id),
    saveConfig: (config: unknown) => ipcRenderer.invoke(CH.mainSaveConfig, config),
    saveApiKey: (key: string) => ipcRenderer.invoke(CH.mainSaveApiKey, key),
    testConnection: (role: string) => ipcRenderer.invoke(CH.mainTestConnection, role),
    onStateChanged: (callback: () => void) => {
      const listener = (): void => callback();
      ipcRenderer.on(CH.mainStateChanged, listener);
      return () => ipcRenderer.off(CH.mainStateChanged, listener);
    },
    onProgress: (callback: (event: { documentId: string; stage: string; done: number; total: number }) => void) => {
      const listener = (_event: unknown, payload: { documentId: string; stage: string; done: number; total: number }): void =>
        callback(payload);
      ipcRenderer.on(CH.mainProgress, listener);
      return () => ipcRenderer.off(CH.mainProgress, listener);
    }
  }
```

- [ ] **Step 6: 实现主窗 IPC 处理器**

`src/main/ipc/mainHandlers.ts`：

```ts
import { dialog, ipcMain } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { AppConfig, ModelConfig } from '../../shared/types';
import type { BootstrapState, ConnectionResult, ImportResult, SaveConfigResult } from '../../shared/ipc';
import { CH } from '../../shared/ipc';
import type { AppState } from '../appState';
import type { SecretStore } from '../secrets';
import { loadConfig, saveConfig } from '../config';
import {
  countDocuments,
  createDocument,
  createLibrary,
  deleteLibrary,
  findDocumentByHash,
  listAllDocuments,
  listDocuments,
  listLibraries,
  renameLibrary,
  resetLibraryIndex,
  updateDocumentStatus
} from '../db/catalog';
import { listChats } from '../db/chats';
import { recreateVectorTable } from '../db/database';
import { LIMITS } from '../../shared/constants';
import { completeChat, embedTexts, extractQuestion } from '../api/openai';

const PIXEL_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

export interface MainIpcDeps {
  state: AppState;
  secrets: SecretStore;
  configFile: string;
  dataRoot: string;
  applyHotkeys: (config: AppConfig) => { failed: string[] };
  notify: () => void;
}

function requireDb(deps: MainIpcDeps) {
  if (!deps.state.db) throw new Error('database is not available');
  return deps.state.db;
}

function bootstrap(deps: MainIpcDeps): BootstrapState {
  const db = requireDb(deps);
  const libraries = listLibraries(db);
  const documentsByLibrary: Record<string, ReturnType<typeof listDocuments>> = {};
  for (const library of libraries) documentsByLibrary[library.id] = listDocuments(db, library.id);
  return {
    config: deps.state.config ?? loadConfig(deps.configFile),
    hasApiKey: Boolean(deps.secrets.load()),
    libraries,
    documentsByLibrary,
    chats: listChats(db),
    activeChatId: deps.state.activeChatId
  };
}

function validateModels(models: ModelConfig): void {
  if (!models.baseUrl.trim()) throw new Error('baseUrl 不能为空');
  if (!Number.isInteger(models.embeddingDim) || models.embeddingDim < 32 || models.embeddingDim > 8192) {
    throw new Error('embedding 维度必须是 32–8192 的整数');
  }
}

export function registerMainIpc(deps: MainIpcDeps): void {
  ipcMain.handle(CH.mainBootstrap, () => bootstrap(deps));

  ipcMain.handle(CH.mainCreateLibrary, (_event, name: string) => {
    const trimmed = String(name ?? '').trim();
    if (!trimmed) throw new Error('资料库名称不能为空');
    const library = createLibrary(requireDb(deps), trimmed);
    deps.notify();
    return library;
  });

  ipcMain.handle(CH.mainRenameLibrary, (_event, payload: { id: string; name: string }) => {
    const trimmed = String(payload.name ?? '').trim();
    if (!trimmed) throw new Error('资料库名称不能为空');
    renameLibrary(requireDb(deps), payload.id, trimmed);
    deps.notify();
  });

  ipcMain.handle(CH.mainDeleteLibrary, (_event, id: string) => {
    deleteLibrary(requireDb(deps), id);
    deps.notify();
  });

  ipcMain.handle(CH.mainImportFiles, async (_event, libraryId: string): Promise<ImportResult> => {
    const db = requireDb(deps);
    const picked = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });
    if (picked.canceled) return { imported: 0, skipped: 0, failed: 0 };

    let imported = 0;
    let skipped = 0;
    let failed = 0;

    for (const sourcePath of picked.filePaths) {
      try {
        if (!sourcePath.toLowerCase().endsWith('.pdf')) {
          skipped += 1;
          continue;
        }
        if (countDocuments(db, libraryId) >= LIMITS.FILES_PER_LIBRARY) {
          skipped += 1;
          continue;
        }
        const buffer = readFileSync(sourcePath);
        const sha256 = createHash('sha256').update(buffer).digest('hex');
        if (findDocumentByHash(db, libraryId, sha256)) {
          skipped += 1;
          continue;
        }
        const directory = join(deps.dataRoot, 'libraries', libraryId);
        mkdirSync(directory, { recursive: true });
        const filePath = join(directory, `${randomUUID()}.pdf`);
        writeFileSync(filePath, buffer);

        const document = createDocument(db, {
          libraryId,
          title: basename(sourcePath),
          filePath,
          sha256,
          pageCount: null
        });
        updateDocumentStatus(db, document.id, 'processing');
        deps.state.ingestManager?.enqueue(document.id);
        imported += 1;
      } catch {
        failed += 1;
      }
    }

    deps.notify();
    return { imported, skipped, failed };
  });

  ipcMain.handle(CH.mainRetryDocument, (_event, id: string) => {
    const db = requireDb(deps);
    updateDocumentStatus(db, id, 'processing');
    deps.state.ingestManager?.enqueue(id);
    deps.notify();
  });

  ipcMain.handle(CH.mainReindexLibrary, (_event, id: string) => {
    const db = requireDb(deps);
    resetLibraryIndex(db, id);
    for (const document of listAllDocuments(db).filter((doc) => doc.libraryId === id)) {
      updateDocumentStatus(db, document.id, 'processing');
      deps.state.ingestManager?.enqueue(document.id);
    }
    deps.notify();
  });

  ipcMain.handle(CH.mainSaveConfig, (_event, config: AppConfig): SaveConfigResult => {
    validateModels(config.models);
    const previousDim = deps.state.config?.models.embeddingDim;
    saveConfig(deps.configFile, config);
    deps.state.config = config;
    const hotkeys = deps.applyHotkeys(config);

    let reindexed = false;
    if (deps.state.db && previousDim && previousDim !== config.models.embeddingDim) {
      recreateVectorTable(deps.state.db, config.models.embeddingDim);
      for (const document of listAllDocuments(deps.state.db)) {
        deps.state.ingestManager?.enqueue(document.id);
      }
      reindexed = true;
    }

    deps.notify();
    return { failedHotkeys: hotkeys.failed, reindexed };
  });

  ipcMain.handle(CH.mainSaveApiKey, (_event, key: string) => {
    const trimmed = String(key ?? '').trim();
    if (!trimmed) throw new Error('API Key 不能为空');
    deps.secrets.save(trimmed);
    deps.notify();
  });

  ipcMain.handle(
    CH.mainTestConnection,
    async (_event, role: 'chat' | 'vision' | 'embedding'): Promise<ConnectionResult> => {
      const config = deps.state.config;
      const apiKey = deps.secrets.load();
      if (!config) return { ok: false, message: '配置未加载' };
      if (!apiKey) return { ok: false, message: '请先保存 API Key' };
      const base = { baseUrl: config.models.baseUrl, apiKey };
      try {
        if (role === 'chat') {
          await completeChat({
            ...base,
            model: config.models.chatModel,
            messages: [{ role: 'user', content: '只回复 ok' }]
          });
        } else if (role === 'embedding') {
          await embedTexts({ ...base, model: config.models.embeddingModel, input: ['ping'] });
        } else {
          await extractQuestion({
            ...base,
            model: config.models.visionModel,
            imageDataUrl: PIXEL_PNG
          });
        }
        return { ok: true, message: '连接成功' };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    }
  );
}
```

- [ ] **Step 7: 接线主进程**

`src/main/index.ts` 增加导入：

```ts
import { IngestManager } from './rag/ingestManager';
import { spawnIngestWorker } from './rag/utilitySpawn';
import { persistIngestResult } from './rag/persist';
import { getDocument, listAllDocuments, resetProcessingToPending, updateDocumentStatus } from './db/catalog';
import { registerMainIpc } from './ipc/mainHandlers';
import { CH } from '../shared/ipc';
import type { AppConfig } from '../shared/types';
import type { SecretStore } from './secrets';
import { join } from 'node:path';
```

把 `secrets` 提升为模块变量并在 ready 中赋值：

```ts
let secrets: SecretStore | null = null;
```

在 `app.whenReady()` 中，数据库初始化之后创建入库管理器与 IPC：

```ts
    if (state.db) {
      resetProcessingToPending(state.db);
      const manager = new IngestManager({
        workerPath: join(__dirname, 'ingestWorker.js'),
        spawn: spawnIngestWorker,
        getDocument: (id) => (state.db ? getDocument(state.db, id) : null),
        getModels: () => state.config?.models ?? { baseUrl: '', chatModel: '', visionModel: '', embeddingModel: '', embeddingDim: 1024 },
        getApiKey: () => secrets?.load() ?? '',
        onProgress: (documentId, stage, done, total) =>
          state.windows.main?.webContents.send(CH.mainProgress, { documentId, stage, done, total }),
        onResult: (documentId, result) => {
          try {
            if (state.db) persistIngestResult(state.db, documentId, result);
          } catch (error) {
            if (state.db) updateDocumentStatus(state.db, documentId, 'failed', String(error));
          }
          state.windows.main?.webContents.send(CH.mainStateChanged);
        },
        onError: (documentId, message) => {
          try {
            if (state.db) updateDocumentStatus(state.db, documentId, 'failed', message);
          } catch {
            // Never throw from manager callbacks: a throw would stall the ingest queue.
          }
          state.windows.main?.webContents.send(CH.mainStateChanged);
        }
      });
      state.ingestManager = manager;
      for (const document of listAllDocuments(state.db)) {
        if (document.status === 'pending') manager.enqueue(document.id);
      }
    }

```

注意：`hotkeys` 必须移动到 `registerMainIpc` 之前创建，且 `registerMainIpc` 只能调用一次。`app.whenReady()` 内的最终顺序应是：

```ts
    const hotkeys = new HotkeyManager({
      register: (accelerator, callback) => globalShortcut.register(accelerator, callback),
      unregisterAll: () => globalShortcut.unregisterAll()
    });
    const applyHotkeys = (next: AppConfig): { failed: string[] } =>
      hotkeys.apply(next.hotkeys, {
        capture: () => void startCapture(),
        input: () => showInputWindow(state)
      });

    registerMainIpc({
      state,
      secrets: secrets as SecretStore,
      configFile,
      dataRoot: app.getPath('userData'),
      applyHotkeys,
      notify: () => state.windows.main?.webContents.send(CH.mainStateChanged)
    });

    hotkeys.apply(config.hotkeys, {
      capture: () => void startCapture(),
      input: () => showInputWindow(state)
    });
```

删除原来位于 `mainWindow` 创建之后的 `const hotkeys = ...` 与 `hotkeys.apply(...)` 代码块，避免重复注册。

- [ ] **Step 8: 主窗渲染**

`src/renderer/src/main-window.tsx`：

```tsx
import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './main/App';
import './main.css';

createRoot(document.getElementById('root')!).render(<App />);
```

`src/renderer/src/main/App.tsx`：

```tsx
import React, { useCallback, useEffect, useState } from 'react';
import type { BootstrapState } from '../../../shared/ipc';
import { Onboarding } from './Onboarding';
import { Libraries } from './Libraries';
import { Settings } from './Settings';

type Tab = 'libraries' | 'settings';

export function App(): JSX.Element {
  const [boot, setBoot] = useState<BootstrapState | null>(null);
  const [tab, setTab] = useState<Tab>('libraries');
  const [onboarding, setOnboarding] = useState<boolean | null>(null);

  const refresh = useCallback(async () => {
    setBoot(await window.api.main.bootstrap());
  }, []);

  useEffect(() => {
    void refresh();
    const off = window.api.main.onStateChanged(() => void refresh());
    return off;
  }, [refresh]);

  useEffect(() => {
    if (!boot || onboarding !== null) return;
    setOnboarding(
      !boot.hasApiKey ||
        !boot.config.models.chatModel ||
        !boot.config.models.visionModel ||
        !boot.config.models.embeddingModel
    );
  }, [boot, onboarding]);

  if (!boot) return <main className="loading">加载中…</main>;
  if (onboarding === null) return <main className="loading">加载中…</main>;
  if (onboarding) {
    return (
      <Onboarding
        boot={boot}
        onDone={async () => {
          setOnboarding(false);
          await refresh();
        }}
      />
    );
  }

  return (
    <main className="app">
      <nav className="tabs">
        <button className={tab === 'libraries' ? 'active' : ''} onClick={() => setTab('libraries')}>
          资料库
        </button>
        <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>
          设置
        </button>
      </nav>
      <section className="content">
        {tab === 'libraries' ? <Libraries boot={boot} refresh={refresh} /> : <Settings boot={boot} refresh={refresh} />}
      </section>
    </main>
  );
}
```

`src/renderer/src/main/Onboarding.tsx`：

```tsx
import React, { useState } from 'react';
import type { BootstrapState } from '../../../shared/ipc';

export function Onboarding({
  boot,
  onDone
}: {
  boot: BootstrapState;
  onDone: () => Promise<void>;
}): JSX.Element {
  const [step, setStep] = useState<1 | 2>(1);
  const [baseUrl, setBaseUrl] = useState(boot.config.models.baseUrl);
  const [apiKey, setApiKey] = useState('');
  const [chatModel, setChatModel] = useState(boot.config.models.chatModel);
  const [visionModel, setVisionModel] = useState(boot.config.models.visionModel);
  const [embeddingModel, setEmbeddingModel] = useState(boot.config.models.embeddingModel);
  const [embeddingDim, setEmbeddingDim] = useState(String(boot.config.models.embeddingDim));
  const [libraryName, setLibraryName] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const canSave = Boolean(baseUrl.trim() && apiKey.trim() && chatModel.trim() && visionModel.trim() && embeddingModel.trim());

  const saveApi = async (): Promise<void> => {
    setBusy(true);
    setMessage('');
    try {
      await window.api.main.saveApiKey(apiKey.trim());
      await window.api.main.saveConfig({
        ...boot.config,
        models: {
          baseUrl: baseUrl.trim(),
          chatModel: chatModel.trim(),
          visionModel: visionModel.trim(),
          embeddingModel: embeddingModel.trim(),
          embeddingDim: Number(embeddingDim)
        }
      });
      setStep(2);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const createLibrary = async (): Promise<void> => {
    if (!libraryName.trim()) return;
    await window.api.main.createLibrary(libraryName.trim());
    setLibraryName('');
    setMessage('资料库已创建');
  };

  const finish = async (): Promise<void> => {
    await onDone();
  };

  return (
    <main className="onboarding">
      <h1>开始使用</h1>
      <p className="muted">第 {step} 步 / 共 2 步</p>

      {step === 1 ? (
        <section className="card">
          <h2>模型接口</h2>
          <label>Base URL<input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} /></label>
          <label>API Key<input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder="只保存在本机" /></label>
          <label>聊天模型<input value={chatModel} onChange={(event) => setChatModel(event.target.value)} placeholder="例如 gpt-4o" /></label>
          <label>视觉模型<input value={visionModel} onChange={(event) => setVisionModel(event.target.value)} placeholder="可填与聊天模型相同" /></label>
          <label>Embedding 模型<input value={embeddingModel} onChange={(event) => setEmbeddingModel(event.target.value)} placeholder="例如 text-embedding-3-small" /></label>
          <label>Embedding 维度<input value={embeddingDim} onChange={(event) => setEmbeddingDim(event.target.value)} /></label>
          <button disabled={!canSave || busy} onClick={() => void saveApi()}>
            {busy ? '保存中…' : '保存并继续'}
          </button>
          {message ? <p className="error">{message}</p> : null}
        </section>
      ) : (
        <section className="card">
          <h2>创建第一个资料库</h2>
          <p className="muted">每库最多 {50} 个 PDF；新聊天至少挂载一个资料库。</p>
          <label>资料库名称<input value={libraryName} onChange={(event) => setLibraryName(event.target.value)} placeholder="例如 高数上册" /></label>
          <div className="row">
            <button disabled={!libraryName.trim()} onClick={() => void createLibrary()}>创建</button>
            <button className="secondary" onClick={() => void finish()}>完成</button>
          </div>
          {message ? <p className="muted">{message}</p> : null}
        </section>
      )}
    </main>
  );
}
```

`src/renderer/src/main/Libraries.tsx`：

```tsx
import React, { useEffect, useState } from 'react';
import type { BootstrapState, ProgressEvent } from '../../../shared/ipc';

const STATUS: Record<string, string> = {
  pending: '待处理',
  processing: '处理中',
  ready: '就绪',
  failed: '失败'
};

export function Libraries({
  boot,
  refresh
}: {
  boot: BootstrapState;
  refresh: () => Promise<void>;
}): JSX.Element {
  const [selected, setSelected] = useState<string | null>(boot.libraries[0]?.id ?? null);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [progress, setProgress] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');

  useEffect(() => {
    const off = window.api.main.onProgress((event: ProgressEvent) => {
      setProgress((prev) => ({
        ...prev,
        [event.documentId]: `${event.stage} ${event.done}/${event.total}`
      }));
    });
    return off;
  }, []);

  const current = boot.libraries.find((library) => library.id === selected) ?? boot.libraries[0];
  const documents = current ? boot.documentsByLibrary[current.id] ?? [] : [];

  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setMessage('');
    try {
      await action();
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="libraries">
      <aside className="library-list">
        <div className="row">
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="新资料库名称" />
          <button
            disabled={!name.trim()}
            onClick={() =>
              void run(async () => {
                const library = await window.api.main.createLibrary(name.trim());
                setName('');
                setSelected(library.id);
              })
            }
          >
            新建
          </button>
        </div>

        {boot.libraries.map((library) => (
          <div key={library.id} className={`library-item ${current?.id === library.id ? 'active' : ''}`}>
            {editing === library.id ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    await window.api.main.renameLibrary(library.id, editingName);
                    setEditing(null);
                  });
                }}
              >
                <input value={editingName} onChange={(event) => setEditingName(event.target.value)} autoFocus />
                <button type="submit">保存</button>
              </form>
            ) : (
              <button className="library-name" onClick={() => setSelected(library.id)}>
                {library.name}
                <span className="muted">{(boot.documentsByLibrary[library.id] ?? []).length}/50</span>
              </button>
            )}
            <div className="row small">
              <button
                className="link"
                onClick={() => {
                  setEditing(library.id);
                  setEditingName(library.name);
                }}
              >
                重命名
              </button>
              <button
                className="link danger"
                onClick={() => {
                  if (window.confirm(`删除资料库「${library.name}」及其全部索引？`)) {
                    void run(async () => {
                      await window.api.main.deleteLibrary(library.id);
                      if (selected === library.id) setSelected(null);
                    });
                  }
                }}
              >
                删除
              </button>
            </div>
          </div>
        ))}
      </aside>

      <section className="library-detail">
        {current ? (
          <>
            <header className="row space">
              <h2>{current.name}</h2>
              <div className="row">
                <button
                  onClick={() =>
                    void run(async () => {
                      const result = await window.api.main.importFiles(current.id);
                      setMessage(`导入 ${result.imported}，跳过 ${result.skipped}，失败 ${result.failed}`);
                    })
                  }
                >
                  导入 PDF
                </button>
                <button
                  className="secondary"
                  onClick={() =>
                    void run(async () => {
                      await window.api.main.reindexLibrary(current.id);
                      setMessage('已重新排队索引');
                    })
                  }
                >
                  重新索引
                </button>
              </div>
            </header>

            {message ? <p className="muted">{message}</p> : null}

            <table className="documents">
              <thead>
                <tr>
                  <th>文件</th>
                  <th>状态</th>
                  <th>进度</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {documents.map((document) => (
                  <tr key={document.id}>
                    <td title={document.error ?? ''}>{document.title}</td>
                    <td>{STATUS[document.status] ?? document.status}</td>
                    <td>{progress[document.id] ?? document.error ?? ''}</td>
                    <td>
                      {document.status === 'failed' ? (
                        <button
                          className="link"
                          onClick={() => void run(() => window.api.main.retryDocument(document.id))}
                        >
                          重试
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {documents.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="muted">还没有文件，点击「导入 PDF」。</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </>
        ) : (
          <p className="muted">先创建一个资料库。</p>
        )}
      </section>
    </div>
  );
}
```

`src/renderer/src/main/Settings.tsx`：

```tsx
import React, { useState } from 'react';
import type { BootstrapState } from '../../../shared/ipc';
import type { AppConfig } from '../../../shared/types';

export function Settings({
  boot,
  refresh
}: {
  boot: BootstrapState;
  refresh: () => Promise<void>;
}): JSX.Element {
  const [draft, setDraft] = useState<AppConfig>(boot.config);
  const [apiKey, setApiKey] = useState('');
  const [message, setMessage] = useState('');
  const [tests, setTests] = useState<Record<string, string>>({});

  const save = async (): Promise<void> => {
    setMessage('');
    try {
      if (apiKey.trim()) await window.api.main.saveApiKey(apiKey.trim());
      const result = await window.api.main.saveConfig(draft);
      setApiKey('');
      setMessage(
        result.reindexed
          ? '已保存。embedding 维度变化，索引已重建并重新排队。'
          : result.failedHotkeys.length > 0
            ? `已保存，但热键注册失败：${result.failedHotkeys.join(', ')}`
            : '已保存'
      );
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const test = async (role: 'chat' | 'vision' | 'embedding'): Promise<void> => {
    const result = await window.api.main.testConnection(role);
    setTests((prev) => ({ ...prev, [role]: `${result.ok ? '✓' : '✗'} ${result.message}` }));
  };

  return (
    <div className="settings">
      <section className="card">
        <h2>模型接口</h2>
        <label>Base URL<input value={draft.models.baseUrl} onChange={(event) => setDraft({ ...draft, models: { ...draft.models, baseUrl: event.target.value } })} /></label>
        <label>API Key<input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={boot.hasApiKey ? '已保存，留空不修改' : '未保存'} /></label>
        {(['chat', 'vision', 'embedding'] as const).map((role) => {
          const key = role === 'chat' ? 'chatModel' : role === 'vision' ? 'visionModel' : 'embeddingModel';
          return (
            <div key={role} className="row">
              <label className="grow">
                {role === 'chat' ? '聊天模型' : role === 'vision' ? '视觉模型' : 'Embedding 模型'}
                <input value={draft.models[key]} onChange={(event) => setDraft({ ...draft, models: { ...draft.models, [key]: event.target.value } })} />
              </label>
              <button className="secondary" onClick={() => void test(role)}>测试</button>
              {tests[role] ? <span className="muted">{tests[role]}</span> : null}
            </div>
          );
        })}
        <label>Embedding 维度<input value={draft.models.embeddingDim} onChange={(event) => setDraft({ ...draft, models: { ...draft.models, embeddingDim: Number(event.target.value) } })} /></label>
      </section>

      <section className="card">
        <h2>外观</h2>
        <label>字色
          <select value={draft.appearance.textColorMode} onChange={(event) => setDraft({ ...draft, appearance: { ...draft.appearance, textColorMode: event.target.value as AppConfig['appearance']['textColorMode'] } })}>
            <option value="auto">自动（按背景明暗）</option>
            <option value="white">强制白字</option>
            <option value="black">强制黑字</option>
          </select>
        </label>
        <label>底衬透明度：{Math.round(draft.appearance.backdropOpacity * 100)}%
          <input type="range" min={0} max={0.3} step={0.01} value={draft.appearance.backdropOpacity} onChange={(event) => setDraft({ ...draft, appearance: { ...draft.appearance, backdropOpacity: Number(event.target.value) } })} />
        </label>
        <label>浮层最大宽度<input value={draft.appearance.panelMaxWidth} onChange={(event) => setDraft({ ...draft, appearance: { ...draft.appearance, panelMaxWidth: Number(event.target.value) } })} /></label>
      </section>

      <section className="card">
        <h2>快捷键</h2>
        <label>框选截图<input value={draft.hotkeys.capture} onChange={(event) => setDraft({ ...draft, hotkeys: { ...draft.hotkeys, capture: event.target.value } })} /></label>
        <label>打开输入条<input value={draft.hotkeys.input} onChange={(event) => setDraft({ ...draft, hotkeys: { ...draft.hotkeys, input: event.target.value } })} /></label>
        <p className="muted">格式示例：Alt+Q、Ctrl+Shift+A；冲突时会提示注册失败。</p>
      </section>

      <button onClick={() => void save()}>保存设置</button>
      {message ? <p className="muted">{message}</p> : null}
    </div>
  );
}
```

`src/renderer/src/main.css`：

```css
:root { color-scheme: light; font-family: 'Segoe UI', 'Microsoft YaHei UI', sans-serif; }
* { box-sizing: border-box; }
body { margin: 0; background: #f5f5f3; color: #1a1a1a; }
button { cursor: pointer; padding: 6px 12px; border: 1px solid #1a1a1a; border-radius: 6px; background: #1a1a1a; color: #fff; font: 13px 'Segoe UI', 'Microsoft YaHei UI', sans-serif; }
button:disabled { opacity: 0.4; cursor: default; }
button.secondary { background: transparent; color: #1a1a1a; }
button.link { background: transparent; border: none; color: #1a1a1a; padding: 0; text-decoration: underline; font-size: 12px; }
button.link.danger { color: #a11; }
input, select, textarea, button { font: inherit; }
input, select { padding: 6px 8px; border: 1px solid #c8c8c4; border-radius: 6px; background: #fff; }
label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; margin-bottom: 10px; }
.app { display: flex; flex-direction: column; height: 100vh; }
.tabs { display: flex; gap: 8px; padding: 12px 16px 0; border-bottom: 1px solid #ddd; }
.tabs button { background: transparent; color: #666; border: none; border-bottom: 2px solid transparent; border-radius: 0; padding: 8px 4px; }
.tabs button.active { color: #111; border-bottom-color: #111; }
.content { flex: 1; padding: 16px; overflow: auto; }
.loading, .onboarding { padding: 32px; }
.onboarding { max-width: 620px; }
.card { background: #fff; border: 1px solid #e2e2de; border-radius: 10px; padding: 16px; margin-bottom: 16px; }
h1 { font-size: 22px; margin: 0 0 4px; }
h2 { font-size: 16px; margin: 0 0 12px; }
.muted { color: #777; font-size: 13px; }
.error { color: #a11; font-size: 13px; }
.row { display: flex; gap: 8px; align-items: center; }
.row.space { justify-content: space-between; }
.row.small { gap: 6px; margin-top: 2px; }
.grow { flex: 1; }
.libraries { display: grid; grid-template-columns: 260px 1fr; gap: 16px; }
.library-list { display: flex; flex-direction: column; gap: 6px; }
.library-item { background: #fff; border: 1px solid #e2e2de; border-radius: 8px; padding: 8px; }
.library-item.active { border-color: #111; }
.library-name { display: flex; justify-content: space-between; width: 100%; background: transparent; color: #111; border: none; padding: 2px 0; font-size: 14px; text-align: left; }
.library-detail { background: #fff; border: 1px solid #e2e2de; border-radius: 8px; padding: 16px; }
.documents { width: 100%; border-collapse: collapse; font-size: 13px; }
.documents th, .documents td { text-align: left; padding: 8px 6px; border-bottom: 1px solid #eee; }
.settings { max-width: 720px; }
```

- [ ] **Step 9: 运行类型检查、测试、构建与手动验证**

Run: `npm run typecheck`
Expected: 无错误。

Run: `npm test`
Expected: 全部通过。

Run: `npm run build`
Expected: 构建成功。

Run: `npm run dev`
Expected: 首次启动进入两步向导；保存接口后创建资料库；资料库页可导入 PDF，状态从处理中变为就绪；设置页可保存外观与快捷键。

- [ ] **Step 10: 提交（如允许）**

```bash
git add src/main/ipc src/main/index.ts src/main/db/catalog.ts src/shared src/preload src/renderer tests/unit/catalogReset.test.ts
git commit -m "feat: add main window onboarding, library management and settings"
```

---

## Task 14: 聊天、历史与完整提问链路

**Files:**
- Create: `src/renderer/src/main/Chat.tsx`
- Create: `src/renderer/src/main/History.tsx`
- Modify: `src/renderer/src/main/App.tsx`
- Modify: `src/main/ipc/mainHandlers.ts`
- Modify: `src/main/index.ts`
- Modify: `src/shared/ipc.ts`
- Modify: `src/shared/api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/src/main.css`

**Interfaces:**
- Consumes: `askQuestion`、`OrchestratorDeps`、`streamChatWithRetry`、`embedTexts`、`extractQuestion`、`writeClipboard`、`showPanelWindow`、`updatePanelState`、`insertMessage` 等
- Produces:
  - `main.createChat(libraryIds)`、`main.selectChat(chatId)`、`main.getMessages(chatId)`、`main.searchMessages(query)`、`main.copyText(text)`、`main.onMessageUpdated(cb)`
  - `Chat`、`History` 组件
  - 完整链路：热键 → 框选 → 输入条 → 识题 → 检索 → 生成 → 剪贴板 → 浮层 → 历史

- [ ] **Step 1: 扩展 IPC、preload 与处理器**

在 `src/shared/ipc.ts` 的 `CH` 中增加：

```ts
  mainCreateChat: 'main:create-chat',
  mainSelectChat: 'main:select-chat',
  mainGetMessages: 'main:get-messages',
  mainSearchMessages: 'main:search-messages',
  mainCopyText: 'main:copy-text',
  mainMessageUpdated: 'main:message-updated'
```

追加类型：

```ts
export interface MessageUpdated {
  chatId: string;
}
```

在 `src/shared/api.ts` 的 `main` 命名空间中增加：

```ts
    createChat(libraryIds: string[]): Promise<import('./types').ChatRecord>;
    selectChat(chatId: string): Promise<void>;
    getMessages(chatId: string): Promise<import('./types').MessageRecord[]>;
    searchMessages(query: string): Promise<import('./types').MessageRecord[]>;
    copyText(text: string): Promise<void>;
    onMessageUpdated(callback: (payload: import('./ipc').MessageUpdated) => void): () => void;
```

在 preload 的 `main` 中增加：

```ts
    createChat: (libraryIds: string[]) => ipcRenderer.invoke(CH.mainCreateChat, libraryIds),
    selectChat: (chatId: string) => ipcRenderer.invoke(CH.mainSelectChat, chatId),
    getMessages: (chatId: string) => ipcRenderer.invoke(CH.mainGetMessages, chatId),
    searchMessages: (query: string) => ipcRenderer.invoke(CH.mainSearchMessages, query),
    copyText: (text: string) => ipcRenderer.invoke(CH.mainCopyText, text),
    onMessageUpdated: (callback: (payload: { chatId: string }) => void) => {
      const listener = (_event: unknown, payload: { chatId: string }): void => callback(payload);
      ipcRenderer.on(CH.mainMessageUpdated, listener);
      return () => ipcRenderer.off(CH.mainMessageUpdated, listener);
    }
```

在 `src/main/ipc/mainHandlers.ts` 中增加导入：

```ts
import { clipboard } from 'electron';
import { createChat } from '../db/chats';
import { listMessages, searchMessages } from '../db/messages';
```

在 `registerMainIpc` 内追加处理器：

```ts
  ipcMain.handle(CH.mainCreateChat, (_event, libraryIds: string[]) => {
    const db = requireDb(deps);
    const existing = new Set(listLibraries(db).map((library) => library.id));
    const valid = (libraryIds ?? []).filter((id) => existing.has(id));
    if (valid.length === 0) throw new Error('至少选择一个资料库');
    const chat = createChat(db, valid);
    deps.state.activeChatId = chat.id;
    deps.notify();
    return chat;
  });

  ipcMain.handle(CH.mainSelectChat, (_event, chatId: string) => {
    deps.state.activeChatId = chatId;
    deps.notify();
  });

  ipcMain.handle(CH.mainGetMessages, (_event, chatId: string) => listMessages(requireDb(deps), chatId));

  ipcMain.handle(CH.mainSearchMessages, (_event, query: string) => {
    const trimmed = String(query ?? '').trim();
    if (trimmed.length < 3) return [];
    return searchMessages(requireDb(deps), trimmed);
  });

  ipcMain.handle(CH.mainCopyText, (_event, text: string) => {
    clipboard.writeText(String(text ?? ''));
  });
```

- [ ] **Step 2: 重写主进程的输入发送链路**

在 `src/main/index.ts` 中增加以下导入，并把 `protocol`、`net` 合并进现有的 `electron` 导入行（不要重复声明 `import ... from 'electron'`）：

```ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { askQuestion, type OrchestratorDeps } from './answer/orchestrator';
import { updatePanelState } from './windows/panel';
import { streamChatWithRetry, embedTexts, extractQuestion } from './api/openai';
import { writeClipboard } from './answer/clipboard';
import type { PanelState } from '../shared/types';
```

在模块顶部、`app.whenReady()` 之前注册协议：

```ts
protocol.registerSchemesAsPrivileged([
  { scheme: 'app-image', privileges: { standard: true, secure: true, supportFetchAPI: true } }
]);
```

在 `app.whenReady()` 中注册协议处理：

```ts
    protocol.handle('app-image', (request) => {
      const url = new URL(request.url);
      const filePath = decodeURIComponent(url.pathname.slice(1));
      if (!filePath.startsWith(app.getPath('userData'))) {
        return new Response('forbidden', { status: 403 });
      }
      return net.fetch(pathToFileURL(filePath).toString());
    });
```

把 `input:send` 处理器替换为完整链路：

```ts
    ipcMain.handle('input:send', async (_event, text: string) => {
      const image = state.pendingImage;
      hideInputWindow(state);

      if (!state.activeChatId) {
        state.windows.main?.show();
        await showPanelWindow(state, {
          messageId: 'no-chat',
          answer: '',
          analysis: '',
          citations: [],
          phase: 'error',
          copied: false,
          error: '请先在主窗新建聊天并选择资料库'
        });
        return;
      }

      const activeChatId = state.activeChatId;
      let imagePath: string | null = null;
      if (image) {
        const directory = join(app.getPath('userData'), 'images');
        mkdirSync(directory, { recursive: true });
        imagePath = join(directory, `${randomUUID()}.png`);
        writeFileSync(imagePath, image.png);
      }

      const messageId = randomUUID();
      let panel: PanelState = {
        messageId,
        answer: '',
        analysis: '',
        citations: [],
        phase: 'streaming',
        copied: false
      };
      const patch = (next: Partial<PanelState>): void => {
        panel = { ...panel, ...next };
        updatePanelState(state, panel);
      };

      await showPanelWindow(state, panel);

      const buildDeps = (): OrchestratorDeps => {
        if (!state.db || !state.config || !secrets) throw new Error('应用尚未初始化完成');
        return {
          db: state.db,
          getModels: () => state.config!.models,
          getApiKey: () => secrets!.load() ?? '',
          streamChat: (options) => streamChatWithRetry(options, 1),
          embedTexts,
          extractQuestion,
          writeClipboard
        };
      };

      try {
        await askQuestion(
          buildDeps(),
          {
            chatId: activeChatId,
            messageId,
            note: text,
            imageDataUrl: image?.dataUrl,
            imagePath
          },
          (event) => {
            if (event.type === 'answer') {
              patch({ answer: event.answer, copied: true });
            } else if (event.type === 'analysis') {
              patch({ analysis: event.analysis });
            } else if (event.type === 'citations') {
              patch({ citations: event.citations });
            } else if (event.type === 'error') {
              patch({ phase: 'error', error: event.message });
            } else if (event.type === 'done') {
              patch({
                answer: event.result.answer ?? panel.answer,
                analysis: event.result.analysis,
                citations: event.result.citations,
                phase: event.result.status === 'ok' ? 'ok' : event.result.status,
                retrievalFailed: event.result.retrievalFailed
              });
            }
          }
        );
      } catch (error) {
        patch({ phase: 'error', error: error instanceof Error ? error.message : String(error) });
      } finally {
        state.windows.main?.webContents.send(CH.mainMessageUpdated, { chatId: activeChatId });
        state.windows.main?.webContents.send(CH.mainStateChanged);
      }
    });
```

- [ ] **Step 3: 实现聊天页**

`src/renderer/src/main/Chat.tsx`：

```tsx
import React, { useEffect, useState } from 'react';
import type { BootstrapState } from '../../../shared/ipc';
import type { MessageRecord } from '../../../shared/types';

function imageUrl(path: string): string {
  return `app-image:///${encodeURI(path.replace(/\\/g, '/')).replace(/#/g, '%23')}`;
}

export function Chat({
  boot,
  refresh
}: {
  boot: BootstrapState;
  refresh: () => Promise<void>;
}): JSX.Element {
  const [chatId, setChatId] = useState<string | null>(boot.activeChatId);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState<string[]>(boot.libraries[0] ? [boot.libraries[0].id] : []);
  const [error, setError] = useState('');

  const load = async (id: string): Promise<void> => {
    await window.api.main.selectChat(id);
    setChatId(id);
    setMessages(await window.api.main.getMessages(id));
  };

  useEffect(() => {
    if (chatId) void load(chatId);
  }, [chatId]);

  useEffect(() => {
    const off = window.api.main.onMessageUpdated((payload) => {
      if (payload.chatId === chatId) void window.api.main.getMessages(payload.chatId).then(setMessages);
    });
    return off;
  }, [chatId]);

  const create = async (): Promise<void> => {
    setError('');
    try {
      const chat = await window.api.main.createChat(selected);
      await refresh();
      setPicking(false);
      setMessages([]);
      setChatId(chat.id);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  };

  return (
    <div className="chat-page">
      <aside className="chat-list">
        <button onClick={() => setPicking(true)}>新建聊天</button>
        {boot.chats.map((chat) => (
          <button
            key={chat.id}
            className={`chat-item ${chatId === chat.id ? 'active' : ''}`}
            onClick={() => void load(chat.id)}
          >
            {chat.title ?? new Date(chat.createdAt).toLocaleString()}
          </button>
        ))}
        {boot.chats.length === 0 ? <p className="muted">还没有聊天。</p> : null}
      </aside>

      <section className="chat-detail">
        {picking ? (
          <div className="card">
            <h2>新建聊天</h2>
            <p className="muted">至少选择一个资料库，可多选。</p>
            {boot.libraries.map((library) => (
              <label key={library.id} className="check">
                <input
                  type="checkbox"
                  checked={selected.includes(library.id)}
                  onChange={(event) =>
                    setSelected((prev) =>
                      event.target.checked ? [...prev, library.id] : prev.filter((id) => id !== library.id)
                    )
                  }
                />
                {library.name}
              </label>
            ))}
            {boot.libraries.length === 0 ? <p className="error">还没有资料库，请先到资料库页创建并导入 PDF。</p> : null}
            <div className="row">
              <button disabled={selected.length === 0} onClick={() => void create()}>开始</button>
              <button className="secondary" onClick={() => setPicking(false)}>取消</button>
            </div>
            {error ? <p className="error">{error}</p> : null}
          </div>
        ) : chatId ? (
          <>
            <header className="row space">
              <h2>{boot.chats.find((chat) => chat.id === chatId)?.title ?? '当前聊天'}</h2>
              <span className="muted">用 Alt+Q 截图提问</span>
            </header>
            <div className="messages">
              {messages.map((message) =>
                message.role === 'user' ? (
                  <article key={message.id} className="message user">
                    {message.imagePath ? <img className="message-image" src={imageUrl(message.imagePath)} alt="截图" /> : null}
                    {message.text ? <p>{message.text}</p> : null}
                  </article>
                ) : (
                  <article key={message.id} className="message assistant">
                    <pre className="answer">{message.answer ?? '（无答案）'}</pre>
                    {message.analysis ? <p className="analysis">{message.analysis}</p> : null}
                    {message.citations && message.citations.length > 0 ? (
                      <div className="citations">
                        {message.citations
                          .filter((citation) => citation.valid)
                          .map((citation, index) => (
                            <span key={index} className="citation">
                              {citation.libraryName ? `${citation.libraryName}/` : ''}
                              {citation.fileName} 第 {citation.pages.join(', ')} 页
                            </span>
                          ))}
                      </div>
                    ) : null}
                    <div className="row">
                      <button
                        className="link"
                        onClick={() => message.answer && void window.api.main.copyText(message.answer)}
                      >
                        复制答案
                      </button>
                      <span className="muted">{message.status === 'ok' ? '' : message.status}</span>
                    </div>
                  </article>
                )
              )}
              {messages.length === 0 ? <p className="muted">这个聊天还没有消息。</p> : null}
            </div>
          </>
        ) : (
          <p className="muted">选择左侧聊天，或点击「新建聊天」。</p>
        )}
      </section>
    </div>
  );
}
```

- [ ] **Step 4: 实现历史页**

`src/renderer/src/main/History.tsx`：

```tsx
import React, { useState } from 'react';
import type { MessageRecord } from '../../../shared/types';

export function History(): JSX.Element {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MessageRecord[]>([]);
  const [message, setMessage] = useState('');

  const search = async (): Promise<void> => {
    const trimmed = query.trim();
    if (trimmed.length < 3) {
      setResults([]);
      setMessage('至少输入 3 个字符');
      return;
    }
    setMessage('');
    setResults(await window.api.main.searchMessages(trimmed));
  };

  return (
    <div className="history">
      <div className="row">
        <input
          className="grow"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void search();
          }}
          placeholder="搜索题目或答案（至少 3 个字符）"
        />
        <button onClick={() => void search()}>搜索</button>
      </div>
      {message ? <p className="muted">{message}</p> : null}
      <div className="history-results">
        {results.map((item) => (
          <article key={item.id} className="card">
            <div className="row space">
              <span className="muted">{new Date(item.createdAt).toLocaleString()}</span>
              <button
                className="link"
                onClick={() => item.answer && void window.api.main.copyText(item.answer)}
              >
                复制答案
              </button>
            </div>
            <pre className="answer">{item.answer ?? item.text ?? ''}</pre>
            {item.analysis ? <p className="analysis">{item.analysis}</p> : null}
          </article>
        ))}
        {results.length === 0 && !message ? <p className="muted">输入关键词后回车。</p> : null}
      </div>
    </div>
  );
}
```

- [ ] **Step 5: 更新主窗标签页与样式**

`src/renderer/src/main/App.tsx` 改为：

```tsx
import React, { useCallback, useEffect, useState } from 'react';
import type { BootstrapState } from '../../../shared/ipc';
import { Onboarding } from './Onboarding';
import { Libraries } from './Libraries';
import { Settings } from './Settings';
import { Chat } from './Chat';
import { History } from './History';

type Tab = 'chat' | 'libraries' | 'history' | 'settings';

export function App(): JSX.Element {
  const [boot, setBoot] = useState<BootstrapState | null>(null);
  const [tab, setTab] = useState<Tab>('chat');
  const [onboarding, setOnboarding] = useState<boolean | null>(null);

  const refresh = useCallback(async () => {
    setBoot(await window.api.main.bootstrap());
  }, []);

  useEffect(() => {
    void refresh();
    const off = window.api.main.onStateChanged(() => void refresh());
    return off;
  }, [refresh]);

  useEffect(() => {
    if (!boot || onboarding !== null) return;
    setOnboarding(
      !boot.hasApiKey ||
        !boot.config.models.chatModel ||
        !boot.config.models.visionModel ||
        !boot.config.models.embeddingModel
    );
  }, [boot, onboarding]);

  if (!boot) return <main className="loading">加载中…</main>;
  if (onboarding === null) return <main className="loading">加载中…</main>;
  if (onboarding) {
    return (
      <Onboarding
        boot={boot}
        onDone={async () => {
          setOnboarding(false);
          await refresh();
        }}
      />
    );
  }

  return (
    <main className="app">
      <nav className="tabs">
        {(
          [
            ['chat', '聊天'],
            ['libraries', '资料库'],
            ['history', '历史'],
            ['settings', '设置']
          ] as Array<[Tab, string]>
        ).map(([key, label]) => (
          <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </nav>
      <section className="content">
        {tab === 'chat' ? <Chat boot={boot} refresh={refresh} /> : null}
        {tab === 'libraries' ? <Libraries boot={boot} refresh={refresh} /> : null}
        {tab === 'history' ? <History /> : null}
        {tab === 'settings' ? <Settings boot={boot} refresh={refresh} /> : null}
      </section>
    </main>
  );
}
```

在 `src/renderer/src/main.css` 末尾追加：

```css
.chat-page { display: grid; grid-template-columns: 240px 1fr; gap: 16px; height: 100%; }
.chat-list { display: flex; flex-direction: column; gap: 6px; }
.chat-item { background: transparent; color: #111; border: 1px solid #e2e2de; border-radius: 6px; text-align: left; font-size: 13px; }
.chat-item.active { border-color: #111; }
.chat-detail { background: #fff; border: 1px solid #e2e2de; border-radius: 8px; padding: 16px; overflow: auto; }
.messages { display: flex; flex-direction: column; gap: 12px; margin-top: 12px; }
.message { border-radius: 8px; padding: 10px 12px; }
.message.user { background: #eef3ff; align-self: flex-end; max-width: 70%; }
.message.assistant { background: #f7f7f5; border: 1px solid #e6e6e2; }
.answer { white-space: pre-wrap; font: 14px/1.6 'Segoe UI', 'Microsoft YaHei UI', sans-serif; margin: 0; }
.message.assistant .answer { font-size: 15px; font-weight: 600; }
.analysis { white-space: pre-wrap; font-size: 13px; color: #444; margin: 8px 0 0; }
.message-image { max-width: 240px; max-height: 160px; border-radius: 6px; display: block; margin-bottom: 6px; }
.citations { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.citation { border: 1px solid #bbb; border-radius: 4px; padding: 1px 6px; font-size: 12px; color: #555; }
.check { display: flex; flex-direction: row; align-items: center; gap: 8px; margin: 6px 0; }
.history { max-width: 860px; }
.history-results { display: flex; flex-direction: column; gap: 10px; margin-top: 12px; }
```

- [ ] **Step 6: 运行类型检查、测试与构建**

Run: `npm run typecheck`
Expected: 无错误。

Run: `npm test`
Expected: 全部通过。

Run: `npm run build`
Expected: 构建成功。

- [ ] **Step 7: 端到端手动验证（真实 API）**

准备：OhMyGPT 的 chat、vision、embedding 三个模型名；一个资料库导入 1–2 个文本版 PDF。

1. `npm run dev`，完成向导。
2. 主窗「新建聊天」勾选资料库 → 开始。
3. 按 `Alt+Q` 框选一道题 → 输入条回车。
4. 观察：浮层流式出现答案；答案段完成瞬间打开任意文本框 `Ctrl+V`，粘贴内容只有纯答案；随后浮层出现解析与引用。
5. 检查历史页搜索能命中该题；聊天页能看到完整消息与引用。
6. 把应用最小化/切到后台，重复第 3–4 步，确认剪贴板仍自动更新。

- [ ] **Step 8: 提交（如允许）**

```bash
git add src/main/index.ts src/main/ipc src/shared src/preload src/renderer
git commit -m "feat: wire chat, history and the full screenshot-to-answer flow"
```

---

## Task 15: 端到端测试、打包与文档

**Files:**
- Create: `playwright.config.ts`
- Create: `tests/e2e/app.spec.ts`
- Create: `electron-builder.yml`
- Create: `README.md`
- Modify: `package.json`（`e2e` 脚本先构建；`dist` 脚本保持不变）
- Modify: `src/main/index.ts`（`SE_USER_DATA_DIR` 支持；打包后的托盘图标路径）
- Test: `tests/e2e/app.spec.ts`

**Interfaces:**
- Consumes: 已完成的整个应用
- Produces: `npm run e2e`、`npm run dist`、可安装产物、README

- [ ] **Step 1: 支持测试用数据目录与打包路径**

在 `src/main/index.ts` 顶部（`requestSingleInstanceLock` 之前）加入：

```ts
if (process.env.SE_USER_DATA_DIR) {
  app.setPath('userData', process.env.SE_USER_DATA_DIR);
}
```

把托盘图标路径改为：

```ts
      const trayIcon = app.isPackaged
        ? join(process.resourcesPath, 'tray.png')
        : join(app.getAppPath(), 'resources', 'tray.png');
      tray = createTray(trayIcon, {
```

- [ ] **Step 2: 编写端到端测试**

`playwright.config.ts`：

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60000,
  workers: 1,
  reporter: 'list'
});
```

`tests/e2e/app.spec.ts`：

```ts
import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('onboarding creates a library and reaches the main tabs', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'se-e2e-'));
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, SE_USER_DATA_DIR: userData }
  });

  try {
    const window = await app.firstWindow();
    await expect(window.getByRole('heading', { name: '开始使用' })).toBeVisible();

    await window.getByLabel('Base URL').fill('https://example.invalid/v1');
    await window.getByLabel('API Key').fill('sk-test');
    await window.getByLabel('聊天模型').fill('chat-model');
    await window.getByLabel('视觉模型').fill('vision-model');
    await window.getByLabel('Embedding 模型').fill('embed-model');
    await window.getByRole('button', { name: '保存并继续' }).click();

    await expect(window.getByRole('heading', { name: '创建第一个资料库' })).toBeVisible();
    await window.getByLabel('资料库名称').fill('测试库');
    await window.getByRole('button', { name: '创建', exact: true }).click();
    await expect(window.getByText('资料库已创建')).toBeVisible();
    await window.getByRole('button', { name: '完成' }).click();

    await expect(window.getByRole('button', { name: '聊天' })).toBeVisible();
    await expect(window.getByRole('button', { name: '资料库' })).toBeVisible();
    await expect(window.getByRole('button', { name: '设置' })).toBeVisible();
  } finally {
    await app.close();
    rmSync(userData, { recursive: true, force: true });
  }
});
```

- [ ] **Step 3: 运行端到端测试**

Run: `npm run e2e`
Expected: `1 passed`。首次运行会先执行 `npm run build`。

- [ ] **Step 4: 打包配置**

`electron-builder.yml`：

```yaml
appId: com.local.searchengine
productName: SearchEngine
directories:
  output: dist
  buildResources: build
files:
  - out/**/*
  - resources/**/*
asarUnpack:
  - node_modules/better-sqlite3/**
  - node_modules/sqlite-vec*/**
  - node_modules/@napi-rs/**
  - node_modules/pdfjs-dist/**
extraResources:
  - from: resources/tray.png
    to: tray.png
win:
  target:
    - nsis
    - portable
  icon: build/icon.png
nsis:
  oneClick: false
  allowToChangeInstallationDirectory: true
  createDesktopShortcut: true
```

修改 `package.json`：

```json
    "e2e": "npm run build && playwright test",
```

- [ ] **Step 5: 构建安装包**

Run: `npm run dist`
Expected: `dist/` 下生成 NSIS 安装程序和便携版 exe；启动安装后的应用，托盘图标正常，热键可用。

如遇原生模块加载失败，确认 `dist/win-unpacked/resources/app.asar.unpacked/node_modules/` 下包含 `better-sqlite3`、`sqlite-vec`、`@napi-rs/canvas`。

- [ ] **Step 6: 编写 README**

`README.md`：

```md
# SearchEngine

Windows 桌面 AI 学习助手：全局热键框选题目，结合本地 PDF 资料库作答，答案自动写入剪贴板。

## 功能

- `Alt+Q` 框选截图，补充文字后回车提问
- 每库最多 50 个 PDF，可建多个库，新聊天挂载一个或多个库
- 扫描版 PDF 自动走视觉 OCR
- 回答按「答案 / 解析 / 引用」三段输出，答案段完成即写入剪贴板
- 透明浮层，字色随背景明暗自适应，鼠标默认穿透
- 本地历史与关键词搜索
- 接口走 OpenAI 兼容协议，chat / vision / embedding 分别可配

## 开发

```bash
npm install
npm run dev
```

## 测试

```bash
npm test      # 单元与集成测试（在 Electron 的 Node ABI 下运行）
npm run e2e   # 端到端测试（会先构建）
```

## 打包

```bash
npm run dist
```

产物在 `dist/`。未签名，Windows 可能提示 SmartScreen。

## 数据与隐私

所有资料、索引、历史、截图保存在 `%APPDATA%/SearchEngine/`。提问时会把截图、题目文本与检索片段发送到你配置的模型接口；除此之外无任何上传或遥测。

## 不做什么

本应用不包含反监测、反截屏、伪装或任何规避性功能。
```

- [ ] **Step 7: 最终验证**

Run: `npm test`
Expected: 全部通过。

Run: `npm run typecheck`
Expected: 无错误。

Run: `npm run e2e`
Expected: `1 passed`。

Run: `npm run dist`
Expected: 生成安装包。

手动清单（全部通过）：

- [ ] 首次启动向导 → 主窗四个标签页
- [ ] 新建聊天必须选择资料库，未选时「开始」禁用
- [ ] 文本版与扫描版 PDF 都能入库并检索
- [ ] 每库导入第 51 个文件被阻止
- [ ] 框选 → 输入条 → 回车 → 浮层流式答案 → 剪贴板只有答案
- [ ] 应用后台时剪贴板仍自动更新
- [ ] 深色背景白字、浅色背景黑字；花背景有强描边
- [ ] 浮层鼠标穿透，底层页面可正常点击
- [ ] 引用只出现检索到的来源，点击可打开主窗
- [ ] 历史搜索中文关键词可命中
- [ ] 修改快捷键后立即生效，冲突时提示

- [ ] **Step 8: 提交（如允许）**

```bash
git add package.json playwright.config.ts tests/e2e electron-builder.yml README.md src/main/index.ts
git commit -m "chore: add e2e tests, packaging and documentation"
```

---

## 计划自检

- 规格覆盖：截图与输入条（Task 11）、识题与检索（Task 5/8/9）、答案解析与剪贴板（Task 3/9）、透明浮层与字色（Task 4/12）、资料库与 50 上限（Task 2/13）、PDF OCR（Task 6）、入库队列（Task 7）、历史与搜索（Task 2/14）、设置与首启（Task 13）、测试与打包（Task 15）。
- 关键类型一致：`AnswerStreamParser` 事件、`RetrievedChunk`、`Citation`、`PanelState`、`OrchestratorDeps` 在各任务中保持同名同形。
- 没有 TBD/TODO 占位；每个代码步骤都给出了可直接写入的内容。
- 若用户不允许提交，跳过所有 commit 步骤，但测试与构建验证不可跳过。


