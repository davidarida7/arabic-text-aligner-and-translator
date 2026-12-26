import type {
  TranslateApiErrorResponse,
  TranslateApiResponse,
  TranslationErrorDetails,
  TranslationPair,
} from '../types';

import {
  englishNumberToPhoneticArabic,
  ensureVerseQuotesAndAlignment,
  formatTransliterationItemNumber,
  normalizeArabicNumerals,
  replaceNumberedListsInTransliteration,
} from './textFormatting';

export {
  englishNumberToPhoneticArabic,
  ensureVerseQuotesAndAlignment,
  formatTransliterationItemNumber,
  normalizeArabicNumerals,
  replaceNumberedListsInTransliteration,
};

export interface TranslationProgress {
  completedChunks: number;
  totalChunks: number;
  totalParagraphs: number;
}

export interface TranslateOptions {
  onProgress?: (progress: TranslationProgress) => void;
  signal?: AbortSignal;
}

export class TranslationError extends Error {
  details: TranslationErrorDetails;

  constructor(details: TranslationErrorDetails) {
    super(details.summary);
    this.name = 'TranslationError';
    this.details = details;
  }
}

const MAX_PARAGRAPHS_PER_CHUNK = 8;
const MAX_CHARS_PER_CHUNK = 900;
const MAX_CONCURRENCY = 4;
const PER_CHUNK_TIMEOUT_MS = 55000;

const splitIntoParagraphs = (text: string): string[] =>
  text
    .trim()
    .split(/\r?\n\s*\r?\n+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

interface TextChunk {
  text: string;
  paragraphStart: number;
  paragraphEnd: number;
  index: number;
  isContinuation: boolean;
}

const buildChunks = (paragraphs: string[]): TextChunk[] => {
  if (paragraphs.length === 0) return [];

  const chunks: TextChunk[] = [];
  let current: string[] = [];
  let currentChars = 0;
  let startIdx = 0;

  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i];
    const nextChars = currentChars + (current.length > 0 ? 2 : 0) + p.length;
    const shouldSplit =
      current.length > 0 &&
      (current.length >= MAX_PARAGRAPHS_PER_CHUNK || nextChars > MAX_CHARS_PER_CHUNK);

    if (shouldSplit) {
      chunks.push({
        text: current.join('\n\n'),
        paragraphStart: startIdx + 1,
        paragraphEnd: i,
        index: chunks.length,
        isContinuation: chunks.length > 0,
      });
      current = [p];
      currentChars = p.length;
      startIdx = i;
    } else {
      current.push(p);
      currentChars = nextChars;
    }
  }

  if (current.length > 0) {
    chunks.push({
      text: current.join('\n\n'),
      paragraphStart: startIdx + 1,
      paragraphEnd: paragraphs.length,
      index: chunks.length,
      isContinuation: chunks.length > 0,
    });
  }

  return chunks;
};

