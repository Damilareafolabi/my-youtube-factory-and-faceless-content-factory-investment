import {
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Download,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  fetchChannelLaunchpadApi,
  generateChannelLaunchpadApi,
  toggleLaunchpadChecklistApi,
} from '../lib/api';
import { Channel, LaunchpadKit, StudioChecklistItem } from '../types';

interface Props {
  channel: Channel;
  compact?: boolean;
  onClose?: () => void;
}

export function YouTubeLaunchpadPanel({ channel, compact = false, onClose }: Props) {
  const [kit, setKit] = useState<LaunchpadKit | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [cacheBust, setCacheBust] = useState<number>(() => Date.now());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadKit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchChannelLaunchpadApi(channel.id);
      setKit(res.kit);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Studio Launchpad kit.');
    } finally {
      setLoading(false);
    }
  }, [channel.id]);

  useEffect(() => {
    void loadKit();
  }, [loadKit]);

  async function handleGenerateKit() {
    setGenerating(true);
    setError(null);
    try {
      const res = await generateChannelLaunchpadApi(channel.id, {
        niche: channel.niche,
        channelName: channel.name,
      });
      setKit(res.kit);
      setCacheBust(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate Launchpad Kit.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleToggleCheck(item: StudioChecklistItem) {
    if (!kit) return;
    const next = !item.completed;
    setKit({
      ...kit,
      checklist: kit.checklist.map((c) => (c.id === item.id ? { ...c, completed: next } : c)),
    });
    try {
      const res = await toggleLaunchpadChecklistApi(channel.id, item.id, next);
      setKit(res.kit);
    } catch {
      await loadKit();
    }
  }

  function handleCopy(id: string, value: string) {
    if (!value) return;
    void navigator.clipboard.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  }

  const completedCount = kit ? kit.checklist.filter((c) => c.completed).length : 0;
  const totalChecklist = kit ? kit.checklist.length : 0;

  const groupedChecklist = (kit?.checklist || []).reduce<Record<string, StudioChecklistItem[]>>(
    (acc, item) => {
      const key = item.studioTab || 'Branding';
      if (!acc[key]) acc[key] = [];
      acc[key].push(item);
      return acc;
    },
    {}
  );

  return (
    <div className="space-y-5 rounded-xl border border-white/10 bg-[#111115] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Rocket className="h-4 w-4 text-[#25D6CB]" />
            <h2 className="font-display text-base font-bold text-white">
              YouTube Studio Launchpad — {channel.name}
            </h2>
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Ready-to-paste @handles, SEO description, niche disclaimer, upload defaults, and exact PNG branding assets for YouTube Studio.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={generating}
            onClick={handleGenerateKit}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#2563EB] disabled:opacity-50"
          >
            {generating ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {generating
              ? 'Generating Assets & SEO...'
              : kit
                ? 'Regenerate Launchpad Kit'
                : 'Generate Studio Launchpad Kit'}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-white/5"
            >
              Close
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-lg border border-white/10 bg-[#09090B] p-6 text-center text-xs text-zinc-400">
          Loading YouTube Studio Launchpad Kit...
        </div>
      ) : !kit ? (
        <div className="space-y-3 rounded-lg border border-dashed border-white/15 bg-[#09090B] p-6 text-center">
          <p className="text-sm font-semibold text-white">
            No YouTube Studio Launchpad Kit generated for "{channel.name}" yet
          </p>
          <p className="mx-auto max-w-xl text-xs text-zinc-400">
            Click "Generate Studio Launchpad Kit" above to synthesize a custom Brand Bible, 5 clean @handle ideas, SEO channel description, upload defaults, and exact 800x800 / 2048x1152 / 150x150 PNG branding graphics.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* 1. Branding PNG Assets */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                1 · YouTube Studio → Customisation → Branding (Exact PNG Exports)
              </p>
              <span className="font-mono text-[11px] text-[#25D6CB] tabular-nums">
                Category {kit.uploadDefaults.categoryId} ({kit.uploadDefaults.categoryName}) · Not Made for Kids
              </span>
            </div>

            <div className={`grid grid-cols-1 gap-4 ${compact ? 'md:grid-cols-3' : 'lg:grid-cols-3'}`}>
              {/* Profile Picture */}
              <div className="flex flex-col justify-between space-y-3 rounded-lg border border-white/10 bg-[#09090B] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">Profile Picture</span>
                  <span className="font-mono text-[11px] text-zinc-400 tabular-nums">800×800 PNG</span>
                </div>
                <div className="flex h-28 items-center justify-center rounded-lg border border-white/10 bg-[#111115] p-2">
                  <img
                    src={`${kit.brandingAssets.profilePngUrl}?v=${cacheBust}`}
                    alt={`${channel.name} profile icon`}
                    className="h-20 w-20 rounded-full border border-white/15 object-cover"
                  />
                </div>
                <a
                  href={`${kit.brandingAssets.profilePngUrl}?download=1&v=${cacheBust}`}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#111115] px-3 py-1.5 text-xs font-medium text-white hover:border-[#3B82F6]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Profile PNG
                </a>
              </div>

              {/* Channel Banner */}
              <div className="flex flex-col justify-between space-y-3 rounded-lg border border-white/10 bg-[#09090B] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">Channel Banner</span>
                  <span className="font-mono text-[11px] text-zinc-400 tabular-nums">2048×1152 PNG</span>
                </div>
                <div className="flex h-28 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-[#111115]">
                  <img
                    src={`${kit.brandingAssets.bannerPngUrl}?v=${cacheBust}`}
                    alt={`${channel.name} YouTube banner`}
                    className="h-full w-full object-cover"
                  />
                </div>
                <a
                  href={`${kit.brandingAssets.bannerPngUrl}?download=1&v=${cacheBust}`}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#111115] px-3 py-1.5 text-xs font-medium text-white hover:border-[#3B82F6]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Banner PNG
                </a>
              </div>

              {/* Video Watermark */}
              <div className="flex flex-col justify-between space-y-3 rounded-lg border border-white/10 bg-[#09090B] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">Video Watermark</span>
                  <span className="font-mono text-[11px] text-zinc-400 tabular-nums">150×150 Transparent</span>
                </div>
                <div
                  className="flex h-28 items-center justify-center rounded-lg border border-white/10 p-2"
                  style={{
                    backgroundImage:
                      'linear-gradient(45deg, #18181b 25%, transparent 25%), linear-gradient(-45deg, #18181b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #18181b 75%), linear-gradient(-45deg, transparent 75%, #18181b 75%)',
                    backgroundSize: '16px 16px',
                    backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                  }}
                >
                  <img
                    src={`${kit.brandingAssets.watermarkPngUrl}?v=${cacheBust}`}
                    alt={`${channel.name} watermark`}
                    className="h-16 w-16 object-contain"
                  />
                </div>
                <a
                  href={`${kit.brandingAssets.watermarkPngUrl}?download=1&v=${cacheBust}`}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#111115] px-3 py-1.5 text-xs font-medium text-white hover:border-[#3B82F6]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Watermark (Entire Video)
                </a>
              </div>
            </div>
          </div>

          {/* 2. Identity & SEO Copy-Paste Pack */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-3 rounded-lg border border-white/10 bg-[#09090B] p-4">
              <div className="flex items-center justify-between">
                <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  2 · Clean @Handle Suggestions
                </p>
                <span className="text-[11px] text-zinc-500">Click any handle to copy</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {kit.identityAndSeo.handleSuggestions.map((h, i) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => handleCopy(`handle-${i}`, h)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#111115] px-2.5 py-1.5 font-mono text-xs text-zinc-200 hover:border-[#25D6CB] hover:text-white"
                  >
                    <span>{h}</span>
                    {copiedId === `handle-${i}` ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3 text-zinc-500" />
                    )}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5 border-t border-white/10 pt-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-white">Channel Keywords (Comma-Separated)</p>
                  <button
                    type="button"
                    onClick={() => handleCopy('keywords', kit.identityAndSeo.channelKeywords)}
                    className="inline-flex items-center gap-1 text-[11px] text-[#93C5FD] hover:text-white"
                  >
                    {copiedId === 'keywords' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedId === 'keywords' ? 'Copied' : 'Copy Keywords'}
                  </button>
                </div>
                <p className="rounded border border-white/10 bg-[#111115] p-2.5 font-mono text-[11px] leading-relaxed text-zinc-300">
                  {kit.identityAndSeo.channelKeywords}
                </p>
              </div>
            </div>

            <div className="space-y-3 rounded-lg border border-white/10 bg-[#09090B] p-4">
              <div className="flex items-center justify-between">
                <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  SEO Channel Description + Niche Disclaimer
                </p>
                <button
                  type="button"
                  onClick={() => handleCopy('seo-desc', kit.identityAndSeo.seoDescription)}
                  className="inline-flex items-center gap-1 text-[11px] text-[#93C5FD] hover:text-white"
                >
                  {copiedId === 'seo-desc' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedId === 'seo-desc' ? 'Copied' : 'Copy Description'}
                </button>
              </div>
              <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded border border-white/10 bg-[#111115] p-3 font-sans text-xs leading-relaxed text-zinc-300">
                {kit.identityAndSeo.seoDescription}
              </pre>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Made for Kids: NO
                </span>
                <span>·</span>
                <span>
                  Category: <strong className="text-zinc-200">{kit.uploadDefaults.categoryName} ({kit.uploadDefaults.categoryId})</strong>
                </span>
                <span>·</span>
                <span>
                  Watermark: <strong className="text-zinc-200">{kit.uploadDefaults.watermarkDisplayTime}</strong>
                </span>
              </div>
            </div>
          </div>

          {/* 3. Interactive YouTube Studio Setup Checklist */}
          <div className="space-y-3 rounded-lg border border-white/10 bg-[#09090B] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                3 · Interactive YouTube Studio Setup Checklist
              </p>
              <span className="font-mono text-xs font-semibold text-emerald-400 tabular-nums">
                {completedCount} / {totalChecklist} Completed
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {Object.entries(groupedChecklist).map(([tabName, items]) => (
                <div key={tabName} className="space-y-2 rounded-lg border border-white/10 bg-[#111115] p-3.5">
                  <p className="font-mono text-[11px] font-bold uppercase tracking-wide text-[#93C5FD]">
                    Studio Tab · {tabName}
                  </p>
                  <div className="space-y-2">
                    {items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start justify-between gap-2 rounded border border-white/5 bg-[#09090B] p-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleCheck(item)}
                          className="flex items-start gap-2 text-left"
                        >
                          {item.completed ? (
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                          ) : (
                            <Circle className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
                          )}
                          <div>
                            <p
                              className={`text-xs font-semibold ${
                                item.completed ? 'text-zinc-400 line-through' : 'text-white'
                              }`}
                            >
                              {item.title}
                            </p>
                            <p className="mt-0.5 text-[11px] leading-snug text-zinc-400">
                              {item.instruction}
                            </p>
                          </div>
                        </button>
                        {item.copyValue && (
                          <button
                            type="button"
                            onClick={() => handleCopy(item.id, item.copyValue || '')}
                            className="shrink-0 rounded border border-white/10 px-2 py-1 text-[10px] font-medium text-zinc-300 hover:border-[#25D6CB] hover:text-white"
                          >
                            {copiedId === item.id ? 'Copied' : item.copyFieldLabel || 'Copy'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
