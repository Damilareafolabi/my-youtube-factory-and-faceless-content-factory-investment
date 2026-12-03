import fs from 'fs';
import path from 'path';
import { DATA_DIR, db, formatDateInTimezone } from '../db.js';
import { areTitlesDuplicateOrTooSimilar, getWorkspaceExistingTitles } from './dedup.js';
import {
  ChannelRecord,
  FINANCE_WEALTH_PILLARS,
  Finance14DayTopicItem,
  generateFinanceWealth14DayTopics,
} from './gemini.js';
import { getCalendarBoundaries, getProductionLimitsConfig } from './limits.js';
import { QuotaPausedError } from './quota.js';

export const FINANCE_CHANNEL_ID = 'ch-finance-wealth';
export const FINANCE_HISTORY_FILE = path.join(DATA_DIR, 'finance_topic_history.json');

interface StoredTopicHistoryEntry {
  id: string;
  title: string;
  pillar_id: string;
  pillar_name: string;
  format: 'long' | 'short';
  scheduled_date: string;
  is_funnel_hook: boolean;
  funnel_parent_title: string | null;
  created_at: string;
}

interface TopicHistoryFile {
  updatedAt: string;
  usedTopics: StoredTopicHistoryEntry[];
}

function readFinanceHistoryFile(): TopicHistoryFile {
  try {
    if (!fs.existsSync(FINANCE_HISTORY_FILE)) {
      return { updatedAt: new Date().toISOString(), usedTopics: [] };
    }
    const raw = fs.readFileSync(FINANCE_HISTORY_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<TopicHistoryFile>;
    return {
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      usedTopics: Array.isArray(parsed.usedTopics) ? parsed.usedTopics : [],
    };
  } catch {
    return { updatedAt: new Date().toISOString(), usedTopics: [] };
  }
}

function appendFinanceHistoryEntries(entries: StoredTopicHistoryEntry[]): void {
  if (entries.length === 0) return;
  const current = readFinanceHistoryFile();
  const seen = new Set(current.usedTopics.map((t) => t.title.toLowerCase().trim()));
  for (const e of entries) {
    const key = e.title.toLowerCase().trim();
    if (!seen.has(key)) {
      seen.add(key);
      current.usedTopics.push(e);
    }
  }
  current.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(FINANCE_HISTORY_FILE), { recursive: true });
  fs.writeFileSync(FINANCE_HISTORY_FILE, JSON.stringify(current, null, 2), 'utf-8');
}

function shiftDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function getDayNameUtc(dateStr: string): 'Sun' | 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  return (['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const)[dt.getUTCDay()];
}

export function getFinanceChannelRecord(workspaceId = 'ws-founder'): (ChannelRecord & {
  preferred_time: string;
  long_per_week: number;
  shorts_per_week: number;
  production_mode: string;
  status: string;
  auto_schedule_enabled: number;
}) | null {
  const ch = db
    .prepare(`SELECT * FROM channels WHERE id = ? AND workspace_id = ?`)
    .get(FINANCE_CHANNEL_ID, workspaceId) as
    | (ChannelRecord & {
        preferred_time: string;
        long_per_week: number;
        shorts_per_week: number;
        production_mode: string;
        status: string;
        auto_schedule_enabled: number;
      })
    | undefined;
  return ch || null;
}

export function getFinancePendingCount(workspaceId = 'ws-founder'): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) as c FROM topics
       WHERE workspace_id = ? AND channel_id = ? AND status IN ('idea', 'planned')`
    )
    .get(workspaceId, FINANCE_CHANNEL_ID) as { c: number };
  return row?.c || 0;
}

let financeRefillInFlight = false;
let lastRefillAttemptAtMs = 0;

export async function refillFinanceTopicQueueIfNeeded(
  workspaceId = 'ws-founder',
  options: { force?: boolean; minPendingThreshold?: number } = {}
): Promise<{
  triggered: boolean;
  reason: string;
  pendingBefore: number;
  pendingAfter: number;
  addedCount: number;
  modelUsed?: string;
}> {
  const threshold = options.minPendingThreshold ?? 7;
  const pendingBefore = getFinancePendingCount(workspaceId);

  if (!options.force && pendingBefore >= threshold) {
    return {
      triggered: false,
      reason: `Queue healthy (${pendingBefore} pending topics >= threshold ${threshold}).`,
      pendingBefore,
      pendingAfter: pendingBefore,
      addedCount: 0,
    };
  }

  if (financeRefillInFlight) {
    return {
      triggered: false,
      reason: 'Finance 14-day topic refill already in progress.',
      pendingBefore,
      pendingAfter: pendingBefore,
      addedCount: 0,
    };
  }

  // Cooldown 90s between failed automatic cron attempts so a transient quota error does not spin
  if (!options.force && Date.now() - lastRefillAttemptAtMs < 90_000) {
    return {
      triggered: false,
      reason: 'Waiting for refill retry cooldown window.',
      pendingBefore,
      pendingAfter: pendingBefore,
      addedCount: 0,
    };
  }

  const channel = getFinanceChannelRecord(workspaceId);
  if (!channel) {
    return {
      triggered: false,
      reason: 'Finance & Wealth channel is not initialized in this workspace.',
      pendingBefore,
      pendingAfter: pendingBefore,
      addedCount: 0,
    };
  }

  if (!process.env.GEMINI_API_KEY?.trim()) {
    return {
      triggered: false,
      reason: 'GEMINI_API_KEY is not configured; cannot auto-refill 14-day Finance topic queue.',
      pendingBefore,
      pendingAfter: pendingBefore,
      addedCount: 0,
    };
  }

  financeRefillInFlight = true;
  lastRefillAttemptAtMs = Date.now();
  try {
    const historyFile = readFinanceHistoryFile();
    const workspaceTitles = getWorkspaceExistingTitles(workspaceId).map((t) => t.title);
    const allUsedTitles = Array.from(
      new Set([
        ...workspaceTitles,
        ...historyFile.usedTopics.map((u) => u.title),
      ])
    );

    console.log(
      `[FinanceScheduler] Pending queue (${pendingBefore}) < ${threshold}. Generating 14-day 5-pillar evergreen batch via Gemini...`
    );

    const { topics: generatedBatch, modelUsed } = await generateFinanceWealth14DayTopics({
      channel,
      existingTitles: allUsedTitles,
    });

    if (generatedBatch.length === 0) {
      return {
        triggered: true,
        reason: 'Gemini returned zero non-duplicate Finance topics.',
        pendingBefore,
        pendingAfter: pendingBefore,
        addedCount: 0,
        modelUsed,
      };
    }

    const limits = getProductionLimitsConfig();
    const tz = limits.timezone || 'Africa/Lagos';
    const todayDate = getCalendarBoundaries(new Date(), tz).todayDate;

    // Find next open calendar date for Finance channel
    const maxScheduledRow = db
      .prepare(
        `SELECT MAX(scheduled_date) as max_date FROM topics
         WHERE workspace_id = ? AND channel_id = ? AND scheduled_date IS NOT NULL AND scheduled_date != ''`
      )
      .get(workspaceId, FINANCE_CHANNEL_ID) as { max_date: string | null } | undefined;

    const startDate =
      maxScheduledRow?.max_date && maxScheduledRow.max_date >= todayDate
        ? shiftDays(maxScheduledRow.max_date, 1)
        : todayDate;

    // Separate Gemini output into Long-Form pool (target 2 Sundays) and Short pool (target 12 Mon-Sat)
    const longPool = generatedBatch.filter((t) => t.format === 'long');
    const shortPool = generatedBatch.filter((t) => t.format === 'short');
    const remainingPool = [...generatedBatch];

    const pickItemForDay = (isSunday: boolean, usedRefs: Set<Finance14DayTopicItem>): Finance14DayTopicItem | null => {
      const preferred = isSunday ? longPool : shortPool;
      for (const item of preferred) {
        if (!usedRefs.has(item)) {
          usedRefs.add(item);
          return item;
        }
      }
      for (const item of remainingPool) {
        if (!usedRefs.has(item)) {
          usedRefs.add(item);
          return item;
        }
      }
      return null;
    };

    // Build exact 14-day 7-to-1 timeline (Mon-Sat Short 45-55s, Sunday Long 480-720s)
    const usedRefs = new Set<Finance14DayTopicItem>();
    const timeline: Array<{
      dateStr: string;
      dayName: string;
      weekGroup: number;
      format: 'short' | 'long';
      item: Finance14DayTopicItem;
    }> = [];

    for (let offset = 0; offset < 14; offset++) {
      const dateStr = shiftDays(startDate, offset);
      const dayName = getDayNameUtc(dateStr);
      const isSunday = dayName === 'Sun';
      const candidate = pickItemForDay(isSunday, usedRefs);
      if (!candidate) break;
      const format: 'short' | 'long' = isSunday ? 'long' : 'short';
      timeline.push({
        dateStr,
        dayName,
        weekGroup: Math.floor(offset / 7),
        format,
        item: {
          ...candidate,
          format,
          target_duration_sec: isSunday
            ? Math.max(480, Math.min(720, candidate.target_duration_sec || 570))
            : Math.max(45, Math.min(55, candidate.target_duration_sec || 50)),
        },
      });
    }

    // Group by calendar week index (Sunday anchor) so >= 3 Mon-Sat Shorts link to that week's Sunday Long-Form topic
    const sundayByWeekKey = new Map<string, { topicId: string; title: string; dateStr: string }>();
    const getWeekBucketKey = (dateStr: string): string => {
      // Map Mon..Sun into same bucket ending on Sunday
      const [y, m, d] = dateStr.split('-').map(Number);
      const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
      const day = dt.getUTCDay(); // 0 = Sun, 1..6 = Mon..Sat
      const daysUntilSun = day === 0 ? 0 : 7 - day;
      return shiftDays(dateStr, daysUntilSun);
    };

    const insertTopicStmt = db.prepare(`
      INSERT INTO topics (
        id, workspace_id, channel_id, title, angle, format, category,
        pillar, funnel_parent_topic_id, is_funnel_hook,
        relevance_score, originality_score, interest_score, overall_score,
        monetisation_score, monetisation_json,
        research_summary, references_json, target_duration_sec, status, scheduled_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, 'planned', ?)
    `);

    const maxCalDayRow = db
      .prepare(`SELECT COALESCE(MAX(day_number), 0) as max_day FROM release_calendar WHERE workspace_id = ?`)
      .get(workspaceId) as { max_day: number };
    let nextCalDay = (maxCalDayRow?.max_day || 0) + 1;

    const insertCalStmt = db.prepare(`
      INSERT OR IGNORE INTO release_calendar (
        id, workspace_id, channel_id, topic_id, day_number, scheduled_date,
        format, production_type, narrative_framework, title, angle, category,
        pillar, funnel_parent_topic_id, is_funnel_hook,
        upload_time_wat, schedule_window_label, audience_timezone_window, best_days_note,
        monetisation_score, copyright_status, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'video', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'planned')
    `);

    const addedHistory: StoredTopicHistoryEntry[] = [];
    const savedTopics: Array<{
      id: string;
      weekKey: string;
      dateStr: string;
      format: 'short' | 'long';
      item: Finance14DayTopicItem;
      isFunnelHook: boolean;
      parentTopicId: string | null;
      parentTitle: string | null;
    }> = [];

    // First pass: assign IDs and register Sunday Long-Form anchors per week
    for (let i = 0; i < timeline.length; i++) {
      const slot = timeline[i];
      if (allUsedTitles.some((prev) => areTitlesDuplicateOrTooSimilar(slot.item.title, prev))) {
        continue;
      }
      allUsedTitles.push(slot.item.title);
      const id = `top-fin-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;
      const weekKey = getWeekBucketKey(slot.dateStr);
      if (slot.format === 'long') {
        sundayByWeekKey.set(weekKey, { topicId: id, title: slot.item.title, dateStr: slot.dateStr });
      }
      savedTopics.push({
        id,
        weekKey,
        dateStr: slot.dateStr,
        format: slot.format,
        item: slot.item,
        isFunnelHook: slot.item.is_funnel_hook,
        parentTopicId: null,
        parentTitle: null,
      });
    }

    // Second pass: ensure >= 3 Shorts per week explicitly act as Funnel hooks to that week's Sunday Long-Form
    const shortsByWeek = new Map<string, typeof savedTopics>();
    for (const row of savedTopics) {
      if (row.format === 'short') {
        const list = shortsByWeek.get(row.weekKey) || [];
        list.push(row);
        shortsByWeek.set(row.weekKey, list);
      }
    }

    for (const [weekKey, weekShorts] of shortsByWeek.entries()) {
      const anchor =
        sundayByWeekKey.get(weekKey) ||
        Array.from(sundayByWeekKey.values())[0] ||
        null;
      if (!anchor) continue;

      let hookCount = weekShorts.filter((s) => s.isFunnelHook).length;
      for (const s of weekShorts) {
        if (hookCount < 3 && !s.isFunnelHook) {
          s.isFunnelHook = true;
          hookCount++;
        }
        if (s.isFunnelHook) {
          s.parentTopicId = anchor.topicId;
          s.parentTitle = anchor.title;
        }
      }
    }

    const writeTx = db.transaction(() => {
      for (const row of savedTopics) {
        const pillarName = row.item.pillar_name;
        const funnelNote = row.isFunnelHook && row.parentTitle
          ? `${row.item.angle} [Funnel hook to Sunday Long-Form: "${row.parentTitle}"]`
          : row.item.angle;

        insertTopicStmt.run(
          row.id,
          workspaceId,
          FINANCE_CHANNEL_ID,
          row.item.title,
          funnelNote,
          row.format,
          pillarName,
          row.item.pillar_id,
          row.parentTopicId,
          row.isFunnelHook ? 1 : 0,
          93,
          94,
          92,
          93,
          row.item.monetisation_score,
          JSON.stringify({
            pillar_id: row.item.pillar_id,
            pillar_name: pillarName,
            title_options: row.item.title_options,
            is_funnel_hook: row.isFunnelHook,
            funnel_parent_topic_id: row.parentTopicId,
            funnel_parent_sunday_title: row.parentTitle,
            ymyl_compliant: true,
          }),
          row.item.research_summary,
          row.item.target_duration_sec,
          row.dateStr
        );

        const calId = `cal-fin-${row.dateStr}-${row.format}-${Math.random().toString(36).slice(2, 6)}`;
        insertCalStmt.run(
          calId,
          workspaceId,
          FINANCE_CHANNEL_ID,
          row.id,
          nextCalDay++,
          row.dateStr,
          row.format,
          row.isFunnelHook ? 'Funnel Hook / Single Chapter' : '5-Pillar Evergreen Breakdown',
          row.item.title,
          funnelNote,
          pillarName,
          row.item.pillar_id,
          row.parentTopicId,
          row.isFunnelHook ? 1 : 0,
          '15:00',
          '14:00 UTC / 15:00 WAT (US/UK Peak)',
          '09:00–10:00 EST / 14:00 UTC',
          row.format === 'long'
            ? 'Sunday Long-Form Anchor (8–12 min)'
            : row.isFunnelHook
              ? 'Mon–Sat Funnel Short (45–55s)'
              : 'Mon–Sat Evergreen Short (45–55s)',
          row.item.monetisation_score,
          '100% Original YMYL-Compliant Educational Script & Motion Graphics'
        );

        addedHistory.push({
          id: row.id,
          title: row.item.title,
          pillar_id: row.item.pillar_id,
          pillar_name: pillarName,
          format: row.format,
          scheduled_date: row.dateStr,
          is_funnel_hook: row.isFunnelHook,
          funnel_parent_title: row.parentTitle,
          created_at: new Date().toISOString(),
        });
      }
    });

    writeTx.immediate();
    appendFinanceHistoryEntries(addedHistory);

    const pendingAfter = getFinancePendingCount(workspaceId);
    console.log(
      `[FinanceScheduler] Added ${savedTopics.length} non-repeating 5-pillar Finance topics (model: ${modelUsed}). Pending queue: ${pendingBefore} -> ${pendingAfter}.`
    );

    return {
      triggered: true,
      reason: `Generated and scheduled ${savedTopics.length} evergreen Finance topics across 5 pillars (7-to-1 weekly cadence + Sunday funnel links).`,
      pendingBefore,
      pendingAfter,
      addedCount: savedTopics.length,
      modelUsed,
    };
  } catch (err: unknown) {
    if (err instanceof QuotaPausedError) {
      return {
        triggered: false,
        reason: err.message,
        pendingBefore,
        pendingAfter: pendingBefore,
        addedCount: 0,
      };
    }
    throw err;
  } finally {
    financeRefillInFlight = false;
  }
}

