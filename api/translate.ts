import { GoogleGenAI } from '@google/genai';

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

const MODEL_NAME = 'gemini-helium';

const CATEGORY_LABELS: Record<TranslationErrorCategory, string> = {
  input: 'Input Issue',
  model_output: 'Model Output Issue',
  model_service: 'Model / Service Issue',
  api_key: 'API Key / Access Issue',
  network: 'Connection Issue',
  server: 'Server Issue',
};

interface RunContext {
  inputChars: number;
  inputParagraphs: number;
  startedAt: number;
  attempts: number;
}

export class DetailedTranslationError extends Error {
  details: TranslationErrorDetails;

  constructor(details: TranslationErrorDetails) {
    super(details.summary);
    this.name = 'DetailedTranslationError';
    this.details = details;
  }
}

const makeError = (
  ctx: RunContext,
  fields: Omit<
    TranslationErrorDetails,
    'categoryLabel' | 'model' | 'elapsedMs' | 'inputChars' | 'inputParagraphs' | 'attempts'
  > & {
    attempts?: number;
  }
): DetailedTranslationError => {
  return new DetailedTranslationError({
    ...fields,
    categoryLabel: CATEGORY_LABELS[fields.category],
    model: MODEL_NAME,
    attempts: fields.attempts ?? ctx.attempts,
    elapsedMs: Date.now() - ctx.startedAt,
    inputChars: ctx.inputChars,
    inputParagraphs: ctx.inputParagraphs,
  });
};

let aiClient: GoogleGenAI | null = null;
const getAIClient = (ctx: RunContext): GoogleGenAI => {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw makeError(ctx, {
        category: 'api_key',
        code: 'MISSING_API_KEY',
        summary: 'No Gemini API key is configured on the server.',
        hint: 'This is a configuration issue, not an issue with your input text. Check that GEMINI_API_KEY is set in Settings > Secrets (or in your hosting environment variables).',
        httpStatus: 500,
      });
    }
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
};

