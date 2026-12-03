import crypto from 'crypto';
import { db, STORAGE_DIR } from '../db.js';
import fs from 'fs';
import path from 'path';

export interface SubscriptionPlanRecord {
  id: string;
  name: string;
  tagline: string;
  description: string;
  price_amount: number;
  currency: string;
  billing_period: string;
  duration_days: number;
  daily_video_limit: number;
  monthly_video_limit: number;
  daily_script_limit: number;
  monthly_script_limit: number;
  bulk_batch_max: number;
  max_channels: number;
  storage_quota_bytes: number;
  retention_days: number;
  features_json: string;
  is_active: number;
  is_public: number;
  sort_order: number;
  updated_at: string;
}

export interface BankTransferConfigRecord {
  id: string;
  bank_name: string;
  account_name: string;
  account_number: string;
  supported_currency: string;
  payment_instructions: string;
  reference_prefix: string;
  reference_rules: string;
  is_configured: number;
  updated_at: string;
}

export interface PaymentRequestRecord {
  id: string;
  workspace_id: string;
  user_id: string;
  plan_id: string;
  transaction_reference: string;
  submitted_bank_ref: string;
  amount: number;
  currency: string;
  status: string;
  proof_file_path: string;
  proof_mime_type: string;
  customer_note: string;
  reviewer_note: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  subscription_start_at: string | null;
  subscription_expires_at: string | null;
  created_at: string;
}

export interface WorkspaceUsageOverview {
  workspaceId: string;
  effectivePlan: SubscriptionPlanRecord;
  subscriptionStatus: 'active' | 'grace_period' | 'expired' | 'free';
  startedAt: string | null;
  expiresAt: string | null;
  graceUntil: string | null;
  usage: {
    videosToday: number;
    videosThisMonth: number;
    scriptsToday: number;
    scriptsThisMonth: number;
    channelsUsed: number;
    storageBytesUsed: number;
  };
  remaining: {
    videosToday: number;
    videosThisMonth: number;
    scriptsToday: number;
    scriptsThisMonth: number;
    channels: number;
    bulkBatchMax: number;
  };
}

export class PlanQuotaError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  constructor(message: string, code = 'PLAN_QUOTA_REACHED', statusCode = 429) {
    super(message);
    this.name = 'PlanQuotaError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function getPublicPlans(): SubscriptionPlanRecord[] {
  return db
    .prepare(
      `SELECT * FROM subscription_plans WHERE is_active = 1 AND is_public = 1 ORDER BY sort_order ASC, price_amount ASC`
    )
    .all() as SubscriptionPlanRecord[];
}

export function getAllPlansAdmin(): SubscriptionPlanRecord[] {
  return db
    .prepare(`SELECT * FROM subscription_plans ORDER BY sort_order ASC, price_amount ASC`)
    .all() as SubscriptionPlanRecord[];
}

export function getPlanById(id: string): SubscriptionPlanRecord | undefined {
  return db.prepare(`SELECT * FROM subscription_plans WHERE id = ?`).get(id) as
    | SubscriptionPlanRecord
    | undefined;
}

