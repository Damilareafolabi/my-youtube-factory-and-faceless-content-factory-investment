import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Package,
  Scissors,
  ShieldCheck,
  Subtitles,
  X,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { formatBytes, formatDuration, formatUsd, trimEditVideoApi, withPinQuery } from '../lib/api';
import { downloadPrivateAsset } from '../lib/downloads';
import { PolicyComplianceReport, VideoRecord } from '../types';

interface Props {
  video: VideoRecord | null;
  onClose: () => void;
  onRefresh?: () => void;
}

export function VideoPreviewModal({ video, onClose, onRefresh }: Props) {
  const [activeAsset, setActiveAsset] = useState<string | null>(null);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(30);
  const [trimTitle, setTrimTitle] = useState('');
  const [trimBusy, setTrimBusy] = useState(false);
  const [trimNotice, setTrimNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (!video) return null;

  let qcChecks: Array<{ name: string; passed: boolean; detail: string }> = [];
  let metadata: {
    description?: string;
    keywords?: string[];
    hashtags?: string[];
    chapters?: Array<{ timestamp: string; title: string }>;
  } = {};
  let policyReport: PolicyComplianceReport | null = null;

  try {
    const qc = JSON.parse(video.qc_report_json || '{}') as {
      checks?: Array<{ name: string; passed: boolean; detail: string }>;
    };
    qcChecks = qc.checks || [];
  } catch {
    qcChecks = [];
  }

  try {
    metadata = JSON.parse(video.metadata_json || '{}');
  } catch {
    metadata = {};
  }

  try {
    if (video.policy_report_json) {
      policyReport = JSON.parse(video.policy_report_json) as PolicyComplianceReport;
    }
  } catch {
    policyReport = null;
  }

  const downloadLinks = [
    { key: 'mp4', label: 'Complete MP4 Video', icon: Download },
    { key: 'zip', label: 'Full Publishing Package (ZIP)', icon: Package },
    { key: 'thumbnail-png', label: 'Thumbnail (PNG)', icon: Download },
    { key: 'thumbnail-jpg', label: 'Thumbnail (JPG)', icon: Download },
    { key: 'subtitles', label: 'Subtitles (SRT)', icon: Subtitles },
    { key: 'vtt', label: 'Subtitles (VTT)', icon: Subtitles },
    { key: 'script', label: 'Original Script (TXT)', icon: FileText },
    { key: 'description', label: 'Description & Chapters (TXT)', icon: FileText },
    { key: 'metadata', label: 'Metadata Bundle (JSON)', icon: FileText },
    { key: 'policy-report', label: 'Pre-Download Policy Report (TXT)', icon: ShieldCheck },
  ];

  async function handleDownloadAsset(assetKey: string) {
    if (!video) return;
    setActiveAsset(assetKey);
    setProgressText('Starting authenticated download...');
    setDownloadError(null);
    try {
      await downloadPrivateAsset({
        videoId: video.id,
        asset: assetKey,
        title: video.title,
        onProgress: (p) => {
          setProgressText(
            p.percent !== null
              ? `${p.percent}% (${formatBytes(p.loadedBytes)})`
              : formatBytes(p.loadedBytes)
          );
        },
      });
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setActiveAsset(null);
      setProgressText(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/10 bg-[#111115]">
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div className="min-w-0 pr-4">
            <h3 className="truncate font-display text-lg font-semibold text-white">
              {video.title}
            </h3>
            <p className="mt-0.5 font-mono text-xs text-zinc-400 tabular-nums">
              {video.channel_name} · {video.format === 'short' ? 'Vertical Short' : 'Long-Form'} ·{' '}
              {video.resolution} · {formatDuration(video.duration_sec)} ·{' '}
              {formatBytes(video.file_size_bytes)} · Provider: {video.visual_provider}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-white/10 p-2 text-zinc-400 transition-colors hover:bg-white/5 hover:text-white"
            aria-label="Close preview"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-6 overflow-y-auto p-6 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-7">
            <div className="overflow-hidden rounded-lg border border-white/10 bg-black">
              <video
                src={withPinQuery(`/api/videos/${video.id}/stream`)}
                poster={withPinQuery(`/api/videos/${video.id}/thumbnail?format=jpg`)}
                controls
                className="aspect-video max-h-[420px] w-full object-contain"
              />
            </div>

            <div className="rounded-lg border border-white/10 bg-[#09090B] p-4">
              <h4 className="font-display text-sm font-semibold text-white">
                Automated Technical Quality Control
              </h4>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {qcChecks.map((c) => (
                  <div
                    key={c.name}
                    className="flex items-start gap-2 rounded-md border border-white/5 bg-[#111115] px-3 py-2"
                  >
                    {c.passed ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    ) : (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-zinc-200">{c.name}</p>
                      <p className="truncate text-[11px] text-zinc-400">{c.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {policyReport && (
              <div className="rounded-lg border border-white/10 bg-[#09090B] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-display text-sm font-semibold text-white">
                    Pre-Download Policy Compliance Summary
                  </h4>
                  <span
                    className={`inline-flex items-center gap-1 font-mono text-xs ${
                      policyReport.status === 'passed'
                        ? 'text-emerald-400'
                        : policyReport.status === 'warning'
                          ? 'text-amber-400'
                          : 'text-red-400'
                    }`}
                  >
                    {policyReport.status === 'passed' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    )}
                    {policyReport.statusLabel}
                  </span>
                </div>
                <p className="mt-2 text-[11px] text-zinc-400">{policyReport.disclaimer}</p>
              </div>
            )}
          </div>

          <div className="space-y-5 lg:col-span-5">
            <div className="rounded-lg border border-white/10 bg-[#09090B] p-4">
              <div className="flex items-center justify-between">
                <h4 className="font-display text-sm font-semibold text-white">
                  Download Assets
                </h4>
                <span className="font-mono text-xs text-zinc-400 tabular-nums">
                  Cost {formatUsd(video.actual_cost_usd)}
                </span>
              </div>

              {downloadError && (
                <div className="mt-3 rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {downloadError}
                </div>
              )}

              <div className="mt-3 grid grid-cols-1 gap-2">
                {downloadLinks.map((item) => {
                  const Icon = item.icon;
                  const isBusy = activeAsset === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleDownloadAsset(item.key)}
                      disabled={activeAsset !== null}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left text-xs font-medium transition-colors disabled:opacity-60 ${
                        item.key === 'mp4'
                          ? 'border-[#3B82F6]/40 bg-[#3B82F6]/15 text-white hover:bg-[#3B82F6]/25'
                          : item.key === 'zip'
                            ? 'border-[#8B5CF6]/40 bg-[#8B5CF6]/15 text-white hover:bg-[#8B5CF6]/25'
                            : 'border-white/10 bg-[#111115] text-zinc-200 hover:bg-white/5'
                      }`}
                    >
                      <span>{isBusy ? `${item.label} — ${progressText}` : item.label}</span>
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* FFmpeg Trim & Export Edited Cut */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!video) return;
                setTrimBusy(true);
                setTrimNotice(null);
                try {
                  const created = await trimEditVideoApi(video.id, {
                    startSec: Math.max(0, Number(trimStart) || 0),
                    endSec: Number(trimEnd) > Number(trimStart) ? Number(trimEnd) : undefined,
                    title: trimTitle.trim() || undefined,
                  });
                  setTrimNotice({
                    type: 'ok',
                    text: `Saved edited cut "${created.title}" (${formatDuration(created.duration_sec)}) to your Download Centre.`,
                  });
                  setTrimTitle('');
                  onRefresh?.();
                } catch (err) {
                  setTrimNotice({
                    type: 'err',
                    text: err instanceof Error ? err.message : 'Unable to export trimmed cut.',
                  });
                } finally {
                  setTrimBusy(false);
                }
              }}
              className="space-y-3 rounded-lg border border-white/10 bg-[#09090B] p-4"
            >
              <div className="flex items-center justify-between">
                <h4 className="inline-flex items-center gap-1.5 font-display text-sm font-semibold text-white">
                  <Scissors className="h-3.5 w-3.5 text-[#25D6CB]" />
                  Trim & Export Edited Cut
                </h4>
                <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                  Max {Math.round(video.duration_sec)}s
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-zinc-400">Start (sec)</label>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, Math.floor(video.duration_sec) - 1)}
                    value={trimStart}
                    onChange={(e) => setTrimStart(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-white/10 bg-[#111115] px-2.5 py-1.5 font-mono text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400">End (sec)</label>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, Math.ceil(video.duration_sec))}
                    value={trimEnd}
                    onChange={(e) => setTrimEnd(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-white/10 bg-[#111115] px-2.5 py-1.5 font-mono text-xs text-white"
                  />
                </div>
              </div>
              <input
                type="text"
                value={trimTitle}
                onChange={(e) => setTrimTitle(e.target.value)}
                placeholder="Optional edited cut title..."
                className="w-full rounded border border-white/10 bg-[#111115] px-2.5 py-1.5 text-xs text-white placeholder-zinc-500"
              />
              {trimNotice && (
                <p className={`text-[11px] ${trimNotice.type === 'ok' ? 'text-emerald-300' : 'text-red-300'}`}>
                  {trimNotice.text}
                </p>
              )}
              <button
                type="submit"
                disabled={trimBusy}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#25D6CB]/40 bg-[#25D6CB]/15 px-3 py-2 text-xs font-semibold text-white hover:bg-[#25D6CB]/25 disabled:opacity-50"
              >
                <Scissors className="h-3.5 w-3.5" />
                {trimBusy ? 'Rendering Edited Cut...' : 'Export Trimmed MP4 to Download Centre'}
              </button>
            </form>

            {metadata.description && (
              <div className="rounded-lg border border-white/10 bg-[#09090B] p-4">
                <h4 className="font-display text-sm font-semibold text-white">
                  Downloadable Description Preview
                </h4>
                <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-zinc-300">
                  {metadata.description.slice(0, 500)}
                  {metadata.description.length > 500 ? '...' : ''}
                </p>
                {metadata.hashtags && metadata.hashtags.length > 0 && (
                  <p className="mt-2 font-mono text-[11px] text-[#3B82F6]">
                    {metadata.hashtags.join(' ')}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