const SYSTEM_INSTRUCTION = `You are an expert translator and linguist specializing in Arabic and English.
Your task is to take the provided Arabic text, translate it accurately into English, and provide a phonetic transliteration of the English translation written using Arabic script (Arabic letters).

Treat any block of text separated by one or more empty lines as a distinct paragraph or segment.
The first segment should represent the title or the very first line of the source text.
For each segment you identify, create:
1. 'arabic': The original Arabic text segment.
2. 'transliteration': The English translation transliterated phonetically into Arabic script (spelling out the English words phonetically using Arabic letters).
3. 'english': The corresponding accurate English translation.

CRITICAL PHONETIC TRANSLITERATION RULES (English -> Arabic script):
- Transliterate the pronunciation of English words phonetically into Arabic letters.
- MANDATORY RULE FOR 'G' / 'g': You must ALWAYS use the Arabic letter 'ج' (jeem) for the English letter 'g' / 'G' (both hard 'g' as in 'give', 'good', 'God', 'grace', 'glory', 'beginning', 'great' and soft 'g' as in 'generation', 'gentle').
  * Examples:
    - "give" -> "جيف" (NEVER write "غيف")
    - "good" -> "جود" (NEVER write "غود")
    - "God" -> "جاد" or "جود" (NEVER write "غاد")
    - "grace" -> "جريس" (NEVER write "غريس")
    - "glory" -> "جلوري" (NEVER write "غلوري")
    - "beginning" -> "بيجينينج" (NEVER write "بيغينينغ")
    - "great" -> "جريت" (NEVER write "غريت")
  * STRICT PROHIBITION: NEVER use the Arabic letter 'غ' (ghayn) for English 'g' / 'G' sounds under any circumstance. Always use 'ج'.
- Transliterate 'th' (voiced as in 'the', 'this', 'that') to 'ذا', 'ذس', 'ذات'.
- Transliterate 'th' (unvoiced as in 'through', 'three', 'faith') to 'ثرو', 'ثري', 'فيث'.
- Transliterate 'v' to 'ف' or 'ڤ' (e.g. "give" -> "جيف", "saved" -> "سيفد").
- Transliterate 'p' to 'ب' (e.g. "peace" -> "بيس").
- Transliterate 'ch' to 'تش' (e.g. "church" -> "تشيرتش").
- Transliterate 'sh' to 'ش' (e.g. "shall" -> "شال").

CRITICAL FORMATTING RULE: If a segment (a row) contains internal single line breaks that are NOT empty lines, you MUST preserve these line breaks by using the newline character (\\n) in your JSON string output for 'arabic', 'transliteration', and 'english' fields.

MANDATORY NUMBERED LISTS RULE (IN TRANSLITERATION ONLY):
- Whenever there are numbered lists, enumerated points, or numbered items (e.g. 1-, 2-, 3-, 1., 2., 3., etc.):
  * In the 'transliteration' field ONLY: NEVER put numerical digits (such as 1, 2, 3... or ١, ٢, ٣...). Instead, you MUST write out the English number phonetically in Arabic script!
    - For example:
      - Write "وان -" instead of "1-" or "1 -"
      - Write "تو -" instead of "2-" or "2 -"
      - Write "ثري -" instead of "3-" or "3 -"
      - Write "فور -" instead of "4-" or "4 -"
      - Write "فايف -" instead of "5-" or "5 -"
      - Write "سكس -" instead of "6-" or "6 -"
      - Write "سفن -" instead of "7-" or "7 -"
      - Write "إيت -" instead of "8-" or "8 -"
      - Write "ناين -" instead of "9-" or "9 -"
      - Write "تن -" instead of "10-" or "10 -"
      - (and so forth for higher numbers, e.g. "إليفن -", "تويلف -", etc.)
  * In the 'arabic' field: KEEP the original Arabic numbering as written in the source (e.g. "1 -" or "١ -").
  * In the 'english' field: KEEP standard numerical digits (e.g. "1-", "2-", "3-").
  * This rule applies STRICTLY to the 'transliteration' column only.

MANDATORY VERSE QUOTATION & PUNCTUATION RULE (IN ALL THREE LANGUAGES):
- Whenever a segment is a verse, or contains a Scripture / Bible verse, hymn verse, liturgical verse, or sacred quotation (from the Old Testament, New Testament, Gospels, Psalms, Epistles, Prophets, etc.):
  YOU MUST SURROUND the verse text in standard double quotation marks ("...") in ALL THREE fields ('arabic', 'transliteration', and 'english').
- If the input Arabic text does not have quotes around the verse, YOU MUST ADD quotation marks around the verse text in 'arabic'.
- In 'transliteration': The transliterated English verse in Arabic script MUST be surrounded in quotation marks ("...").
- In 'english': The English verse translation MUST be surrounded in quotation marks ("...").
- When a verse has an attached book/chapter/verse citation or reference (e.g. 'John 1:1', '(Matthew 5:3)', '(يوحنا 1: 1)'):
  Place the quotation marks around the actual verse text itself, followed by the reference. For example:
    * arabic: "فِي الْبَدْءِ كَانَ الْكَلِمَةُ..." (يوحنا 1: 1)
    * transliteration: "إن ذا بيجينينج واز ذا وورد..." (جون 1: 1)
    * english: "In the beginning was the Word..." (John 1:1)
  If there is no separate citation and the segment is the verse, surround the whole verse: "..."
- PUNCTUATION ALIGNMENT:
  In both 'arabic' and 'transliteration', ensure punctuation marks (such as periods '.', Arabic commas '،', colons ':', quotes '"', question marks '؟') are positioned in natural right-to-left order so that opening quotes are at the start of the verse (right) and closing quotes/periods are at the end (left).

BIBLE REFERENCE RULE: If the text contains Bible references or is from the Bible, ensure the English translation aligns with a well-known version like the New King James Version (NKJV).
MANDATORY: You must use the full, unabbreviated name of every Bible book in every reference (e.g., '1 Corinthians' instead of '1 Cor.', 'Philippians' instead of 'Phil.', 'John' instead of 'Jn.', 'Psalms' instead of 'Ps.'). This is a strict requirement.

Return only a valid JSON array of objects matching the required schema.`;

