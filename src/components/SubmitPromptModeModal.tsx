import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { PromptCompressionStats, PromptMode } from '../types/astro';

export interface SubmitPromptPreviewData {
  cleanedCombinedPrompt: string;
  originalPrompt: string;
  stats: PromptCompressionStats;
}

interface SubmitPromptModeModalProps {
  isOpen: boolean;
  providerLabel: string;
  cardTitle: string;
  originalCharCount: number;
  originalTokenEstimate: number;
  previewData: SubmitPromptPreviewData | null;
  isLoadingPreview: boolean;
  previewError: string | null;
  onClose: () => void;
  onSelectMode: (mode: PromptMode, preview?: SubmitPromptPreviewData | null) => void;
}

export const SubmitPromptModeModal: React.FC<SubmitPromptModeModalProps> = ({
  isOpen,
  providerLabel,
  cardTitle,
  originalCharCount,
  originalTokenEstimate,
  previewData,
  isLoadingPreview,
  previewError,
  onClose,
  onSelectMode,
}) => {
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setShowDetails(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const stats = previewData?.stats;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 dark:bg-black/65 backdrop-blur-md flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Choose Prompt Mode for Submission"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white/95 dark:bg-[#121620]/95 backdrop-blur-2xl border border-slate-900/12 dark:border-white/15 rounded-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_28px_80px_rgba(15,23,42,0.24)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_28px_80px_rgba(0,0,0,0.72)] overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-900/10 dark:border-white/10 bg-slate-900/[0.02] dark:bg-white/[0.025] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#111827] dark:text-[#EDEFF5] truncate">
              Choose Prompt Flow for {providerLabel}
            </h2>
            <p className="text-xs text-slate-600 dark:text-[#98A0B2] mt-0.5 truncate">
              Card: <span className="font-medium text-[#111827] dark:text-[#EDEFF5]">{cardTitle || 'Magic Card'}</span> · Test Original vs Cleansed side by side
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close prompt flow selector"
            className="p-1.5 rounded-lg text-slate-500 dark:text-[#98A0B2] hover:text-[#111827] dark:hover:text-[#EDEFF5] hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.06] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Option 1: Original (Non-Cleansed) Prompt */}
            <div className="rounded-2xl border border-slate-900/12 dark:border-white/12 bg-slate-900/[0.02] dark:bg-white/[0.03] p-4 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111827] dark:text-[#EDEFF5]">
                    <FileText className="w-4 h-4 text-[#9A6712] dark:text-[#D4A853]" />
                    <span>Original (Non-Cleansed)</span>
                  </span>
                  <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md border border-slate-900/12 dark:border-white/15 bg-white/80 dark:bg-white/[0.05] text-slate-600 dark:text-[#98A0B2]">
                    Untouched
                  </span>
                </div>

                <p className="text-xs text-slate-600 dark:text-[#98A0B2] leading-relaxed">
                  Sends the exact 3-fold prompt from the original builder directly to {providerLabel} without running the cleanup script.
                </p>

                <div className="rounded-xl border border-slate-900/10 dark:border-white/10 bg-white/75 dark:bg-black/25 px-3 py-2 text-[11px] font-mono tabular-nums text-slate-700 dark:text-[#C8CEDB] space-y-0.5">
                  <div>
                    Chars:{' '}
                    <span className="font-semibold">
                      {(stats?.originalChars ?? originalCharCount).toLocaleString()}
                    </span>
                  </div>
                  <div>
                    Tokens:{' '}
                    <span className="font-semibold">
                      {stats
                        ? stats.originalTokens.toLocaleString()
                        : `~${originalTokenEstimate.toLocaleString()}`}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelectMode('original', previewData)}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-900/15 dark:border-white/15 bg-white hover:bg-slate-50 dark:bg-white/[0.07] dark:hover:bg-white/[0.12] text-xs font-semibold text-[#111827] dark:text-[#EDEFF5] transition-colors"
              >
                Submit Original Prompt
              </button>
            </div>

            {/* Option 2: Cleansed Prompt (Standalone Python Add-On) */}
            <div className="rounded-2xl border border-[#B47B1E]/45 dark:border-[#D4A853]/45 bg-[#D4A853]/[0.07] dark:bg-[#D4A853]/[0.06] p-4 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111827] dark:text-[#EDEFF5]">
                    <Sparkles className="w-4 h-4 text-[#9A6712] dark:text-[#D4A853]" />
                    <span>Cleansed (Python Add-On)</span>
                  </span>
                  {stats ? (
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md border border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 tabular-nums">
                      {stats.savedPercent >= 0
                        ? `-${stats.savedPercent}% tok`
                        : `+${Math.abs(stats.savedPercent)}% tok`}
                    </span>
                  ) : (
                    <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md border border-[#B47B1E]/35 dark:border-[#D4A853]/40 bg-[#D4A853]/15 text-[#9A6712] dark:text-[#D4A853]">
                      Add-On
                    </span>
                  )}
                </div>

                <p className="text-xs text-slate-600 dark:text-[#98A0B2] leading-relaxed">
                  Keeps original builder intact, pipes a separate copy through <span className="font-mono text-[11px]">compress_prompt_v2</span> (zero data loss), and sends the cleansed copy.
                </p>

                <div className="rounded-xl border border-slate-900/10 dark:border-white/10 bg-white/80 dark:bg-black/25 px-3 py-2 text-[11px] font-mono tabular-nums text-slate-700 dark:text-[#C8CEDB] min-h-[54px] flex flex-col justify-center">
                  {isLoadingPreview ? (
                    <div className="flex items-center gap-2 text-slate-500 dark:text-[#98A0B2]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#9A6712] dark:text-[#D4A853]" />
                      <span>Preparing cleansed copy via Python...</span>
                    </div>
                  ) : previewError ? (
                    <span className="text-red-600 dark:text-red-300 font-sans">
                      {previewError}
                    </span>
                  ) : stats ? (
                    <div className="space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span>
                          Chars: <span className="font-semibold text-emerald-700 dark:text-emerald-300">{stats.sentChars.toLocaleString()}</span>
                        </span>
                        <span className="text-slate-500 dark:text-[#7D8596]">
                          from {stats.originalChars.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span>
                          Tokens: <span className="font-semibold text-emerald-700 dark:text-emerald-300">{stats.sentTokens.toLocaleString()}</span>
                        </span>
                        <span className="text-slate-500 dark:text-[#7D8596]">
                          from {stats.originalTokens.toLocaleString()}
                        </span>
                      </div>
                      {stats.roundTripVerified && (
                        <div className="pt-0.5 flex items-center justify-end">
                          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Lossless Verified</span>
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <span>Ready to run Python cleanup on submit.</span>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={Boolean(previewError) || isLoadingPreview}
                onClick={() => onSelectMode('cleansed', previewData)}
                className="w-full py-2.5 px-4 rounded-xl bg-[#D4A853] hover:bg-[#DFB96B] disabled:opacity-45 text-[#111318] text-xs font-semibold transition-colors shadow-[0_6px_18px_rgba(212,168,83,0.25)]"
              >
                Submit Cleansed Prompt
              </button>
            </div>
          </div>

          {/* Optional Details / Deduplication Notes + Cleansed Prompt Preview */}
          {previewData && (
            <div className="rounded-xl border border-slate-900/10 dark:border-white/10 bg-slate-900/[0.02] dark:bg-white/[0.02] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowDetails((v) => !v)}
                className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-[#C8CEDB] hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.03] transition-colors"
              >
                <span>
                  Inspect Deduplication Log &amp; Cleansed Prompt Copy
                </span>
                {showDetails ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {showDetails && (
                <div className="px-4 pb-4 pt-2 border-t border-slate-900/10 dark:border-white/10 space-y-3">
                  {stats?.removedCategories && stats.removedCategories.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-[#98A0B2]">
                        Duplicates Removed (All facts preserved elsewhere):
                      </div>
                      <ul className="space-y-1 text-[11px] font-mono text-slate-700 dark:text-[#C8CEDB]">
                        {stats.removedCategories.map((cat) => (
                          <li key={cat.category} className="flex items-center justify-between gap-2">
                            <span className="truncate">{cat.category}</span>
                            <span className="text-emerald-700 dark:text-emerald-300 shrink-0 tabular-nums">
                              -{cat.tokens} tok ({cat.lines} lines)
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <pre className="max-h-52 overflow-y-auto rounded-lg border border-slate-900/10 dark:border-white/10 bg-white/90 dark:bg-black/35 p-3 text-[11px] font-mono leading-relaxed text-slate-800 dark:text-[#C8CEDB] whitespace-pre-wrap break-words select-all">
                    {previewData.cleanedCombinedPrompt}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
