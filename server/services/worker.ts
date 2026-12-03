import * as archiverModule from 'archiver';
import fs from 'fs';
import path from 'path';

const ZipArchive = (
  archiverModule as unknown as {
    ZipArchive: new (options?: { zlib?: { level?: number } }) => import('archiver').Archiver;
  }
).ZipArchive;
import {
  db,
  formatDateInTimezone,
  getMonthlySpendUsd,
  getSetting,
  STORAGE_PATHS,
} from '../db.js';
import { buildUploadCompanion, formatUploadChecklistText } from './companion.js';
import {
  DuplicateVideoError,
  findDuplicateProductionMatch,
  syncTopicAndCalendarStatuses,
} from './dedup.js';
import {
  assembleFinalVideo,
  buildSynchronizedSubtitles,
  convertAudioToMp3,
  fitVideoClipToDuration,
  generateThumbnails,
  getMediaInfo,
  processAndMixAudio,
  renderImageMotionClip,
  renderMotionGraphicsSceneClip,
  splitWavIntoSceneSegments,
} from './ffmpeg.js';
import {
  ChannelRecord,
  GeneratedCommunityPost,
  GeneratedScriptPackage,
  generateFullScript,
  generateSceneTTS,
} from './gemini.js';
import {
  assertCanProduceFormat,
  getProductionLimitsConfig,
  ProductionLimitExceededError,
} from './limits.js';
import { assertWorkspacePlanQuota, PlanQuotaError } from './billing.js';
import { MediaAssetRecord, selectBestSceneVisual } from './media.js';
import { formatPolicyReportText, runPolicyComplianceAudit } from './policy.js';
import { runAudioKitQualityControl, runQualityControl } from './qc.js';
import { checkCapacityForVideoCompletion, QuotaPausedError } from './quota.js';
import { runFfmpeg } from './ffmpeg.js';
import { FINANCE_CHANNEL_ID, refillFinanceTopicQueueIfNeeded } from './financeScheduler.js';
import { getEnvOAuthReadiness, uploadVideoToYouTube } from './youtubeUploader.js';
import { enqueueCommunityPostFromScript } from './communityPoster.js';

const activeJobIds = new Set<string>();
let workerTimer: NodeJS.Timeout | null = null;

function appendJobLog(jobId: string, message: string) {
  const row = db
    .prepare('SELECT logs_json FROM production_jobs WHERE id = ?')
    .get(jobId) as { logs_json: string } | undefined;
  let logs: Array<{ ts: string; message: string }> = [];
  if (row) {
    try {
      logs = JSON.parse(row.logs_json || '[]');
    } catch {
      logs = [];
    }
  }
  logs.push({ ts: new Date().toISOString(), message });
  if (logs.length > 200) logs = logs.slice(-200);
  db.prepare('UPDATE production_jobs SET logs_json = ? WHERE id = ?').run(
    JSON.stringify(logs),
    jobId
  );
}

function updateJobProgress(
  jobId: string,
  fields: Partial<{
    status: string;
    current_step: string;
    progress_pct: number;
    total_scenes: number;
    completed_scenes: number;
    actual_cost_usd: number;
    visual_provider_used: string;
    error_message: string | null;
    pause_reason: string | null;
    retry_after_at: string | null;
    started_at: string;
    completed_at: string;
    script_id: string;
  }>
) {
  const entries = Object.entries(fields).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return;
  const setSql = entries.map(([k]) => `${k} = ?`).join(', ');
  const values = entries.map(([, v]) => v);
  db.prepare(`UPDATE production_jobs SET ${setSql} WHERE id = ?`).run(...values, jobId);
}

function revertOrphanedInProductionStatus(
  topicId: string | null | undefined,
  scriptId: string | null | undefined,
  excludeJobId: string
) {
  if (topicId) {
    const activeOther = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM production_jobs WHERE topic_id = ? AND id != ? AND status IN ('queued','running','paused')`
        )
        .get(topicId, excludeJobId) as { c: number }
    ).c;
    if (activeOther === 0) {
      db.prepare(`UPDATE topics SET status = 'planned' WHERE id = ? AND status = 'in_production'`).run(topicId);
    }
  }
  if (scriptId) {
    const activeOther = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM production_jobs WHERE script_id = ? AND id != ? AND status IN ('queued','running','paused')`
        )
        .get(scriptId, excludeJobId) as { c: number }
    ).c;
    const completedVideo = (
      db.prepare(`SELECT COUNT(*) as c FROM videos WHERE script_id = ?`).get(scriptId) as { c: number }
    ).c;
    if (activeOther === 0 && completedVideo === 0) {
      db.prepare(
        `UPDATE scripts SET status = 'approved', updated_at = datetime('now') WHERE id = ? AND status = 'in_production'`
      ).run(scriptId);
    }
  }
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

export function estimateJobCostUsd(params: {
  productionMode: string;
  targetDurationSec: number;
}): number {
  const estimatedWords = Math.round(params.targetDurationSec * 2.25);
  const estimatedChars = estimatedWords * 5.5;
  const ttsCost = (estimatedChars / 1000) * 0.002;
  const llmCost = 0.004;
  if (params.productionMode === 'veo') {
    const clipSeconds = Math.min(params.targetDurationSec, 90);
    return Number((llmCost + ttsCost + clipSeconds * 0.05).toFixed(3));
  }
  if (params.productionMode === 'hybrid') {
    const sceneCount = Math.max(4, Math.round(params.targetDurationSec / 25));
    return Number((llmCost + ttsCost + sceneCount * 0.02).toFixed(3));
  }
  return Number((llmCost + ttsCost).toFixed(4));
}

export interface VideoEditingOptions {
  trimStartSec?: number;
  trimEndSec?: number;
  ambientMusicOverride?: boolean;
  patternSeed?: number;
}

