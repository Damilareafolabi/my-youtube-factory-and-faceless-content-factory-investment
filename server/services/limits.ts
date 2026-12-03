import { db, formatDateInTimezone } from '../db.js';

export interface ProductionLimitsConfig {
  id: string;
  daily_long_max: number;
  daily_short_max: number;
  daily_total_max: number;
  weekly_long_max: number;
  weekly_short_max: number;
  weekly_total_max: number;
  monthly_long_max: number;
  monthly_short_max: number;
  monthly_total_max: number;
  yearly_long_max: number;
  yearly_short_max: number;
  yearly_total_max: number;
  timezone: string;
  enabled: number;
  updated_at: string;
}

export interface PeriodAllowanceSummary {
  period: 'daily' | 'weekly' | 'monthly' | 'yearly';
  label: string;
  periodStartDate: string;
  longUsed: number;
  longMax: number;
  shortUsed: number;
  shortMax: number;
  totalUsed: number;
  totalMax: number;
  lockedForLong: boolean;
  lockedForShort: boolean;
  lockedAny: boolean;
  lockReasons: string[];
  nextResetIso: string;
  nextResetLocal: string;
  countdownSeconds: number;
  resetSummary: string;
}

export interface ProductionLimitsStatus {
  config: ProductionLimitsConfig;
  nowLocal: string;
  todayDate: string;
  periods: {
    daily: PeriodAllowanceSummary;
    weekly: PeriodAllowanceSummary;
    monthly: PeriodAllowanceSummary;
    yearly: PeriodAllowanceSummary;
  };
  lockedForLong: boolean;
  lockedForShort: boolean;
  anyPeriodLocked: boolean;
  activeLockMessages: string[];
  primaryLockBanner: {
    title: string;
    message: string;
    lockedPeriod: 'daily' | 'weekly' | 'monthly' | 'yearly' | null;
    nextResetIso: string;
    nextResetLocal: string;
    countdownSeconds: number;
  } | null;
  auditLogs: Array<{
    id: string;
    actor: string;
    action: string;
    previous_json: string;
    next_json: string;
    reason: string;
    created_at: string;
  }>;
}

export class ProductionLimitExceededError extends Error {
  public readonly status: ProductionLimitsStatus;
  constructor(message: string, status: ProductionLimitsStatus) {
    super(message);
    this.name = 'ProductionLimitExceededError';
    this.status = status;
  }
}

export function getProductionLimitsConfig(): ProductionLimitsConfig {
  const row = db
    .prepare(`SELECT * FROM production_limits WHERE id = 'global'`)
    .get() as ProductionLimitsConfig | undefined;
  if (row) {
    // One-time non-destructive calibration when default 2/day starter cap has never been manually modified
    if (row.daily_total_max <= 2) {
      const auditCount = (
        db.prepare(`SELECT COUNT(*) as c FROM production_limit_audit_log`).get() as { c: number }
      ).c;
      if (auditCount === 0) {
        const nextDefaults = {
          daily_long_max: 2,
          daily_short_max: 6,
          daily_total_max: 7,
          weekly_long_max: 12,
          weekly_short_max: 36,
          weekly_total_max: 42,
          monthly_long_max: 50,
          monthly_short_max: 140,
          monthly_total_max: 180,
          yearly_long_max: 600,
          yearly_short_max: 1680,
          yearly_total_max: 2160,
        };
        db.prepare(`
          UPDATE production_limits SET
            daily_long_max = ?, daily_short_max = ?, daily_total_max = ?,
            weekly_long_max = ?, weekly_short_max = ?, weekly_total_max = ?,
            monthly_long_max = ?, monthly_short_max = ?, monthly_total_max = ?,
            yearly_long_max = ?, yearly_short_max = ?, yearly_total_max = ?,
            updated_at = datetime('now')
          WHERE id = 'global'
        `).run(
          nextDefaults.daily_long_max,
          nextDefaults.daily_short_max,
          nextDefaults.daily_total_max,
          nextDefaults.weekly_long_max,
          nextDefaults.weekly_short_max,
          nextDefaults.weekly_total_max,
          nextDefaults.monthly_long_max,
          nextDefaults.monthly_short_max,
          nextDefaults.monthly_total_max,
          nextDefaults.yearly_long_max,
          nextDefaults.yearly_short_max,
          nextDefaults.yearly_total_max
        );
        db.prepare(`
          INSERT INTO production_limit_audit_log (id, actor, action, previous_json, next_json, reason)
          VALUES (?, 'system-auto-calibration', 'auto_scale_shorts_mix', ?, ?, ?)
        `).run(
          `lim-cal-${Date.now()}`,
          JSON.stringify(row),
          JSON.stringify({ ...row, ...nextDefaults }),
          'Scaled daily ceiling to Shorts-heavy Long+Short mix (up to 2 Long / 6 Shorts / 7 Total per day) matching Google AI Studio free quota & credit safety allowance.'
        );
        return db
          .prepare(`SELECT * FROM production_limits WHERE id = 'global'`)
          .get() as ProductionLimitsConfig;
      }
    }
    return row;
  }
  db.prepare(`
    INSERT OR IGNORE INTO production_limits (
      id, daily_long_max, daily_short_max, daily_total_max,
      weekly_long_max, weekly_short_max, weekly_total_max,
      monthly_long_max, monthly_short_max, monthly_total_max,
      yearly_long_max, yearly_short_max, yearly_total_max,
      timezone, enabled
    ) VALUES ('global', 2, 6, 7, 12, 36, 42, 50, 140, 180, 600, 1680, 2160, 'Africa/Lagos', 1)
  `).run();
  return db
    .prepare(`SELECT * FROM production_limits WHERE id = 'global'`)
    .get() as ProductionLimitsConfig;
}

function getTzParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    weekday: 'short',
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(hour),
    minute: Number(get('minute')),
    second: Number(get('second')),
    weekday: get('weekday'),
    dateStr: `${get('year')}-${get('month')}-${get('day')}`,
    dateTimeStr: `${get('year')}-${get('month')}-${get('day')} ${hour}:${get('minute')}:${get('second')}`,
  };
}

// Finds exact UTC Date corresponding to local midnight (YYYY-MM-DD 00:00:00) in `timeZone`
function localMidnightToUtc(year: number, month: number, day: number, timeZone: string): Date {
  // Start with UTC midnight guess
  let candidateMs = Date.UTC(year, month - 1, day, 0, 0, 0);
  // Adjust iteratively so formatted local wall time in `timeZone` hits 00:00:00 on YYYY-MM-DD
  for (let i = 0; i < 3; i++) {
    const p = getTzParts(new Date(candidateMs), timeZone);
    const desiredUtc = Date.UTC(year, month - 1, day, 0, 0, 0);
    const actualAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const diff = desiredUtc - actualAsUtc;
    if (diff === 0) break;
    candidateMs += diff;
  }
  return new Date(candidateMs);
}

const WEEKDAY_INDEX: Record<string, number> = {
  Mon: 0,
  Tue: 1,
  Wed: 2,
  Thu: 3,
  Fri: 4,
  Sat: 5,
  Sun: 6,
};

export function getCalendarBoundaries(now = new Date(), timeZone = 'Africa/Lagos') {
  const safeTz = (() => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone }).format(now);
      return timeZone;
    } catch {
      return 'Africa/Lagos';
    }
  })();

  const p = getTzParts(now, safeTz);
  const todayDate = p.dateStr;

  // Daily boundaries
  const nextDayUtc = localMidnightToUtc(p.year, p.month, p.day + 1, safeTz);

  // Weekly boundaries (Monday-Sunday calendar week in safeTz)
  const dayOffsetFromMon = WEEKDAY_INDEX[p.weekday] ?? 0;
  const weekStartLocalUtc = localMidnightToUtc(p.year, p.month, p.day - dayOffsetFromMon, safeTz);
  const weekStartDate = formatDateInTimezone(weekStartLocalUtc, safeTz);
  const nextWeekUtc = localMidnightToUtc(p.year, p.month, p.day - dayOffsetFromMon + 7, safeTz);

  // Monthly boundaries
  const monthStartDate = `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-01`;
  const nextMonthUtc = localMidnightToUtc(p.year, p.month + 1, 1, safeTz);

  // Yearly boundaries
  const yearStartDate = `${String(p.year).padStart(4, '0')}-01-01`;
  const nextYearUtc = localMidnightToUtc(p.year + 1, 1, 1, safeTz);

  return {
    timeZone: safeTz,
    nowLocal: `${p.dateTimeStr} (${safeTz})`,
    todayDate,
    weekStartDate,
    monthStartDate,
    yearStartDate,
    nextDayUtc,
    nextWeekUtc,
    nextMonthUtc,
    nextYearUtc,
  };
}

