import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Globe,
  MessageSquare,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { AstroProfile, AstroThread, LlmProvider, StudioApiConfig } from '../types/astro';
import { isValidPersonId } from '../data/sampleProfiles';

export interface PermanentDeleteRequest {
  profileIds?: string[];
  threadIds?: string[];
  deleteAll?: boolean;
  deleteAllThreads?: boolean;
}

interface NatalConfigModalProps {
  isOpen: boolean;
  mode: 'edit' | 'create';
  profile?: AstroProfile;
  profiles?: AstroProfile[];
  threads?: AstroThread[];
  activeProfileId?: string;
  apiConfig: StudioApiConfig;
  onClose: () => void;
  onSave: (profile: AstroProfile, nextApiConfig: StudioApiConfig) => void;
  onSaveConfigOnly?: (nextApiConfig: StudioApiConfig) => void;
  onDelete?: (profileId: string) => void;
  onPermanentDelete?: (req: PermanentDeleteRequest) => Promise<void> | void;
}

function joinEndpoint(baseUrl: string, path: string): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const cleanPath = path.trim().startsWith('/') ? path.trim() : `/${path.trim()}`;
  return cleanBase ? `${cleanBase}${cleanPath}` : '';
}

function buildNatalEndpointUrl(baseUrl: string, path: string, personId: string, encode = true): string {
  const rawPath = (path.trim() || '/api/natal/v1/dump').replace(/\/+$/, '');
  const normalizedPath = rawPath === '/api/natal/dump' ? '/api/natal/v1/dump' : rawPath;
  const pidSegment = encode ? encodeURIComponent(personId) : personId;
  const pathWithId =
    /\{personId\}|:personId/i.test(normalizedPath)
      ? normalizedPath.replace(/\{personId\}|:personId/gi, pidSegment)
      : `${normalizedPath}/${pidSegment}`;
  return joinEndpoint(baseUrl, pathWithId) || (pathWithId.startsWith('/') ? pathWithId : `/${pathWithId}`);
}

