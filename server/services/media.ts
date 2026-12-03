import fs from 'fs';
import path from 'path';
import { db, logCost, STORAGE_PATHS } from '../db.js';
import {
  extractMediaSegmentClip,
  fitVideoClipToDuration,
  getMediaInfo,
  renderImageMotionClip,
} from './ffmpeg.js';
import {
  ChannelRecord,
  fetchPexelsStockClip,
  generateSceneImageAI,
  generateVeoVideoClip,
  ProviderUnavailableError,
} from './gemini.js';
import { QuotaPausedError, recordProviderUsageEvent } from './quota.js';
import { renderCreativeSceneArt } from './visual-director.js';
import { detectNicheBucket } from './youtube-intelligence.js';

export interface MediaAssetRecord {
  id: string;
  workspace_id: string;
  channel_id: string | null;
  kind: 'video' | 'image' | 'audio';
  title: string;
  file_path: string;
  mime_type: string;
  file_size_bytes: number;
  duration_sec: number;
  width: number;
  height: number;
  source_provider: string;
  source_url: string;
  license_name: string;
  license_status: 'commercial_verified' | 'attribution_required' | 'personal_only' | 'restricted';
  attribution_text: string;
  commercial_use_permitted: number;
  attribution_required: number;
  monetisation_cleared: number;
  tags_json: string;
  created_at: string;
}

export interface PixabaySearchResult {
  id: string;
  kind: 'video' | 'image' | 'illustration';
  title: string;
  previewUrl: string;
  downloadUrl: string;
  pageUrl: string;
  width: number;
  height: number;
  durationSec: number;
  tags: string[];
  licenseName: string;
  author: string;
}

export async function searchPixabayMedia(opts: {
  query: string;
  kind?: 'video' | 'image' | 'illustration' | 'all';
  perPage?: number;
}): Promise<{
  configured: boolean;
  results: PixabaySearchResult[];
  note: string;
}> {
  const apiKey = process.env.PIXABAY_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      results: [],
      note: 'PIXABAY_API_KEY is optional and not configured in environment secrets. User uploads, AI visuals, and local FFmpeg motion graphics remain active.',
    };
  }

  const query = opts.query.trim() || 'business technology office';
  const perPage = Math.min(20, Math.max(3, opts.perPage || 8));
  const kind = opts.kind || 'all';
  const results: PixabaySearchResult[] = [];

  if (kind === 'video' || kind === 'all') {
    const url = `https://pixabay.com/api/videos/?key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(query)}&per_page=${perPage}&safesearch=true`;
    const resp = await fetch(url);
    recordProviderUsageEvent({
      providerId: 'pq-pixabay',
      provider: 'pixabay-stock',
      model: 'pixabay-api',
      operation: 'pixabay_video_search',
      requestsDelta: 1,
      status: resp.ok ? 'ok' : resp.status === 429 ? 'rate_limited' : 'failed',
      httpStatus: resp.status,
    });
    if (resp.ok) {
      const data = (await resp.json()) as {
        hits?: Array<{
          id: number;
          pageURL: string;
          tags: string;
          duration: number;
          user: string;
          videos?: {
            medium?: { url: string; width: number; height: number };
            large?: { url: string; width: number; height: number };
            tiny?: { url: string; width: number; height: number };
          };
        }>;
      };
      for (const hit of data.hits || []) {
        const chosen = hit.videos?.large || hit.videos?.medium || hit.videos?.tiny;
        if (!chosen?.url) continue;
        results.push({
          id: `px-vid-${hit.id}`,
          kind: 'video',
          title: hit.tags || `Pixabay Video #${hit.id}`,
          previewUrl: hit.videos?.tiny?.url || chosen.url,
          downloadUrl: chosen.url,
          pageUrl: hit.pageURL,
          width: chosen.width || 1280,
          height: chosen.height || 720,
          durationSec: hit.duration || 10,
          tags: (hit.tags || '').split(',').map((t) => t.trim()).filter(Boolean),
          licenseName: 'Pixabay Content License (Commercial Use Permitted)',
          author: hit.user || 'Pixabay Contributor',
        });
      }
    }
  }

  if (kind === 'image' || kind === 'illustration' || kind === 'all') {
    const imgType = kind === 'illustration' ? 'illustration' : 'photo';
    const url = `https://pixabay.com/api/?key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(query)}&image_type=${imgType}&per_page=${perPage}&safesearch=true`;
    const resp = await fetch(url);
    recordProviderUsageEvent({
      providerId: 'pq-pixabay',
      provider: 'pixabay-stock',
      model: 'pixabay-api',
      operation: `pixabay_${imgType}_search`,
      requestsDelta: 1,
      status: resp.ok ? 'ok' : resp.status === 429 ? 'rate_limited' : 'failed',
      httpStatus: resp.status,
    });
    if (resp.ok) {
      const data = (await resp.json()) as {
        hits?: Array<{
          id: number;
          pageURL: string;
          tags: string;
          previewURL: string;
          largeImageURL: string;
          imageWidth: number;
          imageHeight: number;
          user: string;
        }>;
      };
      for (const hit of data.hits || []) {
        if (!hit.largeImageURL) continue;
        results.push({
          id: `px-img-${hit.id}`,
          kind: imgType === 'illustration' ? 'illustration' : 'image',
          title: hit.tags || `Pixabay Image #${hit.id}`,
          previewUrl: hit.previewURL || hit.largeImageURL,
          downloadUrl: hit.largeImageURL,
          pageUrl: hit.pageURL,
          width: hit.imageWidth || 1280,
          height: hit.imageHeight || 720,
          durationSec: 0,
          tags: (hit.tags || '').split(',').map((t) => t.trim()).filter(Boolean),
          licenseName: 'Pixabay Content License (Commercial Use Permitted)',
          author: hit.user || 'Pixabay Contributor',
        });
      }
    }
  }

  return {
    configured: true,
    results,
    note: results.length
      ? `Found ${results.length} Pixabay asset(s) cleared under the Pixabay Content License.`
      : 'No matching Pixabay stock results for that query.',
  };
}