export function createSubscriptionPlan(input: {
  id?: string;
  name: string;
  tagline?: string;
  description?: string;
  price_amount: number;
  currency?: string;
  billing_period?: string;
  duration_days?: number;
  daily_video_limit: number;
  monthly_video_limit: number;
  daily_script_limit: number;
  monthly_script_limit: number;
  bulk_batch_max: number;
  max_channels: number;
  storage_quota_bytes?: number;
  retention_days?: number;
  features?: Record<string, boolean>;
  is_public?: boolean;
  sort_order?: number;
}): SubscriptionPlanRecord {
  const cleanName = input.name?.trim();
  if (!cleanName) throw new Error('Package name is required.');
  const rawSlug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const id = (input.id || `${rawSlug}_${Date.now().toString(36)}`).slice(0, 40);
  if (getPlanById(id)) {
    throw new Error(`A package with ID "${id}" already exists.`);
  }
  const priceAmount = Math.max(0, Number(input.price_amount || 0));
  const durationDays = Math.max(0, Math.round(Number(input.duration_days ?? 30)));
  const dailyVideo = Math.max(0, Math.round(Number(input.daily_video_limit || 1)));
  const monthlyVideo = Math.max(dailyVideo, Math.round(Number(input.monthly_video_limit || 10)));
  const dailyScript = Math.max(0, Math.round(Number(input.daily_script_limit || 3)));
  const monthlyScript = Math.max(dailyScript, Math.round(Number(input.monthly_script_limit || 30)));
  const bulkMax = Math.max(1, Math.min(20, Math.round(Number(input.bulk_batch_max || 5))));
  const maxChannels = Math.max(1, Math.round(Number(input.max_channels || 2)));
  const storageBytes = Math.max(512 * 1024 * 1024, Number(input.storage_quota_bytes || 10 * 1024 ** 3));
  const retentionDays = Math.max(7, Math.round(Number(input.retention_days ?? 30)));

  db.prepare(`
    INSERT INTO subscription_plans (
      id, name, tagline, description, price_amount, currency, billing_period, duration_days,
      daily_video_limit, monthly_video_limit, daily_script_limit, monthly_script_limit,
      bulk_batch_max, max_channels, storage_quota_bytes, retention_days, features_json,
      is_active, is_public, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(
    id,
    cleanName,
    (input.tagline || '').trim(),
    (input.description || '').trim(),
    priceAmount,
    (input.currency || 'USD').trim().toUpperCase(),
    (input.billing_period || 'monthly').trim(),
    durationDays,
    dailyVideo,
    monthlyVideo,
    dailyScript,
    monthlyScript,
    bulkMax,
    maxChannels,
    storageBytes,
    retentionDays,
    JSON.stringify(
      input.features || {
        aiScripts: true,
        thumbnails: true,
        narration: true,
        videoEditing: true,
        bulkProduction: true,
        contentScheduling: true,
        uploadCompanion: true,
        policyChecks: true,
      }
    ),
    input.is_public === false ? 0 : 1,
    Math.round(Number(input.sort_order ?? 10))
  );

  return getPlanById(id)!;
}

export function updateSubscriptionPlan(
  id: string,
  updates: Partial<{
    name: string;
    tagline: string;
    description: string;
    price_amount: number;
    currency: string;
    billing_period: string;
    duration_days: number;
    daily_video_limit: number;
    monthly_video_limit: number;
    daily_script_limit: number;
    monthly_script_limit: number;
    bulk_batch_max: number;
    max_channels: number;
    storage_quota_bytes: number;
    retention_days: number;
    features: Record<string, boolean>;
    is_active: boolean | number;
    is_public: boolean | number;
    sort_order: number;
  }>
): SubscriptionPlanRecord {
  const existing = getPlanById(id);
  if (!existing) throw new Error('Package not found.');

  if ((id === 'free' || id === 'founder_unlimited') && updates.is_active === false) {
    throw new Error(`Core plan "${id}" cannot be deactivated.`);
  }

  const nextName = updates.name !== undefined ? String(updates.name).trim() || existing.name : existing.name;
  const nextTagline = updates.tagline !== undefined ? String(updates.tagline).trim() : existing.tagline;
  const nextDesc = updates.description !== undefined ? String(updates.description).trim() : existing.description;
  const nextPrice =
    updates.price_amount !== undefined ? Math.max(0, Number(updates.price_amount)) : existing.price_amount;
  const nextCurrency =
    updates.currency !== undefined
      ? String(updates.currency).trim().toUpperCase() || existing.currency
      : existing.currency;
  const nextBillingPeriod =
    updates.billing_period !== undefined ? String(updates.billing_period).trim() : existing.billing_period;
  const nextDurationDays =
    updates.duration_days !== undefined
      ? Math.max(0, Math.round(Number(updates.duration_days)))
      : existing.duration_days;
  const nextDailyVideo =
    updates.daily_video_limit !== undefined
      ? Math.max(0, Math.round(Number(updates.daily_video_limit)))
      : existing.daily_video_limit;
  const nextMonthlyVideo =
    updates.monthly_video_limit !== undefined
      ? Math.max(0, Math.round(Number(updates.monthly_video_limit)))
      : existing.monthly_video_limit;
  const nextDailyScript =
    updates.daily_script_limit !== undefined
      ? Math.max(0, Math.round(Number(updates.daily_script_limit)))
      : existing.daily_script_limit;
  const nextMonthlyScript =
    updates.monthly_script_limit !== undefined
      ? Math.max(0, Math.round(Number(updates.monthly_script_limit)))
      : existing.monthly_script_limit;
  const nextBulk =
    updates.bulk_batch_max !== undefined
      ? Math.max(1, Math.min(20, Math.round(Number(updates.bulk_batch_max))))
      : existing.bulk_batch_max;
  const nextChannels =
    updates.max_channels !== undefined
      ? Math.max(1, Math.round(Number(updates.max_channels)))
      : existing.max_channels;
  const nextStorage =
    updates.storage_quota_bytes !== undefined
      ? Math.max(0, Math.round(Number(updates.storage_quota_bytes)))
      : existing.storage_quota_bytes;
  const nextRetention =
    updates.retention_days !== undefined
      ? Math.max(0, Math.round(Number(updates.retention_days)))
      : existing.retention_days;
  const nextFeaturesJson = updates.features ? JSON.stringify(updates.features) : existing.features_json;
  const nextIsActive =
    updates.is_active !== undefined ? (updates.is_active ? 1 : 0) : existing.is_active;
  const nextIsPublic =
    updates.is_public !== undefined ? (updates.is_public ? 1 : 0) : existing.is_public;
  const nextSort =
    updates.sort_order !== undefined ? Math.round(Number(updates.sort_order)) : existing.sort_order;

  db.prepare(`
    UPDATE subscription_plans SET
      name = ?, tagline = ?, description = ?, price_amount = ?, currency = ?,
      billing_period = ?, duration_days = ?, daily_video_limit = ?, monthly_video_limit = ?,
      daily_script_limit = ?, monthly_script_limit = ?, bulk_batch_max = ?, max_channels = ?,
      storage_quota_bytes = ?, retention_days = ?, features_json = ?,
      is_active = ?, is_public = ?, sort_order = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    nextName,
    nextTagline,
    nextDesc,
    nextPrice,
    nextCurrency,
    nextBillingPeriod,
    nextDurationDays,
    nextDailyVideo,
    nextMonthlyVideo,
    nextDailyScript,
    nextMonthlyScript,
    nextBulk,
    nextChannels,
    nextStorage,
    nextRetention,
    nextFeaturesJson,
    nextIsActive,
    nextIsPublic,
    nextSort,
    id
  );

  // Sync active workspaces currently on this plan cleanly (excluding founder)
  if (id !== 'founder_unlimited') {
    db.prepare(
      `UPDATE workspaces SET storage_quota_bytes = ?, retention_days = ?, updated_at = datetime('now') WHERE plan_id = ? AND account_type != 'founder'`
    ).run(nextStorage, nextRetention, id);
  }

  return getPlanById(id)!;
}

