import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Film,
  Loader2,
  Play,
  Sparkles,
  Tv,
  Wand2,
} from 'lucide-react';
import {
  fetchStickmanPacksApi,
  generateStickmanPackApi,
  produceStickmanVideosApi,
} from '../lib/api';
import { Channel, NavSection, StickmanPackRecord, StickmanVideoPackItem } from '../types';

interface Props {
  channels: Channel[];
  onRefreshAll: () => void;
  onNavigate: (section: NavSection) => void;
}

const QUICK_NICHES = [
  'Why Smart People Procrastinate & Brain Traps',
  'Tech & AI Explained Simply for Everyday Life',
  'Silent Money Mistakes Keeping You Broke',
  'Social Psychology & Confidence Storytelling',
];

const CARTOON_STYLES: Array<{
  id: '2d_stickman' | 'whiteboard_cartoon' | 'flat_cartoon' | 'comic_storybook';
  label: string;
  desc: string;
}> = [
  {
    id: '2d_stickman',
    label: '2D Minimalist Stickman',
    desc: 'Textured off-white paper, bold black ink character, high-contrast expressions',
  },
  {
    id: 'whiteboard_cartoon',
    label: 'Whiteboard Doodle Cartoon',
    desc: 'Hand-drawn whiteboard explainer aesthetic with clean visual diagrams',
  },
  {
    id: 'flat_cartoon',
    label: '2D Flat Cartoon Vector',
    desc: 'Expressive character storytelling in clean studio vector color worlds',
  },
  {
    id: 'comic_storybook',
    label: 'Comic Storybook Animation',
    desc: 'Dramatic ink-outlined cartoon frames built for retention storytelling',
  },
];

function formatPackAsText(pack: StickmanPackRecord): string {
  return pack.videos
    .map((v) => {
      const scenesText = (v.sceneBySceneAnimationPrompts || [])
        .map(
          (sc) =>
            `  Scene ${sc.sceneNumber} (${sc.sceneTitle}):\n` +
            `    Narration: ${sc.narrationSegment}\n` +
            `    Animation Prompt: ${sc.visualPrompt}\n` +
            `    On-Screen Callouts: ${(sc.diagramPoints || []).join(' | ')}`
        )
        .join('\n\n');

      return [
        `====================================================================`,
        `VIDEO ${v.videoIndex} — ${v.viralTitleOptions?.[0] || 'Stickman Episode'}`,
        `====================================================================`,
        ``,
        `VIRAL TITLE OPTIONS:`,
        ...(v.viralTitleOptions || []).map((t, i) => `  ${i + 1}. ${t}`),
        ``,
        `VOICEOVER SCRIPT:`,
        v.voiceoverScript,
        ``,
        `CHARACTER LOCK DESCRIPTION:`,
        v.characterLockDescription,
        ``,
        `SCENE-BY-SCENE ANIMATION PROMPTS:`,
        scenesText,
        ``,
        `THUMBNAIL PROMPT:`,
        `${v.thumbnailPrompt} (Overlay Text: "${v.thumbnailOverlayWords}")`,
        ``,
        `YOUTUBE DESCRIPTION:`,
        v.youtubeDescription,
        ``,
        `TAGS & KEYWORDS:`,
        (v.tagsAndKeywords || []).join(', '),
        ``,
      ].join('\n');
    })
    .join('\n\n');
}

