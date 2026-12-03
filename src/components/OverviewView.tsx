import { ArrowRight, Bot, Download, Film, Play, Plus, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch, formatBytes, formatDuration, formatUsd, withPinQuery } from '../lib/api';
import { downloadPrivateAsset } from '../lib/downloads';
import { Channel, NavSection, OverviewData, Topic, VideoRecord } from '../types';

interface Props {
  overview: OverviewData | null;
  channels: Channel[];
  topics: Topic[];
  onNavigate: (section: NavSection) => void;
  onRefresh: () => void;
  onPreviewVideo: (video: VideoRecord) => void;
  isFounder?: boolean;
}

export function OverviewView({
  overview,
  channels,
  topics,
  onNavigate,
  onRefresh,
  onPreviewVideo,
  isFounder,
}: Props) {
  const showFounderControls = isFounder ?? overview?.accountType === 'founder';
  const defaultChannel =
    channels.find((c) => c.status === 'active')?.id || channels[0]?.id || '';

  const [selectedChannelId, setSelectedChannelId] = useState(defaultChannel);
  const [selectedTopicId, setSelectedTopicId] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [format, setFormat] = useState<'long' | 'short'>('long');
  const [durationSec, setDurationSec] = useState(300);
  const [mode, setMode] = useState<'economy' | 'hybrid' | 'veo'>('economy');
  const [scheduledFor, setScheduledFor] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [autopilotRunning, setAutopilotRunning] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadProgressText, setDownloadProgressText] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (channels.length > 0 && !channels.some((c) => c.id === selectedChannelId)) {
      setSelectedChannelId(
        channels.find((c) => c.status === 'active')?.id || channels[0].id
      );
    }
  }, [channels, selectedChannelId]);

  const m = overview?.metrics;
  const planUsage = overview?.planUsage;
  const activeChannelList = channels.filter((c) => c.status === 'active');

  const kpis = [
    { label: 'Active Channels', value: m ? `${m.activeChannels} / ${m.totalChannels}` : '—' },
    { label: 'Long Videos Produced', value: m ? String(m.totalVideos) : '—' },
    { label: 'Shorts Produced', value: m ? String(m.totalShorts) : '—' },
    { label: 'Currently Processing', value: m ? String(m.processingJobs) : '—' },
    { label: 'Completed Downloads', value: m ? String(m.completedAll) : '—' },
    { label: 'Failed Jobs', value: m ? String(m.failedJobs) : '—' },
    { label: 'Queued Topics', value: m ? String(m.upcomingTopics) : '—' },
    { label: 'Storage Consumed', value: m ? formatBytes(m.storageBytes) : '—' },
    showFounderControls
      ? {
          label: 'Total Production Cost',
          value: m ? `${formatUsd(m.totalCostUsd)} / $${m.monthlyBudgetUsd}` : '—',
        }
      : {
          label: 'Plan Videos Today',
          value: planUsage
            ? `${planUsage.usage.videosToday} / ${planUsage.effectivePlan.daily_video_limit}`
            : '—',
        },
  ];

  const channelTopics = topics.filter(
    (t) => t.channel_id === selectedChannelId && (t.status === 'idea' || t.status === 'planned')
  );

  async function handleRunAutopilot() {
    setAutopilotRunning(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        results: Array<{ channelName: string; action: string; detail: string }>;
      }>('/api/autopilot/run', { method: 'POST' });
      const summary = res.results.map((r) => `${r.channelName}: ${r.detail}`).join(' | ');
      setFeedback(summary || 'Daily autopilot cycle completed.');
      onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Daily autopilot failed.');
    } finally {
      setAutopilotRunning(false);
    }
  }

  async function handleQuickDownload(vid: VideoRecord) {
    setDownloadingId(vid.id);
    setDownloadProgressText('Preparing secure stream...');
    try {
      await downloadPrivateAsset({
        videoId: vid.id,
        asset: 'mp4',
        title: vid.title,
        onProgress: (p) => {
          setDownloadProgressText(
            p.percent !== null
              ? `${p.percent}% (${formatBytes(p.loadedBytes)})`
              : formatBytes(p.loadedBytes)
          );
        },
      });
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloadingId(null);
      setDownloadProgressText(null);
    }
  }

  async function handleQuickLaunch(e: React.FormEvent) {
    e.preventDefault();
    const chosenTopic = channelTopics.find((t) => t.id === selectedTopicId);
    const title = customTitle.trim() || chosenTopic?.title;
    if (!title) {
      setFeedback('Enter a video title or pick a topic from the slate.');
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch('/api/jobs', {
        method: 'POST',
        body: JSON.stringify({
          channelId: selectedChannelId,
          topicId: chosenTopic?.id,
          title,
          format,
          targetDurationSec: durationSec,
          productionMode: mode,
          scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : undefined,
        }),
      });
      setCustomTitle('');
      setSelectedTopicId('');
      setScheduledFor('');
      setFeedback(
        scheduledFor
          ? `Production job scheduled for ${scheduledFor.replace('T', ' ')}.`
          : 'Production job queued. Worker started.'
      );
      onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to launch job.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <p className="text-xs font-medium text-[#795BFA]">
            {showFounderControls ? 'TUBAMINTAI · Founder Production Hub' : 'TUBAMINTAI · Creator Production Studio'}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-white">
            Studio Overview
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Your Ideas. Your Niche. Your AI Production Studio. Automated topic research, scripting, narration, rendering, policy verification, and ready-to-upload downloads.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {showFounderControls && (
            <button
              onClick={handleRunAutopilot}
              disabled={autopilotRunning}
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-[#8B5CF6]/40 bg-[#8B5CF6]/15 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#8B5CF6]/25 disabled:opacity-50"
            >
              <Bot className="h-3.5 w-3.5 text-[#C4B5FD]" />
              {autopilotRunning ? 'Running Daily Autopilot...' : 'Run Daily Autopilot'}
            </button>
          )}
          <button
            onClick={onRefresh}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-white/10 bg-[#111115] px-4 py-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/5"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            onClick={() => onNavigate('downloads')}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#2563EB]"
          >
            <Download className="h-3.5 w-3.5" />
            Open Download Centre
          </button>
        </div>
      </div>

      {showFounderControls && activeChannelList.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#111115] px-5 py-3.5">
          <div className="text-xs text-zinc-300">
            <span className="font-semibold text-white">Daily Autopilot Active:</span>{' '}
            {activeChannelList.map((c) => `${c.name} (${c.production_frequency})`).join(' · ')}
          </div>
          <span className="font-mono text-[11px] text-zinc-400">
            Manual publishing only · Standby niches ready in Channel Manager
          </span>
        </div>
      )}

      {!showFounderControls && planUsage && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#111115] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-300 tabular-nums">
            <span className="font-semibold text-white">
              Active Package: {planUsage.effectivePlan.name}
            </span>
            <span className="font-mono text-zinc-400">
              Monthly: {planUsage.usage.videosThisMonth}/{planUsage.effectivePlan.monthly_video_limit} videos
            </span>
            <span className="font-mono text-zinc-400">
              Bulk Max: {planUsage.effectivePlan.bulk_batch_max} videos/batch
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('billing')}
            className="shrink-0 whitespace-nowrap rounded-lg border border-[#795BFA]/40 bg-[#795BFA]/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#795BFA]/25"
          >
            Manage Package & Billing
          </button>
        </div>
      )}

      {feedback && (
        <div className="rounded-lg border border-[#3B82F6]/30 bg-[#3B82F6]/10 px-4 py-3 text-xs text-[#93C5FD]">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:grid-cols-3">
        {kpis.map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-white/10 bg-[#111115] px-5 py-4"
          >
            <p className="text-xs text-zinc-400">{item.label}</p>
            <p className="mt-1.5 font-mono text-xl font-semibold text-white tabular-nums">
              {item.value}
            </p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleQuickLaunch}
          className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6 lg:col-span-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-white">
              Quick Launch Production
            </h2>
            <span className="font-mono text-xs text-zinc-400">End-to-End MP4</span>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-zinc-300">Channel</label>
              <select
                value={selectedChannelId}
                onChange={(e) => {
                  setSelectedChannelId(e.target.value);
                  setSelectedTopicId('');
                }}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              >
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name} {ch.status !== 'active' ? `(${ch.status.toUpperCase()})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300">
                Pick Seeded or Researched Topic
              </label>
              <select
                value={selectedTopicId}
                onChange={(e) => {
                  const tid = e.target.value;
                  setSelectedTopicId(tid);
                  const found = channelTopics.find((t) => t.id === tid);
                  if (found) {
                    setFormat(found.format);
                    setDurationSec(found.target_duration_sec);
                  }
                }}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              >
                <option value="">-- Enter custom title below --</option>
                {channelTopics.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{t.format === 'short' ? 'Short' : 'Long'}] {t.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300">
                Or Custom Video Topic Title
              </label>
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="e.g. How AI Workflow Automation Cuts Weekly Reporting in Half"
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none focus:border-[#3B82F6]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-300">Format</label>
                <select
                  value={format}
                  onChange={(e) => {
                    const f = e.target.value as 'long' | 'short';
                    setFormat(f);
                    setDurationSec(f === 'short' ? 45 : 300);
                  }}
                  className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
                >
                  <option value="long">Long Video (16:9)</option>
                  <option value="short">YouTube Short (9:16)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300">Target Duration</label>
                <select
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
                >
                  {format === 'short' ? (
                    <>
                      <option value={30}>30 seconds</option>
                      <option value={45}>45 seconds</option>
                      <option value={60}>60 seconds</option>
                    </>
                  ) : (
                    <>
                      <option value={180}>3 minutes</option>
                      <option value={300}>5 minutes</option>
                      <option value={480}>8 minutes</option>
                      <option value={600}>10 minutes</option>
                      <option value={900}>15 minutes</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300">Visual Engine Mode</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as 'economy' | 'hybrid' | 'veo')}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              >
                <option value="economy">Economy — AI Narration + FFmpeg Motion Graphics</option>
                <option value="hybrid">Hybrid — Stock / AI Images + Ken Burns Motion</option>
                <option value="veo">Studio Veo — Google Omni/Veo AI Clips (with fallback)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300">
                Schedule Production Run (optional)
              </label>
              <input
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#3B82F6]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#3B82F6] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#2563EB] disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {submitting ? 'Queueing Job...' : 'Start Automated Production'}
          </button>
        </form>

        <div className="space-y-6 lg:col-span-7">
          <div className="rounded-xl border border-white/10 bg-[#111115] p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">
                Active & Recent Pipeline Jobs
              </h2>
              <button
                onClick={() => onNavigate('queue')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#3B82F6] hover:underline"
              >
                View Queue
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {!overview?.activeJobs.length ? (
              <p className="mt-4 text-sm text-zinc-400">
                No production jobs yet. Launch your first video from Quick Launch or Script Studio.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-white/5">
                {overview.activeJobs.slice(0, 5).map((job) => (
                  <div key={job.id} className="py-3">
                    <div className="flex items-center justify-between gap-4">
                      <p className="truncate text-sm font-medium text-white">{job.title}</p>
                      <span
                        className={`shrink-0 font-mono text-xs ${
                          job.status === 'completed'
                            ? 'text-emerald-400'
                            : job.status === 'failed'
                              ? 'text-red-400'
                              : 'text-[#3B82F6]'
                        }`}
                      >
                        {job.status.toUpperCase()} · {job.progress_pct}%
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-xs text-zinc-400 tabular-nums">
                      {job.channel_name} · {job.format === 'short' ? 'Short 9:16' : 'Long 16:9'} ·{' '}
                      Step: {job.current_step}
                    </p>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/5">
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
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-[#111115] p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">
                Ready in Download Centre
              </h2>
              <button
                onClick={() => onNavigate('downloads')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#3B82F6] hover:underline"
              >
                All Downloads
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {!overview?.recentVideos.length ? (
              <div className="mt-4 flex items-center gap-3 rounded-lg border border-white/5 bg-[#09090B] p-4 text-sm text-zinc-400">
                <Film className="h-4 w-4 shrink-0 text-zinc-500" />
                Completed MP4 videos passing automated Quality Control appear here ready for download.
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {overview.recentVideos.slice(0, 4).map((vid) => (
                  <div
                    key={vid.id}
                    className="flex flex-col justify-between rounded-lg border border-white/10 bg-[#09090B] p-3"
                  >
                    <div className="flex items-start gap-3">
                      <img
                        src={withPinQuery(`/api/videos/${vid.id}/thumbnail?format=jpg`)}
                        alt={vid.title}
                        referrerPolicy="no-referrer"
                        className="h-14 w-24 shrink-0 rounded border border-white/10 object-cover"
                      />
                      <div className="min-w-0">
                        <p className="line-clamp-2 text-xs font-semibold text-white">{vid.title}</p>
                        <p className="mt-1 font-mono text-[11px] text-zinc-400 tabular-nums">
                          {formatDuration(vid.duration_sec)} · {formatBytes(vid.file_size_bytes)}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-white/5 pt-2">
                      <button
                        onClick={() => onPreviewVideo(vid)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-zinc-300 hover:text-white"
                      >
                        <Play className="h-3 w-3" />
                        Preview
                      </button>
                      <button
                        onClick={() => handleQuickDownload(vid)}
                        disabled={downloadingId === vid.id}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#3B82F6] hover:underline disabled:opacity-50"
                      >
                        <Download className="h-3 w-3" />
                        {downloadingId === vid.id ? downloadProgressText || 'Saving...' : 'MP4'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