export function getBankTransferConfig(publicCheckoutOnly = false): BankTransferConfigRecord {
  const row = db.prepare(`SELECT * FROM bank_transfer_configs WHERE id = 'default'`).get() as
    | BankTransferConfigRecord
    | undefined;
  const cfg: BankTransferConfigRecord = row || {
    id: 'default',
    bank_name: '',
    account_name: '',
    account_number: '',
    supported_currency: 'NGN',
    payment_instructions:
      'Transfer the exact package amount and submit your bank transfer reference and proof for Founder verification.',
    reference_prefix: 'TBM',
    reference_rules: 'Always include your TBM checkout reference in your bank narration.',
    is_configured: 0,
    updated_at: new Date().toISOString(),
  };

  if (publicCheckoutOnly && cfg.is_configured !== 1) {
    return {
      ...cfg,
      bank_name: '',
      account_name: '',
      account_number: '',
    };
  }
  return cfg;
}

export function updateBankTransferConfig(input: Record<string, unknown>): BankTransferConfigRecord {
  // Never accept sensitive credential fields
  const forbiddenKeys = ['pin', 'card_pin', 'cvv', 'password', 'internet_banking_password', 'token'];
  for (const key of Object.keys(input)) {
    if (forbiddenKeys.includes(key.toLowerCase())) {
      throw new Error(`Security policy violation: "${key}" is never collected or stored.`);
    }
  }

  const prev = getBankTransferConfig(false);
  const bankName =
    input.bank_name !== undefined ? String(input.bank_name).trim() : prev.bank_name;
  const accountName =
    input.account_name !== undefined ? String(input.account_name).trim() : prev.account_name;
  const accountNumber =
    input.account_number !== undefined ? String(input.account_number).trim() : prev.account_number;
  const supportedCurrency =
    input.supported_currency !== undefined
      ? String(input.supported_currency).trim().toUpperCase() || prev.supported_currency
      : prev.supported_currency;
  const instructions =
    input.payment_instructions !== undefined
      ? String(input.payment_instructions).trim()
      : prev.payment_instructions;
  const prefix =
    input.reference_prefix !== undefined
      ? String(input.reference_prefix).trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'TBM'
      : prev.reference_prefix;
  const rules =
    input.reference_rules !== undefined ? String(input.reference_rules).trim() : prev.reference_rules;

  const isConfigured =
    bankName.length >= 2 && accountName.length >= 2 && accountNumber.length >= 6 ? 1 : 0;

  db.prepare(`
    UPDATE bank_transfer_configs SET
      bank_name = ?, account_name = ?, account_number = ?, supported_currency = ?,
      payment_instructions = ?, reference_prefix = ?, reference_rules = ?,
      is_configured = ?, updated_at = datetime('now')
    WHERE id = 'default'
  `).run(
    bankName,
    accountName,
    accountNumber,
    supportedCurrency,
    instructions,
    prefix,
    rules,
    isConfigured
  );

  return getBankTransferConfig(false);
}