export const StickmanStudioView: React.FC<Props> = ({ channels, onRefreshAll, onNavigate }) => {
  const [nicheOrTopic, setNicheOrTopic] = useState('');
  const [videoCount, setVideoCount] = useState<number>(3);
  const [cartoonStyle, setCartoonStyle] = useState<
    '2d_stickman' | 'whiteboard_cartoon' | 'flat_cartoon' | 'comic_storybook'
  >('2d_stickman');
  const [format, setFormat] = useState<'long' | 'short'>('long');
  const [focusAngles, setFocusAngles] = useState('');
  const [targetChannelId, setTargetChannelId] = useState<string>('__new_stickman__');

  const [packs, setPacks] = useState<StickmanPackRecord[]>([]);
  const [activePack, setActivePack] = useState<StickmanPackRecord | null>(null);
  const [selectedVideoIndices, setSelectedVideoIndices] = useState<number[]>([]);
  const [loadingPacks, setLoadingPacks] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [producing, setProducing] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const animChannel = channels.find(
      (c) =>
        (c.niche_style || '').toLowerCase() === 'animation' ||
        c.niche.toLowerCase().includes('stickman') ||
        c.niche.toLowerCase().includes('animation')
    );
    if (animChannel) {
      setTargetChannelId(animChannel.id);
    } else if (channels.length > 0 && targetChannelId === '__new_stickman__') {
      // Keep '__new_stickman__' default so user can spin up a dedicated stickman channel in 1 click
    }
  }, [channels]);

  useEffect(() => {
    let mounted = true;
    fetchStickmanPacksApi()
      .then((res) => {
        if (!mounted) return;
        const list = res.packs || [];
        setPacks(list);
        if (list.length > 0) {
          setActivePack(list[0]);
          setSelectedVideoIndices(list[0].videos.map((v) => v.videoIndex));
        }
      })
      .catch(() => {
        // ignore initial fetch errors
      })
      .finally(() => {
        if (mounted) setLoadingPacks(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nicheOrTopic.trim();
    if (!cleaned) {
      setBanner({
        kind: 'error',
        text: 'Enter your niche or topic first, then choose how many videos (1–5) to batch-create today.',
      });
      return;
    }
    setGenerating(true);
    setBanner(null);
    try {
      const res = await generateStickmanPackApi({
        nicheOrTopic: cleaned,
        videoCount,
        cartoonStyle,
        format,
        focusAngles: focusAngles.trim() || undefined,
      });
      setPacks(res.packs);
      setActivePack(res.pack);
      setSelectedVideoIndices(res.pack.videos.map((v) => v.videoIndex));
      setBanner({
        kind: 'success',
        text: `Generated ${res.pack.videos.length} original, YPP-compliant ${CARTOON_STYLES.find((s) => s.id === cartoonStyle)?.label || 'Stickman'} production packs.`,
      });
    } catch (err: unknown) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to generate stickman production pack.',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleSelectVideo = (idx: number) => {
    setSelectedVideoIndices((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
    );
  };

  const handleProduceVideos = async () => {
    if (!activePack) return;
    const chosen: StickmanVideoPackItem[] = activePack.videos.filter((v) =>
      selectedVideoIndices.includes(v.videoIndex)
    );
    if (chosen.length === 0) {
      setBanner({ kind: 'error', text: 'Select at least 1 video pack below to render.' });
      return;
    }
    setProducing(true);
    setBanner(null);
    try {
      const createNew = targetChannelId === '__new_stickman__';
      const res = await produceStickmanVideosApi({
        channelId: createNew ? undefined : targetChannelId,
        createStickmanChannelIfMissing: createNew,
        cartoonStyle: activePack.cartoonStyle,
        format: activePack.format,
        assetMode: 'video',
        items: chosen,
      });
      onRefreshAll();
      setBanner({
        kind: 'success',
        text: `Queued ${res.queuedCount} Stickman cartoon MP4 video(s) for "${res.channelName}".${
          res.partialWarning ? ` (${res.partialWarning})` : ' Track live rendering in Production Queue or collect in Download Centre.'
        }`,
      });
    } catch (err: unknown) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not queue stickman video rendering.',
      });
    } finally {
      setProducing(false);
    }
  };

  const handleDownloadPackTxt = () => {
    if (!activePack) return;
    const content = formatPackAsText(activePack);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stickman-production-pack-${activePack.id}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Studio Prompt & Batch Configuration */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 border-b border-zinc-800 pb-5">
          <div className="space-y-1.5 max-w-2xl">
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Stickman &amp; Cartoon Animation Director
            </h1>
            <p className="text-sm text-zinc-400 leading-relaxed">
              What niche or topic are we animating today, and how many separate videos (1–5) do you
              want to batch-create? Every pack outputs all 7 production sections plus optional
              1-click 2D minimalist stickman MP4 rendering.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0 text-xs text-zinc-400 tabular-nums">
            <span>YPP Original Storytelling</span>
            <span aria-hidden="true">·</span>
            <span>6–8 Scene Visual Lock</span>
            <span aria-hidden="true">·</span>
            <span>Free 2D Paper Animator</span>
          </div>
        </div>

        <form onSubmit={handleGenerate} className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-6 space-y-2">
              <label className="block text-xs font-medium text-zinc-300">
                Your Niche or Topic
              </label>
              <input
                type="text"
                value={nicheOrTopic}
                onChange={(e) => setNicheOrTopic(e.target.value)}
                placeholder="e.g., Psychology habits, personal finance mistakes, AI explained simply..."
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
              />
              <div className="flex flex-wrap gap-2 pt-1">
                {QUICK_NICHES.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setNicheOrTopic(q)}
                    className="rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-300 hover:border-zinc-600 hover:text-white transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-2 space-y-2">
              <label className="block text-xs font-medium text-zinc-300">
                Batch Size Today
              </label>
              <select
                value={videoCount}
                onChange={(e) => setVideoCount(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white tabular-nums focus:border-blue-500 focus:outline-none"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'Video' : 'Videos'}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2 space-y-2">
              <label className="block text-xs font-medium text-zinc-300">
                Aspect Ratio
              </label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as 'long' | 'short')}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-blue-500 focus:outline-none"
              >
                <option value="long">16:9 Landscape</option>
                <option value="short">9:16 Shorts</option>
              </select>
            </div>

            <div className="lg:col-span-2 space-y-2">
              <label className="block text-xs font-medium text-zinc-300">
                Cartoon Style
              </label>
              <select
                value={cartoonStyle}
                onChange={(e) =>
                  setCartoonStyle(
                    e.target.value as
                      | '2d_stickman'
                      | 'whiteboard_cartoon'
                      | 'flat_cartoon'
                      | 'comic_storybook'
                  )
                }
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-blue-500 focus:outline-none"
              >
                {CARTOON_STYLES.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
            <div className="lg:col-span-8 space-y-2">
              <label className="block text-xs font-medium text-zinc-300">
                Optional Angle or Audience Focus
              </label>
              <input
                type="text"
                value={focusAngles}
                onChange={(e) => setFocusAngles(e.target.value)}
                placeholder="Optional: e.g., relatable office worker stickman with red glasses, storytelling twist ending"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="lg:col-span-4 flex items-center justify-end">
              <button
                type="submit"
                disabled={generating}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Directing {videoCount} Packs...
                  </>
                ) : (
                  <>
                    <Wand2 className="w-4 h-4" />
                    Generate {videoCount} Production {videoCount === 1 ? 'Pack' : 'Packs'}
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {banner && (
          <div
            className={`rounded-lg border px-4 py-3 text-sm flex flex-wrap items-center justify-between gap-3 ${
              banner.kind === 'success'
                ? 'border-emerald-700/60 bg-emerald-950/30 text-emerald-200'
                : 'border-rose-700/60 bg-rose-950/30 text-rose-200'
            }`}
          >
            <span>{banner.text}</span>
            {banner.kind === 'success' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('queue')}
                  className="rounded-md border border-emerald-600/50 px-3 py-1 text-xs font-medium text-emerald-100 hover:bg-emerald-900/40 whitespace-nowrap"
                >
                  Open Production Queue
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('downloads')}
                  className="rounded-md bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-500 whitespace-nowrap"
                >
                  Open Download Centre
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Saved Batch History Switcher */}
      {packs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-zinc-400 mr-1">Recent Packs:</span>
            {packs.slice(0, 6).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setActivePack(p);
                  setSelectedVideoIndices(p.videos.map((v) => v.videoIndex));
                }}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activePack?.id === p.id
                    ? 'border-blue-500 bg-blue-600/20 text-white'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                }`}
              >
                {p.nicheOrTopic.slice(0, 28)} ({p.videos.length})
              </button>
            ))}
          </div>

          {activePack && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopy(`all-${activePack.id}`, formatPackAsText(activePack))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 whitespace-nowrap"
              >
                {copiedKey === `all-${activePack.id}` ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                Copy Entire Batch
              </button>
              <button
                type="button"
                onClick={handleDownloadPackTxt}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export TXT
              </button>
            </div>
          )}
        </div>
      )}

      {/* Render Controls for Active Pack */}
      {activePack && (
        <div className="space-y-6">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 tabular-nums">
                <span className="font-semibold text-zinc-200">{activePack.nicheOrTopic}</span>
                <span aria-hidden="true">·</span>
                <span>{activePack.videos.length} Videos</span>
                <span aria-hidden="true">·</span>
                <span>{activePack.format === 'short' ? '9:16 Shorts' : '16:9 Landscape'}</span>
                <span aria-hidden="true">·</span>
                <span>{CARTOON_STYLES.find((s) => s.id === activePack.cartoonStyle)?.label}</span>
              </div>
              <p className="text-sm text-zinc-300">
                Ready to turn these storyboards into real MP4 videos with voiceover, 2D stickman
                scenes on textured off-white paper, captions, and custom thumbnails?
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <select
                value={targetChannelId}
                onChange={(e) => setTargetChannelId(e.target.value)}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
              >
                <option value="__new_stickman__">+ Auto-Create Dedicated Stickman Channel</option>
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name} ({ch.niche})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleProduceVideos}
                disabled={producing || selectedVideoIndices.length === 0}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {producing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Queueing MP4 Renders...
                  </>
                ) : (
                  <>
                    <Film className="w-4 h-4" />
                    Produce {selectedVideoIndices.length} Stickman MP4
                    {selectedVideoIndices.length === 1 ? '' : 's'}
                  </>
                )}
              </button>
            </div>
          </div>

          {/* 7-Section Video Packs */}
          <div className="space-y-8">
            {activePack.videos.map((vid) => {
              const isSelected = selectedVideoIndices.includes(vid.videoIndex);
              return (
                <article
                  key={`${activePack.id}-v${vid.videoIndex}`}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-6 space-y-6"
                >
                  {/* Video Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-zinc-800 pb-4">
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelectVideo(vid.videoIndex)}
                          className="h-4 w-4 rounded border-zinc-600 bg-zinc-900 text-blue-600"
                        />
                        <span className="text-sm font-semibold text-white tabular-nums">
                          Video #{vid.videoIndex}
                        </span>
                      </label>
                      <span className="text-zinc-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-sm font-medium text-zinc-200">
                        {vid.viralTitleOptions?.[0] || 'Stickman Episode'}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(
                          `vid-${vid.videoIndex}`,
                          formatPackAsText({ ...activePack, videos: [vid] })
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:text-white whitespace-nowrap"
                    >
                      {copiedKey === `vid-${vid.videoIndex}` ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      Copy Video #{vid.videoIndex} Pack
                    </button>
                  </div>

                  {/* Section 1: VIRAL TITLE OPTIONS */}
                  <section className="space-y-2">
                    <h3 className="text-xs font-semibold tracking-wide text-blue-400">
                      VIRAL TITLE OPTIONS
                    </h3>
                    <ol className="space-y-1.5 text-sm text-zinc-100 list-decimal list-inside">
                      {(vid.viralTitleOptions || []).map((title, idx) => (
                        <li key={idx} className="leading-snug">
                          {title}
                        </li>
                      ))}
                    </ol>
                  </section>

                  {/* Section 2: VOICEOVER SCRIPT */}
                  <section className="space-y-2 border-t border-zinc-800/80 pt-5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold tracking-wide text-blue-400">
                        VOICEOVER SCRIPT (60–90s WITH 3s HOOK)
                      </h3>
                      <span className="text-xs text-zinc-500 tabular-nums">
                        {vid.voiceoverScript.split(/\s+/).filter(Boolean).length} words
                      </span>
                    </div>
                    <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-line bg-zinc-900/60 rounded-lg border border-zinc-800 p-4">
                      {vid.voiceoverScript}
                    </p>
                  </section>

                  {/* Section 3: CHARACTER LOCK DESCRIPTION */}
                  <section className="space-y-2 border-t border-zinc-800/80 pt-5">
                    <h3 className="text-xs font-semibold tracking-wide text-blue-400">
                      CHARACTER LOCK DESCRIPTION
                    </h3>
                    <p className="text-sm text-zinc-200 leading-relaxed bg-zinc-900/40 rounded-lg border border-zinc-800 p-3.5">
                      {vid.characterLockDescription}
                    </p>
                  </section>

                  {/* Section 4: SCENE-BY-SCENE ANIMATION PROMPTS */}
                  <section className="space-y-3 border-t border-zinc-800/80 pt-5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold tracking-wide text-blue-400">
                        SCENE-BY-SCENE ANIMATION PROMPTS ({vid.sceneBySceneAnimationPrompts?.length || 0}{' '}
                        SCENES)
                      </h3>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {(vid.sceneBySceneAnimationPrompts || []).map((sc) => (
                        <div
                          key={sc.sceneNumber}
                          className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs text-zinc-400 tabular-nums">
                            <span className="font-semibold text-white">
                              Scene {sc.sceneNumber}: {sc.sceneTitle}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopy(
                                  `sc-${vid.videoIndex}-${sc.sceneNumber}`,
                                  sc.visualPrompt
                                )
                              }
                              className="inline-flex items-center gap-1 text-zinc-400 hover:text-white"
                            >
                              {copiedKey === `sc-${vid.videoIndex}-${sc.sceneNumber}` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              Prompt
                            </button>
                          </div>
                          <p className="text-xs text-zinc-300 leading-relaxed">
                            <span className="font-medium text-zinc-400">Narration: </span>
                            {sc.narrationSegment}
                          </p>
                          <p className="text-xs text-amber-200/90 leading-relaxed font-mono bg-zinc-950/70 rounded p-2.5 border border-zinc-800/70">
                            {sc.visualPrompt}
                          </p>
                          {sc.diagramPoints?.length > 0 && (
                            <div className="text-xs text-zinc-400">
                              On-screen labels: {sc.diagramPoints.join(' · ')}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Section 5: THUMBNAIL PROMPT */}
                  <section className="space-y-2 border-t border-zinc-800/80 pt-5">
                    <h3 className="text-xs font-semibold tracking-wide text-blue-400">
                      THUMBNAIL PROMPT
                    </h3>
                    <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3.5 space-y-1.5 text-sm">
                      <p className="text-zinc-200 leading-relaxed">{vid.thumbnailPrompt}</p>
                      <p className="text-xs text-amber-300 font-semibold">
                        Suggested 2–3 Word Overlay: “{vid.thumbnailOverlayWords}”
                      </p>
                    </div>
                  </section>

                  {/* Section 6 & 7: YOUTUBE DESCRIPTION + TAGS & KEYWORDS */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 border-t border-zinc-800/80 pt-5">
                    <section className="space-y-2">
                      <h3 className="text-xs font-semibold tracking-wide text-blue-400">
                        YOUTUBE DESCRIPTION
                      </h3>
                      <p className="text-sm text-zinc-300 leading-relaxed whitespace-pre-line bg-zinc-900/40 rounded-lg border border-zinc-800 p-3.5">
                        {vid.youtubeDescription}
                      </p>
                    </section>

                    <section className="space-y-2">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-semibold tracking-wide text-blue-400">
                          TAGS &amp; KEYWORDS (15)
                        </h3>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(
                              `tags-${vid.videoIndex}`,
                              (vid.tagsAndKeywords || []).join(', ')
                            )
                          }
                          className="text-xs text-zinc-400 hover:text-white inline-flex items-center gap-1"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Copy CSV
                        </button>
                      </div>
                      <p className="text-xs text-zinc-300 leading-relaxed bg-zinc-900/40 rounded-lg border border-zinc-800 p-3.5">
                        {(vid.tagsAndKeywords || []).join(', ')}
                      </p>
                    </section>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Empty State */}
      {!loadingPacks && !activePack && !generating && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-10 text-center space-y-3">
          <Sparkles className="w-8 h-8 text-blue-400 mx-auto" />
          <h2 className="text-base font-semibold text-white">
            Ready for Your First Stickman or Cartoon Batch
          </h2>
          <p className="text-sm text-zinc-400 max-w-lg mx-auto">
            Enter your niche or topic above and choose how many videos (1–5) to create today. We’ll
            output viral title options, 60–90s scripts, character lock, 6–8 scene animation prompts,
            thumbnail prompts, descriptions, and tags — plus 1-click MP4 rendering.
          </p>
          <div className="pt-2 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setNicheOrTopic('Why Smart People Procrastinate & Brain Traps');
                setVideoCount(3);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-800 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-700"
            >
              <Play className="w-3.5 h-3.5" />
              Fill Example Niche
            </button>
            <button
              type="button"
              onClick={() => onNavigate('growth')}
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 hover:text-white"
            >
              <Tv className="w-3.5 h-3.5" />
              Connect YouTube Auto-Upload
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
