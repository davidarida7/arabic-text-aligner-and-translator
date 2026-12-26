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

export class TranslationError extends Error {
  details: TranslationErrorDetails;

  constructor(details: TranslationErrorDetails) {
    super(details.summary);
    this.name = 'TranslationError';
    this.details = details;
  }
}

const countParagraphs = (text: string): number =>
  text
    .trim()
    .split(/\r?\n\s*\r?\n+/)
    .filter((part) => part.trim().length > 0).length;

export const translateAndAlignText = async (text: string): Promise<TranslationPair[]> => {
  const startedAt = Date.now();
  const inputChars = text.length;
  const inputParagraphs = text.trim() ? countParagraphs(text) : 0;

  let response: Response;
  try {
    response = await fetch('/api/translate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text }),
    });
  } catch (networkErr) {
    throw new TranslationError({
      category: 'network',
      categoryLabel: 'Connection Issue',
      code: 'NETWORK_ERROR',
      summary: 'Could not reach the translation server from your browser.',
      hint: 'This is a connection issue, not an issue with your Arabic text. Check your internet connection or refresh the page and try again.',
      elapsedMs: Date.now() - startedAt,
      inputChars,
      inputParagraphs,
      rawError: networkErr instanceof Error ? networkErr.message : String(networkErr),
    });
  }

  const rawBody = await response.text();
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
          ? `The translation request timed out or lost connection to the server (HTTP ${response.status}).`
          : `The translation server returned an unexpected error (HTTP ${response.status}).`,
      hint: isMissingEndpoint
        ? 'This host is serving only the static frontend without the /api/translate backend route. Redeploy with the latest changes (including api/translate.ts) and ensure GEMINI_API_KEY is set in your hosting environment variables.'
        : isTimeout
          ? `Your input is ${inputChars.toLocaleString()} characters (${inputParagraphs} paragraphs). Longer passages can time out—try splitting the text into smaller sections.`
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
      summary: 'The translation server responded with an unexpected format.',
      hint: 'Please try again. If this keeps happening, refresh the page.',
      httpStatus: response.status,
      elapsedMs: Date.now() - startedAt,
      inputChars,
      inputParagraphs,
      responsePreview: rawBody ? rawBody.slice(0, 320) : undefined,
    });
  }

  return ensureVerseQuotesAndAlignment(parsedBody.pairs);
};