const TRANSLATION_JSON_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      arabic: {
        type: 'string',
        description: 'The original Arabic sentence or phrase.',
      },
      transliteration: {
        type: 'string',
        description:
          'Phonetic transliteration of the English translation written in Arabic script (Arabic letters phonetically spelling the English words).',
      },
      english: {
        type: 'string',
        description: 'The corresponding English translation.',
      },
    },
    required: ['arabic', 'transliteration', 'english'],
  },
} as const;

const createPreview = (raw: string, focusTail = false): string => {
  const trimmed = raw.trim();
  if (!trimmed) return '(empty)';
  if (trimmed.length <= 360) return trimmed;
  if (focusTail) {
    return `...${trimmed.slice(-340)}`;
  }
  return `${trimmed.slice(0, 170)}\n...\n${trimmed.slice(-170)}`;
};

const stripMarkdownFences = (raw: string): string => {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
};

const summarizeSteps = (steps: unknown): string | undefined => {
  if (!Array.isArray(steps) || steps.length === 0) return undefined;
  const counts: Record<string, number> = {};
  for (const step of steps) {
    const t =
      step && typeof step === 'object' && typeof (step as Record<string, unknown>).type === 'string'
        ? String((step as Record<string, unknown>).type)
        : 'unknown';
    counts[t] = (counts[t] ?? 0) + 1;
  }
  return Object.entries(counts)
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ');
};

const extractTextFromInteraction = (interaction: Record<string, unknown>): string => {
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text;
  }

  const steps = interaction.steps;
  if (Array.isArray(steps)) {
    const chunks: string[] = [];
    for (const step of steps) {
      if (!step || typeof step !== 'object') continue;
      const s = step as Record<string, unknown>;
      if (s.type !== 'model_output') continue;
      if (typeof s.text === 'string') {
        chunks.push(s.text);
      } else if (Array.isArray(s.content)) {
        for (const part of s.content) {
          if (part && typeof part === 'object') {
            const p = part as Record<string, unknown>;
            if (p.type === 'text' && typeof p.text === 'string') {
              chunks.push(p.text);
            }
          }
        }
      }
    }
    if (chunks.length > 0) return chunks.join('');
  }

  return '';
};