export function getFinanceEngineOverview(workspaceId = 'ws-founder') {
  const channel = getFinanceChannelRecord(workspaceId);
  const pendingCount = getFinancePendingCount(workspaceId);
  const history = readFinanceHistoryFile();

  const pillarStats = FINANCE_WEALTH_PILLARS.map((p) => {
    const counts = db
      .prepare(
        `SELECT
           SUM(CASE WHEN status IN ('idea','planned','in_production') THEN 1 ELSE 0 END) as pending_count,
           SUM(CASE WHEN status = 'produced' THEN 1 ELSE 0 END) as produced_count,
           COUNT(*) as total_count
         FROM topics
         WHERE workspace_id = ? AND channel_id = ? AND (pillar = ? OR lower(category) = lower(?))`
      )
      .get(workspaceId, FINANCE_CHANNEL_ID, p.id, p.name) as {
      pending_count: number | null;
      produced_count: number | null;
      total_count: number | null;
    };

    return {
      id: p.id,
      name: p.name,
      focus: p.focus,
      pendingCount: counts?.pending_count || 0,
      producedCount: counts?.produced_count || 0,
      totalCount: counts?.total_count || 0,
    };
  });

  const upcomingRows = db
    .prepare(
      `SELECT t.id, t.title, t.format, t.category, t.pillar, t.funnel_parent_topic_id,
              t.is_funnel_hook, t.target_duration_sec, t.status, t.scheduled_date,
              t.monetisation_score, t.monetisation_json, p.title as funnel_parent_title
       FROM topics t
       LEFT JOIN topics p ON p.id = t.funnel_parent_topic_id
       WHERE t.workspace_id = ? AND t.channel_id = ? AND t.status IN ('idea', 'planned', 'in_production')
       ORDER BY COALESCE(t.scheduled_date, t.created_at) ASC, t.created_at ASC
       LIMIT 21`
    )
    .all(workspaceId, FINANCE_CHANNEL_ID) as Array<{
    id: string;
    title: string;
    format: 'long' | 'short';
    category: string;
    pillar: string;
    funnel_parent_topic_id: string | null;
    funnel_parent_title: string | null;
    is_funnel_hook: number;
    target_duration_sec: number;
    status: string;
    scheduled_date: string | null;
    monetisation_score: number;
    monetisation_json: string;
  }>;

  const upcomingQueue = upcomingRows.map((r) => {
    let titleOptions: string[] = [];
    try {
      const m = JSON.parse(r.monetisation_json || '{}') as { title_options?: string[] };
      if (Array.isArray(m.title_options)) titleOptions = m.title_options;
    } catch {
      titleOptions = [];
    }
    return {
      id: r.id,
      title: r.title,
      titleOptions,
      format: r.format,
      dayOfWeek: r.scheduled_date ? getDayNameUtc(r.scheduled_date) : 'Queued',
      scheduledDate: r.scheduled_date || '',
      pillar: r.pillar || '',
      pillarName: r.category,
      isFunnelHook: r.is_funnel_hook === 1,
      funnelParentTopicId: r.funnel_parent_topic_id,
      funnelParentTitle: r.funnel_parent_title,
      targetDurationSec: r.target_duration_sec,
      status: r.status,
      monetisationScore: r.monetisation_score,
    };
  });

  return {
    channelId: FINANCE_CHANNEL_ID,
    channelActive: channel?.status === 'active' && channel?.auto_schedule_enabled === 1,
    channelStatus: channel?.status || 'missing',
    pendingCount,
    autoRefillThreshold: 7,
    needsRefill: pendingCount < 7,
    refillBatchSize: 14,
    cadence: {
      shortsPerWeek: 6,
      longPerWeek: 1,
      shortsDays: 'Monday – Saturday (45–55s)',
      longDay: 'Sunday (8–10 min)',
      minFunnelShortsPerWeek: 3,
      peakPublishUtc: `${String(Number(process.env.YOUTUBE_PUBLISH_HOUR_UTC || 14)).padStart(2, '0')}:00 UTC`,
      peakPublishWat: `${String((Number(process.env.YOUTUBE_PUBLISH_HOUR_UTC || 14) + 1) % 24).padStart(2, '0')}:00 WAT`,
    },
    historyCount: history.usedTopics.length,
    pillars: pillarStats,
    upcomingQueue,
  };
}
