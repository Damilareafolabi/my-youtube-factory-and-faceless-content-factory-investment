import cron, { ScheduledTask } from 'node-cron';
import { db, formatDateInTimezone, getMonthlySpendUsd, getSetting } from '../db.js';
import { ensure365CalendarForWorkspace, ReleaseCalendarSlot } from './calendar365.js';
import {
  DuplicateVideoError,
  filterUniqueResearchedTopics,
  findDuplicateProductionMatch,
  getWorkspaceExistingTitles,
} from './dedup.js';
import { ChannelRecord, researchTopicsForChannel } from './gemini.js';
import {
  checkProductionAllowanceAtomic,
  getProductionLimitsConfig,
  getProductionLimitsStatus,
  ProductionLimitExceededError,
} from './limits.js';
import {
  calculateIntelligentAllocation,
  checkCapacityForVideoCompletion,
  QuotaPausedError,
} from './quota.js';
import { FINANCE_CHANNEL_ID, refillFinanceTopicQueueIfNeeded } from './financeScheduler.js';
import { processDueCommunityPosts } from './communityPoster.js';
import { enqueueProductionJob, processQueueTick } from './worker.js';

let cronTask: ScheduledTask | null = null;
const lastRunSlotByChannel = new Map<string, string>();
const lastCalendarDayChecked = new Set<string>();
let autopilotInFlight = false;

