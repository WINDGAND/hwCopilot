export type QuestionType = 'mcq' | 'fill' | 'short' | 'calc' | 'proof' | 'judge' | 'other';
export type TextColor = 'white' | 'black';
export type AnswerDetail = 'concise' | 'standard' | 'detailed';
export type ReasoningEffort = 'default' | 'none' | 'low' | 'medium' | 'high';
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

export interface GenerationConfig {
  answerDetail: AnswerDetail;
  reasoningEffort: ReasoningEffort;
  /** JSON object merged into the chat/completions request body, verbatim. */
  extraParams: string;
}

export interface AppearanceConfig {
  backdropOpacity: number;
  textColorMode: 'auto' | 'white' | 'black';
  panelAutoHideMs: number | null;
  panelMargin: number;
  panelMaxWidth: number;
  inputWidth: number;
  inputHeight: number;
  /** Top-left of the answer card the user dragged to; absent = bottom-right default. */
  panelPosition?: { x: number; y: number };
  /** Size the user dragged the answer card to; absent = fit the content. */
  panelSize?: { width: number; height: number };
}

export interface HotkeyConfig { capture: string; input: string; panel: string }

export interface AppConfig {
  models: ModelConfig;
  generation: GenerationConfig;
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
  retrievalFailed: boolean;
}

export interface PanelState {
  messageId: string;
  /** The model is reasoning and has not produced visible text yet. */
  thinking?: boolean;
  answer: string;
  analysis: string;
  citations: Citation[];
  phase: 'streaming' | 'ok' | 'incomplete' | 'error';
  copied: boolean;
  error?: string;
  retrievalFailed?: boolean;
}