export function getWorkspaceSubscriptionAndUsage(workspaceId: string): WorkspaceUsageOverview {
  const ws = db.prepare(`SELECT * FROM workspaces WHERE id = ?`).get(workspaceId) as
    | { id: string; account_type: string; plan_id: string }
    | undefined;

  const isFounder = ws?.account_type === 'founder' || workspaceId === 'ws-founder';
  const freePlan = getPlanById('free') || getAllPlansAdmin()[0];

  if (isFounder) {
    const founderPlan = getPlanById('founder_unlimited') || freePlan;
    return {
      workspaceId,
      effectivePlan: founderPlan,
      subscriptionStatus: 'active',
      startedAt: null,
      expiresAt: null,
      graceUntil: null,
      usage: {
        videosToday: 0,
        videosThisMonth: 0,
        scriptsToday: 0,
        scriptsThisMonth: 0,
        channelsUsed: (
          db.prepare(`SELECT COUNT(*) as c FROM channels WHERE workspace_id = ?`).get(workspaceId) as { c: number }
        ).c,
        storageBytesUsed: 0,
      },
      remaining: {
        videosToday: 999,
        videosThisMonth: 9999,
        scriptsToday: 999,
        scriptsThisMonth: 9999,
        channels: 99,
        bulkBatchMax: 20,
      },
    };
  }

  let sub = db
    .prepare(`SELECT * FROM workspace_subscriptions WHERE workspace_id = ?`)
    .get(workspaceId) as
    | {
        id: string;
        plan_id: string;
        status: string;
        started_at: string | null;
        expires_at: string | null;
        grace_until: string | null;
      }
    | undefined;

  let subscriptionStatus: WorkspaceUsageOverview['subscriptionStatus'] = 'free';
  let activePlanId = ws?.plan_id && getPlanById(ws.plan_id) ? ws.plan_id : 'free';
  // Legacy safeguard: map old 'starter'/'agency' if any exist
  if (activePlanId === 'starter') activePlanId = 'free';
  if (activePlanId === 'agency') activePlanId = 'studio';

  if (sub && sub.plan_id !== 'free') {
    const nowMs = Date.now();
    const expMs = sub.expires_at ? Date.parse(sub.expires_at) : 0;
    const graceMs = sub.grace_until ? Date.parse(sub.grace_until) : expMs + 3 * 86400 * 1000;

    if (expMs > 0 && nowMs > graceMs) {
      // Expired beyond grace window -> downgrade automatically to free
      db.prepare(
        `UPDATE workspace_subscriptions SET status = 'expired', plan_id = 'free', updated_at = datetime('now') WHERE id = ?`
      ).run(sub.id);
      db.prepare(
        `UPDATE workspaces SET plan_id = 'free', storage_quota_bytes = ?, retention_days = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(freePlan.storage_quota_bytes, freePlan.retention_days, workspaceId);
      activePlanId = 'free';
      subscriptionStatus = 'expired';
    } else if (expMs > 0 && nowMs > expMs) {
      if (sub.status !== 'grace_period') {
        db.prepare(
          `UPDATE workspace_subscriptions SET status = 'grace_period', updated_at = datetime('now') WHERE id = ?`
        ).run(sub.id);
      }
      activePlanId = sub.plan_id;
      subscriptionStatus = 'grace_period';
    } else {
      activePlanId = sub.plan_id;
      subscriptionStatus = 'active';
    }
  } else {
    activePlanId = 'free';
    subscriptionStatus = 'free';
  }

  const effectivePlan = getPlanById(activePlanId) || freePlan;

  const videosToday = (
    db
      .prepare(
        `SELECT (
           SELECT COUNT(*) FROM videos WHERE workspace_id = ? AND date(created_at) = date('now')
         ) + (
           SELECT COUNT(*) FROM production_jobs
           WHERE workspace_id = ? AND status IN ('queued','running')
             AND date(created_at) = date('now')
             AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.job_id = production_jobs.id)
         ) as c`
      )
      .get(workspaceId, workspaceId) as { c: number }
  ).c;

  const videosThisMonth = (
    db
      .prepare(
        `SELECT (
           SELECT COUNT(*) FROM videos WHERE workspace_id = ? AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')
         ) + (
           SELECT COUNT(*) FROM production_jobs
           WHERE workspace_id = ? AND status IN ('queued','running')
             AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')
             AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.job_id = production_jobs.id)
         ) as c`
      )
      .get(workspaceId, workspaceId) as { c: number }
  ).c;

  const scriptsToday = (
    db
      .prepare(`SELECT COUNT(*) as c FROM scripts WHERE workspace_id = ? AND date(created_at) = date('now')`)
      .get(workspaceId) as { c: number }
  ).c;

  const scriptsThisMonth = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM scripts WHERE workspace_id = ? AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')`
      )
      .get(workspaceId) as { c: number }
  ).c;

  const channelsUsed = (
    db.prepare(`SELECT COUNT(*) as c FROM channels WHERE workspace_id = ?`).get(workspaceId) as { c: number }
  ).c;

  const storageBytesUsed = (
    db
      .prepare(
        `SELECT
           COALESCE((SELECT SUM(file_size_bytes) FROM videos WHERE workspace_id = ?), 0) +
           COALESCE((SELECT SUM(file_size_bytes) FROM media_assets WHERE workspace_id = ?), 0) +
           COALESCE((SELECT SUM(file_size_bytes) FROM gaming_recordings WHERE workspace_id = ?), 0) as c`
      )
      .get(workspaceId, workspaceId, workspaceId) as { c: number }
  ).c;

  return {
    workspaceId,
    effectivePlan,
    subscriptionStatus,
    startedAt: sub?.started_at || null,
    expiresAt: sub?.expires_at || null,
    graceUntil: sub?.grace_until || null,
    usage: {
      videosToday,
      videosThisMonth,
      scriptsToday,
      scriptsThisMonth,
      channelsUsed,
      storageBytesUsed,
    },
    remaining: {
      videosToday: Math.max(0, effectivePlan.daily_video_limit - videosToday),
      videosThisMonth: Math.max(0, effectivePlan.monthly_video_limit - videosThisMonth),
      scriptsToday: Math.max(0, effectivePlan.daily_script_limit - scriptsToday),
      scriptsThisMonth: Math.max(0, effectivePlan.monthly_script_limit - scriptsThisMonth),
      channels: Math.max(0, effectivePlan.max_channels - channelsUsed),
      bulkBatchMax: effectivePlan.bulk_batch_max,
    },
  };
}