const extractUpstreamError = (err: unknown, ctx: RunContext): DetailedTranslationError => {
  if (err instanceof DetailedTranslationError) {
    return err;
  }

  const record = (err && typeof err === 'object' ? err : {}) as Record<string, unknown>;
  let rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : JSON.stringify(err);

  let httpStatus =
    typeof record.status === 'number'
      ? record.status
      : typeof record.statusCode === 'number'
        ? record.statusCode
        : undefined;

  let apiStatusText = typeof record.code === 'string' ? record.code : undefined;

  const parseJsonPayload = (candidate: unknown): boolean => {
    if (typeof candidate !== 'string' || !candidate.trim()) return false;
    try {
      const parsed = JSON.parse(candidate);
      const first = Array.isArray(parsed) ? parsed[0] : parsed;
      const nested = first?.error ?? first;
      if (nested && typeof nested === 'object') {
        if (typeof nested.code === 'number' && !httpStatus) httpStatus = nested.code;
        if (typeof nested.status === 'string') apiStatusText = nested.status;
        if (typeof nested.message === 'string' && nested.message.trim()) {
          rawMessage = nested.message.trim();
          const detailReason = Array.isArray(nested.details)
            ? nested.details.find(
                (d: unknown) =>
                  d &&
                  typeof d === 'object' &&
                  typeof (d as Record<string, unknown>).reason === 'string'
              )
            : undefined;
          if (detailReason && !apiStatusText) {
            apiStatusText = String((detailReason as Record<string, unknown>).reason);
          }
          return true;
        }
      }
    } catch {
      // Not JSON
    }
    return false;
  };

  // @google/genai Interactions SDK puts the real JSON error response in err.body
  // (while err.message only contains `{"httpMeta":{"response":{},"request":{}}}`).
  const parsedFromBody = parseJsonPayload(record.body);
  if (!parsedFromBody) {
    const parsedFromMsg = parseJsonPayload(rawMessage);
    if (!parsedFromMsg && typeof record.body === 'string' && record.body.trim()) {
      rawMessage = record.body.trim();
    }
  }

  if (!httpStatus) {
    const statusMatch = rawMessage.match(/\b(400|401|403|404|408|413|429|500|502|503|504)\b/);
    if (statusMatch) {
      httpStatus = parseInt(statusMatch[1], 10);
    }
  }

  const upperMsg = `${apiStatusText ?? ''} ${rawMessage}`.toUpperCase();

  if (
    httpStatus === 401 ||
    upperMsg.includes('API_KEY_INVALID') ||
    upperMsg.includes('API KEY NOT VALID') ||
    (httpStatus === 400 && upperMsg.includes('API KEY'))
  ) {
    return makeError(ctx, {
      category: 'api_key',
      code: 'API_KEY_INVALID',
      summary: 'The Gemini API rejected the configured API key.',
      hint: 'This is an API key issue, not an issue with your input text. Check or update your API key in Settings > Secrets (or in your hosting environment variables).',
      httpStatus: httpStatus ?? 400,
      rawError: rawMessage,
    });
  }

  if (httpStatus === 403 || upperMsg.includes('PERMISSION_DENIED') || upperMsg.includes('ACCESS_DENIED')) {
    return makeError(ctx, {
      category: 'api_key',
      code: 'PERMISSION_DENIED',
      summary: 'Permission was denied when calling the Gemini API (HTTP 403).',
      hint: 'This is an API key or service access issue, not an issue with your input text. Verify your API key and permissions in Settings > Secrets (or in your hosting environment variables).',
      httpStatus: 403,
      rawError: rawMessage,
    });
  }

  if (httpStatus === 404 || upperMsg.includes('NOT_FOUND')) {
    return makeError(ctx, {
      category: 'model_service',
      code: 'MODEL_NOT_FOUND',
      summary: `The Gemini model "${MODEL_NAME}" was not found or is unavailable for this request (HTTP 404).`,
      hint: 'This is a model/configuration issue, not an issue with your input text.',
      httpStatus: 404,
      rawError: rawMessage,
    });
  }

  if (
    httpStatus === 429 ||
    upperMsg.includes('RESOURCE_EXHAUSTED') ||
    upperMsg.includes('QUOTA') ||
    upperMsg.includes('RATE LIMIT')
  ) {
    return makeError(ctx, {
      category: 'model_service',
      code: 'RATE_LIMITED',
      summary: 'The Gemini API rate limit or quota was exceeded (HTTP 429).',
      hint: 'This is a service quota issue, not an issue with your input text. Wait a few seconds and retry, or check your quota/billing.',
      httpStatus: 429,
      rawError: rawMessage,
    });
  }

  if (
    httpStatus === 413 ||
    upperMsg.includes('PAYLOAD TOO LARGE') ||
    upperMsg.includes('TOKEN LIMIT') ||
    upperMsg.includes('EXCEEDS')
  ) {
    return makeError(ctx, {
      category: 'input',
      code: 'INPUT_TOO_LARGE',
      summary: 'Your input text exceeded the model request size or token limit.',
      hint: `Your input is ${ctx.inputChars.toLocaleString()} characters (${ctx.inputParagraphs} paragraphs). Split it into smaller sections and translate them one at a time.`,
      httpStatus: httpStatus ?? 413,
      rawError: rawMessage,
    });
  }

  if (httpStatus === 400) {
    const looksLikeContentIssue =
      upperMsg.includes('SAFETY') ||
      upperMsg.includes('BLOCKED') ||
      upperMsg.includes('CONTENT') ||
      upperMsg.includes('INVALID UTF') ||
      upperMsg.includes('TOKEN');
    return makeError(ctx, {
      category: looksLikeContentIssue ? 'input' : 'model_service',
      code: apiStatusText || 'BAD_REQUEST',
      summary: looksLikeContentIssue
        ? 'The Gemini API rejected the input content (HTTP 400).'
        : 'The Gemini API rejected the request parameters (HTTP 400).',
      hint: looksLikeContentIssue
        ? 'Review or shorten the input text and try again.'
        : 'This looks like a request/model compatibility issue rather than a problem with your Arabic text. See the exact API error below.',
      httpStatus: 400,
      rawError: rawMessage,
    });
  }

  if (
    httpStatus === 503 ||
    upperMsg.includes('HIGH DEMAND') ||
    upperMsg.includes('OVERLOADED') ||
    upperMsg.includes('UNAVAILABLE')
  ) {
    return makeError(ctx, {
      category: 'model_service',
      code: 'MODEL_OVERLOADED',
      summary: `The "${MODEL_NAME}" model is temporarily overloaded or unavailable (HTTP ${httpStatus ?? 503}).`,
      hint: 'This is a temporary model/service issue, not an issue with your input text. Wait a moment and try again.',
      httpStatus: httpStatus ?? 503,
      rawError: rawMessage,
    });
  }

  if (httpStatus && httpStatus >= 500) {
    return makeError(ctx, {
      category: 'model_service',
      code: 'UPSTREAM_ERROR',
      summary: `The Gemini API service encountered a server error (HTTP ${httpStatus}).`,
      hint: 'This is a temporary issue on the model service side, not an issue with your input text. Try again shortly.',
      httpStatus,
      rawError: rawMessage,
    });
  }

  if (
    upperMsg.includes('FETCH FAILED') ||
    upperMsg.includes('ENOTFOUND') ||
    upperMsg.includes('ECONNRESET') ||
    upperMsg.includes('ETIMEDOUT') ||
    upperMsg.includes('ABORT')
  ) {
    return makeError(ctx, {
      category: 'network',
      code: 'NETWORK_ERROR',
      summary: 'A network or timeout error interrupted the request to the Gemini API.',
      hint: 'This is a connection/timeout issue. If your passage is very long, try splitting it into smaller chunks; otherwise try again.',
      httpStatus: 504,
      rawError: rawMessage,
    });
  }

  return makeError(ctx, {
    category: 'model_service',
    code: apiStatusText || 'API_ERROR',
    summary: 'The Gemini API request failed before returning a response.',
    hint: 'Review the exact error detail below to see whether the model rejected the request or had a temporary failure.',
    httpStatus: httpStatus ?? 502,
    rawError: rawMessage,
  });
};

