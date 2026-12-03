import * as archiverModule from 'archiver';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import WebSocket from 'ws';
import { db, formatDateInTimezone, STORAGE_PATHS } from '../db.js';
import { buildUploadCompanion, formatUploadChecklistText } from './companion.js';
import {
  buildSynchronizedSubtitles,
  extractMediaSegmentClip,
  generateThumbnails,
  getMediaInfo,
  runFfmpeg,
} from './ffmpeg.js';
import { assertCanProduceFormat } from './limits.js';
import { formatPolicyReportText, runPolicyComplianceAudit } from './policy.js';
import { runQualityControl } from './qc.js';

const ZipArchive = (
  archiverModule as unknown as {
    ZipArchive: new (options?: { zlib?: { level?: number } }) => import('archiver').Archiver;
  }
).ZipArchive;

export interface HighlightSegment {
  id: string;
  label: string;
  startSec: number;
  durationSec: number;
  peakType: 'scene_action' | 'audio_spike' | 'key_moment';
  score: number;
}

export interface HardwareEncoderReport {
  cpuModel: string;
  cpuCores: number;
  totalRamGb: number;
  freeRamGb: number;
  platform: string;
  recommendedProfile: string;
  availableEncoders: {
    nvenc: boolean;
    vaapi: boolean;
    qsv: boolean;
    libx264: boolean;
  };
  captureGuidance: string;
}

export async function probeGamingHardwareAndEncoders(): Promise<HardwareEncoderReport> {
  const cpus = os.cpus();
  const cpuModel = cpus[0]?.model || 'Server CPU';
  const cpuCores = cpus.length || 1;
  const totalRamGb = Number((os.totalmem() / 1024 ** 3).toFixed(1));
  const freeRamGb = Number((os.freemem() / 1024 ** 3).toFixed(1));

  let encodersOut = '';
  try {
    const res = await runFfmpeg(['-hide_banner', '-encoders'], 10000);
    encodersOut = `${res.stdout}\n${res.stderr}`;
  } catch {
    encodersOut = '';
  }

  const nvenc = /\bh264_nvenc\b/.test(encodersOut);
  const vaapi = /\bh264_vaapi\b/.test(encodersOut);
  const qsv = /\bh264_qsv\b/.test(encodersOut);
  const libx264 = /\blibx264\b/.test(encodersOut);

  const recommendedProfile = nvenc
    ? '1080p60 Hardware NVENC (8,000 kbps CBR)'
    : cpuCores >= 4
      ? '1080p60 Software x264 veryfast (6,000 kbps CBR)'
      : '720p30/60 Low-Overhead x264 superfast (4,500 kbps CBR)';

  const captureGuidance =
    'This web/cloud server container processes uploaded gameplay recordings cleanly and connects to a local or LAN OBS Studio instance via WebSocket v5. Direct OS desktop display capture requires running OBS Studio on your gaming PC.';

  return {
    cpuModel,
    cpuCores,
    totalRamGb,
    freeRamGb,
    platform: `${os.platform()} ${os.arch()}`,
    recommendedProfile,
    availableEncoders: { nvenc, vaapi, qsv, libx264 },
    captureGuidance,
  };
}

