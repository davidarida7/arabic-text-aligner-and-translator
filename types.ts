export interface TranslationPair {
  arabic: string;
  transliteration: string;
  english: string;
}

export type TranslationErrorCategory =
  | 'input'
  | 'model_output'
  | 'model_service'
  | 'api_key'
  | 'network'
  | 'server';

export interface TranslationErrorDetails {
  category: TranslationErrorCategory;
  categoryLabel: string;
  code: string;
  summary: string;
  hint?: string;
  httpStatus?: number;
  finishReason?: string;
  blockReason?: string;
  interactionStatus?: string;
  model?: string;
  attempts?: number;
  elapsedMs?: number;
  inputChars?: number;
  inputParagraphs?: number;
  outputChars?: number;
  stepSummary?: string;
  rawError?: string;
  responsePreview?: string;
}

export interface TranslateApiResponse {
  pairs: TranslationPair[];
}

export interface TranslateApiErrorResponse {
  error: TranslationErrorDetails;
}