export function assertWorkspacePlanQuota(
  workspaceId: string,
  kind: 'video' | 'script' | 'channel' | 'bulk',
  count = 1,
  options: { excludeJobId?: string; isRerenderExistingJob?: boolean } = {}
): WorkspaceUsageOverview {
  const overview = getWorkspaceSubscriptionAndUsage(workspaceId);
  if (workspaceId === 'ws-founder') return overview;

  if (options.isRerenderExistingJob && options.excludeJobId) {
    const alreadyDone = db
      .prepare(`SELECT id FROM videos WHERE job_id = ?`)
      .get(options.excludeJobId);
    if (alreadyDone) return overview;
  }

  const plan = overview.effectivePlan;
  if (kind === 'channel') {
    if (overview.usage.channelsUsed + count > plan.max_channels) {
      throw new PlanQuotaError(
        `Your ${plan.name} plan allows up to ${plan.max_channels} channels (${overview.usage.channelsUsed} used). Upgrade your plan to add more channels.`,
        'PLAN_CHANNEL_LIMIT'
      );
    }
  } else if (kind === 'script') {
    if (overview.usage.scriptsToday + count > plan.daily_script_limit) {
      throw new PlanQuotaError(
        `Daily script allowance reached on ${plan.name} (${overview.usage.scriptsToday}/${plan.daily_script_limit} today). Upgrade or try tomorrow.`,
        'PLAN_DAILY_SCRIPT_LIMIT'
      );
    }
    if (overview.usage.scriptsThisMonth + count > plan.monthly_script_limit) {
      throw new PlanQuotaError(
        `Monthly script allowance reached on ${plan.name} (${overview.usage.scriptsThisMonth}/${plan.monthly_script_limit} this month).`,
        'PLAN_MONTHLY_SCRIPT_LIMIT'
      );
    }
  } else if (kind === 'video' || kind === 'bulk') {
    if (overview.usage.storageBytesUsed >= plan.storage_quota_bytes) {
      throw new PlanQuotaError(
        `Workspace storage quota reached on ${plan.name}. Delete unused files or upgrade your plan.`,
        'PLAN_STORAGE_LIMIT'
      );
    }
    if (kind === 'bulk' && count > plan.bulk_batch_max) {
      throw new PlanQuotaError(
        `Your ${plan.name} plan allows bulk batches up to ${plan.bulk_batch_max} videos per run (requested ${count}). Upgrade for larger batches.`,
        'PLAN_BULK_LIMIT'
      );
    }
    if (overview.usage.videosToday + count > plan.daily_video_limit) {
      throw new PlanQuotaError(
        `Daily video allowance reached on ${plan.name} (${overview.usage.videosToday}/${plan.daily_video_limit} today, requested ${count}).`,
        'PLAN_DAILY_VIDEO_LIMIT'
      );
    }
    if (overview.usage.videosThisMonth + count > plan.monthly_video_limit) {
      throw new PlanQuotaError(
        `Monthly video allowance reached on ${plan.name} (${overview.usage.videosThisMonth}/${plan.monthly_video_limit} this month, requested ${count}).`,
        'PLAN_MONTHLY_VIDEO_LIMIT'
      );
    }
  }

  return overview;
}

export function createCheckoutIntent(params: {
  workspaceId: string;
  userId: string;
  planId: string;
}): {
  paymentRequest: PaymentRequestRecord;
  plan: SubscriptionPlanRecord;
  bankConfig: BankTransferConfigRecord;
} {
  if (params.workspaceId === 'ws-founder') {
    throw new Error('Founder workspace is already permanently active.');
  }
  const plan = getPlanById(params.planId);
  if (!plan || plan.is_active !== 1 || plan.is_public !== 1) {
    throw new Error('Selected package is not currently available.');
  }
  if (plan.price_amount <= 0) {
    throw new Error('Free plan requires no bank transfer payment.');
  }

  const bankConfig = getBankTransferConfig(true);
  if (bankConfig.is_configured !== 1) {
    throw new Error('Bank transfer payment details have not yet been configured by the platform administrator.');
  }

  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  const prefix = bankConfig.reference_prefix || 'TBM';
  const transactionReference = `${prefix}-${datePart}-${randPart}`;
  const id = `pay-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

  db.transaction(() => {
    db.prepare(`
      INSERT INTO payment_requests (
        id, workspace_id, user_id, plan_id, transaction_reference,
        amount, currency, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'awaiting_transfer')
    `).run(
      id,
      params.workspaceId,
      params.userId,
      plan.id,
      transactionReference,
      plan.price_amount,
      plan.currency
    );

    db.prepare(`
      INSERT INTO payment_audit_logs (
        id, payment_id, workspace_id, actor, action, previous_status, next_status, detail_json
      ) VALUES (?, ?, ?, ?, 'checkout_created', '', 'awaiting_transfer', ?)
    `).run(
      `pal-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      id,
      params.workspaceId,
      params.userId,
      JSON.stringify({ planId: plan.id, amount: plan.price_amount, currency: plan.currency, transactionReference })
    );
  }).immediate();

  const paymentRequest = db
    .prepare(`SELECT * FROM payment_requests WHERE id = ?`)
    .get(id) as PaymentRequestRecord;

  return { paymentRequest, plan, bankConfig };
}