export async function queryObsWebSocketV5(opts: {
  url: string;
  password?: string;
  command?: 'status' | 'start_record' | 'stop_record' | 'start_stream' | 'stop_stream';
}): Promise<{
  connected: boolean;
  obsVersion?: string;
  webSocketVersion?: string;
  scenes?: string[];
  currentScene?: string;
  commandResult?: string;
  error?: string;
  setupInstructions: string[];
}> {
  const setupInstructions = [
    'Open OBS Studio 28+ on your gaming PC -> Tools -> WebSocket Server Settings.',
    'Enable "Enable WebSocket server" (default port 4455) and set a WebSocket Password.',
    'Enter ws://<your-pc-ip>:4455 (or tunnel URL) and password above, then test connection.',
  ];

  const targetUrl = opts.url.trim();
  let parsedObsUrl: URL;
  try {
    parsedObsUrl = new URL(targetUrl);
  } catch {
    return {
      connected: false,
      error: 'Invalid OBS WebSocket URL format. Example: ws://127.0.0.1:4455',
      setupInstructions,
    };
  }
  if (parsedObsUrl.protocol !== 'ws:' && parsedObsUrl.protocol !== 'wss:') {
    return {
      connected: false,
      error: 'OBS WebSocket URL must use ws:// or wss:// protocol.',
      setupInstructions,
    };
  }
  const hostLower = parsedObsUrl.hostname.toLowerCase();
  if (
    !hostLower ||
    hostLower === '169.254.169.254' ||
    hostLower.startsWith('169.254.') ||
    hostLower === 'metadata.google.internal' ||
    hostLower.endsWith('.internal')
  ) {
    return {
      connected: false,
      error: 'Blocked disallowed OBS WebSocket host.',
      setupInstructions,
    };
  }
  if (parsedObsUrl.port) {
    const portNum = Number(parsedObsUrl.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return {
        connected: false,
        error: 'OBS WebSocket port must be between 1 and 65535.',
        setupInstructions,
      };
    }
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (payload: Awaited<ReturnType<typeof queryObsWebSocketV5>>) => {
      if (settled) return;
      settled = true;
      try {
        ws.close();
      } catch {
        // ignore
      }
      resolve(payload);
    };

    const ws = new WebSocket(targetUrl, { handshakeTimeout: 3500 });
    const timer = setTimeout(() => {
      finish({
        connected: false,
        error: `Timed out connecting to OBS Studio at ${targetUrl}. Verify OBS is open and WebSocket Server is enabled.`,
        setupInstructions,
      });
    }, 4500);

    let step = 0;
    let obsVersion = '';
    let webSocketVersion = '';

    ws.on('error', (err) => {
      clearTimeout(timer);
      finish({
        connected: false,
        error: `OBS Studio unreachable at ${targetUrl}: ${err.message}`,
        setupInstructions,
      });
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          op: number;
          d?: Record<string, unknown>;
        };

        if (msg.op === 0 && msg.d) {
          // Hello -> send Identify (op: 1)
          obsVersion = String(msg.d.obsVersion || '');
          webSocketVersion = String(msg.d.obsWebSocketVersion || '');
          const authObj = msg.d.authentication as { challenge: string; salt: string } | undefined;
          let authentication: string | undefined;
          if (authObj?.challenge && authObj?.salt) {
            if (!opts.password) {
              clearTimeout(timer);
              finish({
                connected: false,
                error: 'OBS requires a WebSocket password.',
                setupInstructions,
              });
              return;
            }
            const secret = crypto
              .createHash('sha256')
              .update(`${opts.password}${authObj.salt}`)
              .digest('base64');
            authentication = crypto
              .createHash('sha256')
              .update(`${secret}${authObj.challenge}`)
              .digest('base64');
          }
          ws.send(
            JSON.stringify({
              op: 1,
              d: { rpcVersion: 1, ...(authentication ? { authentication } : {}) },
            })
          );
        } else if (msg.op === 2) {
          // Identified -> Request SceneList or Action
          step = 1;
          ws.send(
            JSON.stringify({
              op: 6,
              d: { requestType: 'GetSceneList', requestId: 'req-scenes' },
            })
          );
        } else if (msg.op === 7 && msg.d) {
          const reqId = String(msg.d.requestId || '');
          const status = msg.d.requestStatus as { result?: boolean; comment?: string } | undefined;
          if (reqId === 'req-scenes' && step === 1) {
            const data = (msg.d.responseData || {}) as {
              currentProgramSceneName?: string;
              scenes?: Array<{ sceneName: string }>;
            };
            const scenes = (data.scenes || []).map((s) => s.sceneName);
            const currentScene = data.currentProgramSceneName || scenes[0] || '';
            if (!opts.command || opts.command === 'status') {
              clearTimeout(timer);
              finish({
                connected: true,
                obsVersion,
                webSocketVersion,
                scenes,
                currentScene,
                setupInstructions,
              });
              return;
            }
            const mapCmd: Record<string, string> = {
              start_record: 'StartRecord',
              stop_record: 'StopRecord',
              start_stream: 'StartStream',
              stop_stream: 'StopStream',
            };
            step = 2;
            ws.send(
              JSON.stringify({
                op: 6,
                d: { requestType: mapCmd[opts.command], requestId: 'req-cmd' },
              })
            );
          } else if (reqId === 'req-cmd') {
            clearTimeout(timer);
            finish({
              connected: Boolean(status?.result),
              obsVersion,
              webSocketVersion,
              commandResult: status?.result
                ? `Executed ${opts.command} on OBS Studio.`
                : status?.comment || 'OBS rejected command.',
              error: status?.result ? undefined : status?.comment || 'OBS command failed',
              setupInstructions,
            });
          }
        }
      } catch {
        // ignore parse edge cases
      }
    });
  });
}

