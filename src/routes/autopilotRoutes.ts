import crypto from 'crypto';
import express, { Request, Response } from 'express';
import {
  applySubscriptionPlanUpdate,
  getActiveDatabaseDriver,
  listAutopilotChannels,
  listAutopilotJobs,
  listAutopilotUsers,
} from '../db/index.js';
import { getActiveMediaStackSummary } from '../services/mediaAdapters.js';
import { getCrossPlatformAdapterStatus } from '../services/promotionEngine.js';
import {
  buildStandaloneYouTubeOAuthUrl,
  handleStandaloneYouTubeCallback,
} from '../services/youtubeService.js';
import { generateOrGetBrandBible, PRELOADED_BRAND_PRESETS } from '../services/aiEngine.js';
import { runFullAutopilotCycle } from '../workers/autopilotWorker.js';

export const autopilotRouter = express.Router();

function resolveOrigin(req: Request): string {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
  return `${proto}://${host}`;
}

function verifyHmacSignature(rawBody: string, signatureHeader: string | undefined, secret: string): boolean {
  if (!secret) return true; // Only enforce when webhook secret env var is configured
  if (!signatureHeader) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const provided = signatureHeader.replace(/^sha256=/i, '').trim();
  if (expected.length !== provided.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(provided));
}

// ---------------------------------------------------------------------------
// 1. Standalone YouTube Brand-Account OAuth2 Handshake (/auth/youtube)
// ---------------------------------------------------------------------------
autopilotRouter.get('/auth/youtube', (req: Request, res: Response) => {
  const workspaceId = String(req.query.workspaceId || 'ws-founder');
  const channelId = String(req.query.channelId || 'ch-finance-wealth');
  const origin = resolveOrigin(req);
  const result = buildStandaloneYouTubeOAuthUrl({ origin, workspaceId, channelId });
  if (!result.configured || !result.authUrl) {
    res.status(400).json(result);
    return;
  }
  if (req.query.mode === 'json') {
    res.json(result);
    return;
  }
  res.redirect(result.authUrl);
});

autopilotRouter.get('/auth/youtube/callback', async (req: Request, res: Response) => {
  const code = String(req.query.code || '');
  const state = String(req.query.state || '');
  const err = String(req.query.error || '');

  if (err) {
    res.redirect(`/dashboard.html?oauth=error&message=${encodeURIComponent(err)}`);
    return;
  }
  if (!code || !state) {
    res.status(400).json({ ok: false, error: 'Missing code or state parameter.' });
    return;
  }

  const outcome = await handleStandaloneYouTubeCallback({
    code,
    state,
    origin: resolveOrigin(req),
  });

  if (!outcome.ok) {
    res.redirect(`/dashboard.html?oauth=error&message=${encodeURIComponent(outcome.error || 'OAuth failed')}`);
    return;
  }
  res.redirect(
    `/dashboard.html?oauth=success&channel=${encodeURIComponent(outcome.channelTitle || 'Connected')}`
  );
});

// ---------------------------------------------------------------------------
// 2. Autopilot Factory Control Endpoints (/api/autopilot/*)
// ---------------------------------------------------------------------------
autopilotRouter.get('/api/autopilot/dashboard', (_req: Request, res: Response) => {
  const channels = listAutopilotChannels();
  const jobs = listAutopilotJobs(undefined, 40);
  const users = listAutopilotUsers();
  res.json({
    ok: true,
    database: getActiveDatabaseDriver(),
    mediaStack: getActiveMediaStackSummary(),
    crossPlatformAdapters: getCrossPlatformAdapterStatus(),
    presets: PRELOADED_BRAND_PRESETS,
    users: users.map((u) => ({
      id: u.id,
      email: u.email,
      role: u.role,
      is_admin: u.is_admin,
      credits: u.credits,
      plan: u.plan,
    })),
    channels,
    jobs,
  });
});

autopilotRouter.get('/api/autopilot/channels', (req: Request, res: Response) => {
  const workspaceId = req.query.workspaceId ? String(req.query.workspaceId) : undefined;
  res.json({ ok: true, channels: listAutopilotChannels(workspaceId) });
});

