import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  FileCode2,
  FileUp,
  Loader2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  ImportedSourceSystem,
  PromptCompressionStats,
  PromptMode,
} from '../types/astro';
import { ImportFileFormat } from '../data/importedReportParser';

export type ImportPromptVariant = 'cleansed' | 'condensed' | 'original';

export interface CopiedPromptBannerInfo {
  condensedPrompt: string;
  originalLength: number;
  condensedLength: number;
  savedPercent: number;
  suggestedTitle?: string;
  originalPrompt?: string;
  cleansedPrompt?: string;
  stats?: PromptCompressionStats;
  isCompressingCleansed?: boolean;
  compressError?: string | null;
  activeCopyMode?: ImportPromptVariant;
}

interface LastImportSummary {
  title: string;
  format: ImportFileFormat;
  source: ImportedSourceSystem;
  matchedFields: string[];
}

interface ImportReportModalProps {
  isOpen: boolean;
  copiedPromptInfo?: CopiedPromptBannerInfo | null;
  targetThreadTitle?: string;
  existingReportLabels?: string[];
  onClose: () => void;
  onImportContent: (params: {
    rawContent: string;
    fileName?: string;
    preferredSource: ImportedSourceSystem | 'auto';
    customTitle?: string;
    useStagedCardContext?: boolean;
    promptMode?: PromptMode;
    promptStats?: PromptCompressionStats;
    cleansedPromptPreview?: string;
  }) => LastImportSummary;
}

const SOURCE_OPTIONS: Array<{ id: ImportedSourceSystem | 'auto'; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'gemini', label: 'Gemini' },
  { id: 'chatgpt', label: 'ChatGPT' },
  { id: 'claude', label: 'Claude' },
  { id: 'copilot', label: 'Copilot' },
  { id: 'other', label: 'Other' },
];