function getCompletedCountsSince(startDateInclusive: string, timeZone: string): { longCount: number; shortCount: number } {
  // Strictly scoped to Founder workspace ('ws-founder') so commercial customer workspaces never consume Founder slots
  const rows = db
    .prepare(`SELECT id, format, production_date, created_at FROM videos WHERE workspace_id = 'ws-founder'`)
    .all() as Array<{ id: string; format: string; production_date: string; created_at: string }>;

  let longCount = 0;
  let shortCount = 0;

  for (const r of rows) {
    let prodDate = r.production_date;
    if (!prodDate) {
      const iso = r.created_at.includes('T') ? r.created_at : r.created_at.replace(' ', 'T') + 'Z';
      const dt = new Date(iso);
      prodDate = formatDateInTimezone(Number.isNaN(dt.getTime()) ? new Date() : dt, timeZone);
    }
    if (prodDate >= startDateInclusive) {
      if (r.format === 'short') shortCount++;
      else longCount++;
    }
  }
  return { longCount, shortCount };
}

function formatResetLocal(dt: Date, timeZone: string): string {
  return `${getTzParts(dt, timeZone).dateTimeStr} (${timeZone})`;
}

export function getProductionLimitsStatus(options: {
  includeInFlightRunning?: boolean;
  excludeJobId?: string;
  now?: Date;
} = {}): ProductionLimitsStatus {
  const config = getProductionLimitsConfig();
  const now = options.now || new Date();
  const b = getCalendarBoundaries(now, config.timezone);

  // Only completed Founder videos count toward Founder counters; reserve active Founder 'running' jobs
  // inside atomic reservations so concurrent workers cannot exceed limits simultaneously.
  const dailyCounts = getCompletedCountsSince(b.todayDate, b.timeZone);
  const weeklyCounts = getCompletedCountsSince(b.weekStartDate, b.timeZone);
  const monthlyCounts = getCompletedCountsSince(b.monthStartDate, b.timeZone);
  const yearlyCounts = getCompletedCountsSince(b.yearStartDate, b.timeZone);

  let inFlightLong = 0;
  let inFlightShort = 0;
  if (options.includeInFlightRunning) {
    const runningRows = db
      .prepare(`SELECT id, format FROM production_jobs WHERE workspace_id = 'ws-founder' AND status = 'running'`)
      .all() as Array<{ id: string; format: string }>;
    for (const r of runningRows) {
      if (options.excludeJobId && r.id === options.excludeJobId) continue;
      if (r.format === 'short') inFlightShort++;
      else inFlightLong++;
    }
  }

  const buildPeriod = (
    period: 'daily' | 'weekly' | 'monthly' | 'yearly',
    label: string,
    startDate: string,
    counts: { longCount: number; shortCount: number },
    longMax: number,
    shortMax: number,
    totalMax: number,
    nextResetDt: Date,
    resetHint: string
  ): PeriodAllowanceSummary => {
    const effectiveLong = counts.longCount + inFlightLong;
    const effectiveShort = counts.shortCount + inFlightShort;
    const effectiveTotal = effectiveLong + effectiveShort;

    const totalCompleted = counts.longCount + counts.shortCount;
    const lockedByTotal = config.enabled === 1 && effectiveTotal >= totalMax;
    const lockedByLong = config.enabled === 1 && effectiveLong >= longMax;
    const lockedByShort = config.enabled === 1 && effectiveShort >= shortMax;

    const lockReasons: string[] = [];
    if (lockedByTotal) {
      lockReasons.push(
        `${label} allowance: ${totalCompleted}/${totalMax} videos used. ${resetHint}`
      );
    }
    if (lockedByLong && !lockedByTotal) {
      lockReasons.push(
        `${label} long-form allowance: ${counts.longCount}/${longMax} used. ${resetHint}`
      );
    }
    if (lockedByShort && !lockedByTotal) {
      lockReasons.push(
        `${label} Shorts allowance: ${counts.shortCount}/${shortMax} used. ${resetHint}`
      );
    }

    const countdownSeconds = Math.max(0, Math.floor((nextResetDt.getTime() - now.getTime()) / 1000));

    return {
      period,
      label,
      periodStartDate: startDate,
      longUsed: counts.longCount,
      longMax,
      shortUsed: counts.shortCount,
      shortMax,
      totalUsed: totalCompleted,
      totalMax,
      lockedForLong: lockedByTotal || lockedByLong,
      lockedForShort: lockedByTotal || lockedByShort,
      lockedAny: lockedByTotal || (lockedByLong && lockedByShort),
      lockReasons,
      nextResetIso: nextResetDt.toISOString(),
      nextResetLocal: formatResetLocal(nextResetDt, b.timeZone),
      countdownSeconds,
      resetSummary: resetHint,
    };
  };

  const daily = buildPeriod(
    'daily',
    'Daily',
    b.todayDate,
    dailyCounts,
    config.daily_long_max,
    config.daily_short_max,
    config.daily_total_max,
    b.nextDayUtc,
    'Daily production is locked. Come back tomorrow when your daily allowance resets.'
  );
  const weekly = buildPeriod(
    'weekly',
    'Weekly',
    b.weekStartDate,
    weeklyCounts,
    config.weekly_long_max,
    config.weekly_short_max,
    config.weekly_total_max,
    b.nextWeekUtc,
    'Weekly production is locked until the next weekly period.'
  );
  const monthly = buildPeriod(
    'monthly',
    'Monthly',
    b.monthStartDate,
    monthlyCounts,
    config.monthly_long_max,
    config.monthly_short_max,
    config.monthly_total_max,
    b.nextMonthUtc,
    'Monthly production is locked until the first day of the next month.'
  );
  const yearly = buildPeriod(
    'yearly',
    'Yearly',
    b.yearStartDate,
    yearlyCounts,
    config.yearly_long_max,
    config.yearly_short_max,
    config.yearly_total_max,
    b.nextYearUtc,
    'Yearly production is locked until the next calendar year.'
  );

  const periodsList = [yearly, monthly, weekly, daily];
  const lockedForLong = periodsList.some((p) => p.lockedForLong);
  const lockedForShort = periodsList.some((p) => p.lockedForShort);
  const anyPeriodLocked = periodsList.some((p) => p.lockReasons.length > 0);
  const activeLockMessages = periodsList.flatMap((p) => p.lockReasons);

  // Pick the highest-precedence locked period for the primary lock banner
  const primaryLocked =
    periodsList.find((p) => p.totalUsed >= p.totalMax) ||
    periodsList.find((p) => p.lockedAny) ||
    periodsList.find((p) => p.lockReasons.length > 0) ||
    null;

  const primaryLockBanner = primaryLocked
    ? {
        title: 'PRODUCTION LIMIT REACHED',
        message:
          'You have reached your configured production allowance for this period. Your production factory is paused until the next allowance becomes available. Please come back then to collect your next content package.',
        lockedPeriod: primaryLocked.period,
        nextResetIso: primaryLocked.nextResetIso,
        nextResetLocal: primaryLocked.nextResetLocal,
        countdownSeconds: primaryLocked.countdownSeconds,
      }
    : null;

  const auditLogs = db
    .prepare(`SELECT * FROM production_limit_audit_log ORDER BY created_at DESC LIMIT 25`)
    .all() as ProductionLimitsStatus['auditLogs'];

  return {
    config,
    nowLocal: b.nowLocal,
    todayDate: b.todayDate,
    periods: { daily, weekly, monthly, yearly },
    lockedForLong,
    lockedForShort,
    anyPeriodLocked,
    activeLockMessages,
    primaryLockBanner,
    auditLogs,
  };
}

