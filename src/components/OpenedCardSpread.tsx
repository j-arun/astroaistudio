import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  FileText,
  Layers,
  Plus,
  RotateCw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  AstroThread,
  CardReading,
  GrahaTimelineData,
  ImportedProviderReport,
  ImportedSourceSystem,
  LlmProvider,
} from '../types/astro';
import {
  MONTH_YEAR_OPTIONS,
  formatMonthRangeLabel,
  monthDiffInclusive,
} from '../data/sampleProfiles';
import { getCardTheme } from '../data/cardThemes';
import { AstroReasoningModal } from './AstroReasoningModal';
import { ProviderIcon } from './ProviderIcon';

interface OpenedCardSpreadProps {
  thread: AstroThread;
  hasActiveProfile?: boolean;
  originalPromptText?: string;
  isSendingChat: boolean;
  chatError: string | null;
  onSendChat: (message: string, targetProvider?: LlmProvider) => void;
  onRetryChat: () => void;
  canRetryChat: boolean;
  isUpdatingFutureWindow: boolean;
  futureWindowError: string | null;
  onUpdateFutureWindow: (startMonth: string, endMonth: string) => Promise<boolean>;
  isBuildingTimeline: boolean;
  timelineBuildError: string | null;
  onRetryTimelineBuild: (
    cardId?: string,
    sourceTab?: 'primary' | 'private',
    reportId?: string
  ) => void;
  onApplyManualTimelineJson?: (
    cardId: string,
    sourceTab: 'primary' | 'private',
    data: GrahaTimelineData,
    reportId?: string
  ) => void;
  onOpenAddImportedReport?: () => void;
  onRemoveImportedReport?: (reportId: string) => void;
}

function renderInlineBold(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#111827] dark:text-[#EDEFF5]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderFormattedMarkdownText(text: string): React.ReactNode {
  const lines = text.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let paraLines: string[] = [];

  const flushPara = () => {
    if (paraLines.length === 0) return;
    const joined = paraLines.join(' ').trim();
    if (joined) {
      blocks.push(
        <p key={`p-${blocks.length}`} className="text-xs leading-relaxed text-slate-700 dark:text-[#D8DCE6]">
          {renderInlineBold(joined)}
        </p>
      );
    }
    paraLines = [];
  };

  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`ul-${blocks.length}`} className="space-y-1.5 pl-4 list-disc text-xs leading-relaxed text-slate-700 dark:text-[#D8DCE6]">
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInlineBold(item)}</li>
        ))}
      </ul>
    );
    listItems = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushPara();
      flushList();
      continue;
    }

    const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      flushPara();
      flushList();
      blocks.push(
        <h5
          key={`h-${blocks.length}`}
          className="text-xs font-semibold text-[#111827] dark:text-[#EDEFF5] pt-1"
        >
          {renderInlineBold(headingMatch[1].trim())}
        </h5>
      );
      continue;
    }

    const bulletMatch = trimmed.match(/^(?:[-*•]|\d+\.)\s+(.+)$/);
    if (bulletMatch) {
      flushPara();
      listItems.push(bulletMatch[1].trim());
      continue;
    }

    flushList();
    paraLines.push(trimmed);
  }

  flushPara();
  flushList();

  return <div className="space-y-2.5">{blocks}</div>;
}

