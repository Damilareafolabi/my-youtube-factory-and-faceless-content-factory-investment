import { Clapperboard, FileText, Image, Layers, Mic, Play, Save, Smartphone, Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  apiFetch,
  createBulkJobsApi,
  estimateBulkJobsApi,
  formatDuration,
  formatUsd,
  getAuthHeaders,
  refreshAuthSession,
  withPinQuery,
} from '../lib/api';
import { downloadPrivateAsset } from '../lib/downloads';
import {
  BulkEstimateResponse,
  Channel,
  NavSection,
  ScriptRecord,
  ScriptScene,
  Topic,
  VideoRecord,
} from '../types';

export function ScriptStudioView({
  channels,
  topics,
  scripts,
  onRefresh,
  onNavigate,
}: {
  channels: Channel[];
  topics: Topic[];
  scripts: ScriptRecord[];
  onRefresh: () => void;
  onNavigate: (section: NavSection) => void;
}) {
  const [channelId, setChannelId] = useState(channels[0]?.id || 'ch-tech-explained');
  const [topicId, setTopicId] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [format, setFormat] = useState<'long' | 'short'>('long');
  const [scriptType, setScriptType] = useState('Documentary Explainer');
  const [durationSec, setDurationSec] = useState(300);
  const [generating, setGenerating] = useState(false);
  const [selectedScript, setSelectedScript] = useState<ScriptRecord | null>(scripts[0] || null);
  const [editedScenes, setEditedScenes] = useState<ScriptScene[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedScript) {
      try {
        setEditedScenes(JSON.parse(selectedScript.scenes_json || '[]'));
      } catch {
        setEditedScenes([]);
      }
    }
  }, [selectedScript]);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setGenerating(true);
    setError(null);
    try {
      const created = await apiFetch<ScriptRecord>('/api/scripts/generate', {
        method: 'POST',
        body: JSON.stringify({
          channelId,
          topicId: topicId || undefined,
          topicTitle: customTitle.trim() || undefined,
          format,
          scriptType,
          targetDurationSec: durationSec,
        }),
      });
      setSelectedScript(created);
      setCustomTitle('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Script generation failed.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleSaveScenes() {
    if (!selectedScript) return;
    setSaving(true);
    try {
      const updated = await apiFetch<ScriptRecord>(`/api/scripts/${selectedScript.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ scenes: editedScenes }),
      });
      setSelectedScript(updated);
      onRefresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleSendToProduction(scr: ScriptRecord) {
    await apiFetch('/api/jobs', {
      method: 'POST',
      body: JSON.stringify({
        channelId: scr.channel_id,
        scriptId: scr.id,
        topicId: scr.topic_id || undefined,
        title: scr.title,
        format: scr.format,
        targetDurationSec: scr.target_duration_sec,
      }),
    });
    onRefresh();
    onNavigate('queue');
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-white/10 pb-6">
        <h1 className="font-display text-2xl font-bold text-white">AI Script Studio</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Generate original, scene-by-scene documentary scripts, visual prompts, and metadata packages.
        </p>
      </div>

      <form
        onSubmit={handleGenerate}
        className="grid grid-cols-1 gap-4 rounded-xl border border-white/10 bg-[#111115] p-5 md:grid-cols-12"
      >
        <div className="md:col-span-3">
          <label className="block text-xs font-medium text-zinc-300">Channel</label>
          <select
            value={channelId}
            onChange={(e) => setChannelId(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
          >
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <label className="block text-xs font-medium text-zinc-300">Topic Slate</label>
          <select
            value={topicId}
            onChange={(e) => {
              const id = e.target.value;
              setTopicId(id);
              const t = topics.find((x) => x.id === id);
              if (t) {
                setFormat(t.format);
                setDurationSec(t.target_duration_sec);
              }
            }}
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
          >
            <option value="">-- Custom Title --</option>
            {topics
              .filter((t) => t.channel_id === channelId)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <label className="block text-xs font-medium text-zinc-300">Custom Title (Optional)</label>
          <input
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder="Or enter a new script title..."
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none focus:border-[#3B82F6]"
          />
        </div>

        <div className="md:col-span-1">
          <label className="block text-xs font-medium text-zinc-300">Sec</label>
          <input
            type="number"
            min={25}
            max={1800}
            value={durationSec}
            onChange={(e) => setDurationSec(Number(e.target.value))}
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-sm text-white outline-none focus:border-[#3B82F6]"
          />
        </div>

        <div className="flex items-end md:col-span-2">
          <button
            type="submit"
            disabled={generating}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#3B82F6] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
          >
            <FileText className="h-4 w-4" />
            {generating ? 'Writing...' : 'Generate'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-4 md:col-span-6">
          <div>
            <label className="block text-xs font-medium text-zinc-300">Format</label>
            <select
              value={format}
              onChange={(e) => {
                const f = e.target.value as 'long' | 'short';
                setFormat(f);
                setDurationSec(f === 'short' ? 45 : 300);
              }}
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
            >
              <option value="long">Long-Form (16:9)</option>
              <option value="short">Vertical Short (9:16)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-300">Narrative Style</label>
            <select
              value={scriptType}
              onChange={(e) => setScriptType(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
            >
              <option value="Documentary Explainer">Documentary Explainer</option>
              <option value="Educational Tutorial">Educational Tutorial</option>
              <option value="List-Based Breakdown">List-Based Breakdown</option>
              <option value="Storytelling Narrative">Storytelling Narrative</option>
              <option value="Software Comparison">Software Comparison</option>
              <option value="Fast Vertical Hook">Fast Vertical Short</option>
            </select>
          </div>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-white/10 bg-[#111115] lg:col-span-4">
          <div className="border-b border-white/10 px-5 py-4">
            <h2 className="font-display text-sm font-semibold text-white">
              Saved Scripts ({scripts.length})
            </h2>
          </div>
          <div className="max-h-[560px] divide-y divide-white/5 overflow-y-auto">
            {scripts.length === 0 ? (
              <p className="p-5 text-xs text-zinc-400">No scripts generated yet.</p>
            ) : (
              scripts.map((s) => (
                <button
                  key={s.id}
                  onClick={() => setSelectedScript(s)}
                  className={`w-full px-5 py-3.5 text-left transition-colors hover:bg-white/5 ${
                    selectedScript?.id === s.id ? 'bg-[#3B82F6]/10' : ''
                  }`}
                >
                  <p className="line-clamp-2 text-sm font-medium text-white">{s.title}</p>
                  <p className="mt-1 font-mono text-[11px] text-zinc-400 tabular-nums">
                    {s.format.toUpperCase()} · {formatDuration(s.target_duration_sec)} · {s.status}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#111115] p-6 lg:col-span-8">
          {!selectedScript ? (
            <p className="text-sm text-zinc-400">
              Select a script on the left or generate a new script above to inspect scenes.
            </p>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <p className="font-mono text-xs text-[#93C5FD]">
                    {selectedScript.script_type} · {selectedScript.format.toUpperCase()} ·{' '}
                    {formatDuration(selectedScript.target_duration_sec)}
                  </p>
                  <h2 className="mt-1 font-display text-lg font-bold text-white">
                    {selectedScript.title}
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleSaveScenes}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/5"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {saving ? 'Saving...' : 'Save Edits'}
                  </button>
                  <button
                    onClick={() => handleSendToProduction(selectedScript)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB]"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Produce Video
                  </button>
                </div>
              </div>

              <div className="max-h-[480px] space-y-4 overflow-y-auto pr-1">
                {editedScenes.map((sc, idx) => (
                  <div
                    key={sc.scene_number}
                    className="space-y-2 rounded-lg border border-white/10 bg-[#09090B] p-4"
                  >
                    <div className="flex items-center justify-between font-mono text-xs text-zinc-400">
                      <span className="text-[#93C5FD]">SCENE {sc.scene_number}</span>
                      <span>
                        ~{sc.approximate_duration_sec}s · Transition: {sc.transition}
                      </span>
                    </div>
                    <textarea
                      rows={3}
                      value={sc.narration}
                      onChange={(e) => {
                        const copy = [...editedScenes];
                        copy[idx] = { ...copy[idx], narration: e.target.value };
                        setEditedScenes(copy);
                      }}
                      className="w-full rounded border border-white/10 bg-[#111115] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-[#3B82F6]"
                    />
                    <p className="text-xs text-zinc-400">
                      <span className="font-medium text-zinc-300">Visual Cue:</span>{' '}
                      {sc.visual_description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function VoiceStudioView({
  channels,
  onRefresh,
}: {
  channels: Channel[];
  onRefresh: () => void;
}) {
  const [channelId, setChannelId] = useState(channels[0]?.id || 'ch-tech-explained');
  const [voiceName, setVoiceName] = useState('Charon');
  const [toneStyle, setToneStyle] = useState('Clear, natural, engaging technology documentary narrator');
  const [sampleText, setSampleText] = useState(
    'Most people spend hours doing manual tasks online every week, without realizing that five completely free AI tools can automate the entire workflow in minutes.'
  );
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const voices = [
    { id: 'Charon', desc: 'Deep, calm, authoritative documentary male narrator' },
    { id: 'Puck', desc: 'Energetic, bright, conversational tech explainer' },
    { id: 'Kore', desc: 'Clear, articulate, warm female host' },
    { id: 'Fenrir', desc: 'Crisp, analytical, rapid-paced presenter' },
    { id: 'Zephyr', desc: 'Smooth, natural international storytelling voice' },
  ];

  async function handleSynthesize(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setSavedMsg(null);
    try {
      await refreshAuthSession(false);
      const res = await fetch('/api/voice/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify({ text: sampleText, voiceName, toneStyle }),
      });
      if (!res.ok) {
        let msg = `Voice synthesis failed (${res.status}).`;
        try {
          const err = (await res.json()) as { error?: string };
          if (err.error) msg = err.error;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      setAudioUrl(URL.createObjectURL(blob));
    } catch (err) {
      setSavedMsg(err instanceof Error ? err.message : 'TTS failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleApplyToChannel() {
    await apiFetch(`/api/channels/${channelId}`, {
      method: 'PATCH',
      body: JSON.stringify({ voice_name: voiceName, voice_tone: toneStyle }),
    });
    setSavedMsg('Default narration voice saved to channel.');
    onRefresh();
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-white/10 pb-6">
        <h1 className="font-display text-2xl font-bold text-white">AI Voice & Narration Studio</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Audition Gemini neural voices, adjust speaking tone, and assign defaults per channel.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleSynthesize}
          className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6 lg:col-span-7"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-300">Target Channel</label>
              <select
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
              >
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Voice Persona</label>
              <select
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
              >
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.id}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300">Delivery Tone Prompt</label>
            <input
              value={toneStyle}
              onChange={(e) => setToneStyle(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300">Test Narration Script</label>
            <textarea
              rows={4}
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg bg-[#3B82F6] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
            >
              <Volume2 className="h-4 w-4" />
              {loading ? 'Synthesizing...' : 'Generate Audio Preview'}
            </button>
            <button
              type="button"
              onClick={handleApplyToChannel}
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm font-medium text-zinc-200 hover:bg-white/5"
            >
              <Mic className="h-4 w-4" />
              Save as Channel Default
            </button>
          </div>

          {savedMsg && <p className="text-xs text-[#93C5FD]">{savedMsg}</p>}

          {audioUrl && (
            <div className="rounded-lg border border-white/10 bg-[#09090B] p-4">
              <p className="mb-2 font-mono text-xs text-zinc-400">
                Synthesized Output · 24kHz WAV · Voice: {voiceName}
              </p>
              <audio src={audioUrl} controls autoPlay className="w-full" />
            </div>
          )}
        </form>

        <div className="rounded-xl border border-white/10 bg-[#111115] p-6 lg:col-span-5">
          <h2 className="font-display text-base font-semibold text-white">Available Voice Models</h2>
          <div className="mt-4 divide-y divide-white/5">
            {voices.map((v) => (
              <div key={v.id} className="flex items-center justify-between py-3">
                <div>
                  <p className="text-sm font-semibold text-white">{v.id}</p>
                  <p className="text-xs text-zinc-400">{v.desc}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setVoiceName(v.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                    voiceName === v.id
                      ? 'bg-[#3B82F6] text-white'
                      : 'border border-white/10 text-zinc-300 hover:bg-white/5'
                  }`}
                >
                  {voiceName === v.id ? 'Selected' : 'Select'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function VideoStudioView({
  channels,
  topics,
  scripts,
  onRefresh,
  onNavigate,
}: {
  channels: Channel[];
  topics: Topic[];
  scripts: ScriptRecord[];
  onRefresh: () => void;
  onNavigate: (section: NavSection) => void;
}) {
  const [channelId, setChannelId] = useState(channels[0]?.id || '');
  const [launchMode, setLaunchMode] = useState<'single' | 'bulk'>('single');
  const [batchCount, setBatchCount] = useState<5 | 10 | 20>(5);
  const [focusTheme, setFocusTheme] = useState('');
  const [sourceMode, setSourceMode] = useState<'topic' | 'script' | 'custom'>('topic');
  const [topicId, setTopicId] = useState('');
  const [scriptId, setScriptId] = useState('');
  const [title, setTitle] = useState('');
  const [durationSec, setDurationSec] = useState(300);
  const [resolution, setResolution] = useState('1920x1080');
  const [productionMode, setProductionMode] = useState<'economy' | 'hybrid' | 'veo'>('economy');
  const [voiceName, setVoiceName] = useState('Charon');
  const [burnCaptions, setBurnCaptions] = useState(true);
  const [scheduledFor, setScheduledFor] = useState('');
  const [trimStartSec, setTrimStartSec] = useState('');
  const [trimEndSec, setTrimEndSec] = useState('');
  const [ambientMusicOverride, setAmbientMusicOverride] = useState<'auto' | 'none'>('auto');
  const [estimate, setEstimate] = useState<number | null>(null);
  const [bulkEstimate, setBulkEstimate] = useState<BulkEstimateResponse | null>(null);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (channels.length > 0 && !channels.some((c) => c.id === channelId)) {
      setChannelId(channels[0].id);
    }
  }, [channels, channelId]);

  useEffect(() => {
    if (launchMode === 'single') {
      apiFetch<{ estimatedCostUsd: number }>('/api/jobs/estimate', {
        method: 'POST',
        body: JSON.stringify({ productionMode, targetDurationSec: durationSec }),
      })
        .then((res) => setEstimate(res.estimatedCostUsd))
        .catch(() => setEstimate(null));
    } else {
      estimateBulkJobsApi({
        batchCount,
        format: 'long',
        targetDurationSec: durationSec,
        productionMode,
      })
        .then((res) => setBulkEstimate(res))
        .catch(() => setBulkEstimate(null));
    }
  }, [launchMode, batchCount, productionMode, durationSec]);

  async function handleLaunch(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const editingOptions =
      trimStartSec || trimEndSec || ambientMusicOverride !== 'auto'
        ? {
            trimStartSec: trimStartSec ? Number(trimStartSec) : undefined,
            trimEndSec: trimEndSec ? Number(trimEndSec) : undefined,
            ambientMusicOverride,
          }
        : undefined;

    const scheduledIso = scheduledFor ? new Date(scheduledFor).toISOString() : undefined;

    if (launchMode === 'bulk') {
      setLaunching(true);
      try {
        const res = await createBulkJobsApi({
          channelId,
          batchCount,
          format: 'long',
          targetDurationSec: durationSec,
          productionMode,
          voiceName,
          burnCaptions,
          focusTheme: focusTheme.trim() || undefined,
          scheduledFor: scheduledIso,
          editingOptions,
        });
        setNotice(
          res.partialWarning
            ? `Queued ${res.queuedCount}/${res.requestedCount} jobs. ${res.partialWarning}`
            : `Queued ${res.queuedCount} bulk videos cleanly (Batch ${res.batchId}).`
        );
        onRefresh();
        if (!res.partialWarning) {
          onNavigate('queue');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to queue bulk production.');
      } finally {
        setLaunching(false);
      }
      return;
    }

    const chosenTopic = topics.find((t) => t.id === topicId);
    const chosenScript = scripts.find((s) => s.id === scriptId);
    const finalTitle =
      sourceMode === 'script'
        ? chosenScript?.title
        : sourceMode === 'topic'
          ? chosenTopic?.title
          : title.trim();

    if (!finalTitle) {
      setError('Select a topic/script or enter a custom video title.');
      return;
    }
    setLaunching(true);
    try {
      await apiFetch('/api/jobs', {
        method: 'POST',
        body: JSON.stringify({
          channelId,
          scriptId: sourceMode === 'script' ? scriptId : undefined,
          topicId: sourceMode === 'topic' ? topicId : undefined,
          title: finalTitle,
          format: 'long',
          targetDurationSec: durationSec,
          productionMode,
          voiceName,
          resolution,
          burnCaptions,
          scheduledFor: scheduledIso,
          editingOptions,
        }),
      });
      onRefresh();
      onNavigate('queue');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to launch video production.');
    } finally {
      setLaunching(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">AI Video Studio (Long-Form 16:9)</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Launch single 1920x1080 episodes or bulk batches (5, 10, or 20 non-repeating videos) with scheduling and pre-flight allowance checks.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-white/10 bg-[#111115] p-1">
          <button
            type="button"
            onClick={() => {
              setLaunchMode('single');
              setError(null);
            }}
            className={`shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              launchMode === 'single' ? 'bg-[#3B82F6] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Single Video
          </button>
          <button
            type="button"
            onClick={() => {
              setLaunchMode('bulk');
              setError(null);
            }}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              launchMode === 'bulk' ? 'bg-[#795BFA] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Bulk Batch (5 / 10 / 20)
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      <form
        onSubmit={handleLaunch}
        className="grid grid-cols-1 gap-6 rounded-xl border border-white/10 bg-[#111115] p-6 lg:grid-cols-12"
      >
        <div className="space-y-4 lg:col-span-7">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-300">Channel</label>
              <select
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
              >
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name}
                  </option>
                ))}
              </select>
            </div>
            {launchMode === 'single' ? (
              <div>
                <label className="block text-xs font-medium text-zinc-300">Input Source</label>
                <select
                  value={sourceMode}
                  onChange={(e) => setSourceMode(e.target.value as 'topic' | 'script' | 'custom')}
                  className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
                >
                  <option value="topic">From Topic Slate</option>
                  <option value="script">From Approved Script</option>
                  <option value="custom">Custom Topic Title</option>
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-zinc-300">Bulk Batch Size</label>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {([5, 10, 20] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setBatchCount(cnt)}
                      className={`rounded-lg border py-2 font-mono text-xs font-semibold tabular-nums transition-colors ${
                        batchCount === cnt
                          ? 'border-[#795BFA] bg-[#795BFA]/20 text-white'
                          : 'border-white/10 bg-[#09090B] text-zinc-300 hover:bg-white/5'
                      }`}
                    >
                      {cnt} Videos
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {launchMode === 'bulk' && (
            <div>
              <label className="block text-xs font-medium text-zinc-300">
                Series Focus Theme (optional — keeps all {batchCount} topics non-repeating)
              </label>
              <input
                value={focusTheme}
                onChange={(e) => setFocusTheme(e.target.value)}
                placeholder="e.g. Practical AI Automation Playbooks for Small Teams"
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#795BFA]"
              />
            </div>
          )}

          {launchMode === 'single' && sourceMode === 'topic' && (
            <div>
              <label className="block text-xs font-medium text-zinc-300">Select Topic</label>
              <select
                required
                value={topicId}
                onChange={(e) => {
                  setTopicId(e.target.value);
                  const found = topics.find((t) => t.id === e.target.value);
                  if (found) setDurationSec(found.target_duration_sec);
                }}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
              >
                <option value="">Choose a topic...</option>
                {topics
                  .filter((t) => t.channel_id === channelId && t.format === 'long')
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title} ({formatDuration(t.target_duration_sec)})
                    </option>
                  ))}
              </select>
            </div>
          )}

          {launchMode === 'single' && sourceMode === 'script' && (
            <div>
              <label className="block text-xs font-medium text-zinc-300">Select Script</label>
              <select
                required
                value={scriptId}
                onChange={(e) => {
                  setScriptId(e.target.value);
                  const found = scripts.find((s) => s.id === e.target.value);
                  if (found) setDurationSec(found.target_duration_sec);
                }}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
              >
                <option value="">Choose a script...</option>
                {scripts
                  .filter((s) => s.channel_id === channelId && s.format === 'long')
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
              </select>
            </div>
          )}

          {launchMode === 'single' && sourceMode === 'custom' && (
            <div>
              <label className="block text-xs font-medium text-zinc-300">Video Title</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. 10 Free AI Tools That Feel Illegal to Know"
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-zinc-300">Target Duration</label>
              <select
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value))}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
              >
                <option value={180}>3 minutes</option>
                <option value={300}>5 minutes</option>
                <option value={480}>8 minutes</option>
                <option value={600}>10 minutes</option>
                <option value={900}>15 minutes</option>
                <option value={1200}>20 minutes</option>
                <option value={1800}>30 minutes</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Resolution</label>
              <select
                value={resolution}
                onChange={(e) => setResolution(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-sm text-white outline-none"
              >
                <option value="1920x1080">1920x1080 (FHD)</option>
                <option value="1280x720">1280x720 (HD)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Narration Voice</label>
              <select
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
              >
                <option value="Charon">Charon</option>
                <option value="Puck">Puck</option>
                <option value="Kore">Kore</option>
                <option value="Fenrir">Fenrir</option>
                <option value="Zephyr">Zephyr</option>
              </select>
            </div>
          </div>

          {/* Scheduling & Editing Controls */}
          <div className="grid grid-cols-1 gap-3 rounded-lg border border-white/10 bg-[#09090B] p-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-zinc-400">
                Schedule Release Run (optional)
              </label>
              <input
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="mt-1 w-full rounded border border-white/10 bg-[#111115] px-2.5 py-1.5 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-400">Trim Start (s)</label>
              <input
                type="number"
                min={0}
                value={trimStartSec}
                onChange={(e) => setTrimStartSec(e.target.value)}
                placeholder="0"
                className="mt-1 w-full rounded border border-white/10 bg-[#111115] px-2.5 py-1.5 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-400">Ambient Music</label>
              <select
                value={ambientMusicOverride}
                onChange={(e) => setAmbientMusicOverride(e.target.value as 'auto' | 'none')}
                className="mt-1 w-full rounded border border-white/10 bg-[#111115] px-2.5 py-1.5 text-xs text-white"
              >
                <option value="auto">Auto Music Bed</option>
                <option value="none">Narration Only</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <input
              id="burn-cap"
              type="checkbox"
              checked={burnCaptions}
              onChange={(e) => setBurnCaptions(e.target.checked)}
              className="h-4 w-4 accent-[#3B82F6]"
            />
            <label htmlFor="burn-cap" className="text-xs font-medium text-zinc-200">
              Burn synchronized captions directly onto video frames (in addition to SRT export)
            </label>
          </div>
        </div>

        <div className="flex flex-col justify-between space-y-4 rounded-xl border border-white/10 bg-[#09090B] p-5 lg:col-span-5">
          <div className="space-y-3">
            <h3 className="font-display text-sm font-semibold text-white">
              Visual Engine & Cost Guard
            </h3>
            <div className="space-y-2">
              {[
                {
                  id: 'economy',
                  label: 'Economy Mode (Recommended)',
                  desc: 'Real Gemini AI narration + dynamic FFmpeg motion graphics, kinetic typography & ambient music bed.',
                },
                {
                  id: 'hybrid',
                  label: 'Hybrid Stock / AI Image Mode',
                  desc: 'Uses Pixabay / optional Pexels stock clips or Gemini Image frames with Ken Burns camera motion; falls back to motion graphics.',
                },
                {
                  id: 'veo',
                  label: 'Studio Veo (Google Omni 1.2 Flash)',
                  desc: 'Prioritizes real Veo AI moving video clips per scene (requires paid key); transparently falls back if quota unavailable.',
                },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setProductionMode(opt.id as 'economy' | 'hybrid' | 'veo')}
                  className={`w-full rounded-lg border p-3 text-left transition-colors ${
                    productionMode === opt.id
                      ? 'border-[#3B82F6] bg-[#3B82F6]/10'
                      : 'border-white/10 bg-[#111115] hover:bg-white/5'
                  }`}
                >
                  <p className="text-xs font-semibold text-white">{opt.label}</p>
                  <p className="mt-1 text-[11px] text-zinc-400">{opt.desc}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 border-t border-white/10 pt-4">
            {launchMode === 'single' ? (
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">Estimated Production Cost</span>
                <span className="font-mono font-semibold text-white tabular-nums">
                  {estimate !== null ? formatUsd(estimate) : '—'}
                </span>
              </div>
            ) : (
              <div className="space-y-2 rounded-lg border border-white/10 bg-[#111115] p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Per-Video Est.</span>
                  <span className="font-mono text-white tabular-nums">
                    {bulkEstimate ? formatUsd(bulkEstimate.estimatedPerVideoCostUsd) : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Batch Total ({batchCount} videos)</span>
                  <span className="font-mono font-semibold text-[#25D6CB] tabular-nums">
                    {bulkEstimate ? formatUsd(bulkEstimate.estimatedTotalCostUsd) : '—'}
                  </span>
                </div>
                {bulkEstimate && !bulkEstimate.allowed && (
                  <p className="text-[11px] text-amber-300">
                    {bulkEstimate.blockReason || 'Batch exceeds remaining package allowance.'}
                  </p>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={launching || (launchMode === 'bulk' && bulkEstimate !== null && !bulkEstimate.allowed)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#3B82F6] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
            >
              <Clapperboard className="h-4 w-4" />
              {launching
                ? 'Enqueueing...'
                : launchMode === 'bulk'
                  ? `Queue ${batchCount}-Video Bulk Batch`
                  : 'Enqueue Long-Form Video'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export function ShortsFactoryView({
  channels,
  topics,
  onRefresh,
  onNavigate,
}: {
  channels: Channel[];
  topics: Topic[];
  onRefresh: () => void;
  onNavigate: (section: NavSection) => void;
}) {
  const [channelId, setChannelId] = useState(channels[0]?.id || '');
  const [title, setTitle] = useState('');
  const [durationSec, setDurationSec] = useState(45);
  const [productionMode, setProductionMode] = useState<'economy' | 'hybrid' | 'veo'>('economy');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (channels.length > 0 && !channels.some((c) => c.id === channelId)) {
      setChannelId(channels[0].id);
    }
  }, [channels, channelId]);

  const shortTopics = topics.filter((t) => t.channel_id === channelId && t.format === 'short');

  async function launchShort(shortTitle: string, topicId?: string, dur = durationSec) {
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/jobs', {
        method: 'POST',
        body: JSON.stringify({
          channelId,
          topicId,
          title: shortTitle,
          format: 'short',
          targetDurationSec: dur,
          productionMode,
          resolution: '1080x1920',
          burnCaptions: true,
        }),
      });
      setTitle('');
      onRefresh();
      onNavigate('queue');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to produce Short.');
    } finally {
      setBusy(false);
    }
  }

  async function launchBatchTwoShorts() {
    if (shortTopics.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      for (const t of shortTopics.slice(0, 2)) {
        await apiFetch('/api/jobs', {
          method: 'POST',
          body: JSON.stringify({
            channelId,
            topicId: t.id,
            title: t.title,
            format: 'short',
            targetDurationSec: t.target_duration_sec || 45,
            productionMode,
            resolution: '1080x1920',
            burnCaptions: true,
          }),
        });
      }
      onRefresh();
      onNavigate('queue');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to queue batch Shorts.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Shorts Factory (Vertical 9:16)</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Produce punchy 1080x1920 vertical Shorts with strong opening hooks and burned-in animated captions.
          </p>
        </div>
        {shortTopics.length >= 2 && (
          <button
            onClick={launchBatchTwoShorts}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50"
          >
            <Smartphone className="h-4 w-4" />
            Queue 2 Vertical Shorts Now
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim()) launchShort(title.trim());
          }}
          className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6 lg:col-span-5"
        >
          <h2 className="font-display text-base font-semibold text-white">Create Custom Short</h2>
          <div>
            <label className="block text-xs font-medium text-zinc-300">Channel</label>
            <select
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
            >
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-300">Short Hook / Title</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. 3 Free AI Websites Every Student Needs"
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-300">Duration</label>
              <select
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value))}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
              >
                <option value={30}>30 seconds</option>
                <option value={45}>45 seconds</option>
                <option value={60}>60 seconds</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Engine Mode</label>
              <select
                value={productionMode}
                onChange={(e) => setProductionMode(e.target.value as 'economy' | 'hybrid' | 'veo')}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
              >
                <option value="economy">Economy Motion</option>
                <option value="hybrid">Hybrid Stock/Image</option>
                <option value="veo">Studio Veo</option>
              </select>
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#3B82F6] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
          >
            <Smartphone className="h-4 w-4" />
            {busy ? 'Queueing...' : 'Produce Vertical Short (1080x1920)'}
          </button>
        </form>

        <div className="rounded-xl border border-white/10 bg-[#111115] p-6 lg:col-span-7">
          <h2 className="font-display text-base font-semibold text-white">
            Ready Short Topics ({shortTopics.length})
          </h2>
          <div className="mt-4 divide-y divide-white/5">
            {shortTopics.length === 0 ? (
              <p className="text-sm text-zinc-400">
                No Short topics in slate yet. Use AI Topic Research to discover Shorts ideas.
              </p>
            ) : (
              shortTopics.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-white">{t.title}</p>
                    <p className="mt-0.5 font-mono text-xs text-zinc-400">
                      {t.category} · Target {t.target_duration_sec}s · {t.status}
                    </p>
                  </div>
                  <button
                    onClick={() => launchShort(t.title, t.id, t.target_duration_sec)}
                    disabled={busy}
                    className="shrink-0 rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
                  >
                    Produce Short
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ThumbnailStudioView({
  channels,
  videos,
}: {
  channels: Channel[];
  videos: VideoRecord[];
}) {
  const [title, setTitle] = useState('How AI Workflow Automation Cuts Weekly Reporting in Half');
  const [channelId, setChannelId] = useState(
    channels.find((c) => c.status === 'active')?.id || channels[0]?.id || 'ch-tech-explained'
  );
  const [isVertical, setIsVertical] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloadingThumb, setDownloadingThumb] = useState<string | null>(null);
  const [thumbError, setThumbError] = useState<string | null>(null);

  async function handleThumbDownload(v: VideoRecord, formatKey: 'thumbnail-png' | 'thumbnail-jpg') {
    setThumbError(null);
    setDownloadingThumb(`${v.id}:${formatKey}`);
    try {
      await downloadPrivateAsset({
        videoId: v.id,
        asset: formatKey,
        title: v.title,
      });
    } catch (err) {
      setThumbError(err instanceof Error ? err.message : 'Thumbnail download failed.');
    } finally {
      setDownloadingThumb(null);
    }
  }

  async function generatePreview(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const ch = channels.find((c) => c.id === channelId);
      const res = await apiFetch<{ dataUrl: string }>('/api/thumbnails/preview', {
        method: 'POST',
        body: JSON.stringify({
          title,
          channelName: ch?.name || 'Tech Explained',
          primaryColor: ch?.primary_color || '#3B82F6',
          isVertical,
        }),
      });
      setPreviewUrl(res.dataUrl);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-white/10 pb-6">
        <h1 className="font-display text-2xl font-bold text-white">AI Thumbnail Studio</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Preview and export high-contrast 1280x720 thumbnails synchronized with channel brand guidelines.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={generatePreview}
          className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6 lg:col-span-5"
        >
          <div>
            <label className="block text-xs font-medium text-zinc-300">Channel Branding</label>
            <select
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none"
            >
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-300">Headline Text</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
            />
          </div>
          <div className="flex items-center gap-3">
            <input
              id="thumb-vert"
              type="checkbox"
              checked={isVertical}
              onChange={(e) => setIsVertical(e.target.checked)}
              className="h-4 w-4 accent-[#3B82F6]"
            />
            <label htmlFor="thumb-vert" className="text-xs font-medium text-zinc-200">
              Vertical Cover (1080x1920) instead of 1280x720
            </label>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#3B82F6] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
          >
            <Image className="h-4 w-4" />
            {loading ? 'Rendering...' : 'Render Thumbnail Preview'}
          </button>
        </form>

        <div className="rounded-xl border border-white/10 bg-[#111115] p-6 lg:col-span-7">
          <h2 className="font-display text-sm font-semibold text-white">Live Canvas Output</h2>
          <div className="mt-4 flex min-h-[260px] items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-[#09090B]">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Rendered thumbnail preview"
                className="max-h-[380px] object-contain"
              />
            ) : (
              <p className="text-xs text-zinc-500">
                Click "Render Thumbnail Preview" to generate a 1280x720 PNG preview.
              </p>
            )}
          </div>
          {previewUrl && (
            <div className="mt-3 flex justify-end">
              <a
                href={previewUrl}
                download="thumbnail-preview.png"
                className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/5"
              >
                Download Preview PNG
              </a>
            </div>
          )}
        </div>
      </div>

      {videos.length > 0 && (
        <div className="rounded-xl border border-white/10 bg-[#111115] p-6">
          <h2 className="font-display text-base font-semibold text-white">
            Production Thumbnail Library ({videos.length})
          </h2>
          {thumbError && (
            <div className="mt-3 rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {thumbError}
            </div>
          )}
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {videos.map((v) => (
              <div key={v.id} className="overflow-hidden rounded-lg border border-white/10 bg-[#09090B]">
                <img
                  src={withPinQuery(`/api/videos/${v.id}/thumbnail?format=jpg`)}
                  alt={v.title}
                  referrerPolicy="no-referrer"
                  className="aspect-video w-full object-cover"
                />
                <div className="flex items-center justify-between gap-2 p-3">
                  <p className="truncate text-xs font-medium text-white">{v.title}</p>
                  <div className="flex shrink-0 gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => handleThumbDownload(v, 'thumbnail-png')}
                      disabled={downloadingThumb !== null}
                      className="text-[#3B82F6] hover:underline disabled:opacity-50"
                    >
                      {downloadingThumb === `${v.id}:thumbnail-png` ? '...' : 'PNG'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleThumbDownload(v, 'thumbnail-jpg')}
                      disabled={downloadingThumb !== null}
                      className="text-[#8B5CF6] hover:underline disabled:opacity-50"
                    >
                      {downloadingThumb === `${v.id}:thumbnail-jpg` ? '...' : 'JPG'}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
