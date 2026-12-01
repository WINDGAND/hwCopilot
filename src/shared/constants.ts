import type { AppConfig } from './types';

export const DEFAULT_CONFIG: AppConfig = {
  models: {
    baseUrl: 'https://api.ohmygpt.com/v1',
    chatModel: '',
    visionModel: '',
    embeddingModel: '',
    embeddingDim: 1024
  },
  generation: {
    answerDetail: 'standard',
    reasoningEffort: 'default',
    extraParams: ''
  },
  appearance: {
    backdropOpacity: 0,
    textColorMode: 'auto',
    panelAutoHideMs: null,
    panelMargin: 24,
    panelMaxWidth: 420,
    inputWidth: 480,
    inputHeight: 64
  },
  hotkeys: { capture: 'Alt+Q', input: 'Alt+E', panel: 'Alt+X' }
};

export const LIMITS = {
  FILES_PER_LIBRARY: 50,
  TOP_K: 12,
  PROMPT_CHUNKS: 8,
  // Earlier messages sent with a follow-up: six question/answer turns.
  HISTORY_MESSAGES: 12,
  MIN_SIMILARITY: 0.3,
  CANDIDATE_K: 500,
  CHUNK_CHARS: 600,
  CHUNK_OVERLAP: 0.15,
  OCR_DPI: 144,
  REQUEST_TIMEOUT_MS: 60000,
  QUESTION_TIMEOUT_MS: 60000,
  // Answer generation may run with thinking enabled and produce a full,
  // step-by-step solution; the 60 s default would cut it off mid-stream.
  ANSWER_TIMEOUT_MS: 300000,
  INPUT_MIN_WIDTH: 360,
  INPUT_MAX_WIDTH: 900,
  INPUT_MIN_HEIGHT: 64,
  INPUT_MAX_HEIGHT: 480,
  EMBED_BATCH: 16
} as const;

export const MARKERS = {
  answer: '【答案】',
  analysis: '【解析】',
  citations: '【引用】'
} as const;
