import { db, formatDateInTimezone } from '../db.js';
import { getProductionLimitsConfig, getProductionLimitsStatus } from './limits.js';

export interface GoogleAiProjectConfig {
  id: string;
  project_id: string;
  display_name: string;
  environment_context: 'build_dev' | 'deployed_app';
  billing_status: 'free_tier' | 'pay_as_you_go' | 'unverified';
  daily_spending_limit_usd: number;
  monthly_spending_limit_usd: number;
  safety_allowance_pct: number;
  project_rpm_limit: number;
  project_tpm_limit: number;
  project_rpd_limit: number;
  provider_quota_source: 'provider_reported' | 'unavailable';
  last_capacity_check_at: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface GoogleAiKeyRecord {
  id: string;
  project_id_ref: string;
  label: string;
  env_var_name: string;
  key_fingerprint: string;
  usage_context: 'build_dev' | 'deployed_app';
  is_primary: number;
  enabled: number;
  created_at: string;
}

export interface ProviderQuotaConfig {
  id: string;
  project_id_ref: string;
  provider: string;
  display_name: string;
  model: string;
  category: string;
  env_key_name: string;
  enabled: number;
  is_paid_model: number;
  free_only_mode: number;
  allow_paid_fallback: number;
  auto_pause_on_limit: number;
  daily_request_limit: number;
  monthly_request_limit: number;
  daily_spend_cap_usd: number;
  monthly_spend_cap_usd: number;
  rpm_limit: number;
  tpm_limit: number;
  rpd_limit: number;
  provider_reported_limits_json: string;
  last_verified_at: string | null;
  quota_exposed_by_provider: number;
  quota_documentation_note: string;
  last_rate_limit_at: string | null;
  retry_after_until: string | null;
  last_error: string | null;
  updated_at: string;
}

export class QuotaPausedError extends Error {
  public readonly retryAfterAt: string | null;
  public readonly resetVerified: boolean;
  public readonly model: string;