export async function analyzeGameplayHighlights(opts: {
  filePath: string;
  motionThreshold?: number;
}): Promise<{
  durationSec: number;
  width: number;
  height: number;
  fileSizeBytes: number;
  highlights: HighlightSegment[];
}> {
  const info = await getMediaInfo(opts.filePath);
  const totalDur = Math.max(3, info.durationSec || 10);
  const threshold = Math.min(0.8, Math.max(0.15, opts.motionThreshold || 0.35));

  const cutTimes: number[] = [];
  try {
    const { stderr } = await runFfmpeg(
      ['-i', opts.filePath, '-vf', `select='gt(scene,${threshold})',showinfo`, '-f', 'null', '-'],
      45000
    );
    for (const line of stderr.split('\n')) {
      const m = line.match(/pts_time:([\d.]+)/);
      if (m) {
        const ts = Number(m[1]);
        if (ts > 1.0 && ts < totalDur - 1.5) {
          if (cutTimes.every((prev) => Math.abs(prev - ts) > 4)) {
            cutTimes.push(ts);
          }
        }
      }
    }
  } catch {
    // fallback evenly spaced highlights
  }

  const highlights: HighlightSegment[] = [];
  if (cutTimes.length > 0) {
    cutTimes.slice(0, 5).forEach((ts, idx) => {
      const segDur = Math.min(20, Math.max(3, Math.min(totalDur - Math.max(0, ts - 1.5), 14)));
      highlights.push({
        id: `hl-${idx + 1}`,
        label: `Action Peak #${idx + 1}`,
        startSec: Number(Math.max(0, ts - 1.5).toFixed(2)),
        durationSec: Number(segDur.toFixed(2)),
        peakType: 'scene_action',
        score: Math.max(76, 94 - idx * 4),
      });
    });
  } else {
    const segDur = Math.min(18, Math.max(3, totalDur / 2));
    highlights.push({
      id: 'hl-1',
      label: 'Opening Action Segment',
      startSec: 0,
      durationSec: Number(segDur.toFixed(2)),
      peakType: 'key_moment',
      score: 84,
    });
    if (totalDur > segDur + 2.5) {
      highlights.push({
        id: 'hl-2',
        label: 'Climax Highlight Segment',
        startSec: Number(Math.max(0, totalDur - segDur).toFixed(2)),
        durationSec: Number(segDur.toFixed(2)),
        peakType: 'audio_spike',
        score: 88,
      });
    }
  }

  return {
    durationSec: info.durationSec,
    width: info.width,
    height: info.height,
    fileSizeBytes: info.fileSizeBytes,
    highlights,
  };
}

function createZipPackage(zipPath: string, files: Array<{ src: string; name: string }>): Promise<void> {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(zipPath);
    const archive = new ZipArchive({ zlib: { level: 6 } });
    output.on('close', () => resolve());
    archive.on('error', (err: Error) => reject(err));
    archive.pipe(output);
    for (const f of files) {
      if (fs.existsSync(f.src)) {
        archive.file(f.src, { name: f.name });
      }
    }
    archive.finalize();
  });
}

