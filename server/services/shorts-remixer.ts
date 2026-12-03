import { ThinkingLevel, Type } from '@google/genai';
import * as archiverModule from 'archiver';
import fs from 'fs';
import path from 'path';
import { db, formatDateInTimezone, STORAGE_PATHS } from '../db.js';
import { buildUploadCompanion, formatUploadChecklistText } from './companion.js';
import { areTitlesDuplicateOrTooSimilar, getWorkspaceExistingTitles } from './dedup.js';
import {
  convertAudioToMp3,
  generateThumbnails,
  getMediaInfo,
  runFfmpeg,
} from './ffmpeg.js';
import { getGeminiClient } from './gemini.js';
import { scoreScriptRetention } from './growth.js';
import { formatPolicyReportText, runPolicyComplianceAudit } from './policy.js';
import { runQualityControl } from './qc.js';
import {
  assertProviderQuotaAvailable,
  parseRetryAfterToIso,
  QuotaPausedError,
  recordProviderUsageEvent,
} from './quota.js';

const ZipArchive = (
  archiverModule as unknown as {
    ZipArchive: new (options?: { zlib?: { level?: number } }) => import('archiver').Archiver;
  }
).ZipArchive;

const FONT_BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';

export interface SrtCue {
  index: number;
  startSec: number;
  endSec: number;
  text: string;
}

export interface RemixSourceCandidate {
  id: string;
  channel_id: string;
  channel_name: string;
  channel_niche: string;
  title: string;
  format: 'long' | 'short';
  resolution: string;
  duration_sec: number;
  file_size_bytes: number;
  download_count: number;
  used_status: number;
  youtube_video_id: string | null;
  hasTranscript: boolean;
  retentionAuditScore: number | null;
  performanceScore: number;
  signalBadges: string[];
  created_at: string;
}

export interface ShortsRemixVariationPlan {
  variationIndex: number;
  variationTitle: string;
  hookBanner: string;
  angleStyle: string;
  startSec: number;
  endSec: number;
  playbackSpeed: number;
  estimatedDurationSec: number;
  retentionScore: number;
  whyItRetains: string;
  description: string;
  tags: string[];
}

export interface ShortsRemixAnalysisResult {
  sourceVideo: RemixSourceCandidate;
  realDurationSec: number;
  transcriptCueCount: number;
  sourceSummary: string;
  modelUsed: string;
  variations: ShortsRemixVariationPlan[];
}

export interface GeneratedShortVariationResult {
  variationIndex: number;
  videoId: string;
  jobId: string;
  title: string;
  hookBanner: string;
  angleStyle: string;
  durationSec: number;
  resolution: string;
  fileSizeBytes: number;
  retentionScore: number;
  qcPassed: boolean;
  policyStatus: string;
}

function escapeDrawtextPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

function wrapBannerText(text: string, maxCharsPerLine = 26, maxLines = 2): string {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length <= maxCharsPerLine) {
      current = (current + ' ' + word).trim();
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.join('\n');
}

function sanitizeSlug(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

function parseSrtTimestamp(raw: string): number {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!m) return 0;
  const h = Number(m[1]);
  const min = Number(m[2]);
  const s = Number(m[3]);
  const ms = Number(m[4].padEnd(3, '0'));
  return h * 3600 + min * 60 + s + ms / 1000;
}

function formatSrtTime(sec: number): string {
  const msTotal = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(msTotal / 3600000);
  const m = Math.floor((msTotal % 3600000) / 60000);
  const s = Math.floor((msTotal % 60000) / 1000);
  const ms = msTotal % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function formatAssTime(sec: number): string {
  const csTotal = Math.max(0, Math.round(sec * 100));
  const h = Math.floor(csTotal / 360000);
  const m = Math.floor((csTotal % 360000) / 6000);
  const s = Math.floor((csTotal % 6000) / 100);
  const cs = csTotal % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function parseSrtCues(srtPath: string | null | undefined): SrtCue[] {
  if (!srtPath || !fs.existsSync(srtPath)) return [];
  const raw = fs.readFileSync(srtPath, 'utf8').replace(/\r\n/g, '\n');
  const blocks = raw.split(/\n{2,}/);
  const cues: SrtCue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) continue;
    const timingLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingLineIdx < 0) continue;
    const [startRaw, endRaw] = lines[timingLineIdx].split('-->').map((s) => s.trim());
    const text = lines.slice(timingLineIdx + 1).join(' ').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const startSec = parseSrtTimestamp(startRaw);
    const endSec = Math.max(startSec + 0.3, parseSrtTimestamp(endRaw));
    cues.push({
      index: cues.length + 1,
      startSec,
      endSec,
      text,
    });
  }
  return cues;
}