export const OpenedCardSpread: React.FC<OpenedCardSpreadProps> = ({
  thread,
  hasActiveProfile = true,
  originalPromptText,
  isSendingChat,
  chatError,
  onSendChat,
  onRetryChat,
  canRetryChat,
  isUpdatingFutureWindow,
  futureWindowError,
  onUpdateFutureWindow,
  isBuildingTimeline,
  timelineBuildError,
  onRetryTimelineBuild,
  onApplyManualTimelineJson,
  onOpenAddImportedReport,
  onRemoveImportedReport,
}) => {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [selectedReportId, setSelectedReportId] = useState<string>('');
  const [draftMessage, setDraftMessage] = useState('');
  const [reasoningModalOpen, setReasoningModalOpen] = useState(false);
  const [showRawImportedSource, setShowRawImportedSource] = useState(false);
  const [showPromptNotesDrawer, setShowPromptNotesDrawer] = useState(false);
  const [promptNotesTab, setPromptNotesTab] = useState<'cleansed' | 'original'>(
    thread.promptMode === 'cleansed' ? 'cleansed' : 'original'
  );
  const [copiedPromptNote, setCopiedPromptNote] = useState(false);

  // Follow-up Future Timeline editor state (only Future Target period can be changed, not Past Narrative)
  const [isEditingFuture, setIsEditingFuture] = useState(false);
  const [draftFutureStart, setDraftFutureStart] = useState(thread.futureWindow.startMonth);
  const [draftFutureEnd, setDraftFutureEnd] = useState(thread.futureWindow.endMonth);

  const isImportedThread = Boolean(thread.isImported);

  const importedReports: ImportedProviderReport[] = useMemo(() => {
    if (!isImportedThread) return [];
    if (thread.importedReports && thread.importedReports.length > 0) {
      return thread.importedReports;
    }
    const fallbackSource: ImportedSourceSystem = thread.importedSource || 'other';
    const fallbackLabel =
      fallbackSource === 'claude'
        ? 'Claude'
        : fallbackSource === 'chatgpt'
        ? 'ChatGPT'
        : fallbackSource === 'gemini'
        ? 'Gemini'
        : fallbackSource === 'copilot'
        ? 'Copilot'
        : 'External';
    const leadReading: CardReading = thread.cards[0]?.reading || {
      verdictSummary: thread.overallSynthesis || '',
      planetaryTriggers: '',
      timingWindow: '',
      guidance: '',
    };
    return [
      {
        id: `legacy-${thread.id}`,
        source: fallbackSource,
        label: fallbackLabel,
        fileName: thread.importedFileName,
        format: thread.importFormat,
        rawContent: thread.importedRawContent,
        overallSynthesis: thread.overallSynthesis,
        reading: leadReading,
        extraSections: thread.importedSections,
        importedAt: thread.submittedAt || thread.createdAt,
      },
    ];
  }, [isImportedThread, thread]);

  const prevReportIdsRef = useRef<string[]>([]);
  const prevThreadIdRef = useRef<string>(thread.id);

  useEffect(() => {
    setSelectedIndex(0);
    setIsEditingFuture(false);
    setShowRawImportedSource(false);
    setShowPromptNotesDrawer(false);
    setPromptNotesTab(
      thread.promptMode === 'cleansed' && thread.cleansedPromptPreview
        ? 'cleansed'
        : 'original'
    );
    setDraftFutureStart(thread.futureWindow.startMonth);
    setDraftFutureEnd(thread.futureWindow.endMonth);
    prevThreadIdRef.current = thread.id;
    const ids = importedReports.map((r) => r.id);
    prevReportIdsRef.current = ids;
    setSelectedReportId(ids[0] || '');
  }, [thread.id]);

  useEffect(() => {
    if (prevThreadIdRef.current !== thread.id) return;
    const currentIds = importedReports.map((r) => r.id);
    const addedId = currentIds.find((id) => !prevReportIdsRef.current.includes(id));
    if (addedId) {
      setSelectedReportId(addedId);
      setShowRawImportedSource(false);
    } else if (selectedReportId && !currentIds.includes(selectedReportId)) {
      setSelectedReportId(currentIds[0] || '');
    } else if (!selectedReportId && currentIds.length > 0) {
      setSelectedReportId(currentIds[0]);
    }
    prevReportIdsRef.current = currentIds;
  }, [importedReports, selectedReportId, thread.id]);

  useEffect(() => {
    setDraftFutureStart(thread.futureWindow.startMonth);
    setDraftFutureEnd(thread.futureWindow.endMonth);
  }, [thread.futureWindow.startMonth, thread.futureWindow.endMonth]);

  const pastLabel = formatMonthRangeLabel(
    thread.narrativeWindow.startMonth,
    thread.narrativeWindow.endMonth
  );
  const futureLabel = formatMonthRangeLabel(
    thread.futureWindow.startMonth,
    thread.futureWindow.endMonth
  );

  const primaryProvider: LlmProvider =
    thread.primaryProvider === 'fable' ? 'fable' : 'gemini';
  const primaryTabLabel = primaryProvider === 'fable' ? 'Fable' : 'Gemini';

  const activeCard = thread.cards[selectedIndex] || thread.cards[0];
  const activeTheme = activeCard ? getCardTheme(activeCard.domain) : null;
  const ActiveDomainIcon = activeTheme?.icon;

  const activeImportedReport: ImportedProviderReport | null = isImportedThread
    ? importedReports.find((r) => r.id === selectedReportId) || importedReports[0] || null
    : null;

  const activeSynthesis = isImportedThread
    ? activeImportedReport?.overallSynthesis ?? thread.overallSynthesis
    : thread.overallSynthesis;
  const activeReading = isImportedThread
    ? activeImportedReport?.reading ?? activeCard?.reading
    : activeCard?.reading;
  const activeExtraSections = isImportedThread
    ? activeImportedReport?.extraSections ?? thread.importedSections
    : undefined;
  const activeRawContent = isImportedThread
    ? activeImportedReport?.rawContent ?? thread.importedRawContent
    : undefined;
  const activeFormat = isImportedThread
    ? activeImportedReport?.format ?? thread.importFormat ?? 'md'
    : 'md';
  const activeFileName = isImportedThread
    ? activeImportedReport?.fileName ?? thread.importedFileName
    : undefined;
  const activeImportedSource = isImportedThread
    ? activeImportedReport?.source ?? thread.importedSource
    : undefined;

  const importedSourceDisplayMap: Record<ImportedSourceSystem, string> = {
    claude: 'Claude (Imported)',
    chatgpt: 'ChatGPT (Imported)',
    gemini: 'Gemini (Imported)',
    copilot: 'Copilot (Imported)',
    other: 'External Report',
  };

  const predictedModelName = isImportedThread
    ? (activeImportedSource ? importedSourceDisplayMap[activeImportedSource] : thread.primaryModel || 'External Report')
    : thread.primaryModel ||
      activeReading?.grahaTimeline?.generatedByModel ||
      primaryTabLabel;

  const draftSpanMonths = monthDiffInclusive(draftFutureStart, draftFutureEnd);
  const isDraftFutureValid = draftSpanMonths >= 1 && draftSpanMonths <= 3;

  const handleApplyFutureTimeline = async () => {
    if (!isDraftFutureValid || isUpdatingFutureWindow) return;
    const ok = await onUpdateFutureWindow(draftFutureStart, draftFutureEnd);
    if (ok) {
      setIsEditingFuture(false);
    }
  };

  const handleSubmitChat = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftMessage.trim();
    if (!trimmed || isSendingChat) return;
    onSendChat(trimmed, primaryProvider);
    setDraftMessage('');
  };

  const lastUserMsgId = [...thread.messages]
    .reverse()
    .find((m) => m.role === 'user')?.id;

  return (
    <div className="space-y-6 pb-6">
      {/* Multi-Provider Reports Bar (for Imported Threads) */}
      {isImportedThread && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-900/10 dark:border-white/12 bg-white/75 dark:bg-white/[0.035] backdrop-blur-xl px-3.5 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_8px_24px_rgba(15,23,42,0.05)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_12px_28px_rgba(0,0,0,0.28)]">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-medium text-slate-500 dark:text-[#8E95A5] mr-1">
              Reports ({importedReports.length}):
            </span>
            {importedReports.map((rep) => {
              const isSelected = activeImportedReport?.id === rep.id;
              return (
                <div
                  key={rep.id}
                  className={`inline-flex items-center rounded-xl border transition-all ${
                    isSelected
                      ? 'border-[#B47B1E]/55 dark:border-[#D4A853]/60 bg-[#D4A853]/18 dark:bg-[#D4A853]/15 text-[#111827] dark:text-[#EDEFF5] shadow-sm'
                      : 'border-slate-900/10 dark:border-white/10 bg-white/60 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.07] text-slate-700 dark:text-[#C8CEDB]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedReportId(rep.id);
                      setShowRawImportedSource(false);
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium inline-flex items-center gap-1.5"
                    title={rep.fileName ? `${rep.label} · ${rep.fileName}` : rep.label}
                  >
                    <ProviderIcon
                      importedSource={rep.source}
                      model={rep.label}
                      className="w-3.5 h-3.5"
                    />
                    <span>{rep.label}</span>
                  </button>
                  {importedReports.length > 1 && onRemoveImportedReport && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveImportedReport(rep.id);
                      }}
                      title={`Remove ${rep.label} report tab`}
                      aria-label={`Remove ${rep.label} report tab`}
                      className="pr-2 pl-0.5 py-1.5 text-slate-400 hover:text-red-600 dark:text-[#7D8596] dark:hover:text-red-400 transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {onOpenAddImportedReport && (
            <button
              type="button"
              onClick={onOpenAddImportedReport}
              title="Upload an additional ChatGPT, Claude, Gemini, or Copilot report into this thread"
              className="px-3 py-1.5 rounded-xl bg-[#D4A853] hover:bg-[#DFB96B] text-[#111318] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 shadow-[0_4px_14px_rgba(212,168,83,0.25)]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Report</span>
            </button>
          )}
        </div>
      )}

      {/* Macro Realistic Outlook Header (Unified for Normal & Imported Threads) */}
      <div className="rounded-2xl border border-slate-900/10 dark:border-white/12 bg-white/80 dark:bg-white/[0.04] backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_12px_32px_rgba(15,23,42,0.06)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_16px_40px_rgba(0,0,0,0.34)] p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-[#8E95A5]">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h2 className="text-sm font-semibold text-[#9A6712] dark:text-[#D4A853]">
              Period Outlook
            </h2>
            {isImportedThread && (
              <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md border border-[#B47B1E]/40 dark:border-[#D4A853]/45 bg-[#D4A853]/15 text-[#9A6712] dark:text-[#D4A853] font-semibold">
                Imported
              </span>
            )}
            {thread.promptMode === 'cleansed' ? (
              <span
                title="Generated using the Python deduplication add-on script"
                className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold"
              >
                <Sparkles className="w-2.5 h-2.5" />
                <span>
                  Cleansed
                  {typeof thread.promptStats?.savedPercent === 'number' &&
                  thread.promptStats.savedPercent > 0
                    ? ` · -${thread.promptStats.savedPercent}%`
                    : ''}
                </span>
              </span>
            ) : (
              <span
                title="Generated using the original untouched (non-cleansed) prompt"
                className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md border border-slate-900/15 dark:border-white/15 bg-slate-900/[0.04] dark:bg-white/[0.06] text-slate-700 dark:text-[#C8CEDB] font-semibold"
              >
                <FileText className="w-2.5 h-2.5" />
                <span>Original (Non-Cleansed)</span>
              </span>
            )}
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{pastLabel}</span>
            <ArrowRight className="w-3 h-3 text-slate-400 dark:text-[#6C7384]" />
            <span className="text-[#111827] dark:text-[#EDEFF5] font-medium tabular-nums">
              {futureLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {thread.cards.length} {thread.cards.length === 1 ? 'Card' : 'Cards'}
            </span>
            {isImportedThread && activeFileName && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono truncate max-w-[180px]" title={activeFileName}>
                  {activeFileName}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto shrink-0">
            {(thread.cleansedPromptPreview || thread.promptStats || originalPromptText) && (
              <button
                type="button"
                onClick={() => setShowPromptNotesDrawer((v) => !v)}
                className={`px-2 py-1 rounded-lg border text-[10px] font-mono transition-colors ${
                  showPromptNotesDrawer
                    ? 'border-[#B47B1E]/55 dark:border-[#D4A853]/55 bg-[#D4A853]/15 text-[#9A6712] dark:text-[#D4A853]'
                    : 'border-slate-900/12 dark:border-white/12 bg-white/70 dark:bg-white/[0.04] text-slate-600 dark:text-[#B9C0D0] hover:text-[#111827] dark:hover:text-[#EDEFF5]'
                }`}
              >
                {showPromptNotesDrawer ? 'Hide Prompt Notes' : 'Prompt & Clean Notes'}
              </button>
            )}
            <div
              title={`Predicted by ${predictedModelName}`}
              className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-600 dark:text-[#B9C0D0] whitespace-nowrap shrink-0"
            >
              <ProviderIcon
                provider={isImportedThread ? undefined : primaryProvider}
                importedSource={isImportedThread ? activeImportedSource : undefined}
                model={predictedModelName}
                className="w-3.5 h-3.5"
              />
              <span>{predictedModelName}</span>
            </div>
          </div>
        </div>

        {/* Collapsible Cleansed vs Original Prompt & Deduplication Notes Drawer */}
        {showPromptNotesDrawer &&
          (thread.cleansedPromptPreview || thread.promptStats || originalPromptText) && (
            <div className="rounded-xl border border-slate-900/10 dark:border-white/12 bg-slate-900/[0.025] dark:bg-black/25 p-3 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {thread.cleansedPromptPreview && (
                    <button
                      type="button"
                      onClick={() => setPromptNotesTab('cleansed')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                        promptNotesTab === 'cleansed'
                          ? 'border-emerald-500/50 bg-emerald-600 text-white dark:bg-emerald-500 dark:text-[#0d1411] font-semibold'
                          : 'border-slate-900/10 dark:border-white/12 bg-white/80 dark:bg-white/[0.04] text-slate-700 dark:text-[#C8CEDB]'
                      }`}
                    >
                      Cleansed Prompt
                    </button>
                  )}
                  {originalPromptText && (
                    <button
                      type="button"
                      onClick={() => setPromptNotesTab('original')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                        promptNotesTab === 'original' || !thread.cleansedPromptPreview
                          ? 'border-[#B47B1E]/50 bg-[#D4A853] text-[#111318] font-semibold'
                          : 'border-slate-900/10 dark:border-white/12 bg-white/80 dark:bg-white/[0.04] text-slate-700 dark:text-[#C8CEDB]'
                      }`}
                    >
                      Original (Non-Cleansed) Prompt
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 text-[11px] font-mono text-slate-600 dark:text-[#98A0B2]">
                  {thread.promptStats && (
                    <span className="tabular-nums">
                      {thread.promptStats.sentTokens.toLocaleString()} / {thread.promptStats.originalTokens.toLocaleString()} tok
                      {thread.promptStats.savedPercent > 0 ? ` (-${thread.promptStats.savedPercent}%)` : ''}
                    </span>
                  )}
                  {thread.promptStats?.roundTripVerified && (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Lossless</span>
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const content =
                        promptNotesTab === 'cleansed' && thread.cleansedPromptPreview
                          ? thread.cleansedPromptPreview
                          : originalPromptText || thread.cleansedPromptPreview || '';
                      if (!content) return;
                      void navigator.clipboard.writeText(content).then(() => {
                        setCopiedPromptNote(true);
                        window.setTimeout(() => setCopiedPromptNote(false), 1800);
                      });
                    }}
                    className="px-2 py-0.5 rounded-md border border-slate-900/12 dark:border-white/15 bg-white/80 dark:bg-white/[0.05] text-slate-700 dark:text-[#C8CEDB] inline-flex items-center gap-1 hover:text-[#111827] dark:hover:text-[#EDEFF5]"
                  >
                    {copiedPromptNote ? <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedPromptNote ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              {thread.promptStats?.removedCategories &&
                thread.promptStats.removedCategories.length > 0 && (
                  <div className="rounded-lg border border-emerald-500/20 bg-white/75 dark:bg-white/[0.03] px-3 py-2 space-y-1">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-700 dark:text-emerald-300 font-semibold">
                      Python Clean Notes (Redundancies Stripped, Zero Data Lost)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 text-[11px] font-mono text-slate-700 dark:text-[#C8CEDB]">
                      {thread.promptStats.removedCategories.map((cat) => (
                        <div key={cat.category} className="flex items-center justify-between gap-2">
                          <span className="truncate">{cat.category}</span>
                          <span className="text-emerald-700 dark:text-emerald-300 shrink-0 tabular-nums">
                            -{cat.tokens} tok ({cat.lines} lines)
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              {(promptNotesTab === 'cleansed' ? thread.cleansedPromptPreview : originalPromptText || thread.cleansedPromptPreview) && (
                <pre className="max-h-56 overflow-y-auto rounded-lg border border-slate-900/10 dark:border-white/10 bg-white/90 dark:bg-black/40 p-3 text-[11px] font-mono leading-relaxed text-slate-800 dark:text-[#C8CEDB] whitespace-pre-wrap break-words select-all">
                  {promptNotesTab === 'cleansed' && thread.cleansedPromptPreview
                    ? thread.cleansedPromptPreview
                    : originalPromptText || thread.cleansedPromptPreview}
                </pre>
              )}
            </div>
          )}

        {activeSynthesis && (
          <div className="text-xs leading-relaxed text-slate-700 dark:text-[#D8DCE6]">
            {isImportedThread ? renderFormattedMarkdownText(activeSynthesis) : activeSynthesis}
          </div>
        )}
      </div>

      {/* Unified Card Spread & Real-World Reasoning Card */}
      {thread.cards.length > 0 && activeCard && activeTheme && ActiveDomainIcon && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Interactive Stacked Card Deck (only when multiple cards exist) */}
            {thread.cards.length > 1 && (
              <div className="lg:col-span-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#8E95A5] px-1">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#111827] dark:text-[#EDEFF5]">
                    <Layers className="w-3.5 h-3.5 text-[#9A6712] dark:text-[#D4A853]" />
                    <span>Stacked Cards</span>
                  </h3>
                  <span className="text-[11px]">Click to inspect</span>
                </div>

                <div className="space-y-2.5">
                  {thread.cards.map((card, idx) => {
                    const isActive = idx === selectedIndex;
                    const cardTheme = getCardTheme(card.domain);
                    const CardIcon = cardTheme.icon;
                    return (
                      <motion.button
                        key={card.id}
                        type="button"
                        onClick={() => setSelectedIndex(idx)}
                        whileHover={{ x: isActive ? 0 : 4 }}
                        transition={{ duration: 0.16 }}
                        className={`w-full text-left relative overflow-hidden rounded-2xl p-3.5 border transition-all ${
                          cardTheme.surfaceGradient
                        } ${
                          isActive
                            ? cardTheme.activeBorderClass
                            : `${cardTheme.borderClass} opacity-85 hover:opacity-100`
                        } shadow-[inset_0_1px_0_rgba(255,255,255,0.8),0_10px_24px_rgba(15,23,42,0.08)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_12px_28px_rgba(0,0,0,0.35)]`}
                        style={{ backgroundImage: cardTheme.ambientGlow }}
                      >
                        <div className="relative z-10 flex items-center justify-between text-[11px] mb-1.5">
                          <span
                            className={`inline-flex items-center gap-1.5 font-semibold ${cardTheme.accentText}`}
                          >
                            <CardIcon className="w-3.5 h-3.5" />
                            <span>{cardTheme.label}</span>
                          </span>
                          {card.eventDate && (
                            <span className="tabular-nums text-slate-500 dark:text-white/55">
                              {card.eventDate}
                            </span>
                          )}
                        </div>
                        <div className="relative z-10 text-xs font-semibold text-[#111827] dark:text-[#EDEFF5] truncate">
                          {card.title}
                        </div>
                        {card.question && (
                          <div className="relative z-10 text-xs leading-relaxed text-slate-600 dark:text-white/65 line-clamp-2 mt-1">
                            Q: {card.question}
                          </div>
                        )}
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Right / Full-Width: Active Card Real-World Scenario & Practical Guidance */}
            <div
              className={`${
                thread.cards.length > 1 ? 'lg:col-span-8' : 'lg:col-span-12'
              } space-y-3`}
            >
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeCard.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                  className={`relative overflow-hidden rounded-2xl border ${activeTheme.activeBorderClass} ${activeTheme.surfaceGradient} shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_16px_36px_rgba(15,23,42,0.09)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_20px_50px_rgba(0,0,0,0.45)] p-6 space-y-4`}
                  style={{ backgroundImage: activeTheme.ambientGlow }}
                >
                  {/* Card Header */}
                  <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/10 dark:border-white/10 pb-3">
                    <div className="flex items-center gap-2.5 text-xs">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold ${activeTheme.badgeClass}`}
                      >
                        <ActiveDomainIcon className="w-3.5 h-3.5" />
                        <span>{activeTheme.label}</span>
                      </span>
                      <span className={`text-[11px] font-medium ${activeTheme.mutedAccentText}`}>
                        {activeTheme.tagline}
                      </span>
                      {activeCard.eventDate && (
                        <>
                          <span className="text-slate-400 dark:text-white/30">·</span>
                          <span className="text-[11px] tabular-nums text-slate-600 dark:text-white/65 inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            {activeCard.eventDate}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5">
                      {activeReading?.timingWindow && (
                        <span
                          className={`text-[11px] font-medium tabular-nums ${activeTheme.accentText}`}
                        >
                          Window: {activeReading.timingWindow}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Past Event Narrative */}
                  {(activeCard.title || activeCard.narrative) && (
                    <div className="relative z-10 bg-white/75 dark:bg-white/[0.04] backdrop-blur-md border border-slate-900/10 dark:border-white/10 rounded-xl p-3.5 space-y-1">
                      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-white/55">
                        Past Event
                      </h4>
                      {activeCard.title && (
                        <div className="text-xs font-semibold text-[#111827] dark:text-[#EDEFF5]">
                          {activeCard.title}
                        </div>
                      )}
                      {activeCard.narrative && (
                        <p className="text-xs text-slate-700 dark:text-white/75 leading-relaxed">
                          {activeCard.narrative}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Question Asked */}
                  {activeCard.question && (
                    <div className="relative z-10 space-y-1">
                      <h4
                        className={`text-[11px] font-semibold uppercase tracking-wider ${activeTheme.mutedAccentText}`}
                      >
                        Question
                      </h4>
                      <p className="text-xs font-medium text-[#111827] dark:text-[#EDEFF5] leading-relaxed">
                        {activeCard.question}
                      </p>
                    </div>
                  )}

                  {/* Real-World Scenario Answer */}
                  {activeReading ? (
                    <div className="relative z-10 border-t border-slate-900/10 dark:border-white/10 pt-4 space-y-3">
                      <h4
                        className={`flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider ${activeTheme.accentText}`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Realistic Outlook</span>
                      </h4>
                      {isImportedThread ? (
                        renderFormattedMarkdownText(activeReading.verdictSummary)
                      ) : (
                        <p className="text-xs leading-relaxed text-[#111827] dark:text-[#EDEFF5]">
                          {activeReading.verdictSummary}
                        </p>
                      )}

                      {activeReading.guidance && (
                        <div className="bg-white/75 dark:bg-white/[0.04] backdrop-blur-md border border-slate-900/10 dark:border-white/10 rounded-xl p-3 space-y-1">
                          <h4
                            className={`text-[11px] font-semibold uppercase tracking-wider ${activeTheme.accentText}`}
                          >
                            Practical Guidance
                          </h4>
                          {isImportedThread ? (
                            renderFormattedMarkdownText(activeReading.guidance)
                          ) : (
                            <p className="text-xs text-slate-700 dark:text-white/80 leading-relaxed">
                              {activeReading.guidance}
                            </p>
                          )}
                        </div>
                      )}

                      {isImportedThread &&
                        activeExtraSections &&
                        activeExtraSections.length > 0 && (
                          <div className="border-t border-slate-900/10 dark:border-white/10 pt-3 space-y-3">
                            {activeExtraSections.map((sec, idx) => (
                              <div key={`${sec.heading}-${idx}`} className="space-y-1">
                                <h4 className="text-xs font-semibold text-[#111827] dark:text-[#EDEFF5]">
                                  {sec.heading}
                                </h4>
                                {renderFormattedMarkdownText(sec.content)}
                              </div>
                            ))}
                          </div>
                        )}
                    </div>
                  ) : (
                    <p className="relative z-10 text-xs text-slate-500 dark:text-white/60">
                      No outlook attached to this card.
                    </p>
                  )}
                </motion.div>
              </AnimatePresence>

              {/* Actions below the card: Optional View Uploaded Source + Astrological Reasoning */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                {isImportedThread && activeRawContent ? (
                  <button
                    type="button"
                    onClick={() => setShowRawImportedSource((v) => !v)}
                    className="px-3.5 py-2 rounded-xl border border-slate-900/12 dark:border-white/12 bg-white/80 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.07] text-xs font-medium text-slate-700 dark:text-[#C8CEDB] inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Code2 className="w-3.5 h-3.5 text-slate-500 dark:text-[#98A0B2]" />
                    <span>
                      {showRawImportedSource
                        ? 'Hide Uploaded File'
                        : `View Uploaded ${activeFormat.toUpperCase()}`}
                    </span>
                  </button>
                ) : (
                  <div />
                )}

                {activeReading?.planetaryTriggers && (
                  <button
                    type="button"
                    onClick={() => setReasoningModalOpen(true)}
                    title={
                      activeReading.grahaTimeline
                        ? 'Open 2D Astrological Reasoning Timeline'
                        : 'Open Astrological Reasoning (click Visualize 2D Graph inside to plot)'
                    }
                    className="px-4 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-2 transition-colors backdrop-blur-md border-[#B47B1E]/35 dark:border-white/15 bg-white/85 dark:bg-white/[0.04] hover:bg-amber-50/80 dark:hover:bg-white/[0.08] text-[#9A6712] dark:text-[#D4A853]"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Astrological Reasoning — Why This Outlook</span>
                  </button>
                )}
              </div>

              {isImportedThread && showRawImportedSource && activeRawContent && (
                <div className="rounded-2xl border border-slate-900/10 dark:border-white/10 bg-slate-900/[0.04] dark:bg-black/30 p-4">
                  <pre className="max-h-96 overflow-y-auto text-[11px] font-mono leading-relaxed text-slate-700 dark:text-[#C8CEDB] whitespace-pre-wrap break-words">
                    {activeRawContent}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Flowing Thread Follow-Up Conversation */}
      {(!isImportedThread || hasActiveProfile) && (
      <div className="rounded-2xl border border-slate-900/10 dark:border-white/12 bg-white/80 dark:bg-white/[0.035] backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_12px_32px_rgba(15,23,42,0.06)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.11),0_16px_42px_rgba(0,0,0,0.34)] p-5 space-y-4">
        <div className="border-b border-slate-900/10 dark:border-white/10 pb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-[#111827] dark:text-[#EDEFF5]">Follow-Up Questions</h3>

          {!isImportedThread && (
            <button
              type="button"
              onClick={() => setIsEditingFuture((v) => !v)}
              className="px-2.5 py-1 rounded-lg border border-[#B47B1E]/40 dark:border-[#D4A853]/40 bg-[#D4A853]/15 dark:bg-[#D4A853]/12 hover:bg-[#D4A853]/25 dark:hover:bg-[#D4A853]/22 backdrop-blur-md text-[11px] font-medium text-[#9A6712] dark:text-[#D4A853] inline-flex items-center gap-1.5 transition-colors"
            >
              <CalendarClock className="w-3.5 h-3.5" />
              <span>Future: {futureLabel} · Change</span>
            </button>
          )}
        </div>

        {/* Editable Future Target Timeline */}
        {isEditingFuture && (
          <div className="rounded-xl border border-slate-900/10 dark:border-white/12 bg-slate-900/[0.025] dark:bg-white/[0.04] backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] p-4 space-y-3">
            <span className="block text-xs font-semibold text-[#111827] dark:text-[#EDEFF5]">
              Update Future Target Timeline (1–3 Months)
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-[#98A0B2] mb-1">
                  Future From
                </label>
                <select
                  value={draftFutureStart}
                  onChange={(e) => setDraftFutureStart(e.target.value)}
                  className="w-full bg-white/90 dark:bg-white/[0.05] backdrop-blur-md border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg px-3 py-2 text-xs text-[#111827] dark:text-[#EDEFF5] outline-none"
                >
                  {MONTH_YEAR_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-[#98A0B2] mb-1">
                  Future To
                </label>
                <select
                  value={draftFutureEnd}
                  onChange={(e) => setDraftFutureEnd(e.target.value)}
                  className="w-full bg-white/90 dark:bg-white/[0.05] backdrop-blur-md border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg px-3 py-2 text-xs text-[#111827] dark:text-[#EDEFF5] outline-none"
                >
                  {MONTH_YEAR_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {futureWindowError && (
              <p className="text-xs text-red-600 dark:text-red-400">{futureWindowError}</p>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-slate-900/10 dark:border-white/10">
              <span
                className={`text-xs font-mono tabular-nums ${
                  isDraftFutureValid ? 'text-slate-600 dark:text-[#98A0B2]' : 'text-red-600 dark:text-red-400'
                }`}
              >
                {draftSpanMonths >= 1
                  ? `${draftSpanMonths} / 3 months`
                  : 'End must be >= Start'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingFuture(false);
                    setDraftFutureStart(thread.futureWindow.startMonth);
                    setDraftFutureEnd(thread.futureWindow.endMonth);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-900/12 dark:border-white/12 bg-white/85 dark:bg-white/[0.04] hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.08] text-xs text-slate-700 dark:text-[#C8CEDB] hover:text-[#111827] dark:hover:text-[#EDEFF5] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!isDraftFutureValid || isUpdatingFutureWindow}
                  onClick={handleApplyFutureTimeline}
                  className="px-3.5 py-1.5 rounded-lg bg-[#D4A853] hover:bg-[#DFB96B] disabled:opacity-40 text-[#111318] text-xs font-semibold transition-colors"
                >
                  {isUpdatingFutureWindow ? 'Updating...' : 'Apply Timeline'}
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-3">
          {thread.messages.length === 0 ? (
            <p className="text-xs text-slate-600 dark:text-[#98A0B2] py-1">
              Ask a follow-up about any realistic possibility, timing, or next step for your card.
            </p>
          ) : (
            thread.messages.map((msg) => {
              const msgProviderLabel =
                msg.provider === 'ollama'
                  ? 'Private LLM'
                  : msg.provider === 'fable'
                  ? 'Fable'
                  : msg.provider === 'gemini'
                  ? 'Gemini'
                  : 'Outlook Assistant';
              const isLastUserMsg = msg.role === 'user' && msg.id === lastUserMsgId;

              return (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-2xl rounded-xl px-4 py-3 text-xs leading-relaxed backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.09)] ${
                      msg.role === 'user'
                        ? 'bg-amber-50/90 dark:bg-white/[0.08] text-[#111827] dark:text-[#EDEFF5] border border-amber-300/70 dark:border-white/18'
                        : 'bg-slate-900/[0.03] dark:bg-white/[0.04] text-slate-800 dark:text-[#D8DCE6] border border-slate-900/10 dark:border-white/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-[#98A0B2] mb-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={
                            msg.role === 'assistant'
                              ? 'text-[#9A6712] dark:text-[#D4A853] font-semibold'
                              : 'font-semibold text-[#111827] dark:text-[#EDEFF5]'
                          }
                        >
                          {msg.role === 'user' ? 'You' : msgProviderLabel}
                        </span>
                        <span>·</span>
                        <span className="tabular-nums">
                          {new Date(msg.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      {isLastUserMsg && canRetryChat && !isSendingChat && (
                        <button
                          type="button"
                          onClick={onRetryChat}
                          title="Retry this follow-up question with full prompt"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9A6712] dark:text-[#D4A853] hover:text-[#784F0B] dark:hover:text-[#F0C878] transition-colors"
                        >
                          <RotateCw className="w-3 h-3" />
                          <span>Retry</span>
                        </button>
                      )}
                    </div>
                    <div className="whitespace-pre-wrap">{msg.content}</div>
                  </div>
                </div>
              );
            })
          )}

          {isSendingChat && (
            <div className="flex justify-start">
              <div className="bg-slate-900/[0.03] dark:bg-white/[0.045] backdrop-blur-xl border border-slate-900/10 dark:border-white/12 rounded-xl px-4 py-3 text-xs text-slate-600 dark:text-[#98A0B2]">
                Evaluating realistic scenarios for your follow-up...
              </div>
            </div>
          )}

          {chatError && (
            <div className="bg-red-50 dark:bg-red-500/12 backdrop-blur-md border border-red-300 dark:border-red-400/30 rounded-lg px-3.5 py-2.5 text-xs text-red-700 dark:text-red-200 flex flex-wrap items-center justify-between gap-3">
              <span className="flex-1 min-w-0">{chatError}</span>
              <button
                type="button"
                disabled={isSendingChat}
                onClick={onRetryChat}
                className="px-3 py-1.5 rounded-md bg-[#D4A853] hover:bg-[#DFB96B] disabled:opacity-40 text-[#111318] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmitChat} className="flex items-end gap-2 pt-2 border-t border-slate-900/10 dark:border-white/10">
          <textarea
            rows={2}
            value={draftMessage}
            onChange={(e) => setDraftMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmitChat(e);
              }
            }}
            placeholder={
              activeCard
                ? `Ask ${primaryTabLabel} a follow-up on ${activeCard.domain} (${futureLabel})...`
                : 'Ask a follow-up...'
            }
            className="flex-1 bg-white/90 dark:bg-white/[0.04] border border-slate-900/12 dark:border-white/10 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed text-[#111827] dark:text-[#EDEFF5] placeholder-slate-400 dark:placeholder-[#555C6E] outline-none transition-colors resize-none"
          />
          <button
            type="submit"
            disabled={!draftMessage.trim() || isSendingChat}
            className="px-4 py-2.5 h-[42px] bg-[#D4A853] hover:bg-[#DFB96B] disabled:opacity-40 disabled:cursor-not-allowed text-[#111318] text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <span>Send</span>
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
      )}

      {/* SEPARATE WINDOW: 2D GRAHA INFLUENCE TIMELINE & VERBATIM REASONING */}
      {activeCard && activeTheme && activeReading && (
        <AstroReasoningModal
          isOpen={reasoningModalOpen}
          onClose={() => setReasoningModalOpen(false)}
          card={activeCard}
          reading={activeReading}
          theme={activeTheme}
          engineLabel={isImportedThread ? predictedModelName : primaryTabLabel}
          pastLabel={pastLabel}
          futureLabel={futureLabel}
          isBuildingTimeline={isBuildingTimeline}
          timelineError={timelineBuildError}
          onRetryTimeline={() =>
            onRetryTimelineBuild(activeCard.id, 'primary', activeImportedReport?.id)
          }
          onApplyManualJson={(data) =>
            onApplyManualTimelineJson?.(
              activeCard.id,
              'primary',
              data,
              activeImportedReport?.id
            )
          }
        />
      )}
    </div>
  );
};