export async function runAutopilotForChannel(
  ch: ChannelRecord & {
    preferred_time: string;
    long_per_week: number;
    shorts_per_week: number;
    production_mode: string;
  },
  options: { forceToday?: boolean; calendarSlot?: ReleaseCalendarSlot } = {}
): Promise<{
  queuedJobId?: string;
  researchedCount: number;
  reason?: string;
  limitLocked?: boolean;
  capacityPaused?: boolean;
}> {
  const monthlyBudget = getSetting<number>('monthly_budget_usd', 50);
  const autoPause = getSetting<boolean>('auto_pause_on_budget', true);
  const monthlySpend = getMonthlySpendUsd();

  if (autoPause && monthlySpend >= monthlyBudget) {
    return {
      researchedCount: 0,
      reason: `Monthly budget cap ($${monthlyBudget.toFixed(2)}) reached.`,
    };
  }

  // 1. Check BOTH global Production Limits and real Google AI Capacity BEFORE ANY AI call
  const limitsStatus = getProductionLimitsStatus({ includeInFlightRunning: true });
  const allocation = calculateIntelligentAllocation();

  if (limitsStatus.lockedForLong && limitsStatus.lockedForShort) {
    return {
      researchedCount: 0,
      limitLocked: true,
      reason:
        limitsStatus.primaryLockBanner?.message ||
        'PRODUCTION LIMIT REACHED: All configured period allowances are exhausted. Zero AI calls made.',
    };
  }

  if (allocation.allowedLongNow === 0 && allocation.allowedShortNow === 0) {
    const isApiLock = allocation.limitingFactor === 'google_ai_capacity';
    return {
      researchedCount: 0,
      limitLocked: !isApiLock,
      capacityPaused: isApiLock,
      reason: isApiLock
        ? allocation.capacityBanner?.reason ||
          'GOOGLE AI CAPACITY REACHED: Insufficient verified AI capacity to complete another video. Zero AI calls made.'
        : limitsStatus.primaryLockBanner?.message ||
          'PRODUCTION LIMIT REACHED: Configured production allowance reached.',
    };
  }

  // Also avoid over-queuing into the queue if global active queued/running jobs already meet remaining daily slots
  const queuedOrRunningTotal = (
    db
      .prepare(`SELECT COUNT(*) as c FROM production_jobs WHERE status IN ('queued','running')`)
      .get() as { c: number }
  ).c;
  const maxAllowedDailySlotsNow = allocation.allowedLongNow + allocation.allowedShortNow;
  if (!options.forceToday && queuedOrRunningTotal >= maxAllowedDailySlotsNow) {
    return {
      researchedCount: 0,
      reason: 'Global active queue already covers remaining allowed production slots for today.',
    };
  }

  const allowedFormats: Array<'long' | 'short'> = [];
  if (allocation.allowedLongNow > 0 && !limitsStatus.lockedForLong) allowedFormats.push('long');
  if (allocation.allowedShortNow > 0 && !limitsStatus.lockedForShort) allowedFormats.push('short');

  if (allowedFormats.length === 0) {
    return {
      researchedCount: 0,
      limitLocked: true,
      reason: 'No video format currently permitted under active production and AI capacity limits.',
    };
  }

  // If a planned release_calendar slot was passed (or due today), verify it is NOT a duplicate before queueing!
  if (options.calendarSlot && allowedFormats.includes(options.calendarSlot.format)) {
    const cal = options.calendarSlot;
    const calDup = findDuplicateProductionMatch(cal.workspace_id, cal.title, { topicId: cal.topic_id });
    if (calDup) {
      db.prepare(`UPDATE release_calendar SET status = 'skipped' WHERE id = ?`).run(cal.id);
    } else {
      try {
        const linkedTopic = cal.topic_id
          ? (db
              .prepare(`SELECT target_duration_sec FROM topics WHERE id = ?`)
              .get(cal.topic_id) as { target_duration_sec?: number } | undefined)
          : undefined;
        const dur =
          linkedTopic?.target_duration_sec && linkedTopic.target_duration_sec > 0
            ? linkedTopic.target_duration_sec
            : cal.format === 'short'
              ? ch.id === FINANCE_CHANNEL_ID
                ? 50
                : 45
              : ch.id === FINANCE_CHANNEL_ID
                ? 570
                : 340;
        const jobId = enqueueProductionJob({
          workspaceId: cal.workspace_id,
          channelId: ch.id,
          topicId: cal.topic_id || null,
          title: cal.title,
          format: cal.format,
          targetDurationSec: dur,
          productionMode: ch.production_mode,
          assetMode: cal.production_type === 'audio_kit' ? 'audio_kit' : 'video',
          voiceName: ch.voice_name,
          editingOptions: { patternSeed: cal.day_number },
        });
        db.prepare(`UPDATE release_calendar SET status = 'queued', job_id = ? WHERE id = ?`).run(
          jobId,
          cal.id
        );
        if (ch.id === FINANCE_CHANNEL_ID) {
          setImmediate(() => {
            refillFinanceTopicQueueIfNeeded(cal.workspace_id).catch((err) =>
              console.warn('[FinanceScheduler] Background refill warning:', err)
            );
          });
        }
        return { queuedJobId: jobId, researchedCount: 0 };
      } catch (err) {
        if (err instanceof DuplicateVideoError) {
          db.prepare(`UPDATE release_calendar SET status = 'skipped' WHERE id = ?`).run(cal.id);
        } else {
          if (err instanceof ProductionLimitExceededError) {
            return { researchedCount: 0, limitLocked: true, reason: err.message };
          }
          if (err instanceof QuotaPausedError) {
            return { researchedCount: 0, capacityPaused: true, reason: err.message };
          }
          throw err;
        }
      }
    }
  }

  const preferredResearchFormat: 'long' | 'short' | 'mixed' =
    allowedFormats.length === 2 ? 'mixed' : allowedFormats[0];

  let researchedCount = 0;

  // Check if a genuinely unproduced, non-duplicate topic matching an allowed format already exists
  const chWid = (ch as unknown as { workspace_id?: string }).workspace_id || 'ws-founder';

  if (ch.id === FINANCE_CHANNEL_ID) {
    try {
      const refillRes = await refillFinanceTopicQueueIfNeeded(chWid);
      if (refillRes.addedCount > 0) researchedCount += refillRes.addedCount;
    } catch (err) {
      if (err instanceof QuotaPausedError) {
        return { researchedCount, capacityPaused: true, reason: err.message };
      }
      console.warn('[FinanceScheduler] Pre-queue refill warning:', err);
    }
  }

  const formatPlaceholders = allowedFormats.map(() => '?').join(',');
  const candidateTopics = db
    .prepare(
      `SELECT * FROM topics
       WHERE channel_id = ? AND status IN ('idea','planned') AND format IN (${formatPlaceholders})
       ORDER BY COALESCE(scheduled_date, '9999-12-31') ASC, (overall_score + COALESCE(monetisation_score, 0)) DESC, created_at ASC
       LIMIT 25`
    )
    .all(ch.id, ...allowedFormats) as Array<{
    id: string;
    title: string;
    format: 'long' | 'short';
    target_duration_sec: number;
  }>;

  let nextTopic: (typeof candidateTopics)[number] | undefined;
  for (const cand of candidateTopics) {
    const dup = findDuplicateProductionMatch(chWid, cand.title, { topicId: cand.id });
    if (dup) {
      db.prepare(`UPDATE topics SET status = ? WHERE id = ?`).run(
        dup.existingJobActive ? 'in_production' : 'produced',
        cand.id
      );
      continue;
    }
    nextTopic = cand;
    break;
  }

  if (!nextTopic) {
    const existingTitles = getWorkspaceExistingTitles(chWid).map((e) => e.title);

    try {
      const researchedRaw = await researchTopicsForChannel(ch, existingTitles, {
        count: 5,
        format: preferredResearchFormat,
      });
      const researched = filterUniqueResearchedTopics(chWid, researchedRaw, existingTitles);
      const insert = db.prepare(`
        INSERT INTO topics (
          id, channel_id, title, angle, format, category,
          relevance_score, originality_score, interest_score, overall_score,
          research_summary, references_json, target_duration_sec, status,
          monetisation_score, monetisation_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'idea', ?, ?)
      `);
      for (const r of researched) {
        const id = `top-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const overall = Math.round(
          (r.relevance_score + r.originality_score + r.interest_score) / 3
        );
        insert.run(
          id,
          ch.id,
          r.title,
          r.angle,
          r.format,
          r.category,
          r.relevance_score,
          r.originality_score,
          r.interest_score,
          overall,
          r.research_summary,
          JSON.stringify(r.references || []),
          r.target_duration_sec,
          r.monetisation_score ?? overall,
          JSON.stringify(r.monetisation || {})
        );
        researchedCount++;
      }

      nextTopic = db
        .prepare(
          `SELECT * FROM topics
           WHERE channel_id = ? AND status IN ('idea','planned') AND format IN (${formatPlaceholders})
           ORDER BY (overall_score + COALESCE(monetisation_score, 0)) DESC, created_at ASC
           LIMIT 1`
        )
        .get(ch.id, ...allowedFormats) as typeof nextTopic;
    } catch (err) {
      if (err instanceof QuotaPausedError) {
        return {
          researchedCount,
          capacityPaused: true,
          reason: err.message,
        };
      }
      console.error(`Autopilot research warning for ${ch.name}:`, err);
    }
  }

  if (!nextTopic) {
    return {
      researchedCount,
      reason: 'No unproduced topics available matching permitted format.',
    };
  }

  try {
    const jobId = enqueueProductionJob({
      channelId: ch.id,
      topicId: nextTopic.id,
      title: nextTopic.title,
      format: nextTopic.format,
      targetDurationSec: nextTopic.target_duration_sec,
      productionMode: ch.production_mode,
      voiceName: ch.voice_name,
    });
    return { queuedJobId: jobId, researchedCount };
  } catch (err) {
    if (err instanceof ProductionLimitExceededError) {
      return { researchedCount, limitLocked: true, reason: err.message };
    }
    if (err instanceof QuotaPausedError) {
      return { researchedCount, capacityPaused: true, reason: err.message };
    }
    throw err;
  }
}

export async function runDailyAutopilotAll(options: { forceToday?: boolean } = {}) {
  if (autopilotInFlight) {
    return { skipped: true, reason: 'Autopilot run already in progress.', results: [] };
  }
  autopilotInFlight = true;
  try {
    ensure365CalendarForWorkspace('ws-founder');
    const limitsCfg = getProductionLimitsConfig();
    const tz = limitsCfg.timezone || 'Africa/Lagos';
    const todayStr = formatDateInTimezone(new Date(), tz);

    const activeChannels = db
      .prepare(`SELECT * FROM channels WHERE workspace_id = 'ws-founder' AND status = 'active' AND auto_schedule_enabled = 1`)
      .all() as Array<
      ChannelRecord & {
        preferred_time: string;
        long_per_week: number;
        shorts_per_week: number;
        production_mode: string;
      }
    >;

    const results: Array<{
      channelId: string;
      channelName: string;
      queuedJobId?: string;
      researchedCount: number;
      reason?: string;
      limitLocked?: boolean;
      capacityPaused?: boolean;
    }> = [];

    for (const ch of activeChannels) {
      const alloc = calculateIntelligentAllocation();
      if (alloc.allowedLongNow === 0 && alloc.allowedShortNow === 0) {
        results.push({
          channelId: ch.id,
          channelName: ch.name,
          researchedCount: 0,
          limitLocked: alloc.limitingFactor === 'production_limit',
          capacityPaused: alloc.limitingFactor === 'google_ai_capacity',
          reason:
            alloc.capacityBanner?.reason ||
            'Global production ceiling or Google AI capacity reached across active channels.',
        });
        continue;
      }

      const dueCalendarSlot = db
        .prepare(
          `SELECT * FROM release_calendar
           WHERE workspace_id = 'ws-founder' AND channel_id = ? AND scheduled_date <= ? AND status = 'planned'
           ORDER BY scheduled_date ASC LIMIT 1`
        )
        .get(ch.id, todayStr) as ReleaseCalendarSlot | undefined;

      const res = await runAutopilotForChannel(ch, {
        ...options,
        calendarSlot: dueCalendarSlot,
      });
      results.push({
        channelId: ch.id,
        channelName: ch.name,
        ...res,
      });
    }

    return { skipped: false, results };
  } finally {
    autopilotInFlight = false;
  }
}

export function checkAndResumePausedJobs() {
  const pausedJobs = db
    .prepare(
      `SELECT id, workspace_id, format, target_duration_sec, production_mode, script_id, retry_after_at, pause_reason
       FROM production_jobs
       WHERE status = 'paused' AND pause_reason IN ('PRODUCTION_LIMIT_REACHED', 'GOOGLE_AI_CAPACITY_REACHED')
       ORDER BY created_at ASC`
    )
    .all() as Array<{
    id: string;
    workspace_id: string;
    format: 'long' | 'short';
    target_duration_sec: number;
    production_mode: string;
    script_id: string | null;
    retry_after_at: string | null;
    pause_reason: string;
  }>;

  if (pausedJobs.length === 0) return;

  const nowMs = Date.now();
  let resumedAny = false;

  for (const job of pausedJobs) {
    if (job.retry_after_at && Date.parse(job.retry_after_at) > nowMs) {
      continue;
    }

    if ((job.workspace_id || 'ws-founder') === 'ws-founder') {
      const limitCheck = checkProductionAllowanceAtomic(job.format, {
        excludeJobId: job.id,
        isRerenderExistingJob: Boolean(job.script_id),
      });
      if (!limitCheck.allowed) continue;
    }

    const capCheck = checkCapacityForVideoCompletion({
      format: job.format,
      targetDurationSec: job.target_duration_sec,
      productionMode: job.production_mode,
      hasExistingScript: Boolean(job.script_id),
    });
    if (!capCheck.canComplete) continue;

    db.prepare(
      `UPDATE production_jobs
       SET status = 'queued', pause_reason = NULL, retry_after_at = NULL, error_message = NULL,
           current_step = 'Resumed automatically — allowance & AI capacity verified'
       WHERE id = ? AND status = 'paused'`
    ).run(job.id);
    resumedAny = true;
  }

  if (resumedAny) {
    setImmediate(() => processQueueTick());
  }
}

export function runSchedulerCheck() {
  checkAndResumePausedJobs();

  const limitsCfg = getProductionLimitsConfig();
  const tz = limitsCfg.timezone || 'Africa/Lagos';
  const now = new Date();
  const hhmm = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  const todayStr = formatDateInTimezone(now, tz);

  // Ensure 365-day calendar exists without requiring manual UI navigation
  if (!lastCalendarDayChecked.has(todayStr)) {
    lastCalendarDayChecked.add(todayStr);
    ensure365CalendarForWorkspace('ws-founder');
  }

  // Keep Finance & Wealth 5-pillar topic queue auto-refilled whenever < 7 pending topics remain
  if (process.env.FINANCE_AUTOPILOT_ENABLED !== 'false') {
    refillFinanceTopicQueueIfNeeded('ws-founder').catch((err) =>
      console.warn('[FinanceScheduler] Auto-refill check warning:', err instanceof Error ? err.message : String(err))
    );
  }

  // Publish due Tue/Thu Polls & Sunday Image Teasers via Playwright Community Auto-Poster
  if (process.env.YOUTUBE_COMMUNITY_AUTO_POST === 'true') {
    processDueCommunityPosts('ws-founder').catch((err) =>
      console.warn('[CommunityPoster] Auto-post check warning:', err instanceof Error ? err.message : String(err))
    );
  }

  const alloc = calculateIntelligentAllocation();
  if (alloc.allowedLongNow === 0 && alloc.allowedShortNow === 0) {
    return;
  }

  const activeChannels = db
    .prepare(`SELECT * FROM channels WHERE workspace_id = 'ws-founder' AND status = 'active' AND auto_schedule_enabled = 1`)
    .all() as Array<
    ChannelRecord & {
      preferred_time: string;
      long_per_week: number;
      shorts_per_week: number;
      production_mode: string;
    }
  >;

  for (const ch of activeChannels) {
    const dueCalSlot = db
      .prepare(
        `SELECT * FROM release_calendar
         WHERE workspace_id = 'ws-founder' AND channel_id = ? AND scheduled_date = ? AND status = 'planned'
         ORDER BY day_number ASC LIMIT 1`
      )
      .get(ch.id, todayStr) as ReleaseCalendarSlot | undefined;

    // Trigger when either channel preferred_time matches OR today has an automated planned release_calendar slot
    const timeMatches = ch.preferred_time === hhmm;
    const calReady = Boolean(dueCalSlot && hhmm >= '06:00');
    if (!timeMatches && !calReady) continue;

    const slotKey = `${todayStr}_${timeMatches ? hhmm : 'calendar_auto'}`;
    if (lastRunSlotByChannel.get(ch.id) === slotKey) continue;
    lastRunSlotByChannel.set(ch.id, slotKey);

    const maxConcurrent = getSetting<number>('max_concurrent_jobs', 1);
    const activeCount = (
      db
        .prepare(`SELECT COUNT(*) as c FROM production_jobs WHERE workspace_id = 'ws-founder' AND status IN ('queued','running')`)
        .get() as { c: number }
    ).c;

    if (activeCount >= maxConcurrent + 1) continue;

    runAutopilotForChannel(ch, { forceToday: false, calendarSlot: dueCalSlot }).catch((err) =>
      console.error('Daily autopilot error for channel', ch.name, err)
    );
  }
}

export function startScheduler() {
  if (cronTask) cronTask.stop();
  cronTask = cron.schedule('* * * * *', () => {
    try {
      runSchedulerCheck();
    } catch (err) {
      console.error('Scheduler tick failed:', err);
    }
  });
}