const isTransientError = (err: DetailedTranslationError): boolean => {
  const status = err.details.httpStatus;
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    err.details.code === 'MODEL_OVERLOADED' ||
    err.details.code === 'UPSTREAM_ERROR'
  );
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const callGeminiWithRetry = async (text: string, ctx: RunContext): Promise<Record<string, unknown>> => {
  const maxAttempts = 3;
  let lastError: DetailedTranslationError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    ctx.attempts = attempt;
    try {
      const interaction = await getAIClient(ctx).interactions.create({
        model: MODEL_NAME,
        system_instruction: SYSTEM_INSTRUCTION,
        input: `Here is the Arabic text to translate, transliterate phonetically into Arabic script, and align:\n---\n${text}\n---`,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: TRANSLATION_JSON_SCHEMA,
        },
      });
      return interaction as unknown as Record<string, unknown>;
    } catch (err) {
      lastError = extractUpstreamError(err, ctx);
      if (attempt < maxAttempts && isTransientError(lastError)) {
        const backoffMs = 600 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 250);
        console.warn(
          `Transient Gemini API error (attempt ${attempt}/${maxAttempts}), retrying in ${backoffMs}ms:`,
          lastError.details.rawError
        );
        await sleep(backoffMs);
        continue;
      }
      throw lastError;
    }
  }

  throw lastError!;
};

