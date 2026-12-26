
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { translateAndAlignText, TranslationError } from './services/geminiService';
import type { TranslationProgress } from './services/geminiService';
import { exportToWord } from './services/pdfService';
import type { TranslationErrorCategory, TranslationErrorDetails, TranslationPair } from './types';

// --- Helper & UI Components ---

const Header: React.FC = () => (
  <header className="w-full bg-slate-800 text-white p-4 text-center shadow-md">
    <h1 className="text-2xl font-bold">Arabic Text Aligner & Translator</h1>
    <p className="text-sm text-slate-300">Translate, Transliterate, Align, and Export to Word</p>
  </header>
);

interface LoaderProps {
  progress: TranslationProgress | null;
  onCancel: () => void;
}
const Loader: React.FC<LoaderProps> = ({ progress, onCancel }) => {
  const [msgIndex, setMsgIndex] = useState(0);
  const messages = [
    "Analyzing Arabic text structure...",
    "Translating with high precision...",
    "Transliterating English into Arabic script...",
    "Aligning 3-column side-by-side view...",
    "Polishing the output...",
    "Almost there..."
  ];

  useEffect(() => {
    const interval = setInterval(() => {
      setMsgIndex((prev) => (prev + 1) % messages.length);
    }, 1500);
    return () => clearInterval(interval);
  }, []);

  const isChunked = progress && progress.totalChunks > 1;
  const pct = isChunked
    ? Math.max(6, Math.round((progress.completedChunks / progress.totalChunks) * 100))
    : 0;

  return (
    <div className="w-full max-w-md flex flex-col items-center justify-center space-y-4 p-8 animate-in fade-in duration-500">
      <div className="relative">
        <div className="w-16 h-16 border-4 border-blue-100 border-solid rounded-full"></div>
        <div className="absolute top-0 left-0 w-16 h-16 border-4 border-blue-600 border-t-transparent border-solid rounded-full animate-spin"></div>
      </div>
      <div className="text-center space-y-1">
        <p className="text-slate-700 font-medium transition-all duration-300">
          {isChunked
            ? `Translating ${progress.totalParagraphs} paragraphs in ${progress.totalChunks} parallel sections...`
            : messages[msgIndex]}
        </p>
        {isChunked && (
          <p className="text-xs text-slate-500">
            {progress.completedChunks} of {progress.totalChunks} sections complete
          </p>
        )}
      </div>
      {isChunked && (
        <div className="w-full h-2 bg-blue-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-blue-600 rounded-full transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
      <button
        type="button"
        onClick={onCancel}
        className="text-xs font-medium text-slate-500 hover:text-slate-800 px-3 py-1 rounded border border-slate-200 hover:bg-slate-100 transition-colors"
      >
        Cancel
      </button>
    </div>
  );
};

interface TranslationTableProps {
  data: TranslationPair[];
}
const TranslationTable: React.FC<TranslationTableProps> = ({ data }) => (
  <div className="w-full max-w-6xl mx-auto overflow-hidden rounded-lg shadow-lg border border-slate-200 animate-in slide-in-from-bottom-4 duration-700">
    <table className="min-w-full bg-white table-fixed">
      <thead>
        <tr className="bg-slate-100 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-600">
          <th className="w-[30%] py-3 px-6 text-right">Arabic Original</th>
          <th className="w-[35%] py-3 px-6 text-right">English (Transliterated to Arabic)</th>
          <th className="w-[35%] py-3 px-6 text-left">English Translation</th>
        </tr>
      </thead>
      <tbody className="text-slate-700 divide-y divide-slate-200">
        {data.map((pair, index) => (
          <tr key={index} className="hover:bg-slate-50 transition-colors duration-150">
            <td 
              className="w-[30%] py-4 px-6 text-right align-top font-serif whitespace-pre-wrap text-lg leading-relaxed text-slate-900" 
              dir="rtl" 
              lang="ar"
            >
              {pair.arabic}
            </td>
            <td 
              className="w-[35%] py-4 px-6 text-right align-top font-serif whitespace-pre-wrap text-lg leading-relaxed text-slate-700 bg-slate-50/60" 
              dir="rtl" 
              lang="ar"
            >
              {pair.transliteration}
            </td>
            <td 
              className="w-[35%] py-4 px-6 text-left align-top whitespace-pre-wrap text-lg leading-relaxed text-slate-800"
              dir="ltr"
              lang="en"
            >
              {pair.english}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

interface ErrorState {
  message: string;
  details?: TranslationErrorDetails;
}

const getCategoryStyles = (category?: TranslationErrorCategory) => {
  switch (category) {
    case 'input':
      return {
        container: 'bg-amber-50 border-amber-300 text-amber-950',
        badge: 'bg-amber-200 text-amber-900',
        hint: 'text-amber-800',
        panel: 'bg-white/80 border-amber-200 text-amber-950',
        label: 'text-amber-900/75',
      };
    case 'model_service':
      return {
        container: 'bg-orange-50 border-orange-300 text-orange-950',
        badge: 'bg-orange-200 text-orange-900',
        hint: 'text-orange-800',
        panel: 'bg-white/80 border-orange-200 text-orange-950',
        label: 'text-orange-900/75',
      };
    case 'network':
      return {
        container: 'bg-slate-100 border-slate-300 text-slate-900',
        badge: 'bg-slate-200 text-slate-800',
        hint: 'text-slate-700',
        panel: 'bg-white border-slate-200 text-slate-900',
        label: 'text-slate-500',
      };
    default:
      return {
        container: 'bg-red-50 border-red-200 text-red-950',
        badge: 'bg-red-200 text-red-900',
        hint: 'text-red-800',
        panel: 'bg-white/80 border-red-200 text-red-950',
        label: 'text-red-900/75',
      };
  }
};

const formatDuration = (ms?: number) => {
  if (ms === undefined) return undefined;
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
};

const ErrorNotice: React.FC<{ error: ErrorState }> = ({ error }) => {
  const [copied, setCopied] = useState(false);
  const d = error.details;
  const styles = getCategoryStyles(d?.category);

  const handleCopy = () => {
    if (!d) return;
    const lines = [
      `Category: ${d.categoryLabel}`,
      `Summary: ${d.summary}`,
      d.hint ? `Hint: ${d.hint}` : null,
      `Code: ${d.code}`,
      d.httpStatus !== undefined ? `HTTP Status: ${d.httpStatus}` : null,
      d.model ? `Model: ${d.model}` : null,
      d.attempts !== undefined ? `Attempts: ${d.attempts}` : null,
      d.elapsedMs !== undefined ? `Elapsed: ${formatDuration(d.elapsedMs)}` : null,
      d.inputChars !== undefined ? `Input Size: ${d.inputChars} chars (${d.inputParagraphs ?? 0} paragraphs)` : null,
      d.interactionStatus ? `Interaction Status: ${d.interactionStatus}` : null,
      d.finishReason ? `Stop/Finish Reason: ${d.finishReason}` : null,
      d.blockReason ? `Block Reason: ${d.blockReason}` : null,
      d.outputChars !== undefined ? `Output Size: ${d.outputChars} chars` : null,
      d.stepSummary ? `Steps: ${d.stepSummary}` : null,
      d.rawError ? `Error Detail: ${d.rawError}` : null,
      d.responsePreview ? `Model Output Excerpt:\n${d.responsePreview}` : null,
    ].filter(Boolean);

    navigator.clipboard?.writeText(lines.join('\n')).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  };

  const contextItems: Array<{ label: string; value: string }> = d
    ? [
        { label: 'Source', value: d.categoryLabel },
        { label: 'Reason Code', value: d.code },
        d.httpStatus !== undefined ? { label: 'HTTP Status', value: String(d.httpStatus) } : null,
        d.model ? { label: 'Model', value: d.model } : null,
        d.attempts !== undefined && d.attempts > 0 ? { label: 'Attempts', value: String(d.attempts) } : null,
        d.elapsedMs !== undefined ? { label: 'Elapsed', value: formatDuration(d.elapsedMs) ?? '' } : null,
        d.inputChars !== undefined
          ? {
              label: 'Input Size',
              value: `${d.inputChars.toLocaleString()} chars · ${d.inputParagraphs ?? 0} ${d.inputParagraphs === 1 ? 'paragraph' : 'paragraphs'}`,
            }
          : null,
        d.interactionStatus ? { label: 'Run Status', value: d.interactionStatus } : null,
        d.finishReason ? { label: 'Stop Reason', value: d.finishReason } : null,
        d.blockReason ? { label: 'Block Reason', value: d.blockReason } : null,
        d.outputChars !== undefined ? { label: 'Output Size', value: `${d.outputChars.toLocaleString()} chars` } : null,
        d.stepSummary ? { label: 'Output Steps', value: d.stepSummary } : null,
      ].filter((item): item is { label: string; value: string } => Boolean(item && item.value))
    : [];

  return (
    <div
      className={`w-full max-w-4xl border px-6 py-5 rounded-xl my-4 shadow-sm animate-in fade-in space-y-3 ${styles.container}`}
      role="alert"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          {d?.categoryLabel && (
            <span className={`inline-block text-xs font-bold uppercase tracking-wide px-2.5 py-0.5 rounded ${styles.badge}`}>
              {d.categoryLabel}
            </span>
          )}
          <p className="font-semibold text-base leading-snug">
            {error.message}
          </p>
        </div>
        {d && (
          <button
            type="button"
            onClick={handleCopy}
            className="text-xs font-medium px-3 py-1.5 rounded-md border border-current/20 bg-white/60 hover:bg-white transition-colors shrink-0"
          >
            {copied ? 'Copied' : 'Copy details'}
          </button>
        )}
      </div>

      {d?.hint && (
        <p className={`text-sm leading-relaxed ${styles.hint}`}>{d.hint}</p>
      )}

      {d && (contextItems.length > 0 || d.rawError || d.responsePreview) && (
        <div className={`border rounded-lg p-3.5 space-y-3 text-xs ${styles.panel}`}>
          {contextItems.length > 0 && (
            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2">
              {contextItems.map((item) => (
                <div key={item.label} className="min-w-0">
                  <dt className={`text-[11px] font-medium uppercase tracking-wide ${styles.label}`}>
                    {item.label}
                  </dt>
                  <dd className="font-mono font-semibold break-words mt-0.5">{item.value}</dd>
                </div>
              ))}
            </dl>
          )}

          {d.rawError && (
            <div className="pt-2 border-t border-current/10">
              <div className={`text-[11px] font-medium uppercase tracking-wide mb-1 ${styles.label}`}>
                Exact Error Detail
              </div>
              <pre className="font-mono whitespace-pre-wrap break-words text-xs leading-relaxed">
                {d.rawError}
              </pre>
            </div>
          )}

          {d.responsePreview && (
            <div className="pt-2 border-t border-current/10">
              <div className={`text-[11px] font-medium uppercase tracking-wide mb-1 ${styles.label}`}>
                Model Output Excerpt
              </div>
              <pre
                dir="auto"
                className="font-mono whitespace-pre-wrap break-words text-xs leading-relaxed bg-slate-900/5 p-2.5 rounded border border-current/10 max-h-48 overflow-y-auto"
              >
                {d.responsePreview}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// --- Main App Component ---

const App: React.FC = () => {
  const [arabicText, setArabicText] = useState<string>('');
  const [translationPairs, setTranslationPairs] = useState<TranslationPair[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<ErrorState | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [progress, setProgress] = useState<TranslationProgress | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const paragraphCount = arabicText.trim()
    ? arabicText.trim().split(/\r?\n\s*\r?\n+/).filter((p) => p.trim().length > 0).length
    : 0;

  const handleCancel = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleTranslate = useCallback(async () => {
    if (!arabicText.trim()) {
      setError({
        message: "Please enter some Arabic text to translate.",
        details: {
          category: 'input',
          categoryLabel: 'Input Issue',
          code: 'EMPTY_INPUT',
          summary: 'Please enter some Arabic text to translate.',
        },
      });
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsLoading(true);
    setError(null);
    setProgress(null);
    setTranslationPairs([]);

    try {
      const result = await translateAndAlignText(arabicText, {
        signal: controller.signal,
        onProgress: setProgress,
      });
      setTranslationPairs(result);
    } catch (err) {
      if (err instanceof TranslationError) {
        if (err.details.code === 'CANCELLED') {
          setError(null);
        } else {
          setError({ message: err.message, details: err.details });
        }
      } else {
        setError({
          message: err instanceof Error ? err.message : "An unknown error occurred.",
        });
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsLoading(false);
      setProgress(null);
    }
  }, [arabicText]);

  const handleExport = () => {
    if (translationPairs.length === 0) {
      setError({ message: "There is nothing to export." });
      return;
    }
    setIsExporting(true);
    setError(null);
    try {
      exportToWord(translationPairs);
    } catch (err) {
      setError({
        message: err instanceof Error ? err.message : "An unknown error occurred during export.",
      });
    } finally {
      setTimeout(() => setIsExporting(false), 800);
    }
  };

  const titlePair = translationPairs.length > 0 ? translationPairs[0] : null;
  const tableData = translationPairs.length > 1 ? translationPairs.slice(1) : [];

  return (
    <div className="min-h-screen bg-slate-50 font-sans flex flex-col items-center">
      <Header />
      <main className="w-full flex-grow p-4 md:p-8 flex flex-col items-center">
        <div className="w-full max-w-4xl bg-white p-6 rounded-xl shadow-sm border border-slate-200 mb-8 transition-all hover:shadow-md">
          <h2 className="text-xl font-semibold text-slate-800 mb-4">Source Arabic Text</h2>
          <textarea
            value={arabicText}
            onChange={(e) => setArabicText(e.target.value)}
            placeholder="...أدخل النص العربي هنا (Enter Arabic text here...)"
            dir="rtl"
            lang="ar"
            className="w-full h-48 p-4 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200 text-right font-serif text-lg resize-y outline-none"
            disabled={isLoading}
          />
          <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
            <p className="text-xs text-slate-500">
              {arabicText.trim()
                ? `${arabicText.length.toLocaleString()} characters · ${paragraphCount} ${paragraphCount === 1 ? 'paragraph' : 'paragraphs'}`
                : 'Separate paragraphs with a blank line to align each section as its own row.'}
            </p>
            <button
              onClick={handleTranslate}
              disabled={isLoading || !arabicText.trim()}
              className="px-8 py-3 bg-blue-600 text-white font-bold rounded-lg shadow hover:bg-blue-700 active:scale-95 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-300 disabled:cursor-not-allowed transition-all duration-200 flex items-center justify-center"
            >
              {isLoading ? (
                <span className="flex items-center">
                  <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  Processing...
                </span>
              ) : (
                'Translate & Align'
              )}
            </button>
          </div>
        </div>

        {isLoading && <Loader progress={progress} onCancel={handleCancel} />}
        
        {error && <ErrorNotice error={error} />}

        {translationPairs.length > 0 && !isLoading && (
          <div className="w-full flex-grow flex flex-col items-center">
            {titlePair && (
              <div className="text-center mb-8 max-w-4xl px-4 animate-in fade-in slide-in-from-top-2 duration-500 space-y-4">
                <h2 className="text-3xl font-bold text-slate-900 whitespace-pre-wrap leading-tight underline decoration-slate-400 decoration-2 underline-offset-8 font-serif" dir="rtl" lang="ar">
                  {titlePair.arabic}
                </h2>
                {titlePair.transliteration && (
                  <>
                    <div className="w-24 h-1 bg-blue-500 mx-auto !my-5 rounded-full"></div>
                    <h2 className="text-3xl font-bold text-slate-900 whitespace-pre-wrap leading-tight underline decoration-slate-400 decoration-2 underline-offset-8 font-serif" dir="rtl" lang="ar">
                      {titlePair.transliteration}
                    </h2>
                  </>
                )}
                <div className="w-24 h-1 bg-blue-500 mx-auto !my-5 rounded-full"></div>
                <h2 className="text-3xl font-bold text-slate-900 whitespace-pre-wrap leading-tight underline decoration-slate-400 decoration-2 underline-offset-8" dir="ltr" lang="en">
                  {titlePair.english}
                </h2>
              </div>
            )}
            
            {tableData.length > 0 && <TranslationTable data={tableData} />}
            
            <div className="w-full max-w-4xl flex flex-col items-center justify-center mt-10 p-8 bg-white rounded-xl shadow-sm border border-slate-200 mb-12 animate-in fade-in delay-300">
              <h3 className="text-xl font-bold text-slate-800 mb-2">Ready to save?</h3>
              <p className="text-slate-500 mb-6">Download a professionally formatted 3-column Microsoft Word document.</p>
              <button
                onClick={handleExport}
                disabled={isExporting}
                className="px-10 py-4 bg-green-600 text-white font-bold rounded-xl shadow-lg hover:bg-green-700 active:scale-95 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500 disabled:bg-slate-300 disabled:cursor-not-allowed transition-all duration-200 flex items-center justify-center"
              >
                {isExporting ? (
                  <>
                    <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    Creating Document...
                  </>
                ) : (
                  <>
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 mr-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    Export to Word (.docx)
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </main>
      <footer className="w-full p-6 text-center text-slate-400 text-sm">
        &copy; {new Date().getFullYear()} Arabic Aligner & Translator
      </footer>
    </div>
  );
};

export default App;