export function enqueueProductionJob(params: {
  workspaceId?: string;
  channelId: string;
  scriptId?: string | null;
  topicId?: string | null;
  sourceMediaId?: string | null;
  batchId?: string | null;
  scheduledFor?: string | null;
  editingOptions?: VideoEditingOptions;
  title: string;
  format: 'long' | 'short';
  targetDurationSec: number;
  productionMode?: string;
  assetMode?: 'video' | 'audio_kit';
  voiceName?: string;
  resolution?: string;
  burnCaptions?: boolean;
}): string {
  const enqueueTx = db.transaction(() => {
    const channel = db
      .prepare('SELECT * FROM channels WHERE id = ?')
      .get(params.channelId) as ChannelRecord | undefined;
    if (!channel) throw new Error('Channel not found');

    const effectiveWorkspaceId =
      params.workspaceId || (channel as unknown as { workspace_id?: string }).workspace_id || 'ws-founder';

    // Strict anti-duplication guard across queued, running, paused, and already-completed videos
    const dupMatch = findDuplicateProductionMatch(effectiveWorkspaceId, params.title, {
      topicId: params.topicId,
      scriptId: params.scriptId,
    });
    if (dupMatch) {
      if (dupMatch.existingJobActive && dupMatch.existingJobId) {
        return dupMatch.existingJobId;
      }
      throw new DuplicateVideoError(dupMatch.reason, dupMatch.matchedTitle, dupMatch.source);
    }

    // 1. Strict Quota Gate:
    //    - Founder ('ws-founder') governed strictly by Owner Global Ceiling Controller
    //    - Commercial customers governed strictly by their active DB Subscription Plan quotas
    if (effectiveWorkspaceId === 'ws-founder') {
      assertCanProduceFormat(params.format);
    } else {
      assertWorkspacePlanQuota(effectiveWorkspaceId, 'video', 1);
    }

    // 2. Real Google AI Capacity check — never start a video unless capacity can complete it
    const assetMode: 'video' | 'audio_kit' = params.assetMode === 'audio_kit' ? 'audio_kit' : 'video';
    const productionMode =
      assetMode === 'audio_kit'
        ? 'economy'
        : params.productionMode ||
          (channel as unknown as { production_mode: string }).production_mode ||
          'economy';
    const capCheck = checkCapacityForVideoCompletion({
      format: params.format,
      targetDurationSec: params.targetDurationSec,
      productionMode,
      hasExistingScript: Boolean(params.scriptId),
    });
    if (!capCheck.canComplete) {
      const blocker = capCheck.blocker!;
      throw new QuotaPausedError(
        blocker.providerId,
        `GOOGLE AI CAPACITY REACHED: ${blocker.reason}`,
        blocker.resetIso,
        { resetVerified: blocker.resetVerified, model: blocker.model }
      );
    }

    const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const isShort = params.format === 'short';
    const aspectRatio = isShort ? '9:16' : '16:9';
    const resolution =
      params.resolution || (isShort ? '1080x1920' : '1920x1080');
    const voiceName = params.voiceName || channel.voice_name || 'Charon';
    const estCost = estimateJobCostUsd({
      productionMode,
      targetDurationSec: params.targetDurationSec,
    });

    db.prepare(`
      INSERT INTO production_jobs (
        id, workspace_id, channel_id, script_id, topic_id, source_media_id, batch_id, scheduled_for, editing_options_json,
        asset_mode, title, format, aspect_ratio, resolution, target_duration_sec, production_mode, voice_name, burn_captions,
        status, current_step, progress_pct, estimated_cost_usd, logs_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, 0, ?, ?)
    `).run(
      jobId,
      effectiveWorkspaceId,
      params.channelId,
      params.scriptId || null,
      params.topicId || null,
      params.sourceMediaId || null,
      params.batchId || null,
      params.scheduledFor || null,
      JSON.stringify(params.editingOptions || {}),
      assetMode,
      params.title,
      params.format,
      aspectRatio,
      resolution,
      params.targetDurationSec,
      productionMode,
      voiceName,
      params.burnCaptions === false ? 0 : 1,
      params.scheduledFor ? `scheduled:${params.scheduledFor}` : 'queued',
      estCost,
      JSON.stringify([
        {
          ts: new Date().toISOString(),
          message: params.scheduledFor
            ? `Job (${assetMode}) scheduled for ${params.scheduledFor} after passing quota & capacity checks.`
            : `Job (${assetMode}) queued after passing quota & capacity checks.`,
        },
      ])
    );

    if (params.scriptId) {
      const script = db
        .prepare('SELECT * FROM scripts WHERE id = ?')
        .get(params.scriptId) as { scenes_json: string } | undefined;
      if (script) {
        const scenes = JSON.parse(script.scenes_json || '[]') as Array<{
          scene_number: number;
          narration: string;
          visual_description: string;
          visual_prompt: string;
          approximate_duration_sec: number;
          transition: string;
          subtitle_text: string;
        }>;
        populateJobScenes(jobId, scenes);
      }
    }

    if (params.topicId) {
      db.prepare(`UPDATE topics SET status = 'in_production' WHERE id = ?`).run(params.topicId);
    }

    return jobId;
  });

  const jobId = enqueueTx.immediate();
  setImmediate(() => processQueueTick());
  return jobId;
}