export async function downloadPixabayAssetToFile(opts: {
  downloadUrl: string;
  outPath: string;
}): Promise<void> {
  const resp = await fetch(opts.downloadUrl);
  if (!resp.ok) {
    throw new Error(`Pixabay download failed (${resp.status})`);
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  fs.writeFileSync(opts.outPath, buf);
}

export async function importPixabayAsset(opts: {
  workspaceId: string;
  channelId?: string | null;
  item: PixabaySearchResult;
}): Promise<MediaAssetRecord> {
  const isVideo = opts.item.kind === 'video';
  const ext = isVideo ? '.mp4' : '.jpg';
  const id = `med-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const destDir = path.join(STORAGE_PATHS.uploads, opts.workspaceId);
  fs.mkdirSync(destDir, { recursive: true });
  const destPath = path.join(destDir, `${id}${ext}`);

  await downloadPixabayAssetToFile({
    downloadUrl: opts.item.downloadUrl,
    outPath: destPath,
  });

  let info = {
    durationSec: opts.item.durationSec || 0,
    width: opts.item.width || 1280,
    height: opts.item.height || 720,
    fileSizeBytes: fs.statSync(destPath).size,
  };
  try {
    const probed = await getMediaInfo(destPath);
    info = {
      durationSec: probed.durationSec || info.durationSec,
      width: probed.width || info.width,
      height: probed.height || info.height,
      fileSizeBytes: probed.fileSizeBytes || info.fileSizeBytes,
    };
  } catch {
    // keep API metadata fallback
  }

  db.prepare(`
    INSERT INTO media_assets (
      id, workspace_id, channel_id, kind, title, file_path, mime_type,
      file_size_bytes, duration_sec, width, height, source_provider, source_url,
      license_name, license_status, attribution_text, commercial_use_permitted,
      attribution_required, monetisation_cleared, tags_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pixabay', ?, ?, 'commercial_verified', ?, 1, 0, 1, ?)
  `).run(
    id,
    opts.workspaceId,
    opts.channelId || null,
    isVideo ? 'video' : 'image',
    opts.item.title,
    destPath,
    isVideo ? 'video/mp4' : 'image/jpeg',
    info.fileSizeBytes,
    info.durationSec,
    info.width,
    info.height,
    opts.item.pageUrl,
    opts.item.licenseName,
    `Credit: ${opts.item.author} via Pixabay`,
    JSON.stringify(opts.item.tags || [])
  );

  return db.prepare('SELECT * FROM media_assets WHERE id = ?').get(id) as MediaAssetRecord;
}

export async function registerUploadedMediaAsset(opts: {
  workspaceId: string;
  channelId?: string | null;
  tempFilePath: string;
  originalName: string;
  mimeType: string;
  title?: string;
  sourceProvider?: string;
  sourceUrl?: string;
  licenseName?: string;
  licenseStatus?: 'commercial_verified' | 'attribution_required' | 'personal_only' | 'restricted';
  attributionText?: string;
  commercialUsePermitted?: boolean;
  attributionRequired?: boolean;
  tags?: string[];
}): Promise<MediaAssetRecord> {
  const id = `med-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const destDir = path.join(STORAGE_PATHS.uploads, opts.workspaceId);
  fs.mkdirSync(destDir, { recursive: true });
  const ext = path.extname(opts.originalName || '') || (opts.mimeType.startsWith('audio/') ? '.mp3' : opts.mimeType.startsWith('image/') ? '.png' : '.mp4');
  const destPath = path.join(destDir, `${id}${ext.toLowerCase()}`);

  fs.renameSync(opts.tempFilePath, destPath);

  const kind: 'video' | 'image' | 'audio' = opts.mimeType.startsWith('audio/')
    ? 'audio'
    : opts.mimeType.startsWith('image/')
      ? 'image'
      : 'video';

  let durationSec = 0;
  let width = 0;
  let height = 0;
  let fileSizeBytes = fs.statSync(destPath).size;

  try {
    const probed = await getMediaInfo(destPath);
    durationSec = probed.durationSec;
    width = probed.width;
    height = probed.height;
    fileSizeBytes = probed.fileSizeBytes;
  } catch {
    // valid fallback for plain image files
  }

  const licenseStatus = opts.licenseStatus || 'commercial_verified';
  const commercialUse =
    typeof opts.commercialUsePermitted === 'boolean'
      ? opts.commercialUsePermitted && licenseStatus !== 'personal_only' && licenseStatus !== 'restricted'
      : licenseStatus === 'commercial_verified' || licenseStatus === 'attribution_required';
  const attributionReq =
    typeof opts.attributionRequired === 'boolean'
      ? opts.attributionRequired
      : licenseStatus === 'attribution_required';
  const monetisationCleared = commercialUse && licenseStatus !== 'restricted' ? 1 : 0;

  db.prepare(`
    INSERT INTO media_assets (
      id, workspace_id, channel_id, kind, title, file_path, mime_type,
      file_size_bytes, duration_sec, width, height, source_provider, source_url,
      license_name, license_status, attribution_text, commercial_use_permitted,
      attribution_required, monetisation_cleared, tags_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    opts.workspaceId,
    opts.channelId || null,
    kind,
    (opts.title || opts.originalName || 'Uploaded Media').trim(),
    destPath,
    opts.mimeType || 'video/mp4',
    fileSizeBytes,
    durationSec,
    width,
    height,
    opts.sourceProvider || 'user_upload',
    opts.sourceUrl || '',
    opts.licenseName || 'Creator Owned / Authorized Commercial License',
    licenseStatus,
    opts.attributionText || '',
    commercialUse ? 1 : 0,
    attributionReq ? 1 : 0,
    monetisationCleared,
    JSON.stringify(opts.tags || [])
  );

  return db.prepare('SELECT * FROM media_assets WHERE id = ?').get(id) as MediaAssetRecord;
}

export interface SceneVisualSelection {
  rendered: boolean;
  usedProvider: string;
  usedType: string;
  assetId?: string;
  licenseName: string;
  sourceUrl?: string;
  attributionText?: string;
  commercialUsePermitted: boolean;
  attributionRequired: boolean;
  generatedImagePath?: string;
}

export async function selectBestSceneVisual(opts: {
  jobId: string;
  workspaceId: string;
  channel: ChannelRecord;
  effectiveMode: string;
  format: 'long' | 'short';
  aspectRatio: '16:9' | '9:16';
  width: number;
  height: number;
  sceneNumber: number;
  totalScenes: number;
  sceneDurationSec: number;
  visualDescription: string;
  visualPrompt: string;
  visualLayout?: string;
  visualTheme?: string;
  sceneBadge?: string;
  diagramPoints?: string[];
  sourceMedia?: MediaAssetRecord;
  usedAssetUrls: Set<string>;
  jobTempDir: string;
  jobImgDir: string;
  outClipPath: string;
  onLog: (msg: string) => void;
}): Promise<SceneVisualSelection> {
  const bucket = detectNicheBucket(opts.channel.niche, opts.channel.niche_style);
  const isAnimationOrFolktale =
    bucket === 'folktale' ||
    bucket === 'animation' ||
    opts.visualDescription.toLowerCase().includes('cartoon') ||
    opts.visualDescription.toLowerCase().includes('animated');

  const styleDirective =
    bucket === 'folktale'
      ? 'Rich vibrant 3D-inspired storybook illustration, golden lantern and warm savanna twilight lighting, expressive characters, lush colorful environment, zero black backgrounds, zero text overlay'
      : bucket === 'animation'
        ? 'Vibrant Kurzgesagt-meets-Pixar crisp stylized vector/cartoon animation frame, saturated jewel tones, luminous gradients, dynamic staging, zero black backgrounds, zero text overlay'
        : bucket === 'finance'
          ? 'Bright crisp daylight editorial business & finance photography/illustration, clean modern colors, clear visual depth, zero dark moody black backgrounds'
          : bucket === 'science'
            ? 'Luminous vivid scientific & cosmic illustration lighting, clean clarity, rich emerald/cobalt/gold color contrasts, zero black voids'
            : 'Bright, crisp modern technology & workspace visual, natural daylight accents, vivid vibrant contrast, zero dark moody black backgrounds';

  const isStructuredDiagramScene =
    !isAnimationOrFolktale &&
    ['workflow_diagram', 'split_comparison', 'stat_callout', 'timeline_step', 'checklist_card'].includes(
      opts.visualLayout || ''
    ) &&
    opts.sceneNumber % 2 === 0;

  // 0. Source Video Mode: user supplied a source video to re-edit / narrate / clip across scenes
  if (opts.sourceMedia && opts.sourceMedia.kind === 'video' && fs.existsSync(opts.sourceMedia.file_path)) {
    const sourceDur = Math.max(2, opts.sourceMedia.duration_sec || 10);
    const sliceSpan = sourceDur / Math.max(1, opts.totalScenes);
    const startSec = Math.max(0, Math.min(sourceDur - 1.5, (opts.sceneNumber - 1) * sliceSpan));
    await extractMediaSegmentClip({
      inputPath: opts.sourceMedia.file_path,
      startSec,
      durationSec: opts.sceneDurationSec,
      width: opts.width,
      height: opts.height,
      cropMode: opts.format === 'short' ? 'center_zoom' : 'cinematic_fit',
      includeAudio: false,
      outPath: opts.outClipPath,
    });
    return {
      rendered: true,
      usedProvider: `source-video:${opts.sourceMedia.source_provider}`,
      usedType: 'source_video',
      assetId: opts.sourceMedia.id,
      licenseName: opts.sourceMedia.license_name,
      sourceUrl: opts.sourceMedia.source_url,
      attributionText: opts.sourceMedia.attribution_text,
      commercialUsePermitted: opts.sourceMedia.commercial_use_permitted === 1,
      attributionRequired: opts.sourceMedia.attribution_required === 1,
    };
  }

  // 0B. Deliberate Visual Pattern Interrupt: render custom structured vector diagram / split comparison cards on alternating analytical scenes
  if (isStructuredDiagramScene && opts.effectiveMode !== 'veo') {
    const diagramPng = path.join(opts.jobImgDir, `scene_diagram_${opts.sceneNumber}.png`);
    const headline =
      opts.visualDescription.split('.')[0]?.trim() || opts.channel.name;
    renderCreativeSceneArt({
      outPngPath: diagramPng,
      width: opts.width,
      height: opts.height,
      channelName: opts.channel.name,
      niche: opts.channel.niche,
      nicheStyle: opts.channel.niche_style,
      sceneNumber: opts.sceneNumber,
      totalScenes: opts.totalScenes,
      headline,
      description: opts.visualDescription,
      visualPrompt: opts.visualPrompt,
      visualLayout: opts.visualLayout,
      visualTheme: opts.visualTheme,
      sceneBadge: opts.sceneBadge,
      diagramPoints: opts.diagramPoints,
      accentColor: opts.channel.primary_color || '#3985FF',
    });
    await renderImageMotionClip({
      imagePath: diagramPng,
      durationSec: opts.sceneDurationSec,
      width: opts.width,
      height: opts.height,
      sceneNumber: opts.sceneNumber,
      outPath: opts.outClipPath,
    });
    return {
      rendered: true,
      usedProvider: 'creative-visual-director',
      usedType: opts.visualLayout || 'diagram_motion',
      licenseName: '100% Original Vector Infographic & Motion Direction',
      commercialUsePermitted: true,
      attributionRequired: false,
      generatedImagePath: diagramPng,
    };
  }

  // 1. Google Veo / Omni Flash when explicitly in 'veo' mode
  if (opts.effectiveMode === 'veo') {
    const rawVeoPath = path.join(opts.jobTempDir, `veo_raw_${opts.sceneNumber}.mp4`);
    try {
      await generateVeoVideoClip({
        prompt: `${opts.visualPrompt || opts.visualDescription}. ${styleDirective}`,
        aspectRatio: opts.aspectRatio,
        durationSec: Math.min(15, Math.max(4, Math.round(opts.sceneDurationSec))),
        outMp4Path: rawVeoPath,
        jobId: opts.jobId,
        channelId: opts.channel.id,
      });
      await fitVideoClipToDuration({
        inputPath: rawVeoPath,
        durationSec: opts.sceneDurationSec,
        width: opts.width,
        height: opts.height,
        outPath: opts.outClipPath,
      });
      return {
        rendered: true,
        usedProvider: 'google-veo-omni',
        usedType: 'veo_video',
        licenseName: 'Original AI Generated Visual',
        commercialUsePermitted: true,
        attributionRequired: false,
      };
    } catch (err) {
      if (err instanceof ProviderUnavailableError || err instanceof QuotaPausedError) {
        opts.onLog(`Scene ${opts.sceneNumber}: Veo unavailable (${err.message.slice(0, 90)}). Routing to multi-source engine.`);
      } else {
        throw err;
      }
    }
  }

  // 2. Animation / Folktale scenes prioritize Gemini AI Illustration + Ken Burns motion first when in hybrid/veo mode
  if (isAnimationOrFolktale && (opts.effectiveMode === 'hybrid' || opts.effectiveMode === 'veo')) {
    const imgPath = path.join(opts.jobImgDir, `scene_${opts.sceneNumber}.png`);
    try {
      await generateSceneImageAI({
        prompt: `${opts.visualPrompt || opts.visualDescription}`,
        styleDirective,
        aspectRatio: opts.aspectRatio,
        outImagePath: imgPath,
        jobId: opts.jobId,
        channelId: opts.channel.id,
      });
      await renderImageMotionClip({
        imagePath: imgPath,
        durationSec: opts.sceneDurationSec,
        width: opts.width,
        height: opts.height,
        sceneNumber: opts.sceneNumber,
        outPath: opts.outClipPath,
      });
      return {
        rendered: true,
        usedProvider: 'gemini-image-motion',
        usedType: 'animated_illustration',
        licenseName: 'Original AI Illustrated Scene',
        commercialUsePermitted: true,
        attributionRequired: false,
        generatedImagePath: imgPath,
      };
    } catch {
      // Fall through seamlessly to rich Creative Storybook Visual Director
    }
  }

  // 3. Check User-Uploaded Workspace Media Library (monetisation_cleared = 1, matching channel or workspace)
  const uploadedCandidates = db
    .prepare(
      `SELECT * FROM media_assets
       WHERE workspace_id = ? AND monetisation_cleared = 1 AND commercial_use_permitted = 1
       AND kind IN ('video', 'image')
       ORDER BY created_at DESC LIMIT 20`
    )
    .all(opts.workspaceId) as MediaAssetRecord[];

  const keywords = `${opts.visualDescription} ${opts.channel.niche}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4);

  const matchingUpload = uploadedCandidates.find((asset) => {
    if (!fs.existsSync(asset.file_path)) return false;
    if (opts.usedAssetUrls.has(asset.id)) return false;
    const hay = `${asset.title} ${asset.tags_json}`.toLowerCase();
    return keywords.some((kw) => hay.includes(kw));
  });

  if (matchingUpload) {
    opts.usedAssetUrls.add(matchingUpload.id);
    if (matchingUpload.kind === 'video') {
      await fitVideoClipToDuration({
        inputPath: matchingUpload.file_path,
        durationSec: opts.sceneDurationSec,
        width: opts.width,
        height: opts.height,
        outPath: opts.outClipPath,
      });
    } else {
      await renderImageMotionClip({
        imagePath: matchingUpload.file_path,
        durationSec: opts.sceneDurationSec,
        width: opts.width,
        height: opts.height,
        sceneNumber: opts.sceneNumber,
        outPath: opts.outClipPath,
      });
    }
    return {
      rendered: true,
      usedProvider: `user-upload:${matchingUpload.source_provider}`,
      usedType: matchingUpload.kind === 'video' ? 'user_video' : 'user_image',
      assetId: matchingUpload.id,
      licenseName: matchingUpload.license_name,
      sourceUrl: matchingUpload.source_url,
      attributionText: matchingUpload.attribution_text,
      commercialUsePermitted: matchingUpload.commercial_use_permitted === 1,
      attributionRequired: matchingUpload.attribution_required === 1,
    };
  }

  // 4. Pixabay Optional Stock Video & Image Search (No hard dependency)
  if ((opts.effectiveMode === 'hybrid' || opts.effectiveMode === 'veo') && process.env.PIXABAY_API_KEY?.trim()) {
    try {
      const q = opts.visualDescription.split(' ').slice(0, 4).join(' ') || opts.channel.niche;
      const search = await searchPixabayMedia({
        query: q,
        kind: isAnimationOrFolktale ? 'illustration' : 'video',
        perPage: 6,
      });
      const hit = search.results.find((r) => !opts.usedAssetUrls.has(r.pageUrl));
      if (hit) {
        opts.usedAssetUrls.add(hit.pageUrl);
        if (hit.kind === 'video') {
          const rawPath = path.join(opts.jobTempDir, `pixabay_${opts.sceneNumber}.mp4`);
          await downloadPixabayAssetToFile({ downloadUrl: hit.downloadUrl, outPath: rawPath });
          await fitVideoClipToDuration({
            inputPath: rawPath,
            durationSec: opts.sceneDurationSec,
            width: opts.width,
            height: opts.height,
            outPath: opts.outClipPath,
          });
        } else {
          const rawImg = path.join(opts.jobImgDir, `pixabay_${opts.sceneNumber}.jpg`);
          await downloadPixabayAssetToFile({ downloadUrl: hit.downloadUrl, outPath: rawImg });
          await renderImageMotionClip({
            imagePath: rawImg,
            durationSec: opts.sceneDurationSec,
            width: opts.width,
            height: opts.height,
            sceneNumber: opts.sceneNumber,
            outPath: opts.outClipPath,
          });
        }
        logCost({
          jobId: opts.jobId,
          channelId: opts.channel.id,
          provider: 'pixabay-stock',
          model: 'pixabay-api',
          operation: 'scene_stock_media',
          units: 1,
          unitType: 'asset',
          costUsd: 0,
        });
        return {
          rendered: true,
          usedProvider: 'pixabay-stock',
          usedType: hit.kind === 'video' ? 'stock_video' : 'stock_image',
          licenseName: hit.licenseName,
          sourceUrl: hit.pageUrl,
          attributionText: `Media by ${hit.author} on Pixabay`,
          commercialUsePermitted: true,
          attributionRequired: false,
        };
      }
    } catch {
      // fall through cleanly
    }
  }

  // 5. Optional Pexels Stock Video (strictly optional, never required)
  if ((opts.effectiveMode === 'hybrid' || opts.effectiveMode === 'veo') && process.env.PEXELS_API_KEY?.trim()) {
    const stockRaw = path.join(opts.jobTempDir, `pexels_${opts.sceneNumber}.mp4`);
    try {
      await fetchPexelsStockClip({
        query: opts.visualDescription.split(' ').slice(0, 5).join(' ') || opts.channel.niche,
        orientation: opts.format === 'short' ? 'portrait' : 'landscape',
        outMp4Path: stockRaw,
        jobId: opts.jobId,
        channelId: opts.channel.id,
      });
      await fitVideoClipToDuration({
        inputPath: stockRaw,
        durationSec: opts.sceneDurationSec,
        width: opts.width,
        height: opts.height,
        outPath: opts.outClipPath,
      });
      return {
        rendered: true,
        usedProvider: 'pexels-stock',
        usedType: 'stock_video',
        licenseName: 'Pexels Free Commercial License',
        commercialUsePermitted: true,
        attributionRequired: false,
      };
    } catch {
      // fall through cleanly
    }
  }

  // 6. Gemini Image Generation (non-animation hybrid fallback with niche-aware bright style)
  if (!isAnimationOrFolktale && (opts.effectiveMode === 'hybrid' || opts.effectiveMode === 'veo')) {
    const imgPath = path.join(opts.jobImgDir, `scene_${opts.sceneNumber}.png`);
    try {
      await generateSceneImageAI({
        prompt: opts.visualPrompt || opts.visualDescription,
        styleDirective,
        aspectRatio: opts.aspectRatio,
        outImagePath: imgPath,
        jobId: opts.jobId,
        channelId: opts.channel.id,
      });
      await renderImageMotionClip({
        imagePath: imgPath,
        durationSec: opts.sceneDurationSec,
        width: opts.width,
        height: opts.height,
        sceneNumber: opts.sceneNumber,
        outPath: opts.outClipPath,
      });
      return {
        rendered: true,
        usedProvider: 'gemini-image-motion',
        usedType: 'image_motion',
        licenseName: 'Original AI Generated Visual',
        commercialUsePermitted: true,
        attributionRequired: false,
        generatedImagePath: imgPath,
      };
    } catch {
      // fall through cleanly to Creative Visual Director Motion Graphics
    }
  }

  return {
    rendered: false,
    usedProvider: 'ffmpeg-motion-graphics',
    usedType: 'motion_graphics',
    licenseName: '100% Original Procedural FFmpeg Motion Graphics',
    commercialUsePermitted: true,
    attributionRequired: false,
  };
}