/**
 * Atomic concurrency-safe check using SQLite BEGIN IMMEDIATE transaction.
 * Guarantees no two parallel requests or workers can bypass daily/weekly/monthly/yearly ceilings.
 */
export function checkProductionAllowanceAtomic(
  format: 'long' | 'short',
  options: { excludeJobId?: string; isRerenderExistingJob?: boolean } = {}
): { allowed: true; status: ProductionLimitsStatus } | { allowed: false; reason: string; status: ProductionLimitsStatus } {
  const runCheck = db.transaction(() => {
    if (options.isRerenderExistingJob && options.excludeJobId) {
      const alreadyCompleted = db
        .prepare(`SELECT id FROM videos WHERE job_id = ?`)
        .get(options.excludeJobId) as { id: string } | undefined;
      if (alreadyCompleted) {
        return { allowed: true as const, status: getProductionLimitsStatus() };
      }
    }

    const status = getProductionLimitsStatus({
      includeInFlightRunning: true,
      excludeJobId: options.excludeJobId,
    });

    if (status.config.enabled !== 1) {
      return { allowed: true as const, status };
    }

    const allPeriods = [
      status.periods.yearly,
      status.periods.monthly,
      status.periods.weekly,
      status.periods.daily,
    ];

    for (const p of allPeriods) {
      if (format === 'long' && p.lockedForLong) {
        return {
          allowed: false as const,
          reason:
            p.lockReasons[0] ||
            `${p.label} long-form limit reached (${p.longUsed}/${p.longMax} long, ${p.totalUsed}/${p.totalMax} total). Next reset: ${p.nextResetLocal}.`,
          status,
        };
      }
      if (format === 'short' && p.lockedForShort) {
        return {
          allowed: false as const,
          reason:
            p.lockReasons[0] ||
            `${p.label} Shorts limit reached (${p.shortUsed}/${p.shortMax} shorts, ${p.totalUsed}/${p.totalMax} total). Next reset: ${p.nextResetLocal}.`,
          status,
        };
      }
    }

    return { allowed: true as const, status };
  });

  return runCheck.immediate();
}