function populateJobScenes(
  jobId: string,
  scenes: Array<{
    scene_number: number;
    narration: string;
    visual_description: string;
    visual_prompt: string;
    approximate_duration_sec: number;
    transition: string;
    subtitle_text: string;
  }>
) {
  const existing = (
    db.prepare('SELECT COUNT(*) as c FROM job_scenes WHERE job_id = ?').get(jobId) as { c: number }
  ).c;
  if (existing > 0) return;

  const insert = db.prepare(`
    INSERT INTO job_scenes (
      id, job_id, scene_number, narration_text, visual_description,
      visual_prompt, subtitle_text, duration_sec, transition
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const s of scenes) {
    insert.run(
      `${jobId}-sc-${String(s.scene_number).padStart(2, '0')}`,
      jobId,
      s.scene_number,
      s.narration,
      s.visual_description || '',
      s.visual_prompt || '',
      s.subtitle_text || s.narration,
      Number(s.approximate_duration_sec || 8),
      s.transition || 'fade'
    );
  }
  updateJobProgress(jobId, { total_scenes: scenes.length });
}

async function runSingleJob(jobId: string) {
  const job = db.prepare('SELECT * FROM production_jobs WHERE id = ?').get(jobId) as
    | {
        id: string;
        workspace_id: string;
        channel_id: string;
        script_id: string | null;
        topic_id: string | null;
        source_media_id: string | null;
        title: string;
        format: 'long' | 'short';
        aspect_ratio: '16:9' | '9:16';
        resolution: string;
        target_duration_sec: number;
        production_mode: string;
        asset_mode?: string;
        voice_name: string;
        burn_captions: number;
        editing_options_json?: string;
        status: string;
      }
    | undefined;

  if (!job) return;
  const channel = db.prepare('SELECT * FROM channels WHERE id = ?').get(job.channel_id) as
    | ChannelRecord
    | undefined;
  if (!channel) {
    updateJobProgress(jobId, { status: 'failed', error_message: 'Channel no longer exists.' });
    return;
  }

  let editingOpts: VideoEditingOptions = {};
  try {
    editingOpts = JSON.parse(job.editing_options_json || '{}') as VideoEditingOptions;
  } catch {
    editingOpts = {};
  }

  const jobWid = job.workspace_id || 'ws-founder';

  // Pre-execution gate BEFORE making any AI call or creating temp directories
  try {
    if (jobWid === 'ws-founder') {
      assertCanProduceFormat(job.format, { excludeJobId: jobId, isRerenderExistingJob: true });
    } else {
      assertWorkspacePlanQuota(jobWid, 'video', 1, { excludeJobId: jobId, isRerenderExistingJob: true });
    }
  } catch (err) {
    if (err instanceof ProductionLimitExceededError || err instanceof PlanQuotaError) {
      appendJobLog(jobId, `Paused before AI calls — QUOTA LIMIT REACHED: ${err.message}`);
      updateJobProgress(jobId, {
        status: 'paused',
        current_step: 'paused_limit',
        pause_reason: 'PRODUCTION_LIMIT_REACHED',
        error_message: err.message,
      });
      return;
    }
    throw err;
  }

  // Check if job still needs script/TTS AI calls and verify Google AI capacity can finish the job
  const existingScenesCount = (
    db.prepare(`SELECT COUNT(*) as c FROM job_scenes WHERE job_id = ?`).get(jobId) as { c: number }
  ).c;
  const pendingAudioCount = existingScenesCount
    ? (
        db
          .prepare(`SELECT COUNT(*) as c FROM job_scenes WHERE job_id = ? AND audio_status != 'done'`)
          .get(jobId) as { c: number }
      ).c
    : 1;
  if (!job.script_id || pendingAudioCount > 0) {
    const capCheck = checkCapacityForVideoCompletion({
      format: job.format,
      targetDurationSec: job.target_duration_sec,
      productionMode: job.production_mode,
      hasExistingScript: Boolean(job.script_id),
    });
    if (!capCheck.canComplete) {
      const blocker = capCheck.blocker!;
      const msg = `GOOGLE AI CAPACITY REACHED: ${blocker.reason}`;
      appendJobLog(jobId, `Paused before AI calls — ${msg}`);
      updateJobProgress(jobId, {
        status: 'paused',
        current_step: 'paused_capacity',
        pause_reason: 'GOOGLE_AI_CAPACITY_REACHED',
        retry_after_at: blocker.resetIso,
        error_message: msg,
      });
      return;
    }
  }

  const jobTempDir = path.join(STORAGE_PATHS.clips, `tmp_${jobId}`);
  const jobAudioDir = path.join(STORAGE_PATHS.audio, jobId);
  const jobClipDir = path.join(STORAGE_PATHS.clips, jobId);
  const jobImgDir = path.join(STORAGE_PATHS.images, jobId);
  fs.mkdirSync(jobTempDir, { recursive: true });
  fs.mkdirSync(jobAudioDir, { recursive: true });
  fs.mkdirSync(jobClipDir, { recursive: true });
  fs.mkdirSync(jobImgDir, { recursive: true });

  const [widthStr, heightStr] = (job.resolution || '1920x1080').split('x');
  const width = Number(widthStr) || (job.format === 'short' ? 1080 : 1920);
  const height = Number(heightStr) || (job.format === 'short' ? 1920 : 1080);

  try {
    updateJobProgress(jobId, {
      status: 'running',
      pause_reason: null,
      retry_after_at: null,
      started_at: new Date().toISOString(),
      error_message: null,
    });
    appendJobLog(jobId, `Started production worker (${job.format}, ${job.resolution}, mode: ${job.production_mode}).`);

    // Budget guard
    const monthlyBudget = getSetting<number>('monthly_budget_usd', 50);
    const autoPause = getSetting<boolean>('auto_pause_on_budget', true);
    const currentSpend = getMonthlySpendUsd();
    let effectiveMode = job.production_mode;
    if (autoPause && currentSpend >= monthlyBudget && (effectiveMode === 'veo' || effectiveMode === 'hybrid')) {
      effectiveMode = 'economy';
      appendJobLog(
        jobId,
        `Monthly budget cap ($${monthlyBudget.toFixed(2)}) reached (spend: $${currentSpend.toFixed(2)}). Switched automatically to Economy Motion Graphics mode.`
      );
    }

    // STEP 1: Ensure Script & Scenes exist
    let scriptId = job.script_id;
    let scriptMeta: GeneratedScriptPackage['metadata'] & {
      youtube_metadata?: GeneratedScriptPackage['youtube_metadata'];
      community_post?: GeneratedCommunityPost;
    } = {
      suggested_title: job.title,
      description: '',
      keywords: [],
      tags: [],
      hashtags: [],
      chapters: [],
    };
    let scheduledDateHint = '';
    let scriptFullText = '';
    const sceneRichMetaMap = new Map<
      number,
      {
        visual_layout?: string;
        visual_theme?: string;
        scene_badge?: string;
        diagram_points?: string[];
      }
    >();

    if (!scriptId) {
      updateJobProgress(jobId, { current_step: 'script', progress_pct: 8 });
      appendJobLog(jobId, 'Generating original script & creative scene direction via Gemini...');

      const topic = job.topic_id
        ? (db
            .prepare(
              `SELECT t.title, t.angle, t.pillar, t.category, t.is_funnel_hook, t.scheduled_date,
                      p.title as funnel_parent_title
               FROM topics t
               LEFT JOIN topics p ON p.id = t.funnel_parent_topic_id
               WHERE t.id = ?`
            )
            .get(job.topic_id) as
            | {
                title: string;
                angle: string;
                pillar?: string;
                category?: string;
                is_funnel_hook?: number;
                scheduled_date?: string;
                funnel_parent_title?: string | null;
              }
            | undefined)
        : undefined;

      scheduledDateHint = topic?.scheduled_date || '';
      const scheduledDayOfWeek = scheduledDateHint
        ? (['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const)[
            new Date(`${scheduledDateHint}T12:00:00Z`).getUTCDay()
          ]
        : undefined;

      const priorChannelVidCount = (
        db.prepare('SELECT COUNT(*) as c FROM videos WHERE channel_id = ?').get(channel.id) as { c: number }
      ).c;
      const computedSeed =
        typeof editingOpts.patternSeed === 'number'
          ? editingOpts.patternSeed
          : priorChannelVidCount + jobId.charCodeAt(jobId.length - 1);

      const generated = await generateFullScript(channel, {
        topicTitle: topic?.title || job.title,
        topicAngle: topic?.angle,
        format: job.format,
        targetDurationSec: job.target_duration_sec,
        patternSeed: computedSeed,
        pillarName: topic?.category || topic?.pillar || undefined,
        funnelParentTitle: topic?.funnel_parent_title || null,
        scheduledDayOfWeek,
      });

      for (const gs of generated.scenes || []) {
        sceneRichMetaMap.set(gs.scene_number, {
          visual_layout: gs.visual_layout,
          visual_theme: gs.visual_theme,
          scene_badge: gs.scene_badge,
          diagram_points: gs.diagram_points,
        });
      }

      scriptId = `scr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      scriptFullText = generated.scenes
        .map((s) => `[Scene ${s.scene_number}]\n${s.narration}`)
        .join('\n\n');
      scriptMeta = {
        ...generated.metadata,
        ...(generated.youtube_metadata ? { youtube_metadata: generated.youtube_metadata } : {}),
        ...(generated.community_post ? { community_post: generated.community_post } : {}),
      };

      const formatSpec = {
        format: generated.format || (job.format === 'short' ? 'SHORT' : 'LONG'),
        targetDurationSec: job.target_duration_sec,
        sceneCount: generated.scenes.length,
        chaptersCount: generated.metadata?.chapters?.length || 0,
      };

      db.prepare(`
        INSERT INTO scripts (
          id, workspace_id, channel_id, topic_id, title, format, script_type, target_duration_sec,
          hook, intro, conclusion, cta, full_text, scenes_json, metadata_json, pillar,
          community_post_json, format_spec_json, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_production')
      `).run(
        scriptId,
        job.workspace_id || 'ws-founder',
        channel.id,
        job.topic_id || null,
        generated.title || job.title,
        job.format,
        job.format === 'short' ? 'Vertical Short' : 'Documentary Explainer',
        job.target_duration_sec,
        generated.hook,
        generated.intro,
        generated.conclusion,
        generated.cta,
        scriptFullText,
        JSON.stringify(generated.scenes),
        JSON.stringify(scriptMeta),
        topic?.pillar || topic?.category || '',
        JSON.stringify(generated.community_post || {}),
        JSON.stringify(formatSpec)
      );

      updateJobProgress(jobId, { script_id: scriptId });
      populateJobScenes(jobId, generated.scenes);
      appendJobLog(jobId, `Script created with ${generated.scenes.length} varied production scenes.`);
    } else {
      const existingScript = db
        .prepare('SELECT * FROM scripts WHERE id = ?')
        .get(scriptId) as
        | {
            full_text: string;
            scenes_json: string;
            metadata_json: string;
          }
        | undefined;
      if (existingScript) {
        scriptFullText = existingScript.full_text;
        try {
          scriptMeta = JSON.parse(existingScript.metadata_json || '{}');
        } catch {
          // keep default
        }
        const parsedScenes = JSON.parse(existingScript.scenes_json || '[]') as Array<{
          scene_number: number;
          narration: string;
          visual_description: string;
          visual_prompt: string;
          visual_layout?: string;
          visual_theme?: string;
          scene_badge?: string;
          diagram_points?: string[];
          approximate_duration_sec: number;
          transition: string;
          subtitle_text: string;
        }>;
        for (const ps of parsedScenes) {
          sceneRichMetaMap.set(ps.scene_number, {
            visual_layout: ps.visual_layout,
            visual_theme: ps.visual_theme,
            scene_badge: ps.scene_badge,
            diagram_points: ps.diagram_points,
          });
        }
        populateJobScenes(jobId, parsedScenes);
      }
    }

    const scenes = db
      .prepare('SELECT * FROM job_scenes WHERE job_id = ? ORDER BY scene_number ASC')
      .all(jobId) as Array<{
      id: string;
      scene_number: number;
      narration_text: string;
      visual_description: string;
      visual_prompt: string;
      subtitle_text: string;
      duration_sec: number;
      transition: string;
      audio_path: string | null;
      audio_duration_sec: number | null;
      audio_status: string;
      visual_path: string | null;
      visual_type: string;
      visual_provider: string;
      visual_status: string;
    }>;

    if (scenes.length === 0) {
      throw new Error('No scenes available for production.');
    }

    // Check cancellation
    const isCancelled = () => {
      const st = (
        db.prepare('SELECT status FROM production_jobs WHERE id = ?').get(jobId) as
          | { status: string }
          | undefined
      )?.status;
      return st === 'cancelled' || st === 'paused';
    };

    // STEP 2: Quota-Smart Batched AI Narration (preserves already completed scenes on resume)
    updateJobProgress(jobId, { current_step: 'narration', progress_pct: 15 });
    const pendingAudioScenes = scenes.filter(
      (sc) => !(sc.audio_status === 'done' && sc.audio_path && fs.existsSync(sc.audio_path))
    );

    if (pendingAudioScenes.length > 0) {
      appendJobLog(
        jobId,
        `Generating AI voice narration (${job.voice_name}) for ${pendingAudioScenes.length} remaining scene(s) using quota-smart batching...`
      );

      // Group pending scenes into batches of max ~2200 chars / max 6 scenes per TTS call
      const batches: Array<typeof pendingAudioScenes> = [];
      let currentBatch: typeof pendingAudioScenes = [];
      let currentChars = 0;

      for (const sc of pendingAudioScenes) {
        const len = sc.narration_text.length;
        if (currentBatch.length > 0 && (currentChars + len > 2200 || currentBatch.length >= 6)) {
          batches.push(currentBatch);
          currentBatch = [];
          currentChars = 0;
        }
        currentBatch.push(sc);
        currentChars += len;
      }
      if (currentBatch.length > 0) batches.push(currentBatch);

      let completedAudioCount = scenes.length - pendingAudioScenes.length;

      for (let bIdx = 0; bIdx < batches.length; bIdx++) {
        if (isCancelled()) return;
        const batch = batches[bIdx];
        const batchCombinedWav = path.join(jobTempDir, `tts_batch_${bIdx + 1}.wav`);
        const combinedText = batch.map((s) => s.narration_text.trim()).join('\n\n... \n\n');

        try {
          await generateSceneTTS({
            text: combinedText,
            voiceName: job.voice_name,
            toneStyle: channel.voice_tone,
            outWavPath: batchCombinedWav,
            jobId,
            channelId: channel.id,
          });

          const outPaths = batch.map((sc) =>
            path.join(jobAudioDir, `scene_${String(sc.scene_number).padStart(2, '0')}.wav`)
          );
          const wordCounts = batch.map(
            (sc) => sc.narration_text.trim().split(/\s+/).filter(Boolean).length || 1
          );

          const segDurations = await splitWavIntoSceneSegments({
            combinedWavPath: batchCombinedWav,
            sceneWordCounts: wordCounts,
            outWavPaths: outPaths,
          });

          for (let k = 0; k < batch.length; k++) {
            const sc = batch[k];
            const wavPath = outPaths[k];
            const actualDur = Math.max(2.0, segDurations[k]);
            db.prepare(`
              UPDATE job_scenes
              SET audio_path = ?, audio_duration_sec = ?, audio_status = 'done', error_message = NULL, updated_at = datetime('now')
              WHERE id = ?
            `).run(wavPath, actualDur, sc.id);
            sc.audio_path = wavPath;
            sc.audio_duration_sec = actualDur;
            sc.audio_status = 'done';
            completedAudioCount++;
          }
        } catch (err) {
          if (err instanceof QuotaPausedError) {
            for (const sc of batch) {
              db.prepare(`UPDATE job_scenes SET audio_status = 'pending', error_message = ? WHERE id = ?`).run(
                err.message,
                sc.id
              );
            }
            throw err;
          }
          const msg = err instanceof Error ? err.message : String(err);
          for (const sc of batch) {
            db.prepare(`UPDATE job_scenes SET audio_status = 'failed', error_message = ? WHERE id = ?`).run(
              msg,
              sc.id
            );
          }
          throw new Error(`Narration failed on scene ${batch[0].scene_number}: ${msg}`);
        }

        const pct = 15 + Math.round((completedAudioCount / scenes.length) * 25);
        updateJobProgress(jobId, { progress_pct: pct });
      }
    }

    // STEP 3: Per-Scene Multi-Source Visual Engine (Skipped in light audio_kit mode)
    const isAudioKitOnly = job.asset_mode === 'audio_kit';
    const providersUsed = new Set<string>();
    const usedAssetUrls = new Set<string>();
    const assetLicenses: Array<{
      provider: string;
      licenseName: string;
      commercialUsePermitted: boolean;
      attributionRequired: boolean;
      attributionText?: string;
      sourceUrl?: string;
    }> = [];
    let firstSceneImagePath: string | undefined;

    if (isAudioKitOnly) {
      providersUsed.add('audio-kit-tts');
      assetLicenses.push({
        provider: 'audio-kit-tts',
        licenseName: '100% Original Creator Voiceover + Procedural Audio Bed + SVG Thumbnail Art',
        commercialUsePermitted: true,
        attributionRequired: false,
      });
      updateJobProgress(jobId, {
        current_step: 'audio_kit',
        progress_pct: 68,
        completed_scenes: scenes.length,
        visual_provider_used: 'audio-kit-tts',
      });
      appendJobLog(
        jobId,
        'Audio + YouTube Upload Kit mode active: preparing normalized MP3 narration, SRT/VTT captions, thumbnails, and SEO schedule pack.'
      );
    } else {
      updateJobProgress(jobId, { current_step: 'visuals', progress_pct: 42 });
      appendJobLog(jobId, `Generating scene visuals via Multi-Source Engine (mode: ${effectiveMode})...`);

      const sourceMedia = job.source_media_id
        ? (db.prepare('SELECT * FROM media_assets WHERE id = ?').get(job.source_media_id) as MediaAssetRecord | undefined)
        : undefined;

      for (let i = 0; i < scenes.length; i++) {
        if (isCancelled()) return;
        const sc = scenes[i];
        const sceneDur = sc.audio_duration_sec || sc.duration_sec || 6;
        const clipPath = path.join(jobClipDir, `scene_${String(sc.scene_number).padStart(2, '0')}.mp4`);

        if (sc.visual_status === 'done' && sc.visual_path && fs.existsSync(sc.visual_path)) {
          providersUsed.add(sc.visual_provider);
          db.prepare('UPDATE production_jobs SET completed_scenes = ? WHERE id = ?').run(i + 1, jobId);
          continue;
        }

        const richMeta = sceneRichMetaMap.get(sc.scene_number);

        const selection = await selectBestSceneVisual({
        jobId,
        workspaceId: job.workspace_id || 'ws-founder',
        channel,
        effectiveMode,
        format: job.format,
        aspectRatio: job.aspect_ratio,
        width,
        height,
        sceneNumber: sc.scene_number,
        totalScenes: scenes.length,
        sceneDurationSec: sceneDur,
        visualDescription: sc.visual_description,
        visualPrompt: sc.visual_prompt,
        visualLayout: richMeta?.visual_layout,
        visualTheme: richMeta?.visual_theme,
        sceneBadge: richMeta?.scene_badge,
        diagramPoints: richMeta?.diagram_points,
        sourceMedia,
        usedAssetUrls,
        jobTempDir,
        jobImgDir,
        outClipPath: clipPath,
        onLog: (msg) => appendJobLog(jobId, msg),
      });

      if (selection.generatedImagePath && !firstSceneImagePath) {
        firstSceneImagePath = selection.generatedImagePath;
      }

      let rendered = selection.rendered;
      let usedProvider = selection.usedProvider;
      let usedType = selection.usedType;

      // Guaranteed Creative Visual Director Motion Graphics & Vector Illustration Renderer
      if (!rendered) {
        const headline =
          sc.subtitle_text.length > 6 && sc.subtitle_text.length < 95
            ? sc.subtitle_text
            : sc.visual_description.split('.')[0] || job.title;
        await renderMotionGraphicsSceneClip({
          sceneNumber: sc.scene_number,
          totalScenes: scenes.length,
          channelName: channel.name,
          niche: channel.niche,
          nicheStyle: channel.niche_style,
          headline,
          description: sc.visual_description || sc.narration_text.slice(0, 140),
          visualPrompt: sc.visual_prompt,
          visualLayout: richMeta?.visual_layout,
          visualTheme: richMeta?.visual_theme,
          sceneBadge: richMeta?.scene_badge,
          diagramPoints: richMeta?.diagram_points,
          durationSec: sceneDur,
          width,
          height,
          primaryColor: channel.primary_color || '#3B82F6',
          outPath: clipPath,
          tempDir: jobTempDir,
        });
        rendered = true;
        usedProvider = 'creative-visual-director';
        usedType = richMeta?.visual_layout || 'motion_graphics';
      }

      assetLicenses.push({
        provider: usedProvider,
        licenseName: selection.licenseName,
        commercialUsePermitted: selection.commercialUsePermitted,
        attributionRequired: selection.attributionRequired,
        attributionText: selection.attributionText,
        sourceUrl: selection.sourceUrl,
      });

      providersUsed.add(usedProvider);
      db.prepare(`
        UPDATE job_scenes
        SET visual_path = ?, visual_type = ?, visual_provider = ?, visual_status = 'done', error_message = NULL, updated_at = datetime('now')
        WHERE id = ?
      `).run(clipPath, usedType, usedProvider, sc.id);

      sc.visual_path = clipPath;
      sc.visual_provider = usedProvider;
      sc.visual_status = 'done';

        const pct = 42 + Math.round(((i + 1) / scenes.length) * 32);
        updateJobProgress(jobId, {
          completed_scenes: i + 1,
          progress_pct: pct,
          visual_provider_used: Array.from(providersUsed).join(', '),
        });
      }
    }

    if (isCancelled()) return;

    // STEP 4: Synchronized Subtitles
    updateJobProgress(jobId, { current_step: 'subtitles', progress_pct: 76 });
    const srtPath = path.join(STORAGE_PATHS.subtitles, `${jobId}.srt`);
    const vttPath = path.join(STORAGE_PATHS.subtitles, `${jobId}.vtt`);
    const assPath = path.join(STORAGE_PATHS.subtitles, `${jobId}.ass`);

    buildSynchronizedSubtitles({
      scenes: scenes.map((s) => ({
        narrationText: s.narration_text,
        actualDurationSec: s.audio_duration_sec || s.duration_sec,
      })),
      srtPath,
      vttPath,
      assPath,
      width,
      height,
    });
    appendJobLog(jobId, 'Generated synchronized SRT, WebVTT, and ASS caption tracks.');

    // STEP 5: Audio Normalization, Mixing & Standalone Master MP3 Export
    updateJobProgress(jobId, { current_step: 'audio_mix', progress_pct: 80 });
    const totalDurationSec = scenes.reduce((sum, s) => sum + (s.audio_duration_sec || s.duration_sec), 0);
    const masterAudioPath = path.join(jobAudioDir, `${jobId}_master.m4a`);
    const masterMp3Path = path.join(jobAudioDir, `${jobId}_master.mp3`);
    const ambientEnabled =
      editingOpts.ambientMusicOverride !== undefined
        ? Boolean(editingOpts.ambientMusicOverride)
        : getSetting<boolean>('ambient_music_enabled', true);

    await processAndMixAudio({
      sceneWavPaths: scenes.map((s) => s.audio_path!).filter(Boolean),
      totalDurationSec,
      addAmbientBed: ambientEnabled,
      outAudioPath: masterAudioPath,
      tempDir: jobTempDir,
    });
    await convertAudioToMp3(masterAudioPath, masterMp3Path);
    appendJobLog(
      jobId,
      ambientEnabled
        ? 'Normalized narration audio (EBU R128), mixed copyright-free ambient bed, and exported master MP3.'
        : 'Normalized narration audio (EBU R128) and exported standalone master MP3.'
    );

    // STEP 6: FFmpeg Final Video Assembly (+ optional precision trim editing, skipped in audio_kit mode)
    const safeSlug = job.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);
    let outMp4Path = '';

    if (!isAudioKitOnly) {
      updateJobProgress(jobId, { current_step: 'editing', progress_pct: 86 });
      outMp4Path = path.join(STORAGE_PATHS.renders, `${jobId}_${safeSlug || 'video'}.mp4`);

      await assembleFinalVideo({
        sceneClips: scenes.map((s) => s.visual_path!).filter(Boolean),
        masterAudioPath,
        assPath,
        srtPath,
        burnCaptions: job.burn_captions === 1 || job.format === 'short',
        outMp4Path,
        tempDir: jobTempDir,
      });

      const trimStart = Math.max(0, Number(editingOpts.trimStartSec || 0));
      const trimEnd = Math.max(0, Number(editingOpts.trimEndSec || 0));
      if (trimStart > 0 || (trimEnd > 0 && trimEnd > trimStart + 3)) {
        const trimmedTmp = path.join(jobTempDir, `${jobId}_trimmed.mp4`);
        const trimArgs = ['-y'];
        if (trimStart > 0) trimArgs.push('-ss', String(trimStart));
        trimArgs.push('-i', outMp4Path);
        if (trimEnd > trimStart + 3) {
          trimArgs.push('-t', String(Number((trimEnd - trimStart).toFixed(2))));
        }
        trimArgs.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', trimmedTmp);
        await runFfmpeg(trimArgs);
        fs.renameSync(trimmedTmp, outMp4Path);
        appendJobLog(jobId, `Applied video trim edit (${trimStart}s -> ${trimEnd > 0 ? `${trimEnd}s` : 'end'}).`);
      }

      appendJobLog(jobId, 'Rendered final H.264/AAC MP4 container with synchronized captions.');
    }

    // STEP 7: Thumbnail Generation
    updateJobProgress(jobId, { current_step: 'thumbnail', progress_pct: 92 });
    const thumbPngPath = path.join(STORAGE_PATHS.thumbnails, `${jobId}.png`);
    const thumbJpgPath = path.join(STORAGE_PATHS.thumbnails, `${jobId}.jpg`);
    const thumbTitleText =
      channel.id === FINANCE_CHANNEL_ID && scriptMeta.youtube_metadata?.thumbnail_overlay_text
        ? scriptMeta.youtube_metadata.thumbnail_overlay_text
        : scriptMeta.suggested_title || job.title;

    await generateThumbnails({
      title: thumbTitleText,
      channelName: channel.name,
      niche: channel.niche,
      nicheStyle: channel.niche_style,
      primaryColor: channel.primary_color || '#3B82F6',
      backdropImagePath: firstSceneImagePath,
      isVertical: job.format === 'short',
      outPngPath: thumbPngPath,
      outJpgPath: thumbJpgPath,
      tempDir: jobTempDir,
    });
    appendJobLog(jobId, 'Generated high-contrast PNG and JPG thumbnails matching video niche.');

    // STEP 8: Metadata Package & ZIP Bundle
    updateJobProgress(jobId, { current_step: 'metadata_package', progress_pct: 95 });
    const scriptTxtPath = path.join(STORAGE_PATHS.packages, `${jobId}_script.txt`);
    const descTxtPath = path.join(STORAGE_PATHS.packages, `${jobId}_description.txt`);
    const metaJsonPath = path.join(STORAGE_PATHS.packages, `${jobId}_metadata.json`);
    const zipPath = path.join(STORAGE_PATHS.packages, `${jobId}_package.zip`);

    fs.writeFileSync(scriptTxtPath, scriptFullText || scenes.map((s) => s.narration_text).join('\n\n'), 'utf8');
    const descriptionBody = [
      scriptMeta.suggested_title || job.title,
      '',
      scriptMeta.description || '',
      '',
      scriptMeta.chapters?.length
        ? 'CHAPTERS:\n' + scriptMeta.chapters.map((c) => `${c.timestamp} ${c.title}`).join('\n')
        : '',
      '',
      scriptMeta.hashtags?.length ? scriptMeta.hashtags.join(' ') : '',
    ]
      .filter((line) => line !== undefined)
      .join('\n');
    fs.writeFileSync(descTxtPath, descriptionBody, 'utf8');
    fs.writeFileSync(metaJsonPath, JSON.stringify(scriptMeta, null, 2), 'utf8');

    // STEP 9: Automated Quality Control
    updateJobProgress(jobId, { current_step: 'qc', progress_pct: 97 });
    const qcReport = isAudioKitOnly
      ? await runAudioKitQualityControl({
          mp3Path: masterMp3Path,
          thumbnailPngPath: thumbPngPath,
          thumbnailJpgPath: thumbJpgPath,
          srtPath,
        })
      : await runQualityControl({
          mp4Path: outMp4Path,
          thumbnailPngPath: thumbPngPath,
          thumbnailJpgPath: thumbJpgPath,
          srtPath,
          expectedWidth: width,
          expectedHeight: height,
          expectedScenes: scenes.length,
          sceneClipPaths: scenes.map((s) => s.visual_path!).filter(Boolean),
        });

    if (!qcReport.passed) {
      const reason = qcReport.failureReasons.join(' | ');
      appendJobLog(jobId, `Quality Control FAILED: ${reason}`);
      updateJobProgress(jobId, {
        status: 'failed',
        current_step: 'qc_failed',
        error_message: `QC failed: ${reason}`,
      });
      revertOrphanedInProductionStatus(job.topic_id, scriptId, jobId);
      return;
    }

    // STEP 9B: Mandatory YouTube Policy Compliance & Content Integrity Report
    updateJobProgress(jobId, { current_step: 'policy_audit', progress_pct: 98 });
    const policyReport = runPolicyComplianceAudit({
      channelId: channel.id,
      channelName: channel.name,
      channelNiche: channel.niche,
      scriptId: scriptId || null,
      title: scriptMeta.suggested_title || job.title,
      format: job.format,
      fullText: scriptFullText || scenes.map((s) => s.narration_text).join('\n\n'),
      description: descriptionBody,
      sceneCount: scenes.length,
      providersUsed: Array.from(providersUsed),
      voiceName: job.voice_name,
      assetLicenses,
    });

    const policyReportTxtPath = path.join(STORAGE_PATHS.packages, `${jobId}_policy_report.txt`);
    fs.writeFileSync(
      policyReportTxtPath,
      formatPolicyReportText(scriptMeta.suggested_title || job.title, policyReport),
      'utf8'
    );

    if (policyReport.status === 'failed') {
      const reason = policyReport.failureReasons.join(' | ');
      appendJobLog(jobId, `Policy Compliance FAILED: ${reason}`);
      updateJobProgress(jobId, {
        status: 'failed',
        current_step: 'policy_failed',
        error_message: `Policy compliance failed: ${reason}`,
      });
      revertOrphanedInProductionStatus(job.topic_id, scriptId, jobId);
      return;
    }

    appendJobLog(jobId, `Pre-Download Policy Report: ${policyReport.statusLabel}`);

    const limitsCfg = getProductionLimitsConfig();
    const tz = limitsCfg.timezone || 'Africa/Lagos';
    const productionDate = formatDateInTimezone(new Date(), tz);
    const companion = buildUploadCompanion({
      title: scriptMeta.suggested_title || job.title,
      channelName: channel.name,
      channelNiche: channel.niche,
      channelNicheStyle: channel.niche_style,
      channelRegion: channel.region,
      format: job.format,
      metadata: scriptMeta,
      providersUsed: Array.from(providersUsed),
      voiceName: job.voice_name,
      policyReport,
      productionDate,
    });

    const checklistTxtPath = path.join(STORAGE_PATHS.packages, `${jobId}_upload_checklist.txt`);
    const mediaProbePath = isAudioKitOnly ? masterMp3Path : outMp4Path;
    const mp4Info = await getMediaInfo(mediaProbePath);
    const existingVidRow = db
      .prepare(`SELECT id FROM videos WHERE job_id = ?`)
      .get(jobId) as { id: string } | undefined;
    const videoId = existingVidRow?.id || `vid-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    fs.writeFileSync(
      checklistTxtPath,
      formatUploadChecklistText({
        dateLabel: productionDate,
        channelName: channel.name,
        items: [
          {
            videoId,
            title: scriptMeta.suggested_title || job.title,
            format: job.format,
            durationSec: mp4Info.durationSec,
            companion,
          },
        ],
      }),
      'utf8'
    );

    const zipEntries: Array<{ src: string; name: string }> = [
      ...(outMp4Path ? [{ src: outMp4Path, name: `${safeSlug || 'video'}.mp4` }] : []),
      { src: masterMp3Path, name: `${safeSlug || 'audio'}.mp3` },
      { src: thumbPngPath, name: 'thumbnail.png' },
      { src: thumbJpgPath, name: 'thumbnail.jpg' },
      { src: srtPath, name: 'subtitles.srt' },
      { src: vttPath, name: 'subtitles.vtt' },
      { src: scriptTxtPath, name: 'script.txt' },
      { src: descTxtPath, name: 'description.txt' },
      { src: metaJsonPath, name: 'metadata.json' },
      { src: policyReportTxtPath, name: 'policy_report.txt' },
      { src: checklistTxtPath, name: 'upload_checklist.txt' },
    ];
    await createZipPackage(zipPath, zipEntries);

    const totalJobCost = (
      db
        .prepare('SELECT COALESCE(SUM(cost_usd), 0) as c FROM cost_logs WHERE job_id = ?')
        .get(jobId) as { c: number }
    ).c;

    const productionMonth = productionDate.slice(0, 7);

    // Final atomic check right before DB commit (exempts re-render of same existing job_id)
    const commitVideoTx = db.transaction(() => {
      if (jobWid === 'ws-founder') {
        assertCanProduceFormat(job.format, { excludeJobId: jobId, isRerenderExistingJob: true });
      } else {
        assertWorkspacePlanQuota(jobWid, 'video', 1, { excludeJobId: jobId, isRerenderExistingJob: true });
      }

      if (existingVidRow) {
        db.prepare(`
          UPDATE videos SET
            title = ?, duration_sec = ?, file_size_bytes = ?, mp4_path = ?, master_audio_path = ?, production_mode = ?,
            thumbnail_png_path = ?, thumbnail_jpg_path = ?, subtitle_srt_path = ?,
            subtitle_vtt_path = ?, script_txt_path = ?, metadata_json_path = ?,
            description_txt_path = ?, package_zip_path = ?, visual_provider = ?,
            metadata_json = ?, qc_passed = 1, qc_report_json = ?,
            policy_status = ?, policy_report_json = ?, policy_report_txt_path = ?,
            companion_json = ?, actual_cost_usd = ?, source_media_id = ?, licensing_summary_json = ?
          WHERE id = ?
        `).run(
          scriptMeta.suggested_title || job.title,
          mp4Info.durationSec,
          mp4Info.fileSizeBytes,
          outMp4Path,
          masterMp3Path,
          isAudioKitOnly ? 'audio_kit' : 'video',
          thumbPngPath,
          thumbJpgPath,
          srtPath,
          vttPath,
          scriptTxtPath,
          metaJsonPath,
          descTxtPath,
          zipPath,
          Array.from(providersUsed).join(', ') || 'ffmpeg-motion-graphics',
          JSON.stringify(scriptMeta),
          JSON.stringify(qcReport),
          policyReport.status,
          JSON.stringify(policyReport),
          policyReportTxtPath,
          JSON.stringify(companion),
          Number(totalJobCost.toFixed(4)),
          job.source_media_id || null,
          JSON.stringify({ assets: assetLicenses }),
          videoId
        );
      } else {
        db.prepare(`
          INSERT INTO videos (
            id, workspace_id, job_id, channel_id, script_id, title, format, aspect_ratio, resolution,
            duration_sec, file_size_bytes, mp4_path, master_audio_path, production_mode,
            thumbnail_png_path, thumbnail_jpg_path,
            subtitle_srt_path, subtitle_vtt_path, script_txt_path, metadata_json_path,
            description_txt_path, package_zip_path, visual_provider, voice_name,
            metadata_json, qc_passed, qc_report_json, policy_status, policy_report_json,
            policy_report_txt_path, production_date, companion_json,
            actual_cost_usd, production_month, preserved, source_media_id, licensing_summary_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        `).run(
          videoId,
          job.workspace_id || 'ws-founder',
          jobId,
          channel.id,
          scriptId,
          scriptMeta.suggested_title || job.title,
          job.format,
          job.aspect_ratio,
          isAudioKitOnly ? 'audio-mp3' : `${mp4Info.width}x${mp4Info.height}`,
          mp4Info.durationSec,
          mp4Info.fileSizeBytes,
          outMp4Path,
          masterMp3Path,
          isAudioKitOnly ? 'audio_kit' : 'video',
          thumbPngPath,
          thumbJpgPath,
          srtPath,
          vttPath,
          scriptTxtPath,
          metaJsonPath,
          descTxtPath,
          zipPath,
          Array.from(providersUsed).join(', ') || 'ffmpeg-motion-graphics',
          job.voice_name,
          JSON.stringify(scriptMeta),
          JSON.stringify(qcReport),
          policyReport.status,
          JSON.stringify(policyReport),
          policyReportTxtPath,
          productionDate,
          JSON.stringify(companion),
          Number(totalJobCost.toFixed(4)),
          productionMonth,
          job.source_media_id || null,
          JSON.stringify({ assets: assetLicenses })
        );
      }
    });

    commitVideoTx.immediate();

    if (scriptId) {
      db.prepare(`UPDATE scripts SET status = 'completed', updated_at = datetime('now') WHERE id = ?`).run(
        scriptId
      );
    }
    if (job.topic_id) {
      db.prepare(`UPDATE topics SET status = 'produced' WHERE id = ?`).run(job.topic_id);
    }
    db.prepare(
      `UPDATE topics SET status = 'produced'
       WHERE workspace_id = ? AND (lower(title) = lower(?) OR lower(title) = lower(?))`
    ).run(jobWid, job.title, scriptMeta.suggested_title || job.title);
    db.prepare(`UPDATE release_calendar SET status = 'produced', video_id = ? WHERE job_id = ?`).run(
      videoId,
      jobId
    );
    db.prepare(
      `UPDATE release_calendar SET status = 'produced', video_id = ?
       WHERE workspace_id = ? AND status IN ('planned', 'queued') AND (lower(title) = lower(?) OR lower(title) = lower(?))`
    ).run(videoId, jobWid, job.title, scriptMeta.suggested_title || job.title);

    appendJobLog(jobId, `Quality Control & Policy Audit PASSED (${policyReport.statusLabel}). Package published to Download Centre (${videoId}).`);

    // Schedule companion YouTube Community Post (Tue/Thu POLL or Sun IMAGE_TEASER)
    if (channel.id === FINANCE_CHANNEL_ID && scriptMeta.community_post && scriptId) {
      try {
        const cpId = enqueueCommunityPostFromScript({
          workspaceId: jobWid,
          channelId: channel.id,
          scriptId,
          videoId,
          imagePath: thumbJpgPath || thumbPngPath,
          scheduledDateHint: scheduledDateHint || undefined,
          communityPost: scriptMeta.community_post,
        });
        appendJobLog(jobId, `Scheduled Wealth Mechanics Community Post (${cpId}) at 15:00 WAT window.`);
      } catch (cpErr: unknown) {
        appendJobLog(jobId, `Community post queue note: ${cpErr instanceof Error ? cpErr.message : String(cpErr)}`);
      }
    }

    updateJobProgress(jobId, {
      status: 'completed',
      current_step: 'completed',
      progress_pct: 100,
      actual_cost_usd: Number(totalJobCost.toFixed(4)),
      visual_provider_used: Array.from(providersUsed).join(', '),
      completed_at: new Date().toISOString(),
    });

    // Automated post-render YouTube Data API v3 uploader (Env Refresh Token OR DB OAuth auto-upload)
    if (!isAudioKitOnly && outMp4Path) {
      const envAuth = getEnvOAuthReadiness();
      const envAutoEnabled =
        envAuth.silentEnvAuthReady && process.env.FINANCE_AUTOPILOT_ENABLED !== 'false';

      const ytConn = db
        .prepare(
          `SELECT id, auto_upload_enabled, default_privacy, scopes
           FROM youtube_connections
           WHERE workspace_id = ? AND channel_id = ? AND connected = 1`
        )
        .get(jobWid, channel.id) as
        | { id: string; auto_upload_enabled: number; default_privacy: string; scopes: string }
        | undefined;

      const dbAutoEnabled = Boolean(
        ytConn && ytConn.auto_upload_enabled === 1 && String(ytConn.scopes || '').includes('youtube.upload')
      );

      if (envAutoEnabled || dbAutoEnabled) {
        try {
          appendJobLog(
            jobId,
            `Triggering automated YouTube Data API v3 resumable upload (${envAutoEnabled ? `env:${envAuth.defaultPrivacy}` : 'db-oauth'})...`
          );
          const priv = envAutoEnabled
            ? envAuth.defaultPrivacy
            : ytConn?.default_privacy === 'private' ||
                ytConn?.default_privacy === 'unlisted' ||
                ytConn?.default_privacy === 'public'
              ? ytConn.default_privacy
              : 'scheduled';

          const upRes = await uploadVideoToYouTube({
            workspaceId: jobWid,
            videoId,
            privacyMode: priv,
          });
          appendJobLog(
            jobId,
            `YouTube Auto-Upload complete: ${upRes.youtubeVideoId} (${upRes.privacyStatusSent}${upRes.scheduledPublishAtUtc ? `, publishAt ${upRes.scheduledPublishAtUtc}` : ''}, quota ${upRes.quotaUnitsSpent} units)`
          );
        } catch (ytErr: unknown) {
          appendJobLog(
            jobId,
            `YouTube Auto-Upload note (MP4 safely stored in Download Centre): ${ytErr instanceof Error ? ytErr.message : String(ytErr)}`
          );
        }
      }
    }

    if (channel.id === FINANCE_CHANNEL_ID && process.env.FINANCE_AUTOPILOT_ENABLED !== 'false') {
      setImmediate(() => {
        refillFinanceTopicQueueIfNeeded(jobWid).catch((err) =>
          console.warn('[FinanceScheduler] Post-render refill check warning:', err)
        );
      });
    }
  } catch (err: unknown) {
    if (err instanceof ProductionLimitExceededError) {
      appendJobLog(jobId, `PAUSED — PRODUCTION LIMIT REACHED: ${err.message}`);
      updateJobProgress(jobId, {
        status: 'paused',
        current_step: 'paused_limit',
        pause_reason: 'PRODUCTION_LIMIT_REACHED',
        error_message: err.message,
      });
    } else if (err instanceof QuotaPausedError) {
      appendJobLog(jobId, `PAUSED — GOOGLE AI CAPACITY REACHED: ${err.message}`);
      updateJobProgress(jobId, {
        status: 'paused',
        current_step: 'paused_capacity',
        pause_reason: 'GOOGLE_AI_CAPACITY_REACHED',
        retry_after_at: err.retryAfterAt,
        error_message: err.message,
      });
    } else {
      const msg = err instanceof Error ? err.message : String(err);
      appendJobLog(jobId, `ERROR: ${msg}`);
      updateJobProgress(jobId, {
        status: 'failed',
        error_message: msg,
      });
      revertOrphanedInProductionStatus(job.topic_id, job.script_id, jobId);
    }
  } finally {
    // Cleanup only temporary scratch files; preserve scene audio/clips and final renders
    try {
      fs.rmSync(jobTempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

export async function processQueueTick() {
  const maxConcurrent = Math.max(1, getSetting<number>('max_concurrent_jobs', 1));
  if (activeJobIds.size >= maxConcurrent) return;

  const slots = maxConcurrent - activeJobIds.size;
  const queuedJobs = db
    .prepare(
      `SELECT id FROM production_jobs
       WHERE status = 'queued'
         AND (scheduled_for IS NULL OR scheduled_for = '' OR datetime(scheduled_for) <= datetime('now'))
       ORDER BY created_at ASC LIMIT ?`
    )
    .all(slots) as Array<{ id: string }>;

  for (const job of queuedJobs) {
    if (activeJobIds.has(job.id)) continue;
    activeJobIds.add(job.id);
    runSingleJob(job.id)
      .catch((e) => console.error('Worker error for job', job.id, e))
      .finally(() => {
        activeJobIds.delete(job.id);
        setImmediate(() => processQueueTick());
      });
  }
}

export function startBackgroundWorker() {
  syncTopicAndCalendarStatuses();
  // Recover interrupted jobs from previous server process
  const interrupted = db
    .prepare(`SELECT id FROM production_jobs WHERE status = 'running'`)
    .all() as Array<{ id: string }>;
  for (const j of interrupted) {
    appendJobLog(j.id, 'Server restarted; resuming interrupted production job from last completed scene.');
    db.prepare(`UPDATE production_jobs SET status = 'queued' WHERE id = ?`).run(j.id);
  }

  if (workerTimer) clearInterval(workerTimer);
  workerTimer = setInterval(() => {
    processQueueTick();
  }, 5000);
  setImmediate(() => processQueueTick());
}
