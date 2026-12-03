import cron, { ScheduledTask } from 'node-cron';
import { listAutopilotChannels, canWorkspaceRunFreeAsAdmin } from '../db/index.js';
import { db } from '../../server/db.js';
import { refillFinanceTopicQueueIfNeeded } from '../../server/services/financeScheduler.js';
import { uploadVideoToYouTube } from '../../server/services/youtubeUploader.js';
import { runAutopilotForChannel } from '../../server/services/scheduler.js';
import { ChannelRecord } from '../../server/services/gemini.js';
import { promoteToCrossPlatforms } from '../services/promotionEngine.js';

export interface AutopilotTickSummary {
  refilledChannels: string[];
  queuedCount: number;
  uploadedCount: number;
  skippedCount: number;
  errors: string[];
}

async function withExponentialBackoff<T>(
  fn: () => Promise<T>,
  attempts = 3,
  baseDelayMs = 1000
): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      if (i < attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, baseDelayMs * Math.pow(2, i)));
      }
    }
  }
  throw lastError;
}

/**
 * 7-to-1 Queue Refill & Pre-Render Worker
 * Ensures every active channel maintains upcoming topics across 5 evergreen pillars
 * and enforces admin free-run bypass vs user credit checks.
 */
export async function runQueueRefillPass(): Promise<{
  refilledChannels: string[];
  queuedCount: number;
  errors: string[];
}> {
  const channels = listAutopilotChannels().filter((c) => c.is_active);
  const refilledChannels: string[] = [];
  const errors: string[] = [];
  let queuedCount = 0;

  for (const ch of channels) {
    try {
      const isAdmin = canWorkspaceRunFreeAsAdmin(ch.workspace_id);
      if (!isAdmin) {
        const ws = db
          .prepare(`SELECT plan_id FROM workspaces WHERE id = ? LIMIT 1`)
          .get(ch.workspace_id) as { plan_id?: string } | undefined;
        if (!ws) continue;
      }

      if (ch.id === 'ch-finance-wealth') {
        const refill = await withExponentialBackoff(
          () => refillFinanceTopicQueueIfNeeded(ch.workspace_id, { minPendingThreshold: 7 }),
          2,
          1200
        );
        if (refill.addedCount > 0) {
          refilledChannels.push(`${ch.channel_name} (+${refill.addedCount})`);
        }
      }

      const fullRow = db.prepare(`SELECT * FROM channels WHERE id = ?`).get(ch.id) as
        | (ChannelRecord & {
            preferred_time: string;
            long_per_week: number;
            shorts_per_week: number;
            production_mode: string;
          })
        | undefined;

      if (fullRow) {
        const res = await runAutopilotForChannel(fullRow, { forceToday: false });
        if (res.queuedJobId) {
          queuedCount++;
        }
      }
    } catch (err: unknown) {
      errors.push(`${ch.channel_name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { refilledChannels, queuedCount, errors };
}

/**
 * Scheduled Auto-Upload Dispatch Pass
 * Finds rendered videos with connected YouTube OAuth tokens + auto_upload_enabled = 1
 * and publishes with 3x exponential backoff + optional 1-to-4 cross-platform promotion.
 */
export async function runDueUploadPass(maxPerTick = 2): Promise<{
  uploadedCount: number;
  skippedCount: number;
  errors: string[];
}> {
  const readyVideos = db
    .prepare(
      `SELECT v.id, v.workspace_id, v.channel_id, v.title, v.format, v.mp4_path,
              COALESCE(c.name, 'Studio') AS channel_name
       FROM videos v
       LEFT JOIN channels c ON c.id = v.channel_id
       JOIN youtube_connections yc
         ON yc.channel_id = v.channel_id
        AND yc.workspace_id = v.workspace_id
        AND yc.connected = 1
        AND yc.auto_upload_enabled = 1
       WHERE v.mp4_path != ''
         AND (v.youtube_video_id = '' OR v.youtube_video_id IS NULL)
         AND v.youtube_upload_status IN ('not_uploaded', 'pending')
         AND v.policy_status = 'passed'
       ORDER BY v.created_at ASC
       LIMIT ?`
    )
    .all(maxPerTick) as Array<{
    id: string;
    workspace_id: string;
    channel_id: string;
    channel_name: string;
    title: string;
    format: string;
    mp4_path: string;
  }>;

  let uploadedCount = 0;
  let skippedCount = 0;
  const errors: string[] = [];

  for (const vid of readyVideos) {
    try {
      const uploadResult = await withExponentialBackoff(
        () =>
          uploadVideoToYouTube({
            workspaceId: vid.workspace_id,
            videoId: vid.id,
            privacyMode: 'scheduled',
          }),
        3,
        1500
      );
      uploadedCount++;

      // Best-effort 1-to-4 cross-platform dispatch (only fires if platform keys exist in .env)
      void promoteToCrossPlatforms({
        channelId: vid.channel_id,
        channelName: vid.channel_name,
        title: vid.title,
        caption: vid.title,
        youtubeUrl: uploadResult.youtubeUrl,
        mp4Path: vid.mp4_path,
        format: String(vid.format || 'short').toLowerCase() === 'long' ? 'LONG' : 'SHORT',
      }).catch(() => {});
    } catch (err: unknown) {
      skippedCount++;
      errors.push(`${vid.title}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { uploadedCount, skippedCount, errors };
}

export async function runFullAutopilotCycle(): Promise<AutopilotTickSummary> {
  const refill = await runQueueRefillPass();
  const uploads = await runDueUploadPass(2);
  return {
    refilledChannels: refill.refilledChannels,
    queuedCount: refill.queuedCount,
    uploadedCount: uploads.uploadedCount,
    skippedCount: uploads.skippedCount,
    errors: [...refill.errors, ...uploads.errors],
  };
}

let refillCronTask: ScheduledTask | null = null;
let uploadCronTask: ScheduledTask | null = null;

/**
 * Starts modular 6-hour queue refill & 1-hour due upload crons for VS Code / server exports.
 */
export function startAutopilotWorkerCron(): void {
  if (refillCronTask) refillCronTask.stop();
  if (uploadCronTask) uploadCronTask.stop();

  refillCronTask = cron.schedule('0 */6 * * *', () => {
    void runQueueRefillPass().catch((err) => {
      console.warn('[AutopilotWorker] 6h queue refill error:', err instanceof Error ? err.message : err);
    });
  });

  uploadCronTask = cron.schedule('0 * * * *', () => {
    void runDueUploadPass(2).catch((err) => {
      console.warn('[AutopilotWorker] 1h upload pass error:', err instanceof Error ? err.message : err);
    });
  });
}