export const ImportReportModal: React.FC<ImportReportModalProps> = ({
  isOpen,
  copiedPromptInfo,
  targetThreadTitle,
  existingReportLabels,
  onClose,
  onImportContent,
}) => {
  const [sourceChoice, setSourceChoice] = useState<ImportedSourceSystem | 'auto'>('auto');
  const [manualPromptMode, setManualPromptMode] = useState<PromptMode>('original');
  const [promptVariant, setPromptVariant] = useState<ImportPromptVariant>('cleansed');
  const [userPickedVariant, setUserPickedVariant] = useState(false);
  const [showDedupeNotes, setShowDedupeNotes] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [showPromptText, setShowPromptText] = useState(false);
  const [copiedAgain, setCopiedAgain] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setImportError(null);
      setShowPromptText(false);
      setShowDedupeNotes(false);
      setCopiedAgain(false);
      setUserPickedVariant(false);
      setManualPromptMode('original');
      setPromptVariant(
        copiedPromptInfo?.activeCopyMode ||
          (copiedPromptInfo?.cleansedPrompt ? 'cleansed' : 'condensed')
      );
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !copiedPromptInfo || userPickedVariant) return;
    if (copiedPromptInfo.cleansedPrompt) {
      setPromptVariant('cleansed');
    } else if (copiedPromptInfo.compressError) {
      setPromptVariant('condensed');
    }
  }, [isOpen, copiedPromptInfo?.cleansedPrompt, copiedPromptInfo?.compressError, userPickedVariant]);

  if (!isOpen) return null;

  const getActivePromptText = (): string => {
    if (!copiedPromptInfo) return '';
    if (promptVariant === 'cleansed' && copiedPromptInfo.cleansedPrompt) {
      return copiedPromptInfo.cleansedPrompt;
    }
    if (promptVariant === 'original' && copiedPromptInfo.originalPrompt) {
      return copiedPromptInfo.originalPrompt;
    }
    return copiedPromptInfo.condensedPrompt;
  };

  const resolvedPromptModeForImport: PromptMode = copiedPromptInfo
    ? promptVariant === 'cleansed' && Boolean(copiedPromptInfo.cleansedPrompt)
      ? 'cleansed'
      : 'original'
    : manualPromptMode;

  const handleSelectVariant = async (variant: ImportPromptVariant) => {
    setUserPickedVariant(true);
    setPromptVariant(variant);
    if (!copiedPromptInfo) return;
    const text =
      variant === 'cleansed'
        ? copiedPromptInfo.cleansedPrompt
        : variant === 'original'
        ? copiedPromptInfo.originalPrompt
        : copiedPromptInfo.condensedPrompt;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAgain(true);
      window.setTimeout(() => setCopiedAgain(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyAgain = async () => {
    const text = getActivePromptText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAgain(true);
      window.setTimeout(() => setCopiedAgain(false), 2000);
    } catch {
      // fallback ignore
    }
  };

  const processFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setImportError(null);

    const files = Array.from(fileList);
    const errors: string[] = [];
    let importedCount = 0;

    for (const file of files) {
      try {
        const text = await file.text();
        onImportContent({
          rawContent: text,
          fileName: file.name,
          preferredSource: sourceChoice,
          customTitle: files.length === 1 ? customTitle : undefined,
          useStagedCardContext: Boolean(copiedPromptInfo),
          promptMode: resolvedPromptModeForImport,
          promptStats:
            resolvedPromptModeForImport === 'cleansed' ? copiedPromptInfo?.stats : undefined,
          cleansedPromptPreview: copiedPromptInfo?.cleansedPrompt,
        });
        importedCount += 1;
      } catch (err: unknown) {
        errors.push(
          `${file.name}: ${err instanceof Error ? err.message : 'Unable to parse file'}`
        );
      }
    }

    if (errors.length > 0) {
      setImportError(errors.join(' · '));
      return;
    }

    if (importedCount > 0) {
      setCustomTitle('');
      setPastedText('');
      setShowPasteBox(false);
      onClose();
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    void processFiles(e.dataTransfer.files);
  };

  const handlePasteImport = () => {
    setImportError(null);
    if (!pastedText.trim()) {
      setImportError('Paste Markdown, HTML, or JSON output before importing.');
      return;
    }
    try {
      onImportContent({
        rawContent: pastedText,
        fileName: undefined,
        preferredSource: sourceChoice,
        customTitle,
        useStagedCardContext: Boolean(copiedPromptInfo),
        promptMode: resolvedPromptModeForImport,
        promptStats:
          resolvedPromptModeForImport === 'cleansed' ? copiedPromptInfo?.stats : undefined,
        cleansedPromptPreview: copiedPromptInfo?.cleansedPrompt,
      });
      setPastedText('');
      setCustomTitle('');
      setShowPasteBox(false);
      onClose();
    } catch (err: unknown) {
      setImportError(
        err instanceof Error ? err.message : 'Unable to parse pasted output.'
      );
    }
  };

  const activeText = getActivePromptText();

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 dark:bg-black/65 backdrop-blur-md flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Import External Report"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white/95 dark:bg-[#121620]/90 backdrop-blur-2xl border border-slate-900/12 dark:border-white/15 rounded-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_28px_80px_rgba(15,23,42,0.22)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_28px_80px_rgba(0,0,0,0.68)] overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-900/10 dark:border-white/10 bg-slate-900/[0.02] dark:bg-white/[0.025] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#111827] dark:text-[#EDEFF5] truncate">
              {targetThreadTitle ? 'Add Report to Thread' : 'Import External Report'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-[#98A0B2] mt-0.5 truncate">
              {targetThreadTitle
                ? `Add another provider report (ChatGPT, Claude, Gemini, Copilot) to "${targetThreadTitle}".`
                : copiedPromptInfo
                ? 'Run the copied prompt in ChatGPT, Claude, Gemini, or Copilot, then upload the .md report here.'
                : 'Upload a saved .md or .html report generated in ChatGPT, Claude, Gemini, or Copilot.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="p-1.5 rounded-lg text-slate-500 dark:text-[#98A0B2] hover:text-[#111827] dark:hover:text-[#EDEFF5] hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.06] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Prompt Copy & Switcher (when launched via Import Card) */}
          {copiedPromptInfo && (
            <div className="rounded-xl border border-emerald-300 dark:border-emerald-400/30 bg-emerald-50 dark:bg-emerald-500/[0.08] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                  {copiedPromptInfo.isCompressingCleansed ? (
                    <>
                      <Loader2 className="w-4 h-4 shrink-0 animate-spin text-emerald-600 dark:text-emerald-400" />
                      <span>Preparing Cleansed Prompt via Python...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span>
                        {promptVariant === 'cleansed' && copiedPromptInfo.cleansedPrompt
                          ? 'Cleansed Prompt (Python Add-On) Copied'
                          : promptVariant === 'original'
                          ? 'Original (Non-Cleansed) Prompt Ready'
                          : 'Condensed Prompt Copied to Clipboard'}
                      </span>
                    </>
                  )}
                </div>

                {promptVariant === 'cleansed' && copiedPromptInfo.stats ? (
                  <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                    {copiedPromptInfo.stats.sentTokens.toLocaleString()} tok ·{' '}
                    {copiedPromptInfo.stats.savedPercent >= 0
                      ? `-${copiedPromptInfo.stats.savedPercent}%`
                      : `+${Math.abs(copiedPromptInfo.stats.savedPercent)}%`}
                  </span>
                ) : (
                  <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                    {activeText.length.toLocaleString()} chars
                  </span>
                )}
              </div>

              {/* Variant Selector: Cleansed (Python Add-On) | Condensed | Original (Non-Cleansed) */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={!copiedPromptInfo.cleansedPrompt && !copiedPromptInfo.isCompressingCleansed}
                  onClick={() => void handleSelectVariant('cleansed')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border inline-flex items-center gap-1 transition-colors disabled:opacity-45 ${
                    promptVariant === 'cleansed'
                      ? 'border-emerald-500/60 bg-emerald-600 text-white dark:bg-emerald-500 dark:text-[#0d1411] font-semibold'
                      : 'border-slate-900/12 dark:border-white/15 bg-white/80 dark:bg-black/25 text-slate-700 dark:text-[#C8CEDB] hover:bg-white dark:hover:bg-black/40'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>
                    Cleansed (Python)
                    {copiedPromptInfo.stats
                      ? copiedPromptInfo.stats.savedPercent >= 0
                        ? ` · -${copiedPromptInfo.stats.savedPercent}%`
                        : ` · +${Math.abs(copiedPromptInfo.stats.savedPercent)}%`
                      : ''}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleSelectVariant('condensed')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                    promptVariant === 'condensed'
                      ? 'border-[#B47B1E]/60 bg-[#D4A853] text-[#111318] font-semibold'
                      : 'border-slate-900/12 dark:border-white/15 bg-white/80 dark:bg-black/25 text-slate-700 dark:text-[#C8CEDB] hover:bg-white dark:hover:bg-black/40'
                  }`}
                >
                  Condensed · -{copiedPromptInfo.savedPercent}%
                </button>

                {copiedPromptInfo.originalPrompt && (
                  <button
                    type="button"
                    onClick={() => void handleSelectVariant('original')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                      promptVariant === 'original'
                        ? 'border-slate-900/40 dark:border-white/40 bg-slate-800 text-white dark:bg-white dark:text-[#111318] font-semibold'
                        : 'border-slate-900/12 dark:border-white/15 bg-white/80 dark:bg-black/25 text-slate-700 dark:text-[#C8CEDB] hover:bg-white dark:hover:bg-black/40'
                    }`}
                  >
                    Original (Non-Cleansed)
                  </button>
                )}
              </div>

              {copiedPromptInfo.compressError && (
                <p className="text-[11px] text-amber-800 dark:text-amber-300">
                  Python add-on unavailable ({copiedPromptInfo.compressError}); condensed prompt is ready to use.
                </p>
              )}

              <p className="text-[11px] text-emerald-800/90 dark:text-emerald-200/85 leading-relaxed">
                Includes full Natal Baseline, Past Transits, Past Event Narrative, Future Transits, and Future Question. Paste it into ChatGPT, Claude, Gemini, or Copilot, upload the first <span className="font-mono font-semibold">.md</span> report below, and add additional provider reports one by one inside the thread.
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyAgain()}
                  className="px-2.5 py-1 rounded-lg border border-emerald-500/35 bg-white/80 dark:bg-black/25 hover:bg-white dark:hover:bg-black/40 text-[11px] font-medium text-emerald-800 dark:text-emerald-200 inline-flex items-center gap-1.5 transition-colors"
                >
                  {copiedAgain ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy Active Prompt</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowPromptText((v) => !v)}
                  className="px-2.5 py-1 rounded-lg border border-slate-900/12 dark:border-white/15 bg-white/75 dark:bg-white/[0.04] hover:bg-white dark:hover:bg-white/[0.08] text-[11px] font-medium text-slate-700 dark:text-[#C8CEDB] transition-colors"
                >
                  {showPromptText ? 'Hide Prompt' : 'Inspect Prompt'}
                </button>
                {copiedPromptInfo.stats?.removedCategories &&
                  copiedPromptInfo.stats.removedCategories.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowDedupeNotes((v) => !v)}
                      className="px-2.5 py-1 rounded-lg border border-slate-900/12 dark:border-white/15 bg-white/75 dark:bg-white/[0.04] hover:bg-white dark:hover:bg-white/[0.08] text-[11px] font-medium text-slate-700 dark:text-[#C8CEDB] transition-colors"
                    >
                      {showDedupeNotes ? 'Hide Clean Notes' : 'Cleansed Notes'}
                    </button>
                  )}
              </div>

              {showDedupeNotes && copiedPromptInfo.stats?.removedCategories && (
                <div className="rounded-lg border border-emerald-500/25 bg-white/80 dark:bg-black/30 p-2.5 space-y-1 text-[11px] font-mono text-slate-700 dark:text-[#C8CEDB]">
                  <div className="text-[10px] uppercase tracking-wider text-emerald-700 dark:text-emerald-300 font-semibold">
                    Python Add-On Deduplication Notes ({copiedPromptInfo.stats.roundTripVerified ? 'Lossless Verified' : 'Deduped'})
                  </div>
                  {copiedPromptInfo.stats.removedCategories.map((cat) => (
                    <div key={cat.category} className="flex items-center justify-between gap-2">
                      <span className="truncate">{cat.category}</span>
                      <span className="text-emerald-700 dark:text-emerald-300 shrink-0 tabular-nums">
                        -{cat.tokens} tok ({cat.lines} lines)
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {showPromptText && (
                <pre className="max-h-48 overflow-y-auto rounded-lg border border-slate-900/10 dark:border-white/10 bg-white/90 dark:bg-black/35 p-3 text-[11px] font-mono leading-relaxed text-slate-800 dark:text-[#C8CEDB] whitespace-pre-wrap break-words select-all">
                  {activeText}
                </pre>
              )}
            </div>
          )}

          {targetThreadTitle && existingReportLabels && existingReportLabels.length > 0 && (
            <div className="rounded-xl border border-slate-900/10 dark:border-white/10 bg-slate-900/[0.03] dark:bg-white/[0.03] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-600 dark:text-[#98A0B2]">
                Already in this thread:
              </span>
              <span className="font-mono font-medium text-[#9A6712] dark:text-[#D4A853]">
                {existingReportLabels.join(' · ')}
              </span>
            </div>
          )}

          {/* Prompt Flow Tag (for manual uploads without Import Card banner) */}
          {!copiedPromptInfo && !targetThreadTitle && (
            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-[#98A0B2]">
                Prompt Flow Used Externally
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl border border-slate-900/10 dark:border-white/10 bg-slate-900/[0.035] dark:bg-white/[0.03]">
                <button
                  type="button"
                  onClick={() => setManualPromptMode('original')}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-medium transition-colors ${
                    manualPromptMode === 'original'
                      ? 'bg-[#D4A853] text-[#111318] font-semibold'
                      : 'text-slate-600 dark:text-[#98A0B2] hover:text-[#111827] dark:hover:text-[#EDEFF5] hover:bg-white/70 dark:hover:bg-white/[0.05]'
                  }`}
                >
                  Original (Non-Cleansed)
                </button>
                <button
                  type="button"
                  onClick={() => setManualPromptMode('cleansed')}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-medium transition-colors ${
                    manualPromptMode === 'cleansed'
                      ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-[#0d1411] font-semibold'
                      : 'text-slate-600 dark:text-[#98A0B2] hover:text-[#111827] dark:hover:text-[#EDEFF5] hover:bg-white/70 dark:hover:bg-white/[0.05]'
                  }`}
                >
                  Cleansed (Python Add-On)
                </button>
              </div>
            </div>
          )}

          {/* Source System Selector */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-slate-600 dark:text-[#98A0B2]">
              Source Provider
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-1 rounded-xl border border-slate-900/10 dark:border-white/10 bg-slate-900/[0.035] dark:bg-white/[0.03]">
              {SOURCE_OPTIONS.map((opt) => {
                const active = sourceChoice === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSourceChoice(opt.id)}
                    className={`py-1.5 px-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[#D4A853] text-[#111318] font-semibold'
                        : 'text-slate-600 dark:text-[#98A0B2] hover:text-[#111827] dark:hover:text-[#EDEFF5] hover:bg-white/70 dark:hover:bg-white/[0.05]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Custom Thread Title (only when creating a new imported thread) */}
          {!targetThreadTitle && (
            <div className="space-y-1.5">
              <label
                htmlFor="import-thread-title"
                className="block text-[11px] font-medium text-slate-600 dark:text-[#98A0B2]"
              >
                Thread Title (optional)
              </label>
              <input
                id="import-thread-title"
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder={
                  copiedPromptInfo?.suggestedTitle
                    ? `Default: ${copiedPromptInfo.suggestedTitle}`
                    : 'Auto-detect from card, heading, or filename'
                }
                className="w-full bg-white/85 dark:bg-white/[0.04] border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-xl px-3 py-2 text-xs text-[#111827] dark:text-[#EDEFF5] placeholder-slate-400 dark:placeholder-[#5B6273] outline-none transition-colors"
              />
            </div>
          )}

          {/* Drag & Drop Upload Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!isDragging) setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragging(false);
            }}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`cursor-pointer rounded-2xl border border-dashed p-5 text-center space-y-2.5 transition-all ${
              isDragging
                ? 'border-[#B47B1E] dark:border-[#D4A853] bg-[#D4A853]/15 dark:bg-[#D4A853]/12'
                : 'border-slate-900/20 dark:border-white/20 bg-white/65 dark:bg-white/[0.025] hover:border-[#B47B1E]/70 dark:hover:border-[#D4A853]/60 hover:bg-white/90 dark:hover:bg-white/[0.045]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".md,.markdown,.html,.htm,.txt,.json,text/markdown,text/html,text/plain,application/json"
              onChange={(e) => {
                void processFiles(e.target.files);
                e.currentTarget.value = '';
              }}
              className="hidden"
            />
            <div className="w-10 h-10 rounded-xl border border-[#B47B1E]/35 dark:border-[#D4A853]/35 bg-[#D4A853]/15 dark:bg-[#D4A853]/10 text-[#9A6712] dark:text-[#D4A853] flex items-center justify-center mx-auto">
              <FileUp className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="text-xs font-semibold text-[#111827] dark:text-[#EDEFF5]">
                Drop .md or .html report file here
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#8E95A5] inline-flex items-center gap-1.5 justify-center">
                <FileCode2 className="w-3.5 h-3.5 text-[#9A6712] dark:text-[#D4A853]" />
                <span>Preferred: .md · Also accepts .html, .txt, .json</span>
              </p>
            </div>
            <div className="pt-1">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D4A853] text-[#111318] text-xs font-semibold shadow-sm">
                <Upload className="w-3.5 h-3.5" />
                Choose File to Import
              </span>
            </div>
          </div>

          {/* Direct Paste Toggle */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                setShowPasteBox((v) => !v);
                setImportError(null);
              }}
              className="w-full py-2 px-3 rounded-xl border border-slate-900/12 dark:border-white/12 bg-white/75 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.06] text-xs font-medium text-slate-700 dark:text-[#C8CEDB] hover:text-[#111827] dark:hover:text-[#EDEFF5] inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <ClipboardPaste className="w-3.5 h-3.5 text-[#9A6712] dark:text-[#D4A853]" />
              <span>{showPasteBox ? 'Hide Paste Box' : 'Or Paste Response Text'}</span>
            </button>

            {showPasteBox && (
              <div className="rounded-xl border border-slate-900/12 dark:border-white/12 bg-white/80 dark:bg-white/[0.03] p-3 space-y-2.5">
                <textarea
                  rows={7}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="Paste the Markdown, HTML, or JSON response generated in Claude or ChatGPT..."
                  className="w-full bg-slate-900/[0.03] dark:bg-black/25 border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg px-2.5 py-2 text-[11px] font-mono leading-relaxed text-[#111827] dark:text-[#EDEFF5] placeholder-slate-400 dark:placeholder-[#5B6273] outline-none resize-y"
                />
                <button
                  type="button"
                  onClick={handlePasteImport}
                  disabled={!pastedText.trim()}
                  className="w-full py-2 px-3 rounded-lg bg-[#D4A853] hover:bg-[#DFB96B] disabled:opacity-40 text-[#111318] text-xs font-semibold transition-colors"
                >
                  Import &amp; Open Report
                </button>
              </div>
            )}
          </div>

          {importError && (
            <div className="rounded-xl border border-red-300 dark:border-red-400/30 bg-red-50 dark:bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-200 leading-relaxed">
              {importError}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
