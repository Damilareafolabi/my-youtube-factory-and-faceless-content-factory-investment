import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  Database,
  ExternalLink,
  Layers,
  MessageSquarePlus,
  Play,
  RefreshCw,
  Rocket,
  Scissors,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  TrendingUp,
  Unplug,
  UploadCloud,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  analyzeVideoForShortsRemixApi,
  apiFetch,
  bulkUploadVideosToYouTubeApi,
  connectYouTubeTokenApi,
  disconnectYouTubeApi,
  fetchFinanceEngineOverviewApi,
  fetchShortsRemixSourcesApi,
  fetchYouTubeIntelligenceApi,
  fetchYouTubeReadyPackagesApi,
  formatBytes,
  formatDuration,
  generateCommunityPostApi,
  generateShortsRemixClipsApi,
  publishCommunityPostApi,
  refillFinanceQueueApi,
  runNextFinanceVideoApi,
  updateYouTubeSettingsApi,
  withPinQuery,
} from '../lib/api';
import {
  getYouTubeAccessToken,
  initYouTubeAuthListener,
  signInWithYouTubeGoogle,
  signOutYouTubeGoogle,
} from '../lib/youtubeAuth';
import {
  Channel,
  FinanceEngineOverview,
  GrowthOverview,
  ReadyYouTubePackage,
  RemixSourceCandidate,
  ShortsRemixAnalysisResult,
  ShortsRemixGenerateResult,
  ShortsRemixVariationPlan,
  YouTubeIntelligenceResponse,
  YouTubeReadyPackagesResponse,
} from '../types';
import { GoogleSignInButton } from './GoogleSignInButton';
import { YouTubeAnalyticsCopilotPanel } from './YouTubeAnalyticsCopilotPanel';
import { YouTubeLaunchpadPanel } from './YouTubeLaunchpadPanel';

function addDaysToYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + delta, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function defaultTomorrowYmd(): string {
  const now = new Date();
  now.setUTCDate(now.getUTCDate() + 1);
  return now.toISOString().slice(0, 10);
}