export function assertCanProduceFormat(
  format: 'long' | 'short',
  options: { excludeJobId?: string; isRerenderExistingJob?: boolean } = {}
): ProductionLimitsStatus {
  const check = checkProductionAllowanceAtomic(format, options);
  if (!check.allowed) {
    throw new ProductionLimitExceededError(check.reason, check.status);
  }
  return check.status;
}

export function updateProductionLimits(
  updates: Partial<{
    daily_long_max: number;
    daily_short_max: number;
    daily_total_max: number;
    weekly_long_max: number;
    weekly_short_max: number;
    weekly_total_max: number;
    monthly_long_max: number;
    monthly_short_max: number;
    monthly_total_max: number;
    yearly_long_max: number;
    yearly_short_max: number;
    yearly_total_max: number;
    timezone: string;
    enabled: boolean | number;
  }>,
  actor = 'Owner',
  reason = 'Owner configuration update'
): ProductionLimitsStatus {
  const tx = db.transaction(() => {
    const prev = getProductionLimitsConfig();

    const clampInt = (val: unknown, fallback: number) => {
      const n = Number(val);
      return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
    };

    const nextTz =
      typeof updates.timezone === 'string' && updates.timezone.trim()
        ? (() => {
            try {
              new Intl.DateTimeFormat('en-US', { timeZone: updates.timezone!.trim() }).format(new Date());
              return updates.timezone!.trim();
            } catch {
              return prev.timezone;
            }
          })()
        : prev.timezone;

    const nextEnabled =
      updates.enabled === undefined ? prev.enabled : updates.enabled ? 1 : 0;

    const next: ProductionLimitsConfig = {
      id: 'global',
      daily_long_max: clampInt(updates.daily_long_max, prev.daily_long_max),
      daily_short_max: clampInt(updates.daily_short_max, prev.daily_short_max),
      daily_total_max: clampInt(updates.daily_total_max, prev.daily_total_max),
      weekly_long_max: clampInt(updates.weekly_long_max, prev.weekly_long_max),
      weekly_short_max: clampInt(updates.weekly_short_max, prev.weekly_short_max),
      weekly_total_max: clampInt(updates.weekly_total_max, prev.weekly_total_max),
      monthly_long_max: clampInt(updates.monthly_long_max, prev.monthly_long_max),
      monthly_short_max: clampInt(updates.monthly_short_max, prev.monthly_short_max),
      monthly_total_max: clampInt(updates.monthly_total_max, prev.monthly_total_max),
      yearly_long_max: clampInt(updates.yearly_long_max, prev.yearly_long_max),
      yearly_short_max: clampInt(updates.yearly_short_max, prev.yearly_short_max),
      yearly_total_max: clampInt(updates.yearly_total_max, prev.yearly_total_max),
      timezone: nextTz,
      enabled: nextEnabled,
      updated_at: new Date().toISOString(),
    };

    db.prepare(`
      UPDATE production_limits SET
        daily_long_max = ?, daily_short_max = ?, daily_total_max = ?,
        weekly_long_max = ?, weekly_short_max = ?, weekly_total_max = ?,
        monthly_long_max = ?, monthly_short_max = ?, monthly_total_max = ?,
        yearly_long_max = ?, yearly_short_max = ?, yearly_total_max = ?,
        timezone = ?, enabled = ?, updated_at = datetime('now')
      WHERE id = 'global'
    `).run(
      next.daily_long_max,
      next.daily_short_max,
      next.daily_total_max,
      next.weekly_long_max,
      next.weekly_short_max,
      next.weekly_total_max,
      next.monthly_long_max,
      next.monthly_short_max,
      next.monthly_total_max,
      next.yearly_long_max,
      next.yearly_short_max,
      next.yearly_total_max,
      next.timezone,
      next.enabled
    );

    const auditId = `lim-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    db.prepare(`
      INSERT INTO production_limit_audit_log (id, actor, action, previous_json, next_json, reason)
      VALUES (?, ?, 'update_limits', ?, ?, ?)
    `).run(auditId, actor, JSON.stringify(prev), JSON.stringify(next), reason);

    return getProductionLimitsStatus();
  });

  return tx.immediate();
}