  constructor(
    public readonly providerId: string,
    message: string,
    retryAfterAt: string | null = null,
    options: { resetVerified?: boolean; model?: string } = {}
  ) {
    super(message);
    this.name = 'QuotaPausedError';
    this.retryAfterAt = retryAfterAt;
    this.resetVerified = options.resetVerified ?? Boolean(retryAfterAt);
    this.model = options.model || providerId;
  }
}

export function getMaskedKeyIdentifier(envKeyName: string): string {
  const val = process.env[envKeyName]?.trim();
  if (!val) return 'not_configured';
  if (val.length <= 8) return '***configured';
  return `env:${envKeyName} (***${val.slice(-4)})`;
}

export function parseRetryAfterToIso(msg: string, retryAfterHeader?: string | null): string | null {
  if (retryAfterHeader) {
    const secs = Number(retryAfterHeader);
    if (Number.isFinite(secs) && secs > 0) {
      return new Date(Date.now() + secs * 1000).toISOString();
    }
    const parsed = Date.parse(retryAfterHeader);
    if (!Number.isNaN(parsed) && parsed > Date.now()) {
      return new Date(parsed).toISOString();
    }
  }
  const hmsMatch = msg.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3])) {
    const hours = Number(hmsMatch[1] || 0);
    const mins = Number(hmsMatch[2] || 0);
    const secs = Number(hmsMatch[3] || 0);
    const totalMs = (hours * 3600 + mins * 60 + secs) * 1000;
    if (totalMs > 0) {
      return new Date(Date.now() + totalMs).toISOString();
    }
  }
  const secMatch = msg.match(/retryDelay["']?\s*[:=]\s*["']?(\d+)s/i);
  if (secMatch) {
    const totalMs = Number(secMatch[1]) * 1000;
    if (totalMs > 0) return new Date(Date.now() + totalMs).toISOString();
  }
  return null;
}

function parseSqlUtcDate(ts: string): Date {
  const iso = ts.includes('T') ? ts : ts.replace(' ', 'T') + 'Z';
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? new Date() : dt;
}

export function getProviderQuotaUsage(providerId: string) {
  const limitsCfg = getProductionLimitsConfig();
  const tz = limitsCfg.timezone || 'Africa/Lagos';
  const now = new Date();
  const todayDate = formatDateInTimezone(now, tz);
  const monthPrefix = todayDate.slice(0, 7);
  const oneMinuteAgoMs = now.getTime() - 60_000;

  const rows = db
    .prepare(
      `SELECT requests_delta, tokens_used, images_generated, video_requests,
              estimated_cost_usd, actual_cost_usd, status, created_at
       FROM provider_usage_events WHERE provider_id = ?`
    )
    .all(providerId) as Array<{
    requests_delta: number;
    tokens_used: number;
    images_generated: number;
    video_requests: number;
    estimated_cost_usd: number;
    actual_cost_usd: number;
    status: string;
    created_at: string;
  }>;

  let requestsLastMinute = 0;
  let tokensLastMinute = 0;
  let dailyRequests = 0;
  let monthlyRequests = 0;
  let dailyTokens = 0;
  let monthlyTokens = 0;
  let dailyImages = 0;
  let monthlyImages = 0;
  let dailyVideoRequests = 0;
  let monthlyVideoRequests = 0;
  let dailySpendUsd = 0;
  let monthlySpendUsd = 0;
  let rateLimitHits = 0;
  let failedRequests = 0;

  for (const r of rows) {
    const dt = parseSqlUtcDate(r.created_at);
    const localDay = formatDateInTimezone(dt, tz);
    const isMonth = localDay.startsWith(monthPrefix);
    const isToday = localDay === todayDate;

    if (r.status === 'rate_limited') rateLimitHits++;
    if (r.status === 'failed') failedRequests++;

    if (dt.getTime() >= oneMinuteAgoMs) {
      requestsLastMinute += r.requests_delta;
      tokensLastMinute += r.tokens_used;
    }
    if (isMonth) {
      monthlyRequests += r.requests_delta;
      monthlyTokens += r.tokens_used;
      monthlyImages += r.images_generated;
      monthlyVideoRequests += r.video_requests;
      monthlySpendUsd += r.actual_cost_usd;
    }
    if (isToday) {
      dailyRequests += r.requests_delta;
      dailyTokens += r.tokens_used;
      dailyImages += r.images_generated;
      dailyVideoRequests += r.video_requests;
      dailySpendUsd += r.actual_cost_usd;
    }
  }

  return {
    requestsLastMinute,
    tokensLastMinute,
    dailyRequests,
    monthlyRequests,
    dailyTokens,
    monthlyTokens,
    dailyImages,
    monthlyImages,
    dailyVideoRequests,
    monthlyVideoRequests,
    dailySpendUsd: Number(dailySpendUsd.toFixed(4)),
    monthlySpendUsd: Number(monthlySpendUsd.toFixed(4)),
    rateLimitHits,
    failedRequests,
  };
}

export function getGoogleAiProjectsReport() {
  const limitsCfg = getProductionLimitsConfig();
  const tz = limitsCfg.timezone || 'Africa/Lagos';
  const now = new Date();
  const todayDate = formatDateInTimezone(now, tz);
  const monthPrefix = todayDate.slice(0, 7);
  const oneMinuteAgoMs = now.getTime() - 60_000;

  const projects = db
    .prepare(`SELECT * FROM google_ai_projects ORDER BY id ASC`)
    .all() as GoogleAiProjectConfig[];

  return projects.map((proj) => {
    const keys = db
      .prepare(`SELECT * FROM google_ai_keys WHERE project_id_ref = ? ORDER BY is_primary DESC, created_at ASC`)
      .all(proj.id) as GoogleAiKeyRecord[];

    const models = db
      .prepare(`SELECT * FROM provider_quotas WHERE project_id_ref = ? ORDER BY category ASC`)
      .all(proj.id) as ProviderQuotaConfig[];

    // Shared project-level event usage (all keys in same project aggregate into ONE pool)
    const events = db
      .prepare(
        `SELECT requests_delta, tokens_used, images_generated, video_requests,
                actual_cost_usd, status, environment_context, created_at
         FROM provider_usage_events
         WHERE (project_id_ref = ? OR provider_id IN (SELECT id FROM provider_quotas WHERE project_id_ref = ?))`
      )
      .all(proj.id, proj.id) as Array<{
      requests_delta: number;
      tokens_used: number;
      images_generated: number;
      video_requests: number;
      actual_cost_usd: number;
      status: string;
      environment_context: string;
      created_at: string;
    }>;

    let requestsLastMinute = 0;
    let tokensLastMinute = 0;
    let dailyRequests = 0;
    let monthlyRequests = 0;
    let dailyTokens = 0;
    let dailyImages = 0;
    let dailyVideoRequests = 0;
    let dailySpendUsd = 0;
    let monthlySpendUsd = 0;
    let deployedAppRequestsToday = 0;
    let buildDevRequestsToday = 0;
    let providerErrorsToday = 0;

    for (const ev of events) {
      const dt = parseSqlUtcDate(ev.created_at);
      const localDay = formatDateInTimezone(dt, tz);
      const isMonth = localDay.startsWith(monthPrefix);
      const isToday = localDay === todayDate;

      if (dt.getTime() >= oneMinuteAgoMs) {
        requestsLastMinute += ev.requests_delta;
        tokensLastMinute += ev.tokens_used;
      }
      if (isMonth) {
        monthlyRequests += ev.requests_delta;
        monthlySpendUsd += ev.actual_cost_usd;
      }
      if (isToday) {
        dailyRequests += ev.requests_delta;
        dailyTokens += ev.tokens_used;
        dailyImages += ev.images_generated;
        dailyVideoRequests += ev.video_requests;
        dailySpendUsd += ev.actual_cost_usd;
        if (ev.environment_context === 'build_dev') buildDevRequestsToday += ev.requests_delta;
        else deployedAppRequestsToday += ev.requests_delta;
        if (ev.status === 'failed' || ev.status === 'rate_limited') providerErrorsToday++;
      }
    }

    const safetyPct = Math.max(10, Math.min(100, proj.safety_allowance_pct || 85));
    const safeDailyRpdCap = Math.max(1, Math.floor((proj.project_rpd_limit * safetyPct) / 100));
    const estimatedRemainingDailyRequests = Math.max(0, safeDailyRpdCap - dailyRequests);
    const estimatedRemainingMonthlySpendUsd = Math.max(
      0,
      Number((proj.monthly_spending_limit_usd - monthlySpendUsd).toFixed(4))
    );

    const activeCooldownModel = models.find(
      (m) => m.retry_after_until && Date.parse(m.retry_after_until) > Date.now()
    );

    return {
      ...proj,
      quotaMultiplier: 1, // CRITICAL: Multiple API keys in one project NEVER multiply quota
      quotaPoolingNote:
        keys.length > 1
          ? `${keys.length} API keys share 1x Google Cloud project quota pool (${proj.project_id}). Adding keys does not multiply capacity.`
          : `All requests in ${proj.project_id} share this project-level capacity pool.`,
      keys: keys.map((k) => ({
        ...k,
        activeInEnv: Boolean(process.env[k.env_var_name]?.trim()),
        key_fingerprint: process.env[k.env_var_name]?.trim()
          ? getMaskedKeyIdentifier(k.env_var_name)
          : k.key_fingerprint,
      })),
      modelCount: models.length,
      providerReportedInfo: proj.provider_quota_source === 'provider_reported' ? 'available' : 'unavailable',
      safeDailyRpdCap,
      estimatedRemainingDailyRequests,
      estimatedRemainingMonthlySpendUsd,
      activeCooldownUntil: activeCooldownModel?.retry_after_until || null,
      usage: {
        requestsLastMinute,
        tokensLastMinute,
        dailyRequests,
        monthlyRequests,
        dailyTokens,
        dailyImages,
        dailyVideoRequests,
        dailySpendUsd: Number(dailySpendUsd.toFixed(4)),
        monthlySpendUsd: Number(monthlySpendUsd.toFixed(4)),
        deployedAppRequestsToday,
        buildDevRequestsToday,
        providerErrorsToday,
      },
    };
  });
}

export function getAllProviderQuotasReport() {
  const configs = db
    .prepare(`SELECT * FROM provider_quotas ORDER BY category ASC, id ASC`)
    .all() as ProviderQuotaConfig[];
  const projects = getGoogleAiProjectsReport();

  return configs.map((cfg) => {
    const usage = getProviderQuotaUsage(cfg.id);
    const keyConfigured = Boolean(process.env[cfg.env_key_name]?.trim());
    const proj = projects.find((p) => p.id === cfg.project_id_ref);
    const safetyPct = proj?.safety_allowance_pct ?? 85;
    const effectiveSafeDaily =
      cfg.daily_request_limit > 0
        ? Math.max(1, Math.floor((cfg.daily_request_limit * safetyPct) / 100))
        : 0;

    const estimatedRemainingDailyRequests =
      cfg.daily_request_limit > 0
        ? Math.max(0, cfg.daily_request_limit - usage.dailyRequests)
        : 0;
    const safeRemainingDailyRequests =
      effectiveSafeDaily > 0 ? Math.max(0, effectiveSafeDaily - usage.dailyRequests) : 0;
    const estimatedRemainingMonthlyRequests =
      cfg.monthly_request_limit > 0
        ? Math.max(0, cfg.monthly_request_limit - usage.monthlyRequests)
        : 0;

    const cooldownActive =
      Boolean(cfg.retry_after_until) && Date.parse(cfg.retry_after_until!) > Date.now();

    let providerReportedLimits: Record<string, unknown> = {};
    try {
      providerReportedLimits = JSON.parse(cfg.provider_reported_limits_json || '{}');
    } catch {
      providerReportedLimits = {};
    }

    return {
      ...cfg,
      projectDisplayName: proj?.display_name || 'Primary Google Cloud Project',
      cloudProjectId: proj?.project_id || 'google-ai-studio-default-project',
      keyIdentifier: getMaskedKeyIdentifier(cfg.env_key_name),
      keyConfigured,
      usage,
      safeDailyRequestLimit: effectiveSafeDaily,
      safeRemainingDailyRequests,
      estimatedRemainingDailyRequests,
      estimatedRemainingMonthlyRequests,
      providerReportedInfo: cfg.quota_exposed_by_provider === 1 ? providerReportedLimits : 'unavailable',
      remainingQuotaSource: cfg.quota_exposed_by_provider
        ? 'provider_reported'
        : 'estimated_from_manual_cap',
      cooldownActive,
    };
  });
}

export function estimateJobResourceNeeds(params: {
  format: 'long' | 'short';
  targetDurationSec: number;
  productionMode: string;
  hasExistingScript?: boolean;
}) {
  const isShort = params.format === 'short';
  const sceneCount = isShort
    ? Math.max(4, Math.min(7, Math.round(params.targetDurationSec / 8)))
    : Math.max(6, Math.min(18, Math.round(params.targetDurationSec / 28)));
  const batchCount = isShort ? 1 : Math.max(1, Math.ceil(sceneCount / 6));
  const llmRequests = params.hasExistingScript ? 0 : 1;
  const ttsRequests = batchCount;
  const estimatedTokens = llmRequests * (isShort ? 3800 : 8500);
  const imageRequests = params.productionMode === 'hybrid' ? sceneCount : 0;
  const videoRequests = params.productionMode === 'veo' ? sceneCount : 0;
  const estimatedCostUsd = Number(
    (
      llmRequests * 0.003 +
      ttsRequests * 0.004 +
      (params.productionMode === 'veo' ? Math.min(params.targetDurationSec, 90) * 0.05 : 0) +
      (params.productionMode === 'hybrid' ? sceneCount * 0.02 : 0)
    ).toFixed(4)
  );
  return {
    sceneCount,
    llmRequests,
    ttsRequests,
    estimatedTokens,
    imageRequests,
    videoRequests,
    totalProjectRequests: llmRequests + ttsRequests + (params.productionMode === 'economy' ? 0 : sceneCount),
    estimatedCostUsd,
  };
}

export function checkCapacityForVideoCompletion(params: {
  format: 'long' | 'short';
  targetDurationSec: number;
  productionMode?: string;
  hasExistingScript?: boolean;
}) {
  const mode = params.productionMode || 'economy';
  const needs = estimateJobResourceNeeds({
    format: params.format,
    targetDurationSec: params.targetDurationSec,
    productionMode: mode,
    hasExistingScript: params.hasExistingScript,
  });

  const projects = getGoogleAiProjectsReport();
  const primaryProject = projects[0];
  const quotas = getAllProviderQuotasReport();
  const llm = quotas.find((q) => q.id === 'pq-gemini-text');
  const tts = quotas.find((q) => q.id === 'pq-gemini-tts');

  const blockers: Array<{
    providerId: string;
    model: string;
    reason: string;
    resetIso: string | null;
    resetVerified: boolean;
  }> = [];

  // 1. Check API key presence for runtime
  if (!process.env.GEMINI_API_KEY?.trim()) {
    blockers.push({
      providerId: 'proj-default',
      model: 'GEMINI_API_KEY',
      reason: 'GEMINI_API_KEY is not configured in environment secrets.',
      resetIso: null,
      resetVerified: false,
    });
  }

  // 2. Check Shared Google Cloud Project Capacity (all keys in project share this pool)
  if (primaryProject) {
    if (primaryProject.usage.dailyRequests + needs.llmRequests + needs.ttsRequests > primaryProject.safeDailyRpdCap) {
      blockers.push({
        providerId: primaryProject.id,
        model: primaryProject.project_id,
        reason: `Google Cloud project "${primaryProject.project_id}" safety allowance reached (${primaryProject.usage.dailyRequests}/${primaryProject.safeDailyRpdCap} safe daily requests used; need ${needs.llmRequests + needs.ttsRequests} to complete video).`,
        resetIso: null,
        resetVerified: false,
      });
    }
    if (
      primaryProject.project_rpm_limit > 0 &&
      primaryProject.usage.requestsLastMinute >= primaryProject.project_rpm_limit
    ) {
      blockers.push({
        providerId: primaryProject.id,
        model: primaryProject.project_id,
        reason: `Project RPM ceiling reached (${primaryProject.usage.requestsLastMinute}/${primaryProject.project_rpm_limit} requests in the last 60s).`,
        resetIso: new Date(Date.now() + 60_000).toISOString(),
        resetVerified: true,
      });
    }
    if (
      primaryProject.daily_spending_limit_usd > 0 &&
      primaryProject.usage.dailySpendUsd + needs.estimatedCostUsd > primaryProject.daily_spending_limit_usd
    ) {
      blockers.push({
        providerId: primaryProject.id,
        model: primaryProject.project_id,
        reason: `Project daily spending limit ($${primaryProject.daily_spending_limit_usd.toFixed(2)}) insufficient for estimated completion cost ($${needs.estimatedCostUsd.toFixed(4)}).`,
        resetIso: null,
        resetVerified: false,
      });
    }
    if (
      primaryProject.monthly_spending_limit_usd > 0 &&
      primaryProject.usage.monthlySpendUsd + needs.estimatedCostUsd > primaryProject.monthly_spending_limit_usd
    ) {
      blockers.push({
        providerId: primaryProject.id,
        model: primaryProject.project_id,
        reason: `Project monthly spending limit ($${primaryProject.monthly_spending_limit_usd.toFixed(2)}) exhausted.`,
        resetIso: null,
        resetVerified: false,
      });
    }
  }

  // 3. Check LLM model capacity (needed to generate script)
  if (needs.llmRequests > 0 && llm) {
    if (llm.enabled !== 1) {
      blockers.push({
        providerId: llm.id,
        model: llm.model,
        reason: `${llm.display_name} (${llm.model}) is disabled.`,
        resetIso: null,
        resetVerified: false,
      });
    } else if (llm.cooldownActive) {
      blockers.push({
        providerId: llm.id,
        model: llm.model,
        reason: `${llm.display_name} (${llm.model}) is in rate-limit cooldown.`,
        resetIso: llm.retry_after_until,
        resetVerified: Boolean(llm.retry_after_until),
      });
    } else if (llm.auto_pause_on_limit === 1 && llm.safeRemainingDailyRequests < needs.llmRequests) {
      blockers.push({
        providerId: llm.id,
        model: llm.model,
        reason: `${llm.display_name} (${llm.model}) has ${llm.safeRemainingDailyRequests} safe daily requests remaining (need ${needs.llmRequests}).`,
        resetIso: null,
        resetVerified: false,
      });
    }
  }

  // 4. Check TTS model capacity (needed for ALL batched audio segments)
  if (needs.ttsRequests > 0 && tts) {
    if (tts.enabled !== 1) {
      blockers.push({
        providerId: tts.id,
        model: tts.model,
        reason: `${tts.display_name} (${tts.model}) is disabled.`,
        resetIso: null,
        resetVerified: false,
      });
    } else if (tts.cooldownActive) {
      blockers.push({
        providerId: tts.id,
        model: tts.model,
        reason: `${tts.display_name} (${tts.model}) rate-limited by provider.`,
        resetIso: tts.retry_after_until,
        resetVerified: Boolean(tts.retry_after_until),
      });
    } else if (tts.auto_pause_on_limit === 1 && tts.safeRemainingDailyRequests < needs.ttsRequests) {
      blockers.push({
        providerId: tts.id,
        model: tts.model,
        reason: `${tts.display_name} (${tts.model}) safe daily allowance remaining (${tts.safeRemainingDailyRequests}) cannot cover ${needs.ttsRequests} required narration batch(es).`,
        resetIso: null,
        resetVerified: false,
      });
    }
  }

  // Compute how many complete videos remaining capacity supports
  const llmVideosCap =
    llm && llm.auto_pause_on_limit === 1 ? llm.safeRemainingDailyRequests : 999;
  const ttsShortsCap =
    tts && tts.auto_pause_on_limit === 1 ? tts.safeRemainingDailyRequests : 999;
  const ttsLongsCap =
    tts && tts.auto_pause_on_limit === 1 ? Math.floor(tts.safeRemainingDailyRequests / 2) : 999;
  const projRpdShortsCap = primaryProject
    ? Math.floor(primaryProject.estimatedRemainingDailyRequests / 2)
    : 999;
  const projRpdLongsCap = primaryProject
    ? Math.floor(primaryProject.estimatedRemainingDailyRequests / 3)
    : 999;

  const shortsSupportedByApi = Math.max(0, Math.min(llmVideosCap, ttsShortsCap, projRpdShortsCap));
  const longsSupportedByApi = Math.max(0, Math.min(llmVideosCap, ttsLongsCap, projRpdLongsCap));

  return {
    canComplete: blockers.length === 0,
    needs,
    blocker: blockers[0] || null,
    blockers,
    shortsSupportedByApi,
    longsSupportedByApi,
  };
}

export function calculateIntelligentAllocation() {
  const limits = getProductionLimitsStatus({ includeInFlightRunning: true });
  const shortCapCheck = checkCapacityForVideoCompletion({
    format: 'short',
    targetDurationSec: 45,
    productionMode: 'economy',
  });
  const longCapCheck = checkCapacityForVideoCompletion({
    format: 'long',
    targetDurationSec: 300,
    productionMode: 'economy',
  });

  const daily = limits.periods.daily;
  const weekly = limits.periods.weekly;
  const monthly = limits.periods.monthly;
  const yearly = limits.periods.yearly;

  const limitRemainingLongToday =
    limits.config.enabled === 1
      ? Math.max(
          0,
          Math.min(
            daily.longMax - daily.longUsed,
            daily.totalMax - daily.totalUsed,
            weekly.longMax - weekly.longUsed,
            weekly.totalMax - weekly.totalUsed,
            monthly.longMax - monthly.longUsed,
            monthly.totalMax - monthly.totalUsed,
            yearly.longMax - yearly.longUsed,
            yearly.totalMax - yearly.totalUsed
          )
        )
      : 99;

  const limitRemainingShortToday =
    limits.config.enabled === 1
      ? Math.max(
          0,
          Math.min(
            daily.shortMax - daily.shortUsed,
            daily.totalMax - daily.totalUsed,
            weekly.shortMax - weekly.shortUsed,
            weekly.totalMax - weekly.totalUsed,
            monthly.shortMax - monthly.shortUsed,
            monthly.totalMax - monthly.totalUsed,
            yearly.shortMax - yearly.shortUsed,
            yearly.totalMax - yearly.totalUsed
          )
        )
      : 99;

  const limitRemainingTotalToday =
    limits.config.enabled === 1
      ? Math.max(
          0,
          Math.min(
            daily.totalMax - daily.totalUsed,
            weekly.totalMax - weekly.totalUsed,
            monthly.totalMax - monthly.totalUsed,
            yearly.totalMax - yearly.totalUsed
          )
        )
      : 99;

  const allowedLongNow = Math.min(limitRemainingLongToday, longCapCheck.longsSupportedByApi);
  const allowedShortNow = Math.min(limitRemainingShortToday, shortCapCheck.shortsSupportedByApi);

  // Compute combined Shorts-priority Long + Short mix that fits remaining TTS (2 per Long, 1 per Short) & LLM calls
  const apiShortUnitBudget = shortCapCheck.shortsSupportedByApi;
  const apiLongMax = longCapCheck.longsSupportedByApi;
  const computeMixedPlan = (
    maxLongCap: number,
    maxShortCap: number,
    maxTotalCap: number,
    ttsUnitsAvailable: number,
    preferMoreShorts: boolean
  ) => {
    if (maxTotalCap <= 0 || ttsUnitsAvailable <= 0) {
      return { longCount: 0, shortCount: 0, totalCount: 0 };
    }
    // In Shorts-priority mode, allocate 1 Long (if >= 3 TTS units remain so Shorts still dominate, or 2 Longs if >= 10 TTS) and fill all remaining budget with Shorts!
    const targetLongs = preferMoreShorts
      ? ttsUnitsAvailable >= 10
        ? Math.min(2, maxLongCap, maxTotalCap)
        : ttsUnitsAvailable >= 3
          ? Math.min(1, maxLongCap, maxTotalCap)
          : Math.min(1, maxLongCap, maxTotalCap)
      : Math.min(Math.ceil(maxTotalCap / 2), maxLongCap);

    let chosenLongs = 0;
    while (
      chosenLongs < targetLongs &&
      chosenLongs < maxLongCap &&
      chosenLongs < maxTotalCap &&
      (chosenLongs + 1) * 2 <= ttsUnitsAvailable
    ) {
      chosenLongs++;
    }
    const remainingTtsForShorts = Math.max(0, ttsUnitsAvailable - chosenLongs * 2);
    const remainingTotalSlots = Math.max(0, maxTotalCap - chosenLongs);
    const chosenShorts = Math.min(maxShortCap, remainingTotalSlots, remainingTtsForShorts);

    return {
      longCount: chosenLongs,
      shortCount: chosenShorts,
      totalCount: chosenLongs + chosenShorts,
    };
  };

  const apiOptimalMix = computeMixedPlan(apiLongMax, apiShortUnitBudget, apiShortUnitBudget, apiShortUnitBudget, true);
  const recommendedMix = computeMixedPlan(
    allowedLongNow,
    allowedShortNow,
    limitRemainingTotalToday,
    apiShortUnitBudget,
    true
  );

  const apiExhausted =
    (!shortCapCheck.canComplete && !longCapCheck.canComplete) ||
    (shortCapCheck.shortsSupportedByApi === 0 && longCapCheck.longsSupportedByApi === 0);

  const primaryApiBlocker = shortCapCheck.blocker || longCapCheck.blocker || null;

  let limitingFactor: 'none' | 'production_limit' | 'google_ai_capacity' = 'none';
  if (limits.lockedForLong && limits.lockedForShort) {
    limitingFactor = 'production_limit';
  } else if (apiExhausted) {
    limitingFactor = 'google_ai_capacity';
  }

  return {
    limitingFactor,
    apiExhausted,
    allowedLongNow,
    allowedShortNow,
    limitRemainingLongToday,
    limitRemainingShortToday,
    limitRemainingTotalToday,
    apiSupportedLongToday: longCapCheck.longsSupportedByApi,
    apiSupportedShortToday: shortCapCheck.shortsSupportedByApi,
    apiOptimalMix,
    recommendedMix,
    capacityBanner: apiExhausted
      ? {
          title: 'GOOGLE AI CAPACITY REACHED',
          message:
            'Your available AI capacity has been exhausted or is insufficient for the next production job. Your production factory has paused to protect your API usage and prevent unnecessary requests. Your existing videos and queued work are safe.',
          providerId: primaryApiBlocker?.providerId || 'proj-default',
          model: primaryApiBlocker?.model || 'gemini',
          reason: primaryApiBlocker?.reason || 'Available AI quota insufficient for completion.',
          resetIso: primaryApiBlocker?.resetIso || null,
          resetVerified: primaryApiBlocker?.resetVerified ?? false,
          resetNote: primaryApiBlocker?.resetVerified && primaryApiBlocker?.resetIso
            ? `Provider reset reported at ${primaryApiBlocker.resetIso}`
            : 'Reset time is unverified by provider — check Google AI Studio quota dashboard.',
        }
      : null,
  };
}

export function assertProviderQuotaAvailable(
  providerId: string,
  options: { requirePaidPermission?: boolean; estimatedSpendUsd?: number } = {}
) {
  const cfg = db
    .prepare(`SELECT * FROM provider_quotas WHERE id = ?`)
    .get(providerId) as ProviderQuotaConfig | undefined;
  if (!cfg) return;

  if (cfg.enabled !== 1) {
    throw new QuotaPausedError(providerId, `${cfg.display_name} is disabled by owner configuration.`, null, {
      resetVerified: false,
      model: cfg.model,
    });
  }

  if (
    (cfg.is_paid_model === 1 || options.requirePaidPermission) &&
    cfg.free_only_mode === 1 &&
    cfg.allow_paid_fallback !== 1
  ) {
    throw new QuotaPausedError(
      providerId,
      `${cfg.display_name} requires paid quota and Free-Only mode is active (paid fallback not permitted).`,
      null,
      { resetVerified: false, model: cfg.model }
    );
  }

  if (cfg.retry_after_until && Date.parse(cfg.retry_after_until) > Date.now()) {
    throw new QuotaPausedError(
      providerId,
      `${cfg.display_name} (${cfg.model}) is in provider rate-limit cooldown until ${cfg.retry_after_until}.`,
      cfg.retry_after_until,
      { resetVerified: true, model: cfg.model }
    );
  }

  // Enforce Project-Level shared pool (multiple keys share 1x project pool)
  const proj = getGoogleAiProjectsReport().find((p) => p.id === cfg.project_id_ref);
  if (proj && cfg.env_key_name === 'GEMINI_API_KEY') {
    if (proj.usage.dailyRequests >= proj.safeDailyRpdCap) {
      throw new QuotaPausedError(
        proj.id,
        `Google AI project "${proj.project_id}" reached safe daily request allowance (${proj.usage.dailyRequests}/${proj.safeDailyRpdCap}).`,
        null,
        { resetVerified: false, model: cfg.model }
      );
    }
    if (proj.project_rpm_limit > 0 && proj.usage.requestsLastMinute >= proj.project_rpm_limit) {
      const resetAt = new Date(Date.now() + 60_000).toISOString();
      throw new QuotaPausedError(
        proj.id,
        `Google AI project "${proj.project_id}" reached project RPM limit (${proj.usage.requestsLastMinute}/${proj.project_rpm_limit} rpm).`,
        resetAt,
        { resetVerified: true, model: cfg.model }
      );
    }
    if (proj.project_tpm_limit > 0 && proj.usage.tokensLastMinute >= proj.project_tpm_limit) {
      const resetAt = new Date(Date.now() + 60_000).toISOString();
      throw new QuotaPausedError(
        proj.id,
        `Google AI project "${proj.project_id}" reached project TPM limit (${proj.usage.tokensLastMinute}/${proj.project_tpm_limit} tpm).`,
        resetAt,
        { resetVerified: true, model: cfg.model }
      );
    }
    if (
      proj.daily_spending_limit_usd > 0 &&
      proj.usage.dailySpendUsd + (options.estimatedSpendUsd || 0) > proj.daily_spending_limit_usd
    ) {
      throw new QuotaPausedError(
        proj.id,
        `Google AI project daily spending limit ($${proj.daily_spending_limit_usd.toFixed(2)}) reached.`,
        null,
        { resetVerified: false, model: cfg.model }
      );
    }
    if (proj.monthly_spending_limit_usd > 0 && proj.usage.monthlySpendUsd >= proj.monthly_spending_limit_usd) {
      throw new QuotaPausedError(
        proj.id,
        `Google AI project monthly spending limit ($${proj.monthly_spending_limit_usd.toFixed(2)}) reached.`,
        null,
        { resetVerified: false, model: cfg.model }
      );
    }
  }

  const usage = getProviderQuotaUsage(providerId);
  if (cfg.auto_pause_on_limit === 1) {
    const safetyPct = proj?.safety_allowance_pct ?? 85;
    const safeDailyCap =
      cfg.daily_request_limit > 0
        ? Math.max(1, Math.floor((cfg.daily_request_limit * safetyPct) / 100))
        : 0;

    if (safeDailyCap > 0 && usage.dailyRequests >= safeDailyCap) {
      throw new QuotaPausedError(
        providerId,
        `${cfg.display_name} (${cfg.model}) reached safe daily request budget (${usage.dailyRequests}/${safeDailyCap}).`,
        null,
        { resetVerified: false, model: cfg.model }
      );
    }
    if (cfg.monthly_request_limit > 0 && usage.monthlyRequests >= cfg.monthly_request_limit) {
      throw new QuotaPausedError(
        providerId,
        `${cfg.display_name} (${cfg.model}) reached configured monthly request budget (${usage.monthlyRequests}/${cfg.monthly_request_limit}).`,
        null,
        { resetVerified: false, model: cfg.model }
      );
    }
    const nextSpend = usage.dailySpendUsd + (options.estimatedSpendUsd || 0);
    if (cfg.daily_spend_cap_usd > 0 && nextSpend > cfg.daily_spend_cap_usd) {
      throw new QuotaPausedError(
        providerId,
        `${cfg.display_name} reached daily spending cap ($${cfg.daily_spend_cap_usd.toFixed(2)}).`,
        null,
        { resetVerified: false, model: cfg.model }
      );
    }
    if (cfg.monthly_spend_cap_usd > 0 && usage.monthlySpendUsd >= cfg.monthly_spend_cap_usd) {
      throw new QuotaPausedError(
        providerId,
        `${cfg.display_name} reached monthly spending cap ($${cfg.monthly_spend_cap_usd.toFixed(2)}).`,
        null,
        { resetVerified: false, model: cfg.model }
      );
    }
  }
}

export function recordProviderUsageEvent(params: {
  providerId: string;
  provider: string;
  model: string;
  envKeyName?: string;
  operation: string;
  requestsDelta?: number;
  tokensUsed?: number;
  imagesGenerated?: number;
  videoRequests?: number;
  estimatedCostUsd?: number;
  actualCostUsd?: number;
  status?: 'ok' | 'rate_limited' | 'failed';
  httpStatus?: number | null;
  errorMessage?: string | null;
  retryAfterUntil?: string | null;
  jobId?: string | null;
  environmentContext?: 'build_dev' | 'deployed_app';
}) {
  const id = `pue-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const keyIdentifier = getMaskedKeyIdentifier(params.envKeyName || 'GEMINI_API_KEY');
  const cfg = db
    .prepare(`SELECT project_id_ref FROM provider_quotas WHERE id = ?`)
    .get(params.providerId) as { project_id_ref?: string } | undefined;
  const projectRef = cfg?.project_id_ref || 'proj-default';

  db.prepare(`
    INSERT INTO provider_usage_events (
      id, provider_id, project_id_ref, provider, model, key_identifier, operation,
      requests_delta, tokens_used, images_generated, video_requests,
      estimated_cost_usd, actual_cost_usd, status, http_status, error_message, job_id, environment_context
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.providerId,
    projectRef,
    params.provider,
    params.model,
    keyIdentifier,
    params.operation,
    params.requestsDelta ?? 1,
    params.tokensUsed ?? 0,
    params.imagesGenerated ?? 0,
    params.videoRequests ?? 0,
    params.estimatedCostUsd ?? 0,
    params.actualCostUsd ?? 0,
    params.status ?? 'ok',
    params.httpStatus ?? null,
    params.errorMessage ?? null,
    params.jobId ?? null,
    params.environmentContext || 'deployed_app'
  );

  if (params.status === 'rate_limited') {
    db.prepare(`
      UPDATE provider_quotas
      SET last_rate_limit_at = datetime('now'),
          retry_after_until = COALESCE(?, retry_after_until),
          last_error = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(params.retryAfterUntil || null, (params.errorMessage || '').slice(0, 400), params.providerId);
  } else if (params.status === 'failed' && params.errorMessage) {
    db.prepare(`
      UPDATE provider_quotas SET last_error = ?, updated_at = datetime('now') WHERE id = ?
    `).run(params.errorMessage.slice(0, 400), params.providerId);
  } else if (params.status === 'ok') {
    db.prepare(`
      UPDATE provider_quotas SET last_error = NULL, retry_after_until = NULL, last_verified_at = datetime('now'), updated_at = datetime('now') WHERE id = ?
    `).run(params.providerId);
  }
}

export function updateProviderQuotaSettings(
  providerId: string,
  updates: Partial<{
    enabled: boolean | number;
    model: string;
    free_only_mode: boolean | number;
    allow_paid_fallback: boolean | number;
    auto_pause_on_limit: boolean | number;
    daily_request_limit: number;
    monthly_request_limit: number;
    daily_spend_cap_usd: number;
    monthly_spend_cap_usd: number;
    rpm_limit: number;
    tpm_limit: number;
    rpd_limit: number;
    clear_cooldown: boolean;
  }>
) {
  const existing = db
    .prepare(`SELECT * FROM provider_quotas WHERE id = ?`)
    .get(providerId) as ProviderQuotaConfig | undefined;
  if (!existing) throw new Error('Provider quota config not found.');

  const fields: string[] = [];
  const params: unknown[] = [];

  if (updates.enabled !== undefined) {
    fields.push('enabled = ?');
    params.push(updates.enabled ? 1 : 0);
  }
  if (updates.model !== undefined && updates.model.trim()) {
    fields.push('model = ?');
    params.push(updates.model.trim());
  }
  if (updates.free_only_mode !== undefined) {
    fields.push('free_only_mode = ?');
    params.push(updates.free_only_mode ? 1 : 0);
  }
  if (updates.allow_paid_fallback !== undefined) {
    fields.push('allow_paid_fallback = ?');
    params.push(updates.allow_paid_fallback ? 1 : 0);
  }
  if (updates.auto_pause_on_limit !== undefined) {
    fields.push('auto_pause_on_limit = ?');
    params.push(updates.auto_pause_on_limit ? 1 : 0);
  }
  if (updates.daily_request_limit !== undefined) {
    fields.push('daily_request_limit = ?');
    params.push(Math.max(0, Math.floor(Number(updates.daily_request_limit))));
  }
  if (updates.monthly_request_limit !== undefined) {
    fields.push('monthly_request_limit = ?');
    params.push(Math.max(0, Math.floor(Number(updates.monthly_request_limit))));
  }
  if (updates.daily_spend_cap_usd !== undefined) {
    fields.push('daily_spend_cap_usd = ?');
    params.push(Math.max(0, Number(updates.daily_spend_cap_usd)));
  }
  if (updates.monthly_spend_cap_usd !== undefined) {
    fields.push('monthly_spend_cap_usd = ?');
    params.push(Math.max(0, Number(updates.monthly_spend_cap_usd)));
  }
  if (updates.rpm_limit !== undefined) {
    fields.push('rpm_limit = ?');
    params.push(Math.max(0, Math.floor(Number(updates.rpm_limit))));
  }
  if (updates.tpm_limit !== undefined) {
    fields.push('tpm_limit = ?');
    params.push(Math.max(0, Math.floor(Number(updates.tpm_limit))));
  }
  if (updates.rpd_limit !== undefined) {
    fields.push('rpd_limit = ?');
    params.push(Math.max(0, Math.floor(Number(updates.rpd_limit))));
  }
  if (updates.clear_cooldown) {
    fields.push('retry_after_until = NULL');
    fields.push('last_error = NULL');
  }

  if (fields.length > 0) {
    fields.push(`updated_at = datetime('now')`);
    db.prepare(`UPDATE provider_quotas SET ${fields.join(', ')} WHERE id = ?`).run(...params, providerId);
  }

  return getAllProviderQuotasReport().find((p) => p.id === providerId);
}

export function updateGoogleAiProject(
  projectRefId: string,
  updates: Partial<{
    project_id: string;
    display_name: string;
    billing_status: 'free_tier' | 'pay_as_you_go' | 'unverified';
    daily_spending_limit_usd: number;
    monthly_spending_limit_usd: number;
    safety_allowance_pct: number;
    project_rpm_limit: number;
    project_tpm_limit: number;
    project_rpd_limit: number;
    notes: string;
  }>
) {
  const existing = db
    .prepare(`SELECT * FROM google_ai_projects WHERE id = ?`)
    .get(projectRefId) as GoogleAiProjectConfig | undefined;
  if (!existing) throw new Error('Google AI project not found.');

  const fields: string[] = [];
  const params: unknown[] = [];

  if (updates.project_id !== undefined && updates.project_id.trim()) {
    fields.push('project_id = ?');
    params.push(updates.project_id.trim());
  }
  if (updates.display_name !== undefined && updates.display_name.trim()) {
    fields.push('display_name = ?');
    params.push(updates.display_name.trim());
  }
  if (updates.billing_status && ['free_tier', 'pay_as_you_go', 'unverified'].includes(updates.billing_status)) {
    fields.push('billing_status = ?');
    params.push(updates.billing_status);
  }
  if (updates.daily_spending_limit_usd !== undefined) {
    fields.push('daily_spending_limit_usd = ?');
    params.push(Math.max(0, Number(updates.daily_spending_limit_usd)));
  }
  if (updates.monthly_spending_limit_usd !== undefined) {
    fields.push('monthly_spending_limit_usd = ?');
    params.push(Math.max(0, Number(updates.monthly_spending_limit_usd)));
  }
  if (updates.safety_allowance_pct !== undefined) {
    fields.push('safety_allowance_pct = ?');
    params.push(Math.max(10, Math.min(100, Math.floor(Number(updates.safety_allowance_pct)))));
  }
  if (updates.project_rpm_limit !== undefined) {
    fields.push('project_rpm_limit = ?');
    params.push(Math.max(1, Math.floor(Number(updates.project_rpm_limit))));
  }
  if (updates.project_tpm_limit !== undefined) {
    fields.push('project_tpm_limit = ?');
    params.push(Math.max(1000, Math.floor(Number(updates.project_tpm_limit))));
  }
  if (updates.project_rpd_limit !== undefined) {
    fields.push('project_rpd_limit = ?');
    params.push(Math.max(1, Math.floor(Number(updates.project_rpd_limit))));
  }
  if (updates.notes !== undefined) {
    fields.push('notes = ?');
    params.push(updates.notes);
  }

  if (fields.length > 0) {
    fields.push(`updated_at = datetime('now')`);
    db.prepare(`UPDATE google_ai_projects SET ${fields.join(', ')} WHERE id = ?`).run(...params, projectRefId);
  }

  return getGoogleAiProjectsReport().find((p) => p.id === projectRefId);
}

export function addGoogleAiKeyToProject(params: {
  projectRefId: string;
  label: string;
  envVarName: string;
  usageContext: 'build_dev' | 'deployed_app';
}) {
  const proj = db
    .prepare(`SELECT id FROM google_ai_projects WHERE id = ?`)
    .get(params.projectRefId);
  if (!proj) throw new Error('Google AI project not found.');

  const envName = params.envVarName.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '') || 'GEMINI_API_KEY';
  const fingerprint = getMaskedKeyIdentifier(envName);
  const id = `key-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  db.prepare(`
    INSERT INTO google_ai_keys (
      id, project_id_ref, label, env_var_name, key_fingerprint, usage_context, is_primary, enabled
    ) VALUES (?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    id,
    params.projectRefId,
    params.label.trim() || `${envName} Key`,
    envName,
    fingerprint,
    params.usageContext === 'build_dev' ? 'build_dev' : 'deployed_app',
    process.env[envName]?.trim() ? 1 : 0
  );

  // Return full project report explicitly demonstrating quotaMultiplier remains 1
  return getGoogleAiProjectsReport().find((p) => p.id === params.projectRefId);
}

export async function verifyGeminiProjectConnectivity(projectRefId: string) {
  const proj = db
    .prepare(`SELECT * FROM google_ai_projects WHERE id = ?`)
    .get(projectRefId) as GoogleAiProjectConfig | undefined;
  if (!proj) throw new Error('Google AI project not found.');

  const keyPresent = Boolean(process.env.GEMINI_API_KEY?.trim());
  const nowIso = new Date().toISOString();

  if (!keyPresent) {
    db.prepare(`
      UPDATE google_ai_projects
      SET provider_quota_source = 'unavailable',
          last_capacity_check_at = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(nowIso, projectRefId);

    return {
      ok: false,
      checkedAt: nowIso,
      providerQuotaSource: 'unavailable',
      message: 'GEMINI_API_KEY not configured in runtime secrets. Provider quota unavailable.',
      project: getGoogleAiProjectsReport().find((p) => p.id === projectRefId),
    };
  }

  // Probe the public models metadata endpoint without generating tokens (zero token spend!)
  try {
    const resp = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=5', {
      headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY!.trim() },
    });
    const rpmHdr = resp.headers.get('x-ratelimit-limit-requests');
    const tpmHdr = resp.headers.get('x-ratelimit-limit-tokens');
    const rpdHdr = resp.headers.get('x-ratelimit-limit-requests-day');
    const hasProviderLimits = Boolean(rpmHdr || tpmHdr || rpdHdr);

    db.prepare(`
      UPDATE google_ai_projects
      SET provider_quota_source = ?,
          last_capacity_check_at = ?,
          project_rpm_limit = COALESCE(?, project_rpm_limit),
          project_tpm_limit = COALESCE(?, project_tpm_limit),
          project_rpd_limit = COALESCE(?, project_rpd_limit),
          updated_at = datetime('now')
      WHERE id = ?
    `).run(
      hasProviderLimits ? 'provider_reported' : 'unavailable',
      nowIso,
      rpmHdr ? Number(rpmHdr) : null,
      tpmHdr ? Number(tpmHdr) : null,
      rpdHdr ? Number(rpdHdr) : null,
      projectRefId
    );

    return {
      ok: resp.ok,
      httpStatus: resp.status,
      checkedAt: nowIso,
      providerQuotaSource: hasProviderLimits ? 'provider_reported' : 'unavailable',
      message: hasProviderLimits
        ? 'Provider rate-limit headers detected and synced.'
        : 'Key verified against Gemini API models endpoint (HTTP ' +
          resp.status +
          '). Google Gemini Developer API does not return remaining quota headers; provider-reported remaining quota remains unavailable and local safety allowance is enforced.',
      project: getGoogleAiProjectsReport().find((p) => p.id === projectRefId),
    };
  } catch (err) {
    db.prepare(`
      UPDATE google_ai_projects
      SET provider_quota_source = 'unavailable',
          last_capacity_check_at = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(nowIso, projectRefId);
    return {
      ok: false,
      checkedAt: nowIso,
      providerQuotaSource: 'unavailable',
      message: err instanceof Error ? err.message : 'Capacity probe failed.',
      project: getGoogleAiProjectsReport().find((p) => p.id === projectRefId),
    };
  }
}