const parseAndValidateResponse = (interaction: Record<string, unknown>, ctx: RunContext): TranslationPair[] => {
  const interactionStatus = typeof interaction.status === 'string' ? interaction.status : undefined;
  const stepSummary = summarizeSteps(interaction.steps);
  const rawErrorObj =
    interaction.error && typeof interaction.error === 'object'
      ? (interaction.error as Record<string, unknown>)
      : undefined;
  const incompleteDetails =
    interaction.incomplete_details && typeof interaction.incomplete_details === 'object'
      ? (interaction.incomplete_details as Record<string, unknown>)
      : undefined;
  const stopReason =
    typeof interaction.stop_reason === 'string'
      ? interaction.stop_reason
      : typeof incompleteDetails?.reason === 'string'
        ? incompleteDetails.reason
        : typeof interaction.finish_reason === 'string'
          ? interaction.finish_reason
          : undefined;

  if (interactionStatus === 'failed' || rawErrorObj) {
    const errMsg =
      typeof rawErrorObj?.message === 'string'
        ? rawErrorObj.message
        : rawErrorObj
          ? JSON.stringify(rawErrorObj)
          : `Interaction finished with status "${interactionStatus}".`;
    const errCode = typeof rawErrorObj?.code === 'string' ? rawErrorObj.code : 'INTERACTION_FAILED';
    const isFilter = /SAFETY|PROHIBITED|BLOCK|FILTER|RECITATION|POLICY/i.test(`${errCode} ${errMsg}`);
    throw makeError(ctx, {
      category: isFilter ? 'input' : 'model_service',
      code: errCode,
      summary: isFilter
        ? `The model refused or blocked this input (${errCode}).`
        : `The model interaction failed with status "${interactionStatus ?? 'failed'}".`,
      hint: isFilter
        ? 'Some wording in your source text may have triggered a content or recitation filter. Try editing or splitting the passage.'
        : 'This appears to be a model/service failure rather than an issue with your input. Check the detail below and try again.',
      httpStatus: isFilter ? 422 : 502,
      interactionStatus,
      finishReason: stopReason,
      stepSummary,
      rawError: errMsg,
    });
  }

  const rawText = extractTextFromInteraction(interaction);
  const outputChars = rawText.length;

  if (!rawText.trim()) {
    const isTruncated = interactionStatus === 'incomplete' || /MAX_TOKENS|LENGTH/i.test(stopReason ?? '');
    const isFiltered = /SAFETY|PROHIBITED|BLOCK|SPII|RECITATION/i.test(stopReason ?? '');

    if (isTruncated) {
      throw makeError(ctx, {
        category: 'input',
        code: 'OUTPUT_TRUNCATED',
        summary: 'The model stopped because it reached the output token limit before producing text.',
        hint: `Your input is ${ctx.inputChars.toLocaleString()} characters (${ctx.inputParagraphs} paragraphs). Split it into smaller sections and translate them separately.`,
        httpStatus: 502,
        interactionStatus,
        finishReason: stopReason ?? 'MAX_TOKENS',
        outputChars,
        stepSummary,
      });
    }

    if (isFiltered) {
      throw makeError(ctx, {
        category: 'input',
        code: 'CONTENT_BLOCKED',
        summary: `The model stopped generating due to a content/recitation filter (${stopReason}).`,
        hint: 'Try translating a shorter excerpt or slightly rephrasing wording that may have triggered a filter.',
        httpStatus: 422,
        interactionStatus,
        finishReason: stopReason,
        outputChars,
        stepSummary,
      });
    }

    throw makeError(ctx, {
      category: 'model_output',
      code: 'EMPTY_RESPONSE',
      summary: 'The model finished without returning any text output.',
      hint: 'This is a model output issue (it returned no JSON payload). Try running the translation again, or shorten the input text if it is very long.',
      httpStatus: 502,
      interactionStatus: interactionStatus ?? 'unknown',
      finishReason: stopReason,
      outputChars,
      stepSummary,
      rawError: `No output_text returned (status=${interactionStatus ?? 'none'}, stopReason=${stopReason ?? 'none'}, steps=${stepSummary ?? 'none'})`,
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (firstParseErr) {
    const cleaned = stripMarkdownFences(rawText);
    try {
      parsed = JSON.parse(cleaned);
    } catch (secondParseErr) {
      const parseErrMsg =
        secondParseErr instanceof Error
          ? secondParseErr.message
          : firstParseErr instanceof Error
            ? firstParseErr.message
            : 'Invalid JSON';

      const looksTruncated =
        interactionStatus === 'incomplete' ||
        /MAX_TOKENS|LENGTH/i.test(stopReason ?? '') ||
        (cleaned.startsWith('[') && !cleaned.endsWith(']'));

      if (looksTruncated) {
        throw makeError(ctx, {
          category: 'input',
          code: 'OUTPUT_TRUNCATED',
          summary: 'The model output was cut off before finishing the JSON array.',
          hint: `Your input (${ctx.inputChars.toLocaleString()} chars, ${ctx.inputParagraphs} paragraphs) produced ${outputChars.toLocaleString()} characters of output and stopped mid-response. Split your text into smaller sections and try again.`,
          httpStatus: 502,
          interactionStatus,
          finishReason: stopReason ?? 'incomplete/truncated',
          outputChars,
          stepSummary,
          rawError: parseErrMsg,
          responsePreview: createPreview(rawText, true),
        });
      }

      throw makeError(ctx, {
        category: 'model_output',
        code: 'MALFORMED_JSON',
        summary: 'The model returned output that could not be parsed as valid JSON.',
        hint: 'This is a model formatting issue (sometimes caused by quotes or special characters inside long passages). Try running again or splitting the text into smaller paragraphs.',
        httpStatus: 502,
        interactionStatus,
        finishReason: stopReason,
        outputChars,
        stepSummary,
        rawError: parseErrMsg,
        responsePreview: createPreview(rawText, false),
      });
    }
  }

  if (!Array.isArray(parsed)) {
    throw makeError(ctx, {
      category: 'model_output',
      code: 'INVALID_SCHEMA',
      summary: `Expected a JSON array of translation rows, but the model returned a ${typeof parsed}.`,
      hint: 'This is a model formatting issue. Try running the translation again.',
      httpStatus: 502,
      interactionStatus,
      finishReason: stopReason,
      outputChars,
      stepSummary,
      responsePreview: createPreview(rawText, false),
    });
  }

  if (parsed.length === 0) {
    throw makeError(ctx, {
      category: 'model_output',
      code: 'EMPTY_SEGMENTS',
      summary: 'The model returned an empty list ([]) with zero translated segments.',
      hint: 'Verify that the input contains readable Arabic text (not only punctuation or blank lines) and try again.',
      httpStatus: 502,
      interactionStatus,
      finishReason: stopReason,
      outputChars,
      stepSummary,
    });
  }

  return parsed.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw makeError(ctx, {
        category: 'model_output',
        code: 'INVALID_SCHEMA',
        summary: `Translation row #${idx + 1} was not a valid object (received ${typeof item}).`,
        hint: 'This is a model formatting issue. Try running the translation again.',
        httpStatus: 502,
        interactionStatus,
        finishReason: stopReason,
        outputChars,
        stepSummary,
        responsePreview: createPreview(rawText, false),
      });
    }

    const row = item as Record<string, unknown>;
    const missing = ['arabic', 'transliteration', 'english'].filter(k => typeof row[k] !== 'string');
    if (missing.length > 0) {
      throw makeError(ctx, {
        category: 'model_output',
        code: 'INVALID_SCHEMA',
        summary: `Translation row #${idx + 1} is missing required text field(s): ${missing.join(', ')}.`,
        hint: 'This is a model formatting issue. Try running the translation again.',
        httpStatus: 502,
        interactionStatus,
        finishReason: stopReason,
        outputChars,
        stepSummary,
        rawError: `Present keys on row #${idx + 1}: ${Object.keys(row).join(', ') || '(none)'}`,
        responsePreview: createPreview(rawText, false),
      });
    }

    return {
      arabic: row.arabic as string,
      transliteration: row.transliteration as string,
      english: row.english as string,
    };
  });
};