function buildRemixedSubtitles(opts: {
  sourceCues: SrtCue[];
  startSec: number;
  endSec: number;
  playbackSpeed: number;
  fallbackText: string;
  srtPath: string;
  vttPath: string;
  assPath: string;
}): { cueTexts: string[]; outputDurationSec: number } {
  const clipDur = Math.max(3, opts.endSec - opts.startSec);
  const speed = Math.min(1.2, Math.max(0.95, opts.playbackSpeed || 1));
  const outputDur = Math.max(3, clipDur / speed);

  const overlapping = opts.sourceCues
    .filter((c) => c.endSec > opts.startSec + 0.15 && c.startSec < opts.endSec - 0.15)
    .map((c) => {
      const shiftedStart = Math.max(0, (Math.max(c.startSec, opts.startSec) - opts.startSec) / speed);
      const shiftedEnd = Math.min(outputDur, (Math.min(c.endSec, opts.endSec) - opts.startSec) / speed);
      return {
        start: Number(shiftedStart.toFixed(2)),
        end: Number(Math.max(shiftedStart + 0.35, shiftedEnd).toFixed(2)),
        text: c.text,
      };
    })
    .filter((c) => c.end > c.start + 0.1 && c.start < outputDur - 0.1);

  const cues =
    overlapping.length > 0
      ? overlapping
      : (() => {
          const words = opts.fallbackText.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
          const chunks: string[] = [];
          for (let i = 0; i < words.length; i += 6) {
            chunks.push(words.slice(i, i + 6).join(' '));
          }
          const finalChunks = chunks.length > 0 ? chunks : ['Watch till the end'];
          const per = outputDur / finalChunks.length;
          return finalChunks.map((txt, idx) => ({
            start: Number((idx * per).toFixed(2)),
            end: Number(Math.min(outputDur, (idx + 1) * per).toFixed(2)),
            text: txt,
          }));
        })();

  const srtLines: string[] = [];
  const vttLines: string[] = ['WEBVTT', ''];
  const assEvents: string[] = [];

  cues.forEach((cue, idx) => {
    const start = Math.max(0, cue.start);
    const end = Math.min(outputDur, Math.max(start + 0.3, cue.end));
    srtLines.push(`${idx + 1}`);
    srtLines.push(`${formatSrtTime(start)} --> ${formatSrtTime(end)}`);
    srtLines.push(cue.text);
    srtLines.push('');

    vttLines.push(`${formatSrtTime(start).replace(',', '.')} --> ${formatSrtTime(end).replace(',', '.')}`);
    vttLines.push(cue.text);
    vttLines.push('');

    assEvents.push(
      `Dialogue: 0,${formatAssTime(start)},${formatAssTime(end)},Default,,0,0,0,,${cue.text.replace(/\{|\}/g, '')}`
    );
  });

  fs.writeFileSync(opts.srtPath, srtLines.join('\n'), 'utf8');
  fs.writeFileSync(opts.vttPath, vttLines.join('\n'), 'utf8');

  const assHeader = `[Script Info]
Title: TUBAMINTAI Vertical Shorts Captions
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,54,&H00FFFFFF,&H0025D6CB,&H0009090B,&H9909090B,-1,0,0,0,100,100,0,0,3,3,1,2,72,72,275,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  fs.writeFileSync(opts.assPath, assHeader + assEvents.join('\n') + '\n', 'utf8');

  return {
    cueTexts: cues.map((c) => c.text),
    outputDurationSec: outputDur,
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

function buildSourceCandidateRecord(row: Record<string, unknown>): RemixSourceCandidate {
  const durationSec = Number(row.duration_sec || 0);
  const format: 'long' | 'short' = String(row.format || 'long') === 'short' ? 'short' : 'long';
  const downloadCount = Number(row.download_count || 0);
  const usedStatus = Number(row.used_status || 0);
  const ytId = row.youtube_video_id ? String(row.youtube_video_id) : null;
  const srtPath = row.subtitle_srt_path ? String(row.subtitle_srt_path) : '';
  const hasTranscript = Boolean(srtPath && fs.existsSync(srtPath));

  let retentionAuditScore: number | null = null;
  if (row.script_title && row.script_full_text) {
    let sceneCount = 1;
    try {
      const parsedScenes = JSON.parse(String(row.script_scenes_json || '[]'));
      if (Array.isArray(parsedScenes) && parsedScenes.length > 0) sceneCount = parsedScenes.length;
    } catch {
      sceneCount = 1;
    }
    const audit = scoreScriptRetention({
      title: String(row.script_title),
      hook: String(row.script_hook || ''),
      fullText: String(row.script_full_text),
      format,
      sceneCount,
    });
    retentionAuditScore = audit.score;
  }

  let score = 42;
  const badges: string[] = [];

  if (format === 'long') {
    score += 14;
    badges.push(`Long ${String(row.resolution || '16:9')}`);
  } else {
    score += 4;
    badges.push(`Short ${String(row.resolution || '9:16')}`);
  }

  if (durationSec >= 120) {
    score += 16;
  } else if (durationSec >= 55) {
    score += 11;
  } else if (durationSec >= 25) {
    score += 6;
  }

  if (retentionAuditScore !== null) {
    score += Math.round((retentionAuditScore - 60) * 0.35);
    badges.push(`Retention Audit ${retentionAuditScore}/100`);
  }

  if (hasTranscript) {
    score += 8;
    badges.push('SRT Transcript');
  }
  if (ytId) {
    score += 10;
    badges.push('Synced on YouTube');
  }
  if (usedStatus === 1) {
    score += 6;
    badges.push('Published');
  }
  if (downloadCount > 0) {
    score += Math.min(8, downloadCount * 3);
    badges.push(`Downloaded ${downloadCount}x`);
  }

  const performanceScore = Math.max(45, Math.min(99, Math.round(score)));

  return {
    id: String(row.id),
    channel_id: String(row.channel_id),
    channel_name: String(row.channel_name || 'Channel'),
    channel_niche: String(row.channel_niche || 'Education'),
    title: String(row.title),
    format,
    resolution: String(row.resolution || '1920x1080'),
    duration_sec: durationSec,
    file_size_bytes: Number(row.file_size_bytes || 0),
    download_count: downloadCount,
    used_status: usedStatus,
    youtube_video_id: ytId,
    hasTranscript,
    retentionAuditScore,
    performanceScore,
    signalBadges: badges,
    created_at: String(row.created_at || ''),
  };
}

export async function listHighPerformingLibraryCandidates(
  workspaceId: string,
  channelId?: string
): Promise<RemixSourceCandidate[]> {
  const filterByChannel = Boolean(channelId && channelId !== 'all');
  const rows = db
    .prepare(
      `SELECT v.id, v.channel_id, v.script_id, v.title, v.format, v.resolution,
              v.duration_sec, v.file_size_bytes, v.mp4_path, v.subtitle_srt_path,
              v.download_count, v.used_status, v.youtube_video_id, v.visual_provider,
              v.created_at,
              COALESCE(c.name, 'Channel') as channel_name,
              COALESCE(c.niche, 'Technology') as channel_niche,
              s.title as script_title, s.hook as script_hook,
              s.full_text as script_full_text, s.scenes_json as script_scenes_json
       FROM videos v
       LEFT JOIN channels c ON c.id = v.channel_id
       LEFT JOIN scripts s ON s.id = v.script_id
       WHERE v.workspace_id = ?
         AND v.production_mode != 'audio_kit'
         AND v.visual_provider NOT LIKE '%ai-shorts-remixer%'
         ${filterByChannel ? 'AND v.channel_id = ?' : ''}
       ORDER BY v.created_at DESC
       LIMIT 60`
    )
    .all(...(filterByChannel ? [workspaceId, channelId!] : [workspaceId])) as Array<
    Record<string, unknown>
  >;

  const candidateRows = rows.filter((r) =>
    Boolean(r.mp4_path && fs.existsSync(String(r.mp4_path)) && Number(r.duration_sec || 0) >= 6)
  );

  const verified = await Promise.all(
    candidateRows.map(async (r) => {
      try {
        const probe = await getMediaInfo(String(r.mp4_path));
        if (!probe.durationSec || probe.durationSec < 6 || probe.width <= 0 || probe.height <= 0) {
          return null;
        }
        return r;
      } catch {
        return null;
      }
    })
  );

  return verified
    .filter((r): r is Record<string, unknown> => r !== null)
    .map(buildSourceCandidateRecord)
    .sort((a, b) => {
      if (b.performanceScore !== a.performanceScore) return b.performanceScore - a.performanceScore;
      return b.duration_sec - a.duration_sec;
    });
}

export async function analyzeVideoForRetentionShorts(opts: {
  workspaceId: string;
  sourceVideoId: string;
  clipCount?: number;
}): Promise<ShortsRemixAnalysisResult> {
  const row = db
    .prepare(
      `SELECT v.*, COALESCE(c.name, 'Channel') as channel_name,
              COALESCE(c.niche, 'Technology') as channel_niche,
              COALESCE(c.target_audience, 'Curious viewers') as target_audience,
              s.title as script_title, s.hook as script_hook,
              s.full_text as script_full_text, s.scenes_json as script_scenes_json
       FROM videos v
       LEFT JOIN channels c ON c.id = v.channel_id
       LEFT JOIN scripts s ON s.id = v.script_id
       WHERE v.id = ? AND v.workspace_id = ?`
    )
    .get(opts.sourceVideoId, opts.workspaceId) as Record<string, unknown> | undefined;

  if (!row || typeof row.mp4_path !== 'string' || !fs.existsSync(row.mp4_path)) {
    throw new Error('Source video MP4 file not found in workspace.');
  }

  let mediaInfo;
  try {
    mediaInfo = await getMediaInfo(row.mp4_path);
  } catch {
    throw new Error(
      `Source MP4 file for "${String(row.title)}" is incomplete or unreadable (corrupted media header). Please select another completed video.`
    );
  }
  const realDurationSec = Math.max(6, Number(mediaInfo.durationSec || row.duration_sec || 30));
  const clipCount = Math.max(3, Math.min(5, Math.round(Number(opts.clipCount || 4))));

  const srtPath = typeof row.subtitle_srt_path === 'string' ? row.subtitle_srt_path : '';
  const cues = parseSrtCues(srtPath);
  const sourceCandidate = buildSourceCandidateRecord(row);

  let scriptScenesPrompt = '';
  if (row.script_scenes_json) {
    try {
      const scenes = JSON.parse(String(row.script_scenes_json)) as Array<{
        scene_number?: number;
        narration?: string;
        approximate_duration_sec?: number;
        subtitle_text?: string;
      }>;
      if (Array.isArray(scenes) && scenes.length > 0) {
        scriptScenesPrompt = scenes
          .slice(0, 12)
          .map(
            (s) =>
              `- Scene ${s.scene_number || '?'} (~${s.approximate_duration_sec || 10}s): ${s.subtitle_text || ''} — ${String(s.narration || '').slice(0, 180)}`
          )
          .join('\n');
      }
    } catch {
      scriptScenesPrompt = '';
    }
  }

  const cuesTranscript =
    cues.length > 0
      ? cues
          .slice(0, 80)
          .map((c) => `[${c.startSec.toFixed(1)}s - ${c.endSec.toFixed(1)}s] ${c.text}`)
          .join('\n')
      : String(row.script_full_text || '').slice(0, 2200) || `Title: ${String(row.title)}`;

  const isLongEnoughForDistinctSlices = realDurationSec >= 90;
  const minClipLen = isLongEnoughForDistinctSlices ? 15 : Math.max(6, Math.min(12, Math.floor(realDurationSec * 0.45)));
  const maxClipLen = Math.min(56, Math.max(minClipLen + 2, realDurationSec));

  assertProviderQuotaAvailable('pq-gemini-text');
  const ai = getGeminiClient();

  const prompt = `You are a YouTube Shorts Retention & Editorial Director.
Analyze this existing library video and design ${clipCount} distinct vertical 9:16 YouTube Shorts clip variations using intelligent trimming to maximize 3-second swipe-stay rate and completion rate.

SOURCE VIDEO METADATA:
- Title: ${String(row.title)}
- Channel: ${sourceCandidate.channel_name} (${sourceCandidate.channel_niche})
- Target Audience: ${String(row.target_audience || 'General YouTube viewers')}
- Original Format: ${sourceCandidate.format.toUpperCase()} (${mediaInfo.width}x${mediaInfo.height})
- Exact Duration: ${realDurationSec.toFixed(1)} seconds (valid timestamp bounds: 0.0 to ${realDurationSec.toFixed(1)})
- Performance Signals: ${sourceCandidate.signalBadges.join(' · ') || 'Completed library asset'}

TIMESTAMPED TRANSCRIPT / CUES:
${cuesTranscript}

${scriptScenesPrompt ? `SCRIPT BEATS:\n${scriptScenesPrompt}` : ''}

INTELLIGENT TRIMMING RULES (STRICT):
1. Produce EXACTLY ${clipCount} distinct clip variations.
2. Every variation's trim window [startSec, endSec] MUST satisfy:
   - 0 <= startSec < endSec <= ${realDurationSec.toFixed(1)}
   - Clip length (endSec - startSec) between ${minClipLen}s and ${maxClipLen}s (never exceeding 56s output duration).
3. ${
    isLongEnoughForDistinctSlices
      ? 'Select different high-tension / high-insight segments across the timeline (e.g. cold-open hook highlight, contrarian reveal, practical workflow step, climax payoff).'
      : `Since the source video is ${realDurationSec.toFixed(1)}s long, create genuinely distinct retention cuts by varying entry points (startSec) cleanly on phrase boundaries, varying clip lengths, tuning pacing playbackSpeed between 1.0 and 1.15, and crafting sharply different angleStyle & hookBanner frames for A/B retention testing.`
  }
4. Each variation MUST have:
   - variationTitle: crisp, original mobile-ready Shorts title (<= 62 chars, distinct from each other and from "${String(row.title)}")
   - hookBanner: 4 to 8 punchy UPPERCASE/title-case words rendered at top of the 9:16 frame to stop the scroll in < 1.5s
   - angleStyle: e.g., "Curiosity Cold Open", "Contrarian Warning", "Fast-Paced Payoff", "Myth-Buster Cut", "Action Takeaway"
   - playbackSpeed: number between 1.0 and 1.15
   - retentionScore: realistic 72-97 predicted retention fit score based on hook clarity and segment focus
   - whyItRetains: 1-2 concrete sentences explaining why this trim window + hook maximizes Shorts retention
   - description: concise SEO YouTube Shorts description (2-3 sentences + #shorts)
   - tags: 5 to 8 relevant Shorts tags (without #).`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      sourceSummary: { type: Type.STRING },
      variations: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            variationTitle: { type: Type.STRING },
            hookBanner: { type: Type.STRING },
            angleStyle: { type: Type.STRING },
            startSec: { type: Type.NUMBER },
            endSec: { type: Type.NUMBER },
            playbackSpeed: { type: Type.NUMBER },
            retentionScore: { type: Type.INTEGER },
            whyItRetains: { type: Type.STRING },
            description: { type: Type.STRING },
            tags: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            'variationTitle',
            'hookBanner',
            'angleStyle',
            'startSec',
            'endSec',
            'playbackSpeed',
            'retentionScore',
            'whyItRetains',
            'description',
            'tags',
          ],
        },
      },
    },
    required: ['sourceSummary', 'variations'],
  };

  let modelUsed = 'gemini-4-hydrogen';
  let responseText = '';
  let tokensUsed = 0;

  const callModel = async (targetModel: string, includeThinking: boolean) => {
    const resp = await ai.models.generateContent({
      model: targetModel,
      contents: prompt,
      config: {
        ...(includeThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        responseMimeType: 'application/json',
        responseSchema,
      },
    });
    return resp;
  };

  try {
    let resp;
    try {
      resp = await callModel('gemini-4-hydrogen', true);
    } catch (firstErr: unknown) {
      const firstMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      const isTransient =
        firstMsg.includes('503') ||
        firstMsg.includes('UNAVAILABLE') ||
        firstMsg.includes('429') ||
        firstMsg.includes('RESOURCE_EXHAUSTED');
      if (!isTransient) throw firstErr;
      await new Promise((r) => setTimeout(r, 1200));
      try {
        resp = await callModel('gemini-4-hydrogen', true);
      } catch {
        modelUsed = 'gemini-3.1-flash-lite';
        resp = await callModel(modelUsed, false);
      }
    }
    responseText = resp.text || '';
    tokensUsed = Number(resp.usageMetadata?.totalTokenCount || 1200);
    recordProviderUsageEvent({
      providerId: 'pq-gemini-text',
      provider: 'google-gemini',
      model: modelUsed,
      operation: 'shorts_retention_remixer_analyze',
      requestsDelta: 1,
      tokensUsed,
      status: 'ok',
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const retryAfter = parseRetryAfterToIso(msg);
    const isQuota = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.toLowerCase().includes('quota');
    recordProviderUsageEvent({
      providerId: 'pq-gemini-text',
      provider: 'google-gemini',
      model: modelUsed,
      operation: 'shorts_retention_remixer_analyze',
      requestsDelta: 1,
      tokensUsed: 0,
      status: isQuota ? 'rate_limited' : 'failed',
      httpStatus: isQuota ? 429 : 500,
      errorMessage: msg.slice(0, 300),
      retryAfterUntil: retryAfter,
    });
    if (isQuota) {
      throw new QuotaPausedError(
        'pq-gemini-text',
        `Google Gemini text quota paused while analyzing Shorts clips. Retry after cooldown.`,
        retryAfter || new Date(Date.now() + 60_000).toISOString(),
        { resetVerified: false, model: modelUsed }
      );
    }
    throw err;
  }

  const parsed = JSON.parse(responseText || '{}') as {
    sourceSummary?: string;
    variations?: Array<{
      variationTitle?: string;
      hookBanner?: string;
      angleStyle?: string;
      startSec?: number;
      endSec?: number;
      playbackSpeed?: number;
      retentionScore?: number;
      whyItRetains?: string;
      description?: string;
      tags?: string[];
    }>;
  };

  const rawVariations = Array.isArray(parsed.variations) ? parsed.variations : [];
  if (rawVariations.length === 0) {
    throw new Error('Gemini did not return any Shorts clip variations for this video.');
  }

  const existingTitles = getWorkspaceExistingTitles(opts.workspaceId).map((t) => t.title);
  const usedPlanTitles = new Set<string>();

  const variations: ShortsRemixVariationPlan[] = rawVariations.slice(0, clipCount).map((v, idx) => {
    const rawStart = Math.max(0, Number(v.startSec ?? 0));
    const maxStart = Math.max(0, realDurationSec - Math.min(6, realDurationSec * 0.5));
    const startSec = Number(Math.min(maxStart, rawStart).toFixed(1));
    const desiredEnd = Number(v.endSec ?? Math.min(realDurationSec, startSec + Math.min(35, realDurationSec)));
    const minEnd = Math.min(realDurationSec, startSec + Math.min(minClipLen, realDurationSec - startSec));
    const maxEnd = Math.min(realDurationSec, startSec + 58);
    const endSec = Number(Math.max(minEnd, Math.min(maxEnd, desiredEnd)).toFixed(1));
    const playbackSpeed = Number(Math.min(1.18, Math.max(1.0, Number(v.playbackSpeed || 1.0))).toFixed(2));
    const estOutDur = Number(Math.max(3, (endSec - startSec) / playbackSpeed).toFixed(1));

    const angleStyle = String(v.angleStyle || `Retention Cut #${idx + 1}`).trim();
    let candidateTitle = String(v.variationTitle || `${sourceCandidate.title} (${angleStyle})`).trim();
    if (
      usedPlanTitles.has(candidateTitle.toLowerCase()) ||
      existingTitles.some((ex) => areTitlesDuplicateOrTooSimilar(ex, candidateTitle))
    ) {
      candidateTitle = `${candidateTitle} [${angleStyle} #${idx + 1}]`.slice(0, 90);
    }
    usedPlanTitles.add(candidateTitle.toLowerCase());

    return {
      variationIndex: idx + 1,
      variationTitle: candidateTitle,
      hookBanner: String(v.hookBanner || 'WAIT FOR THIS PART').trim().slice(0, 64),
      angleStyle,
      startSec,
      endSec,
      playbackSpeed,
      estimatedDurationSec: estOutDur,
      retentionScore: Math.max(55, Math.min(99, Math.round(Number(v.retentionScore || 86)))),
      whyItRetains: String(v.whyItRetains || 'Tightened opening hook with vertical safe-zone captions.').trim(),
      description: String(v.description || `${candidateTitle}\n\n#shorts`).trim(),
      tags: Array.isArray(v.tags) && v.tags.length > 0 ? v.tags.map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean).slice(0, 10) : ['shorts', 'viral', sourceCandidate.channel_niche.toLowerCase()],
    };
  });

  return {
    sourceVideo: sourceCandidate,
    realDurationSec,
    transcriptCueCount: cues.length,
    sourceSummary: String(parsed.sourceSummary || `Generated ${variations.length} vertical 9:16 retention cuts from "${sourceCandidate.title}".`),
    modelUsed,
    variations,
  };
}

export async function generateVerticalShortsVariations(opts: {
  workspaceId: string;
  sourceVideoId: string;
  variations: ShortsRemixVariationPlan[];
}): Promise<{
  ok: boolean;
  generatedCount: number;
  failedCount: number;
  videos: GeneratedShortVariationResult[];
  failed: Array<{ variationIndex: number; title: string; error: string }>;
}> {
  if (!Array.isArray(opts.variations) || opts.variations.length === 0) {
    throw new Error('Select at least 1 clip variation to generate.');
  }

  const sourceRow = db
    .prepare(
      `SELECT v.*, c.name as channel_name, c.niche as channel_niche,
              c.niche_style as channel_niche_style, c.region as channel_region,
              c.primary_color as channel_primary_color
       FROM videos v
       JOIN channels c ON c.id = v.channel_id
       WHERE v.id = ? AND v.workspace_id = ?`
    )
    .get(opts.sourceVideoId, opts.workspaceId) as Record<string, unknown> | undefined;

  if (!sourceRow || typeof sourceRow.mp4_path !== 'string' || !fs.existsSync(sourceRow.mp4_path)) {
    throw new Error('Source video MP4 not found in workspace.');
  }

  const sourceMp4Path = sourceRow.mp4_path;
  const sourceInfo = await getMediaInfo(sourceMp4Path);
  const realDurationSec = Math.max(4, Number(sourceInfo.durationSec || sourceRow.duration_sec || 30));
  const srtPathSource = typeof sourceRow.subtitle_srt_path === 'string' ? sourceRow.subtitle_srt_path : '';
  const sourceCues = parseSrtCues(srtPathSource);
  const existingTitles = getWorkspaceExistingTitles(opts.workspaceId).map((e) => e.title);

  const videosOut: GeneratedShortVariationResult[] = [];
  const failedOut: Array<{ variationIndex: number; title: string; error: string }> = [];

  const targetList = opts.variations.slice(0, 5);
  for (let i = 0; i < targetList.length; i++) {
    const plan = targetList[i];
    const jobId = `job-remix-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const videoId = `vid-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const tempDir = path.join(STORAGE_PATHS.clips, `tmp_${jobId}`);
    fs.mkdirSync(tempDir, { recursive: true });

    let finalTitle = String(plan.variationTitle || `${String(sourceRow.title)} — Short Cut #${i + 1}`).trim();
    if (existingTitles.some((ex) => areTitlesDuplicateOrTooSimilar(ex, finalTitle))) {
      finalTitle = `${finalTitle} (${plan.angleStyle || `Short #${i + 1}`})`.slice(0, 96);
    }
    existingTitles.push(finalTitle);

    try {
      const safeStart = Math.max(0, Math.min(Math.max(0, realDurationSec - 4), Number(plan.startSec || 0)));
      const safeEnd = Math.max(
        Math.min(realDurationSec, safeStart + 4),
        Math.min(realDurationSec, Number(plan.endSec || realDurationSec))
      );
      const rawClipDur = Math.max(4, safeEnd - safeStart);
      const speed = Math.min(1.18, Math.max(0.95, Number(plan.playbackSpeed || 1.0)));

      const slug = sanitizeSlug(finalTitle) || `short-remix-${i + 1}`;
      const outMp4Path = path.join(STORAGE_PATHS.renders, `${jobId}_${slug}.mp4`);
      const masterMp3Path = path.join(STORAGE_PATHS.audio, `${jobId}_master.mp3`);
      const srtPath = path.join(STORAGE_PATHS.subtitles, `${jobId}.srt`);
      const vttPath = path.join(STORAGE_PATHS.subtitles, `${jobId}.vtt`);
      const assPath = path.join(STORAGE_PATHS.subtitles, `${jobId}.ass`);
      const thumbPngPath = path.join(STORAGE_PATHS.thumbnails, `${jobId}.png`);
      const thumbJpgPath = path.join(STORAGE_PATHS.thumbnails, `${jobId}.jpg`);

      const subResult = buildRemixedSubtitles({
        sourceCues,
        startSec: safeStart,
        endSec: safeEnd,
        playbackSpeed: speed,
        fallbackText: `${plan.hookBanner}. ${plan.whyItRetains}`,
        srtPath,
        vttPath,
        assPath,
      });

      const hookFile = path.join(tempDir, 'hook_banner.txt');
      fs.writeFileSync(hookFile, wrapBannerText(plan.hookBanner || finalTitle, 24, 2).toUpperCase(), 'utf8');

      const escapedHook = escapeDrawtextPath(hookFile);
      const escapedAss = escapeDrawtextPath(assPath);
      const speedPts = Math.abs(speed - 1.0) > 0.01 ? `,setpts=PTS/${speed}` : '';
      const isLandscape = sourceInfo.width > sourceInfo.height;

      const baseCompose = isLandscape
        ? `[0:v]setpts=PTS-STARTPTS${speedPts},scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=28:10,eq=brightness=-0.18:saturation=0.92[bg];` +
          `[0:v]setpts=PTS-STARTPTS${speedPts},scale=1080:-2:flags=lanczos[fg];` +
          `[bg][fg]overlay=(W-w)/2:(H-h)/2[comp];`
        : `[0:v]setpts=PTS-STARTPTS${speedPts},scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920[comp];`;

      const fontClause = fs.existsSync(FONT_BOLD) ? `fontfile='${escapeDrawtextPath(FONT_BOLD)}':` : '';
      const hookOverlay =
        `[comp]fps=30,format=yuv420p,` +
        `drawbox=x=56:y=96:w=968:h=148:color=0x09090B@0.82:t=fill,` +
        `drawbox=x=56:y=96:w=10:h=148:color=0x25D6CB@0.95:t=fill,` +
        `drawtext=${fontClause}textfile='${escapedHook}':x=86:y=124:fontsize=38:fontcolor=0xFFFFFF:line_spacing=12:shadowcolor=0x000000@0.8:shadowx=2:shadowy=2,` +
        `ass='${escapedAss}'[outv]`;

      const ffmpegArgs: string[] = [
        '-y',
        '-ss',
        safeStart.toFixed(2),
        '-t',
        rawClipDur.toFixed(2),
        '-i',
        sourceMp4Path,
      ];

      if (!sourceInfo.hasAudio) {
        ffmpegArgs.push(
          '-f',
          'lavfi',
          '-t',
          subResult.outputDurationSec.toFixed(2),
          '-i',
          'anullsrc=channel_layout=stereo:sample_rate=48000'
        );
      }

      const audioFilter = sourceInfo.hasAudio
        ? `[0:a]asetpts=PTS-STARTPTS,atempo=${speed.toFixed(2)},loudnorm=I=-16:TP=-1.5:LRA=11[outa]`
        : '';

      const filterComplex = sourceInfo.hasAudio
        ? `${baseCompose}${hookOverlay};${audioFilter}`
        : `${baseCompose}${hookOverlay}`;

      ffmpegArgs.push(
        '-filter_complex',
        filterComplex,
        '-map',
        '[outv]',
        '-map',
        sourceInfo.hasAudio ? '[outa]' : '1:a:0',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-shortest',
        '-movflags',
        '+faststart',
        outMp4Path
      );

      await runFfmpeg(ffmpegArgs, 600_000);
      await convertAudioToMp3(outMp4Path, masterMp3Path);

      const outInfo = await getMediaInfo(outMp4Path);

      // Extract a frame from the trimmed clip as backdrop for 9:16 custom thumbnail
      const clipBackdropPath = path.join(tempDir, 'clip_backdrop.png');
      let backdropExists = false;
      try {
        const snapAt = Math.min(Math.max(0.4, outInfo.durationSec * 0.25), Math.max(0.5, outInfo.durationSec - 0.5));
        await runFfmpeg([
          '-y',
          '-ss',
          snapAt.toFixed(2),
          '-i',
          outMp4Path,
          '-frames:v',
          '1',
          clipBackdropPath,
        ]);
        backdropExists = fs.existsSync(clipBackdropPath) && fs.statSync(clipBackdropPath).size > 2000;
      } catch {
        backdropExists = false;
      }

      await generateThumbnails({
        title: plan.hookBanner || finalTitle,
        channelName: String(sourceRow.channel_name || 'Channel'),
        niche: String(sourceRow.channel_niche || 'Education'),
        nicheStyle: sourceRow.channel_niche_style ? String(sourceRow.channel_niche_style) : undefined,
        primaryColor: String(sourceRow.channel_primary_color || '#25D6CB'),
        backdropImagePath: backdropExists ? clipBackdropPath : undefined,
        isVertical: true,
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

      const hashtags = Array.from(
        new Set(['#shorts', ...plan.tags.slice(0, 4).map((t) => `#${t.replace(/[^a-zA-Z0-9_]/g, '')}`).filter((h) => h.length > 1)])
      );
      const metadataObj = {
        suggested_title: finalTitle,
        description: plan.description,
        keywords: plan.tags.slice(0, 8),
        tags: plan.tags,
        hashtags,
        chapters: [],
        remixSourceVideoId: opts.sourceVideoId,
        remixTrimWindow: {
          startSec: safeStart,
          endSec: safeEnd,
          playbackSpeed: speed,
          angleStyle: plan.angleStyle,
          retentionScore: plan.retentionScore,
        },
      };

      const fullScriptTxt = [
        `AI Vertical Shorts Retention Cut (${plan.angleStyle})`,
        `Source Video: ${String(sourceRow.title)}`,
        `Trim Window: ${safeStart.toFixed(1)}s - ${safeEnd.toFixed(1)}s (${speed}x pacing)`,
        `Top Hook Banner: ${plan.hookBanner}`,
        `Retention Rationale: ${plan.whyItRetains}`,
        '',
        'Synchronized Spoken Captions:',
        subResult.cueTexts.join(' '),
      ].join('\n');

      fs.writeFileSync(scriptTxtPath, fullScriptTxt, 'utf8');
      fs.writeFileSync(descTxtPath, `${plan.description}\n\n${hashtags.join(' ')}`.trim(), 'utf8');
      fs.writeFileSync(metaJsonPath, JSON.stringify(metadataObj, null, 2), 'utf8');

      const qcReport = await runQualityControl({
        mp4Path: outMp4Path,
        thumbnailPngPath: thumbPngPath,
        thumbnailJpgPath: thumbJpgPath,
        srtPath,
        expectedWidth: 1080,
        expectedHeight: 1920,
        expectedScenes: 1,
        sceneClipPaths: [outMp4Path],
      });

      const policyReport = runPolicyComplianceAudit({
        channelId: String(sourceRow.channel_id),
        channelName: String(sourceRow.channel_name || 'Channel'),
        channelNiche: String(sourceRow.channel_niche || 'Education'),
        scriptId: null,
        title: finalTitle,
        format: 'short',
        fullText: fullScriptTxt,
        description: plan.description,
        sceneCount: 3,
        providersUsed: ['source-video-ai-shorts-remixer'],
        voiceName: String(sourceRow.voice_name || 'Charon'),
      });
      fs.writeFileSync(policyReportTxtPath, formatPolicyReportText(finalTitle, policyReport), 'utf8');

      const productionDate = formatDateInTimezone(new Date(), 'Africa/Lagos');
      const companion = buildUploadCompanion({
        videoId,
        title: finalTitle,
        channelName: String(sourceRow.channel_name || 'Channel'),
        channelNiche: String(sourceRow.channel_niche || 'Education'),
        channelNicheStyle: sourceRow.channel_niche_style ? String(sourceRow.channel_niche_style) : undefined,
        channelRegion: sourceRow.channel_region ? String(sourceRow.channel_region) : undefined,
        format: 'short',
        metadata: metadataObj,
        providersUsed: ['source-video-ai-shorts-remixer'],
        voiceName: String(sourceRow.voice_name || 'Charon'),
        policyReport,
        productionDate,
      });

      fs.writeFileSync(
        checklistTxtPath,
        formatUploadChecklistText({
          dateLabel: productionDate,
          channelName: String(sourceRow.channel_name || 'Channel'),
          items: [
            {
              videoId,
              title: finalTitle,
              format: 'short',
              durationSec: outInfo.durationSec,
              companion,
            },
          ],
        }),
        'utf8'
      );

      await createZipPackage(zipPath, [
        { src: outMp4Path, name: `${slug}.mp4` },
        { src: masterMp3Path, name: `${slug}.mp3` },
        { src: thumbPngPath, name: 'thumbnail.png' },
        { src: thumbJpgPath, name: 'thumbnail.jpg' },
        { src: srtPath, name: 'subtitles.srt' },
        { src: vttPath, name: 'subtitles.vtt' },
        { src: scriptTxtPath, name: 'script.txt' },
        { src: descTxtPath, name: 'description.txt' },
        { src: metaJsonPath, name: 'metadata.json' },
        { src: policyReportTxtPath, name: 'policy_report.txt' },
        { src: checklistTxtPath, name: 'upload_checklist.txt' },
      ]);

      db.prepare(
        `INSERT INTO production_jobs (
          id, workspace_id, channel_id, title, format, aspect_ratio, resolution,
          target_duration_sec, production_mode, voice_name, burn_captions,
          status, current_step, progress_pct, total_scenes, completed_scenes,
          estimated_cost_usd, actual_cost_usd, visual_provider_used, started_at, completed_at
        ) VALUES (?, ?, ?, ?, 'short', '9:16', '1080x1920', ?, 'ai_shorts_remix', ?, 1, 'completed', 'completed', 100, 1, 1, 0, 0, 'ai-shorts-remixer', datetime('now'), datetime('now'))`
      ).run(
        jobId,
        opts.workspaceId,
        String(sourceRow.channel_id),
        finalTitle,
        Math.round(outInfo.durationSec),
        String(sourceRow.voice_name || 'Charon')
      );

      db.prepare(
        `INSERT INTO videos (
          id, workspace_id, job_id, channel_id, script_id, title, format, aspect_ratio, resolution,
          duration_sec, file_size_bytes, mp4_path, master_audio_path, production_mode,
          thumbnail_png_path, thumbnail_jpg_path, subtitle_srt_path, subtitle_vtt_path,
          script_txt_path, metadata_json_path, description_txt_path, package_zip_path,
          visual_provider, voice_name, metadata_json, qc_passed, qc_report_json,
          policy_status, policy_report_json, policy_report_txt_path,
          production_date, companion_json, actual_cost_usd, production_month, preserved
        ) VALUES (?, ?, ?, ?, NULL, ?, 'short', '9:16', ?, ?, ?, ?, ?, 'video', ?, ?, ?, ?, ?, ?, ?, ?, 'ai-shorts-remixer', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1)`
      ).run(
        videoId,
        opts.workspaceId,
        jobId,
        String(sourceRow.channel_id),
        finalTitle,
        `${outInfo.width || 1080}x${outInfo.height || 1920}`,
        outInfo.durationSec,
        outInfo.fileSizeBytes,
        outMp4Path,
        masterMp3Path,
        thumbPngPath,
        thumbJpgPath,
        srtPath,
        vttPath,
        scriptTxtPath,
        metaJsonPath,
        descTxtPath,
        zipPath,
        String(sourceRow.voice_name || 'Charon'),
        JSON.stringify(metadataObj),
        qcReport.passed ? 1 : 0,
        JSON.stringify(qcReport),
        policyReport.status,
        JSON.stringify(policyReport),
        policyReportTxtPath,
        productionDate,
        JSON.stringify(companion),
        productionDate.slice(0, 7)
      );

      videosOut.push({
        variationIndex: plan.variationIndex || i + 1,
        videoId,
        jobId,
        title: finalTitle,
        hookBanner: plan.hookBanner,
        angleStyle: plan.angleStyle,
        durationSec: outInfo.durationSec,
        resolution: `${outInfo.width || 1080}x${outInfo.height || 1920}`,
        fileSizeBytes: outInfo.fileSizeBytes,
        retentionScore: plan.retentionScore,
        qcPassed: qcReport.passed,
        policyStatus: policyReport.status,
      });
    } catch (err: unknown) {
      failedOut.push({
        variationIndex: plan.variationIndex || i + 1,
        title: finalTitle,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  }

  return {
    ok: videosOut.length > 0,
    generatedCount: videosOut.length,
    failedCount: failedOut.length,
    videos: videosOut,
    failed: failedOut,
  };
}