autopilotRouter.get('/api/autopilot/jobs', (req: Request, res: Response) => {
  const channelId = req.query.channelId ? String(req.query.channelId) : undefined;
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 40)));
  res.json({ ok: true, jobs: listAutopilotJobs(channelId, limit) });
});

autopilotRouter.post('/api/autopilot/brand-bible', async (req: Request, res: Response) => {
  try {
    const channelId = String(req.body?.channelId || '');
    const workspaceId = String(req.body?.workspaceId || 'ws-founder');
    const channelName = req.body?.channelName ? String(req.body.channelName) : undefined;
    const niche = req.body?.niche ? String(req.body.niche) : undefined;
    if (!channelId) {
      res.status(400).json({ ok: false, error: 'channelId is required.' });
      return;
    }
    const result = await generateOrGetBrandBible({
      channelId,
      workspaceId,
      channelName,
      niche,
    });
    res.json({ ok: true, ...result });
  } catch (err: unknown) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});

autopilotRouter.post('/api/autopilot/refill', async (_req: Request, res: Response) => {
  try {
    const summary = await runFullAutopilotCycle();
    res.json({ ok: true, ...summary });
  } catch (err: unknown) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// ---------------------------------------------------------------------------
// 3. SaaS Billing Webhook Hooks (Paystack NGN, LemonSqueezy, Stripe USD)
// ---------------------------------------------------------------------------
autopilotRouter.post('/api/billing/webhooks/paystack', (req: Request, res: Response) => {
  const secret = (process.env.PAYSTACK_SECRET_KEY || '').trim();
  const signature = req.headers['x-paystack-signature'] as string | undefined;
  if (secret && !verifyHmacSignature(JSON.stringify(req.body || {}), signature, secret)) {
    res.status(401).json({ ok: false, error: 'Invalid Paystack webhook signature.' });
    return;
  }

  const event = String(req.body?.event || '');
  const email = String(req.body?.data?.customer?.email || '');
  const planId = String(req.body?.data?.metadata?.planId || 'creator_pro');
  const reference = String(req.body?.data?.reference || '');

  if (event === 'charge.success' && email) {
    const result = applySubscriptionPlanUpdate({
      email,
      planId,
      provider: 'paystack',
      reference,
    });
    res.json({ ok: true, provider: 'paystack', event, ...result });
    return;
  }
  res.json({ ok: true, provider: 'paystack', event, ignored: true });
});

autopilotRouter.post('/api/billing/webhooks/lemonsqueezy', (req: Request, res: Response) => {
  const secret = (process.env.LEMONSQUEEZY_WEBHOOK_SECRET || '').trim();
  const signature = req.headers['x-signature'] as string | undefined;
  if (secret && !verifyHmacSignature(JSON.stringify(req.body || {}), signature, secret)) {
    res.status(401).json({ ok: false, error: 'Invalid LemonSqueezy webhook signature.' });
    return;
  }

  const eventName = String(req.body?.meta?.event_name || '');
  const email = String(req.body?.data?.attributes?.user_email || '');
  const planId = String(req.body?.meta?.custom_data?.plan_id || 'creator_pro');

  if ((eventName === 'subscription_created' || eventName === 'order_created') && email) {
    const result = applySubscriptionPlanUpdate({
      email,
      planId,
      provider: 'lemonsqueezy',
      reference: String(req.body?.data?.id || ''),
    });
    res.json({ ok: true, provider: 'lemonsqueezy', eventName, ...result });
    return;
  }
  res.json({ ok: true, provider: 'lemonsqueezy', eventName, ignored: true });
});

autopilotRouter.post('/api/billing/webhooks/stripe', (req: Request, res: Response) => {
  const eventType = String(req.body?.type || '');
  const email = String(
    req.body?.data?.object?.customer_details?.email || req.body?.data?.object?.customer_email || ''
  );
  const planId = String(req.body?.data?.object?.metadata?.plan_id || 'creator_pro');

  if (
    (eventType === 'checkout.session.completed' || eventType === 'invoice.payment_succeeded') &&
    email
  ) {
    const result = applySubscriptionPlanUpdate({
      email,
      planId,
      provider: 'stripe',
      reference: String(req.body?.data?.object?.id || ''),
    });
    res.json({ ok: true, provider: 'stripe', eventType, ...result });
    return;
  }
  res.json({ ok: true, provider: 'stripe', eventType, ignored: true });
});