export function GrowthEngineView({
  channels,
  onRefresh,
}: {
  channels: Channel[];
  onRefresh?: () => void;
}) {
  const [selectedChannelId, setSelectedChannelId] = useState(
    channels[0]?.id || 'ch-tech-explained'
  );
  const [overview, setOverview] = useState<GrowthOverview | null>(null);
  const [ytIntel, setYtIntel] = useState<YouTubeIntelligenceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [showLaunchpad, setShowLaunchpad] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [focusGoal, setFocusGoal] = useState(
    'High-intent evergreen educational series & organic audience retention'
  );

  // Bulk Upload & Schedule Ready Video Packages
  const [pkgScope, setPkgScope] = useState<'channel' | 'all'>('all');
  const [readyData, setReadyData] = useState<YouTubeReadyPackagesResponse | null>(null);
  const [selectedPkgIds, setSelectedPkgIds] = useState<string[]>([]);
  const [scheduleOverrides, setScheduleOverrides] = useState<
    Record<string, { scheduleDate: string; publishTimeWat: string }>
  >({});
  const [bulkPrivacyMode, setBulkPrivacyMode] = useState<'scheduled' | 'private' | 'unlisted'>(
    'scheduled'
  );
  const [cadenceStartDate, setCadenceStartDate] = useState<string>(defaultTomorrowYmd);
  const [cadencePerDay, setCadencePerDay] = useState<1 | 2>(1);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkUploading, setBulkUploading] = useState(false);
  const [bulkResult, setBulkResult] = useState<{
    uploadedCount: number;
    failedCount: number;
    uploaded: Array<{
      videoId: string;
      title: string;
      youtubeVideoId: string;
      youtubeUrl: string;
      scheduledForWat: string | null;
    }>;
    failed: Array<{ videoId: string; title: string; error: string }>;
  } | null>(null);

  // AI Vertical Shorts Retention Remixer (3-5 variations)
  const [remixSources, setRemixSources] = useState<RemixSourceCandidate[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [remixClipCount, setRemixClipCount] = useState<3 | 4 | 5>(4);
  const [remixAnalyzing, setRemixAnalyzing] = useState(false);
  const [remixAnalysis, setRemixAnalysis] = useState<ShortsRemixAnalysisResult | null>(null);
  const [remixSelectedIndices, setRemixSelectedIndices] = useState<number[]>([]);
  const [remixGenerating, setRemixGenerating] = useState(false);
  const [remixResult, setRemixResult] = useState<ShortsRemixGenerateResult | null>(null);

  // Autonomous Wealth Mechanics Engine (5 Pillars · 7-to-1 · YouTube Data API v3 · Community Auto-Poster)
  const [financeEngine, setFinanceEngine] = useState<FinanceEngineOverview | null>(null);
  const [refillingFinance, setRefillingFinance] = useState(false);
  const [runningNextFinance, setRunningNextFinance] = useState(false);
  const [generatingCommunity, setGeneratingCommunity] = useState<null | 'POLL' | 'IMAGE_TEASER'>(null);
  const [publishingPostId, setPublishingPostId] = useState<string | null>(null);

  // Manual YouTube Studio Snapshot Entry
  const [subs, setSubs] = useState(0);
  const [views, setViews] = useState(0);
  const [watchHours, setWatchHours] = useState(0);
  const [shortsViews90d, setShortsViews90d] = useState(0);
  const [savingSnap, setSavingSnap] = useState(false);
  const [connectingYt, setConnectingYt] = useState(false);
  const [savingYtSettings, setSavingYtSettings] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (channels.length > 0 && !channels.some((c) => c.id === selectedChannelId)) {
      setSelectedChannelId(channels[0].id);
    }
  }, [channels, selectedChannelId]);

  const loadGrowth = useCallback(async () => {
    if (!selectedChannelId) return;
    try {
      const [data, intel, packages, sourcesRes, finRes] = await Promise.all([
        apiFetch<GrowthOverview>(
          `/api/growth/overview?channelId=${encodeURIComponent(selectedChannelId)}`
        ),
        fetchYouTubeIntelligenceApi(selectedChannelId),
        fetchYouTubeReadyPackagesApi(pkgScope === 'all' ? 'all' : selectedChannelId),
        fetchShortsRemixSourcesApi(pkgScope === 'all' ? 'all' : selectedChannelId),
        fetchFinanceEngineOverviewApi().catch(() => null),
      ]);
      setOverview(data);
      setYtIntel(intel);
      setReadyData(packages);
      setRemixSources(sourcesRes.sources);
      if (finRes) setFinanceEngine(finRes);
      setSelectedSourceId((prev) =>
        prev && sourcesRes.sources.some((s) => s.id === prev)
          ? prev
          : sourcesRes.sources[0]?.id || ''
      );
      setSelectedPkgIds((prev) => {
        const validSet = new Set(packages.readyPackages.map((p) => p.id));
        const kept = prev.filter((id) => validSet.has(id));
        return kept.length > 0 ? kept : packages.readyPackages.map((p) => p.id);
      });
      setScheduleOverrides((prev) => {
        const next = { ...prev };
        for (const p of packages.readyPackages) {
          if (!next[p.id]) {
            next[p.id] = { ...p.suggestedSchedule };
          }
        }
        return next;
      });
      setSubs(data.yppReadiness.subscribers || 0);
      setWatchHours(data.yppReadiness.watchHours || 0);
      setShortsViews90d(data.yppReadiness.shortsViews90d || 0);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load organic growth data.',
      });
    } finally {
      setLoading(false);
    }
  }, [selectedChannelId, pkgScope]);

  useEffect(() => {
    loadGrowth();
  }, [loadGrowth]);

  useEffect(() => {
    const unsubscribe = initYouTubeAuthListener();
    return () => unsubscribe();
  }, []);

  async function handleAnalyzeGaps(e: React.FormEvent) {
    e.preventDefault();
    setAnalyzing(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ overview: GrowthOverview }>('/api/growth/analyze-gaps', {
        method: 'POST',
        body: JSON.stringify({ channelId: selectedChannelId, focusGoal }),
      });
      setOverview(res.overview);
      setNotice({
        type: 'ok',
        text: 'Generated ethical content-gap roadmap and refreshed channel learning profile.',
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gap analysis failed.',
      });
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleSaveSnapshot(e: React.FormEvent) {
    e.preventDefault();
    setSavingSnap(true);
    setNotice(null);
    try {
      const updated = await apiFetch<GrowthOverview>('/api/growth/ypp-snapshot', {
        method: 'POST',
        body: JSON.stringify({
          channelId: selectedChannelId,
          subscribers: subs,
          views,
          watchHours,
          shortsViews90d,
        }),
      });
      setOverview(updated);
      setNotice({
        type: 'ok',
        text: 'Saved verified manual YouTube Studio snapshot.',
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save snapshot.',
      });
    } finally {
      setSavingSnap(false);
    }
  }

  async function handleConnectYouTube() {
    setConnectingYt(true);
    setNotice(null);
    try {
      const { accessToken } = await signInWithYouTubeGoogle();
      const res = await connectYouTubeTokenApi(selectedChannelId, accessToken);
      setOverview(res.overview);
      setNotice({
        type: 'ok',
        text: `YouTube connected cleanly (${res.channelTitle}). Automated upload & staggered scheduling are ready.`,
      });
      await loadGrowth();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Google sign-in for YouTube was cancelled or failed.',
      });
    } finally {
      setConnectingYt(false);
    }
  }

  async function handleToggleAutoUpload(nextEnabled: boolean) {
    setSavingYtSettings(true);
    setNotice(null);
    try {
      const updated = await updateYouTubeSettingsApi({
        channelId: selectedChannelId,
        autoUploadEnabled: nextEnabled,
      });
      setOverview(updated);
      setNotice({
        type: 'ok',
        text: nextEnabled
          ? 'Automatic YouTube upload & staggered scheduling enabled for new completed videos on this channel.'
          : 'Automatic YouTube upload paused. Videos will wait in Download Centre for manual 1-click upload.',
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Could not update setting.' });
    } finally {
      setSavingYtSettings(false);
    }
  }

  async function handleChangeDefaultPrivacy(defaultPrivacy: 'scheduled' | 'private' | 'unlisted') {
    setSavingYtSettings(true);
    try {
      const updated = await updateYouTubeSettingsApi({
        channelId: selectedChannelId,
        defaultPrivacy,
      });
      setOverview(updated);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Could not update publish mode.' });
    } finally {
      setSavingYtSettings(false);
    }
  }

  async function handleDisconnectYouTube() {
    setSavingYtSettings(true);
    try {
      await signOutYouTubeGoogle().catch(() => {});
      const updated = await disconnectYouTubeApi(selectedChannelId);
      setOverview(updated);
      setNotice({ type: 'ok', text: 'Disconnected YouTube channel from this workspace.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to disconnect YouTube.' });
    } finally {
      setSavingYtSettings(false);
    }
  }

  function togglePackageSelection(id: string) {
    setSelectedPkgIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function updatePackageSchedule(
    id: string,
    field: 'scheduleDate' | 'publishTimeWat',
    value: string
  ) {
    setScheduleOverrides((prev) => {
      const curr = prev[id] || { scheduleDate: cadenceStartDate, publishTimeWat: '17:30' };
      return {
        ...prev,
        [id]: { ...curr, [field]: value },
      };
    });
  }

  function handleApplyStaggeredCadence() {
    const readyList = readyData?.readyPackages || [];
    const targetList = readyList.filter((p) => selectedPkgIds.includes(p.id));
    if (targetList.length === 0) return;

    const timesForTwo = ['14:00', '17:30'];
    const next = { ...scheduleOverrides };
    targetList.forEach((pkg, idx) => {
      const dayOffset = cadencePerDay === 2 ? Math.floor(idx / 2) : idx;
      const defaultTime =
        cadencePerDay === 2
          ? timesForTwo[idx % 2]
          : pkg.format === 'short'
            ? '17:30'
            : '14:00';
      next[pkg.id] = {
        scheduleDate: addDaysToYmd(cadenceStartDate, dayOffset),
        publishTimeWat: defaultTime,
      };
    });
    setScheduleOverrides(next);
    setNotice({
      type: 'ok',
      text: `Applied ${cadencePerDay === 2 ? '2 videos/day' : '1 video/day'} staggered WAT schedule starting ${cadenceStartDate} across ${targetList.length} selected packages.`,
    });
  }

  function handleResetSuggestedSchedules() {
    const readyList = readyData?.readyPackages || [];
    const next: Record<string, { scheduleDate: string; publishTimeWat: string }> = {};
    for (const p of readyList) {
      next[p.id] = { ...p.suggestedSchedule };
    }
    setScheduleOverrides(next);
  }

  async function handleExecuteBulkUpload() {
    const readyList = readyData?.readyPackages || [];
    const selectedPackages = readyList.filter((p) => selectedPkgIds.includes(p.id));
    if (selectedPackages.length === 0) return;

    setBulkUploading(true);
    setNotice(null);
    setBulkResult(null);

    try {
      if (!getYouTubeAccessToken() && !overview?.youtubeOAuth?.tokenActive) {
        const { accessToken } = await signInWithYouTubeGoogle();
        const syncRes = await connectYouTubeTokenApi(selectedChannelId, accessToken);
        setOverview(syncRes.overview);
      }

      const items = selectedPackages.map((pkg) => {
        const sched = scheduleOverrides[pkg.id] || pkg.suggestedSchedule;
        return {
          videoId: pkg.id,
          scheduleDate: bulkPrivacyMode === 'scheduled' ? sched.scheduleDate : undefined,
          publishTimeWat: bulkPrivacyMode === 'scheduled' ? sched.publishTimeWat : undefined,
        };
      });

      const res = await bulkUploadVideosToYouTubeApi({
        items,
        privacyMode: bulkPrivacyMode,
      });

      setBulkResult(res);
      setBulkConfirmOpen(false);
      setNotice({
        type: res.failedCount > 0 && res.uploadedCount === 0 ? 'err' : res.failedCount > 0 ? 'warn' : 'ok',
        text:
          `Bulk YouTube upload complete: ${res.uploadedCount} package${res.uploadedCount === 1 ? '' : 's'} uploaded` +
          (bulkPrivacyMode === 'scheduled' ? ' & scheduled.' : ` (${bulkPrivacyMode}).`) +
          (res.failedCount > 0 ? ` ${res.failedCount} failed — inspect details below.` : ''),
      });
      await loadGrowth();
      onRefresh?.();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Bulk YouTube upload failed.',
      });
      setBulkConfirmOpen(false);
    } finally {
      setBulkUploading(false);
    }
  }

  async function handleAnalyzeForShorts(sourceId?: string) {
    const targetId = sourceId || selectedSourceId;
    if (!targetId) return;
    if (sourceId) setSelectedSourceId(sourceId);
    setRemixAnalyzing(true);
    setRemixResult(null);
    setNotice(null);
    try {
      const analysis = await analyzeVideoForShortsRemixApi({
        sourceVideoId: targetId,
        clipCount: remixClipCount,
      });
      setRemixAnalysis(analysis);
      setRemixSelectedIndices(analysis.variations.map((v) => v.variationIndex));
      setNotice({
        type: 'ok',
        text: `AI retention analysis ready: ${analysis.variations.length} vertical Shorts variations designed from "${analysis.sourceVideo.title}".`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'AI Shorts retention analysis failed.',
      });
    } finally {
      setRemixAnalyzing(false);
    }
  }

  function updateRemixVariation(
    variationIndex: number,
    patch: Partial<ShortsRemixVariationPlan>
  ) {
    setRemixAnalysis((prev) => {
      if (!prev) return prev;
      const maxDur = prev.realDurationSec;
      return {
        ...prev,
        variations: prev.variations.map((v) => {
          if (v.variationIndex !== variationIndex) return v;
          const merged = { ...v, ...patch };
          const start = Math.max(0, Math.min(Math.max(0, maxDur - 4), Number(merged.startSec || 0)));
          const end = Math.max(
            Math.min(maxDur, start + 4),
            Math.min(maxDur, Number(merged.endSec || maxDur))
          );
          const speed = Math.min(1.18, Math.max(0.95, Number(merged.playbackSpeed || 1.0)));
          return {
            ...merged,
            startSec: Number(start.toFixed(1)),
            endSec: Number(end.toFixed(1)),
            playbackSpeed: Number(speed.toFixed(2)),
            estimatedDurationSec: Number(Math.max(3, (end - start) / speed).toFixed(1)),
          };
        }),
      };
    });
  }

  function toggleRemixVariationSelection(variationIndex: number) {
    setRemixSelectedIndices((prev) =>
      prev.includes(variationIndex)
        ? prev.filter((x) => x !== variationIndex)
        : [...prev, variationIndex]
    );
  }

  async function handleGenerateShortsVariations() {
    if (!remixAnalysis) return;
    const chosen = remixAnalysis.variations.filter((v) =>
      remixSelectedIndices.includes(v.variationIndex)
    );
    if (chosen.length === 0) return;

    setRemixGenerating(true);
    setRemixResult(null);
    setNotice(null);
    try {
      const res = await generateShortsRemixClipsApi({
        sourceVideoId: remixAnalysis.sourceVideo.id,
        variations: chosen,
      });
      setRemixResult(res);
      setNotice({
        type: res.failedCount > 0 && res.generatedCount === 0 ? 'err' : res.failedCount > 0 ? 'warn' : 'ok',
        text:
          `Generated ${res.generatedCount} vertical 9:16 Shorts variation${res.generatedCount === 1 ? '' : 's'} and added them to Bulk Upload & Download Centre.` +
          (res.failedCount > 0 ? ` ${res.failedCount} failed.` : ''),
      });
      await loadGrowth();
      onRefresh?.();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to render vertical Shorts variations.',
      });
    } finally {
      setRemixGenerating(false);
    }
  }

  async function handleRefillFinanceQueue() {
    setRefillingFinance(true);
    setNotice(null);
    try {
      const res = await refillFinanceQueueApi(true);
      setFinanceEngine({
        ...res.overview,
        youtubeUploader: res.youtubeUploader,
        communityPoster: res.communityPoster,
      });
      setNotice({
        type: res.refill.addedCount > 0 ? 'ok' : 'warn',
        text: res.refill.reason,
      });
      onRefresh?.();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to generate 14-day Finance & Wealth topics.',
      });
    } finally {
      setRefillingFinance(false);
    }
  }

  async function handleRunNextFinanceSlot() {
    setRunningNextFinance(true);
    setNotice(null);
    try {
      const res = await runNextFinanceVideoApi();
      setFinanceEngine({
        ...res.overview,
        youtubeUploader: res.youtubeUploader,
        communityPoster: res.communityPoster,
      });
      setNotice({
        type: res.result.queuedJobId ? 'ok' : 'warn',
        text: res.result.queuedJobId
          ? `Queued next Wealth Mechanics video job (${res.result.queuedJobId}). Upon render completion, the YouTube Data API v3 uploader and Community queue will update automatically.`
          : res.result.reason || 'No slot was queued.',
      });
      onRefresh?.();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to queue next Wealth Mechanics slot.',
      });
    } finally {
      setRunningNextFinance(false);
    }
  }

  async function handleGenerateCommunityPost(postType: 'POLL' | 'IMAGE_TEASER') {
    setGeneratingCommunity(postType);
    setNotice(null);
    try {
      const res = await generateCommunityPostApi({ postType });
      setFinanceEngine((prev) =>
        prev ? { ...prev, communityPoster: res.communityPoster } : prev
      );
      setNotice({
        type: 'ok',
        text: `Scheduled Wealth Mechanics ${postType === 'POLL' ? 'Tue/Thu Poll' : 'Sunday Image Teaser'} for ${res.post.scheduled_date} at ${res.post.publish_time_wat} WAT.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to generate Community Post.',
      });
    } finally {
      setGeneratingCommunity(null);
    }
  }

  async function handlePublishCommunityPostNow(postId: string) {
    setPublishingPostId(postId);
    setNotice(null);
    try {
      const res = await publishCommunityPostApi(postId);
      setFinanceEngine((prev) =>
        prev ? { ...prev, communityPoster: res.communityPoster } : prev
      );
      setNotice({
        type: res.result.ok ? 'ok' : 'err',
        text: res.result.ok
          ? `Community post published via Playwright with pinned funnel comment.${res.result.postUrl ? ` (${res.result.postUrl})` : ''}`
          : res.result.error || 'Playwright Community publish failed.',
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Playwright Community publish failed.',
      });
    } finally {
      setPublishingPostId(null);
    }
  }

  const ypp = overview?.yppReadiness;
  const subPct = ypp ? Math.min(100, Math.round((ypp.subscribers / ypp.subscribersTarget) * 100)) : 0;
  const watchPct = ypp
    ? Math.min(100, Math.round((ypp.watchHours / ypp.watchHoursTarget) * 100))
    : 0;
  const shortsPct = ypp
    ? Math.min(100, Math.round((ypp.shortsViews90d / ypp.shortsViewsTarget) * 100))
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <p className="font-mono text-xs text-[#93C5FD]">
            YOUTUBE DIRECT UPLOAD &amp; STAGGERED SCHEDULING · ALGORITHM &amp; YPP ENGINE
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">
            YouTube Automation Sync &amp; Channel Growth
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Connect your YouTube channel once to auto-upload &amp; stagger-schedule finished videos, thumbnails, and SEO metadata — plus live algorithm windows and YPP tracking.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedChannelId}
            onChange={(e) => setSelectedChannelId(e.target.value)}
            className="rounded-lg border border-white/10 bg-[#111115] px-3 py-2 text-xs text-white outline-none"
          >
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowLaunchpad((v) => !v)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium ${
              showLaunchpad
                ? 'border-[#25D6CB] bg-[#25D6CB]/10 text-[#25D6CB]'
                : 'border-white/10 bg-[#111115] text-zinc-200 hover:bg-white/5'
            }`}
          >
            <Rocket className="h-3.5 w-3.5" />
            {showLaunchpad ? 'Hide Launchpad Kit' : 'Studio Launchpad Kit'}
          </button>
          <button
            type="button"
            onClick={loadGrowth}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-[#111115] px-3 py-2 text-xs text-zinc-200 hover:bg-white/5"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs ${
            notice.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : notice.type === 'warn'
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                : 'border-red-500/30 bg-red-500/10 text-red-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {loading || !overview ? (
        <div className="rounded-xl border border-white/10 bg-[#111115] p-8 text-center text-xs text-zinc-400">
          Loading channel growth intelligence...
        </div>
      ) : (
        <div className="space-y-6">
          {/* Studio Launchpad Quick Kit (when toggled) */}
          {showLaunchpad && channels.find((c) => c.id === selectedChannelId) && (
            <YouTubeLaunchpadPanel
              channel={channels.find((c) => c.id === selectedChannelId)!}
              compact
              onClose={() => setShowLaunchpad(false)}
            />
          )}

          {/* YouTube Analytics API & Self-Optimizing AI Co-Pilot */}
          {channels.find((c) => c.id === selectedChannelId) && (
            <YouTubeAnalyticsCopilotPanel
              channel={channels.find((c) => c.id === selectedChannelId)!}
            />
          )}

          {/* Row 0: YouTube Algorithm Knowledge & Best Posting Time Engine */}
          {ytIntel && (
            <div className="space-y-5 rounded-xl border border-white/10 bg-[#111115] p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-[#25D6CB]" />
                  <h2 className="font-display text-base font-bold text-white">
                    YouTube Algorithm & Best Time to Post — {ytIntel.channelName}
                  </h2>
                </div>
                <span className="font-mono text-[11px] text-[#93C5FD]">
                  TIMEZONE: {ytIntel.studioTimezone} · NICHE: {ytIntel.longSchedule.nicheCategory.toUpperCase()}
                </span>
              </div>

              <p className="text-xs leading-relaxed text-zinc-300">{ytIntel.playbook.nicheSummary}</p>

              {/* Best Posting Windows */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2 rounded-lg border border-white/10 bg-[#09090B] p-4">
                  <p className="font-mono text-[11px] font-semibold text-[#3B82F6]">
                    LONG-FORM (16:9) PEAK UPLOAD SCHEDULE
                  </p>
                  <p className="text-sm font-bold text-white">
                    {ytIntel.longSchedule.primaryWindowLocal}
                  </p>
                  <p className="text-xs text-zinc-300">
                    <strong className="text-white">Target Audience Overlap:</strong>{' '}
                    {ytIntel.longSchedule.targetAudienceWindow}
                  </p>
                  <p className="text-xs text-zinc-300">
                    <strong className="text-white">Best Days:</strong>{' '}
                    {ytIntel.longSchedule.bestDaysOfWeek.join(', ')}
                  </p>
                  <p className="text-xs text-zinc-300">
                    <strong className="text-white">Secondary Window:</strong>{' '}
                    {ytIntel.longSchedule.secondaryWindowLocal}
                  </p>
                  <p className="rounded border border-white/10 bg-[#111115] p-2 text-[11px] text-[#93C5FD]">
                    {ytIntel.longSchedule.uploadLeadTimeNote}
                  </p>
                </div>

                <div className="space-y-2 rounded-lg border border-white/10 bg-[#09090B] p-4">
                  <p className="font-mono text-[11px] font-semibold text-[#795BFA]">
                    YOUTUBE SHORTS (9:16) PEAK UPLOAD SCHEDULE
                  </p>
                  <p className="text-sm font-bold text-white">
                    {ytIntel.shortSchedule.primaryWindowLocal}
                  </p>
                  <p className="text-xs text-zinc-300">
                    <strong className="text-white">Target Audience Overlap:</strong>{' '}
                    {ytIntel.shortSchedule.targetAudienceWindow}
                  </p>
                  <p className="text-xs text-zinc-300">
                    <strong className="text-white">Best Days:</strong>{' '}
                    {ytIntel.shortSchedule.bestDaysOfWeek.join(', ')}
                  </p>
                  <p className="text-xs text-zinc-300">
                    <strong className="text-white">Secondary Window:</strong>{' '}
                    {ytIntel.shortSchedule.secondaryWindowLocal}
                  </p>
                  <p className="rounded border border-white/10 bg-[#111115] p-2 text-[11px] text-[#C4B5FD]">
                    {ytIntel.shortSchedule.uploadLeadTimeNote}
                  </p>
                </div>
              </div>

              {/* Discovery Surfaces Breakdown */}
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-zinc-400">
                  <Layers className="h-3.5 w-3.5 text-[#25D6CB]" />
                  HOW YOUTUBE RECOMMENDS YOUR VIDEOS (4 DISCOVERY SURFACES)
                </p>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {ytIntel.playbook.discoveryEngines.map((eng, i) => (
                    <div key={i} className="space-y-1.5 rounded-lg border border-white/10 bg-[#09090B] p-3.5 text-xs">
                      <p className="font-display font-bold text-white">{eng.surface}</p>
                      <ul className="space-y-0.5 text-[11px] text-zinc-400">
                        {eng.primarySignals.map((sig, j) => (
                          <li key={j}>· {sig}</li>
                        ))}
                      </ul>
                      <p className="pt-1 text-[11px] text-emerald-300">
                        <strong>Studio Action:</strong> {eng.creatorAction}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Retention & Packaging Rules */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="space-y-2 rounded-lg border border-white/10 bg-[#09090B] p-4 text-xs">
                  <p className="font-mono text-[11px] font-semibold text-[#FFB86C]">
                    RETENTION & VISUAL VARIETY ARCHITECTURE
                  </p>
                  <p className="text-zinc-300">
                    <strong className="text-white">First 3 Seconds:</strong>{' '}
                    {ytIntel.playbook.retentionBlueprint.first3SecondsRule}
                  </p>
                  <p className="text-zinc-300">
                    <strong className="text-white">First 30 Seconds:</strong>{' '}
                    {ytIntel.playbook.retentionBlueprint.first30SecondsRule}
                  </p>
                  <p className="text-zinc-300">
                    <strong className="text-white">Visual Interrupt Cadence:</strong>{' '}
                    {ytIntel.playbook.retentionBlueprint.patternInterruptCadence}
                  </p>
                  <p className="text-zinc-300">
                    <strong className="text-white">End-Screen Binge Rule:</strong>{' '}
                    {ytIntel.playbook.retentionBlueprint.endScreenBingeRule}
                  </p>
                </div>

                <div className="space-y-2 rounded-lg border border-white/10 bg-[#09090B] p-4 text-xs">
                  <p className="font-mono text-[11px] font-semibold text-[#25D6CB]">
                    PACKAGING, METADATA & AUDIENCE RULES
                  </p>
                  <p className="text-zinc-300">
                    <strong className="text-white">Thumbnails:</strong>{' '}
                    {ytIntel.playbook.packagingRules.thumbnailComposition}
                  </p>
                  <p className="text-zinc-300">
                    <strong className="text-white">Title Formula:</strong>{' '}
                    {ytIntel.playbook.packagingRules.titleFormula}
                  </p>
                  <p className="text-zinc-300">
                    <strong className="text-white">Pinned Comment Strategy:</strong>{' '}
                    {ytIntel.playbook.packagingRules.pinnedCommentPrompt}
                  </p>
                  <p className="text-zinc-300">
                    <strong className="text-white">Audience Setting:</strong>{' '}
                    {ytIntel.playbook.packagingRules.audienceSettingGuidance}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Row 1: YPP Honest Milestone Bars + Optional Read-Only OAuth */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-emerald-400" />
                  <h2 className="font-display text-base font-semibold text-white">
                    YouTube Partner Program (YPP) Milestone Tracker
                  </h2>
                </div>
                <span className="font-mono text-[11px] text-zinc-400">
                  {ypp?.eligibleEstimate ? 'THRESHOLDS MET' : 'TRACKING REAL DATA'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-lg border border-white/10 bg-[#09090B] p-4">
                  <p className="font-mono text-[11px] text-zinc-400">SUBSCRIBERS</p>
                  <p className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
                    {ypp?.subscribers.toLocaleString()} / 1,000
                  </p>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-white/10">
                    <div className="h-full bg-[#3B82F6]" style={{ width: `${subPct}%` }} />
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#09090B] p-4">
                  <p className="font-mono text-[11px] text-zinc-400">WATCH HOURS (365D)</p>
                  <p className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
                    {ypp?.watchHours.toLocaleString()} / 4,000
                  </p>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-white/10">
                    <div className="h-full bg-[#8B5CF6]" style={{ width: `${watchPct}%` }} />
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#09090B] p-4">
                  <p className="font-mono text-[11px] text-zinc-400">SHORTS VIEWS (90D)</p>
                  <p className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
                    {ypp?.shortsViews90d.toLocaleString()} / 10M
                  </p>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-white/10">
                    <div className="h-full bg-emerald-500" style={{ width: `${shortsPct}%` }} />
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-zinc-400">{ypp?.disclaimer}</p>
            </div>

            {/* Direct YouTube OAuth Upload & Auto-Schedule Card */}
            <div className="flex flex-col justify-between space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <UploadCloud className="h-4 w-4 text-[#3B82F6]" />
                    <h2 className="font-display text-base font-semibold text-white">
                      YouTube Auto-Upload &amp; Schedule
                    </h2>
                  </div>
                  {overview.youtubeOAuth.connected && (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                  )}
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed">{overview.youtubeOAuth.note}</p>

                {overview.youtubeOAuth.connection && overview.youtubeOAuth.connected && (
                  <div className="space-y-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs">
                    <div className="font-mono text-[11px] text-emerald-200">
                      Connected: {overview.youtubeOAuth.connection.youtube_channel_title}
                    </div>
                    <div className="text-[11px] text-zinc-300">
                      Session:{' '}
                      {overview.youtubeOAuth.tokenActive || Boolean(getYouTubeAccessToken())
                        ? 'Active upload & schedule session'
                        : 'Session expired — click Sign in with Google to refresh'}
                    </div>

                    <label className="flex items-center justify-between gap-2 pt-1 cursor-pointer">
                      <span className="text-xs text-white font-medium">
                        Auto-upload newly finished videos
                      </span>
                      <input
                        type="checkbox"
                        disabled={savingYtSettings || !overview.youtubeOAuth.hasUploadScope}
                        checked={Boolean(overview.youtubeOAuth.autoUploadEnabled)}
                        onChange={(e) => handleToggleAutoUpload(e.target.checked)}
                        className="h-4 w-4 rounded border-zinc-600 bg-zinc-950 text-blue-600"
                      />
                    </label>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-zinc-300">Publish Mode:</span>
                      <select
                        disabled={savingYtSettings}
                        value={overview.youtubeOAuth.defaultPrivacy || 'scheduled'}
                        onChange={(e) =>
                          handleChangeDefaultPrivacy(
                            e.target.value as 'scheduled' | 'private' | 'unlisted'
                          )
                        }
                        className="rounded border border-white/15 bg-[#09090B] px-2 py-1 text-[11px] text-white"
                      >
                        <option value="scheduled">Scheduled (Staggered WAT Slot)</option>
                        <option value="private">Private Draft</option>
                        <option value="unlisted">Unlisted</option>
                      </select>
                    </div>
                  </div>
                )}

                <div className="rounded-lg border border-white/10 bg-[#09090B] p-3 text-[11px] text-zinc-400">
                  Sign in with the Google account that owns your YouTube channel. Videos are uploaded with your custom thumbnails, SEO descriptions, tags, and staggered future WAT release dates.
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <GoogleSignInButton
                  onClick={handleConnectYouTube}
                  loading={connectingYt}
                  loadingLabel="Connecting YouTube..."
                  label={
                    overview.youtubeOAuth.connected
                      ? overview.youtubeOAuth.tokenActive || Boolean(getYouTubeAccessToken())
                        ? 'Switch / Re-Sync Google YouTube'
                        : 'Sign in with Google to Refresh Session'
                      : 'Sign in with Google to Connect YouTube'
                  }
                  className="flex-1"
                />
                {overview.youtubeOAuth.connected && (
                  <button
                    type="button"
                    disabled={savingYtSettings}
                    onClick={handleDisconnectYouTube}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-zinc-300 hover:text-white"
                  >
                    <Unplug className="h-3.5 w-3.5" />
                    Disconnect
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Row 1.4: Autonomous Finance & Wealth Engine (5 Pillars · 7-to-1 · YouTube Data API v3) */}
          {financeEngine && (
            <div className="space-y-5 rounded-xl border border-emerald-500/25 bg-[#111115] p-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-emerald-400" />
                    <h2 className="font-display text-base font-bold text-white">
                      Wealth Mechanics — Autonomous Growth &amp; Monetization Engine
                    </h2>
                    <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                      {financeEngine.channelActive ? 'Autopilot Active' : 'Paused'}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400">
                    Evergreen 5-pillar Wealth Mechanics engine with YMYL monetization safety, unified Video + 3D Gold/Emerald Thumbnail + Community JSON output, 7-to-1 weekly funnel cadence, YouTube Data API v3 uploader, and Playwright Community Auto-Poster.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={refillingFinance}
                    onClick={handleRefillFinanceQueue}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#09090B] px-3 py-2 text-xs font-medium text-zinc-100 hover:bg-white/5 disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#25D6CB]" />
                    {refillingFinance ? 'Generating 14-Day Topics...' : 'Refill 14-Day Queue'}
                  </button>
                  <button
                    type="button"
                    disabled={runningNextFinance}
                    onClick={handleRunNextFinanceSlot}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {runningNextFinance ? 'Queueing Slot...' : 'Queue & Render Next Slot'}
                  </button>
                </div>
              </div>

              {/* Engine KPIs */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-white/10 bg-[#09090B] p-3.5">
                  <p className="text-[11px] font-medium text-zinc-400">Pending Topic Queue</p>
                  <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                    {financeEngine.pendingCount}{' '}
                    <span className="text-xs font-normal text-zinc-400">
                      (auto-refill &lt; {financeEngine.autoRefillThreshold})
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-500 tabular-nums">
                    {financeEngine.historyCount} non-repeating topics archived
                  </p>
                </div>

                <div className="rounded-lg border border-white/10 bg-[#09090B] p-3.5">
                  <p className="text-[11px] font-medium text-zinc-400">7-to-1 Weekly Funnel</p>
                  <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                    {financeEngine.cadence.shortsPerWeek} Shorts · {financeEngine.cadence.longPerWeek} Long
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-400">
                    Mon–Sat 45–55s · Sun 8–10m · {financeEngine.cadence.minFunnelShortsPerWeek}+ Funnel Hooks
                  </p>
                </div>

                <div className="rounded-lg border border-white/10 bg-[#09090B] p-3.5">
                  <p className="text-[11px] font-medium text-zinc-400">Peak US/UK Publish Slot</p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#93C5FD] tabular-nums">
                    {financeEngine.cadence.peakPublishUtc}
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-400 tabular-nums">
                    {financeEngine.cadence.peakPublishWat} · Category 27 (Education)
                  </p>
                </div>

                <div className="rounded-lg border border-white/10 bg-[#09090B] p-3.5">
                  <p className="text-[11px] font-medium text-zinc-400">Daily YouTube Quota</p>
                  <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                    {(financeEngine.youtubeUploader?.quota.unitsUsed || 0).toLocaleString()} /{' '}
                    {(financeEngine.youtubeUploader?.quota.quotaLimit || 10000).toLocaleString()}
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-400 tabular-nums">
                    {financeEngine.youtubeUploader?.quota.uploadsToday || 0} /{' '}
                    {financeEngine.youtubeUploader?.quota.maxUploadsPerDay || 6} uploads today (1,600 units/video)
                  </p>
                </div>
              </div>

              {/* 5 Evergreen Content Pillars */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
                  <Database className="h-3.5 w-3.5 text-emerald-400" />
                  <span>5 Evergreen Finance &amp; Wealth Pillars</span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-5">
                  {financeEngine.pillars.map((pillar, idx) => (
                    <div
                      key={pillar.id}
                      className="flex flex-col justify-between space-y-2 rounded-lg border border-white/10 bg-[#09090B] p-3"
                    >
                      <div>
                        <p className="font-mono text-[11px] text-emerald-400">Pillar {idx + 1}</p>
                        <p className="mt-0.5 text-xs font-semibold text-white">{pillar.name}</p>
                        <p className="mt-1 line-clamp-2 text-[11px] text-zinc-400">{pillar.focus}</p>
                      </div>
                      <div className="flex items-center justify-between border-t border-white/10 pt-2 font-mono text-[11px] text-zinc-300 tabular-nums">
                        <span>Queued: {pillar.pendingCount}</span>
                        <span>Done: {pillar.producedCount}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Upcoming 14-Day 7-to-1 Queue */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-zinc-300">
                    Upcoming Scheduled Queue ({financeEngine.upcomingQueue.length})
                  </p>
                  <span className="text-[11px] text-zinc-400">
                    Mon–Sat Shorts link back to each week&apos;s Sunday Long-Form anchor
                  </span>
                </div>
                {financeEngine.upcomingQueue.length === 0 ? (
                  <div className="rounded-lg border border-white/10 bg-[#09090B] p-4 text-xs text-zinc-400">
                    No pending Finance &amp; Wealth topics yet. Click &ldquo;Refill 14-Day Queue&rdquo; to generate 14 non-repeating topics balanced across all 5 pillars.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-white/10 bg-[#09090B]">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-white/10 text-[11px] text-zinc-400">
                        <tr>
                          <th className="px-3 py-2 font-medium">Schedule</th>
                          <th className="px-3 py-2 font-medium">Format</th>
                          <th className="px-3 py-2 font-medium">Pillar</th>
                          <th className="px-3 py-2 font-medium">Topic &amp; Funnel Link</th>
                          <th className="px-3 py-2 text-right font-medium">Length</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {financeEngine.upcomingQueue.slice(0, 14).map((item) => (
                          <tr key={item.id} className="hover:bg-white/[0.02]">
                            <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-zinc-300 tabular-nums">
                              {item.scheduledDate || 'Queued'} · {item.dayOfWeek}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2">
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                  item.format === 'long'
                                    ? 'border border-blue-500/30 bg-blue-500/15 text-blue-300'
                                    : 'border border-violet-500/30 bg-violet-500/15 text-violet-300'
                                }`}
                              >
                                {item.format === 'long' ? 'LONG 16:9' : 'SHORT 9:16'}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-[11px] text-zinc-300">{item.pillarName}</td>
                            <td className="px-3 py-2">
                              <p className="font-medium text-white">{item.title}</p>
                              {item.isFunnelHook && item.funnelParentTitle && (
                                <p className="mt-0.5 flex items-center gap-1 text-[11px] text-emerald-300">
                                  <ArrowRight className="h-3 w-3 shrink-0" />
                                  <span>Funnel hook for Sunday anchor: {item.funnelParentTitle}</span>
                                </p>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-[11px] text-zinc-400 tabular-nums">
                              {formatDuration(item.targetDurationSec)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* YouTube Data API v3 Server Uploader & Quota Log */}
              {financeEngine.youtubeUploader && (
                <div className="grid grid-cols-1 gap-4 border-t border-white/10 pt-4 lg:grid-cols-3">
                  <div className="space-y-2.5 rounded-lg border border-white/10 bg-[#09090B] p-4 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-white">
                      <Terminal className="h-3.5 w-3.5 text-[#25D6CB]" />
                      <span>Server-Side YouTube Data API v3 Auth</span>
                    </div>
                    <div className="space-y-1 text-[11px] text-zinc-300">
                      <p>
                        OAuth Client ID:{' '}
                        <span className={financeEngine.youtubeUploader.readiness.hasClientId ? 'text-emerald-400' : 'text-amber-300'}>
                          {financeEngine.youtubeUploader.readiness.hasClientId ? 'Configured' : 'Missing'}
                        </span>
                      </p>
                      <p>
                        OAuth Client Secret:{' '}
                        <span className={financeEngine.youtubeUploader.readiness.hasClientSecret ? 'text-emerald-400' : 'text-amber-300'}>
                          {financeEngine.youtubeUploader.readiness.hasClientSecret ? 'Configured' : 'Missing'}
                        </span>
                      </p>
                      <p>
                        Persistent Refresh Token:{' '}
                        <span className={financeEngine.youtubeUploader.readiness.hasEnvRefreshToken ? 'text-emerald-400' : 'text-amber-300'}>
                          {financeEngine.youtubeUploader.readiness.hasEnvRefreshToken
                            ? 'Ready (silent auto-refresh)'
                            : financeEngine.youtubeUploader.readiness.hasConnectedDbOAuth
                              ? 'Using connected browser OAuth'
                              : 'Not set in environment'}
                        </span>
                      </p>
                      <p>
                        Default Privacy:{' '}
                        <span className="font-mono text-white">
                          {financeEngine.youtubeUploader.readiness.defaultPrivacy}
                        </span>
                      </p>
                    </div>
                    {!financeEngine.youtubeUploader.readiness.hasEnvRefreshToken && (
                      <div className="rounded border border-white/10 bg-[#111115] p-2.5 text-[11px] text-zinc-400">
                        Run <code className="font-mono text-emerald-300">npm run youtube:auth</code> locally once to generate your <code className="font-mono text-zinc-200">YOUTUBE_REFRESH_TOKEN</code> for headless uploads.
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 rounded-lg border border-white/10 bg-[#09090B] p-4 text-xs lg:col-span-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">Recent Autonomous Upload Logs</span>
                      <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                        {financeEngine.youtubeUploader.logs.length} recorded
                      </span>
                    </div>
                    {financeEngine.youtubeUploader.logs.length === 0 ? (
                      <p className="py-4 text-center text-[11px] text-zinc-500">
                        No YouTube Data API v3 upload attempts logged yet. Uploads trigger automatically after MP4 completion.
                      </p>
                    ) : (
                      <div className="max-h-48 overflow-y-auto">
                        <table className="w-full text-left text-[11px]">
                          <thead className="border-b border-white/10 text-zinc-400">
                            <tr>
                              <th className="py-1.5 pr-2 font-medium">Video</th>
                              <th className="py-1.5 pr-2 font-medium">Privacy / PublishAt</th>
                              <th className="py-1.5 pr-2 font-medium">Status</th>
                              <th className="py-1.5 text-right font-medium">Quota</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/5">
                            {financeEngine.youtubeUploader.logs.map((log) => (
                              <tr key={log.id}>
                                <td className="py-1.5 pr-2 text-zinc-200">
                                  <p className="truncate max-w-[240px]">{log.title}</p>
                                  {log.youtube_video_id && (
                                    <span className="font-mono text-[10px] text-[#93C5FD]">
                                      {log.youtube_video_id}
                                    </span>
                                  )}
                                  {log.error_message && (
                                    <p className="truncate max-w-[240px] text-[10px] text-red-300">
                                      {log.error_message}
                                    </p>
                                  )}
                                </td>
                                <td className="whitespace-nowrap py-1.5 pr-2 font-mono text-zinc-400">
                                  {log.privacy_status}
                                  {log.publish_at_utc ? ` · ${log.publish_at_utc.slice(0, 16)}Z` : ''}
                                </td>
                                <td className="whitespace-nowrap py-1.5 pr-2 font-mono">
                                  <span
                                    className={
                                      log.status === 'failed'
                                        ? 'text-red-300'
                                        : 'text-emerald-300'
                                    }
                                  >
                                    {log.status}
                                  </span>
                                </td>
                                <td className="whitespace-nowrap py-1.5 text-right font-mono text-zinc-400 tabular-nums">
                                  {log.quota_units_spent}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Community Auto-Poster (Playwright · Tue/Thu Polls & Sun Image Teasers) */}
              {financeEngine.communityPoster && (
                <div className="space-y-3 border-t border-white/10 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <MessageSquarePlus className="h-4 w-4 text-[#F59E0B]" />
                        <h3 className="text-xs font-semibold text-white">
                          Community Auto-Poster (Playwright Browser Automation)
                        </h3>
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                            financeEngine.communityPoster.sessionReady
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                          }`}
                        >
                          {financeEngine.communityPoster.sessionReady
                            ? 'youtube_session.json Ready'
                            : 'Session Login Required'}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400">
                        {financeEngine.communityPoster.scheduleRule} · Auto-publishes question, 4 poll options or thumbnail image, and pinned answer funnel comment.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={generatingCommunity !== null}
                        onClick={() => handleGenerateCommunityPost('POLL')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#09090B] px-3 py-1.5 text-[11px] font-medium text-zinc-100 hover:bg-white/5 disabled:opacity-50"
                      >
                        <Sparkles className="h-3 w-3 text-[#F59E0B]" />
                        {generatingCommunity === 'POLL' ? 'Generating Poll...' : 'Generate Tue/Thu Poll'}
                      </button>
                      <button
                        type="button"
                        disabled={generatingCommunity !== null}
                        onClick={() => handleGenerateCommunityPost('IMAGE_TEASER')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#09090B] px-3 py-1.5 text-[11px] font-medium text-zinc-100 hover:bg-white/5 disabled:opacity-50"
                      >
                        <Calendar className="h-3 w-3 text-emerald-400" />
                        {generatingCommunity === 'IMAGE_TEASER'
                          ? 'Generating Teaser...'
                          : 'Generate Sun Image Teaser'}
                      </button>
                    </div>
                  </div>

                  {!financeEngine.communityPoster.sessionReady && (
                    <div className="rounded border border-white/10 bg-[#09090B] p-3 text-[11px] text-zinc-400">
                      Run <code className="font-mono text-[#F59E0B]">npm run youtube:community-login</code> locally once to sign into YouTube Studio and capture <code className="font-mono text-zinc-200">youtube_session.json</code>, then set <code className="font-mono text-zinc-200">YOUTUBE_COMMUNITY_AUTO_POST=true</code>.
                    </div>
                  )}

                  {financeEngine.communityPoster.posts.length === 0 ? (
                    <p className="rounded-lg border border-white/10 bg-[#09090B] p-4 text-[11px] text-zinc-500">
                      No Community Polls or Sunday Image Teasers queued yet. New posts are generated automatically with every Wealth Mechanics video or via the buttons above.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-white/10 bg-[#09090B]">
                      <table className="w-full text-left text-[11px]">
                        <thead className="border-b border-white/10 text-zinc-400">
                          <tr>
                            <th className="px-3 py-2 font-medium">Schedule</th>
                            <th className="px-3 py-2 font-medium">Type</th>
                            <th className="px-3 py-2 font-medium">Prompt &amp; Pinned Funnel Answer</th>
                            <th className="px-3 py-2 font-medium">Status</th>
                            <th className="px-3 py-2 text-right font-medium">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {financeEngine.communityPoster.posts.map((post) => (
                            <tr key={post.id}>
                              <td className="whitespace-nowrap px-3 py-2 font-mono text-zinc-300 tabular-nums">
                                {post.scheduled_date} · {post.publish_time_wat} WAT
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 font-mono">
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-[10px] ${
                                    post.post_type === 'IMAGE_TEASER'
                                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                      : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                                  }`}
                                >
                                  {post.post_type}
                                </span>
                              </td>
                              <td className="px-3 py-2">
                                <p className="font-medium text-white">{post.question_text}</p>
                                {post.post_type === 'POLL' && post.pollOptions.length > 0 && (
                                  <p className="mt-0.5 text-[10px] text-zinc-400">
                                    Options: {post.pollOptions.join(' · ')}
                                  </p>
                                )}
                                <p className="mt-0.5 text-[10px] text-emerald-300">
                                  Pinned comment: {post.pinned_comment_answer}
                                </p>
                                {post.error_message && (
                                  <p className="mt-0.5 text-[10px] text-red-300">{post.error_message}</p>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 font-mono">
                                <span
                                  className={
                                    post.status === 'published'
                                      ? 'text-emerald-300'
                                      : post.status === 'failed'
                                        ? 'text-red-300'
                                        : 'text-zinc-300'
                                  }
                                >
                                  {post.status}
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-right">
                                {post.status !== 'published' ? (
                                  <button
                                    type="button"
                                    disabled={publishingPostId === post.id}
                                    onClick={() => handlePublishCommunityPostNow(post.id)}
                                    className="rounded border border-white/15 bg-[#111115] px-2.5 py-1 text-[10px] font-medium text-white hover:bg-white/10 disabled:opacity-50"
                                  >
                                    {publishingPostId === post.id ? 'Posting...' : 'Publish Now'}
                                  </button>
                                ) : post.youtube_post_url ? (
                                  <a
                                    href={post.youtube_post_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-[10px] text-[#93C5FD] hover:underline"
                                  >
                                    View <ExternalLink className="h-3 w-3" />
                                  </a>
                                ) : null}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Row 1.5: Bulk Upload & Schedule Ready Video Packages */}
          <div className="space-y-5 rounded-xl border border-[#3B82F6]/30 bg-[#111115] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <UploadCloud className="h-4 w-4 text-[#25D6CB]" />
                  <h2 className="font-display text-base font-bold text-white">
                    Bulk Upload &amp; Schedule Ready Video Packages
                  </h2>
                  <span className="font-mono text-xs text-[#25D6CB] tabular-nums">
                    ({readyData?.readyPackages.length ?? 0} ready)
                  </span>
                </div>
                <p className="text-xs text-zinc-400">
                  Select multiple finished MP4 packages with custom thumbnails, SEO descriptions, and tags, review or adjust their staggered WAT release dates, and upload all at once to your connected YouTube channel.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-white/10 bg-[#09090B] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setPkgScope('all')}
                    className={`rounded-md px-3 py-1 font-medium transition-colors ${
                      pkgScope === 'all' ? 'bg-[#3B82F6] text-white' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    All Channels
                  </button>
                  <button
                    type="button"
                    onClick={() => setPkgScope('channel')}
                    className={`rounded-md px-3 py-1 font-medium transition-colors ${
                      pkgScope === 'channel' ? 'bg-[#3B82F6] text-white' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Selected Channel Only
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => loadGrowth()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-zinc-300 hover:text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh Queue
                </button>
              </div>
            </div>

            {bulkResult && (
              <div className="space-y-2 rounded-lg border border-white/10 bg-[#09090B] p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                  <span className="font-semibold text-emerald-400">
                    Uploaded: {bulkResult.uploadedCount}
                  </span>
                  {bulkResult.failedCount > 0 && (
                    <span className="font-semibold text-amber-300">
                      Failed: {bulkResult.failedCount}
                    </span>
                  )}
                </div>
                {bulkResult.uploaded.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {bulkResult.uploaded.map((u) => (
                      <div key={u.videoId} className="flex flex-wrap items-center justify-between gap-2 text-zinc-200">
                        <span className="truncate">{u.title}</span>
                        <div className="flex items-center gap-3 font-mono text-[11px]">
                          {u.scheduledForWat && (
                            <span className="text-[#93C5FD]">{u.scheduledForWat}</span>
                          )}
                          <a
                            href={`https://studio.youtube.com/video/${u.youtubeVideoId}/edit`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[#25D6CB] hover:underline"
                          >
                            YouTube Studio <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {bulkResult.failed.length > 0 && (
                  <div className="space-y-1 border-t border-white/10 pt-2 text-red-300">
                    {bulkResult.failed.map((f) => (
                      <p key={f.videoId}>
                        <strong>{f.title}:</strong> {f.error}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}

            {(readyData?.readyPackages.length ?? 0) === 0 ? (
              <div className="rounded-lg border border-white/10 bg-[#09090B] px-5 py-6 text-center text-xs text-zinc-400">
                No unuploaded MP4 video packages are waiting right now. Newly finished videos automatically appear here ready for bulk YouTube scheduling.
              </div>
            ) : (
              <>
                {/* Batch Controls & Stagger Schedule Builder */}
                <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-white/10 bg-[#09090B] p-4">
                  <div className="flex flex-wrap items-end gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400">Publish Mode</label>
                      <select
                        value={bulkPrivacyMode}
                        onChange={(e) =>
                          setBulkPrivacyMode(e.target.value as 'scheduled' | 'private' | 'unlisted')
                        }
                        className="mt-1 rounded-lg border border-white/15 bg-[#111115] px-3 py-1.5 text-xs text-white"
                      >
                        <option value="scheduled">Scheduled (Staggered Future WAT)</option>
                        <option value="private">Private Drafts (Immediate)</option>
                        <option value="unlisted">Unlisted (Immediate)</option>
                      </select>
                    </div>

                    {bulkPrivacyMode === 'scheduled' && (
                      <>
                        <div>
                          <label className="block text-[11px] text-zinc-400">Start Date</label>
                          <input
                            type="date"
                            value={cadenceStartDate}
                            onChange={(e) => setCadenceStartDate(e.target.value)}
                            className="mt-1 rounded-lg border border-white/15 bg-[#111115] px-2.5 py-1.5 font-mono text-xs text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-zinc-400">Daily Pace</label>
                          <select
                            value={cadencePerDay}
                            onChange={(e) => setCadencePerDay(Number(e.target.value) as 1 | 2)}
                            className="mt-1 rounded-lg border border-white/15 bg-[#111115] px-2.5 py-1.5 text-xs text-white"
                          >
                            <option value={1}>1 Video / Day</option>
                            <option value={2}>2 Videos / Day (14:00 &amp; 17:30)</option>
                          </select>
                        </div>
                        <button
                          type="button"
                          onClick={handleApplyStaggeredCadence}
                          disabled={selectedPkgIds.length === 0}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#111115] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/5 disabled:opacity-50"
                        >
                          <Calendar className="h-3.5 w-3.5 text-[#93C5FD]" />
                          Apply Stagger
                        </button>
                        <button
                          type="button"
                          onClick={handleResetSuggestedSchedules}
                          className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-400 hover:text-white"
                        >
                          Auto Slots
                        </button>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const allIds = (readyData?.readyPackages || []).map((p) => p.id);
                        setSelectedPkgIds(
                          selectedPkgIds.length === allIds.length ? [] : allIds
                        );
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#111115] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/5"
                    >
                      {selectedPkgIds.length === (readyData?.readyPackages.length ?? 0) ? (
                        <CheckSquare className="h-3.5 w-3.5 text-[#25D6CB]" />
                      ) : (
                        <Square className="h-3.5 w-3.5 text-zinc-400" />
                      )}
                      {selectedPkgIds.length === (readyData?.readyPackages.length ?? 0)
                        ? 'Deselect All'
                        : 'Select All'}
                    </button>

                    <button
                      type="button"
                      disabled={selectedPkgIds.length === 0 || bulkUploading}
                      onClick={() => setBulkConfirmOpen(true)}
                      className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#25D6CB] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-[#1EC2B8] disabled:opacity-50"
                    >
                      <UploadCloud className="h-4 w-4" />
                      Bulk Upload &amp; Schedule ({selectedPkgIds.length})
                    </button>
                  </div>
                </div>

                {/* Package Checklist */}
                <div className="divide-y divide-white/10 overflow-hidden rounded-lg border border-white/10 bg-[#09090B]">
                  {(readyData?.readyPackages || []).map((pkg: ReadyYouTubePackage) => {
                    const checked = selectedPkgIds.includes(pkg.id);
                    const sched = scheduleOverrides[pkg.id] || pkg.suggestedSchedule;
                    return (
                      <div
                        key={pkg.id}
                        className={`flex flex-wrap items-center justify-between gap-4 p-3.5 transition-colors ${
                          checked ? 'bg-[#3B82F6]/5' : ''
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <button
                            type="button"
                            onClick={() => togglePackageSelection(pkg.id)}
                            className="shrink-0 text-zinc-300 hover:text-white"
                            aria-label={`Select ${pkg.title}`}
                          >
                            {checked ? (
                              <CheckSquare className="h-4 w-4 text-[#25D6CB]" />
                            ) : (
                              <Square className="h-4 w-4 text-zinc-500" />
                            )}
                          </button>

                          <img
                            src={withPinQuery(`/api/videos/${pkg.id}/thumbnail`)}
                            alt=""
                            className="h-11 w-16 shrink-0 rounded border border-white/10 bg-zinc-900 object-cover"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />

                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="truncate font-display text-sm font-semibold text-white">
                              {pkg.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-zinc-400 tabular-nums">
                              <span className="text-[#93C5FD]">{pkg.channel_name}</span>
                              <span>·</span>
                              <span>{pkg.format === 'short' ? 'Short 9:16' : 'Long 16:9'}</span>
                              <span>·</span>
                              <span>{formatDuration(pkg.duration_sec)}</span>
                              <span>·</span>
                              <span>{formatBytes(pkg.file_size_bytes)}</span>
                              <span>·</span>
                              <span>{pkg.hasCustomThumbnail ? 'Thumb Ready' : 'Auto Frame'}</span>
                              <span>·</span>
                              <span>{pkg.tagsCount} Tags</span>
                            </div>
                            {pkg.youtube_upload_error && (
                              <p className="flex items-center gap-1 text-[11px] text-red-300">
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                {pkg.youtube_upload_error}
                              </p>
                            )}
                          </div>
                        </div>

                        {bulkPrivacyMode === 'scheduled' ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="date"
                              value={sched.scheduleDate}
                              onChange={(e) =>
                                updatePackageSchedule(pkg.id, 'scheduleDate', e.target.value)
                              }
                              className="rounded border border-white/15 bg-[#111115] px-2 py-1 font-mono text-[11px] text-white"
                            />
                            <input
                              type="time"
                              value={sched.publishTimeWat}
                              onChange={(e) =>
                                updatePackageSchedule(pkg.id, 'publishTimeWat', e.target.value)
                              }
                              className="rounded border border-white/15 bg-[#111115] px-2 py-1 font-mono text-[11px] text-white"
                            />
                            <span className="font-mono text-[10px] text-zinc-400">WAT</span>
                          </div>
                        ) : (
                          <span className="font-mono text-[11px] uppercase text-zinc-400">
                            {bulkPrivacyMode}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {(readyData?.uploadedPackages.length ?? 0) > 0 && (
              <div className="space-y-2 border-t border-white/10 pt-4">
                <p className="font-mono text-[11px] font-semibold text-zinc-300">
                  RECENTLY UPLOADED / SCHEDULED ON YOUTUBE ({readyData?.uploadedPackages.length})
                </p>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {(readyData?.uploadedPackages || []).slice(0, 6).map((up) => (
                    <div
                      key={up.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-zinc-200">{up.title}</p>
                        <p className="font-mono text-[10px] text-[#93C5FD] tabular-nums">
                          {up.youtube_scheduled_for
                            ? `Scheduled: ${up.youtube_scheduled_for}`
                            : `Status: ${up.youtube_upload_status}`}
                        </p>
                      </div>
                      <a
                        href={`https://studio.youtube.com/video/${up.youtube_video_id}/edit`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-[#25D6CB] hover:underline"
                      >
                        Studio <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Row 1.75: AI Vertical Shorts Retention Remixer (3-5 Variations) */}
          <div className="space-y-5 rounded-xl border border-[#8B5CF6]/35 bg-[#111115] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Scissors className="h-4 w-4 text-[#C4B5FD]" />
                  <h2 className="font-display text-base font-bold text-white">
                    AI Vertical Shorts Retention Remixer (3–5 Variations)
                  </h2>
                  <span className="font-mono text-xs text-[#C4B5FD] tabular-nums">
                    ({remixSources.length} library source{remixSources.length === 1 ? '' : 's'})
                  </span>
                </div>
                <p className="text-xs text-zinc-400">
                  Analyze existing high-performing library videos using AI-driven intelligent trimming, generate 3–5 retention-optimized 1080×1920 vertical Shorts with top scroll-stop hooks and burned captions, and queue them straight to YouTube bulk scheduling.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={remixClipCount}
                  onChange={(e) => setRemixClipCount(Number(e.target.value) as 3 | 4 | 5)}
                  className="rounded-lg border border-white/15 bg-[#09090B] px-3 py-1.5 text-xs text-white"
                  aria-label="Number of Shorts variations"
                >
                  <option value={3}>3 Variations</option>
                  <option value={4}>4 Variations</option>
                  <option value={5}>5 Variations</option>
                </select>
                <button
                  type="button"
                  disabled={!selectedSourceId || remixAnalyzing}
                  onClick={() => handleAnalyzeForShorts()}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#8B5CF6] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {remixAnalyzing ? 'Analyzing Retention Cuts...' : `Analyze for ${remixClipCount} Shorts`}
                </button>
              </div>
            </div>

            {remixSources.length === 0 ? (
              <div className="rounded-lg border border-white/10 bg-[#09090B] px-5 py-6 text-center text-xs text-zinc-400">
                No completed MP4 library videos are available in this scope yet. Produce a video first, then return here to carve 3–5 vertical Shorts variations.
              </div>
            ) : (
              <div className="space-y-4">
                {/* Library Candidates Ranked by Real Performance Signals */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {remixSources.slice(0, 6).map((src) => {
                    const isSelected = src.id === selectedSourceId;
                    return (
                      <div
                        key={src.id}
                        onClick={() => setSelectedSourceId(src.id)}
                        className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-3.5 transition-colors ${
                          isSelected
                            ? 'border-[#8B5CF6] bg-[#8B5CF6]/10'
                            : 'border-white/10 bg-[#09090B] hover:border-white/25'
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <img
                            src={withPinQuery(`/api/videos/${src.id}/thumbnail`)}
                            alt=""
                            className="h-12 w-16 shrink-0 rounded border border-white/10 bg-zinc-900 object-cover"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="truncate font-display text-sm font-semibold text-white">
                              {src.title}
                            </p>
                            <p className="truncate font-mono text-[11px] text-zinc-400 tabular-nums">
                              {src.channel_name} · {formatDuration(src.duration_sec)} · {src.signalBadges.join(' · ')}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums">
                            {src.performanceScore}/100
                          </span>
                          <button
                            type="button"
                            disabled={remixAnalyzing}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAnalyzeForShorts(src.id);
                            }}
                            className="rounded border border-white/15 bg-[#111115] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:border-[#8B5CF6] hover:text-white disabled:opacity-50"
                          >
                            {remixAnalyzing && isSelected ? 'Analyzing...' : 'Analyze'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Generated Variations Editor & Renderer */}
                {remixAnalysis && (
                  <div className="space-y-4 rounded-lg border border-white/10 bg-[#09090B] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                      <div className="space-y-0.5">
                        <p className="font-mono text-[11px] text-[#C4B5FD]">
                          SOURCE ({formatDuration(remixAnalysis.realDurationSec)} · {remixAnalysis.transcriptCueCount} SRT CUES · MODEL: {remixAnalysis.modelUsed})
                        </p>
                        <p className="text-xs text-zinc-300">{remixAnalysis.sourceSummary}</p>
                      </div>
                      <button
                        type="button"
                        disabled={remixSelectedIndices.length === 0 || remixGenerating}
                        onClick={handleGenerateShortsVariations}
                        className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#25D6CB] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-[#1EC2B8] disabled:opacity-50"
                      >
                        <Scissors className="h-3.5 w-3.5" />
                        {remixGenerating
                          ? `Rendering ${remixSelectedIndices.length} Vertical Shorts...`
                          : `Generate ${remixSelectedIndices.length} Vertical 9:16 Shorts`}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                      {remixAnalysis.variations.map((v) => {
                        const checked = remixSelectedIndices.includes(v.variationIndex);
                        return (
                          <div
                            key={v.variationIndex}
                            className={`space-y-3 rounded-lg border p-4 transition-colors ${
                              checked
                                ? 'border-[#25D6CB]/50 bg-[#25D6CB]/5'
                                : 'border-white/10 bg-[#111115] opacity-70'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => toggleRemixVariationSelection(v.variationIndex)}
                                className="flex items-center gap-2 text-left text-xs font-semibold text-white"
                              >
                                {checked ? (
                                  <CheckSquare className="h-4 w-4 shrink-0 text-[#25D6CB]" />
                                ) : (
                                  <Square className="h-4 w-4 shrink-0 text-zinc-500" />
                                )}
                                <span className="font-mono text-[11px] text-[#93C5FD]">
                                  CLIP #{v.variationIndex} · {v.angleStyle.toUpperCase()}
                                </span>
                              </button>
                              <span className="shrink-0 font-mono text-[11px] font-bold text-emerald-400 tabular-nums">
                                RETENTION {v.retentionScore}/100
                              </span>
                            </div>

                            <div className="space-y-2">
                              <div>
                                <label className="block text-[10px] font-mono text-zinc-400">
                                  SHORTS TITLE
                                </label>
                                <input
                                  type="text"
                                  value={v.variationTitle}
                                  onChange={(e) =>
                                    updateRemixVariation(v.variationIndex, {
                                      variationTitle: e.target.value,
                                    })
                                  }
                                  className="mt-1 w-full rounded border border-white/15 bg-[#09090B] px-2.5 py-1.5 text-xs font-medium text-white outline-none focus:border-[#25D6CB]"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] font-mono text-zinc-400">
                                  TOP HOOK BANNER (BURNED INTO 9:16 FRAME)
                                </label>
                                <input
                                  type="text"
                                  value={v.hookBanner}
                                  onChange={(e) =>
                                    updateRemixVariation(v.variationIndex, {
                                      hookBanner: e.target.value,
                                    })
                                  }
                                  className="mt-1 w-full rounded border border-white/15 bg-[#09090B] px-2.5 py-1.5 text-xs font-semibold text-[#25D6CB] outline-none focus:border-[#25D6CB]"
                                />
                              </div>

                              <div className="grid grid-cols-3 gap-2">
                                <div>
                                  <label className="block text-[10px] font-mono text-zinc-400">
                                    START (SEC)
                                  </label>
                                  <input
                                    type="number"
                                    step="0.5"
                                    min={0}
                                    max={Math.max(0, remixAnalysis.realDurationSec - 4)}
                                    value={v.startSec}
                                    onChange={(e) =>
                                      updateRemixVariation(v.variationIndex, {
                                        startSec: Number(e.target.value),
                                      })
                                    }
                                    className="mt-1 w-full rounded border border-white/15 bg-[#09090B] px-2 py-1 font-mono text-xs text-white"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-mono text-zinc-400">
                                    END (SEC)
                                  </label>
                                  <input
                                    type="number"
                                    step="0.5"
                                    min={Math.min(remixAnalysis.realDurationSec, v.startSec + 4)}
                                    max={remixAnalysis.realDurationSec}
                                    value={v.endSec}
                                    onChange={(e) =>
                                      updateRemixVariation(v.variationIndex, {
                                        endSec: Number(e.target.value),
                                      })
                                    }
                                    className="mt-1 w-full rounded border border-white/15 bg-[#09090B] px-2 py-1 font-mono text-xs text-white"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-mono text-zinc-400">
                                    PACE ({v.estimatedDurationSec}s OUT)
                                  </label>
                                  <select
                                    value={v.playbackSpeed}
                                    onChange={(e) =>
                                      updateRemixVariation(v.variationIndex, {
                                        playbackSpeed: Number(e.target.value),
                                      })
                                    }
                                    className="mt-1 w-full rounded border border-white/15 bg-[#09090B] px-2 py-1 font-mono text-xs text-white"
                                  >
                                    <option value={1}>1.00x</option>
                                    <option value={1.05}>1.05x</option>
                                    <option value={1.1}>1.10x</option>
                                    <option value={1.15}>1.15x</option>
                                  </select>
                                </div>
                              </div>
                            </div>

                            <p className="text-[11px] leading-relaxed text-zinc-300">
                              <strong className="text-white">Retention Logic:</strong> {v.whyItRetains}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {remixResult && (
                  <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                      <span className="font-semibold text-emerald-300">
                        Rendered Vertical 9:16 Shorts: {remixResult.generatedCount}
                      </span>
                      {remixResult.failedCount > 0 && (
                        <span className="font-semibold text-amber-300">
                          Failed: {remixResult.failedCount}
                        </span>
                      )}
                    </div>
                    <div className="space-y-1.5 pt-1">
                      {remixResult.videos.map((rv) => (
                        <div
                          key={rv.videoId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-white/10 bg-[#09090B] px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-white">{rv.title}</p>
                            <p className="font-mono text-[11px] text-zinc-400 tabular-nums">
                              {rv.resolution} · {formatDuration(rv.durationSec)} · {formatBytes(rv.fileSizeBytes)} · {rv.qcPassed ? 'QC Passed' : 'QC Review'} · Hook: {rv.hookBanner}
                            </p>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-[#25D6CB]">
                            Added to Upload Queue
                          </span>
                        </div>
                      ))}
                    </div>
                    {remixResult.failed.length > 0 && (
                      <div className="space-y-1 border-t border-white/10 pt-2 text-red-300">
                        {remixResult.failed.map((f) => (
                          <p key={f.variationIndex}>
                            <strong>{f.title}:</strong> {f.error}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Row 2: Manual Verified Studio Entry + Content Gap Analyzer */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <form
              onSubmit={handleSaveSnapshot}
              className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6"
            >
              <div className="flex items-center gap-2 border-b border-white/10 pb-3">
                <BarChart3 className="h-4 w-4 text-[#3B82F6]" />
                <h2 className="font-display text-base font-semibold text-white">
                  Log Real YouTube Studio Snapshot
                </h2>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-400">Subscribers</label>
                  <input
                    type="number"
                    min={0}
                    value={subs}
                    onChange={(e) => setSubs(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-3 py-1.5 font-mono text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400">Total Channel Views</label>
                  <input
                    type="number"
                    min={0}
                    value={views}
                    onChange={(e) => setViews(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-3 py-1.5 font-mono text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400">Watch Hours (365d)</label>
                  <input
                    type="number"
                    min={0}
                    value={watchHours}
                    onChange={(e) => setWatchHours(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-3 py-1.5 font-mono text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400">Shorts Views (90d)</label>
                  <input
                    type="number"
                    min={0}
                    value={shortsViews90d}
                    onChange={(e) => setShortsViews90d(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-3 py-1.5 font-mono text-xs text-white"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={savingSnap}
                className="rounded-lg bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B82F6] disabled:opacity-50"
              >
                {savingSnap ? 'Saving...' : 'Save Studio Snapshot'}
              </button>
            </form>

            <form
              onSubmit={handleAnalyzeGaps}
              className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6"
            >
              <div className="flex items-center gap-2 border-b border-white/10 pb-3">
                <Sparkles className="h-4 w-4 text-[#8B5CF6]" />
                <h2 className="font-display text-base font-semibold text-white">
                  Trend & Audience Content-Gap Finder
                </h2>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300">Strategic Growth Focus</label>
                <input
                  value={focusGoal}
                  onChange={(e) => setFocusGoal(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none focus:border-[#3B82F6]"
                />
              </div>
              <button
                type="submit"
                disabled={analyzing}
                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {analyzing ? 'Analyzing Audience Gaps...' : 'Generate Gap Roadmap'}
              </button>
            </form>
          </div>

          {/* Gap Roadmap Results */}
          {(overview.profile?.audienceGaps || []).length > 0 && (
            <div className="space-y-3 rounded-xl border border-white/10 bg-[#111115] p-6">
              <h2 className="font-display text-base font-semibold text-white">
                Identified Underserved Content Gaps
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {(overview.profile?.audienceGaps || []).map((gap, i) => (
                  <div
                    key={i}
                    className="space-y-2 rounded-lg border border-white/10 bg-[#09090B] p-4"
                  >
                    <p className="font-mono text-[11px] text-[#93C5FD]">
                      {gap.seriesName} · {gap.format.toUpperCase()}
                    </p>
                    <p className="font-display text-sm font-semibold text-white">
                      {gap.angleTitle}
                    </p>
                    <p className="text-xs text-zinc-400">
                      <strong className="text-zinc-200">Audience Pain:</strong> {gap.audiencePainPoint}
                    </p>
                    <p className="text-xs text-zinc-400">
                      <strong className="text-zinc-200">Opening Hook:</strong> {gap.hookLine}
                    </p>
                    <p className="text-xs text-zinc-400">
                      <strong className="text-zinc-200">Thumbnail Concept:</strong> {gap.thumbnailConcept}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Script Hook & Retention Audits */}
          <div className="space-y-3 rounded-xl border border-white/10 bg-[#111115] p-6">
            <h2 className="font-display text-base font-semibold text-white">
              Script Hook & Retention Audits ({overview.retentionAudits.length})
            </h2>
            {overview.retentionAudits.length === 0 ? (
              <p className="text-xs text-zinc-400">
                No scripts in this channel yet. Generate a script in Script Studio to audit hook strength and pacing.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {overview.retentionAudits.map((a) => (
                  <div
                    key={a.scriptId}
                    className="space-y-2 rounded-lg border border-white/10 bg-[#09090B] p-4 text-xs"
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span className="text-zinc-400">{a.format.toUpperCase()}</span>
                      <span className="font-bold text-emerald-400 tabular-nums">
                        RETENTION SCORE: {a.score}/100
                      </span>
                    </div>
                    <p className="font-display text-sm font-semibold text-white">{a.title}</p>
                    <p className="font-mono text-[11px] text-zinc-400 tabular-nums">
                      Hook: {a.hookStrength}/100 · Pacing: {a.pacingScore}/100 · CTA: {a.ctaScore}/100
                    </p>
                    {a.improvements.length > 0 && (
                      <p className="text-amber-200/90">Next fix: {a.improvements[0]}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal before Bulk YouTube Upload */}
      {bulkConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg space-y-4 rounded-xl border border-white/15 bg-[#111115] p-6">
            <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Confirm Bulk YouTube Upload &amp; Schedule
                </h3>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {selectedPkgIds.length}{' '}
                  {selectedPkgIds.length === 1 ? 'package' : 'packages'} will be uploaded to{' '}
                  <strong className="text-white">
                    {overview?.youtubeOAuth.connection?.youtube_channel_title || 'your connected YouTube channel'}
                  </strong>{' '}
                  with thumbnails, descriptions, and tags.
                </p>
              </div>
              <button
                type="button"
                disabled={bulkUploading}
                onClick={() => setBulkConfirmOpen(false)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-60 space-y-2 overflow-y-auto rounded-lg border border-white/10 bg-[#09090B] p-3 text-xs">
              {(readyData?.readyPackages || [])
                .filter((p) => selectedPkgIds.includes(p.id))
                .map((pkg, idx) => {
                  const sched = scheduleOverrides[pkg.id] || pkg.suggestedSchedule;
                  return (
                    <div
                      key={pkg.id}
                      className="flex items-center justify-between gap-3 border-b border-white/5 pb-2 last:border-0 last:pb-0"
                    >
                      <span className="truncate font-medium text-zinc-200">
                        {idx + 1}. {pkg.title}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-[#93C5FD] tabular-nums">
                        {bulkPrivacyMode === 'scheduled'
                          ? `${sched.scheduleDate} ${sched.publishTimeWat} WAT`
                          : bulkPrivacyMode.toUpperCase()}
                      </span>
                    </div>
                  );
                })}
            </div>

            {!getYouTubeAccessToken() && !overview?.youtubeOAuth?.tokenActive && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                You will be prompted to confirm Google Sign-In for YouTube upload permission before the batch starts.
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={bulkUploading}
                onClick={() => setBulkConfirmOpen(false)}
                className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkUploading}
                onClick={handleExecuteBulkUpload}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#25D6CB] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-[#1EC2B8] disabled:opacity-50"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                {bulkUploading
                  ? 'Uploading & Scheduling...'
                  : `Confirm & Upload (${selectedPkgIds.length})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
