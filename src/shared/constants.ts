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
