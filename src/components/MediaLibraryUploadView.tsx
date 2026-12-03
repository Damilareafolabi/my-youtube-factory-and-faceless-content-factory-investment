import {
  AlertTriangle,
  Clapperboard,
  Film,
  Image as ImageIcon,
  Music,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch, formatBytes, formatDuration, uploadFormData, withPinQuery } from '../lib/api';
import { Channel, MediaAsset, NavSection, PixabaySearchResult } from '../types';

export function MediaLibraryUploadView({
  channels,
  onRefresh,
  onNavigate,
}: {
  channels: Channel[];
  onRefresh: () => void;
  onNavigate: (section: NavSection) => void;
}) {
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  // Upload Form State
  const [file, setFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [licenseStatus, setLicenseStatus] = useState<
    'commercial_verified' | 'attribution_required' | 'personal_only' | 'restricted'
  >('commercial_verified');
  const [licenseName, setLicenseName] = useState('Original Creator / Licensed Footage');
  const [attributionText, setAttributionText] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [uploading, setUploading] = useState(false);

  // Pixabay Search State
  const [pxQuery, setPxQuery] = useState('business technology workflow');
  const [pxKind, setPxKind] = useState<'all' | 'video' | 'image' | 'illustration'>('all');
  const [pxSearching, setPxSearching] = useState(false);
  const [pxConfigured, setPxConfigured] = useState<boolean | null>(null);
  const [pxNote, setPxNote] = useState('');
  const [pxResults, setPxResults] = useState<PixabaySearchResult[]>([]);
  const [importingId, setImportingId] = useState<string | null>(null);

  // Source-to-Video Converter State
  const [selectedSourceId, setSelectedSourceId] = useState('');
  const [targetChannelId, setTargetChannelId] = useState(channels[0]?.id || 'ch-tech-explained');
  const [outputTitle, setOutputTitle] = useState('');
  const [outputFormat, setOutputFormat] = useState<'short' | 'long'>('short');
  const [outputDuration, setOutputDuration] = useState(45);
  const [processMode, setProcessMode] = useState<'direct_edit' | 'ai_narrated'>('direct_edit');
  const [processingSource, setProcessingSource] = useState(false);

  useEffect(() => {
    if (channels.length > 0 && !targetChannelId) {
      setTargetChannelId(channels[0].id);
    }
  }, [channels, targetChannelId]);

  const loadAssets = useCallback(async () => {
    try {
      const list = await apiFetch<MediaAsset[]>('/api/media');
      setAssets(list);
      const firstVideo = list.find((a) => a.kind === 'video');
      if (firstVideo && !selectedSourceId) {
        setSelectedSourceId(firstVideo.id);
      }
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load media assets.',
      });
    } finally {
      setLoading(false);
    }
  }, [selectedSourceId]);

  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setNotice({ type: 'warn', text: 'Select a video, image, or audio file first.' });
      return;
    }
    setUploading(true);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (uploadTitle.trim()) fd.append('title', uploadTitle.trim());
      fd.append('licenseStatus', licenseStatus);
      fd.append('licenseName', licenseName);
      if (attributionText.trim()) fd.append('attributionText', attributionText.trim());
      if (tagsText.trim()) fd.append('tags', tagsText.trim());

      const created = await uploadFormData<MediaAsset>('/api/media/upload', fd);
      setFile(null);
      setUploadTitle('');
      setAttributionText('');
      setTagsText('');
      if (created.kind === 'video') setSelectedSourceId(created.id);
      setNotice({
        type: 'ok',
        text: `Uploaded "${created.title}" (${created.kind}, ${formatBytes(created.file_size_bytes)}).`,
      });
      await loadAssets();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Upload failed.',
      });
    } finally {
      setUploading(false);
    }
  }

  async function handlePixabaySearch(e: React.FormEvent) {
    e.preventDefault();
    setPxSearching(true);
    setNotice(null);
    try {
      const resp = await apiFetch<{
        configured: boolean;
        results: PixabaySearchResult[];
        note: string;
      }>('/api/media/pixabay-search', {
        method: 'POST',
        body: JSON.stringify({ query: pxQuery, kind: pxKind, perPage: 8 }),
      });
      setPxConfigured(resp.configured);
      setPxNote(resp.note);
      setPxResults(resp.results);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Pixabay search failed.',
      });
    } finally {
      setPxSearching(false);
    }
  }

  async function handleImportPixabay(item: PixabaySearchResult) {
    setImportingId(item.id);
    setNotice(null);
    try {
      const saved = await apiFetch<MediaAsset>('/api/media/pixabay-import', {
        method: 'POST',
        body: JSON.stringify({ item, channelId: targetChannelId || undefined }),
      });
      setNotice({
        type: 'ok',
        text: `Imported Pixabay ${item.kind} "${saved.title}" into workspace library.`,
      });
      await loadAssets();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Import failed.',
      });
    } finally {
      setImportingId(null);
    }
  }

  async function handleSourceToVideo(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSourceId) {
      setNotice({ type: 'warn', text: 'Select a commercially cleared source video first.' });
      return;
    }
    setProcessingSource(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ mode: string; video?: { title: string }; job?: { title: string } }>(
        '/api/media/source-to-video',
        {
          method: 'POST',
          body: JSON.stringify({
            mediaAssetId: selectedSourceId,
            channelId: targetChannelId,
            title: outputTitle.trim() || undefined,
            format: outputFormat,
            targetDurationSec: Number(outputDuration),
            mode: processMode,
          }),
        }
      );
      setNotice({
        type: 'ok',
        text:
          res.mode === 'direct_edit'
            ? `Processed "${res.video?.title || 'Source Video'}" with subtitles, thumbnails, QC & ZIP straight into Download Centre.`
            : `Queued AI-narrated job "${res.job?.title || 'Source Video'}" using your uploaded footage.`,
      });
      setOutputTitle('');
      onRefresh();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Source-video processing failed.',
      });
    } finally {
      setProcessingSource(false);
    }
  }

  async function handleDeleteAsset(id: string) {
    await apiFetch(`/api/media/${id}`, { method: 'DELETE' });
    if (selectedSourceId === id) setSelectedSourceId('');
    await loadAssets();
  }

  const videoAssets = assets.filter((a) => a.kind === 'video');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <p className="font-mono text-xs text-[#93C5FD]">
            MULTI-SOURCE MEDIA ENGINE · PIXABAY · PEXELS OPTIONAL · USER UPLOADS · AI VISUALS
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">
            Media Library & Source-Video Pipeline
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Upload your own clips, images, or audio with commercial licensing metadata, import optional stock from Pixabay, or convert any source MP4 straight into a ready-to-upload YouTube package.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('downloads')}
          className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-white/15 bg-[#111115] px-4 py-2 text-xs font-semibold text-white hover:bg-white/5"
        >
          Open Download Centre
        </button>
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

      {/* Row 1: Upload Personal Media + Source-to-Video Converter */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleUpload}
          className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6"
        >
          <div className="flex items-center gap-2 border-b border-white/10 pb-3">
            <Upload className="h-4 w-4 text-[#3B82F6]" />
            <h2 className="font-display text-base font-semibold text-white">
              Upload Footage, Images or Audio
            </h2>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300">
              Media File (MP4/MOV/PNG/JPG/WAV/MP3, max 512MB)
            </label>
            <input
              type="file"
              accept="video/*,image/*,audio/*"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-zinc-300 file:mr-3 file:rounded file:border-0 file:bg-[#3B82F6] file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-300">Asset Title</label>
              <input
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="e.g. Product Demo Screen Capture"
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Licensing Status</label>
              <select
                value={licenseStatus}
                onChange={(e) =>
                  setLicenseStatus(
                    e.target.value as
                      | 'commercial_verified'
                      | 'attribution_required'
                      | 'personal_only'
                      | 'restricted'
                  )
                }
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none"
              >
                <option value="commercial_verified">Commercial Use Verified</option>
                <option value="attribution_required">Commercial With Attribution (CC-BY)</option>
                <option value="personal_only">Personal Use Only (Blocked from Monetisation)</option>
                <option value="restricted">Restricted / Unlicensed (Blocked)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-300">License Name</label>
              <input
                value={licenseName}
                onChange={(e) => setLicenseName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">
                Attribution / Credit (if required)
              </label>
              <input
                value={attributionText}
                onChange={(e) => setAttributionText(e.target.value)}
                placeholder="e.g. Footage by Studio X (CC-BY 4.0)"
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300">Tags (comma-separated)</label>
            <input
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="saas, tutorial, screen-recording"
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={uploading || !file}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            {uploading ? 'Uploading & Probing...' : 'Upload to Workspace Library'}
          </button>
        </form>

        {/* Source Video to Finished Download Package */}
        <form
          onSubmit={handleSourceToVideo}
          className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6"
        >
          <div className="flex items-center gap-2 border-b border-white/10 pb-3">
            <Clapperboard className="h-4 w-4 text-[#8B5CF6]" />
            <h2 className="font-display text-base font-semibold text-white">
              Source Video to Download Centre Package
            </h2>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300">Source Video Asset</label>
            <select
              value={selectedSourceId}
              onChange={(e) => setSelectedSourceId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none"
            >
              <option value="">Select uploaded or imported video...</option>
              {videoAssets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title} ({formatDuration(a.duration_sec)} · {a.license_status})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-300">Target Channel</label>
              <select
                value={targetChannelId}
                onChange={(e) => setTargetChannelId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none"
              >
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Output Format</label>
              <select
                value={outputFormat}
                onChange={(e) => {
                  const fmt = e.target.value as 'short' | 'long';
                  setOutputFormat(fmt);
                  setOutputDuration(fmt === 'short' ? 45 : 120);
                }}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none"
              >
                <option value="short">Vertical Short (9:16 · 1080×1920)</option>
                <option value="long">Long-Form (16:9 · 1920×1080)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-300">Production Mode</label>
              <select
                value={processMode}
                onChange={(e) => setProcessMode(e.target.value as 'direct_edit' | 'ai_narrated')}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none"
              >
                <option value="direct_edit">Direct FFmpeg Edit + Subs + Thumbnails (Zero AI Quota)</option>
                <option value="ai_narrated">AI Script + Voiceover Over Source Clips</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Target Duration (sec)</label>
              <input
                type="number"
                min={5}
                max={900}
                value={outputDuration}
                onChange={(e) => setOutputDuration(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-xs text-white outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300">Package Title (optional)</label>
            <input
              value={outputTitle}
              onChange={(e) => setOutputTitle(e.target.value)}
              placeholder="Leave blank to derive from source asset name"
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={processingSource || !selectedSourceId}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50"
          >
            <Clapperboard className="h-3.5 w-3.5" />
            {processingSource ? 'Rendering & Packaging...' : 'Process & Send to Download Centre'}
          </button>
        </form>
      </div>

      {/* Pixabay Multi-Source Stock Search */}
      <div className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Pixabay Stock Discovery (Optional Provider)
            </h2>
            <p className="text-xs text-zinc-400">
              Works without Pexels. Search Pixabay royalty-free video, photos, and illustrations or rely on AI visuals and your own uploads.
            </p>
          </div>
        </div>

        <form onSubmit={handlePixabaySearch} className="flex flex-wrap items-center gap-3">
          <input
            value={pxQuery}
            onChange={(e) => setPxQuery(e.target.value)}
            placeholder="Search stock keywords..."
            className="min-w-[220px] flex-1 rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none focus:border-[#3B82F6]"
          />
          <select
            value={pxKind}
            onChange={(e) =>
              setPxKind(e.target.value as 'all' | 'video' | 'image' | 'illustration')
            }
            className="rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white outline-none"
          >
            <option value="all">Videos + Photos + Illustrations</option>
            <option value="video">Videos Only</option>
            <option value="image">Photos Only</option>
            <option value="illustration">Illustrations Only</option>
          </select>
          <button
            type="submit"
            disabled={pxSearching}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
          >
            <Search className="h-3.5 w-3.5" />
            {pxSearching ? 'Searching...' : 'Search Pixabay'}
          </button>
        </form>

        {pxConfigured === false && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <span>{pxNote}</span>
          </div>
        )}

        {pxResults.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {pxResults.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-lg border border-white/10 bg-[#09090B] p-3"
              >
                <div>
                  {item.kind === 'video' ? (
                    <div className="flex h-28 items-center justify-center rounded bg-black font-mono text-[11px] text-zinc-400">
                      VIDEO · {item.durationSec}s · {item.width}×{item.height}
                    </div>
                  ) : (
                    <img
                      src={item.previewUrl}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="h-28 w-full rounded object-cover"
                    />
                  )}
                  <p className="mt-2 truncate text-xs font-medium text-white">{item.title}</p>
                  <p className="font-mono text-[10px] text-zinc-400">
                    {item.kind.toUpperCase()} · {item.licenseName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleImportPixabay(item)}
                  disabled={importingId === item.id}
                  className="mt-3 w-full rounded bg-white/10 py-1.5 text-xs font-semibold text-white hover:bg-[#3B82F6] disabled:opacity-50"
                >
                  {importingId === item.id ? 'Importing...' : 'Import to Workspace'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Workspace Media Inventory */}
      <div className="space-y-3 rounded-xl border border-white/10 bg-[#111115] p-6">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <h2 className="font-display text-base font-semibold text-white">
            Workspace Media Library ({assets.length})
          </h2>
        </div>

        {loading ? (
          <p className="text-xs text-zinc-400">Loading workspace media...</p>
        ) : assets.length === 0 ? (
          <p className="text-xs text-zinc-400">
            No user-uploaded or imported assets yet. Upload MP4 footage, images, or audio above.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {assets.map((asset) => (
              <div
                key={asset.id}
                className="flex items-start justify-between gap-4 rounded-lg border border-white/10 bg-[#09090B] p-4"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded border border-white/10 bg-black">
                    {asset.kind === 'image' ? (
                      <img
                        src={withPinQuery(`/api/media/${asset.id}/asset`)}
                        alt={asset.title}
                        className="h-full w-full object-cover"
                      />
                    ) : asset.kind === 'video' ? (
                      <Film className="h-5 w-5 text-[#3B82F6]" />
                    ) : asset.kind === 'audio' ? (
                      <Music className="h-5 w-5 text-[#8B5CF6]" />
                    ) : (
                      <ImageIcon className="h-5 w-5 text-zinc-400" />
                    )}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <p className="truncate font-display text-sm font-semibold text-white">
                      {asset.title}
                    </p>
                    <p className="font-mono text-[11px] text-zinc-400 tabular-nums">
                      {asset.kind.toUpperCase()} · {asset.source_provider} ·{' '}
                      {formatBytes(asset.file_size_bytes)}
                      {asset.duration_sec > 0 ? ` · ${formatDuration(asset.duration_sec)}` : ''}
                      {asset.width > 0 ? ` · ${asset.width}×${asset.height}` : ''}
                    </p>
                    <p
                      className={`font-mono text-[11px] ${
                        asset.monetisation_cleared === 1 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      License: {asset.license_name} (
                      {asset.monetisation_cleared === 1
                        ? 'Cleared for Monetisation'
                        : 'Blocked — Non-Commercial'}
                      )
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {asset.kind === 'video' && asset.monetisation_cleared === 1 && (
                    <button
                      type="button"
                      onClick={() => setSelectedSourceId(asset.id)}
                      className="rounded border border-[#3B82F6]/40 px-2.5 py-1 text-[11px] font-medium text-[#93C5FD] hover:bg-[#3B82F6]/15"
                    >
                      Use Source
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeleteAsset(asset.id)}
                    className="rounded border border-white/10 p-1.5 text-zinc-400 hover:border-red-500/40 hover:text-red-400"
                    title="Delete media asset"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