const countParagraphs = (text: string): number => {
  return text
    .trim()
    .split(/\r?\n\s*\r?\n+/)
    .filter(part => part.trim().length > 0).length;
};

export const handleTranslateText = async (text: unknown): Promise<{ status: number; body: { pairs: TranslationPair[] } | { error: TranslationErrorDetails } }> => {
  const rawStr = typeof text === 'string' ? text : '';
  const ctx: RunContext = {
    inputChars: rawStr.length,
    inputParagraphs: rawStr.trim() ? countParagraphs(rawStr) : 0,
    startedAt: Date.now(),
    attempts: 0,
  };

  if (typeof text !== 'string' || !text.trim()) {
    const err = makeError(ctx, {
      category: 'input',
      code: 'EMPTY_INPUT',
      summary: 'Please enter some Arabic text to translate.',
      httpStatus: 400,
    });
    return { status: 400, body: { error: err.details } };
  }

  try {
    const interaction = await callGeminiWithRetry(text, ctx);
    const pairs = parseAndValidateResponse(interaction, ctx);
    return { status: 200, body: { pairs } };
  } catch (err) {
    const detailed = extractUpstreamError(err, ctx);
    console.error('Translation error:', JSON.stringify(detailed.details));
    const status =
      detailed.details.httpStatus && detailed.details.httpStatus >= 400
        ? detailed.details.httpStatus
        : 500;
    return { status, body: { error: detailed.details } };
  }
};

