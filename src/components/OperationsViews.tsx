import {
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Download,
  Package,
  Play,
  RotateCcw,
  Shield,
  ShieldCheck,
  ShieldOff,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { apiFetch, formatBytes, formatDuration, formatUsd, withPinQuery } from '../lib/api';
import { downloadBatchZip, downloadPrivateAsset } from '../lib/downloads';
import { Channel, JobScene, PolicyComplianceReport, ProductionJob, VideoRecord } from '../types';

export function ProductionQueueView({
  jobs,
  onRefresh,
}: {
  jobs: ProductionJob[];
  onRefresh: () => void;
}) {
  const [expandedJobId, setExpandedJobId] = useState<string | null>(null);
  const [jobScenes, setJobScenes] = useState<Record<string, JobScene[]>>({});

  async function toggleExpand(jobId: string) {
    if (expandedJobId === jobId) {
      setExpandedJobId(null);
      return;
    }
    setExpandedJobId(jobId);
    const detail = await apiFetch<{ scenes: JobScene[] }>(`/api/jobs/${jobId}`);
    setJobScenes((prev) => ({ ...prev, [jobId]: detail.scenes }));
  }

  async function handleRetry(id: string) {
    await apiFetch(`/api/jobs/${id}/retry`, { method: 'POST' });
    onRefresh();
  }

  async function handleCancel(id: string) {
    await apiFetch(`/api/jobs/${id}/cancel`, { method: 'POST' });
    onRefresh();
  }

  const activeAndRecent = jobs.slice(0, 30);

  return (
    <div className="space-y-6">
      <div className="border-b border-white/10 pb-6">
        <h1 className="font-display text-2xl font-bold text-white">Production Queue</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Persistent background worker status. Jobs continue running even when your browser is closed and recover on server restart.
        </p>
      </div>

      {activeAndRecent.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-[#111115] p-8 text-center text-sm text-zinc-400">
          No jobs in queue. Start a production job from Overview, AI Video Studio, or Shorts Factory.
        </div>
      ) : (
        <div className="space-y-4">
          {activeAndRecent.map((job) => {
            const isExpanded = expandedJobId === job.id;
            const scenes = jobScenes[job.id] || [];
            const logs = (() => {
              try {
                return JSON.parse(job.logs_json || '[]') as Array<{ ts: string; message: string }>;
              } catch {
                return [];
              }
            })();

            return (
              <div
                key={job.id}
                className="overflow-hidden rounded-xl border border-white/10 bg-[#111115]"
              >
                <div className="flex flex-wrap items-center justify-between gap-4 p-5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-zinc-400 tabular-nums">
                      <span
                        className={
                          job.status === 'completed'
                            ? 'text-emerald-400'
                            : job.status === 'failed'
                              ? 'text-red-400'
                              : 'text-[#3B82F6]'
                        }
                      >
                        {job.status.toUpperCase()}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{job.channel_name}</span>
                      <span aria-hidden="true">·</span>
                      <span>{job.resolution}</span>
                      <span aria-hidden="true">·</span>
                      <span>Mode: {job.production_mode}</span>
                      <span aria-hidden="true">·</span>
                      <span>Step: {job.current_step}</span>
                      {job.visual_provider_used && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Provider: {job.visual_provider_used}</span>
                        </>
                      )}
                    </div>
                    <h3 className="mt-1 font-display text-base font-semibold text-white">
                      {job.title}
                    </h3>
                    {job.error_message && (
                      <p className="mt-1 text-xs text-red-400">Failure: {job.error_message}</p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-white tabular-nums">
                      {job.progress_pct}%
                    </span>
                    {(job.status === 'failed' || job.status === 'cancelled') && (
                      <button
                        onClick={() => handleRetry(job.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/5"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Resume / Retry
                      </button>
                    )}
                    {(job.status === 'queued' || job.status === 'running') && (
                      <button
                        onClick={() => handleCancel(job.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/10"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Cancel
                      </button>
                    )}
                    <button
                      onClick={() => toggleExpand(job.id)}
                      className="rounded-lg border border-white/10 p-1.5 text-zinc-300 hover:bg-white/5"
                      aria-label="Inspect job details"
                    >
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="h-1 w-full bg-white/5">
                  <div
                    className={`h-full transition-all duration-300 ${
                      job.status === 'failed'
                        ? 'bg-red-500'
                        : job.status === 'completed'
                          ? 'bg-emerald-500'
                          : 'bg-[#3B82F6]'
                    }`}
                    style={{ width: `${job.progress_pct}%` }}
                  />
                </div>

                {isExpanded && (
                  <div className="grid grid-cols-1 gap-4 border-t border-white/10 bg-[#09090B] p-5 lg:grid-cols-2">
                    <div>
                      <h4 className="font-display text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Scene Asset Progress ({job.completed_scenes}/{job.total_scenes})
                      </h4>
                      <div className="mt-2 max-h-56 space-y-1.5 overflow-y-auto">
                        {scenes.length === 0 ? (
                          <p className="text-xs text-zinc-500">Scenes not generated yet.</p>
                        ) : (
                          scenes.map((sc) => (
                            <div
                              key={sc.id}
                              className="flex items-center justify-between rounded border border-white/5 bg-[#111115] px-3 py-1.5 font-mono text-[11px] tabular-nums"
                            >
                              <span className="text-zinc-200">Scene {sc.scene_number}</span>
                              <span className="text-zinc-400">
                                Audio: {sc.audio_status} · Visual: {sc.visual_status} (
                                {sc.visual_provider})
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div>
                      <h4 className="font-display text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Worker Logs
                      </h4>
                      <div className="mt-2 max-h-56 space-y-1 overflow-y-auto font-mono text-[11px] text-zinc-400">
                        {logs.map((l, idx) => (
                          <p key={idx}>
                            <span className="text-zinc-500">{l.ts.slice(11, 19)}</span> {l.message}
                          </p>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function DownloadCentreView({
  channels,
  videos,
  onRefresh,
  onPreviewVideo,
}: {
  channels: Channel[];
  videos: VideoRecord[];
  onRefresh: () => void;
  onPreviewVideo: (video: VideoRecord) => void;
}) {
  const [search, setSearch] = useState('');
  const [channelFilter, setChannelFilter] = useState('');
  const [formatFilter, setFormatFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeDownload, setActiveDownload] = useState<{
    key: string;
    label: string;
  } | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const months = Array.from(new Set(videos.map((v) => v.production_month))).sort().reverse();

  const filtered = videos.filter((v) => {
    if (channelFilter && v.channel_id !== channelFilter) return false;
    if (formatFilter && v.format !== formatFilter) return false;
    if (monthFilter && v.production_month !== monthFilter) return false;
    if (search && !v.title.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleAssetDownload(v: VideoRecord, asset: string, label: string) {
    setDownloadError(null);
    setActiveDownload({ key: `${v.id}:${asset}`, label: `Starting ${label}...` });
    try {
      await downloadPrivateAsset({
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
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setActiveDownload(null);
    }
  }

  async function handleBatchDownload() {
    if (selectedIds.length === 0) return;
    setDownloadError(null);
    setActiveDownload({ key: 'batch', label: 'Preparing batch ZIP...' });
    try {
      await downloadBatchZip({
        videoIds: selectedIds,
        onProgress: (p) => {
          setActiveDownload({
            key: 'batch',
            label:
              p.percent !== null
                ? `Batch ZIP ${p.percent}% (${formatBytes(p.loadedBytes)})`
                : `Batch ZIP ${formatBytes(p.loadedBytes)}`,
          });
        },
      });
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Batch download failed.');
    } finally {
      setActiveDownload(null);
    }
  }

  async function togglePreserve(v: VideoRecord) {
    await apiFetch(`/api/videos/${v.id}/preserve`, {
      method: 'PATCH',
      body: JSON.stringify({ preserved: v.preserved !== 1 }),
    });
    onRefresh();
  }

  async function handleDelete(v: VideoRecord) {
    await apiFetch(`/api/videos/${v.id}`, { method: 'DELETE' });
    setSelectedIds((prev) => prev.filter((x) => x !== v.id));
    onRefresh();
  }

  const totalStorage = videos.reduce((sum, v) => sum + (v.file_size_bytes || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Download Centre</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Authenticated, direct-stream downloads for quality-verified MP4 videos, thumbnails, subtitles, scripts, policy reports, and complete publishing packages.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs text-zinc-400 tabular-nums">
            {videos.length} files · {formatBytes(totalStorage)}
          </span>
          {selectedIds.length > 0 && (
            <button
              onClick={handleBatchDownload}
              disabled={activeDownload !== null}
              className="inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50"
            >
              <Package className="h-3.5 w-3.5" />
              {activeDownload?.key === 'batch'
                ? activeDownload.label
                : `Batch Download (${selectedIds.length} ZIP)`}
            </button>
          )}
        </div>
      </div>

      {activeDownload && (
        <div className="rounded-lg border border-[#3B82F6]/30 bg-[#3B82F6]/10 px-4 py-3 font-mono text-xs text-[#93C5FD]">
          Downloading securely: {activeDownload.label}
        </div>
      )}

      {downloadError && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
          {downloadError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 rounded-xl border border-white/10 bg-[#111115] p-4 sm:grid-cols-2 lg:grid-cols-4">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by video title..."
          className="rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none focus:border-[#3B82F6]"
        />
        <select
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value)}
          className="rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
        >
          <option value="">All Channels</option>
          {channels.map((ch) => (
            <option key={ch.id} value={ch.id}>
              {ch.name}
            </option>
          ))}
        </select>
        <select
          value={formatFilter}
          onChange={(e) => setFormatFilter(e.target.value)}
          className="rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
        >
          <option value="">All Formats (Long + Shorts)</option>
          <option value="long">Long-Form (16:9)</option>
          <option value="short">Vertical Shorts (9:16)</option>
        </select>
        <select
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value)}
          className="rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-sm text-white outline-none"
        >
          <option value="">All Production Months</option>
          {months.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-[#111115] p-10 text-center text-sm text-zinc-400">
          No completed videos match your filters yet. Once a production job completes and passes Quality Control, it appears here ready to download.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((v) => {
            const isSelected = selectedIds.includes(v.id);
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
                className="flex flex-col gap-5 rounded-xl border border-white/10 bg-[#111115] p-5 lg:flex-row lg:items-center"
              >
                <div className="flex items-start gap-4 lg:w-[340px] lg:shrink-0">
                  <button
                    onClick={() => toggleSelect(v.id)}
                    className="mt-1 text-zinc-400 hover:text-white"
                    aria-label="Select for batch download"
                  >
                    {isSelected ? (
                      <CheckSquare className="h-5 w-5 text-[#3B82F6]" />
                    ) : (
                      <Square className="h-5 w-5" />
                    )}
                  </button>
                  <div className="relative h-24 w-40 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-black">
                    <img
                      src={withPinQuery(`/api/videos/${v.id}/thumbnail?format=jpg`)}
                      alt={v.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                    <button
                      onClick={() => onPreviewVideo(v)}
                      className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity hover:opacity-100"
                      title="Preview Video"
                    >
                      <Play className="h-7 w-7 text-white" />
                    </button>
                  </div>
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-zinc-400 tabular-nums">
                    <span className="text-emerald-400">QC PASSED</span>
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
                    <span aria-hidden="true">·</span>
                    <span>{v.channel_name}</span>
                    <span aria-hidden="true">·</span>
                    <span>{v.format === 'short' ? 'Short 9:16' : 'Long 16:9'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{v.resolution}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDuration(v.duration_sec)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatBytes(v.file_size_bytes)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{v.created_at.slice(0, 10)}</span>
                  </div>

                  <h3 className="font-display text-lg font-semibold text-white">{v.title}</h3>
                  <p className="font-mono text-[11px] text-zinc-400">
                    Visuals: {v.visual_provider} · Voice: {v.voice_name} · Cost:{' '}
                    {formatUsd(v.actual_cost_usd)}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleAssetDownload(v, 'mp4', 'MP4')}
                      disabled={activeDownload !== null}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-60"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {activeDownload?.key === `${v.id}:mp4` ? 'Saving MP4...' : 'Download MP4'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAssetDownload(v, 'zip', 'ZIP')}
                      disabled={activeDownload !== null}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-60"
                    >
                      <Package className="h-3.5 w-3.5" />
                      {activeDownload?.key === `${v.id}:zip`
                        ? 'Saving ZIP...'
                        : 'Full ZIP Package'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onPreviewVideo(v)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/5"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAssetDownload(v, 'thumbnail-png', 'Thumbnail PNG')}
                      disabled={activeDownload !== null}
                      className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/5 disabled:opacity-60"
                    >
                      Thumbnail
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAssetDownload(v, 'subtitles', 'Subtitles SRT')}
                      disabled={activeDownload !== null}
                      className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/5 disabled:opacity-60"
                    >
                      Subtitles
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAssetDownload(v, 'script', 'Script TXT')}
                      disabled={activeDownload !== null}
                      className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/5 disabled:opacity-60"
                    >
                      Script
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAssetDownload(v, 'description', 'Description TXT')}
                      disabled={activeDownload !== null}
                      className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/5 disabled:opacity-60"
                    >
                      Description
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAssetDownload(v, 'metadata', 'Metadata JSON')}
                      disabled={activeDownload !== null}
                      className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/5 disabled:opacity-60"
                    >
                      Metadata
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAssetDownload(v, 'policy-report', 'Policy Report')}
                      disabled={activeDownload !== null}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/5 disabled:opacity-60"
                    >
                      <ShieldCheck className="h-3 w-3 text-[#3B82F6]" />
                      Policy Report
                    </button>

                    <button
                      onClick={() => togglePreserve(v)}
                      title={v.preserved === 1 ? 'File preserved' : 'Mark preserved'}
                      className="ml-auto rounded-lg border border-white/10 p-1.5 text-zinc-300 hover:bg-white/5"
                    >
                      {v.preserved === 1 ? (
                        <Shield className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <ShieldOff className="h-3.5 w-3.5 text-zinc-500" />
                      )}
                    </button>
                    <button
                      onClick={() => handleDelete(v)}
                      title="Delete video files"
                      className="rounded-lg border border-white/10 p-1.5 text-zinc-400 hover:border-red-500/40 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function VideoLibraryView({
  videos,
  onPreviewVideo,
}: {
  videos: VideoRecord[];
  onPreviewVideo: (video: VideoRecord) => void;
}) {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);

  const byMonth = videos.reduce<Record<string, VideoRecord[]>>((acc, v) => {
    const key = v.production_month || 'Uncategorized';
    if (!acc[key]) acc[key] = [];
    acc[key].push(v);
    return acc;
  }, {});

  async function handleDownload(v: VideoRecord) {
    setDownloadingId(v.id);
    setProgressLabel('Downloading...');
    try {
      await downloadPrivateAsset({
        videoId: v.id,
        asset: 'mp4',
        title: v.title,
        onProgress: (p) => {
          setProgressLabel(
            p.percent !== null ? `${p.percent}%` : formatBytes(p.loadedBytes)
          );
        },
      });
    } finally {
      setDownloadingId(null);
      setProgressLabel(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-white/10 pb-6">
        <h1 className="font-display text-2xl font-bold text-white">Video Library</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Complete persistent archive organized by production month.
        </p>
      </div>

      {Object.keys(byMonth).length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-[#111115] p-8 text-center text-sm text-zinc-400">
          Library is currently empty.
        </div>
      ) : (
        Object.entries(byMonth)
          .sort(([a], [b]) => b.localeCompare(a))
          .map(([month, items]) => (
            <div key={month} className="space-y-3">
              <h2 className="font-mono text-sm font-semibold text-zinc-300">
                {month} ({items.length} videos)
              </h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((v) => (
                  <div
                    key={v.id}
                    className="overflow-hidden rounded-xl border border-white/10 bg-[#111115]"
                  >
                    <img
                      src={withPinQuery(`/api/videos/${v.id}/thumbnail?format=jpg`)}
                      alt={v.title}
                      referrerPolicy="no-referrer"
                      className="aspect-video w-full object-cover"
                    />
                    <div className="space-y-2 p-4">
                      <p className="font-mono text-[11px] text-zinc-400 tabular-nums">
                        {v.channel_name} · {v.resolution} · {formatDuration(v.duration_sec)}
                      </p>
                      <h3 className="line-clamp-2 font-display text-sm font-semibold text-white">
                        {v.title}
                      </h3>
                      <div className="flex items-center justify-between pt-2">
                        <button
                          onClick={() => onPreviewVideo(v)}
                          className="text-xs font-medium text-zinc-200 hover:text-white"
                        >
                          Preview & QC
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownload(v)}
                          disabled={downloadingId === v.id}
                          className="text-xs font-semibold text-[#3B82F6] hover:underline disabled:opacity-50"
                        >
                          {downloadingId === v.id ? progressLabel || 'Saving...' : 'Download MP4'}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))
      )}
    </div>
  );
}

export function ProductionHistoryView({ jobs }: { jobs: ProductionJob[] }) {
  return (
    <div className="space-y-6">
      <div className="border-b border-white/10 pb-6">
        <h1 className="font-display text-2xl font-bold text-white">Production History</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Complete audit log of every rendered, running, and failed production job.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#111115]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 bg-white/[0.02] font-mono text-zinc-400">
            <tr>
              <th className="px-4 py-3">Title</th>
              <th className="px-4 py-3">Channel</th>
              <th className="px-4 py-3">Format</th>
              <th className="px-4 py-3">Visual Provider</th>
              <th className="px-4 py-3 text-right">Cost</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Created</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {jobs.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-zinc-400">
                  No production runs recorded yet.
                </td>
              </tr>
            ) : (
              jobs.map((j) => (
                <tr key={j.id} className="hover:bg-white/[0.02]">
                  <td className="max-w-xs truncate px-4 py-3 font-medium text-white">{j.title}</td>
                  <td className="px-4 py-3 text-zinc-300">{j.channel_name}</td>
                  <td className="px-4 py-3 font-mono text-zinc-400">
                    {j.format} · {j.resolution}
                  </td>
                  <td className="px-4 py-3 font-mono text-zinc-400">
                    {j.visual_provider_used || j.production_mode}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-white tabular-nums">
                    {formatUsd(j.actual_cost_usd)}
                  </td>
                  <td
                    className={`px-4 py-3 font-mono font-semibold ${
                      j.status === 'completed'
                        ? 'text-emerald-400'
                        : j.status === 'failed'
                          ? 'text-red-400'
                          : 'text-[#3B82F6]'
                    }`}
                  >
                    {j.status.toUpperCase()}
                  </td>
                  <td className="px-4 py-3 font-mono text-zinc-400 tabular-nums">
                    {j.created_at.slice(0, 16)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
