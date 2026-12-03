import {
  CheckSquare,
  Cpu,
  Gamepad2,
  Radio,
  RefreshCw,
  Scissors,
  Square,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch, formatBytes, formatDuration, uploadFormData } from '../lib/api';
import {
  Channel,
  GamingHardwareReport,
  GamingHighlight,
  GamingProfile,
  GamingRecording,
  LiveStreamRecord,
  NavSection,
} from '../types';

export function GamingStudioView({
  channels,
  onRefresh,
  onNavigate,
}: {
  channels: Channel[];
  onRefresh: () => void;
  onNavigate: (section: NavSection) => void;
}) {
  const [hardware, setHardware] = useState<GamingHardwareReport | null>(null);
  const [profiles, setProfiles] = useState<GamingProfile[]>([]);
  const [recordings, setRecordings] = useState<GamingRecording[]>([]);
  const [streams, setStreams] = useState<LiveStreamRecord[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  // OBS Studio WebSocket v5 State
  const [obsUrl, setObsUrl] = useState('ws://127.0.0.1:4455');
  const [obsPassword, setObsPassword] = useState('');
  const [obsQuerying, setObsQuerying] = useState(false);
  const [obsStatus, setObsStatus] = useState<{
    connected: boolean;
    obsVersion?: string;
    scenes?: string[];
    currentScene?: string;
    commandResult?: string;
    error?: string;
    setupInstructions?: string[];
  } | null>(null);

  // Gameplay Upload Form State
  const [file, setFile] = useState<File | null>(null);
  const [recTitle, setRecTitle] = useState('');
  const [gameTitle, setGameTitle] = useState('');
  const [genre, setGenre] = useState('Action');
  const [channelId, setChannelId] = useState(channels[0]?.id || 'ch-tech-explained');
  const [uploadingRec, setUploadingRec] = useState(false);

  // Highlight selection & Render state
  const [selectedHighlights, setSelectedHighlights] = useState<Record<string, string[]>>({});
  const [renderingId, setRenderingId] = useState<string | null>(null);

  // Live Stream Staging Form
  const [streamTitle, setStreamTitle] = useState('');
  const [streamDesc, setStreamDesc] = useState('');
  const [streamScene, setStreamScene] = useState('Main Gameplay');
  const [streamPrivacy, setStreamPrivacy] = useState('unlisted');
  const [creatingStream, setCreatingStream] = useState(false);

  useEffect(() => {
    if (channels.length > 0 && !channelId) {
      setChannelId(channels[0].id);
    }
  }, [channels, channelId]);

  const loadAllGaming = useCallback(async () => {
    try {
      const [hw, prof, recs, strm] = await Promise.all([
        apiFetch<GamingHardwareReport>('/api/gaming/hardware'),
        apiFetch<GamingProfile[]>('/api/gaming/profiles'),
        apiFetch<GamingRecording[]>('/api/gaming/recordings'),
        apiFetch<LiveStreamRecord[]>('/api/gaming/streams'),
      ]);
      setHardware(hw);
      setProfiles(prof);
      if (prof.length > 0 && !selectedProfileId) {
        setSelectedProfileId(prof[0].id);
        setGenre(prof[0].genre);
      }
      setRecordings(recs);
      setStreams(strm);

      const defaults: Record<string, string[]> = {};
      for (const r of recs) {
        try {
          const parsed = JSON.parse(r.highlights_json || '[]') as GamingHighlight[];
          defaults[r.id] = parsed.slice(0, 2).map((h) => h.id);
        } catch {
          defaults[r.id] = [];
        }
      }
      setSelectedHighlights((prev) => ({ ...defaults, ...prev }));
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load Gaming Studio data.',
      });
    }
  }, [selectedProfileId]);

  useEffect(() => {
    loadAllGaming();
  }, [loadAllGaming]);

  async function handleObsCommand(
    command: 'status' | 'start_record' | 'stop_record' | 'start_stream' | 'stop_stream'
  ) {
    setObsQuerying(true);
    try {
      const res = await apiFetch<{
        connected: boolean;
        obsVersion?: string;
        scenes?: string[];
        currentScene?: string;
        commandResult?: string;
        error?: string;
        setupInstructions: string[];
      }>('/api/gaming/obs/query', {
        method: 'POST',
        body: JSON.stringify({ url: obsUrl, password: obsPassword || undefined, command }),
      });
      setObsStatus(res);
    } catch (err) {
      setObsStatus({
        connected: false,
        error: err instanceof Error ? err.message : 'OBS query failed.',
      });
    } finally {
      setObsQuerying(false);
    }
  }

  async function handleUploadRecording(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setNotice({ type: 'warn', text: 'Select a gameplay MP4 capture file first.' });
      return;
    }
    setUploadingRec(true);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (recTitle.trim()) fd.append('title', recTitle.trim());
      if (gameTitle.trim()) fd.append('gameTitle', gameTitle.trim());
      fd.append('genre', genre);
      fd.append('channelId', channelId);
      if (selectedProfileId) fd.append('profileId', selectedProfileId);

      const created = await uploadFormData<GamingRecording>('/api/gaming/recordings/upload', fd);
      setFile(null);
      setRecTitle('');
      setNotice({
        type: 'ok',
        text: `Analyzed gameplay capture "${created.title}" (${formatDuration(created.duration_sec)}) and extracted highlight peaks.`,
      });
      await loadAllGaming();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gameplay upload failed.',
      });
    } finally {
      setUploadingRec(false);
    }
  }

  function toggleHighlight(recId: string, hid: string) {
    setSelectedHighlights((prev) => {
      const curr = prev[recId] || [];
      return {
        ...prev,
        [recId]: curr.includes(hid) ? curr.filter((x) => x !== hid) : [...curr, hid],
      };
    });
  }

  async function handleRenderHighlight(rec: GamingRecording, format: 'short' | 'long') {
    setRenderingId(`${rec.id}:${format}`);
    setNotice(null);
    try {
      const chosen = selectedHighlights[rec.id] || [];
      const res = await apiFetch<{ videoId: string; video?: { title: string } }>(
        `/api/gaming/recordings/${rec.id}/render`,
        {
          method: 'POST',
          body: JSON.stringify({
            format,
            highlightIds: chosen,
            channelId: rec.channel_id || channelId,
            title: `${rec.title} — ${format === 'short' ? 'Highlight Short' : 'Gameplay Reel'}`,
          }),
        }
      );
      setNotice({
        type: 'ok',
        text: `Rendered "${res.video?.title || rec.title}" with QC + Policy + ZIP straight into Download Centre.`,
      });
      onRefresh();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Highlight render failed.',
      });
    } finally {
      setRenderingId(null);
    }
  }

  async function handleCreateStream(e: React.FormEvent) {
    e.preventDefault();
    if (!streamTitle.trim()) return;
    setCreatingStream(true);
    setNotice(null);
    try {
      await apiFetch('/api/gaming/streams', {
        method: 'POST',
        body: JSON.stringify({
          channelId,
          title: streamTitle.trim(),
          description: streamDesc.trim(),
          gameTitle: gameTitle.trim() || genre,
          genre,
          privacyStatus: streamPrivacy,
          obsScene: streamScene,
        }),
      });
      setStreamTitle('');
      setStreamDesc('');
      setNotice({
        type: 'ok',
        text: 'Live broadcast staged in draft mode. Explicit Publish + Go Live approvals remain required.',
      });
      await loadAllGaming();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to stage stream.',
      });
    } finally {
      setCreatingStream(false);
    }
  }

  async function handleToggleStreamApproval(
    s: LiveStreamRecord,
    field: 'approvedToPublish' | 'approvedToGoLive' | 'rtmpConfigured',
    val: boolean
  ) {
    await apiFetch(`/api/gaming/streams/${s.id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ [field]: val }),
    });
    await loadAllGaming();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <p className="font-mono text-xs text-[#93C5FD]">
            GAMING & LIVE STUDIO · FFmpeg HIGHLIGHT RENDERER · OBS WEBSOCKET v5
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">
            Gaming Capture, Highlights & Live Stream Staging
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Detect real hardware encoders, connect to local/LAN OBS Studio via WebSocket v5, extract highlight peaks from gameplay MP4 captures straight to Download Centre, and gate live broadcasts safely.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('downloads')}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-white/15 bg-[#111115] px-4 py-2 text-xs font-semibold text-white hover:bg-white/5"
          >
            Download Centre
          </button>
          <button
            type="button"
            onClick={loadAllGaming}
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

      {/* Row 1: Hardware Probe & OBS Studio WebSocket v5 */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6">
          <div className="flex items-center gap-2 border-b border-white/10 pb-3">
            <Cpu className="h-4 w-4 text-[#3B82F6]" />
            <h2 className="font-display text-base font-semibold text-white">
              Server Hardware & FFmpeg Encoder Capabilities
            </h2>
          </div>

          {hardware ? (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-white/10 bg-[#09090B] p-3">
                  <p className="font-mono text-[10px] text-zinc-400">CPU & CORES</p>
                  <p className="mt-1 font-mono font-semibold text-white">
                    {hardware.cpuCores} Cores · {hardware.platform}
                  </p>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#09090B] p-3">
                  <p className="font-mono text-[10px] text-zinc-400">MEMORY</p>
                  <p className="mt-1 font-mono font-semibold text-white">
                    {hardware.freeRamGb} GB free / {hardware.totalRamGb} GB
                  </p>
                </div>
              </div>
              <p className="font-mono text-[11px] text-[#93C5FD]">
                Recommended Profile: {hardware.recommendedProfile}
              </p>
              <div className="flex flex-wrap gap-3 font-mono text-[11px]">
                <span className={hardware.availableEncoders.libx264 ? 'text-emerald-400' : 'text-zinc-500'}>
                  x264: {hardware.availableEncoders.libx264 ? 'READY' : 'UNAVAILABLE'}
                </span>
                <span aria-hidden="true">·</span>
                <span className={hardware.availableEncoders.nvenc ? 'text-emerald-400' : 'text-zinc-500'}>
                  NVENC: {hardware.availableEncoders.nvenc ? 'READY' : 'NONE'}
                </span>
                <span aria-hidden="true">·</span>
                <span className={hardware.availableEncoders.vaapi ? 'text-emerald-400' : 'text-zinc-500'}>
                  VAAPI: {hardware.availableEncoders.vaapi ? 'READY' : 'NONE'}
                </span>
                <span aria-hidden="true">·</span>
                <span className={hardware.availableEncoders.qsv ? 'text-emerald-400' : 'text-zinc-500'}>
                  QuickSync: {hardware.availableEncoders.qsv ? 'READY' : 'NONE'}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400">{hardware.captureGuidance}</p>
            </div>
          ) : (
            <p className="text-xs text-zinc-400">Probing FFmpeg encoders...</p>
          )}
        </div>

        {/* OBS Studio WebSocket v5 Connector */}
        <div className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              {obsStatus?.connected ? (
                <Wifi className="h-4 w-4 text-emerald-400" />
              ) : (
                <WifiOff className="h-4 w-4 text-zinc-400" />
              )}
              <h2 className="font-display text-base font-semibold text-white">
                OBS Studio Remote Control (WebSocket v5)
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] text-zinc-400">WebSocket URL</label>
              <input
                value={obsUrl}
                onChange={(e) => setObsUrl(e.target.value)}
                placeholder="ws://127.0.0.1:4455"
                className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-3 py-1.5 font-mono text-xs text-white outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400">WebSocket Password</label>
              <input
                type="password"
                value={obsPassword}
                onChange={(e) => setObsPassword(e.target.value)}
                placeholder="OBS Server Password"
                className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-3 py-1.5 font-mono text-xs text-white outline-none focus:border-[#3B82F6]"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleObsCommand('status')}
              disabled={obsQuerying}
              className="rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
            >
              {obsQuerying ? 'Connecting...' : 'Query OBS Status'}
            </button>
            <button
              type="button"
              onClick={() => handleObsCommand('start_record')}
              disabled={obsQuerying}
              className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/5"
            >
              Start Recording
            </button>
            <button
              type="button"
              onClick={() => handleObsCommand('stop_record')}
              disabled={obsQuerying}
              className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/5"
            >
              Stop Recording
            </button>
          </div>

          {obsStatus && (
            <div
              className={`space-y-1.5 rounded-lg border p-3 text-xs ${
                obsStatus.connected
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
              }`}
            >
              {obsStatus.connected ? (
                <>
                  <p className="font-mono font-semibold">
                    Connected to OBS {obsStatus.obsVersion} · Scene: {obsStatus.currentScene}
                  </p>
                  {obsStatus.commandResult && <p>{obsStatus.commandResult}</p>}
                  {obsStatus.scenes && (
                    <p className="font-mono text-[11px]">Scenes: {obsStatus.scenes.join(', ')}</p>
                  )}
                </>
              ) : (
                <>
                  <p className="font-semibold text-amber-300">OBS Offline / Unreachable</p>
                  <p>{obsStatus.error}</p>
                  {obsStatus.setupInstructions && (
                    <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-amber-100/85">
                      {obsStatus.setupInstructions.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 7 Game Genre Presets */}
      <div className="space-y-3 rounded-xl border border-white/10 bg-[#111115] p-6">
        <div className="flex items-center gap-2 border-b border-white/10 pb-3">
          <Gamepad2 className="h-4 w-4 text-[#8B5CF6]" />
          <h2 className="font-display text-base font-semibold text-white">
            Game Genre Capture & Editing Presets ({profiles.length})
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {profiles.map((p) => {
            const active = selectedProfileId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedProfileId(p.id);
                  setGenre(p.genre);
                  setStreamScene(p.obs_scene_template);
                }}
                className={`rounded-lg border p-3.5 text-left transition-colors ${
                  active
                    ? 'border-[#3B82F6] bg-[#3B82F6]/15'
                    : 'border-white/10 bg-[#09090B] hover:border-white/25'
                }`}
              >
                <p className="font-mono text-[10px] uppercase text-[#93C5FD]">{p.genre}</p>
                <p className="mt-0.5 font-display text-xs font-semibold text-white">{p.name}</p>
                <p className="mt-1 font-mono text-[11px] text-zinc-400 tabular-nums">
                  {p.recommended_fps}fps · {p.recommended_bitrate_kbps} kbps
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Gameplay Upload & Highlight Extraction */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <form
          onSubmit={handleUploadRecording}
          className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6"
        >
          <div className="flex items-center gap-2 border-b border-white/10 pb-3">
            <Upload className="h-4 w-4 text-[#3B82F6]" />
            <h2 className="font-display text-base font-semibold text-white">
              Upload Gameplay Capture
            </h2>
          </div>

          <div>
            <label className="block text-[11px] text-zinc-400">Gameplay Video (MP4/MOV/MKV)</label>
            <input
              type="file"
              accept="video/*"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-2.5 py-2 text-xs text-zinc-300 file:mr-2 file:rounded file:border-0 file:bg-[#3B82F6] file:px-2.5 file:py-1 file:text-xs file:text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] text-zinc-400">Recording Title</label>
            <input
              value={recTitle}
              onChange={(e) => setRecTitle(e.target.value)}
              placeholder="e.g. Ranked Clutch Round 12"
              className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-zinc-400">Game Title</label>
              <input
                value={gameTitle}
                onChange={(e) => setGameTitle(e.target.value)}
                placeholder="e.g. Valorant"
                className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-3 py-1.5 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400">Target Channel</label>
              <select
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
                className="mt-1 w-full rounded border border-white/10 bg-[#09090B] px-2.5 py-1.5 text-xs text-white"
              >
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={uploadingRec || !file}
            className="w-full rounded-lg bg-[#3B82F6] py-2 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
          >
            {uploadingRec ? 'Analyzing Highlights...' : 'Upload & Detect Highlights'}
          </button>
        </form>

        {/* Recordings List + Highlight Cutter */}
        <div className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6 lg:col-span-2">
          <div className="flex items-center gap-2 border-b border-white/10 pb-3">
            <Scissors className="h-4 w-4 text-[#8B5CF6]" />
            <h2 className="font-display text-base font-semibold text-white">
              Analyzed Gameplay Captures & Highlight Renderer ({recordings.length})
            </h2>
          </div>

          {recordings.length === 0 ? (
            <p className="text-xs text-zinc-400">
              No gameplay recordings uploaded yet. Upload an MP4 capture to detect scene peaks and render Shorts or 16:9 highlight reels into Download Centre.
            </p>
          ) : (
            <div className="space-y-4">
              {recordings.map((rec) => {
                let highlights: GamingHighlight[] = [];
                try {
                  highlights = JSON.parse(rec.highlights_json || '[]') as GamingHighlight[];
                } catch {
                  highlights = [];
                }
                const picked = selectedHighlights[rec.id] || [];

                return (
                  <div
                    key={rec.id}
                    className="space-y-3 rounded-lg border border-white/10 bg-[#09090B] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-display text-sm font-semibold text-white">{rec.title}</p>
                        <p className="font-mono text-[11px] text-zinc-400 tabular-nums">
                          {rec.game_title} · {rec.genre} · {rec.width}×{rec.height} ·{' '}
                          {formatDuration(rec.duration_sec)} · {formatBytes(rec.file_size_bytes)}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleRenderHighlight(rec, 'short')}
                          disabled={renderingId !== null}
                          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
                        >
                          <Scissors className="h-3.5 w-3.5" />
                          {renderingId === `${rec.id}:short` ? 'Rendering...' : 'Render Short (9:16)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRenderHighlight(rec, 'long')}
                          disabled={renderingId !== null}
                          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#8B5CF6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50"
                        >
                          <Scissors className="h-3.5 w-3.5" />
                          {renderingId === `${rec.id}:long` ? 'Rendering...' : 'Render Reel (16:9)'}
                        </button>
                      </div>
                    </div>

                    {highlights.length > 0 && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {highlights.map((h) => {
                          const checked = picked.includes(h.id);
                          return (
                            <button
                              key={h.id}
                              type="button"
                              onClick={() => toggleHighlight(rec.id, h.id)}
                              className="flex items-center gap-2 rounded border border-white/10 bg-[#111115] px-3 py-2 text-left text-xs hover:border-white/25"
                            >
                              {checked ? (
                                <CheckSquare className="h-3.5 w-3.5 shrink-0 text-[#3B82F6]" />
                              ) : (
                                <Square className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-medium text-zinc-200">{h.label}</p>
                                <p className="font-mono text-[10px] text-zinc-400 tabular-nums">
                                  @{h.startSec.toFixed(1)}s ({h.durationSec}s) · Score {h.score}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Live Stream Staging & Mandatory Approval Gates */}
      <div className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6">
        <div className="flex items-center gap-2 border-b border-white/10 pb-3">
          <Radio className="h-4 w-4 text-red-400" />
          <h2 className="font-display text-base font-semibold text-white">
            Live Stream Staging & Mandatory Human Approval Gates
          </h2>
        </div>

        <form onSubmit={handleCreateStream} className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <input
            value={streamTitle}
            onChange={(e) => setStreamTitle(e.target.value)}
            placeholder="Stream Broadcast Title"
            className="rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none md:col-span-2"
          />
          <select
            value={streamPrivacy}
            onChange={(e) => setStreamPrivacy(e.target.value)}
            className="rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none"
          >
            <option value="unlisted">Unlisted Draft</option>
            <option value="private">Private Test</option>
            <option value="public">Public Broadcast</option>
          </select>
          <button
            type="submit"
            disabled={creatingStream || !streamTitle.trim()}
            className="rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
          >
            {creatingStream ? 'Staging...' : 'Stage Live Broadcast'}
          </button>
        </form>

        {streams.length > 0 && (
          <div className="space-y-3 pt-2">
            {streams.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-white/10 bg-[#09090B] p-4 text-xs"
              >
                <div>
                  <p className="font-mono text-[11px] text-zinc-400">
                    STATUS: <span className="text-white">{s.stream_status.toUpperCase()}</span> ·{' '}
                    {s.privacy_status.toUpperCase()} · OBS Scene: {s.obs_scene}
                  </p>
                  <p className="mt-0.5 font-display text-sm font-semibold text-white">{s.title}</p>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-1.5 text-zinc-300">
                    <input
                      type="checkbox"
                      checked={s.rtmp_configured === 1}
                      onChange={(e) =>
                        handleToggleStreamApproval(s, 'rtmpConfigured', e.target.checked)
                      }
                      className="accent-[#3B82F6]"
                    />
                    RTMP Stream Key Verified
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-zinc-300">
                    <input
                      type="checkbox"
                      checked={s.approved_to_publish === 1}
                      onChange={(e) =>
                        handleToggleStreamApproval(s, 'approvedToPublish', e.target.checked)
                      }
                      className="accent-[#3B82F6]"
                    />
                    Approved to Publish
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-zinc-300">
                    <input
                      type="checkbox"
                      checked={s.approved_to_go_live === 1}
                      onChange={(e) =>
                        handleToggleStreamApproval(s, 'approvedToGoLive', e.target.checked)
                      }
                      className="accent-emerald-500"
                    />
                    Approved to Go Live
                  </label>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