export async function renderGameplayHighlightToVideo(opts: {
  workspaceId: string;
  recordingId: string;
  channelId: string;
  format: 'short' | 'long';
  highlightIds?: string[];
  title?: string;
}): Promise<{
  videoId: string;
  jobId: string;
  title: string;
  format: 'short' | 'long';
  durationSec: number;
  mp4Path: string;
}> {
  const rec = db
    .prepare('SELECT * FROM gaming_recordings WHERE id = ? AND workspace_id = ?')
    .get(opts.recordingId, opts.workspaceId) as
    | {
        id: string;
        workspace_id: string;
        channel_id: string;
        title: string;
        game_title: string;
        genre: string;
        file_path: string;
        duration_sec: number;
        highlights_json: string;
        produced_video_ids_json: string;
      }
    | undefined;

  if (!rec || !fs.existsSync(rec.file_path)) {
    throw new Error('Gameplay recording file not found in workspace.');
  }

  const channel = db
    .prepare('SELECT * FROM channels WHERE id = ? AND workspace_id = ?')
    .get(opts.channelId, opts.workspaceId) as
    | { id: string; name: string; niche: string; primary_color: string }
    | undefined;
  if (!channel) {
    throw new Error('Target channel not found in workspace.');
  }

  // Enforce strict global Production Limit Controller before producing!
  assertCanProduceFormat(opts.format);

  const allHighlights = JSON.parse(rec.highlights_json || '[]') as HighlightSegment[];
  const selected =
    opts.highlightIds && opts.highlightIds.length
      ? allHighlights.filter((h) => opts.highlightIds!.includes(h.id))
      : allHighlights.slice(0, opts.format === 'short' ? 1 : 3);
  const chosenSegments = selected.length
    ? selected
    : [{ id: 'hl-default', label: 'Gameplay Highlight', startSec: 0, durationSec: Math.min(12, Math.max(3, rec.duration_sec)), peakType: 'key_moment' as const, score: 85 }];

  const isShort = opts.format === 'short';
  const width = isShort ? 1080 : 1920;
  const height = isShort ? 1920 : 1080;
  const aspectRatio = isShort ? '9:16' : '16:9';
  const jobId = `job-game-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const tempDir = path.join(STORAGE_PATHS.clips, `tmp_${jobId}`);
  fs.mkdirSync(tempDir, { recursive: true });

  const renderTitle =
    opts.title?.trim() ||
    `${rec.game_title || rec.title} — ${isShort ? 'Highlight Short' : 'Gameplay Highlight Reel'}`;
  const safeSlug = renderTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);

  const outMp4Path = path.join(STORAGE_PATHS.renders, `${jobId}_${safeSlug || 'gameplay'}.mp4`);
  const segmentPaths: string[] = [];

  try {
    for (let i = 0; i < chosenSegments.length; i++) {
      const seg = chosenSegments[i];
      const segOut = path.join(tempDir, `seg_${i + 1}.mp4`);
      await extractMediaSegmentClip({
        inputPath: rec.file_path,
        startSec: seg.startSec,
        durationSec: seg.durationSec,
        width,
        height,
        cropMode: isShort ? 'center_zoom' : 'cinematic_fit',
        includeAudio: true,
        outPath: segOut,
      });
      segmentPaths.push(segOut);
    }

    if (segmentPaths.length === 1) {
      fs.copyFileSync(segmentPaths[0], outMp4Path);
    } else {
      const concatList = path.join(tempDir, 'concat.txt');
      fs.writeFileSync(
        concatList,
        segmentPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n')
      );
      await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', concatList, '-c', 'copy', '-movflags', '+faststart', outMp4Path]);
    }

    const mp4Info = await getMediaInfo(outMp4Path);
    const srtPath = path.join(STORAGE_PATHS.subtitles, `${jobId}.srt`);
    const vttPath = path.join(STORAGE_PATHS.subtitles, `${jobId}.vtt`);
    const assPath = path.join(STORAGE_PATHS.subtitles, `${jobId}.ass`);
    buildSynchronizedSubtitles({
      scenes: chosenSegments.map((s) => ({
        narrationText: `${rec.game_title || rec.title}: ${s.label}`,
        actualDurationSec: Math.max(2, s.durationSec),
      })),
      srtPath,
      vttPath,
      assPath,
      width,
      height,
    });

    const thumbPngPath = path.join(STORAGE_PATHS.thumbnails, `${jobId}.png`);
    const thumbJpgPath = path.join(STORAGE_PATHS.thumbnails, `${jobId}.jpg`);
    await generateThumbnails({
      title: renderTitle,
      channelName: `${channel.name} · ${rec.genre}`,
      primaryColor: channel.primary_color || '#3B82F6',
      isVertical: isShort,
      outPngPath: thumbPngPath,
      outJpgPath: thumbJpgPath,
      tempDir,
    });

    const scriptTxtPath = path.join(STORAGE_PATHS.packages, `${jobId}_script.txt`);
    const descTxtPath = path.join(STORAGE_PATHS.packages, `${jobId}_description.txt`);
    const metaJsonPath = path.join(STORAGE_PATHS.packages, `${jobId}_metadata.json`);
    const policyReportTxtPath = path.join(STORAGE_PATHS.packages, `${jobId}_policy_report.txt`);
    const checklistTxtPath = path.join(STORAGE_PATHS.packages, `${jobId}_upload_checklist.txt`);
    const zipPath = path.join(STORAGE_PATHS.packages, `${jobId}_package.zip`);

    const summaryText = chosenSegments
      .map((s, idx) => `[Highlight ${idx + 1}] ${s.label} (${s.startSec}s - ${(s.startSec + s.durationSec).toFixed(1)}s)`)
      .join('\n');
    const descriptionText = `${renderTitle}\n\nGame: ${rec.game_title || 'Original Gameplay'}\nGenre: ${rec.genre}\n\nOriginal recorded gameplay highlight reel created in SimeonJr YouTube Factory.\n\n#${rec.genre.toLowerCase()} #gaming ${isShort ? '#shorts' : '#gameplay'}`;
    const metadataObj = {
      suggested_title: renderTitle,
      description: descriptionText,
      keywords: [rec.game_title || 'gameplay', rec.genre, 'highlights'],
      tags: [rec.game_title || 'gaming', rec.genre, isShort ? 'shorts' : 'highlights'],
      hashtags: [`#${rec.genre.toLowerCase()}`, '#gaming', isShort ? '#shorts' : '#gameplay'],
      chapters: [],
    };

    fs.writeFileSync(scriptTxtPath, summaryText, 'utf8');
    fs.writeFileSync(descTxtPath, descriptionText, 'utf8');
    fs.writeFileSync(metaJsonPath, JSON.stringify(metadataObj, null, 2), 'utf8');

    const qcReport = await runQualityControl({
      mp4Path: outMp4Path,
      thumbnailPngPath: thumbPngPath,
      thumbnailJpgPath: thumbJpgPath,
      srtPath,
      expectedWidth: width,
      expectedHeight: height,
      expectedScenes: segmentPaths.length,
      sceneClipPaths: segmentPaths,
    });

    const policyReport = runPolicyComplianceAudit({
      channelId: channel.id,
      channelName: channel.name,
      channelNiche: `${channel.niche} Gaming`,
      scriptId: null,
      title: renderTitle,
      format: opts.format,
      fullText: `${renderTitle}\n${summaryText}\n${descriptionText}\nOriginal player-recorded gameplay footage.`,
      description: descriptionText,
      sceneCount: chosenSegments.length,
      providersUsed: ['user-gameplay-recording'],
      voiceName: 'Original Gameplay Audio',
    });
    fs.writeFileSync(policyReportTxtPath, formatPolicyReportText(renderTitle, policyReport), 'utf8');

    const productionDate = formatDateInTimezone(new Date(), 'Africa/Lagos');
    const companion = buildUploadCompanion({
      title: renderTitle,
      channelName: channel.name,
      channelNiche: `${channel.niche} (${rec.genre})`,
      format: opts.format,
      metadata: metadataObj,
      providersUsed: ['user-gameplay-recording'],
      voiceName: 'Gameplay Audio',
      policyReport,
      productionDate,
    });

    const videoId = `vid-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    fs.writeFileSync(
      checklistTxtPath,
      formatUploadChecklistText({
        dateLabel: productionDate,
        channelName: channel.name,
        items: [{ videoId, title: renderTitle, format: opts.format, durationSec: mp4Info.durationSec, companion }],
      }),
      'utf8'
    );

    await createZipPackage(zipPath, [
      { src: outMp4Path, name: `${safeSlug || 'gameplay'}.mp4` },
      { src: thumbPngPath, name: 'thumbnail.png' },
      { src: thumbJpgPath, name: 'thumbnail.jpg' },
      { src: srtPath, name: 'subtitles.srt' },
      { src: vttPath, name: 'subtitles.vtt' },
      { src: scriptTxtPath, name: 'highlights.txt' },
      { src: descTxtPath, name: 'description.txt' },
      { src: metaJsonPath, name: 'metadata.json' },
      { src: policyReportTxtPath, name: 'policy_report.txt' },
      { src: checklistTxtPath, name: 'upload_checklist.txt' },
    ]);

    db.prepare(`
      INSERT INTO production_jobs (
        id, workspace_id, channel_id, title, format, aspect_ratio, resolution,
        target_duration_sec, production_mode, voice_name, burn_captions,
        status, current_step, progress_pct, total_scenes, completed_scenes,
        estimated_cost_usd, actual_cost_usd, visual_provider_used, started_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'gaming_highlights', 'Gameplay Audio', 0, 'completed', 'completed', 100, ?, ?, 0, 0, 'user-gameplay-recording', datetime('now'), datetime('now'))
    `).run(jobId, opts.workspaceId, channel.id, renderTitle, opts.format, aspectRatio, `${width}x${height}`, Math.round(mp4Info.durationSec), chosenSegments.length, chosenSegments.length);

    db.prepare(`
      INSERT INTO videos (
        id, workspace_id, job_id, channel_id, title, format, aspect_ratio, resolution,
        duration_sec, file_size_bytes, mp4_path, thumbnail_png_path, thumbnail_jpg_path,
        subtitle_srt_path, subtitle_vtt_path, script_txt_path, metadata_json_path,
        description_txt_path, package_zip_path, visual_provider, voice_name,
        metadata_json, qc_passed, qc_report_json, policy_status, policy_report_json,
        policy_report_txt_path, production_date, companion_json,
        actual_cost_usd, production_month, preserved, licensing_summary_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user-gameplay-recording', 'Gameplay Audio', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1, ?)
    `).run(
      videoId,
      opts.workspaceId,
      jobId,
      channel.id,
      renderTitle,
      opts.format,
      aspectRatio,
      `${mp4Info.width}x${mp4Info.height}`,
      mp4Info.durationSec,
      mp4Info.fileSizeBytes,
      outMp4Path,
      thumbPngPath,
      thumbJpgPath,
      srtPath,
      vttPath,
      scriptTxtPath,
      metaJsonPath,
      descTxtPath,
      zipPath,
      JSON.stringify(metadataObj),
      qcReport.passed ? 1 : 0,
      JSON.stringify(qcReport),
      policyReport.status,
      JSON.stringify(policyReport),
      policyReportTxtPath,
      productionDate,
      JSON.stringify(companion),
      productionDate.slice(0, 7),
      JSON.stringify({
        assets: [
          {
            provider: 'user_gameplay',
            licenseName: 'Original User-Recorded Gameplay Footage',
            commercialUsePermitted: true,
            attributionRequired: false,
          },
        ],
      })
    );

    const existingProduced = JSON.parse(rec.produced_video_ids_json || '[]') as string[];
    existingProduced.push(videoId);
    db.prepare(`UPDATE gaming_recordings SET status = 'rendered', produced_video_ids_json = ? WHERE id = ?`).run(
      JSON.stringify(existingProduced),
      rec.id
    );

    return {
      videoId,
      jobId,
      title: renderTitle,
      format: opts.format,
      durationSec: mp4Info.durationSec,
      mp4Path: outMp4Path,
    };
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup issues
    }
  }
}