const requestChunk = async (
  chunk: TextChunk,
  totalChunks: number,
  parentSignal?: AbortSignal
): Promise<TranslationPair[]> => {
  const startedAt = Date.now();
  const inputChars = chunk.text.length;
  const inputParagraphs = chunk.paragraphEnd - chunk.paragraphStart + 1;

  const controller = new AbortController();
  let timedOut = false;

  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      throw new TranslationError({
        category: 'network',
        categoryLabel: 'Cancelled',
        code: 'CANCELLED',
        summary: 'Translation was cancelled.',
        inputChars,
        inputParagraphs,
      });
    }
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }

  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, PER_CHUNK_TIMEOUT_MS);

  const sectionLabel =
    totalChunks > 1
      ? ` (section ${chunk.index + 1} of ${totalChunks}, paragraphs ${chunk.paragraphStart}–${chunk.paragraphEnd})`
      : '';

  let response: Response;
  try {
    response = await fetch('/api/translate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: chunk.text,
        isContinuation: chunk.isContinuation,
      }),
      signal: controller.signal,
    });
  } catch (networkErr) {
    clearTimeout(timeoutId);
    parentSignal?.removeEventListener('abort', onParentAbort);

    if (parentSignal?.aborted && !timedOut) {
      throw new TranslationError({
        category: 'network',
        categoryLabel: 'Cancelled',
        code: 'CANCELLED',
        summary: 'Translation was cancelled.',
        elapsedMs: Date.now() - startedAt,
        inputChars,
        inputParagraphs,
      });
    }

    if (timedOut) {
      throw new TranslationError({
        category: 'network',
        categoryLabel: 'Timeout / Connection Issue',
        code: 'CLIENT_TIMEOUT',
        summary: `The translation request timed out after ${Math.round(PER_CHUNK_TIMEOUT_MS / 1000)}s${sectionLabel}.`,
        hint: 'The model or network took too long to reply. Try running again or splitting very long paragraphs into shorter blocks.',
        elapsedMs: Date.now() - startedAt,
        inputChars,
        inputParagraphs,
      });
    }

    throw new TranslationError({
      category: 'network',
      categoryLabel: 'Connection Issue',
      code: 'NETWORK_ERROR',
      summary: `Could not reach the translation server from your browser${sectionLabel}.`,
      hint: 'This is a connection issue, not an issue with your Arabic text. Check your internet connection or refresh the page and try again.',
      elapsedMs: Date.now() - startedAt,
      inputChars,
      inputParagraphs,
      rawError: networkErr instanceof Error ? networkErr.message : String(networkErr),
    });
  }

  let rawBody = '';
  try {
    rawBody = await response.text();
  } finally {
    clearTimeout(timeoutId);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }

  let parsedBody: TranslateApiResponse | TranslateApiErrorResponse | null = null;
  if (rawBody) {
    try {
      parsedBody = JSON.parse(rawBody) as TranslateApiResponse | TranslateApiErrorResponse;
    } catch {
      parsedBody = null;
    }
  }

  if (!response.ok) {
    if (parsedBody && 'error' in parsedBody && parsedBody.error) {
      throw new TranslationError({
        ...parsedBody.error,
        summary: `${parsedBody.error.summary}${sectionLabel}`,
        elapsedMs: parsedBody.error.elapsedMs ?? Date.now() - startedAt,
        inputChars: parsedBody.error.inputChars ?? inputChars,
        inputParagraphs: parsedBody.error.inputParagraphs ?? inputParagraphs,
      });
    }

    const isMissingEndpoint = response.status === 404;
    const isTimeout = response.status === 504 || response.status === 502;
    throw new TranslationError({
      category: isTimeout ? 'network' : 'server',
      categoryLabel: isMissingEndpoint
        ? 'Missing API Route'
        : isTimeout
          ? 'Timeout / Gateway Issue'
          : 'Server Issue',
      code: `HTTP_${response.status}`,
      summary: isMissingEndpoint
        ? 'The translation API route (/api/translate) was not found on this deployment (HTTP 404).'
        : isTimeout
          ? `The translation request timed out or lost connection to the server (HTTP ${response.status})${sectionLabel}.`
          : `The translation server returned an unexpected error (HTTP ${response.status})${sectionLabel}.`,
      hint: isMissingEndpoint
        ? 'This host is serving only the static frontend without the /api/translate backend route. Redeploy with the latest changes (including api/translate.ts) and ensure GEMINI_API_KEY is set in your hosting environment variables.'
        : isTimeout
          ? 'The server took too long to finish this section. Try running again or breaking large single paragraphs into smaller ones.'
          : 'This appears to be a server issue rather than an issue with your input text. Please try again in a moment.',
      httpStatus: response.status,
      elapsedMs: Date.now() - startedAt,
      inputChars,
      inputParagraphs,
      rawError: response.statusText || undefined,
      responsePreview: rawBody ? rawBody.slice(0, 320) : undefined,
    });
  }

  if (!parsedBody || !('pairs' in parsedBody) || !Array.isArray(parsedBody.pairs)) {
    throw new TranslationError({
      category: 'server',
      categoryLabel: 'Server Issue',
      code: 'INVALID_SERVER_RESPONSE',
      summary: `The translation server responded with an unexpected format${sectionLabel}.`,
      hint: 'Please try again. If this keeps happening, refresh the page.',
      httpStatus: response.status,
      elapsedMs: Date.now() - startedAt,
      inputChars,
      inputParagraphs,
      responsePreview: rawBody ? rawBody.slice(0, 320) : undefined,
    });
  }

  return parsedBody.pairs;
};

export const translateAndAlignText = async (
  text: string,
  options?: TranslateOptions
): Promise<TranslationPair[]> => {
  const paragraphs = splitIntoParagraphs(text);
  const chunks = buildChunks(paragraphs);

  if (chunks.length === 0) {
    throw new TranslationError({
      category: 'input',
      categoryLabel: 'Input Issue',
      code: 'EMPTY_INPUT',
      summary: 'Please enter some Arabic text to translate.',
      inputChars: text.length,
      inputParagraphs: 0,
    });
  }

  options?.onProgress?.({
    completedChunks: 0,
    totalChunks: chunks.length,
    totalParagraphs: paragraphs.length,
  });

  if (chunks.length === 1) {
    const singlePairs = await requestChunk(chunks[0], 1, options?.signal);
    options?.onProgress?.({
      completedChunks: 1,
      totalChunks: 1,
      totalParagraphs: paragraphs.length,
    });
    return ensureVerseQuotesAndAlignment(singlePairs);
  }

  const results: TranslationPair[][] = new Array(chunks.length);
  let nextChunkIdx = 0;
  let completedChunks = 0;
  let firstError: unknown = null;
  const workerController = new AbortController();

  const onExternalAbort = () => workerController.abort();
  options?.signal?.addEventListener('abort', onExternalAbort, { once: true });

  const worker = async () => {
    while (true) {
      if (firstError || workerController.signal.aborted) return;
      const currentIdx = nextChunkIdx++;
      if (currentIdx >= chunks.length) return;

      try {
        results[currentIdx] = await requestChunk(
          chunks[currentIdx],
          chunks.length,
          workerController.signal
        );
        completedChunks += 1;
        options?.onProgress?.({
          completedChunks,
          totalChunks: chunks.length,
          totalParagraphs: paragraphs.length,
        });
      } catch (err) {
        if (!firstError) {
          firstError = err;
          workerController.abort();
        }
        return;
      }
    }
  };

  try {
    const concurrency = Math.min(MAX_CONCURRENCY, chunks.length);
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
  } finally {
    options?.signal?.removeEventListener('abort', onExternalAbort);
  }

  if (firstError) {
    throw firstError;
  }

  return ensureVerseQuotesAndAlignment(results.flat());
};