export function submitPaymentTransfer(params: {
  workspaceId: string;
  userId: string;
  paymentId: string;
  submittedBankRef: string;
  proofFilePath?: string;
  proofMimeType?: string;
  customerNote?: string;
}): PaymentRequestRecord {
  const bankRef = params.submittedBankRef.trim();
  if (!bankRef || bankRef.length < 4) {
    throw new Error('A valid bank transfer reference (minimum 4 characters) is required.');
  }

  const existing = db
    .prepare(`SELECT * FROM payment_requests WHERE id = ? AND workspace_id = ?`)
    .get(params.paymentId, params.workspaceId) as PaymentRequestRecord | undefined;

  if (!existing) {
    throw new Error('Payment checkout request not found.');
  }
  if (!['awaiting_transfer', 'rejected'].includes(existing.status)) {
    throw new Error(`Payment request cannot be submitted from status "${existing.status}".`);
  }

  const duplicateRef = db
    .prepare(
      `SELECT id FROM payment_requests
       WHERE lower(submitted_bank_ref) = lower(?)
         AND id != ?
         AND status IN ('pending_verification', 'approved')`
    )
    .get(bankRef, existing.id) as { id: string } | undefined;

  if (duplicateRef) {
    throw new Error('This bank transfer reference has already been submitted for verification or approved.');
  }

  db.transaction(() => {
    db.prepare(`
      UPDATE payment_requests SET
        submitted_bank_ref = ?,
        proof_file_path = COALESCE(NULLIF(?, ''), proof_file_path),
        proof_mime_type = COALESCE(NULLIF(?, ''), proof_mime_type),
        customer_note = ?,
        status = 'pending_verification',
        submitted_at = datetime('now')
      WHERE id = ?
    `).run(
      bankRef,
      params.proofFilePath || '',
      params.proofMimeType || '',
      (params.customerNote || '').trim(),
      existing.id
    );

    db.prepare(`
      INSERT INTO payment_audit_logs (
        id, payment_id, workspace_id, actor, action, previous_status, next_status, detail_json
      ) VALUES (?, ?, ?, ?, 'customer_submitted_transfer', ?, 'pending_verification', ?)
    `).run(
      `pal-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      existing.id,
      params.workspaceId,
      params.userId,
      existing.status,
      JSON.stringify({ submittedBankRef: bankRef, hasProof: Boolean(params.proofFilePath) })
    );
  }).immediate();

  return db.prepare(`SELECT * FROM payment_requests WHERE id = ?`).get(existing.id) as PaymentRequestRecord;
}

export function approvePaymentRequest(params: {
  paymentId: string;
  reviewerNote?: string;
  actor?: string;
}): PaymentRequestRecord {
  const tx = db.transaction(() => {
    const reqRow = db.prepare(`SELECT * FROM payment_requests WHERE id = ?`).get(params.paymentId) as
      | PaymentRequestRecord
      | undefined;
    if (!reqRow) throw new Error('Payment request not found.');
    if (reqRow.status !== 'pending_verification') {
      throw new Error(`Cannot approve payment in "${reqRow.status}" state (duplicate/invalid transition blocked).`);
    }

    const plan = getPlanById(reqRow.plan_id);
    if (!plan) throw new Error('Referenced subscription plan no longer exists.');

    const now = new Date();
    const durationDays = Math.max(1, plan.duration_days || 30);
    const expiresAt = new Date(now.getTime() + durationDays * 86400 * 1000);
    const graceUntil = new Date(expiresAt.getTime() + 3 * 86400 * 1000);

    const startIso = now.toISOString();
    const expIso = expiresAt.toISOString();
    const graceIso = graceUntil.toISOString();

    db.prepare(`
      UPDATE payment_requests SET
        status = 'approved',
        reviewer_note = ?,
        reviewed_at = ?,
        reviewed_by = ?,
        subscription_start_at = ?,
        subscription_expires_at = ?
      WHERE id = ?
    `).run(
      (params.reviewerNote || 'Verified and approved by Founder').trim(),
      startIso,
      params.actor || 'Founder',
      startIso,
      expIso,
      reqRow.id
    );

    const subId = `sub-${reqRow.workspace_id}`;
    db.prepare(`
      INSERT INTO workspace_subscriptions (
        id, workspace_id, plan_id, status, started_at, expires_at, grace_until, source_payment_id, updated_at
      ) VALUES (?, ?, ?, 'active', ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(workspace_id) DO UPDATE SET
        plan_id = excluded.plan_id,
        status = 'active',
        started_at = excluded.started_at,
        expires_at = excluded.expires_at,
        grace_until = excluded.grace_until,
        source_payment_id = excluded.source_payment_id,
        updated_at = datetime('now')
    `).run(subId, reqRow.workspace_id, plan.id, startIso, expIso, graceIso, reqRow.id);

    db.prepare(`
      UPDATE workspaces SET
        plan_id = ?,
        storage_quota_bytes = ?,
        retention_days = ?,
        updated_at = datetime('now')
      WHERE id = ? AND account_type != 'founder'
    `).run(plan.id, plan.storage_quota_bytes, plan.retention_days, reqRow.workspace_id);

    db.prepare(`
      INSERT INTO payment_audit_logs (
        id, payment_id, workspace_id, actor, action, previous_status, next_status, detail_json
      ) VALUES (?, ?, ?, ?, 'founder_approved', 'pending_verification', 'approved', ?)
    `).run(
      `pal-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      reqRow.id,
      reqRow.workspace_id,
      params.actor || 'Founder',
      JSON.stringify({ planId: plan.id, expiresAt: expIso, amount: reqRow.amount, currency: reqRow.currency })
    );

    return db.prepare(`SELECT * FROM payment_requests WHERE id = ?`).get(reqRow.id) as PaymentRequestRecord;
  });

  return tx.immediate();
}

export function rejectPaymentRequest(params: {
  paymentId: string;
  reviewerNote: string;
  actor?: string;
}): PaymentRequestRecord {
  const reason = params.reviewerNote?.trim();
  if (!reason) throw new Error('Rejection reason is required.');

  const tx = db.transaction(() => {
    const reqRow = db.prepare(`SELECT * FROM payment_requests WHERE id = ?`).get(params.paymentId) as
      | PaymentRequestRecord
      | undefined;
    if (!reqRow) throw new Error('Payment request not found.');
    if (reqRow.status !== 'pending_verification') {
      throw new Error(`Cannot reject payment in "${reqRow.status}" state.`);
    }

    db.prepare(`
      UPDATE payment_requests SET
        status = 'rejected',
        reviewer_note = ?,
        reviewed_at = ?,
        reviewed_by = ?
      WHERE id = ?
    `).run(reason, new Date().toISOString(), params.actor || 'Founder', reqRow.id);

    db.prepare(`
      INSERT INTO payment_audit_logs (
        id, payment_id, workspace_id, actor, action, previous_status, next_status, detail_json
      ) VALUES (?, ?, ?, ?, 'founder_rejected', 'pending_verification', 'rejected', ?)
    `).run(
      `pal-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      reqRow.id,
      reqRow.workspace_id,
      params.actor || 'Founder',
      JSON.stringify({ reason })
    );

    return db.prepare(`SELECT * FROM payment_requests WHERE id = ?`).get(reqRow.id) as PaymentRequestRecord;
  });

  return tx.immediate();
}

export function recordRefund(params: {
  paymentId: string;
  amount?: number;
  reason: string;
  reference?: string;
  actor?: string;
}) {
  const reason = params.reason?.trim();
  if (!reason) throw new Error('Refund reason is required.');

  return db.transaction(() => {
    const reqRow = db.prepare(`SELECT * FROM payment_requests WHERE id = ?`).get(params.paymentId) as
      | PaymentRequestRecord
      | undefined;
    if (!reqRow) throw new Error('Payment request not found.');
    if (reqRow.status !== 'approved') {
      throw new Error('Only approved payments can be marked refunded.');
    }

    const refundAmount = params.amount !== undefined ? Math.max(0, Number(params.amount)) : reqRow.amount;
    const refundId = `ref-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

    db.prepare(`
      INSERT INTO refund_records (id, payment_id, workspace_id, amount, currency, reason, reference, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      refundId,
      reqRow.id,
      reqRow.workspace_id,
      refundAmount,
      reqRow.currency,
      reason,
      (params.reference || '').trim(),
      params.actor || 'Founder'
    );

    db.prepare(`UPDATE payment_requests SET status = 'refunded' WHERE id = ?`).run(reqRow.id);

    const freePlan = getPlanById('free');
    db.prepare(
      `UPDATE workspace_subscriptions SET status = 'cancelled', plan_id = 'free', updated_at = datetime('now') WHERE workspace_id = ?`
    ).run(reqRow.workspace_id);
    if (freePlan) {
      db.prepare(
        `UPDATE workspaces SET plan_id = 'free', storage_quota_bytes = ?, retention_days = ?, updated_at = datetime('now') WHERE id = ? AND account_type != 'founder'`
      ).run(freePlan.storage_quota_bytes, freePlan.retention_days, reqRow.workspace_id);
    }

    db.prepare(`
      INSERT INTO payment_audit_logs (
        id, payment_id, workspace_id, actor, action, previous_status, next_status, detail_json
      ) VALUES (?, ?, ?, ?, 'refund_recorded', 'approved', 'refunded', ?)
    `).run(
      `pal-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      reqRow.id,
      reqRow.workspace_id,
      params.actor || 'Founder',
      JSON.stringify({ refundId, amount: refundAmount, currency: reqRow.currency, reason })
    );

    return db.prepare(`SELECT * FROM refund_records WHERE id = ?`).get(refundId);
  }).immediate();
}

export function getAdminDashboardSummary() {
  const plans = getAllPlansAdmin();
  const bankConfig = getBankTransferConfig(false);

  const revenueRows = db
    .prepare(
      `SELECT currency,
              COALESCE(SUM(CASE WHEN status = 'approved' THEN amount ELSE 0 END), 0) as verified_total,
              COUNT(CASE WHEN status = 'approved' THEN 1 END) as approved_count,
              COUNT(CASE WHEN status = 'pending_verification' THEN 1 END) as pending_count,
              COUNT(CASE WHEN status = 'rejected' THEN 1 END) as rejected_count
       FROM payment_requests
       GROUP BY currency`
    )
    .all();

  const refundTotals = db
    .prepare(
      `SELECT currency, COALESCE(SUM(amount), 0) as refunded_total, COUNT(*) as refund_count
       FROM refund_records GROUP BY currency`
    )
    .all();

  const paymentQueue = db
    .prepare(
      `SELECT pr.*, w.name as workspace_name, u.email as user_email, u.full_name as user_name,
              sp.name as plan_name
       FROM payment_requests pr
       LEFT JOIN workspaces w ON w.id = pr.workspace_id
       LEFT JOIN users u ON u.id = pr.user_id
       LEFT JOIN subscription_plans sp ON sp.id = pr.plan_id
       ORDER BY CASE WHEN pr.status = 'pending_verification' THEN 0 ELSE 1 END, pr.created_at DESC
       LIMIT 150`
    )
    .all();

  const customers = db
    .prepare(
      `SELECT u.id as user_id, u.email, u.full_name, u.role, u.email_verified, u.is_suspended as user_suspended,
              u.preferred_language, u.timezone, u.created_at as joined_at,
              w.id as workspace_id, w.name as workspace_name, w.account_type, w.plan_id,
              w.is_suspended as workspace_suspended, w.retention_days, w.storage_quota_bytes,
              ws.status as subscription_status, ws.started_at as subscription_started_at, ws.expires_at as subscription_expires_at,
              (SELECT COUNT(*) FROM channels c WHERE c.workspace_id = w.id) as channel_count,
              (SELECT COUNT(*) FROM videos v WHERE v.workspace_id = w.id) as video_count,
              (SELECT COUNT(*) FROM scripts s WHERE s.workspace_id = w.id) as script_count,
              COALESCE((SELECT SUM(file_size_bytes) FROM videos v WHERE v.workspace_id = w.id), 0) as storage_used_bytes
       FROM users u
       JOIN workspaces w ON w.id = u.workspace_id
       LEFT JOIN workspace_subscriptions ws ON ws.workspace_id = w.id
       ORDER BY CASE WHEN w.account_type = 'founder' THEN 0 ELSE 1 END, u.created_at DESC`
    )
    .all();

  const supportTickets = db
    .prepare(
      `SELECT st.*, w.name as workspace_name
       FROM support_tickets st
       LEFT JOIN workspaces w ON w.id = st.workspace_id
       ORDER BY CASE WHEN st.status = 'open' THEN 0 ELSE 1 END, st.created_at DESC
       LIMIT 100`
    )
    .all();

  const auditLogs = db
    .prepare(
      `SELECT pal.*, w.name as workspace_name
       FROM payment_audit_logs pal
       LEFT JOIN workspaces w ON w.id = pal.workspace_id
       ORDER BY pal.created_at DESC
       LIMIT 120`
    )
    .all();

  const refunds = db
    .prepare(
      `SELECT rr.*, w.name as workspace_name
       FROM refund_records rr
       LEFT JOIN workspaces w ON w.id = rr.workspace_id
       ORDER BY rr.created_at DESC
       LIMIT 80`
    )
    .all();

  // Compute disk folder metrics
  const calcDirSize = (p: string): number => {
    if (!fs.existsSync(p)) return 0;
    let total = 0;
    for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
      const full = path.join(p, entry.name);
      total += entry.isDirectory() ? calcDirSize(full) : fs.statSync(full).size;
    }
    return total;
  };

  const recentAiFailures = db
    .prepare(
      `SELECT * FROM provider_usage_events WHERE status != 'ok' ORDER BY created_at DESC LIMIT 20`
    )
    .all();

  return {
    plans,
    bankConfig,
    revenueByCurrency: revenueRows,
    refundsByCurrency: refundTotals,
    paymentQueue,
    customers,
    supportTickets,
    auditLogs,
    refunds,
    systemHealth: {
      totalStorageBytes: calcDirSize(STORAGE_DIR),
      totalUsers: customers.length,
      totalCommercialWorkspaces: (customers as Array<{ account_type?: string }>).filter(
        (c) => c.account_type !== 'founder'
      ).length,
      totalVideosPlatformWide: (db.prepare(`SELECT COUNT(*) as c FROM videos`).get() as { c: number }).c,
      activeQueuedJobs: (
        db.prepare(`SELECT COUNT(*) as c FROM production_jobs WHERE status IN ('queued','running')`).get() as { c: number }
      ).c,
      recentAiFailures,
    },
  };
}