export const NatalConfigModal: React.FC<NatalConfigModalProps> = ({
  isOpen,
  mode,
  profile,
  profiles = [],
  threads = [],
  activeProfileId,
  apiConfig,
  onClose,
  onSave,
  onSaveConfigOnly,
  onDelete,
  onPermanentDelete,
}) => {
  const [activeTab, setActiveTab] = useState<'profile' | 'llm' | 'delete'>('profile');

  const initialEditingId = mode === 'edit' && profile ? profile.id : null;
  const [editingProfileId, setEditingProfileId] = useState<string | null>(initialEditingId);

  const [personId, setPersonId] = useState(
    mode === 'edit' && profile ? profile.personId : ''
  );
  const [name, setName] = useState(mode === 'edit' && profile ? profile.name : '');
  const [roleLabel, setRoleLabel] = useState(
    mode === 'edit' && profile ? profile.roleLabel : ''
  );
  const [natalDump, setNatalDump] = useState(
    mode === 'edit' && profile ? profile.natalDump : ''
  );

  const [baseApiUrl, setBaseApiUrl] = useState(apiConfig.baseApiUrl || '');
  const [natalEndpointPath, setNatalEndpointPath] = useState(() => {
    const raw = (apiConfig.natalEndpointPath || '').trim();
    return !raw || raw === '/api/natal/dump' ? '/api/natal/v1/dump' : raw;
  });
  const [transitEndpointPath, setTransitEndpointPath] = useState(
    apiConfig.transitEndpointPath || '/api/transit/dump'
  );
  const [apiBearerToken, setApiBearerToken] = useState(apiConfig.apiBearerToken || '');

  // LLM Adapter state (public LLMs only)
  const [llmProvider, setLlmProvider] = useState<LlmProvider>(
    apiConfig.llmProvider === 'fable' ? 'fable' : 'gemini'
  );
  const [geminiModel, setGeminiModel] = useState(apiConfig.geminiModel || 'gemini-4-hydrogen');
  const [fableEndpointUrl, setFableEndpointUrl] = useState(apiConfig.fableEndpointUrl || '');
  const [fableModel, setFableModel] = useState(apiConfig.fableModel || '');
  const [fableApiKey, setFableApiKey] = useState(apiConfig.fableApiKey || '');

  const [isFetchingNatal, setIsFetchingNatal] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fetchStatus, setFetchStatus] = useState<string | null>(null);

  const [testingProvider, setTestingProvider] = useState<LlmProvider | null>(null);
  const [adapterTestResult, setAdapterTestResult] = useState<{
    ok: boolean;
    provider: LlmProvider;
    message: string;
  } | null>(null);

  // Permanent Delete manager state
  const [selectedProfileIds, setSelectedProfileIds] = useState<Set<string>>(() => new Set());
  const [selectedThreadIds, setSelectedThreadIds] = useState<Set<string>>(() => new Set());
  const [threadProfileFilter, setThreadProfileFilter] = useState<string>('all');
  const [pendingConfirm, setPendingConfirm] = useState<
    | { kind: 'profile'; id: string; label: string }
    | { kind: 'thread'; id: string; label: string }
    | { kind: 'selected' }
    | { kind: 'all-threads' }
    | { kind: 'all-data' }
    | null
  >(null);
  const [isDeletingData, setIsDeletingData] = useState(false);
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null);
  const [confirmFooterDelete, setConfirmFooterDelete] = useState(false);

  const allProfiles: AstroProfile[] = useMemo(
    () => (profiles.length > 0 ? profiles : profile ? [profile] : []),
    [profiles, profile]
  );

  const knownProfileIds = useMemo(
    () => new Set(allProfiles.map((p) => p.id)),
    [allProfiles]
  );

  const findThreadOwner = (t: AstroThread): AstroProfile | undefined => {
    if (t.profileId) {
      const exact = allProfiles.find((p) => p.id === t.profileId);
      if (exact) return exact;
      if (knownProfileIds.has(t.profileId)) return undefined;
    }
    const tPid = (t.personId || '').trim().toUpperCase();
    if (!tPid) return undefined;
    return allProfiles.find(
      (p) => (p.personId || '').trim().toUpperCase() === tPid
    );
  };

  const sortedThreads = useMemo(() => {
    return [...threads].sort((a, b) => {
      const ta = Date.parse(a.updatedAt || a.submittedAt || a.createdAt || '') || 0;
      const tb = Date.parse(b.updatedAt || b.submittedAt || b.createdAt || '') || 0;
      return tb - ta;
    });
  }, [threads]);

  const filteredThreads = useMemo(() => {
    if (threadProfileFilter === 'all') return sortedThreads;
    if (threadProfileFilter === 'unassigned') {
      return sortedThreads.filter((t) => !findThreadOwner(t));
    }
    return sortedThreads.filter((t) => findThreadOwner(t)?.id === threadProfileFilter);
  }, [sortedThreads, threadProfileFilter, allProfiles, knownProfileIds]);

  if (!isOpen) return null;

  const trimmedPersonId = personId.trim().toUpperCase();
  const personIdValid = isValidPersonId(trimmedPersonId);

  const resolvedNatalPreview = buildNatalEndpointUrl(
    baseApiUrl,
    natalEndpointPath,
    trimmedPersonId || '<personId>',
    Boolean(trimmedPersonId)
  );

  const resolvedTransitPreview = `${
    joinEndpoint(baseApiUrl, transitEndpointPath) || transitEndpointPath
  }?personId=${encodeURIComponent(trimmedPersonId || '<personId>')}&from=June+2026&to=August+2026`;

  const buildNextConfig = (): StudioApiConfig => ({
    baseApiUrl: baseApiUrl.trim(),
    natalEndpointPath: natalEndpointPath.trim() || '/api/natal/v1/dump',
    transitEndpointPath: transitEndpointPath.trim() || '/api/transit/dump',
    apiBearerToken: apiBearerToken.trim(),
    llmProvider,
    geminiModel: geminiModel.trim() || 'gemini-4-hydrogen',
    fableEndpointUrl: fableEndpointUrl.trim(),
    fableModel: fableModel.trim(),
    fableApiKey: fableApiKey.trim(),
    ollamaBaseUrl: apiConfig.ollamaBaseUrl || 'http://localhost:11434',
    ollamaModel: apiConfig.ollamaModel || 'qwen2.5:latest',
  });

  const handleFetchNatalFromApi = async () => {
    setFetchError(null);
    setFetchStatus(null);

    if (!baseApiUrl.trim()) {
      setFetchError('Enter the API Base URL first (e.g., http://localhost:5000).');
      return;
    }
    if (!personIdValid) {
      setFetchError('Profile ID (personId) is required.');
      return;
    }

    const endpointUrl = buildNatalEndpointUrl(baseApiUrl, natalEndpointPath, trimmedPersonId, true);
    setIsFetchingNatal(true);
    try {
      const res = await fetch('/api/external/fetch-dump', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: endpointUrl,
          method: 'GET',
          bearerToken: apiBearerToken.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to fetch natal dump from API.');
      }
      if (data.text) {
        setNatalDump(data.text);
        setFetchStatus(`Loaded from ${data.resolvedUrl}`);
      }
    } catch (err: unknown) {
      setFetchError(err instanceof Error ? err.message : 'Unable to reach Natal API.');
    } finally {
      setIsFetchingNatal(false);
    }
  };

  const handleTestAdapter = async (target: LlmProvider) => {
    setTestingProvider(target);
    setAdapterTestResult(null);

    try {
      const res = await fetch('/api/astro/test-adapter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: target,
          geminiModel: geminiModel.trim() || 'gemini-4-hydrogen',
          fableEndpointUrl: fableEndpointUrl.trim(),
          fableModel: fableModel.trim(),
          fableApiKey: fableApiKey.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `${target} adapter test failed.`);
      }
      setAdapterTestResult({
        ok: true,
        provider: target,
        message: `Connected (${data.model}) in ${data.latencyMs}ms · Reply: "${data.reply}"`,
      });
    } catch (err: unknown) {
      setAdapterTestResult({
        ok: false,
        provider: target,
        message: err instanceof Error ? err.message : `${target} adapter test failed.`,
      });
    } finally {
      setTestingProvider(null);
    }
  };

  const editingProfile =
    allProfiles.find((p) => p.id === editingProfileId) ||
    (editingProfileId && profile?.id === editingProfileId ? profile : undefined);

  const handleLoadProfileIntoForm = (target: AstroProfile) => {
    setEditingProfileId(target.id);
    setPersonId(target.personId);
    setName(target.name);
    setRoleLabel(target.roleLabel || '');
    setNatalDump(target.natalDump);
    setFetchError(null);
    setFetchStatus(null);
    setConfirmFooterDelete(false);
  };

  const handleStartNewProfileForm = () => {
    setEditingProfileId(null);
    setPersonId('');
    setName('');
    setRoleLabel('');
    setNatalDump('');
    setFetchError(null);
    setFetchStatus(null);
  };

  const saveProfileRecord = (forceCreateNew: boolean) => {
    const nextConfig = buildNextConfig();

    // If user is on the LLM Adapters tab and hasn't filled profile fields yet during create, save LLM config cleanly
    if (
      activeTab === 'llm' &&
      !editingProfileId &&
      !trimmedPersonId &&
      !name.trim() &&
      !natalDump.trim() &&
      onSaveConfigOnly
    ) {
      onSaveConfigOnly(nextConfig);
      onClose();
      return;
    }

    if (!personIdValid) {
      setActiveTab('profile');
      setFetchError('Profile ID (personId) is required.');
      return;
    }
    if (!name.trim() || !natalDump.trim()) {
      setActiveTab('profile');
      setFetchError('Profile Name and Plain-Text Natal Dump are required.');
      return;
    }
    if (llmProvider === 'fable' && !fableEndpointUrl.trim()) {
      setActiveTab('llm');
      setFetchError('Enter your Fable Adapter Endpoint URL or switch to Gemini.');
      return;
    }

    const nextId =
      !forceCreateNew && editingProfileId
        ? editingProfileId
        : `profile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    onSave(
      {
        id: nextId,
        personId: trimmedPersonId,
        name: name.trim(),
        roleLabel: roleLabel.trim() || 'Chart Profile',
        natalDump: natalDump.trim(),
        updatedAt: new Date().toISOString(),
      },
      nextConfig
    );
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveProfileRecord(false);
  };

  const handleDeleteClick = () => {
    if (!editingProfile) return;
    if (!confirmFooterDelete) {
      setConfirmFooterDelete(true);
      return;
    }
    if (onPermanentDelete) {
      void onPermanentDelete({ profileIds: [editingProfile.id] });
      onClose();
    } else if (onDelete) {
      onDelete(editingProfile.id);
      onClose();
    }
  };

  const executePermanentDelete = async (
    req: PermanentDeleteRequest,
    noticeText: string
  ) => {
    setIsDeletingData(true);
    setDeleteNotice(null);
    try {
      if (onPermanentDelete) {
        await onPermanentDelete(req);
      } else if (req.profileIds?.length && onDelete) {
        for (const pid of req.profileIds) {
          onDelete(pid);
        }
      }

      if (req.deleteAll) {
        setSelectedProfileIds(new Set());
        setSelectedThreadIds(new Set());
        setEditingProfileId(null);
        setPersonId('');
        setName('');
        setRoleLabel('');
        setNatalDump('');
      } else {
        if (req.profileIds?.length) {
          const removedProfiles = new Set(req.profileIds);
          setSelectedProfileIds((prev) => {
            const next = new Set(prev);
            removedProfiles.forEach((id) => next.delete(id));
            return next;
          });
          if (editingProfileId && removedProfiles.has(editingProfileId)) {
            setEditingProfileId(null);
            setPersonId('');
            setName('');
            setRoleLabel('');
            setNatalDump('');
          }
        }
        if (req.deleteAllThreads) {
          setSelectedThreadIds(new Set());
        } else if (req.threadIds?.length) {
          const removedThreads = new Set(req.threadIds);
          setSelectedThreadIds((prev) => {
            const next = new Set(prev);
            removedThreads.forEach((id) => next.delete(id));
            return next;
          });
        }
      }
      setPendingConfirm(null);
      setDeleteNotice(noticeText);
    } finally {
      setIsDeletingData(false);
    }
  };

  const toggleProfileSelected = (id: string) => {
    setSelectedProfileIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleThreadSelected = (id: string) => {
    setSelectedThreadIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const getThreadResponseMeta = (t: AstroThread) => {
    const readingCards = (t.cards || []).filter((c) => Boolean(c.reading || c.privateReading)).length;
    const importedCount = Array.isArray(t.importedReports) && t.importedReports.length > 0
      ? t.importedReports.length
      : t.isImported
      ? 1
      : 0;
    const msgCount = t.messages?.length || 0;
    const hasSynthesis = Boolean(t.overallSynthesis || t.privateOverallSynthesis);
    const hasResponse = hasSynthesis || readingCards > 0 || importedCount > 0 || msgCount > 0;

    const parts: string[] = [];
    if (t.cards?.length) {
      parts.push(`${t.cards.length} ${t.cards.length === 1 ? 'card' : 'cards'}`);
    }
    if (readingCards > 0 || hasSynthesis) {
      parts.push(
        readingCards > 0
          ? `${readingCards} AI ${readingCards === 1 ? 'response' : 'responses'}`
          : 'AI synthesis'
      );
    }
    if (importedCount > 0) {
      parts.push(`${importedCount} imported ${importedCount === 1 ? 'report' : 'reports'}`);
    }
    if (msgCount > 0) {
      parts.push(`${msgCount} chat ${msgCount === 1 ? 'msg' : 'msgs'}`);
    }
    if (parts.length === 0) {
      parts.push('No AI response yet');
    }

    const firstCardText =
      t.cards?.find((c) => c.reading?.verdictSummary)?.reading?.verdictSummary ||
      t.cards?.find((c) => c.privateReading?.verdictSummary)?.privateReading?.verdictSummary ||
      '';
    const lastAssistantMsg =
      [...(t.messages || [])].reverse().find((m) => m.role === 'assistant')?.content || '';
    const snippet = (
      t.overallSynthesis ||
      t.privateOverallSynthesis ||
      firstCardText ||
      lastAssistantMsg ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);

    return {
      hasResponse,
      summaryLabel: parts.join(' · '),
      snippet,
    };
  };

  const selectedProfileCount = Array.from(selectedProfileIds).filter((id) =>
    allProfiles.some((p) => p.id === id)
  ).length;
  const selectedThreadCount = Array.from(selectedThreadIds).filter((id) =>
    threads.some((t) => t.id === id)
  ).length;
  const totalSelectedCount = selectedProfileCount + selectedThreadCount;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 dark:bg-black/60 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-white/92 dark:bg-[#121620]/80 backdrop-blur-2xl border border-slate-900/12 dark:border-white/15 rounded-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_28px_80px_rgba(15,23,42,0.22)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_28px_80px_rgba(0,0,0,0.65)] overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-900/10 dark:border-white/10 bg-slate-900/[0.02] dark:bg-white/[0.025]">
          <div>
            <h2 className="text-base font-semibold text-[#111827] dark:text-[#EDEFF5]">
              Settings ·{' '}
              {editingProfile
                ? `${editingProfile.name} (${editingProfile.personId})`
                : 'New Profile, APIs & LLM'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-[#98A0B2] mt-0.5">
              Manage multiple chart profiles, REST endpoints, and Gemini or Fable LLM adapters.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-500 dark:text-[#98A0B2] hover:text-[#111827] dark:hover:text-[#EDEFF5] hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.06] p-1.5 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Settings Tabs */}
        <div className="px-5 pt-3 border-b border-slate-900/10 dark:border-white/10 flex flex-wrap items-center gap-2 bg-slate-900/[0.015] dark:bg-white/[0.02]">
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'profile'
                ? 'border-[#B47B1E] dark:border-[#D4A853] text-[#9A6712] dark:text-[#D4A853]'
                : 'border-transparent text-slate-500 dark:text-[#8E95A5] hover:text-[#111827] dark:hover:text-[#EDEFF5]'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Profile &amp; REST APIs</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('llm')}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'llm'
                ? 'border-[#B47B1E] dark:border-[#D4A853] text-[#9A6712] dark:text-[#D4A853]'
                : 'border-transparent text-slate-500 dark:text-[#8E95A5] hover:text-[#111827] dark:hover:text-[#EDEFF5]'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>LLM Adapters (Gemini / Fable)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('delete');
              setDeleteNotice(null);
              setPendingConfirm(null);
            }}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'delete'
                ? 'border-red-600 dark:border-red-400 text-red-700 dark:text-red-300'
                : 'border-transparent text-slate-500 dark:text-[#8E95A5] hover:text-red-700 dark:hover:text-red-300'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Profiles &amp; Threads</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900/[0.06] dark:bg-white/[0.08] tabular-nums">
              {allProfiles.length} · {threads.length}
            </span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto flex-1">
          {activeTab === 'profile' ? (
            <>
              {/* Saved Profiles Bar (Switch or Add New without Overwriting) */}
              <div className="rounded-xl border border-slate-900/10 dark:border-white/12 bg-slate-900/[0.025] dark:bg-white/[0.03] p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <Users className="w-3.5 h-3.5 text-[#9A6712] dark:text-[#D4A853]" />
                    <span className="font-semibold text-[#111827] dark:text-[#EDEFF5]">
                      Saved Profiles ({allProfiles.length})
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-[#8E95A5]">
                      {editingProfile
                        ? `Editing ${editingProfile.name}`
                        : 'Creating new profile'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleStartNewProfileForm}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors inline-flex items-center gap-1.5 ${
                      !editingProfileId
                        ? 'border-[#B47B1E]/60 dark:border-[#D4A853]/60 bg-[#D4A853]/18 text-[#9A6712] dark:text-[#D4A853]'
                        : 'border-slate-900/12 dark:border-white/15 bg-white/80 dark:bg-white/[0.04] text-slate-700 dark:text-[#C8CEDB] hover:border-[#B47B1E]/50 dark:hover:border-[#D4A853]/50 hover:text-[#9A6712] dark:hover:text-[#D4A853]'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Add New Profile</span>
                  </button>
                </div>

                {allProfiles.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {allProfiles.map((p) => {
                      const isSelected = editingProfileId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleLoadProfileIntoForm(p)}
                          className={`px-3 py-1.5 rounded-lg border text-left transition-colors flex items-center gap-2 ${
                            isSelected
                              ? 'border-[#B47B1E]/65 dark:border-[#D4A853]/65 bg-[#D4A853]/16 text-[#111827] dark:text-[#EDEFF5]'
                              : 'border-slate-900/10 dark:border-white/10 bg-white/75 dark:bg-white/[0.03] text-slate-700 dark:text-[#C8CEDB] hover:bg-white dark:hover:bg-white/[0.07]'
                          }`}
                        >
                          <span className="text-xs font-medium truncate max-w-[140px]">
                            {p.name}
                          </span>
                          <span className="text-[10px] font-mono text-[#9A6712] dark:text-[#D4A853]">
                            {p.personId}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-[#8E95A5]">
                    No profiles saved yet. Fill out the fields below and save to add your first profile.
                  </p>
                )}
              </div>

              {/* Profile Metadata + up to 10-Char personId */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-slate-600 dark:text-[#98A0B2]">
                      Profile ID (personId)
                    </label>
                    <span
                      className={`text-[10px] font-mono ${
                        personIdValid ? 'text-[#9A6712] dark:text-[#D4A853]' : 'text-slate-500 dark:text-[#8E95A5]'
                      }`}
                    >
                      max 10 chars
                    </span>
                  </div>
                  <input
                    type="text"
                    maxLength={10}
                    value={personId}
                    onChange={(e) => setPersonId(e.target.value.toUpperCase())}
                    placeholder="e.g., NV1-QKP"
                    className="w-full bg-white/90 dark:bg-white/[0.045] backdrop-blur-md border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg px-3 py-2 text-sm font-mono tracking-wider text-[#111827] dark:text-[#EDEFF5] placeholder-slate-400 dark:placeholder-[#6B7385] outline-none transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-[#98A0B2] mb-1.5">
                    Profile Name
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter name"
                    className="w-full bg-white/90 dark:bg-white/[0.045] backdrop-blur-md border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg px-3 py-2 text-sm text-[#111827] dark:text-[#EDEFF5] placeholder-slate-400 dark:placeholder-[#6B7385] outline-none transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-[#98A0B2] mb-1.5">
                    Label (Optional)
                  </label>
                  <input
                    type="text"
                    value={roleLabel}
                    onChange={(e) => setRoleLabel(e.target.value)}
                    placeholder="e.g., Primary Chart"
                    className="w-full bg-white/90 dark:bg-white/[0.045] backdrop-blur-md border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg px-3 py-2 text-sm text-[#111827] dark:text-[#EDEFF5] placeholder-slate-400 dark:placeholder-[#6B7385] outline-none transition-colors"
                  />
                </div>
              </div>

              {/* REST API Configuration */}
              <div className="bg-slate-900/[0.025] dark:bg-white/[0.035] backdrop-blur-xl border border-slate-900/10 dark:border-white/12 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#111827] dark:text-[#EDEFF5]">
                    <Globe className="w-3.5 h-3.5 text-[#9A6712] dark:text-[#D4A853]" />
                    <span>External REST API Endpoints</span>
                  </div>
                  <button
                    type="button"
                    disabled={isFetchingNatal}
                    onClick={handleFetchNatalFromApi}
                    className="px-3 py-1.5 bg-[#D4A853] hover:bg-[#DFB96B] text-[#111318] text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-[0_6px_18px_rgba(212,168,83,0.22)]"
                  >
                    <RefreshCw className={`w-3 h-3 ${isFetchingNatal ? 'animate-spin' : ''}`} />
                    <span>{isFetchingNatal ? 'Fetching...' : 'Fetch Natal Dump'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-[#98A0B2] mb-1">
                      API Base URL
                    </label>
                    <input
                      type="url"
                      value={baseApiUrl}
                      onChange={(e) => setBaseApiUrl(e.target.value)}
                      placeholder="http://localhost:5000"
                      className="w-full bg-white/90 dark:bg-white/[0.045] backdrop-blur-md border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg px-3 py-1.5 text-xs font-mono text-[#111827] dark:text-[#EDEFF5] placeholder-slate-400 dark:placeholder-[#6B7385] outline-none transition-colors"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-[#98A0B2] mb-1">
                      Bearer Token (Optional)
                    </label>
                    <input
                      type="password"
                      value={apiBearerToken}
                      onChange={(e) => setApiBearerToken(e.target.value)}
                      placeholder="Optional Authorization header"
                      className="w-full bg-white/90 dark:bg-white/[0.045] backdrop-blur-md border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg px-3 py-1.5 text-xs font-mono text-[#111827] dark:text-[#EDEFF5] placeholder-slate-400 dark:placeholder-[#6B7385] outline-none transition-colors"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-[#98A0B2] mb-1">
                      Natal Endpoint Path
                    </label>
                    <input
                      type="text"
                      value={natalEndpointPath}
                      onChange={(e) => setNatalEndpointPath(e.target.value)}
                      placeholder="/api/natal/v1/dump"
                      className="w-full bg-white/90 dark:bg-white/[0.045] backdrop-blur-md border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg px-3 py-1.5 text-xs font-mono text-[#111827] dark:text-[#EDEFF5] outline-none transition-colors"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-[#98A0B2] mb-1">
                      Transit Endpoint Path
                    </label>
                    <input
                      type="text"
                      value={transitEndpointPath}
                      onChange={(e) => setTransitEndpointPath(e.target.value)}
                      placeholder="/api/transit/dump"
                      className="w-full bg-white/90 dark:bg-white/[0.045] backdrop-blur-md border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg px-3 py-1.5 text-xs font-mono text-[#111827] dark:text-[#EDEFF5] outline-none transition-colors"
                    />
                  </div>
                </div>

                <div className="bg-slate-900/[0.04] dark:bg-black/25 backdrop-blur-md border border-slate-900/10 dark:border-white/10 rounded-lg px-3 py-2 space-y-1 text-[11px] font-mono text-slate-600 dark:text-[#98A0B2]">
                  <div className="truncate">
                    <span className="text-[#9A6712] dark:text-[#D4A853] font-medium">GET Natal:</span> {resolvedNatalPreview}
                  </div>
                  <div className="truncate">
                    <span className="text-[#9A6712] dark:text-[#D4A853] font-medium">GET Transit:</span> {resolvedTransitPreview}
                  </div>
                </div>

                {fetchStatus && <p className="text-xs text-emerald-700 dark:text-emerald-400">{fetchStatus}</p>}
              </div>

              {/* Plain-Text Natal Dump Box */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-600 dark:text-[#98A0B2]">
                    Plain-Text Natal Dump (Fetched from API or pasted directly)
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-[#9A6712] dark:text-[#D4A853]">
                    ~{Math.round(natalDump.length / 4).toLocaleString()} tokens
                  </span>
                </div>
                <textarea
                  rows={9}
                  value={natalDump}
                  onChange={(e) => setNatalDump(e.target.value)}
                  placeholder="Paste or fetch your plain-text natal dump here (D1–D144, Dasha–Bhukti, SAV/BAV)..."
                  className="w-full bg-white/90 dark:bg-white/[0.04] backdrop-blur-md border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg p-3.5 text-xs font-mono leading-relaxed text-[#111827] dark:text-[#D8DCE6] placeholder-slate-400 dark:placeholder-[#6B7385] outline-none resize-y transition-colors"
                />
              </div>
            </>
          ) : activeTab === 'llm' ? (
            /* TAB 2: PUBLIC LLM ADAPTERS (GEMINI & FABLE) */
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-[#98A0B2] mb-2">
                  Select Active Public LLM Adapter
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setLlmProvider('gemini')}
                    className={`text-left rounded-xl p-4 border backdrop-blur-xl transition-all ${
                      llmProvider === 'gemini'
                        ? 'bg-[#D4A853]/15 border-[#B47B1E]/70 dark:border-[#D4A853]/70 shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_6px_20px_-6px_rgba(180,123,30,0.22)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_0_24px_-6px_rgba(212,168,83,0.28)]'
                        : 'bg-slate-900/[0.025] dark:bg-white/[0.035] border-slate-900/10 dark:border-white/10 hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06] hover:border-slate-900/20 dark:hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#111827] dark:text-[#EDEFF5]">Gemini</span>
                      <span className="text-[10px] font-mono font-semibold text-[#9A6712] dark:text-[#D4A853]">
                        {llmProvider === 'gemini' ? 'ACTIVE' : 'PUBLIC'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-[#98A0B2] mt-1">
                      Public Google @google/genai SDK via server environment.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setLlmProvider('fable')}
                    className={`text-left rounded-xl p-4 border backdrop-blur-xl transition-all ${
                      llmProvider === 'fable'
                        ? 'bg-[#D4A853]/15 border-[#B47B1E]/70 dark:border-[#D4A853]/70 shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_6px_20px_-6px_rgba(180,123,30,0.22)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_0_24px_-6px_rgba(212,168,83,0.28)]'
                        : 'bg-slate-900/[0.025] dark:bg-white/[0.035] border-slate-900/10 dark:border-white/10 hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06] hover:border-slate-900/20 dark:hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#111827] dark:text-[#EDEFF5]">Fable</span>
                      <span className="text-[10px] font-mono font-semibold text-[#9A6712] dark:text-[#D4A853]">
                        {llmProvider === 'fable' ? 'ACTIVE' : 'CLOUD'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-[#98A0B2] mt-1">
                      Cloud-hosted Fable (e.g. Fable 5.2 / OpenAI-compatible endpoint).
                    </p>
                  </button>
                </div>
              </div>

              {llmProvider === 'gemini' ? (
                <div className="bg-slate-900/[0.025] dark:bg-white/[0.035] backdrop-blur-xl border border-slate-900/10 dark:border-white/12 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-medium text-slate-600 dark:text-[#98A0B2]">
                      Gemini Model
                    </label>
                    <button
                      type="button"
                      disabled={testingProvider !== null}
                      onClick={() => handleTestAdapter('gemini')}
                      className="px-3 py-1.5 rounded-md bg-[#D4A853] hover:bg-[#DFB96B] disabled:opacity-50 text-[#111318] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Zap className={`w-3.5 h-3.5 ${testingProvider === 'gemini' ? 'animate-pulse' : ''}`} />
                      <span>{testingProvider === 'gemini' ? 'Testing Gemini...' : 'Test Gemini Adapter'}</span>
                    </button>
                  </div>
                  <select
                    value={geminiModel}
                    onChange={(e) => setGeminiModel(e.target.value)}
                    className="w-full bg-white/90 dark:bg-white/[0.05] backdrop-blur-md border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg px-3 py-2 text-xs text-[#111827] dark:text-[#EDEFF5] outline-none"
                  >
                    <option value="gemini-4-hydrogen">gemini-4-hydrogen (Fast Reasoning)</option>
                    <option value="gemini-4-neon">gemini-4-neon (Complex Synthesis)</option>
                    <option value="gemini-4-carbon">gemini-4-carbon (Deep Reasoning)</option>
                  </select>
                  <p className="text-[11px] text-slate-600 dark:text-[#98A0B2]">
                    Credentials are handled automatically by the server environment.
                  </p>
                </div>
              ) : (
                <div className="bg-slate-900/[0.025] dark:bg-white/[0.035] backdrop-blur-xl border border-slate-900/10 dark:border-white/12 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#111827] dark:text-[#EDEFF5]">
                      Fable / Anthropic Endpoint
                    </span>
                    <button
                      type="button"
                      disabled={testingProvider !== null}
                      onClick={() => handleTestAdapter('fable')}
                      className="px-3 py-1.5 rounded-md bg-[#D4A853] hover:bg-[#DFB96B] disabled:opacity-50 text-[#111318] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Zap className={`w-3.5 h-3.5 ${testingProvider === 'fable' ? 'animate-pulse' : ''}`} />
                      <span>{testingProvider === 'fable' ? 'Testing Fable...' : 'Test Fable Adapter'}</span>
                    </button>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-[#98A0B2] mb-1.5">
                      Fable Endpoint URL
                    </label>
                    <input
                      type="url"
                      value={fableEndpointUrl}
                      onChange={(e) => setFableEndpointUrl(e.target.value)}
                      placeholder="https://api.anthropic.com/v1/messages"
                      className="w-full bg-white/90 dark:bg-white/[0.045] backdrop-blur-md border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg px-3 py-2 text-xs text-[#111827] dark:text-[#EDEFF5] placeholder-slate-400 dark:placeholder-[#6B7385] outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-[#98A0B2] mb-1.5">
                        Model ID (Your Endpoint&apos;s Model Name)
                      </label>
                      <input
                        type="text"
                        value={fableModel}
                        onChange={(e) => setFableModel(e.target.value)}
                        placeholder="e.g., claude-sonnet-4-20250514"
                        className="w-full bg-white/90 dark:bg-white/[0.045] backdrop-blur-md border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg px-3 py-2 text-xs text-[#111827] dark:text-[#EDEFF5] placeholder-slate-400 dark:placeholder-[#6B7385] outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-[#98A0B2] mb-1.5">
                        API Key (x-api-key / Bearer)
                      </label>
                      <input
                        type="password"
                        value={fableApiKey}
                        onChange={(e) => setFableApiKey(e.target.value)}
                        placeholder="sk-ant-... (or set in Secrets)"
                        className="w-full bg-white/90 dark:bg-white/[0.045] backdrop-blur-md border border-slate-900/12 dark:border-white/12 focus:border-[#B47B1E] dark:focus:border-[#D4A853] rounded-lg px-3 py-2 text-xs text-[#111827] dark:text-[#EDEFF5] placeholder-slate-400 dark:placeholder-[#6B7385] outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              {adapterTestResult && (
                <div
                  className={`rounded-xl border backdrop-blur-md px-4 py-3 text-xs flex items-start gap-2 ${
                    adapterTestResult.ok
                      ? 'border-emerald-300 dark:border-emerald-400/35 bg-emerald-50 dark:bg-emerald-500/12 text-emerald-800 dark:text-emerald-200'
                      : 'border-red-300 dark:border-red-400/35 bg-red-50 dark:bg-red-500/12 text-red-700 dark:text-red-200'
                  }`}
                >
                  {adapterTestResult.ok && (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                  )}
                  <div className="space-y-0.5">
                    <div className="font-semibold uppercase tracking-wider text-[11px]">
                      {adapterTestResult.provider === 'gemini'
                        ? 'Gemini Adapter Test'
                        : adapterTestResult.provider === 'fable'
                        ? 'Fable Adapter Test'
                        : 'Private Ollama Adapter Test'}
                    </div>
                    <div>{adapterTestResult.message}</div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* TAB 3: PERMANENT DELETE PROFILES & THREADS */
            <div className="space-y-4">
              {/* Permanent Delete Warning & Bulk Actions */}
              <div className="rounded-xl border border-red-300 dark:border-red-400/30 bg-red-50/90 dark:bg-red-500/10 p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-red-800 dark:text-red-200">
                      Permanent Delete — Profiles, Threads &amp; Responses
                    </div>
                    <p className="text-xs text-red-700/90 dark:text-red-200/85 leading-relaxed">
                      Deleting any profile or thread permanently erases it from the application, browser storage, and saved server files—including all submitted cards, AI readings, follow-up chats, and imported reports. Nothing is soft-deleted or recoverable.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {totalSelectedCount > 0 && (
                    <button
                      type="button"
                      disabled={isDeletingData}
                      onClick={() => setPendingConfirm({ kind: 'selected' })}
                      className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Selected Permanently ({totalSelectedCount})</span>
                    </button>
                  )}
                  {threads.length > 0 && (
                    <button
                      type="button"
                      disabled={isDeletingData}
                      onClick={() => setPendingConfirm({ kind: 'all-threads' })}
                      className="px-3 py-1.5 rounded-lg border border-red-400/60 dark:border-red-400/40 bg-white/90 hover:bg-red-100 dark:bg-red-500/15 dark:hover:bg-red-500/25 disabled:opacity-50 text-red-700 dark:text-red-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete All Threads &amp; Responses ({threads.length})</span>
                    </button>
                  )}
                  {(allProfiles.length > 0 || threads.length > 0) && (
                    <button
                      type="button"
                      disabled={isDeletingData}
                      onClick={() => setPendingConfirm({ kind: 'all-data' })}
                      className="px-3 py-1.5 rounded-lg border border-red-500/70 bg-red-600/90 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>
                        Delete All Profiles &amp; Threads ({allProfiles.length}p · {threads.length}t)
                      </span>
                    </button>
                  )}
                </div>

                {pendingConfirm &&
                  (pendingConfirm.kind === 'selected' ||
                    pendingConfirm.kind === 'all-threads' ||
                    pendingConfirm.kind === 'all-data') && (
                    <div className="rounded-lg border border-red-400 dark:border-red-400/50 bg-white dark:bg-[#1A1216] p-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-red-800 dark:text-red-200">
                        {pendingConfirm.kind === 'all-data'
                          ? `Permanently delete ALL ${allProfiles.length} profiles and ALL ${threads.length} threads (with every response)?`
                          : pendingConfirm.kind === 'all-threads'
                          ? `Permanently delete ALL ${threads.length} recorded threads and their AI responses?`
                          : `Permanently delete ${selectedProfileCount} selected profile(s) and ${selectedThreadCount} selected thread(s)?`}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isDeletingData}
                          onClick={() => setPendingConfirm(null)}
                          className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-white/15 text-xs text-slate-700 dark:text-[#C8CEDB] hover:bg-slate-100 dark:hover:bg-white/[0.06]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isDeletingData}
                          onClick={() => {
                            if (pendingConfirm.kind === 'all-data') {
                              void executePermanentDelete(
                                { deleteAll: true },
                                'All profiles, threads, and responses were permanently deleted.'
                              );
                            } else if (pendingConfirm.kind === 'all-threads') {
                              void executePermanentDelete(
                                { deleteAllThreads: true },
                                'All threads and their AI responses were permanently deleted.'
                              );
                            } else {
                              void executePermanentDelete(
                                {
                                  profileIds: Array.from(selectedProfileIds),
                                  threadIds: Array.from(selectedThreadIds),
                                },
                                'Selected profiles and threads were permanently deleted.'
                              );
                            }
                          }}
                          className="px-3 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                        >
                          {isDeletingData ? 'Deleting...' : 'Confirm Permanent Delete'}
                        </button>
                      </div>
                    </div>
                  )}
              </div>

              {deleteNotice && (
                <div className="rounded-xl border border-emerald-300 dark:border-emerald-400/35 bg-emerald-50 dark:bg-emerald-500/12 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>{deleteNotice}</span>
                </div>
              )}

              {/* Section 1: All Recorded Profiles */}
              <div className="rounded-xl border border-slate-900/10 dark:border-white/12 bg-slate-900/[0.02] dark:bg-white/[0.025] overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-900/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 bg-slate-900/[0.02] dark:bg-white/[0.02]">
                  <div className="flex items-center gap-2">
                    <Users className="w-3.5 h-3.5 text-[#9A6712] dark:text-[#D4A853]" />
                    <span className="text-xs font-semibold text-[#111827] dark:text-[#EDEFF5]">
                      Recorded Profiles ({allProfiles.length})
                    </span>
                  </div>
                  {allProfiles.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedProfileCount === allProfiles.length) {
                          setSelectedProfileIds(new Set());
                        } else {
                          setSelectedProfileIds(new Set(allProfiles.map((p) => p.id)));
                        }
                      }}
                      className="text-[11px] font-medium text-[#9A6712] dark:text-[#D4A853] hover:underline"
                    >
                      {selectedProfileCount === allProfiles.length
                        ? 'Deselect all profiles'
                        : 'Select all profiles'}
                    </button>
                  )}
                </div>

                {allProfiles.length === 0 ? (
                  <div className="px-4 py-5 text-xs text-slate-500 dark:text-[#8E95A5] text-center">
                    No recorded profiles in the application.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-900/10 dark:divide-white/[0.08]">
                    {allProfiles.map((p) => {
                      const linkedThreads = sortedThreads.filter(
                        (t) => findThreadOwner(t)?.id === p.id
                      );
                      const linkedResponses = linkedThreads.filter(
                        (t) => getThreadResponseMeta(t).hasResponse
                      ).length;
                      const isChecked = selectedProfileIds.has(p.id);
                      const isConfirming =
                        pendingConfirm?.kind === 'profile' && pendingConfirm.id === p.id;

                      return (
                        <div
                          key={p.id}
                          className="px-4 py-3 flex flex-col gap-2 hover:bg-white/60 dark:hover:bg-white/[0.02] transition-colors"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <label className="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleProfileSelected(p.id)}
                                className="mt-0.5 rounded border-slate-300 dark:border-white/25 text-red-600 focus:ring-red-500"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-semibold text-[#111827] dark:text-[#EDEFF5] truncate">
                                    {p.name}
                                  </span>
                                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-slate-900/12 dark:border-white/15 bg-white/80 dark:bg-white/[0.05] text-[#9A6712] dark:text-[#D4A853]">
                                    {p.personId}
                                  </span>
                                  {p.id === activeProfileId && (
                                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#D4A853]/20 text-[#9A6712] dark:text-[#D4A853]">
                                      ACTIVE
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-[#98A0B2] mt-0.5">
                                  {p.roleLabel || 'Chart Profile'} · {linkedThreads.length}{' '}
                                  {linkedThreads.length === 1 ? 'thread' : 'threads'} ({linkedResponses}{' '}
                                  with responses)
                                </div>
                              </div>
                            </label>

                            {isConfirming ? (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={isDeletingData}
                                  onClick={() => setPendingConfirm(null)}
                                  className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-white/15 text-[11px] text-slate-700 dark:text-[#C8CEDB]"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isDeletingData}
                                  onClick={() =>
                                    void executePermanentDelete(
                                      { profileIds: [p.id] },
                                      `Profile "${p.name} (${p.personId})" and its ${linkedThreads.length} thread(s) were permanently deleted.`
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold"
                                >
                                  {isDeletingData ? 'Deleting...' : 'Confirm Delete'}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={isDeletingData}
                                onClick={() =>
                                  setPendingConfirm({
                                    kind: 'profile',
                                    id: p.id,
                                    label: `${p.name} (${p.personId})`,
                                  })
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-red-300 dark:border-red-400/35 bg-red-50 hover:bg-red-100 dark:bg-red-500/10 dark:hover:bg-red-500/20 text-red-700 dark:text-red-300 text-[11px] font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete Permanently</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Section 2: All Recorded Threads & Responses */}
              <div className="rounded-xl border border-slate-900/10 dark:border-white/12 bg-slate-900/[0.02] dark:bg-white/[0.025] overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-900/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 bg-slate-900/[0.02] dark:bg-white/[0.02]">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-3.5 h-3.5 text-[#9A6712] dark:text-[#D4A853]" />
                    <span className="text-xs font-semibold text-[#111827] dark:text-[#EDEFF5]">
                      Recorded Threads &amp; Responses ({filteredThreads.length}
                      {threadProfileFilter !== 'all' ? ` of ${threads.length}` : ''})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {allProfiles.length > 0 && threads.length > 0 && (
                      <select
                        value={threadProfileFilter}
                        onChange={(e) => setThreadProfileFilter(e.target.value)}
                        aria-label="Filter threads by profile"
                        className="bg-white/90 dark:bg-white/[0.05] border border-slate-900/12 dark:border-white/15 rounded-md px-2 py-1 text-[11px] text-[#111827] dark:text-[#EDEFF5] outline-none"
                      >
                        <option value="all">All Profiles ({threads.length})</option>
                        {allProfiles.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.personId})
                          </option>
                        ))}
                        <option value="unassigned">Unassigned</option>
                      </select>
                    )}
                    {filteredThreads.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const visibleIds = filteredThreads.map((t) => t.id);
                          const allVisibleSelected = visibleIds.every((id) =>
                            selectedThreadIds.has(id)
                          );
                          setSelectedThreadIds((prev) => {
                            const next = new Set(prev);
                            if (allVisibleSelected) {
                              visibleIds.forEach((id) => next.delete(id));
                            } else {
                              visibleIds.forEach((id) => next.add(id));
                            }
                            return next;
                          });
                        }}
                        className="text-[11px] font-medium text-[#9A6712] dark:text-[#D4A853] hover:underline"
                      >
                        {filteredThreads.every((t) => selectedThreadIds.has(t.id))
                          ? 'Deselect all'
                          : 'Select all'}
                      </button>
                    )}
                  </div>
                </div>

                {filteredThreads.length === 0 ? (
                  <div className="px-4 py-5 text-xs text-slate-500 dark:text-[#8E95A5] text-center">
                    No recorded threads or AI responses found.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-900/10 dark:divide-white/[0.08] max-h-72 overflow-y-auto">
                    {filteredThreads.map((t) => {
                      const owner = findThreadOwner(t);
                      const meta = getThreadResponseMeta(t);
                      const dt = new Date(t.updatedAt || t.submittedAt || t.createdAt);
                      const dateLabel = Number.isNaN(dt.getTime())
                        ? ''
                        : `${dt.toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })} · ${dt.toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}`;
                      const isChecked = selectedThreadIds.has(t.id);
                      const isConfirming =
                        pendingConfirm?.kind === 'thread' && pendingConfirm.id === t.id;

                      return (
                        <div
                          key={t.id}
                          className="px-4 py-3 flex flex-wrap items-start justify-between gap-3 hover:bg-white/60 dark:hover:bg-white/[0.02] transition-colors"
                        >
                          <label className="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleThreadSelected(t.id)}
                              className="mt-0.5 rounded border-slate-300 dark:border-white/25 text-red-600 focus:ring-red-500"
                            />
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-semibold text-[#111827] dark:text-[#EDEFF5] truncate max-w-[260px]">
                                  {t.title || 'New Thread'}
                                </span>
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-slate-900/10 dark:border-white/15 bg-white/80 dark:bg-white/[0.05] text-[#9A6712] dark:text-[#D4A853]">
                                  {owner
                                    ? `${owner.name} (${owner.personId})`
                                    : t.personId || 'Unassigned'}
                                </span>
                                <span
                                  className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                                    t.isImported
                                      ? 'bg-sky-500/12 text-sky-700 dark:text-sky-300'
                                      : meta.hasResponse
                                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                                      : 'bg-slate-500/12 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {t.isImported
                                    ? 'Imported'
                                    : meta.hasResponse
                                    ? 'AI Reading'
                                    : 'Draft'}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-600 dark:text-[#98A0B2]">
                                {meta.summaryLabel}
                                {dateLabel ? ` · ${dateLabel}` : ''}
                              </div>
                              {meta.snippet && (
                                <p className="text-[11px] text-slate-500 dark:text-[#7D8596] italic line-clamp-1">
                                  &ldquo;{meta.snippet}
                                  {meta.snippet.length >= 140 ? '…' : ''}&rdquo;
                                </p>
                              )}
                            </div>
                          </label>

                          {isConfirming ? (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={isDeletingData}
                                onClick={() => setPendingConfirm(null)}
                                className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-white/15 text-[11px] text-slate-700 dark:text-[#C8CEDB]"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={isDeletingData}
                                onClick={() =>
                                  void executePermanentDelete(
                                    { threadIds: [t.id] },
                                    `Thread "${t.title || 'New Thread'}" and its response were permanently deleted.`
                                  )
                                }
                                className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold"
                              >
                                {isDeletingData ? 'Deleting...' : 'Confirm Delete'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isDeletingData}
                              onClick={() =>
                                setPendingConfirm({
                                  kind: 'thread',
                                  id: t.id,
                                  label: t.title || 'New Thread',
                                })
                              }
                              className="px-2.5 py-1.5 rounded-lg border border-red-300 dark:border-red-400/35 bg-red-50 hover:bg-red-100 dark:bg-red-500/10 dark:hover:bg-red-500/20 text-red-700 dark:text-red-300 text-[11px] font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete Permanently</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {fetchError && activeTab !== 'delete' && (
            <p className="text-xs text-red-600 dark:text-red-300">{fetchError}</p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-900/10 dark:border-white/10">
            <div>
              {activeTab !== 'delete' && editingProfile && (onPermanentDelete || onDelete) && (
                <div className="flex items-center gap-2">
                  {confirmFooterDelete ? (
                    <>
                      <button
                        type="button"
                        onClick={handleDeleteClick}
                        className="px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Confirm Permanent Delete ({editingProfile.personId})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmFooterDelete(false)}
                        className="px-2.5 py-2 text-xs text-slate-600 dark:text-[#98A0B2] hover:text-[#111827] dark:hover:text-[#EDEFF5]"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={handleDeleteClick}
                      className="px-3.5 py-2 text-xs font-medium text-red-700 dark:text-red-300 hover:text-red-800 dark:hover:text-red-200 bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 border border-red-300 dark:border-red-400/30 rounded-lg transition-colors flex items-center gap-1.5 backdrop-blur-md"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Profile &amp; Threads ({editingProfile.personId})</span>
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeTab === 'delete' ? (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold bg-[#D4A853] hover:bg-[#DFB96B] text-[#111318] rounded-lg transition-colors shadow-[0_6px_18px_rgba(212,168,83,0.25)]"
                >
                  Done
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-[#C8CEDB] hover:text-[#111827] dark:hover:text-[#EDEFF5] bg-slate-900/[0.04] dark:bg-white/[0.04] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.08] border border-slate-900/12 dark:border-white/12 rounded-lg transition-colors"
                  >
                    Cancel
                  </button>
                  {editingProfile && (
                    <button
                      type="button"
                      onClick={() => saveProfileRecord(true)}
                      className="px-3.5 py-2 text-xs font-medium text-[#9A6712] dark:text-[#D4A853] bg-[#D4A853]/12 hover:bg-[#D4A853]/22 border border-[#B47B1E]/45 dark:border-[#D4A853]/45 rounded-lg transition-colors inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Save as New Profile</span>
                    </button>
                  )}
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold bg-[#D4A853] hover:bg-[#DFB96B] text-[#111318] rounded-lg transition-colors shadow-[0_6px_18px_rgba(212,168,83,0.25)]"
                  >
                    {editingProfile ? 'Save Settings' : 'Save New Profile'}
                  </button>
                </>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
