import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Package,
  Play,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UploadCloud,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  apiFetch,
  bulkUploadVideosToYouTubeApi,
  connectYouTubeTokenApi,
  downloadCalendar365CsvApi,
  fetchCalendar365Api,
  fetchYouTubeIntelligenceApi,
  formatBytes,
  formatDuration,
  produceCalendarSlotApi,
  triggerDailyVariedBatchApi,
  updateYouTubeSettingsApi,
  uploadVideoToYouTubeApi,
  withPinQuery,
} from '../lib/api';
import {
  confirmDownloadAttempt,
  downloadBatchZip,
  downloadPickupZip,
  downloadPrivateAsset,
} from '../lib/downloads';
import {
  getYouTubeAccessToken,
  initYouTubeAuthListener,
  signInWithYouTubeGoogle,
} from '../lib/youtubeAuth';
import {
  Calendar365Response,
  Channel,
  GrowthOverview,
  NavSection,
  PickupCollectionResponse,
  PolicyComplianceReport,
  VideoRecord,
  YouTubeIntelligenceResponse,
} from '../types';
import { GoogleSignInButton } from './GoogleSignInButton';

function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(sec).padStart(2, '0')}s`;
}

export function CollectionDashboardView({
  channels,
  onRefresh,
  onPreviewVideo,
  onNavigate,
  isFounder,
}: {
  channels: Channel[];
  onRefresh: () => void;
  onPreviewVideo: (video: VideoRecord) => void;
  onNavigate: (section: NavSection) => void;
  isFounder?: boolean;
}) {
  const [mode, setMode] = useState<string>('all');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [channelFilter, setChannelFilter] = useState<string>('');
  const [formatFilter, setFormatFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');

  const [pickup, setPickup] = useState<PickupCollectionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedCompanionIds, setExpandedCompanionIds] = useState<Record<string, boolean>>({});
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [activeDownload, setActiveDownload] = useState<{ key: string; label: string } | null>(null);
  const [downloadNotice, setDownloadNotice] = useState<{ type: 'info' | 'warning' | 'error'; text: string } | null>(null);

  // Daily Varied Automation, 365-Day Schedule & YouTube Timing Intelligence
  const [ytIntel, setYtIntel] = useState<YouTubeIntelligenceResponse | null>(null);
  const [calendar365, setCalendar365] = useState<Calendar365Response | null>(null);
  const [dailyChannelId, setDailyChannelId] = useState<string>('');
  const [dailyMixMode, setDailyMixMode] = useState<'more_shorts' | 'balanced' | 'shorts_only' | 'long_only'>('more_shorts');
  const [dailyFocusTheme, setDailyFocusTheme] = useState<string>('');
  const [queuingDaily, setQueuingDaily] = useState(false);
  const [producingSlotId, setProducingSlotId] = useState<string | null>(null);

  // Mark as Used Modal state
  const [markingVideo, setMarkingVideo] = useState<VideoRecord | null>(null);
  const [youtubeUrlInput, setYoutubeUrlInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [savingUsed, setSavingUsed] = useState(false);

  // Explicit Confirmation Modal before uploading/publishing to YouTube
  const [ytUploadConfirm, setYtUploadConfirm] = useState<{
    mode: 'single' | 'bulk';
    videos: VideoRecord[];
    privacyMode: 'scheduled' | 'private' | 'unlisted';
    uploading: boolean;
  } | null>(null);
  const [ytOverview, setYtOverview] = useState<GrowthOverview | null>(null);
  const [connectingYt, setConnectingYt] = useState(false);

  // Live countdown ticker
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const loadPickup = useCallback(async () => {
    const qs = new URLSearchParams();
    qs.set('mode', mode);
    if (mode === 'date' && selectedDate) qs.set('date', selectedDate);
    if (mode === 'range') {
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
    }
    if (channelFilter) qs.set('channelId', channelFilter);
    if (formatFilter !== 'all') qs.set('format', formatFilter);
    if (search.trim()) qs.set('search', search.trim());

    try {
      const [data, cal] = await Promise.all([
        apiFetch<PickupCollectionResponse>(`/api/pickup?${qs.toString()}`),
        fetchCalendar365Api().catch(() => null),
      ]);
      setPickup(data);
      if (cal) setCalendar365(cal);
    } catch (err) {
      setDownloadNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load Download Centre collection.',
      });
    } finally {
      setLoading(false);
    }
  }, [mode, selectedDate, startDate, endDate, channelFilter, formatFilter, search]);

  useEffect(() => {
    loadPickup();
  }, [loadPickup]);

  useEffect(() => {
    const targetCh = dailyChannelId || channelFilter || channels.find((c) => c.status === 'active')?.id || channels[0]?.id || '';
    if (!targetCh) return;
    fetchYouTubeIntelligenceApi(targetCh)
      .then((res) => setYtIntel(res))
      .catch(() => {});
    apiFetch<GrowthOverview>(`/api/growth/overview?channelId=${encodeURIComponent(targetCh)}`)
      .then((g) => setYtOverview(g))
      .catch(() => {});
  }, [dailyChannelId, channelFilter, channels]);

  useEffect(() => {
    const unsub = initYouTubeAuthListener();
    return () => unsub();
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      loadPickup();
    }, 6000);
    return () => clearInterval(timer);
  }, [loadPickup]);

  async function handleRunDailyVariedBatch() {
    setQueuingDaily(true);
    setDownloadNotice(null);
    try {
      const res = await triggerDailyVariedBatchApi({
        channelId: dailyChannelId || undefined,
        includeLong: dailyMixMode !== 'shorts_only',
        includeShort: dailyMixMode !== 'long_only',
        mixMode: dailyMixMode,
        fillCapacity: true,
        focusTheme: dailyFocusTheme.trim() || undefined,
        assetMode: 'video',
      });
      setDownloadNotice({
        type: 'info',
        text: res.message,
      });
      setDailyFocusTheme('');
      await loadPickup();
      onRefresh();
    } catch (err) {
      setDownloadNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to start daily varied batch.',
      });
    } finally {
      setQueuingDaily(false);
    }
  }

  async function handleProduceCalendarSlot(slotId: string, slotMode: 'video' | 'audio_kit') {
    setProducingSlotId(slotId);
    setDownloadNotice(null);
    try {
      const res = await produceCalendarSlotApi(slotId, slotMode);
      setDownloadNotice({
        type: 'info',
        text: `Queued "${res.slot.title}" as ${slotMode === 'audio_kit' ? 'Audio MP3 + Upload Kit' : 'Full Video MP4'} (Job ${res.jobId}).`,
      });
      await loadPickup();
      onRefresh();
    } catch (err) {
      setDownloadNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to queue calendar slot.',
      });
    } finally {
      setProducingSlotId(null);
    }
  }

  function copyText(key: string, text: string) {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  async function handleConnectYouTubeFromVault() {
    const targetCh =
      dailyChannelId || channelFilter || channels.find((c) => c.status === 'active')?.id || channels[0]?.id || 'ch-tech-explained';
    setConnectingYt(true);
    setDownloadNotice(null);
    try {
      const { accessToken } = await signInWithYouTubeGoogle();
      const res = await connectYouTubeTokenApi(targetCh, accessToken);
      setYtOverview(res.overview);
      setDownloadNotice({
        type: 'info',
        text: `Connected YouTube channel "${res.channelTitle}". Auto-upload and staggered scheduling are now active.`,
      });
    } catch (err) {
      setDownloadNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Google sign-in for YouTube failed or was cancelled.',
      });
    } finally {
      setConnectingYt(false);
    }
  }

  async function handleToggleVaultAutoUpload(enabled: boolean) {
    const targetCh =
      ytOverview?.channelId ||
      dailyChannelId ||
      channelFilter ||
      channels.find((c) => c.status === 'active')?.id ||
      channels[0]?.id ||
      'ch-tech-explained';
    try {
      const updated = await updateYouTubeSettingsApi({
        channelId: targetCh,
        autoUploadEnabled: enabled,
      });
      setYtOverview(updated);
      setDownloadNotice({
        type: 'info',
        text: enabled
          ? 'Auto-upload enabled: newly finished videos will automatically upload and schedule on YouTube.'
          : 'Auto-upload paused: finished videos will wait here for manual 1-click upload.',
      });
    } catch (err) {
      setDownloadNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not update auto-upload setting.',
      });
    }
  }

  async function executeConfirmedYouTubeUpload() {
    if (!ytUploadConfirm) return;
    setYtUploadConfirm((prev) => (prev ? { ...prev, uploading: true } : prev));
    setDownloadNotice(null);
    try {
      const targetCh =
        ytUploadConfirm.videos[0]?.channel_id ||
        dailyChannelId ||
        channelFilter ||
        channels.find((c) => c.status === 'active')?.id ||
        channels[0]?.id ||
        'ch-tech-explained';

      // Ensure we have an active Google OAuth token in memory or on server before uploading
      if (!getYouTubeAccessToken() && !ytOverview?.youtubeOAuth?.tokenActive) {
        const { accessToken } = await signInWithYouTubeGoogle();
        const syncRes = await connectYouTubeTokenApi(targetCh, accessToken);
        setYtOverview(syncRes.overview);
      }

      if (ytUploadConfirm.mode === 'single' && ytUploadConfirm.videos[0]) {
        const v = ytUploadConfirm.videos[0];
        const assigned = scheduleAssignmentByVideoId.get(v.id);
        const res = await uploadVideoToYouTubeApi(v.id, {
          privacyMode: ytUploadConfirm.privacyMode,
          scheduleDate: ytUploadConfirm.privacyMode === 'scheduled' ? assigned?.scheduleDate : undefined,
          publishTimeWat: ytUploadConfirm.privacyMode === 'scheduled' ? assigned?.publishTimeWat : undefined,
        });
        setDownloadNotice({
          type: 'info',
          text: `"${v.title}" uploaded to YouTube (${res.upload.youtubeVideoId})${
            res.upload.scheduledForWat || res.upload.scheduledPublishAtUtc
              ? ` and scheduled for ${res.upload.scheduledForWat || res.upload.scheduledPublishAtUtc}.`
              : ` as ${res.upload.status}.`
          }`,
        });
      } else {
        const res = await bulkUploadVideosToYouTubeApi({
          videoIds: ytUploadConfirm.videos.map((v) => v.id),
          privacyMode: ytUploadConfirm.privacyMode,
        });
        const firstErr = res.failed[0]?.error;
        setDownloadNotice({
          type: res.failedCount > 0 && res.uploadedCount === 0 ? 'error' : res.failedCount > 0 ? 'warning' : 'info',
          text:
            `YouTube bulk upload finished: ${res.uploadedCount} uploaded/scheduled` +
            (res.failedCount > 0 ? `, ${res.failedCount} failed (${firstErr || 'click Sign in with Google to reconnect YouTube'}).` : '.'),
        });
      }
      setYtUploadConfirm(null);
      await loadPickup();
      onRefresh();
    } catch (err) {
      setDownloadNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'YouTube upload failed. Click Sign in with Google to connect YouTube.',
      });
      setYtUploadConfirm(null);
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleAssetDownload(v: VideoRecord, asset: string, label: string) {
    setDownloadNotice(null);
    setActiveDownload({ key: `${v.id}:${asset}`, label: `Preparing ${label}...` });
    try {
      const outcome = await downloadPrivateAsset({
        videoId: v.id,
        asset,
        title: v.title,
        onProgress: (p) => {
          setActiveDownload({
            key: `${v.id}:${asset}`,
            label:
              p.percent !== null
                ? `${label} ${p.percent}% (${formatBytes(p.loadedBytes)})`
                : `${label} ${formatBytes(p.loadedBytes)}`,
          });
        },
      });
      if (outcome.status === 'needs_confirmation') {
        setDownloadNotice({
          type: 'warning',
          text: `"${v.title}": ${outcome.message} Click "Confirm File Saved" on the item once saved.`,
        });
      } else if (outcome.status === 'completed') {
        setDownloadNotice({
          type: 'info',
          text: `"${v.title}" (${label}) verified downloaded (${formatBytes(outcome.bytesReceived)}).`,
        });
      } else {
        setDownloadNotice({ type: 'error', text: outcome.message });
      }
      await loadPickup();
      onRefresh();
    } catch (err) {
      setDownloadNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Download failed.',
      });
    } finally {
      setActiveDownload(null);
    }
  }

  async function handlePickupZip(options: {
    mode?: string;
    date?: string;
    onlyUndownloaded?: boolean;
    packageKind?: 'full' | 'audio_kits';
    key: string;
    label: string;
  }) {
    setDownloadNotice(null);
    setActiveDownload({ key: options.key, label: `Building ${options.label}...` });
    try {
      const outcome = await downloadPickupZip({
        mode: options.mode || mode,
        date: options.date || selectedDate,
        startDate: mode === 'range' ? startDate : undefined,
        endDate: mode === 'range' ? endDate : undefined,
        onlyUndownloaded: options.onlyUndownloaded,
        packageKind: options.packageKind,
        onProgress: (p) => {
          setActiveDownload({
            key: options.key,
            label:
              p.percent !== null
                ? `${options.label} ${p.percent}% (${formatBytes(p.loadedBytes)})`
                : `${options.label} ${formatBytes(p.loadedBytes)}`,
          });
        },
      });
      setDownloadNotice({
        type: outcome.status === 'completed' ? 'info' : outcome.status === 'needs_confirmation' ? 'warning' : 'error',
        text: outcome.message,
      });
      await loadPickup();
      onRefresh();
    } catch (err) {
      setDownloadNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Package download failed.',
      });
    } finally {
      setActiveDownload(null);
    }
  }

  async function handleBatchDownload() {
    if (selectedIds.length === 0) return;
    setDownloadNotice(null);
    setActiveDownload({ key: 'batch', label: 'Building selected ZIP...' });
    try {
      const outcome = await downloadBatchZip({
        videoIds: selectedIds,
        onProgress: (p) => {
          setActiveDownload({
            key: 'batch',
            label:
              p.percent !== null
                ? `Selected ZIP ${p.percent}% (${formatBytes(p.loadedBytes)})`
                : `Selected ZIP ${formatBytes(p.loadedBytes)}`,
          });
        },
      });
      setDownloadNotice({
        type: outcome.status === 'completed' ? 'info' : 'warning',
        text: outcome.message,
      });
      await loadPickup();
      onRefresh();
    } catch (err) {
      setDownloadNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Batch ZIP download failed.',
      });
    } finally {
      setActiveDownload(null);
    }
  }

  async function handleConfirmSaved(v: VideoRecord, attemptId: string, saved: boolean) {
    await confirmDownloadAttempt(v.id, attemptId, saved);
    setDownloadNotice({
      type: saved ? 'info' : 'warning',
      text: saved
        ? `Confirmed "${v.title}" saved on your device. Moved to Downloaded — Not Yet Used.`
        : `Marked latest download attempt for "${v.title}" as failed. Still Ready to Download.`,
    });
    await loadPickup();
    onRefresh();
  }

  function openMarkUsedModal(v: VideoRecord) {
    setMarkingVideo(v);
    setYoutubeUrlInput(v.used_youtube_url || '');
    setNotesInput(v.used_notes || '');
  }

  async function submitMarkUsed(e: React.FormEvent) {
    e.preventDefault();
    if (!markingVideo) return;
    setSavingUsed(true);
    try {
      await apiFetch(`/api/videos/${markingVideo.id}/mark-used`, {
        method: 'POST',
        body: JSON.stringify({
          used: true,
          youtubeUrl: youtubeUrlInput.trim() || undefined,
          notes: notesInput.trim() || undefined,
        }),
      });
      setMarkingVideo(null);
      await loadPickup();
      onRefresh();
    } finally {
      setSavingUsed(false);
    }
  }

  async function handleMarkNotUsed(v: VideoRecord) {
    await apiFetch(`/api/videos/${v.id}/mark-used`, {
      method: 'POST',
      body: JSON.stringify({ used: false }),
    });
    await loadPickup();
    onRefresh();
  }

  async function togglePreserve(v: VideoRecord) {
    await apiFetch(`/api/videos/${v.id}/preserve`, {
      method: 'PATCH',
      body: JSON.stringify({ preserved: v.preserved !== 1 }),
    });
    await loadPickup();
    onRefresh();
  }

  async function handleDelete(v: VideoRecord) {
    await apiFetch(`/api/videos/${v.id}`, { method: 'DELETE' });
    setSelectedIds((prev) => prev.filter((x) => x !== v.id));
    await loadPickup();
    onRefresh();
  }

  async function handleRetryJob(jobId: string) {
    setDownloadNotice(null);
    try {
      await apiFetch(`/api/jobs/${jobId}/retry`, { method: 'POST' });
      setDownloadNotice({ type: 'info', text: 'Production job re-queued cleanly.' });
      await loadPickup();
      onRefresh();
    } catch (err) {
      setDownloadNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to retry job.',
      });
    }
  }

  async function handleCancelJob(jobId: string) {
    await apiFetch(`/api/jobs/${jobId}/cancel`, { method: 'POST' });
    await loadPickup();
    onRefresh();
  }

  const allVideos = pickup?.videos || [];
  const readyToDownloadList = allVideos.filter((v) => !v.alreadyDownloaded);
  const downloadedNotUsedList = allVideos.filter((v) => v.alreadyDownloaded && !v.alreadyUsed);
  const alreadyUsedList = allVideos.filter((v) => v.alreadyUsed);
  const allQueueJobs = pickup?.pendingAndPausedJobs || [];
  const processingJobsList = allQueueJobs.filter(
    (j) => j.status === 'queued' || j.status === 'running' || j.status === 'paused'
  );
  const failedJobsList = allQueueJobs.filter((j) => j.status === 'failed');

  const todaySummary = pickup?.todaySummary;
  const activeTodayDate = pickup?.todayDate || calendar365?.todayDate || '';
  const todayCompletedCount = todaySummary?.readyToDownload ?? 0;
  const totalBulkReadyCount = pickup?.collectionTotals?.allTime?.produced ?? allVideos.length;
  const totalUndownloadedCount = pickup?.collectionTotals?.allTime?.notDownloaded ?? readyToDownloadList.length;
  const showFounderControls =
    isFounder ?? (pickup?.accountType ? pickup.accountType === 'founder' : false);
  const limitsBanner = showFounderControls ? pickup?.limitsStatus?.primaryLockBanner : null;
  const capacityBanner = showFounderControls ? pickup?.allocation?.capacityBanner : null;
  const planUsage = pickup?.planUsage;
  const activeChannelNames = channels
    .filter((c) => c.status === 'active')
    .map((c) => c.name)
    .join(' · ');

  // Assign each un-uploaded video a distinct staggered YouTube Schedule Slot (Date + WAT time — never upload all at once)
  const scheduleAssignmentByVideoId = new Map<
    string,
    { scheduleDate: string; publishTimeWat: string; audienceWindow: string; dayNumber: number }
  >();
  if (calendar365 && calendar365.calendarDays.length > 0) {
    const futureSlots = calendar365.calendarDays.filter(
      (s) => s.scheduled_date >= (calendar365.tomorrowDate || activeTodayDate)
    );
    const assignedSlotIds = new Set<string>();
    const unuploadedVideos = allVideos.filter((v) => !v.alreadyUsed);
    unuploadedVideos.forEach((vid) => {
      const sameFmtSlot =
        futureSlots.find((s) => s.format === vid.format && !assignedSlotIds.has(s.id)) ||
        futureSlots.find((s) => !assignedSlotIds.has(s.id));
      if (sameFmtSlot) {
        assignedSlotIds.add(sameFmtSlot.id);
        scheduleAssignmentByVideoId.set(vid.id, {
          scheduleDate: sameFmtSlot.scheduled_date,
          publishTimeWat: sameFmtSlot.upload_time_wat,
          audienceWindow: sameFmtSlot.audience_timezone_window,
          dayNumber: sameFmtSlot.day_number,
        });
      }
    });
  }

  const renderVideoCard = (v: VideoRecord) => {
    const isSelected = selectedIds.includes(v.id);
    const companionOpen = Boolean(expandedCompanionIds[v.id]);
    const companion = v.companion;
    const isAudioKitOnly = v.production_mode === 'audio_kit' && !v.mp4_path;
    const latestPendingAttempt = (v.downloadHistory || []).find(
      (a) => a.status === 'needs_confirmation'
    );

    let policyLabel = 'Policy Check Pending';
    let policyStatus = v.policy_status || 'pending';
    try {
      if (v.policy_report_json) {
        const parsed = JSON.parse(v.policy_report_json) as PolicyComplianceReport;
        if (parsed.statusLabel) {
          policyLabel = parsed.statusLabel;
          policyStatus = parsed.status;
        }
      }
    } catch {
      // ignore
    }

    return (
      <div
        key={v.id}
        className="rounded-xl border border-white/10 bg-[#111115] p-5 transition-colors hover:border-white/20"
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
          {/* Thumbnail & Selection */}
          <div className="flex items-start gap-3 lg:w-[220px] lg:shrink-0">
            <button
              type="button"
              onClick={() => toggleSelect(v.id)}
              className="mt-1 text-zinc-400 hover:text-white"
              aria-label="Select video for ZIP package"
            >
              {isSelected ? (
                <CheckSquare className="h-4 w-4 text-[#3B82F6]" />
              ) : (
                <Square className="h-4 w-4" />
              )}
            </button>
            <div className="relative flex h-24 w-40 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-zinc-950">
              {!brokenThumbs[v.id] ? (
                <img
                  src={withPinQuery(`/api/videos/${v.id}/thumbnail?format=jpg`)}
                  alt={v.title}
                  referrerPolicy="no-referrer"
                  onError={() => setBrokenThumbs((prev) => ({ ...prev, [v.id]: true }))}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex flex-col items-center justify-center gap-1 px-2 text-center">
                  <Play className="h-5 w-5 text-[#3B82F6]" />
                  <span className="font-mono text-[10px] text-zinc-400">
                    {v.format === 'short' ? '9:16 Short' : '16:9 Long'}
                  </span>
                </div>
              )}
              <button
                type="button"
                onClick={() => onPreviewVideo(v)}
                className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity hover:opacity-100"
                title="Preview Video & QC"
              >
                <Play className="h-6 w-6 text-white" />
              </button>
            </div>
          </div>

          {/* Core Video Metadata & Actions */}
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-zinc-400 tabular-nums">
              <span className="text-zinc-300">ID: {v.id}</span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-400">COMPLETED & QC PASSED</span>
              <span aria-hidden="true">·</span>
              {v.alreadyDownloaded ? (
                <span className="font-semibold text-[#93C5FD]">
                  ALREADY DOWNLOADED ({v.download_count || 1}×)
                </span>
              ) : v.download_status === 'needs_confirmation' ? (
                <span className="font-semibold text-amber-400">NEEDS SAVE CONFIRMATION</span>
              ) : v.download_status === 'failed' ? (
                <span className="font-semibold text-red-400">LAST DOWNLOAD FAILED</span>
              ) : (
                <span className="font-semibold text-zinc-200">NOT DOWNLOADED</span>
              )}
              <span aria-hidden="true">·</span>
              {v.alreadyUsed ? (
                <span className="font-semibold text-emerald-400">
                  ALREADY USED {v.used_at ? `(${v.used_at.slice(0, 10)})` : ''}
                </span>
              ) : (
                <span className="text-zinc-400">NOT USED ON YOUTUBE</span>
              )}
            </div>

            <h3 className="font-display text-base font-semibold text-white">{v.title}</h3>

            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-zinc-400 tabular-nums">
              <span>{v.channel_name}</span>
              <span aria-hidden="true">·</span>
              <span>Produced On: {v.production_date || v.created_at.slice(0, 10)}</span>
              <span aria-hidden="true">·</span>
              <span>
                {isAudioKitOnly
                  ? `${v.format === 'short' ? 'Short' : 'Long'} Audio + Upload Kit`
                  : v.format === 'short'
                    ? 'Short 9:16'
                    : 'Long 16:9'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{v.resolution}</span>
              <span aria-hidden="true">·</span>
              <span>{formatDuration(v.duration_sec)}</span>
              <span aria-hidden="true">·</span>
              <span>{formatBytes(v.file_size_bytes)}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  policyStatus === 'passed'
                    ? 'text-emerald-400'
                    : policyStatus === 'failed'
                      ? 'text-red-400'
                      : 'text-amber-400'
                }
              >
                {policyLabel}
              </span>
              {v.last_downloaded_at && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Last downloaded: {v.last_downloaded_at.slice(0, 16).replace('T', ' ')}</span>
                </>
              )}
            </div>

            {companion && (() => {
              const assignedSlot = scheduleAssignmentByVideoId.get(v.id);
              return (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/10 pt-2 text-xs text-zinc-200 tabular-nums">
                  {assignedSlot && !v.alreadyUsed ? (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#FFB86C]">
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      Schedule on YouTube for: {assignedSlot.scheduleDate} at {assignedSlot.publishTimeWat} WAT
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#FFB86C]">
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      Best Time to Schedule: {companion.recommendedPublishWindow}
                    </span>
                  )}
                  <span aria-hidden="true" className="text-zinc-600">·</span>
                  <span className="text-zinc-300">
                    Peak Window: {companion.recommendedPublishWindow}
                  </span>
                  {companion.bestDaysOfWeek && companion.bestDaysOfWeek.length > 0 && (
                    <>
                      <span aria-hidden="true" className="text-zinc-600">·</span>
                      <span className="text-zinc-300">
                        Best Days: <strong className="text-white">{companion.bestDaysOfWeek.join(', ')}</strong>
                      </span>
                    </>
                  )}
                </div>
              );
            })()}

            {(() => {
              try {
                if (!v.licensing_summary_json) return null;
                const parsed = JSON.parse(v.licensing_summary_json) as {
                  assets?: Array<{
                    provider?: string;
                    licenseName?: string;
                    commercialUsePermitted?: boolean;
                    attributionRequired?: boolean;
                    attributionText?: string;
                  }>;
                };
                const assets = parsed.assets || [];
                if (assets.length === 0) return null;
                const credits = assets
                  .filter((a) => a.attributionRequired && a.attributionText)
                  .map((a) => a.attributionText)
                  .filter(Boolean);
                const licenseLabels = Array.from(
                  new Set(assets.map((a) => a.licenseName || a.provider).filter(Boolean))
                );
                return (
                  <div className="font-mono text-[11px] text-zinc-400">
                    <span>Copyright Clearance: {licenseLabels.join(' · ')}</span>
                    {credits.length > 0 && (
                      <span className="ml-2 text-amber-300">· Attribution: {credits.join('; ')}</span>
                    )}
                  </div>
                );
              } catch {
                return null;
              }
            })()}

            {v.youtube_video_id && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-xs text-blue-200 tabular-nums">
                <UploadCloud className="h-3.5 w-3.5 shrink-0 text-[#60A5FA]" />
                <span>
                  {v.youtube_upload_status === 'scheduled' && v.youtube_scheduled_for
                    ? `Scheduled on YouTube (${v.youtube_scheduled_for})`
                    : `Uploaded to YouTube (${v.youtube_video_id})`}
                </span>
                <a
                  href={`https://studio.youtube.com/video/${v.youtube_video_id}/edit`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[#93C5FD] hover:underline"
                >
                  Open in YouTube Studio
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}

            {v.youtube_upload_status === 'failed' && v.youtube_upload_error && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                YouTube Upload Error: {v.youtube_upload_error}
              </div>
            )}

            {v.alreadyUsed && (v.used_youtube_url || v.used_notes) && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-200">
                {v.used_youtube_url && (
                  <a
                    href={v.used_youtube_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[#93C5FD] hover:underline"
                  >
                    YouTube Reference
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {v.used_notes && <span className="text-zinc-300">Note: {v.used_notes}</span>}
              </div>
            )}

            {/* Pending Blob Save Confirmation Banner */}
            {latestPendingAttempt && !v.alreadyDownloaded && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                <span>
                  Browser started download (attempt #{latestPendingAttempt.attempt_number}). Did the file finish saving to your device?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleConfirmSaved(v, latestPendingAttempt.id, true)}
                    className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-500"
                  >
                    <Check className="h-3 w-3" />
                    Confirm File Saved
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConfirmSaved(v, latestPendingAttempt.id, false)}
                    className="inline-flex items-center gap-1 rounded border border-red-400/40 px-2.5 py-1 font-medium text-red-200 hover:bg-red-500/20"
                  >
                    <X className="h-3 w-3" />
                    Download Failed
                  </button>
                </div>
              </div>
            )}

            {/* Primary Download & Manual Usage Actions */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {!isAudioKitOnly && (
                <button
                  type="button"
                  onClick={() => handleAssetDownload(v, 'mp4', 'MP4')}
                  disabled={activeDownload !== null}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  {activeDownload?.key === `${v.id}:mp4`
                    ? activeDownload.label
                    : v.alreadyDownloaded
                      ? 'Re-download MP4'
                      : 'Download MP4'}
                </button>
              )}

              <button
                type="button"
                onClick={() => handleAssetDownload(v, 'zip', 'ZIP')}
                disabled={activeDownload !== null}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#8B5CF6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-60"
              >
                <Package className="h-3.5 w-3.5" />
                {activeDownload?.key === `${v.id}:zip`
                  ? activeDownload.label
                  : v.alreadyDownloaded
                    ? 'Re-download ZIP'
                    : 'Full Package ZIP'}
              </button>

              {!isAudioKitOnly && !v.youtube_video_id && (
                <button
                  type="button"
                  onClick={() =>
                    setYtUploadConfirm({
                      mode: 'single',
                      videos: [v],
                      privacyMode: 'scheduled',
                      uploading: false,
                    })
                  }
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  Upload &amp; Schedule to YouTube
                </button>
              )}

              {!v.alreadyUsed ? (
                <button
                  type="button"
                  onClick={() => openMarkUsedModal(v)}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  MARK AS USED
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleMarkNotUsed(v)}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/5"
                >
                  MARK AS NOT USED
                </button>
              )}

              {!isAudioKitOnly && (
                <button
                  type="button"
                  onClick={() => onPreviewVideo(v)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-white/5"
                >
                  <Play className="h-3 w-3" />
                  Preview
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  setExpandedCompanionIds((prev) => ({ ...prev, [v.id]: !prev[v.id] }))
                }
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-white/5"
              >
                <FileText className="h-3 w-3 text-[#3B82F6]" />
                Upload Guide
                {companionOpen ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>

              <div className="ml-auto flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => togglePreserve(v)}
                  title={v.preserved === 1 ? 'File preserved' : 'Mark preserved'}
                  className="rounded-lg border border-white/10 p-1.5 text-zinc-300 hover:bg-white/5"
                >
                  {v.preserved === 1 ? (
                    <Shield className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <ShieldOff className="h-3.5 w-3.5 text-zinc-500" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(v)}
                  title="Delete video files"
                  className="rounded-lg border border-white/10 p-1.5 text-zinc-400 hover:border-red-500/40 hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Secondary Individual File Downloads */}
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
              {[
                { asset: 'audio', label: 'Audio MP3' },
                { asset: 'thumbnail-png', label: 'Thumbnail PNG' },
                { asset: 'thumbnail-jpg', label: 'Thumbnail JPG' },
                { asset: 'subtitles', label: 'SRT' },
                { asset: 'vtt', label: 'VTT' },
                { asset: 'script', label: 'Script' },
                { asset: 'description', label: 'Description' },
                { asset: 'metadata', label: 'Metadata JSON' },
                { asset: 'policy-report', label: 'Policy Report' },
              ].map((item) => (
                <button
                  key={item.asset}
                  type="button"
                  onClick={() => handleAssetDownload(v, item.asset, item.label)}
                  disabled={activeDownload !== null}
                  className="rounded border border-white/10 bg-[#09090B] px-2 py-1 text-zinc-300 hover:border-white/25 hover:text-white disabled:opacity-50"
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Expandable Upload Companion & Manual Checklist */}
            {companionOpen && companion && (
              <div className="mt-3 space-y-3 rounded-lg border border-white/10 bg-[#09090B] p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                  <span className="font-display font-semibold text-white">
                    Manual YouTube Studio Upload Companion (Zero YouTube OAuth)
                  </span>
                  <span className="font-mono text-[11px] text-[#93C5FD]">
                    Recommended Visibility: {companion.recommendedVisibility} · {companion.categorySuggestion}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] text-zinc-400">TITLE</span>
                      <button
                        type="button"
                        onClick={() => copyText(`${v.id}-title`, companion.suggestedTitle)}
                        className="inline-flex items-center gap-1 text-[11px] text-[#3B82F6] hover:underline"
                      >
                        <Copy className="h-3 w-3" />
                        {copiedKey === `${v.id}-title` ? 'Copied' : 'Copy Title'}
                      </button>
                    </div>
                    <p className="rounded border border-white/10 bg-[#111115] p-2 text-zinc-200">
                      {companion.suggestedTitle}
                    </p>

                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] text-zinc-400">TAGS & HASHTAGS</span>
                      <button
                        type="button"
                        onClick={() => copyText(`${v.id}-tags`, companion.tags.join(', '))}
                        className="inline-flex items-center gap-1 text-[11px] text-[#3B82F6] hover:underline"
                      >
                        <Copy className="h-3 w-3" />
                        {copiedKey === `${v.id}-tags` ? 'Copied' : 'Copy Tags'}
                      </button>
                    </div>
                    <p className="rounded border border-white/10 bg-[#111115] p-2 font-mono text-[11px] text-zinc-300">
                      {companion.tags.join(', ') || 'None'}
                    </p>

                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] text-zinc-400">DESCRIPTION + CHAPTERS</span>
                      <button
                        type="button"
                        onClick={() => copyText(`${v.id}-desc`, companion.description)}
                        className="inline-flex items-center gap-1 text-[11px] text-[#3B82F6] hover:underline"
                      >
                        <Copy className="h-3 w-3" />
                        {copiedKey === `${v.id}-desc` ? 'Copied' : 'Copy Description'}
                      </button>
                    </div>
                    <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded border border-white/10 bg-[#111115] p-2 font-sans text-[11px] text-zinc-300">
                      {companion.description}
                    </pre>
                  </div>

                  <div className="space-y-2">
                    <p className="font-mono text-[11px] text-zinc-400">POLICY, AUDIENCE & PEAK TIMING</p>
                    <div className="space-y-1.5 rounded border border-white/10 bg-[#111115] p-2.5 text-[11px] text-zinc-300">
                      <p>
                        <strong className="text-white">Publish Window:</strong> {companion.recommendedPublishWindow}
                      </p>
                      {companion.bestDaysOfWeek && companion.bestDaysOfWeek.length > 0 && (
                        <p>
                          <strong className="text-white">Best Days:</strong> {companion.bestDaysOfWeek.join(', ')}
                        </p>
                      )}
                      {companion.uploadLeadTimeNote && (
                        <p>
                          <strong className="text-white">Upload Lead Time:</strong> {companion.uploadLeadTimeNote}
                        </p>
                      )}
                      {companion.pinnedCommentPrompt && (
                        <div className="flex items-start justify-between gap-2 rounded border border-white/10 bg-[#09090B] p-2">
                          <p>
                            <strong className="text-[#93C5FD]">Pin This Comment:</strong> {companion.pinnedCommentPrompt}
                          </p>
                          <button
                            type="button"
                            onClick={() => copyText(`${v.id}-pin`, companion.pinnedCommentPrompt || '')}
                            className="shrink-0 text-[#3B82F6] hover:underline"
                          >
                            {copiedKey === `${v.id}-pin` ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      )}
                      <p>
                        <strong className="text-white">Audience:</strong> {companion.audienceGuidance}
                      </p>
                      <p>
                        <strong className="text-white">Synthetic Disclosure:</strong>{' '}
                        {companion.syntheticDisclosureGuidance}
                      </p>
                      <p>
                        <strong className="text-white">Provenance:</strong> {companion.copyrightAndProvenance}
                      </p>
                    </div>
                    <p className="font-mono text-[11px] text-zinc-400">MANUAL UPLOAD CHECKLIST</p>
                    <ul className="space-y-1 rounded border border-white/10 bg-[#111115] p-2.5 text-[11px] text-zinc-300">
                      {companion.manualUploadChecklist.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-7">
      {/* Clean Top Header Bar */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <p className="font-mono text-xs font-medium text-[#93C5FD] tabular-nums">
            {todaySummary?.todayDisplayLabel || activeTodayDate || 'Today'} · {activeChannelNames || 'Tech Explained'}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-white">
            Download Centre
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Clear view of today&apos;s created videos, bulk ZIP downloads, tomorrow&apos;s scheduled video, and exact best times to upload to YouTube.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('media-library')}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-white/15 bg-[#111115] px-4 py-2 text-xs font-semibold text-zinc-100 hover:bg-white/5"
          >
            <Upload className="h-3.5 w-3.5 text-[#3B82F6]" />
            Upload Source Video
          </button>

          <button
            type="button"
            onClick={() => {
              loadPickup();
              onRefresh();
            }}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 bg-[#111115] px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-white/5"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Commercial Customer Plan Allowance Bar (Never exposes Founder ceilings) */}
      {!showFounderControls && planUsage && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#111115] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-300 tabular-nums">
            <span className="font-semibold text-white">
              Plan: {planUsage.effectivePlan.name}
            </span>
            <span className="font-mono text-zinc-400">
              Today: {planUsage.usage.videosToday}/{planUsage.effectivePlan.daily_video_limit} videos
            </span>
            <span className="font-mono text-zinc-400">
              Month: {planUsage.usage.videosThisMonth}/{planUsage.effectivePlan.monthly_video_limit} videos
            </span>
            <span className="font-mono text-[#25D6CB]">
              Remaining today: {planUsage.remaining.videosToday}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('billing')}
            className="shrink-0 whitespace-nowrap rounded-lg border border-[#795BFA]/40 bg-[#795BFA]/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#795BFA]/25"
          >
            Package & Upgrade
          </button>
        </div>
      )}

      {/* Owner-Only Active Production Limit / Google AI Capacity Banners */}
      {showFounderControls && limitsBanner && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-5 py-4">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 font-mono text-xs font-bold text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{limitsBanner.title}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Resets in {formatCountdown(limitsBanner.countdownSeconds)}</span>
            </div>
            <p className="text-xs text-amber-100/90">{limitsBanner.message}</p>
            <p className="font-mono text-[11px] text-amber-200/80 tabular-nums">
              Next reset: {limitsBanner.nextResetLocal} · Daily {pickup?.limitsStatus?.periods?.daily?.totalUsed ?? 0}/{pickup?.limitsStatus?.periods?.daily?.totalMax ?? 0} · Weekly {pickup?.limitsStatus?.periods?.weekly?.totalUsed ?? 0}/{pickup?.limitsStatus?.periods?.weekly?.totalMax ?? 0} · Monthly {pickup?.limitsStatus?.periods?.monthly?.totalUsed ?? 0}/{pickup?.limitsStatus?.periods?.monthly?.totalMax ?? 0} · Yearly {pickup?.limitsStatus?.periods?.yearly?.totalUsed ?? 0}/{pickup?.limitsStatus?.periods?.yearly?.totalMax ?? 0}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('limits')}
            className="shrink-0 whitespace-nowrap rounded-lg border border-amber-400/30 px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/20"
          >
            Production Limits
          </button>
        </div>
      )}

      {showFounderControls && capacityBanner && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-4">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 font-mono text-xs font-bold text-red-300">
              <XCircle className="h-4 w-4 shrink-0" />
              <span>{capacityBanner.title}</span>
              <span aria-hidden="true">·</span>
              <span>Model: {capacityBanner.model}</span>
            </div>
            <p className="text-xs text-red-100/90">{capacityBanner.message}</p>
            <p className="font-mono text-[11px] text-red-200/80">
              {capacityBanner.reason} · {capacityBanner.resetNote}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('apis')}
            className="shrink-0 whitespace-nowrap rounded-lg border border-red-400/30 px-3 py-1.5 text-xs font-semibold text-red-100 hover:bg-red-500/20"
          >
            Google AI Capacity
          </button>
        </div>
      )}

      {activeDownload && (
        <div className="rounded-lg border border-[#3B82F6]/30 bg-[#3B82F6]/10 px-4 py-3 font-mono text-xs text-[#93C5FD]">
          Streaming securely: {activeDownload.label}
        </div>
      )}

      {downloadNotice && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs ${
            downloadNotice.type === 'error'
              ? 'border-red-500/30 bg-red-500/10 text-red-200'
              : downloadNotice.type === 'warning'
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          {downloadNotice.text}
        </div>
      )}

      {/* BOLD & CLEAR: Produced Today + Bulk Download | Next Scheduled YouTube Release + Best Time */}
      <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-white/10 bg-[#111115] lg:grid-cols-12 lg:divide-x lg:divide-white/10">
        {/* LEFT: Produced Today & Bulk Download Vault */}
        <div className="flex flex-col justify-between gap-5 p-6 lg:col-span-7">
          <div className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <p className="font-mono text-xs font-semibold text-[#25D6CB] tabular-nums">
                  Production Date · {activeTodayDate || 'Africa/Lagos'}
                </p>
                <h2 className="mt-0.5 font-display text-lg font-bold text-white">
                  Produced Today &amp; Bulk Download Vault
                </h2>
              </div>
              {calendar365 && (
                <span className="font-mono text-xs text-zinc-400 tabular-nums">
                  Free AI Budget:{' '}
                  {calendar365.freeCapacitySummary.apiOptimalMix
                    ? `${calendar365.freeCapacitySummary.apiOptimalMix.longCount} Long + ${calendar365.freeCapacitySummary.apiOptimalMix.shortCount} Shorts (${calendar365.freeCapacitySummary.apiOptimalMix.totalCount}/day)`
                    : `~${calendar365.freeCapacitySummary.maxFullVideosPerDayFreeTier} videos/day`}
                </span>
              )}
            </div>

            {/* Two Clear Bold Numbers */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-medium text-zinc-400">Produced Today ({activeTodayDate})</p>
                <p className="mt-1 font-display text-3xl font-bold text-white tabular-nums">
                  {todayCompletedCount} {todayCompletedCount === 1 ? 'Video' : 'Videos'}
                </p>
                <p className="mt-1 text-xs text-zinc-300 tabular-nums">
                  {(todaySummary?.currentlyProducing ?? 0) > 0
                    ? `${todaySummary?.currentlyProducing} video rendering now (created today)`
                    : todayCompletedCount > 0
                      ? 'Rendered today and ready to schedule on YouTube'
                      : 'No render finished today yet'}
                </p>
              </div>

              <div>
                <p className="text-xs font-medium text-zinc-400">New Undownloaded Videos (Ready Now)</p>
                <p className="mt-1 font-display text-3xl font-bold text-[#25D6CB] tabular-nums">
                  {totalUndownloadedCount} {totalUndownloadedCount === 1 ? 'Video' : 'Videos'}
                </p>
                <p className="mt-1 text-xs text-zinc-300 tabular-nums">
                  {totalBulkReadyCount} total in archive vault · Upload new videos together &amp; schedule across separate days
                </p>
              </div>
            </div>

            {/* Today's Production Batch Slots (Long + Multiple Shorts) */}
            {calendar365?.todaySlots && calendar365.todaySlots.length > 0 && (
              <div className="divide-y divide-white/10 border-t border-white/10 pt-2">
                {calendar365.todaySlots.map((slot) => (
                  <div key={slot.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-1.5 last:pb-0">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="font-mono text-[11px] font-semibold text-[#93C5FD] tabular-nums">
                        {slot.scheduled_date} · {slot.channel_name} · {slot.format === 'short' ? 'Short 9:16' : 'Long 16:9'} · {slot.upload_time_wat} WAT · {slot.status.toUpperCase()}
                      </p>
                      <p className="font-display text-sm font-bold text-white">{slot.title}</p>
                    </div>
                    {slot.status === 'planned' && (
                      <button
                        type="button"
                        disabled={producingSlotId === slot.id}
                        onClick={() => handleProduceCalendarSlot(slot.id, 'video')}
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5" />
                        {producingSlotId === slot.id ? 'Starting...' : 'Produce'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Primary Bulk Download Action Row */}
          <div className="flex flex-wrap items-center gap-2.5 border-t border-white/10 pt-4">
            <button
              type="button"
              onClick={() =>
                handlePickupZip({
                  mode: 'all',
                  onlyUndownloaded: true,
                  packageKind: 'full',
                  key: 'pickup-undownloaded',
                  label: 'New Undownloaded Videos ZIP',
                })
              }
              disabled={activeDownload !== null || totalUndownloadedCount === 0}
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#25D6CB] px-4 py-2.5 text-xs font-bold text-[#09090B] hover:bg-[#1EC2B8] disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {activeDownload?.key === 'pickup-undownloaded'
                ? activeDownload.label
                : `Download Undownloaded Only (${totalUndownloadedCount})`}
            </button>

            <button
              type="button"
              onClick={() =>
                handlePickupZip({
                  mode: 'all',
                  onlyUndownloaded: false,
                  packageKind: 'full',
                  key: 'bulk-all-videos',
                  label: 'Full Archive ZIP',
                })
              }
              disabled={activeDownload !== null || totalBulkReadyCount === 0}
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-white/15 bg-[#09090B] px-3.5 py-2.5 text-xs font-semibold text-zinc-200 hover:bg-white/5 disabled:opacity-50"
            >
              <Package className="h-3.5 w-3.5 text-zinc-400" />
              {activeDownload?.key === 'bulk-all-videos'
                ? activeDownload.label
                : `Re-Download All Archive (${totalBulkReadyCount})`}
            </button>

            {todayCompletedCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  handlePickupZip({
                    mode: 'today',
                    packageKind: 'full',
                    key: 'pickup-today',
                    label: "Today's Videos ZIP",
                  })
                }
                disabled={activeDownload !== null}
                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-white/15 bg-[#09090B] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-white/5 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5 text-[#25D6CB]" />
                {activeDownload?.key === 'pickup-today'
                  ? activeDownload.label
                  : `Today's Only (${todayCompletedCount})`}
              </button>
            )}

            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={handleBatchDownload}
                disabled={activeDownload !== null}
                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#8B5CF6] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50"
              >
                <Package className="h-3.5 w-3.5" />
                Selected ({selectedIds.length}) ZIP
              </button>
            )}
          </div>
        </div>

        {/* RIGHT: Next Scheduled YouTube Release Date + Exact Best Publish Time */}
        <div className="flex flex-col justify-between gap-4 border-t border-white/10 p-6 lg:col-span-5 lg:border-t-0">
          {calendar365 && calendar365.tomorrowSlots.length > 0 ? (
            <>
              <div className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/10 pb-3">
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#FFB86C] tabular-nums">
                      YouTube Release Date · {calendar365.tomorrowDayLabel}
                    </p>
                    <h2 className="mt-0.5 font-display text-lg font-bold text-white">
                      Next Day Scheduled ({calendar365.tomorrowDate})
                    </h2>
                  </div>
                  <span className="font-mono text-xs text-zinc-400 tabular-nums">
                    Day {calendar365.tomorrowSlots[0].day_number} of {calendar365.totalDays}
                  </span>
                </div>

                <div className="divide-y divide-white/10">
                  {calendar365.tomorrowSlots.map((slot) => (
                    <div key={slot.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-mono text-xs text-zinc-300 tabular-nums">
                          {slot.channel_name} · {slot.format === 'short' ? 'Short (9:16)' : 'Long (16:9)'} · {slot.status.toUpperCase()}
                        </p>
                        <span className="font-mono text-xs font-semibold text-[#FFB86C] tabular-nums">
                          {slot.scheduled_date} · {slot.upload_time_wat} WAT
                        </span>
                      </div>
                      <p className="font-display text-sm font-bold leading-snug text-white">
                        {slot.title}
                      </p>
                      <p className="text-xs text-zinc-400">{slot.angle}</p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <span className="text-[11px] text-zinc-400">
                          Peak Window: {slot.audience_timezone_window}
                        </span>
                        <button
                          type="button"
                          disabled={producingSlotId === slot.id || slot.status === 'queued' || slot.status === 'produced'}
                          onClick={() => handleProduceCalendarSlot(slot.id, 'video')}
                          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
                        >
                          <Play className="h-3.5 w-3.5" />
                          {producingSlotId === slot.id
                            ? 'Queueing...'
                            : slot.status === 'produced'
                              ? 'Ready to Schedule'
                              : slot.status === 'queued'
                                ? 'Production Queued'
                                : `Pre-Produce (${slot.format === 'short' ? 'Short' : 'Long'})`}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <p className="border-t border-white/10 pt-2.5 text-xs text-zinc-400">
                  Produce and upload anytime beforehand, then set YouTube Visibility to <strong className="text-white">Schedule</strong> at each slot&apos;s WAT time — never publish bulk videos all at once.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
                <button
                  type="button"
                  onClick={() => downloadCalendar365CsvApi().catch(() => {})}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-medium text-zinc-200 hover:text-white"
                >
                  <Download className="h-3.5 w-3.5 text-[#25D6CB]" />
                  Export 365-Day Schedule CSV
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('planner')}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-[#93C5FD] hover:underline"
                >
                  <Calendar className="h-3.5 w-3.5" />
                  View All 365 Scheduled Dates
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-2 text-xs text-zinc-400">
              <p className="font-display text-base font-bold text-white">Next Scheduled Release</p>
              <p>Loading your 365-day YouTube schedule...</p>
            </div>
          )}
        </div>
      </div>

      {/* Compact Custom Batch & Niche Best-Time Reference Strip */}
      <div className="space-y-3 rounded-xl border border-white/10 bg-[#111115] px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white whitespace-nowrap">
              <Sparkles className="h-3.5 w-3.5 text-[#25D6CB]" />
              Bulk Long + Shorts Studio Batch
            </span>
            {calendar365?.freeCapacitySummary?.recommendedMix && (
              <span className="font-mono text-xs text-[#25D6CB] tabular-nums">
                · Ready Today: {calendar365.freeCapacitySummary.recommendedMix.longCount} Long +{' '}
                {calendar365.freeCapacitySummary.recommendedMix.shortCount} Shorts (
                {calendar365.freeCapacitySummary.recommendedMix.totalCount} videos)
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
            {ytIntel && (
              <span className="tabular-nums">
                <strong className="text-white">{ytIntel.channelName}:</strong> Long {ytIntel.longSchedule.primaryWindowLocal} · Short {ytIntel.shortSchedule.primaryWindowLocal}
              </span>
            )}
            <button
              type="button"
              onClick={() => onNavigate('growth')}
              className="shrink-0 whitespace-nowrap font-semibold text-[#93C5FD] hover:underline"
            >
              Best Upload Times Guide
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={dailyChannelId}
            onChange={(e) => setDailyChannelId(e.target.value)}
            className="rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-white outline-none"
          >
            <option value="">Auto-Rotate Active Channels</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.status})
              </option>
            ))}
          </select>
          <select
            value={dailyMixMode}
            onChange={(e) =>
              setDailyMixMode(e.target.value as 'more_shorts' | 'balanced' | 'shorts_only' | 'long_only')
            }
            className="rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-white outline-none"
          >
            <option value="more_shorts">Long + More Shorts (Recommended)</option>
            <option value="shorts_only">Shorts Only Burst</option>
            <option value="balanced">Balanced Long + Shorts</option>
            <option value="long_only">Long Deep Dives Only</option>
          </select>
          <input
            type="text"
            value={dailyFocusTheme}
            onChange={(e) => setDailyFocusTheme(e.target.value)}
            placeholder="Optional focus (news, gadgets, AI, cybersecurity, apps — blank = full creative mix)..."
            className="min-w-[220px] flex-1 rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-[#3B82F6]"
          />
          <button
            type="button"
            onClick={handleRunDailyVariedBatch}
            disabled={queuingDaily}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#25D6CB] px-4 py-1.5 text-xs font-bold text-[#09090B] hover:bg-[#1EC2B8] disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {queuingDaily
              ? 'Researching & Queueing...'
              : dailyMixMode === 'more_shorts' && calendar365?.freeCapacitySummary?.recommendedMix
                ? `Produce Bulk Batch (${calendar365.freeCapacitySummary.recommendedMix.longCount}L + ${calendar365.freeCapacitySummary.recommendedMix.shortCount}S)`
                : "Produce Today's Varied Batch"}
          </button>
        </div>
      </div>

      {/* Date-History Selector & Collection Filters at the top */}
      <div className="space-y-3 rounded-xl border border-white/10 bg-[#111115] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 pr-1 font-mono text-[11px] text-zinc-400">
            <Calendar className="h-3.5 w-3.5 text-[#3B82F6]" />
            DATE HISTORY:
          </span>
          {[
            { id: 'all', label: 'All Dates' },
            { id: 'today', label: 'Today' },
            { id: 'yesterday', label: 'Yesterday' },
            { id: 'last7', label: 'Last 7 Days' },
            { id: 'week', label: 'This Week' },
            { id: 'month', label: 'This Month' },
            { id: 'year', label: 'This Year' },
            { id: 'range', label: 'Custom Range' },
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => {
                setMode(btn.id);
                if (btn.id !== 'date') setSelectedDate('');
              }}
              className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === btn.id
                  ? 'bg-[#3B82F6] text-white'
                  : 'border border-white/10 bg-[#09090B] text-zinc-300 hover:bg-white/5'
              }`}
            >
              {btn.label}
            </button>
          ))}

          <select
            value={mode === 'date' ? selectedDate : ''}
            onChange={(e) => {
              const val = e.target.value;
              if (val) {
                setMode('date');
                setSelectedDate(val);
              } else {
                setMode('all');
                setSelectedDate('');
              }
            }}
            className="ml-auto rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 font-mono text-xs text-white outline-none"
          >
            <option value="">Jump to historical date...</option>
            {(pickup?.availableDates || []).map((d) => (
              <option key={d} value={d}>
                {d === pickup?.todayDate ? `${d} (Today)` : d === pickup?.yesterdayDate ? `${d} (Yesterday)` : d}
              </option>
            ))}
          </select>
        </div>

        {mode === 'range' && (
          <div className="flex flex-wrap items-center gap-3 border-t border-white/5 pt-3">
            <label className="text-xs text-zinc-400">
              From:
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="ml-2 rounded border border-white/10 bg-[#09090B] px-2.5 py-1 font-mono text-xs text-white"
              />
            </label>
            <label className="text-xs text-zinc-400">
              To:
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="ml-2 rounded border border-white/10 bg-[#09090B] px-2.5 py-1 font-mono text-xs text-white"
              />
            </label>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 border-t border-white/5 pt-3 sm:grid-cols-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search videos by title..."
            className="rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-[#3B82F6]"
          />
          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            className="rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-white outline-none"
          >
            <option value="">All Channels</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value)}
            className="rounded-lg border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-white outline-none"
          >
            <option value="all">All Formats (Long + Shorts)</option>
            <option value="long">Long-Form (16:9)</option>
            <option value="short">Shorts (9:16)</option>
          </select>
        </div>
      </div>

      {/* Three Stage Counters Strip (Real DB Counts) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-white/10 bg-[#111115] p-5">
          <p className="font-mono text-xs text-[#93C5FD]">1. READY TO DOWNLOAD</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
            {readyToDownloadList.length} {readyToDownloadList.length === 1 ? 'video' : 'videos'}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            AI has finished these videos. You have not downloaded them yet.
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#111115] p-5">
          <p className="font-mono text-xs text-amber-300">2. DOWNLOADED — NOT YET USED</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
            {downloadedNotUsedList.length} {downloadedNotUsedList.length === 1 ? 'video' : 'videos'}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            You have downloaded these videos, waiting to be manually uploaded to YouTube and marked used.
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#111115] p-5">
          <p className="font-mono text-xs text-emerald-400">3. ALREADY USED</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
            {alreadyUsedList.length} {alreadyUsedList.length === 1 ? 'video' : 'videos'}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            Videos you have manually marked as uploaded to YouTube. Preserved in history.
          </p>
        </div>
      </div>

      {/* Direct YouTube Account Connection & Auto-Schedule Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#111115] px-5 py-4">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <UploadCloud className="h-4 w-4 text-[#3B82F6]" />
            <p className="font-display text-sm font-bold text-white">
              {ytOverview?.youtubeOAuth?.connected
                ? `YouTube Connected: ${ytOverview.youtubeOAuth.connection?.youtube_channel_title || 'Channel'}`
                : 'Connect Your YouTube Account for Automated Uploads'}
            </p>
            {ytOverview?.youtubeOAuth?.connected &&
              (ytOverview.youtubeOAuth.tokenActive || Boolean(getYouTubeAccessToken())) && (
                <span className="font-mono text-[11px] text-emerald-400">· Active Upload Session</span>
              )}
          </div>
          <p className="text-xs text-zinc-400">
            {ytOverview?.youtubeOAuth?.connected
              ? ytOverview.youtubeOAuth.tokenActive || Boolean(getYouTubeAccessToken())
                ? 'Finished videos can auto-upload with thumbnails, SEO tags, and staggered future WAT release schedules.'
                : 'Your Google upload session expired. Click Sign in with Google to refresh automated uploading.'
              : 'Sign in with Google once to connect your YouTube channel and automate video uploads & staggered scheduling.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {ytOverview?.youtubeOAuth?.connected && ytOverview.youtubeOAuth.hasUploadScope && (
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-zinc-200">
              <input
                type="checkbox"
                checked={Boolean(ytOverview.youtubeOAuth.autoUploadEnabled)}
                onChange={(e) => handleToggleVaultAutoUpload(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-950 text-blue-600"
              />
              <span>Auto-Upload New Videos</span>
            </label>
          )}
          <GoogleSignInButton
            onClick={handleConnectYouTubeFromVault}
            loading={connectingYt}
            loadingLabel="Connecting..."
            label={
              ytOverview?.youtubeOAuth?.connected
                ? ytOverview.youtubeOAuth.tokenActive || Boolean(getYouTubeAccessToken())
                  ? 'Re-Sync Google YouTube'
                  : 'Refresh Google Session'
                : 'Connect YouTube with Google'
            }
          />
        </div>
      </div>

      {/* Live Pipeline Queue Status (Separate from Completed Videos) */}
      {pickup && pickup.pendingAndPausedJobs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111115] px-5 py-3.5 text-xs">
          <div className="flex flex-wrap items-center gap-4 font-mono text-zinc-300 tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-white">
              <Clock className="h-3.5 w-3.5 text-[#3B82F6]" />
              IN PIPELINE (NOT READY FOR DOWNLOAD):
            </span>
            <span>Producing: {todaySummary?.currentlyProducing ?? 0}</span>
            <span>Paused / Waiting Quota: {todaySummary?.waitingForQuota ?? 0}</span>
            <span>Failed: {todaySummary?.failedOrIncomplete ?? 0}</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('queue')}
            className="font-medium text-[#3B82F6] hover:underline"
          >
            Inspect Queue
          </button>
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-white/10 bg-[#111115] p-8 text-center text-sm text-zinc-400">
          Loading Download Centre collection...
        </div>
      ) : (
        <div className="space-y-8">
          {allVideos.length === 0 && (
            <div className="space-y-2 rounded-xl border border-white/10 bg-[#111115] p-8 text-center">
              <p className="font-display text-base font-semibold text-white">NO COMPLETED VIDEOS IN CURRENT FILTER</p>
              <p className="text-xs text-zinc-400">
                {showFounderControls && todaySummary?.nextProductionDate ? (
                  <>
                    No completed videos match the selected date or filters. Next daily production allowance opens:{' '}
                    <span className="font-mono text-zinc-200">{todaySummary.nextProductionDate}</span>.
                  </>
                ) : (
                  'No completed videos match the selected date or filters. Launch a production from AI Video Studio or Shorts Factory.'
                )}
              </p>
            </div>
          )}

          {/* SECTION 1: READY TO DOWNLOAD */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
              <div>
                <h2 className="font-display text-lg font-semibold text-white">
                  1. Ready to Download ({readyToDownloadList.length})
                </h2>
                <p className="text-xs text-zinc-400">
                  Completed MP4s, thumbnails, subtitles, scripts, policy reports, and upload guides waiting for pickup.
                </p>
              </div>
              {readyToDownloadList.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {readyToDownloadList.some((v) => v.production_mode !== 'audio_kit' && !v.youtube_video_id) && (
                    <button
                      type="button"
                      onClick={() =>
                        setYtUploadConfirm({
                          mode: 'bulk',
                          videos: readyToDownloadList.filter(
                            (v) => v.production_mode !== 'audio_kit' && !v.youtube_video_id
                          ),
                          privacyMode: 'scheduled',
                          uploading: false,
                        })
                      }
                      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
                    >
                      <UploadCloud className="h-3.5 w-3.5" />
                      Bulk Upload &amp; Schedule to YouTube (
                      {
                        readyToDownloadList.filter(
                          (v) => v.production_mode !== 'audio_kit' && !v.youtube_video_id
                        ).length
                      }
                      )
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      handlePickupZip({
                        mode,
                        date: selectedDate,
                        onlyUndownloaded: true,
                        key: 'ready-zip',
                        label: 'Ready to Download ZIP',
                      })
                    }
                    disabled={activeDownload !== null}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Ready Videos ({readyToDownloadList.length})
                  </button>
                </div>
              )}
            </div>
            {readyToDownloadList.length === 0 ? (
              <p className="rounded-xl border border-white/10 bg-[#111115] px-5 py-4 text-xs text-zinc-400">
                All completed videos in this view have already been downloaded.
              </p>
            ) : (
              <div className="space-y-3">{readyToDownloadList.map(renderVideoCard)}</div>
            )}
          </section>

          {/* SECTION 2: DOWNLOADED — NOT YET USED */}
          <section className="space-y-3">
            <div className="border-b border-white/10 pb-2">
              <h2 className="font-display text-lg font-semibold text-white">
                2. Downloaded — Not Yet Used ({downloadedNotUsedList.length})
              </h2>
              <p className="text-xs text-zinc-400">
                Already saved to your device. After manually uploading to YouTube Studio, click MARK AS USED.
              </p>
            </div>
            {downloadedNotUsedList.length === 0 ? (
              <p className="rounded-xl border border-white/10 bg-[#111115] px-5 py-4 text-xs text-zinc-400">
                No downloaded videos awaiting manual YouTube upload in this view.
              </p>
            ) : (
              <div className="space-y-3">{downloadedNotUsedList.map(renderVideoCard)}</div>
            )}
          </section>

          {/* SECTION 3: ALREADY USED */}
          <section className="space-y-3">
            <div className="border-b border-white/10 pb-2">
              <h2 className="font-display text-lg font-semibold text-white">
                3. Already Used ({alreadyUsedList.length})
              </h2>
              <p className="text-xs text-zinc-400">
                Manually marked as uploaded to YouTube. Videos remain archived here for reference or re-download.
              </p>
            </div>
            {alreadyUsedList.length === 0 ? (
              <p className="rounded-xl border border-white/10 bg-[#111115] px-5 py-4 text-xs text-zinc-400">
                No videos marked as used yet in this date range.
              </p>
            ) : (
              <div className="space-y-3">{alreadyUsedList.map(renderVideoCard)}</div>
            )}
          </section>

          {/* SECTION 4: PROCESSING (ACTIVE / QUEUED / PAUSED) */}
          <section className="space-y-3">
            <div className="border-b border-white/10 pb-2">
              <h2 className="font-display text-lg font-semibold text-white">
                4. Processing ({processingJobsList.length})
              </h2>
              <p className="text-xs text-zinc-400">
                Active, queued, or quota-paused production jobs in progress. Completed packages automatically appear in Section 1.
              </p>
            </div>
            {processingJobsList.length === 0 ? (
              <p className="rounded-xl border border-white/10 bg-[#111115] px-5 py-4 text-xs text-zinc-400">
                No active or paused production jobs right now.
              </p>
            ) : (
              <div className="space-y-3">
                {processingJobsList.map((job) => (
                  <div
                    key={job.id}
                    className="overflow-hidden rounded-xl border border-white/10 bg-[#111115]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4 p-4">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-zinc-400 tabular-nums">
                          <span className={job.status === 'paused' ? 'text-amber-300' : 'text-[#3B82F6]'}>
                            {job.status.toUpperCase()}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{job.channel_name}</span>
                          <span aria-hidden="true">·</span>
                          <span>{job.format === 'short' ? 'Short 9:16' : 'Long 16:9'}</span>
                          <span aria-hidden="true">·</span>
                          <span>Step: {job.current_step}</span>
                          {job.retry_after_at && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-300">Resume window: {job.retry_after_at.slice(0, 19).replace('T', ' ')}</span>
                            </>
                          )}
                        </div>
                        <p className="font-display text-sm font-semibold text-white">{job.title}</p>
                        {job.pause_reason && (
                          <p className="text-xs text-amber-300">{job.pause_reason}</p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="font-mono text-xs font-semibold text-white tabular-nums">
                          {job.progress_pct}%
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCancelJob(job.id)}
                          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-red-500/30 px-2.5 py-1.5 text-xs text-red-300 hover:bg-red-500/10"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Cancel
                        </button>
                      </div>
                    </div>
                    <div className="h-1 w-full bg-white/5">
                      <div
                        className={`h-full ${job.status === 'paused' ? 'bg-amber-500' : 'bg-[#3B82F6]'}`}
                        style={{ width: `${job.progress_pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* SECTION 5: FAILED — NEEDS ATTENTION */}
          <section className="space-y-3">
            <div className="border-b border-white/10 pb-2">
              <h2 className="font-display text-lg font-semibold text-white">
                5. Failed — Needs Attention ({failedJobsList.length})
              </h2>
              <p className="text-xs text-zinc-400">
                Interrupted or failed builds that did not pass final output packaging. Retry cleanly without wasting completed work.
              </p>
            </div>
            {failedJobsList.length === 0 ? (
              <p className="rounded-xl border border-white/10 bg-[#111115] px-5 py-4 text-xs text-zinc-400">
                Zero failed jobs. All historical runs completed cleanly.
              </p>
            ) : (
              <div className="space-y-3">
                {failedJobsList.map((job) => (
                  <div
                    key={job.id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-red-500/25 bg-[#111115] p-4"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-zinc-400">
                        <span className="text-red-400">FAILED</span>
                        <span aria-hidden="true">·</span>
                        <span>{job.channel_name}</span>
                        <span aria-hidden="true">·</span>
                        <span>Step: {job.current_step}</span>
                      </div>
                      <p className="font-display text-sm font-semibold text-white">{job.title}</p>
                      <p className="text-xs text-red-300">{job.error_message || 'Production pipeline interrupted.'}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleRetryJob(job.id)}
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Retry Job
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCancelJob(job.id)}
                        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/5"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* MARK AS USED MODAL (Manual YouTube reference only — Zero YouTube OAuth) */}
      {markingVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={submitMarkUsed}
            className="w-full max-w-md space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6"
          >
            <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-white">Mark Video as Used</h3>
                <p className="mt-0.5 text-xs text-zinc-400">{markingVideo.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setMarkingVideo(null)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300">
                YouTube Video URL (optional manual reference)
              </label>
              <input
                type="url"
                value={youtubeUrlInput}
                onChange={(e) => setYoutubeUrlInput(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none focus:border-[#3B82F6]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300">Notes (optional)</label>
              <textarea
                rows={2}
                value={notesInput}
                onChange={(e) => setNotesInput(e.target.value)}
                placeholder="e.g. Scheduled for Friday 15:00 WAT on Tech Explained..."
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none focus:border-[#3B82F6]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMarkingVideo(null)}
                className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingUsed}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {savingUsed ? 'Saving...' : 'Confirm Mark as Used'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EXPLICIT CONFIRMATION MODAL BEFORE DIRECT YOUTUBE UPLOAD & SCHEDULE */}
      {ytUploadConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg space-y-4 rounded-xl border border-white/15 bg-[#111115] p-6">
            <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Confirm Upload &amp; Staggered YouTube Schedule
                </h3>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {ytUploadConfirm.videos.length}{' '}
                  {ytUploadConfirm.videos.length === 1 ? 'video' : 'videos'} will be uploaded with
                  thumbnail, SEO description, tags, and staggered publish times.
                </p>
              </div>
              <button
                type="button"
                disabled={ytUploadConfirm.uploading}
                onClick={() => setYtUploadConfirm(null)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-48 overflow-y-auto space-y-2 rounded-lg border border-white/10 bg-[#09090B] p-3 text-xs">
              {ytUploadConfirm.videos.map((vid, idx) => {
                const slot = scheduleAssignmentByVideoId.get(vid.id);
                return (
                  <div key={vid.id} className="flex items-center justify-between gap-3 border-b border-white/5 pb-2 last:border-0 last:pb-0">
                    <span className="truncate font-medium text-zinc-200">
                      {idx + 1}. {vid.title}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-[#93C5FD] tabular-nums">
                      {ytUploadConfirm.privacyMode === 'scheduled'
                        ? slot
                          ? `${slot.scheduleDate} ${slot.publishTimeWat} WAT`
                          : 'Next Open WAT Slot'
                        : ytUploadConfirm.privacyMode.toUpperCase()}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-300">
                YouTube Publish Mode
              </label>
              <select
                disabled={ytUploadConfirm.uploading}
                value={ytUploadConfirm.privacyMode}
                onChange={(e) =>
                  setYtUploadConfirm((prev) =>
                    prev
                      ? {
                          ...prev,
                          privacyMode: e.target.value as 'scheduled' | 'private' | 'unlisted',
                        }
                      : prev
                  )
                }
                className="w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none focus:border-[#3B82F6]"
              >
                <option value="scheduled">Scheduled (Staggered Future WAT Time — Recommended)</option>
                <option value="private">Private Draft (Review in YouTube Studio first)</option>
                <option value="unlisted">Unlisted (Share via link only)</option>
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={ytUploadConfirm.uploading}
                onClick={() => setYtUploadConfirm(null)}
                className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={ytUploadConfirm.uploading}
                onClick={executeConfirmedYouTubeUpload}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                {ytUploadConfirm.uploading
                  ? 'Uploading & Scheduling...'
                  : `Confirm Upload (${ytUploadConfirm.videos.length})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