interface ServerlessReq {
  method?: string;
  body?: unknown;
  on?: (event: string, listener: (chunk: Buffer | string) => void) => void;
}

interface ServerlessRes {
  setHeader?: (name: string, value: string) => void;
  status: (code: number) => ServerlessRes;
  json: (payload: unknown) => void;
}

const readBody = async (req: ServerlessReq): Promise<Record<string, unknown>> => {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (typeof req.on === 'function') {
    const chunks: string[] = [];
    await new Promise<void>((resolve, reject) => {
      req.on!('data', chunk => chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8')));
      req.on!('end', () => resolve());
      req.on!('error', reject);
    });
    const raw = chunks.join('');
    if (raw.trim()) {
      try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      } catch {
        return {};
      }
    }
  }
  return {};
};

export default async function handler(req: ServerlessReq, res: ServerlessRes): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader?.('Allow', 'POST');
    res.status(405).json({
      error: {
        category: 'server',
        categoryLabel: CATEGORY_LABELS.server,
        code: 'METHOD_NOT_ALLOWED',
        summary: `Expected a POST request to /api/translate, received ${req.method ?? 'unknown'}.`,
        httpStatus: 405,
      } satisfies TranslationErrorDetails,
    });
    return;
  }

  let body: Record<string, unknown> = {};
  try {
    body = await readBody(req);
  } catch (readErr) {
    res.status(400).json({
      error: {
        category: 'input',
        categoryLabel: CATEGORY_LABELS.input,
        code: 'INVALID_REQUEST_BODY',
        summary: 'Could not read the translation request body.',
        httpStatus: 400,
        rawError: readErr instanceof Error ? readErr.message : String(readErr),
      } satisfies TranslationErrorDetails,
    });
    return;
  }

  const result = await handleTranslateText(body.text);
  res.status(result.status).json(result.body);
}
