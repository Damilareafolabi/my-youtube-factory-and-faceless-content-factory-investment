import * as archiverModule from 'archiver';
import express, { Request, Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';

const ZipArchive = (
  archiverModule as unknown as {
    ZipArchive: new (options?: { zlib?: { level?: number } }) => import('archiver').Archiver;
  }
).ZipArchive;
import {
  DB_PATH,
  db,
  enforceWorkspaceRetention,
  formatDateInTimezone,
  getMonthlySpendUsd,
  getSetting,
  setSetting,
  STORAGE_DIR,
  STORAGE_PATHS,
} from './db.js';
import {
  buildSynchronizedSubtitles,
  convertAudioToMp3,
  extractMediaSegmentClip,
  generateThumbnails,
  getMediaInfo,
} from './services/ffmpeg.js';
import {
  ChannelRecord,
  evaluateTopicMonetisation,
  generateContentPlan,
  generateFullScript,
  generateSceneTTS,
  generateStickmanProductionPack,
  researchTopicsForChannel,
  StickmanVideoPackItem,
} from './services/gemini.js';
import {
  extractSessionToken,
  getSessionContext,
  hashPassword,
  hasValidSessionOrPin,
  issueDownloadToken,
  issueEmailVerificationCode,
  issueMediaToken,
  issueSessionToken,
  requirePrivateAssetAuth,
  verifyEmailCode,
  verifyPassword,
  verifySignedToken,
} from './services/auth.js';
import {
  approvePaymentRequest,
  assertWorkspacePlanQuota,
  createCheckoutIntent,
  createSubscriptionPlan,
  getAdminDashboardSummary,
  getBankTransferConfig,
  getPlanById,
  getPublicPlans,
  getWorkspaceSubscriptionAndUsage,
  PlanQuotaError,
  recordRefund,
  rejectPaymentRequest,
  submitPaymentTransfer,
  updateBankTransferConfig,
  updateSubscriptionPlan,
} from './services/billing.js';
import {
  buildUploadCompanion,
  formatUploadChecklistText,
  UploadCompanion,
} from './services/companion.js';
import {
  assertCanProduceFormat,
  getCalendarBoundaries,
  getProductionLimitsConfig,
  getProductionLimitsStatus,
  ProductionLimitExceededError,
  updateProductionLimits,
} from './services/limits.js';
import {
  importPixabayAsset,
  MediaAssetRecord,
  PixabaySearchResult,
  registerUploadedMediaAsset,
  searchPixabayMedia,
} from './services/media.js';
import {
  buildYouTubeOAuthUrl,
  connectYouTubeWithAccessToken,
  exchangeYouTubeOAuthCode,
  generateChannelGrowthIntelligence,
  getGrowthOverview,
  hasFirebaseOAuthConfig,
  refreshChannelLearningProfile,
} from './services/growth.js';
import {
  analyzeVideoForRetentionShorts,
  generateVerticalShortsVariations,
  listHighPerformingLibraryCandidates,
  ShortsRemixVariationPlan,
} from './services/shorts-remixer.js';
import { findNextAvailableYouTubeScheduleSlot, uploadVideoToYouTube } from './services/youtube-upload.js';
import {
  analyzeGameplayHighlights,
  probeGamingHardwareAndEncoders,
  queryObsWebSocketV5,
  renderGameplayHighlightToVideo,
} from './services/gaming.js';
import {
  formatPolicyReportText,
  PolicyComplianceReport,
  runPolicyComplianceAudit,
} from './services/policy.js';
import { runQualityControl } from './services/qc.js';
import {
  addGoogleAiKeyToProject,
  calculateIntelligentAllocation,
  checkCapacityForVideoCompletion,
  getAllProviderQuotasReport,
  getGoogleAiProjectsReport,
  QuotaPausedError,
  updateGoogleAiProject,
  updateProviderQuotaSettings,
  verifyGeminiProjectConnectivity,
} from './services/quota.js';
import { runAutopilotForChannel, runDailyAutopilotAll } from './services/scheduler.js';
import {
  getFinanceChannelRecord,
  getFinanceEngineOverview,
  refillFinanceTopicQueueIfNeeded,
} from './services/financeScheduler.js';
import { getYouTubeUploaderOverview } from './services/youtubeUploader.js';
import {
  generateStandaloneCommunityPostForSlot,
  getCommunityPosterOverview,
  publishCommunityPostById,
} from './services/communityPoster.js';
import { runFfmpeg } from './services/ffmpeg.js';
import { enqueueProductionJob, estimateJobCostUsd, processQueueTick, VideoEditingOptions } from './services/worker.js';
import {
  ANIMATION_NICHE_BLUEPRINTS,
  getYouTubeAlgorithmPlaybook,
  getYouTubePostingSchedule,
} from './services/youtube-intelligence.js';
import {
  ensure365CalendarForWorkspace,
  get365CalendarView,
  ReleaseCalendarSlot,
} from './services/calendar365.js';
import {
  DuplicateVideoError,
  filterUniqueResearchedTopics,
  findDuplicateProductionMatch,
  getWorkspaceExistingTitles,
  syncTopicAndCalendarStatuses,
} from './services/dedup.js';
import {
  generateBrandBibleAndLaunchpadKit,
  getOrParseLaunchpadKit,
  PRELOADED_BRAND_PRESETS,
  resolveBrandingAssetFile,
  toggleLaunchpadChecklistItem,
} from './services/launchpad.js';
import {
  AnalyticsWindowDays,
  askStudioAiAdvisor,
  getSavedChannelAnalyticsReport,
  runSelfOptimizingStrategyLoop,
  syncChannelYouTubeAnalytics,
} from './services/youtubeAnalytics.js';
import { testDatabaseHealth } from '../src/db/index.js';
import { getActiveMediaStackSummary } from '../src/services/mediaAdapters.js';

export const apiRouter = express.Router();

function requireFounder(req: Request, res: Response) {
  const ctx = getSessionContext(req);
  if (ctx.accountType !== 'founder') {
    res.status(403).json({
      error: 'Founder privileges required for global studio settings and capacity controls.',
      code: 'FOUNDER_ONLY',
    });
    return null;
  }
  return ctx;
}

// Lightweight sliding-window rate limiter for public auth & sensitive payment/AI routes
const rateBuckets = new Map<string, number[]>();
function checkRateLimit(bucketKey: string, maxRequests: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const prev = rateBuckets.get(bucketKey) || [];
  const valid = prev.filter((ts) => now - ts < windowMs);
  if (valid.length >= maxRequests) {
    rateBuckets.set(bucketKey, valid);
    return false;
  }
  valid.push(now);
  rateBuckets.set(bucketKey, valid);
  return true;
}

const uploadTmpDir = path.join(STORAGE_PATHS.uploads, '_tmp');
fs.mkdirSync(uploadTmpDir, { recursive: true });
const mediaUpload = multer({
  dest: uploadTmpDir,
  limits: { fileSize: 512 * 1024 * 1024 },
});

const proofUpload = multer({
  dest: STORAGE_PATHS.payment_proofs,
  limits: { fileSize: 12 * 1024 * 1024 },
});

function createZipFile(zipPath: string, files: Array<{ src: string; name: string }>): Promise<void> {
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

function getFolderSizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += getFolderSizeBytes(full);
    } else {
      total += fs.statSync(full).size;
    }
  }
  return total;
}

function getEffectiveProductionDate(v: { production_date?: string; created_at: string }, tz: string): string {
  if (v.production_date && /^\d{4}-\d{2}-\d{2}$/.test(v.production_date)) {
    return v.production_date;
  }
  const iso = v.created_at.includes('T') ? v.created_at : v.created_at.replace(' ', 'T') + 'Z';
  const dt = new Date(iso);
  return formatDateInTimezone(Number.isNaN(dt.getTime()) ? new Date() : dt, tz);
}

function formatReadableDateHeading(dateStr: string, tz: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const noonUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long' })
    .format(noonUtc)
    .toUpperCase();
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric' }).format(noonUtc);
  const month = new Intl.DateTimeFormat('en-GB', { timeZone: tz, month: 'long' })
    .format(noonUtc)
    .toUpperCase();
  const year = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric' }).format(noonUtc);
  return `${weekday} — ${day} ${month} ${year}`;
}

function shiftDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function sanitizePathSegment(raw: string): string {
  return (
    raw
      .replace(/[<>:"/\\|?*]+/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 64) || 'item'
  );
}

function getVideoCompanion(v: Record<string, unknown>, channelName: string, channelNiche: string): UploadCompanion {
  if (typeof v.companion_json === 'string' && v.companion_json.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(v.companion_json) as UploadCompanion;
      if (parsed && parsed.suggestedTitle && Array.isArray(parsed.bestDaysOfWeek) && parsed.pinnedCommentPrompt) {
        return parsed;
      }
    } catch {
      // rebuild fallback
    }
  }
  let metadata: Record<string, unknown> = {};
  try {
    metadata = JSON.parse(String(v.metadata_json || '{}')) as Record<string, unknown>;
  } catch {
    metadata = {};
  }
  let policyReport: PolicyComplianceReport | null = null;
  try {
    if (typeof v.policy_report_json === 'string' && v.policy_report_json.trim()) {
      policyReport = JSON.parse(v.policy_report_json) as PolicyComplianceReport;
    }
  } catch {
    policyReport = null;
  }
  return buildUploadCompanion({
    videoId: String(v.id || ''),
    title: String(v.title || 'Untitled'),
    channelName,
    channelNiche,
    format: v.format === 'short' ? 'short' : 'long',
    metadata: metadata as {
      suggested_title?: string;
      description?: string;
      keywords?: string[];
      tags?: string[];
      hashtags?: string[];
      chapters?: Array<{ timestamp: string; title: string }>;
    },
    providersUsed: String(v.visual_provider || 'ffmpeg-motion-graphics')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    voiceName: String(v.voice_name || 'Charon'),
    policyReport,
    productionDate: String(v.production_date || ''),
  });
}

async function ensureMasterMp3ForVideo(video: Record<string, unknown>): Promise<string> {
  const existing = typeof video.master_audio_path === 'string' ? video.master_audio_path : '';
  if (existing && fs.existsSync(existing)) return existing;

  const jobId = String(video.job_id || video.id || '');
  if (!jobId) return '';
  const outDir = path.join(STORAGE_PATHS.audio, jobId);
  fs.mkdirSync(outDir, { recursive: true });
  const mp3Out = path.join(outDir, `${jobId}_master.mp3`);
  if (fs.existsSync(mp3Out) && fs.statSync(mp3Out).size > 1000) {
    db.prepare('UPDATE videos SET master_audio_path = ? WHERE id = ?').run(mp3Out, String(video.id));
    return mp3Out;
  }

  const m4aCandidate = path.join(outDir, `${jobId}_master.m4a`);
  const mp4Candidate = typeof video.mp4_path === 'string' ? video.mp4_path : '';
  const sourcePath = fs.existsSync(m4aCandidate)
    ? m4aCandidate
    : mp4Candidate && fs.existsSync(mp4Candidate)
      ? mp4Candidate
      : '';

  if (!sourcePath) return '';
  try {
    await convertAudioToMp3(sourcePath, mp3Out);
    if (fs.existsSync(mp3Out)) {
      db.prepare('UPDATE videos SET master_audio_path = ? WHERE id = ?').run(mp3Out, String(video.id));
      return mp3Out;
    }
  } catch (err) {
    console.warn(`ensureMasterMp3ForVideo failed for ${String(video.id)}:`, err);
  }
  return '';
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCalendar365Csv(workspaceId: string): string {
  const cal = get365CalendarView(workspaceId);
  const headers = [
    'Day',
    'ScheduledDate',
    'Channel',
    'Niche',
    'Format',
    'ProductionMode',
    'PublishTimeWAT',
    'AudienceOverlapWindow',
    'Title',
    'Angle',
    'NarrativeFramework',
    'MonetisationScore',
    'CopyrightClearance',
    'Status',
  ];
  const lines = [headers.join(',')];
  for (const row of cal.calendarDays) {
    lines.push(
      [
        row.day_number,
        row.scheduled_date,
        row.channel_name || '',
        row.channel_niche || '',
        row.format === 'short' ? 'Short (9:16)' : 'Long (16:9)',
        row.production_type === 'audio_kit' ? 'Audio MP3 + Upload Kit' : 'Full Video MP4 + Kit',
        row.upload_time_wat,
        row.audience_timezone_window,
        row.title,
        row.angle,
        row.narrative_framework,
        row.monetisation_score,
        row.copyright_status,
        row.status,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\r\n');
}

// Authentication middleware:
// - Public: /health, /auth/verify, /auth/session
// - Private asset download/stream routes enforce their own token/session check via requirePrivateAssetAuth
// - All other /api routes enforce PIN if FACTORY_ADMIN_PIN is configured (or valid session token)
apiRouter.use((req, res, next) => {
  const openPaths = [
    '/health',
    '/public/catalog',
    '/auth/verify',
    '/auth/session',
    '/auth/register-customer',
    '/auth/login-customer',
    '/auth/logout-customer',
    '/growth/youtube/callback',
    '/growth/youtube/callback/',
  ];
  if (openPaths.includes(req.path)) return next();
  if (/^\/videos\/[^/]+\/(stream|thumbnail|download\/[^/]+)$/.test(req.path)) {
    return next();
  }
  if (/^\/channels\/[^/]+\/branding\/(profile|banner|watermark)$/.test(req.path)) {
    return next();
  }
  if (/^\/media\/[^/]+\/asset$/.test(req.path)) {
    return next();
  }
  if (/^\/billing\/proof\/[^/]+$/.test(req.path)) {
    return next();
  }
  if (
    req.path === '/videos/batch-download' ||
    req.path === '/pickup/download' ||
    req.path === '/system/backup-db'
  ) {
    return next();
  }

  const ctx = getSessionContext(req);
  if (ctx.suspended) {
    res.status(403).json({
      error: 'Your account or workspace has been suspended. Please contact platform support.',
      code: 'ACCOUNT_SUSPENDED',
    });
    return;
  }

  const configuredPin = process.env.FACTORY_ADMIN_PIN?.trim();
  if (!configuredPin) return next();

  if (hasValidSessionOrPin(req)) {
    return next();
  }
  res.status(401).json({
    error: 'Invalid or expired session. Please sign in to continue.',
    code: 'SESSION_EXPIRED',
  });
});

apiRouter.get('/health', async (_req, res) => {
  const dbHealth = testDatabaseHealth();
  let ffmpegOk = false;
  let ffmpegVersion = 'unavailable';
  try {
    const ff = await runFfmpeg(['-version'], 5000);
    ffmpegOk = true;
    ffmpegVersion = (ff.stdout.split('\n')[0] || 'ffmpeg ready').trim();
  } catch {
    ffmpegOk = false;
  }

  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const overallOk = dbHealth.ok && ffmpegOk;

  res.status(overallOk ? 200 : 503).json({
    ok: overallOk,
    brand: 'TUBAMINTAI',
    checks: {
      sqlite: dbHealth,
      ffmpeg: { ok: ffmpegOk, version: ffmpegVersion },
      gemini: {
        configured: geminiConfigured,
        model: process.env.GEMINI_FREE_MODEL?.trim() || 'gemini-4-hydrogen',
      },
    },
    mediaStack: getActiveMediaStackSummary(),
    geminiConfigured,
    pixabayConfigured: Boolean(process.env.PIXABAY_API_KEY),
    pexelsConfigured: Boolean(process.env.PEXELS_API_KEY),
    youtubeOAuthConfigured:
      hasFirebaseOAuthConfig() ||
      Boolean(process.env.YOUTUBE_CLIENT_ID && process.env.YOUTUBE_CLIENT_SECRET),
    pinProtected: Boolean(process.env.FACTORY_ADMIN_PIN?.trim()),
  });
});

apiRouter.get('/public/catalog', (_req, res) => {
  const plans = getPublicPlans();
  res.json({
    brand: {
      name: 'TUBAMINTAI',
      slogan: 'Your Ideas. Your Niche. Your AI Production Studio.',
      subSlogan: 'Your Imagination. Your Studio. Your Audience.',
      founder: 'SimeonJrStudios · Afolabi Oluwadamilare Simeon',
      supportEmail: 'dammyblack88@gmail.com',
    },
    plans,
    niches: [
      { id: 'ai-tech', name: 'AI & Business Technology', style: 'documentary', sampleAngles: ['SaaS & workflow breakdowns', 'Cybersecurity explainers', 'Cloud architecture'] },
      { id: 'animation', name: 'Cartoon & Animated Stories', style: 'animation', sampleAngles: ['Stylized character lessons', 'Educational animated explainers', 'Visual allegory'] },
      { id: 'african-folktales', name: 'African Folktales & Cultural Lessons', style: 'folktale', sampleAngles: ['Moral folktales & proverbs', 'Historical kingdoms', 'Fireside storytelling'] },
      { id: 'finance', name: 'Personal Finance & Business Economics', style: 'documentary', sampleAngles: ['Budgeting frameworks', 'Cash flow breakdowns', 'Market concepts'] },
      { id: 'science', name: 'Science, Space & Engineering', style: 'documentary', sampleAngles: ['How engineering works', 'Astronomy & physics', 'Clean energy breakthroughs'] },
      { id: 'education', name: 'Tutorials & Universal Education', style: 'documentary', sampleAngles: ['Language & exam guides', 'Step-by-step skills', 'Career productivity'] },
      { id: 'culinary', name: 'Food, Nutrition & Wellness', style: 'documentary', sampleAngles: ['Kitchen science', 'Habit blueprints', 'Healthy recipes'] },
      { id: 'custom', name: 'Any Custom Niche', style: 'custom', sampleAngles: ['Define your own audience, language, tone & schedule'] },
    ],
    faqs: [
      {
        q: 'Do I need a credit card to start on TUBAMINTAI?',
        a: 'No. The Free Creator package is free forever within platform capacity so you can test scripts, thumbnails, narration, and video packaging right away.',
      },
      {
        q: 'Does TUBAMINTAI automatically log into or upload to my YouTube channel?',
        a: 'No. You always remain in full control of your YouTube account. TUBAMINTAI exports complete Download Centre ZIPs and upload companion kits (SEO titles, descriptions, tags, thumbnails, and policy checklists) for manual upload in YouTube Studio.',
      },
      {
        q: 'How do paid package upgrades work?',
        a: 'Select Pro Creator or Studio / Business inside your Billing & Package page to generate a unique TBM checkout reference, complete a bank transfer to the verified studio bank details shown at checkout, and upload your proof. Your package activates as soon as verified.',
      },
      {
        q: 'Can I create content in any niche or language?',
        a: 'Yes. TUBAMINTAI supports universal niches — including African Folktales, Animation & Cartoons, AI & Tech, Finance, Science, Culinary, Education, and custom niches — with workspace-isolated channels.',
      },
    ],
  });
});

apiRouter.post('/auth/session', (req, res) => {
  const configuredPin = process.env.FACTORY_ADMIN_PIN?.trim();
  const existing = extractSessionToken(req);
  const verifiedExisting = existing ? verifySignedToken(existing, 'session') : null;

  if (configuredPin && !verifiedExisting) {
    const providedPin = req.headers['x-factory-pin']?.toString() || (req.body as { pin?: string })?.pin || '';
    if (providedPin !== configuredPin) {
      res.status(401).json({ error: 'PIN verification required to start session.', code: 'PIN_REQUIRED' });
      return;
    }
  }

  const identity = verifiedExisting
    ? { wid: verifiedExisting.wid, uid: verifiedExisting.uid, role: verifiedExisting.role }
    : { wid: 'ws-founder', uid: 'usr-founder', role: 'founder' as const };

  const session = issueSessionToken(3600, identity);
  const media = issueMediaToken(1800, identity.wid || 'ws-founder');
  const workspace = db
    .prepare('SELECT * FROM workspaces WHERE id = ?')
    .get(identity.wid || 'ws-founder');

  res.json({
    sessionToken: session.token,
    expiresAt: session.expiresAt,
    expiresInSec: session.expiresInSec,
    mediaToken: media.token,
    mediaExpiresAt: media.expiresAt,
    pinProtected: Boolean(configuredPin),
    workspace,
  });
});

apiRouter.post('/auth/verify', (req, res) => {
  const configuredPin = process.env.FACTORY_ADMIN_PIN?.trim();
  if (!configuredPin) {
    const session = issueSessionToken(3600);
    const media = issueMediaToken(1800);
    res.json({
      valid: true,
      required: false,
      sessionToken: session.token,
      expiresAt: session.expiresAt,
      mediaToken: media.token,
    });
    return;
  }
  const { pin } = req.body as { pin?: string };
  const valid = pin === configuredPin;
  if (!valid) {
    res.json({ valid: false, required: true });
    return;
  }
  const session = issueSessionToken(3600);
  const media = issueMediaToken(1800);
  res.json({
    valid: true,
    required: true,
    sessionToken: session.token,
    expiresAt: session.expiresAt,
    mediaToken: media.token,
  });
});

// OVERVIEW METRICS (Workspace-isolated + Production, Google AI Capacity, and Download History tracking)
apiRouter.get('/overview', (req, res) => {
  const ctx = getSessionContext(req);
  const wid = ctx.workspaceId;

  const totalChannels = (
    db.prepare('SELECT COUNT(*) as c FROM channels WHERE workspace_id = ?').get(wid) as { c: number }
  ).c;
  const activeChannels = (
    db.prepare(`SELECT COUNT(*) as c FROM channels WHERE workspace_id = ? AND status = 'active'`).get(wid) as { c: number }
  ).c;
  const totalVideos = (
    db.prepare(`SELECT COUNT(*) as c FROM videos WHERE workspace_id = ? AND format = 'long'`).get(wid) as { c: number }
  ).c;
  const totalShorts = (
    db.prepare(`SELECT COUNT(*) as c FROM videos WHERE workspace_id = ? AND format = 'short'`).get(wid) as { c: number }
  ).c;
  const completedAll = totalVideos + totalShorts;
  const processingJobs = (
    db
      .prepare(`SELECT COUNT(*) as c FROM production_jobs WHERE workspace_id = ? AND status IN ('queued','running')`)
      .get(wid) as { c: number }
  ).c;
  const pausedJobs = (
    db.prepare(`SELECT COUNT(*) as c FROM production_jobs WHERE workspace_id = ? AND status = 'paused'`).get(wid) as {
      c: number;
    }
  ).c;
  const failedJobs = (
    db.prepare(`SELECT COUNT(*) as c FROM production_jobs WHERE workspace_id = ? AND status = 'failed'`).get(wid) as {
      c: number;
    }
  ).c;
  const upcomingTopics = (
    db
      .prepare(`SELECT COUNT(*) as c FROM topics WHERE workspace_id = ? AND status IN ('idea','planned')`)
      .get(wid) as { c: number }
  ).c;
  const totalCostUsd =
    ctx.accountType === 'founder'
      ? (db.prepare('SELECT COALESCE(SUM(cost_usd), 0) as c FROM cost_logs').get() as { c: number }).c
      : (
          db
            .prepare(
              `SELECT COALESCE(SUM(l.cost_usd), 0) as c
               FROM cost_logs l
               LEFT JOIN channels c ON c.id = l.channel_id
               WHERE c.workspace_id = ?`
            )
            .get(wid) as { c: number }
        ).c;

  const monthlySpendUsd =
    ctx.accountType === 'founder'
      ? getMonthlySpendUsd()
      : (
          db
            .prepare(
              `SELECT COALESCE(SUM(l.cost_usd), 0) as c
               FROM cost_logs l
               LEFT JOIN channels c ON c.id = l.channel_id
               WHERE c.workspace_id = ? AND strftime('%Y-%m', l.created_at) = strftime('%Y-%m', 'now')`
            )
            .get(wid) as { c: number }
        ).c;
  const monthlyBudgetUsd = getSetting<number>('monthly_budget_usd', 50);
  const storageBytes =
    ctx.accountType === 'founder'
      ? getFolderSizeBytes(STORAGE_DIR)
      : (
          db
            .prepare(
              `SELECT
                 COALESCE((SELECT SUM(file_size_bytes) FROM videos WHERE workspace_id = ?), 0) +
                 COALESCE((SELECT SUM(file_size_bytes) FROM media_assets WHERE workspace_id = ?), 0) +
                 COALESCE((SELECT SUM(file_size_bytes) FROM gaming_recordings WHERE workspace_id = ?), 0) as c`
            )
            .get(wid, wid, wid) as { c: number }
        ).c;

  const isFounder = ctx.accountType === 'founder';
  const limitsStatus = isFounder ? getProductionLimitsStatus({ includeInFlightRunning: true }) : null;
  const projects = isFounder ? getGoogleAiProjectsReport() : [];
  const allocation = isFounder ? calculateIntelligentAllocation() : null;
  const planUsage = getWorkspaceSubscriptionAndUsage(wid);
  const wsMeta = db.prepare(`SELECT timezone FROM workspaces WHERE id = ?`).get(wid) as
    | { timezone?: string }
    | undefined;
  const effectiveTz = isFounder
    ? limitsStatus!.config.timezone
    : wsMeta?.timezone || 'UTC';
  const effectiveToday = isFounder
    ? limitsStatus!.todayDate
    : formatDateInTimezone(new Date(), effectiveTz);

  const allVideos = db
    .prepare(
      `SELECT id, production_date, created_at, download_count, download_status, used_status FROM videos WHERE workspace_id = ?`
    )
    .all(wid) as Array<{
    id: string;
    production_date: string;
    created_at: string;
    download_count: number;
    download_status: string;
    used_status: number;
  }>;

  let downloadedVideos = 0;
  let notDownloadedVideos = 0;
  let needsConfirmationVideos = 0;
  let usedVideos = 0;
  let downloadedNotUsedVideos = 0;
  let todayProduced = 0;
  let todayReadyToDownload = 0;

  for (const v of allVideos) {
    const pDate = getEffectiveProductionDate(v, effectiveTz);
    const isDownloaded = (v.download_count || 0) > 0 || v.download_status === 'downloaded';
    const isUsed = v.used_status === 1;
    if (isDownloaded) downloadedVideos++;
    else if (v.download_status === 'needs_confirmation') needsConfirmationVideos++;
    else notDownloadedVideos++;

    if (isUsed) usedVideos++;
    if (isDownloaded && !isUsed) downloadedNotUsedVideos++;

    if (pDate === effectiveToday) {
      todayProduced++;
      if (!isDownloaded) todayReadyToDownload++;
    }
  }

  const recentVideos = db
    .prepare(
      `SELECT v.*, COALESCE(c.name, 'Channel') as channel_name FROM videos v LEFT JOIN channels c ON c.id = v.channel_id WHERE v.workspace_id = ? ORDER BY v.created_at DESC LIMIT 6`
    )
    .all(wid);

  const activeJobs = db
    .prepare(
      `SELECT j.*, COALESCE(c.name, 'Channel') as channel_name FROM production_jobs j LEFT JOIN channels c ON c.id = j.channel_id WHERE j.workspace_id = ? ORDER BY j.created_at DESC LIMIT 8`
    )
    .all(wid);

  res.json({
    workspaceId: wid,
    accountType: ctx.accountType,
    planUsage,
    metrics: {
      totalChannels,
      activeChannels,
      totalVideos,
      totalShorts,
      completedAll,
      processingJobs,
      pausedJobs,
      failedJobs,
      upcomingTopics,
      storageBytes,
      totalCostUsd: Number(totalCostUsd.toFixed(4)),
      monthlySpendUsd,
      monthlyBudgetUsd,
    },
    collectionStats: {
      totalProduced: allVideos.length,
      downloadedVideos,
      notDownloadedVideos,
      needsConfirmationVideos,
      usedVideos,
      downloadedNotUsedVideos,
      todayProduced,
      todayReadyToDownload,
    },
    limitsStatus,
    allocation,
    projects,
    recentVideos,
    activeJobs,
  });
});

// PRODUCTION LIMITS CONTROLLER (STRICTLY OWNER-ONLY — NEVER EXPOSED TO PUBLIC OR CUSTOMERS)
apiRouter.get('/limits', (req, res) => {
  if (!requireFounder(req, res)) return;
  res.json(getProductionLimitsStatus({ includeInFlightRunning: true }));
});

apiRouter.put('/limits', (req, res) => {
  if (!requireFounder(req, res)) return;
  try {
    const { reason, ...updates } = req.body as Record<string, unknown> & { reason?: string };
    const status = updateProductionLimits(updates, 'Owner', reason || 'Owner limit settings update');
    res.json(status);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// GOOGLE AI PROJECTS & PROVIDER QUOTA PROTECTION (FOUNDER ONLY)
apiRouter.get('/quotas', (req, res) => {
  if (!requireFounder(req, res)) return;
  const recentEvents = db
    .prepare(
      `SELECT * FROM provider_usage_events ORDER BY created_at DESC LIMIT 40`
    )
    .all();
  res.json({
    projects: getGoogleAiProjectsReport(),
    quotas: getAllProviderQuotasReport(),
    allocation: calculateIntelligentAllocation(),
    recentEvents,
  });
});

apiRouter.get('/quotas/events', (req, res) => {
  if (!requireFounder(req, res)) return;
  const rows = db
    .prepare(`SELECT * FROM provider_usage_events ORDER BY created_at DESC LIMIT 100`)
    .all();
  res.json(rows);
});

apiRouter.patch('/quotas/:id', (req, res) => {
  if (!requireFounder(req, res)) return;
  try {
    const updated = updateProviderQuotaSettings(req.params.id, req.body);
    res.json({
      quota: updated,
      allocation: calculateIntelligentAllocation(),
      projects: getGoogleAiProjectsReport(),
    });
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.patch('/google-projects/:id', (req, res) => {
  if (!requireFounder(req, res)) return;
  try {
    const project = updateGoogleAiProject(req.params.id, req.body);
    res.json({
      project,
      allocation: calculateIntelligentAllocation(),
    });
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/google-projects/:id/keys', (req, res) => {
  if (!requireFounder(req, res)) return;
  try {
    const { label, envVarName, usageContext } = req.body as {
      label?: string;
      envVarName?: string;
      usageContext?: 'build_dev' | 'deployed_app';
    };
    const project = addGoogleAiKeyToProject({
      projectRefId: req.params.id,
      label: label || 'Project API Key Reference',
      envVarName: envVarName || 'GEMINI_API_KEY',
      usageContext: usageContext === 'build_dev' ? 'build_dev' : 'deployed_app',
    });
    res.status(201).json({
      project,
      allocation: calculateIntelligentAllocation(),
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/google-projects/:id/check', async (req, res) => {
  if (!requireFounder(req, res)) return;
  try {
    const result = await verifyGeminiProjectConnectivity(req.params.id);
    res.json({
      ...result,
      allocation: calculateIntelligentAllocation(),
    });
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// CHANNELS CRUD (Workspace isolated)
apiRouter.get('/channels', (req, res) => {
  const ctx = getSessionContext(req);
  const rows = db
    .prepare('SELECT * FROM channels WHERE workspace_id = ? ORDER BY created_at ASC')
    .all(ctx.workspaceId);
  res.json(rows);
});

apiRouter.post('/channels', (req, res) => {
  const ctx = getSessionContext(req);
  try {
    assertWorkspacePlanQuota(ctx.workspaceId, 'channel', 1);
  } catch (err: unknown) {
    if (err instanceof PlanQuotaError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
  }
  const body = req.body as Partial<ChannelRecord> & {
    categories?: string[];
    production_frequency?: string;
    preferred_time?: string;
    production_mode?: string;
    auto_schedule_enabled?: boolean;
  };
  if (!body.name || !body.niche) {
    res.status(400).json({ error: 'Channel name and niche are required.' });
    return;
  }
  const id = `ch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const slug =
    body.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') +
    '-' +
    Math.random().toString(36).slice(2, 5);

  db.prepare(`
    INSERT INTO channels (
      id, workspace_id, name, slug, niche, niche_style, region, description, target_audience, language,
      logo_url, banner_url, primary_color, secondary_color, categories_json,
      voice_name, voice_accent, voice_speed, voice_tone, visual_style,
      long_duration_min, long_duration_max, short_duration_min, short_duration_max,
      long_per_week, shorts_per_week, production_frequency, preferred_time,
      production_mode, auto_schedule_enabled, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
  `).run(
    id,
    ctx.workspaceId,
    body.name,
    slug,
    body.niche,
    body.niche_style || 'documentary',
    body.region || 'Global',
    body.description || `${body.name} automated faceless production channel.`,
    body.target_audience || 'International English-speaking audience',
    body.language || 'English',
    '/src/assets/images/tech_explained_logo_1795084875409.jpg',
    '/src/assets/images/factory_studio_backdrop_1795084876231.jpg',
    body.primary_color || '#795BFA',
    body.secondary_color || '#3985FF',
    JSON.stringify(body.categories || [body.niche]),
    body.voice_name || 'Charon',
    body.voice_accent || 'International English',
    Number(body.voice_speed || 1.0),
    body.voice_tone || 'Clear, engaging documentary narrator',
    body.visual_style || 'Professional documentary motion graphics and demonstrations',
    Number(body.long_duration_min || 300),
    Number(body.long_duration_max || 600),
    Number(body.short_duration_min || 30),
    Number(body.short_duration_max || 60),
    Number(body.long_per_week || 2),
    Number(body.shorts_per_week || 3),
    body.production_frequency || 'weekly',
    body.preferred_time || '08:00',
    body.production_mode || 'economy',
    body.auto_schedule_enabled ? 1 : 0
  );

  const created = db.prepare('SELECT * FROM channels WHERE id = ?').get(id);

  // Fire-and-forget YouTube Studio Launchpad + Brand Bible generation for any niche
  void generateBrandBibleAndLaunchpadKit({
    channelId: id,
    workspaceId: ctx.workspaceId,
  }).catch((err) => {
    console.warn(`[Launchpad] Background generation skipped for ${id}:`, err instanceof Error ? err.message : err);
  });

  res.status(201).json(created);
});

// ---------------------------------------------------------------------------
// YOUTUBE STUDIO LAUNCHPAD & BRANDING ASSETS (Any User & Any Niche)
// ---------------------------------------------------------------------------
apiRouter.get('/launchpad/presets', (_req, res) => {
  res.json({ presets: PRELOADED_BRAND_PRESETS });
});

apiRouter.get('/channels/:id/launchpad', (req, res) => {
  const ctx = getSessionContext(req);
  const kit = getOrParseLaunchpadKit(req.params.id, ctx.workspaceId);
  res.json({ ok: true, generated: Boolean(kit), kit });
});

apiRouter.post('/channels/:id/launchpad/generate', async (req, res) => {
  const ctx = getSessionContext(req);
  try {
    const kit = await generateBrandBibleAndLaunchpadKit({
      channelId: req.params.id,
      workspaceId: ctx.workspaceId,
    });
    res.json({ ok: true, kit });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.patch('/channels/:id/launchpad/checklist', (req, res) => {
  const ctx = getSessionContext(req);
  const itemId = String(req.body?.itemId || '');
  const completed = Boolean(req.body?.completed);
  if (!itemId) {
    res.status(400).json({ error: 'itemId is required.' });
    return;
  }
  try {
    const kit = toggleLaunchpadChecklistItem({
      channelId: req.params.id,
      workspaceId: ctx.workspaceId,
      itemId,
      completed,
    });
    res.json({ ok: true, kit });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/channels/:id/branding/:assetType', (req, res) => {
  const assetType = req.params.assetType;
  if (assetType !== 'profile' && assetType !== 'banner' && assetType !== 'watermark') {
    res.status(400).json({ error: 'Invalid branding asset type. Use profile, banner, or watermark.' });
    return;
  }
  const filePath = resolveBrandingAssetFile(req.params.id, assetType);
  if (!filePath) {
    res.status(404).json({ error: 'Branding PNG asset not generated yet.' });
    return;
  }
  const downloadNames: Record<'profile' | 'banner' | 'watermark', string> = {
    profile: `${req.params.id}_profile_800x800.png`,
    banner: `${req.params.id}_banner_2048x1152.png`,
    watermark: `${req.params.id}_watermark_150x150.png`,
  };
  if (req.query.download === '1') {
    res.setHeader('Content-Disposition', `attachment; filename="${downloadNames[assetType]}"`);
  }
  res.setHeader('Content-Type', 'image/png');
  res.sendFile(filePath);
});

// ---------------------------------------------------------------------------
// YOUTUBE ANALYTICS API & SELF-OPTIMIZING AI CO-PILOT LOOP
// ---------------------------------------------------------------------------
apiRouter.get('/analytics/:channelId/report', (req, res) => {
  const ctx = getSessionContext(req);
  const rawWindow = Number(req.query.window || 28);
  const windowDays: AnalyticsWindowDays = rawWindow === 7 || rawWindow === 90 ? rawWindow : 28;
  try {
    const report = getSavedChannelAnalyticsReport({
      workspaceId: ctx.workspaceId,
      channelId: req.params.channelId,
      windowDays,
    });
    res.json({ ok: true, report });
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/analytics/:channelId/sync', async (req, res) => {
  const ctx = getSessionContext(req);
  const rawWindow = Number(req.body?.windowDays || req.query.window || 28);
  const windowDays: AnalyticsWindowDays = rawWindow === 7 || rawWindow === 90 ? rawWindow : 28;
  try {
    const report = await syncChannelYouTubeAnalytics({
      workspaceId: ctx.workspaceId,
      channelId: req.params.channelId,
      windowDays,
    });
    res.json({ ok: true, report });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/analytics/:channelId/optimize', async (req, res) => {
  const ctx = getSessionContext(req);
  const rawWindow = Number(req.body?.windowDays || 28);
  const windowDays: AnalyticsWindowDays = rawWindow === 7 || rawWindow === 90 ? rawWindow : 28;
  try {
    const currentReport = getSavedChannelAnalyticsReport({
      workspaceId: ctx.workspaceId,
      channelId: req.params.channelId,
      windowDays,
    });
    const strategy = await runSelfOptimizingStrategyLoop({
      workspaceId: ctx.workspaceId,
      channelId: req.params.channelId,
      report: currentReport,
    });
    const updatedReport = getSavedChannelAnalyticsReport({
      workspaceId: ctx.workspaceId,
      channelId: req.params.channelId,
      windowDays,
    });
    res.json({ ok: true, strategy, report: updatedReport });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/analytics/:channelId/advisor', async (req, res) => {
  const ctx = getSessionContext(req);
  const question = String(req.body?.question || '').trim();
  const rawWindow = Number(req.body?.windowDays || 28);
  const windowDays: AnalyticsWindowDays = rawWindow === 7 || rawWindow === 90 ? rawWindow : 28;
  if (!question) {
    res.status(400).json({ error: 'Please enter a question for Studio AI Advisor.' });
    return;
  }
  try {
    const advice = await askStudioAiAdvisor({
      workspaceId: ctx.workspaceId,
      channelId: req.params.channelId,
      question,
      windowDays,
    });
    res.json({ ok: true, ...advice });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/youtube/animation-blueprints', (_req, res) => {
  res.json({ blueprints: ANIMATION_NICHE_BLUEPRINTS });
});

apiRouter.get('/youtube/intelligence', (req, res) => {
  const ctx = getSessionContext(req);
  const channelId = String(req.query.channelId || '');
  const format = String(req.query.format || 'long') === 'short' ? 'short' : 'long';
  const ch = channelId
    ? (db.prepare('SELECT * FROM channels WHERE id = ? AND workspace_id = ?').get(channelId, ctx.workspaceId) as
        | (ChannelRecord & { niche_style?: string; region?: string })
        | undefined)
    : (db
        .prepare(`SELECT * FROM channels WHERE workspace_id = ? ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, created_at ASC LIMIT 1`)
        .get(ctx.workspaceId) as (ChannelRecord & { niche_style?: string; region?: string }) | undefined);

  const niche = ch?.niche || 'AI, Business Technology & Automation';
  const nicheStyle = ch?.niche_style || 'documentary';
  const region = ch?.region || 'Global';
  const studioTz = getProductionLimitsConfig().timezone || 'Africa/Lagos';

  const longSchedule = getYouTubePostingSchedule({
    niche,
    nicheStyle,
    region,
    format: 'long',
    studioTimezone: studioTz,
  });
  const shortSchedule = getYouTubePostingSchedule({
    niche,
    nicheStyle,
    region,
    format: 'short',
    studioTimezone: studioTz,
  });
  const playbook = getYouTubeAlgorithmPlaybook({
    niche,
    nicheStyle,
    region,
    format,
    studioTimezone: studioTz,
  });

  res.json({
    channelId: ch?.id || null,
    channelName: ch?.name || 'All Channels',
    niche,
    nicheStyle,
    region,
    studioTimezone: studioTz,
    longSchedule,
    shortSchedule,
    playbook,
  });
});

apiRouter.post('/channels/from-blueprint', (req, res) => {
  const ctx = getSessionContext(req);
  if (ctx.accountType !== 'founder') {
    try {
      assertWorkspacePlanQuota(ctx.workspaceId, 'channel', 1);
    } catch (err: unknown) {
      if (err instanceof PlanQuotaError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
    }
  }

  const { blueprintId, name, productionMode, preferredTime } = (req.body || {}) as {
    blueprintId?: string;
    name?: string;
    productionMode?: 'economy' | 'hybrid' | 'veo';
    preferredTime?: string;
  };
  const bp = ANIMATION_NICHE_BLUEPRINTS.find((b) => b.id === blueprintId);
  if (!bp) {
    res.status(404).json({ error: 'Animation blueprint not found.' });
    return;
  }

  const finalName = (name || bp.name).trim().slice(0, 64);
  const id = `ch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const slug =
    finalName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') +
    '-' +
    Math.random().toString(36).slice(2, 5);

  const chosenTime = preferredTime || (bp.bestPostingTimeLocal.match(/\d{2}:\d{2}/)?.[0] || '16:30');

  db.prepare(`
    INSERT INTO channels (
      id, workspace_id, name, slug, niche, niche_style, region, description, target_audience, language,
      logo_url, banner_url, primary_color, secondary_color, categories_json,
      voice_name, voice_accent, voice_speed, voice_tone, visual_style,
      long_duration_min, long_duration_max, short_duration_min, short_duration_max,
      long_per_week, shorts_per_week, production_frequency, preferred_time,
      production_mode, auto_schedule_enabled, status
    ) VALUES (?, ?, ?, ?, ?, ?, 'Global', ?, ?, 'English', ?, ?, ?, ?, ?, ?, 'International English', 1.0, ?, ?, 360, 600, 35, 58, 2, 4, 'daily', ?, ?, 1, 'active')
  `).run(
    id,
    ctx.workspaceId,
    finalName,
    slug,
    bp.name,
    bp.nicheStyle,
    bp.channelDescription,
    bp.targetAudience,
    '/src/assets/images/tech_explained_logo_1795084875409.jpg',
    '/src/assets/images/factory_studio_backdrop_1795084876231.jpg',
    bp.primaryColor,
    bp.secondaryColor,
    JSON.stringify(bp.categories),
    bp.voicePersona,
    bp.voiceTone,
    bp.visualStyleDirective,
    chosenTime,
    productionMode || 'hybrid'
  );

  // Seed initial topic ideas from the blueprint sample titles so user can produce right away
  const insertTopic = db.prepare(`
    INSERT INTO topics (
      id, workspace_id, channel_id, title, angle, format, category,
      relevance_score, originality_score, interest_score, overall_score,
      research_summary, references_json, target_duration_sec, status, monetisation_score
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 92, 95, 94, 94, ?, '[]', ?, 'planned', 88)
  `);
  bp.sampleTitles.forEach((sampleTitle, idx) => {
    const tid = `top-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
    const fmt = idx === bp.sampleTitles.length - 1 ? 'short' : 'long';
    insertTopic.run(
      tid,
      ctx.workspaceId,
      id,
      sampleTitle,
      bp.tagline,
      fmt,
      bp.categories[idx % bp.categories.length] || bp.name,
      `${bp.whyItGrowsFast} Visual approach: ${bp.visualRenderingApproach}`,
      fmt === 'short' ? 45 : 360
    );
  });

  const created = db.prepare('SELECT * FROM channels WHERE id = ?').get(id);
  res.status(201).json({ channel: created, blueprint: bp });
});

apiRouter.patch('/channels/:id', (req, res) => {
  const ctx = getSessionContext(req);
  const { id } = req.params;
  const existing = db
    .prepare('SELECT * FROM channels WHERE id = ? AND workspace_id = ?')
    .get(id, ctx.workspaceId);
  if (!existing) {
    res.status(404).json({ error: 'Channel not found in workspace.' });
    return;
  }

  const allowed = [
    'name',
    'niche',
    'niche_style',
    'region',
    'description',
    'target_audience',
    'language',
    'primary_color',
    'secondary_color',
    'voice_name',
    'voice_accent',
    'voice_speed',
    'voice_tone',
    'visual_style',
    'long_duration_min',
    'long_duration_max',
    'short_duration_min',
    'short_duration_max',
    'long_per_week',
    'shorts_per_week',
    'production_frequency',
    'preferred_time',
    'production_mode',
    'auto_schedule_enabled',
    'intro_enabled',
    'outro_enabled',
    'status',
  ];

  const updates: string[] = [];
  const values: unknown[] = [];
  for (const key of allowed) {
    if (key in req.body) {
      updates.push(`${key} = ?`);
      const val = req.body[key];
      values.push(typeof val === 'boolean' ? (val ? 1 : 0) : val);
    }
  }
  if ('categories' in req.body && Array.isArray(req.body.categories)) {
    updates.push('categories_json = ?');
    values.push(JSON.stringify(req.body.categories));
  }

  if (updates.length > 0) {
    updates.push(`updated_at = datetime('now')`);
    db.prepare(`UPDATE channels SET ${updates.join(', ')} WHERE id = ? AND workspace_id = ?`).run(
      ...values,
      id,
      ctx.workspaceId
    );
  }
  res.json(db.prepare('SELECT * FROM channels WHERE id = ?').get(id));
});

// TOPICS & AI RESEARCH ENGINE (Workspace isolated)
apiRouter.get('/topics', (req, res) => {
  const ctx = getSessionContext(req);
  syncTopicAndCalendarStatuses(ctx.workspaceId);
  const { channelId, format, status } = req.query;
  const where: string[] = ['t.workspace_id = ?'];
  const params: unknown[] = [ctx.workspaceId];
  if (channelId) {
    where.push('t.channel_id = ?');
    params.push(channelId);
  }
  if (format) {
    where.push('t.format = ?');
    params.push(format);
  }
  if (status) {
    where.push('t.status = ?');
    params.push(status);
  }
  const sql = `SELECT t.*, c.name as channel_name FROM topics t JOIN channels c ON c.id = t.channel_id WHERE ${where.join(
    ' AND '
  )} ORDER BY t.overall_score DESC, t.created_at DESC`;
  res.json(db.prepare(sql).all(...params));
});

apiRouter.post('/topics', (req, res) => {
  const ctx = getSessionContext(req);
  const { channelId, title, angle, format, category, targetDurationSec } = req.body as {
    channelId: string;
    title: string;
    angle?: string;
    format?: 'long' | 'short';
    category?: string;
    targetDurationSec?: number;
  };
  if (!channelId || !title) {
    res.status(400).json({ error: 'channelId and title are required.' });
    return;
  }
  const ch = db.prepare('SELECT id, workspace_id FROM channels WHERE id = ?').get(channelId) as
    | { id: string; workspace_id: string }
    | undefined;
  if (!ch) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }
  if (ch.workspace_id !== ctx.workspaceId) {
    res.status(403).json({ error: 'Access denied: channel belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
    return;
  }
  const id = `top-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  db.prepare(`
    INSERT INTO topics (
      id, workspace_id, channel_id, title, angle, format, category, target_duration_sec, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'idea')
  `).run(
    id,
    ctx.workspaceId,
    channelId,
    title,
    angle || '',
    format === 'short' ? 'short' : 'long',
    category || 'General',
    Number(targetDurationSec || (format === 'short' ? 45 : 300))
  );
  res.status(201).json(db.prepare('SELECT * FROM topics WHERE id = ?').get(id));
});

apiRouter.post('/topics/research', async (req, res) => {
  const ctx = getSessionContext(req);
  try {
    const { channelId, count, format, focusQuery } = req.body as {
      channelId: string;
      count?: number;
      format?: 'long' | 'short' | 'mixed';
      focusQuery?: string;
    };
    const channel = db.prepare('SELECT * FROM channels WHERE id = ?').get(channelId) as
      | (ChannelRecord & { workspace_id?: string })
      | undefined;
    if (!channel) {
      res.status(404).json({ error: 'Channel not found.' });
      return;
    }
    if (channel.workspace_id && channel.workspace_id !== ctx.workspaceId) {
      res.status(403).json({ error: 'Access denied: channel belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
      return;
    }

    const existingTitles = Array.from(
      new Set(getWorkspaceExistingTitles(ctx.workspaceId).map((e) => e.title))
    );

    const researchedRaw = await researchTopicsForChannel(channel, existingTitles, {
      count: count || 5,
      format: format || 'mixed',
      focusQuery,
    });
    const researched = filterUniqueResearchedTopics(ctx.workspaceId, researchedRaw, existingTitles);

    const insert = db.prepare(`
      INSERT INTO topics (
        id, workspace_id, channel_id, title, angle, format, category,
        relevance_score, originality_score, interest_score, overall_score,
        research_summary, references_json, target_duration_sec, status,
        monetisation_score, monetisation_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'idea', ?, ?)
    `);

    const saved: unknown[] = [];
    for (const r of researched) {
      const id = `top-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const overall = Math.round((r.relevance_score + r.originality_score + r.interest_score) / 3);
      insert.run(
        id,
        ctx.workspaceId,
        channelId,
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
      saved.push(db.prepare('SELECT * FROM topics WHERE id = ?').get(id));
    }
    res.json({ topics: saved });
  } catch (err: unknown) {
    if (err instanceof QuotaPausedError) {
      res.status(429).json({
        error: err.message,
        code: 'GOOGLE_AI_CAPACITY_REACHED',
        retryAfterAt: err.retryAfterAt,
        resetVerified: err.resetVerified,
      });
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.post('/topics/:id/evaluate', async (req, res) => {
  const ctx = getSessionContext(req);
  try {
    const topic = db.prepare('SELECT * FROM topics WHERE id = ?').get(req.params.id) as
      | {
          id: string;
          workspace_id: string;
          channel_id: string;
          title: string;
          angle: string;
          format: 'long' | 'short';
          target_duration_sec: number;
        }
      | undefined;
    if (!topic) {
      res.status(404).json({ error: 'Topic not found.' });
      return;
    }
    if (topic.workspace_id !== ctx.workspaceId) {
      res.status(403).json({ error: 'Access denied: topic belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
      return;
    }
    const channel = db.prepare('SELECT * FROM channels WHERE id = ? AND workspace_id = ?').get(topic.channel_id, ctx.workspaceId) as
      | ChannelRecord
      | undefined;
    if (!channel) {
      res.status(404).json({ error: 'Channel not found in workspace.' });
      return;
    }

    const evaluation = await evaluateTopicMonetisation(channel, {
      title: topic.title,
      angle: topic.angle,
      format: topic.format,
      targetDurationSec: topic.target_duration_sec,
    });

    db.prepare(`UPDATE topics SET monetisation_score = ?, monetisation_json = ? WHERE id = ? AND workspace_id = ?`).run(
      evaluation.composite_value_score,
      JSON.stringify(evaluation),
      topic.id,
      ctx.workspaceId
    );

    res.json(db.prepare('SELECT * FROM topics WHERE id = ?').get(topic.id));
  } catch (err: unknown) {
    if (err instanceof QuotaPausedError) {
      res.status(429).json({
        error: err.message,
        code: 'GOOGLE_AI_CAPACITY_REACHED',
        retryAfterAt: err.retryAfterAt,
        resetVerified: err.resetVerified,
      });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/topics/:id', (req, res) => {
  const ctx = getSessionContext(req);
  const existing = db.prepare('SELECT id, workspace_id FROM topics WHERE id = ?').get(req.params.id) as
    | { id: string; workspace_id: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Topic not found.' });
    return;
  }
  if (existing.workspace_id !== ctx.workspaceId) {
    res.status(403).json({ error: 'Access denied: topic belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
    return;
  }
  db.prepare('DELETE FROM topics WHERE id = ? AND workspace_id = ?').run(req.params.id, ctx.workspaceId);
  res.json({ ok: true });
});

// CONTENT PLANNER (DAILY / WEEKLY / MONTHLY / YEARLY)
apiRouter.get('/plans', (req, res) => {
  const ctx = getSessionContext(req);
  const { channelId } = req.query;
  const rows = channelId
    ? db
        .prepare('SELECT p.*, c.name as channel_name FROM content_plans p JOIN channels c ON c.id = p.channel_id WHERE p.channel_id = ? AND p.workspace_id = ? ORDER BY p.created_at DESC')
        .all(channelId, ctx.workspaceId)
    : db
        .prepare('SELECT p.*, c.name as channel_name FROM content_plans p JOIN channels c ON c.id = p.channel_id WHERE p.workspace_id = ? ORDER BY p.created_at DESC')
        .all(ctx.workspaceId);
  res.json(rows);
});

apiRouter.post('/plans/generate', async (req, res) => {
  const ctx = getSessionContext(req);
  try {
    const { channelId, periodType, periodLabel } = req.body as {
      channelId: string;
      periodType: 'daily' | 'weekly' | 'monthly' | 'yearly';
      periodLabel?: string;
    };
    const channel = db.prepare('SELECT * FROM channels WHERE id = ? AND workspace_id = ?').get(channelId, ctx.workspaceId) as
      | ChannelRecord
      | undefined;
    if (!channel) {
      res.status(404).json({ error: 'Channel not found in workspace.' });
      return;
    }

    const label = periodLabel || new Date().toISOString().slice(0, 10);
    const plan = await generateContentPlan(channel, periodType || 'weekly', label);
    const id = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    db.prepare(`
      INSERT INTO content_plans (id, workspace_id, channel_id, period_type, period_label, theme, topics_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, ctx.workspaceId, channelId, periodType || 'weekly', label, plan.theme, JSON.stringify(plan.items));

    res.status(201).json(db.prepare('SELECT * FROM content_plans WHERE id = ?').get(id));
  } catch (err: unknown) {
    if (err instanceof QuotaPausedError) {
      res.status(429).json({
        error: err.message,
        code: 'GOOGLE_AI_CAPACITY_REACHED',
        retryAfterAt: err.retryAfterAt,
        resetVerified: err.resetVerified,
      });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// SCRIPTS STUDIO (Workspace isolated)
apiRouter.get('/scripts', (req, res) => {
  const ctx = getSessionContext(req);
  const { channelId } = req.query;
  const rows = channelId
    ? db
        .prepare('SELECT s.*, c.name as channel_name FROM scripts s JOIN channels c ON c.id = s.channel_id WHERE s.channel_id = ? AND s.workspace_id = ? ORDER BY s.created_at DESC')
        .all(channelId, ctx.workspaceId)
    : db
        .prepare('SELECT s.*, c.name as channel_name FROM scripts s JOIN channels c ON c.id = s.channel_id WHERE s.workspace_id = ? ORDER BY s.created_at DESC')
        .all(ctx.workspaceId);
  res.json(rows);
});

apiRouter.post('/scripts/generate', async (req, res) => {
  const ctx = getSessionContext(req);
  try {
    assertWorkspacePlanQuota(ctx.workspaceId, 'script', 1);
    const { channelId, topicId, topicTitle, format, scriptType, targetDurationSec } = req.body as {
      channelId: string;
      topicId?: string;
      topicTitle?: string;
      format?: 'long' | 'short';
      scriptType?: string;
      targetDurationSec?: number;
    };

    const channel = db.prepare('SELECT * FROM channels WHERE id = ? AND workspace_id = ?').get(channelId, ctx.workspaceId) as
      | ChannelRecord
      | undefined;
    if (!channel) {
      res.status(404).json({ error: 'Channel not found in workspace.' });
      return;
    }

    const topic = topicId
      ? (db.prepare('SELECT * FROM topics WHERE id = ? AND workspace_id = ?').get(topicId, ctx.workspaceId) as
          | { title: string; angle: string; format: 'long' | 'short'; target_duration_sec: number }
          | undefined)
      : undefined;

    const finalTitle = topicTitle || topic?.title;
    if (!finalTitle) {
      res.status(400).json({ error: 'Either topicId or topicTitle is required.' });
      return;
    }

    const finalFormat = format || topic?.format || 'long';
    const finalDur =
      Number(targetDurationSec) ||
      topic?.target_duration_sec ||
      (finalFormat === 'short' ? 45 : 300);

    const generated = await generateFullScript(channel, {
      topicTitle: finalTitle,
      topicAngle: topic?.angle,
      format: finalFormat,
      scriptType,
      targetDurationSec: finalDur,
    });

    const id = `scr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const fullText = generated.scenes
      .map((s) => `[Scene ${s.scene_number}]\n${s.narration}`)
      .join('\n\n');

    db.prepare(`
      INSERT INTO scripts (
        id, workspace_id, channel_id, topic_id, title, format, script_type, target_duration_sec,
        hook, intro, conclusion, cta, full_text, scenes_json, metadata_json, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved')
    `).run(
      id,
      ctx.workspaceId,
      channelId,
      topicId || null,
      generated.title || finalTitle,
      finalFormat,
      scriptType || (finalFormat === 'short' ? 'Vertical Short' : 'Documentary Explainer'),
      finalDur,
      generated.hook,
      generated.intro,
      generated.conclusion,
      generated.cta,
      fullText,
      JSON.stringify(generated.scenes),
      JSON.stringify(generated.metadata)
    );

    res.status(201).json(db.prepare('SELECT * FROM scripts WHERE id = ?').get(id));
  } catch (err: unknown) {
    if (err instanceof PlanQuotaError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof QuotaPausedError) {
      res.status(429).json({
        error: err.message,
        code: 'GOOGLE_AI_CAPACITY_REACHED',
        retryAfterAt: err.retryAfterAt,
        resetVerified: err.resetVerified,
      });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.patch('/scripts/:id', (req, res) => {
  const ctx = getSessionContext(req);
  const { id } = req.params;
  const existing = db.prepare('SELECT id, workspace_id FROM scripts WHERE id = ?').get(id) as
    | { id: string; workspace_id: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Script not found.' });
    return;
  }
  if (existing.workspace_id !== ctx.workspaceId) {
    res.status(403).json({ error: 'Access denied: script belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
    return;
  }
  const { title, hook, scenes, metadata, status } = req.body as {
    title?: string;
    hook?: string;
    scenes?: Array<{ scene_number: number; narration: string }>;
    metadata?: Record<string, unknown>;
    status?: string;
  };
  const updates: string[] = [];
  const params: unknown[] = [];
  if (title !== undefined) {
    updates.push('title = ?');
    params.push(title);
  }
  if (hook !== undefined) {
    updates.push('hook = ?');
    params.push(hook);
  }
  if (scenes !== undefined) {
    updates.push('scenes_json = ?');
    params.push(JSON.stringify(scenes));
    updates.push('full_text = ?');
    params.push(scenes.map((s) => `[Scene ${s.scene_number}]\n${s.narration}`).join('\n\n'));
  }
  if (metadata !== undefined) {
    updates.push('metadata_json = ?');
    params.push(JSON.stringify(metadata));
  }
  if (status !== undefined) {
    updates.push('status = ?');
    params.push(status);
  }
  if (updates.length > 0) {
    updates.push(`updated_at = datetime('now')`);
    db.prepare(`UPDATE scripts SET ${updates.join(', ')} WHERE id = ? AND workspace_id = ?`).run(
      ...params,
      id,
      ctx.workspaceId
    );
  }
  res.json(db.prepare('SELECT * FROM scripts WHERE id = ?').get(id));
});

// VOICE STUDIO (TEST / PREVIEW REAL GEMINI TTS)
apiRouter.post('/voice/preview', async (req, res) => {
  try {
    const { text, voiceName, toneStyle } = req.body as {
      text: string;
      voiceName?: string;
      toneStyle?: string;
    };
    if (!text?.trim()) {
      res.status(400).json({ error: 'Sample narration text is required.' });
      return;
    }
    const previewFile = path.join(STORAGE_PATHS.audio, `preview_${Date.now()}.wav`);
    await generateSceneTTS({
      text: text.slice(0, 600),
      voiceName: voiceName || 'Charon',
      toneStyle: toneStyle || 'Clear, engaging documentary narrator',
      outWavPath: previewFile,
    });
    const bytes = fs.readFileSync(previewFile);
    res.setHeader('Content-Type', 'audio/wav');
    res.send(bytes);
    setTimeout(() => {
      try {
        fs.unlinkSync(previewFile);
      } catch {
        // ignore
      }
    }, 30000);
  } catch (err: unknown) {
    if (err instanceof QuotaPausedError) {
      res.status(429).json({
        error: err.message,
        code: 'GOOGLE_AI_CAPACITY_REACHED',
        retryAfterAt: err.retryAfterAt,
        resetVerified: err.resetVerified,
      });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// THUMBNAIL STUDIO PREVIEW
apiRouter.post('/thumbnails/preview', async (req, res) => {
  try {
    const { title, channelName, primaryColor, isVertical } = req.body as {
      title: string;
      channelName?: string;
      primaryColor?: string;
      isVertical?: boolean;
    };
    const tempDir = path.join(STORAGE_PATHS.thumbnails, `preview_${Date.now()}`);
    const outPng = path.join(tempDir, 'thumb.png');
    const outJpg = path.join(tempDir, 'thumb.jpg');
    await generateThumbnails({
      title: title || 'Tech Explained Special',
      channelName: channelName || 'Tech Explained',
      primaryColor: primaryColor || '#3B82F6',
      isVertical: Boolean(isVertical),
      outPngPath: outPng,
      outJpgPath: outJpg,
      tempDir,
    });
    const b64 = fs.readFileSync(outPng).toString('base64');
    fs.rmSync(tempDir, { recursive: true, force: true });
    res.json({ dataUrl: `data:image/png;base64,${b64}` });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// PRODUCTION JOBS & QUEUE (Workspace isolated)
apiRouter.get('/jobs', (req, res) => {
  const ctx = getSessionContext(req);
  const { status, channelId } = req.query;
  const where: string[] = ['j.workspace_id = ?'];
  const params: unknown[] = [ctx.workspaceId];
  if (status) {
    where.push('j.status = ?');
    params.push(status);
  }
  if (channelId) {
    where.push('j.channel_id = ?');
    params.push(channelId);
  }
  const rows = db
    .prepare(
      `SELECT j.*, c.name as channel_name FROM production_jobs j JOIN channels c ON c.id = j.channel_id WHERE ${where.join(
        ' AND '
      )} ORDER BY j.created_at DESC`
    )
    .all(...params);
  res.json(rows);
});

apiRouter.get('/jobs/:id', (req, res) => {
  const ctx = getSessionContext(req);
  const job = db
    .prepare(
      `SELECT j.*, c.name as channel_name FROM production_jobs j JOIN channels c ON c.id = j.channel_id WHERE j.id = ? AND j.workspace_id = ?`
    )
    .get(req.params.id, ctx.workspaceId);
  if (!job) {
    res.status(404).json({ error: 'Job not found in workspace.' });
    return;
  }
  const scenes = db
    .prepare('SELECT * FROM job_scenes WHERE job_id = ? ORDER BY scene_number ASC')
    .all(req.params.id);
  res.json({ job, scenes });
});

apiRouter.post('/jobs/estimate', (req, res) => {
  const { productionMode, targetDurationSec } = req.body as {
    productionMode?: string;
    targetDurationSec?: number;
  };
  const estimatedCostUsd = estimateJobCostUsd({
    productionMode: productionMode || 'economy',
    targetDurationSec: Number(targetDurationSec || 300),
  });
  res.json({ estimatedCostUsd });
});

apiRouter.post('/jobs/bulk/estimate', (req, res) => {
  const ctx = getSessionContext(req);
  const { batchCount, format, targetDurationSec, productionMode } = (req.body || {}) as {
    batchCount?: number;
    format?: 'long' | 'short';
    targetDurationSec?: number;
    productionMode?: string;
  };
  const count = [5, 10, 20].includes(Number(batchCount)) ? Number(batchCount) : Math.max(1, Math.min(20, Number(batchCount || 5)));
  const fmt = format === 'short' ? 'short' : 'long';
  const dur = Number(targetDurationSec || (fmt === 'short' ? 45 : 300));
  const perVideoCost = estimateJobCostUsd({
    productionMode: productionMode || 'economy',
    targetDurationSec: dur,
  });

  const usageOverview = getWorkspaceSubscriptionAndUsage(ctx.workspaceId);
  let allowed = true;
  let blockReason = '';
  if (ctx.accountType !== 'founder') {
    try {
      assertWorkspacePlanQuota(ctx.workspaceId, 'bulk', count);
    } catch (err: unknown) {
      allowed = false;
      blockReason = err instanceof Error ? err.message : String(err);
    }
  } else {
    const limitsStatus = getProductionLimitsStatus({ includeInFlightRunning: true });
    const remainingDaily =
      fmt === 'short'
        ? Math.max(0, limitsStatus.periods.daily.shortMax - limitsStatus.periods.daily.shortUsed)
        : Math.max(0, limitsStatus.periods.daily.longMax - limitsStatus.periods.daily.longUsed);
    if (count > remainingDaily) {
      allowed = false;
      blockReason = `Founder Global Ceiling currently permits ${remainingDaily} more ${fmt} video(s) today (${count} requested).`;
    }
  }

  res.json({
    batchCount: count,
    format: fmt,
    targetDurationSec: dur,
    estimatedPerVideoCostUsd: perVideoCost,
    estimatedTotalCostUsd: Number((perVideoCost * count).toFixed(4)),
    allowed,
    blockReason,
    planRemaining: usageOverview.remaining,
  });
});

apiRouter.post('/jobs/bulk', async (req, res) => {
  const ctx = getSessionContext(req);
  if (!checkRateLimit(`bulk:${ctx.workspaceId}`, 6)) {
    res.status(429).json({ error: 'Too many bulk production requests. Please wait a minute before starting another batch.' });
    return;
  }
  try {
    const {
      channelId,
      batchCount,
      format,
      targetDurationSec,
      productionMode,
      voiceName,
      burnCaptions,
      focusTheme,
      scheduledFor,
      editingOptions,
    } = (req.body || {}) as {
      channelId?: string;
      batchCount?: number;
      format?: 'long' | 'short';
      targetDurationSec?: number;
      productionMode?: string;
      voiceName?: string;
      burnCaptions?: boolean;
      focusTheme?: string;
      scheduledFor?: string;
      editingOptions?: VideoEditingOptions;
    };

    const count = [5, 10, 20].includes(Number(batchCount)) ? Number(batchCount) : Math.max(1, Math.min(20, Number(batchCount || 5)));
    if (!channelId) {
      res.status(400).json({ error: 'channelId is required.' });
      return;
    }

    const channel = db
      .prepare('SELECT * FROM channels WHERE id = ? AND workspace_id = ?')
      .get(channelId, ctx.workspaceId) as (ChannelRecord & { production_mode?: string }) | undefined;
    if (!channel) {
      res.status(404).json({ error: 'Channel not found in workspace.' });
      return;
    }

    if (ctx.accountType !== 'founder') {
      assertWorkspacePlanQuota(ctx.workspaceId, 'bulk', count);
    }

    const fmt: 'long' | 'short' = format === 'short' ? 'short' : 'long';
    const dur = Number(targetDurationSec || (fmt === 'short' ? 45 : 300));
    const batchId = `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    // Gather existing workspace titles to ensure zero duplication across topics, scripts, jobs & completed videos
    const priorTitles = Array.from(
      new Set(getWorkspaceExistingTitles(ctx.workspaceId).map((e) => e.title))
    );

    // Pull genuinely unproduced, non-duplicate topics first, then research fresh concepts for remaining slots
    const candidateIdeas = db
      .prepare(
        `SELECT id, title, format, target_duration_sec FROM topics
         WHERE channel_id = ? AND workspace_id = ? AND status IN ('idea','planned') AND format = ?
         ORDER BY overall_score DESC LIMIT ?`
      )
      .all(channelId, ctx.workspaceId, fmt, count + 20) as Array<{
      id: string;
      title: string;
      format: 'long' | 'short';
      target_duration_sec: number;
    }>;

    const chosenTopics: Array<{ topicId: string | null; title: string }> = [];
    for (const t of candidateIdeas) {
      if (chosenTopics.length >= count) break;
      const dup = findDuplicateProductionMatch(ctx.workspaceId, t.title, { topicId: t.id });
      if (dup) {
        db.prepare(`UPDATE topics SET status = ? WHERE id = ?`).run(
          dup.existingJobActive ? 'in_production' : 'produced',
          t.id
        );
        continue;
      }
      chosenTopics.push({ topicId: t.id, title: t.title });
    }

    const needed = count - chosenTopics.length;
    if (needed > 0) {
      const researchedRaw = await researchTopicsForChannel(
        channel,
        [...priorTitles, ...chosenTopics.map((t) => t.title)],
        {
          count: Math.min(12, needed + 2),
          format: fmt,
          focusQuery: focusTheme,
        }
      );
      const researched = filterUniqueResearchedTopics(
        ctx.workspaceId,
        researchedRaw,
        [...priorTitles, ...chosenTopics.map((t) => t.title)]
      );

      const insertTopic = db.prepare(`
        INSERT INTO topics (
          id, workspace_id, channel_id, title, angle, format, category,
          relevance_score, originality_score, interest_score, overall_score,
          research_summary, references_json, target_duration_sec, status,
          monetisation_score, monetisation_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?, ?)
      `);

      for (const r of researched) {
        if (chosenTopics.length >= count) break;
        const tid = `top-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const overall = Math.round((r.relevance_score + r.originality_score + r.interest_score) / 3);
        insertTopic.run(
          tid,
          ctx.workspaceId,
          channelId,
          r.title,
          r.angle,
          fmt,
          r.category,
          r.relevance_score,
          r.originality_score,
          r.interest_score,
          overall,
          r.research_summary,
          JSON.stringify(r.references || []),
          dur,
          r.monetisation_score ?? overall,
          JSON.stringify(r.monetisation || {})
        );
        chosenTopics.push({ topicId: tid, title: r.title });
      }
    }

    const queuedJobIds: string[] = [];
    const stoppedReasons: string[] = [];
    for (let i = 0; i < chosenTopics.length; i++) {
      const item = chosenTopics[i];
      try {
        const jid = enqueueProductionJob({
          workspaceId: ctx.workspaceId,
          channelId,
          topicId: item.topicId,
          batchId,
          scheduledFor: scheduledFor || null,
          editingOptions: { ...(editingOptions || {}), patternSeed: i + 1 },
          title: item.title,
          format: fmt,
          targetDurationSec: dur,
          productionMode: productionMode || channel.production_mode || 'economy',
          voiceName: voiceName || channel.voice_name,
          burnCaptions,
        });
        queuedJobIds.push(jid);
      } catch (err: unknown) {
        if (err instanceof DuplicateVideoError) {
          stoppedReasons.push(err.message);
          continue;
        }
        stoppedReasons.push(err instanceof Error ? err.message : String(err));
        break;
      }
    }

    if (queuedJobIds.length === 0) {
      res.status(429).json({
        error: stoppedReasons[0] || 'Unable to queue batch due to plan or AI capacity constraints.',
        code: 'BULK_QUEUE_BLOCKED',
      });
      return;
    }

    res.status(201).json({
      batchId,
      requestedCount: count,
      queuedCount: queuedJobIds.length,
      queuedJobIds,
      partialWarning: stoppedReasons[0] || null,
    });
  } catch (err: unknown) {
    if (err instanceof PlanQuotaError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof QuotaPausedError || err instanceof ProductionLimitExceededError) {
      res.status(429).json({ error: err.message, code: 'CAPACITY_OR_LIMIT_REACHED' });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/jobs', (req, res) => {
  const ctx = getSessionContext(req);
  try {
    const {
      channelId,
      scriptId,
      topicId,
      sourceMediaId,
      title,
      format,
      targetDurationSec,
      productionMode,
      voiceName,
      resolution,
      burnCaptions,
      scheduledFor,
      editingOptions,
    } = req.body as {
      channelId: string;
      scriptId?: string;
      topicId?: string;
      sourceMediaId?: string;
      title: string;
      format?: 'long' | 'short';
      targetDurationSec?: number;
      productionMode?: string;
      voiceName?: string;
      resolution?: string;
      burnCaptions?: boolean;
      scheduledFor?: string;
      editingOptions?: VideoEditingOptions;
    };

    if (!channelId || !title) {
      res.status(400).json({ error: 'channelId and title are required.' });
      return;
    }

    const targetChannel = db.prepare('SELECT id, workspace_id FROM channels WHERE id = ?').get(channelId) as
      | { id: string; workspace_id: string }
      | undefined;
    if (!targetChannel) {
      res.status(404).json({ error: 'Channel not found.' });
      return;
    }
    if (targetChannel.workspace_id !== ctx.workspaceId) {
      res.status(403).json({ error: 'Access denied: channel belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
      return;
    }

    if (scriptId) {
      const targetScript = db.prepare('SELECT workspace_id FROM scripts WHERE id = ?').get(scriptId) as
        | { workspace_id: string }
        | undefined;
      if (!targetScript) {
        res.status(404).json({ error: 'Script not found.' });
        return;
      }
      if (targetScript.workspace_id !== ctx.workspaceId) {
        res.status(403).json({ error: 'Access denied: script belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
        return;
      }
    }

    if (topicId) {
      const targetTopic = db.prepare('SELECT workspace_id FROM topics WHERE id = ?').get(topicId) as
        | { workspace_id: string }
        | undefined;
      if (!targetTopic) {
        res.status(404).json({ error: 'Topic not found.' });
        return;
      }
      if (targetTopic.workspace_id !== ctx.workspaceId) {
        res.status(403).json({ error: 'Access denied: topic belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
        return;
      }
    }

    if (sourceMediaId) {
      const targetMedia = db.prepare('SELECT workspace_id FROM media_assets WHERE id = ?').get(sourceMediaId) as
        | { workspace_id: string }
        | undefined;
      if (!targetMedia) {
        res.status(404).json({ error: 'Source media asset not found.' });
        return;
      }
      if (targetMedia.workspace_id !== ctx.workspaceId) {
        res.status(403).json({ error: 'Access denied: media asset belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
        return;
      }
    }

    const fmt = format === 'short' ? 'short' : 'long';
    const dur = Number(targetDurationSec || (fmt === 'short' ? 45 : 300));
    const jobId = enqueueProductionJob({
      workspaceId: ctx.workspaceId,
      channelId,
      scriptId,
      topicId,
      sourceMediaId,
      scheduledFor: scheduledFor || null,
      editingOptions,
      title,
      format: fmt,
      targetDurationSec: dur,
      productionMode,
      voiceName,
      resolution,
      burnCaptions,
    });
    res.status(201).json(db.prepare('SELECT * FROM production_jobs WHERE id = ?').get(jobId));
  } catch (err: unknown) {
    if (err instanceof PlanQuotaError) {
      res.status(err.statusCode).json({
        error: err.message,
        code: err.code,
      });
      return;
    }
    if (err instanceof ProductionLimitExceededError) {
      res.status(429).json({
        error: err.message,
        code: 'PRODUCTION_LIMIT_REACHED',
        limitsStatus: err.status,
      });
      return;
    }
    if (err instanceof QuotaPausedError) {
      res.status(429).json({
        error: err.message,
        code: 'GOOGLE_AI_CAPACITY_REACHED',
        retryAfterAt: err.retryAfterAt,
        resetVerified: err.resetVerified,
      });
      return;
    }
    if (err instanceof DuplicateVideoError) {
      res.status(409).json({
        error: err.message,
        code: err.code,
        matchedTitle: err.matchedTitle,
      });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/jobs/:id/retry', (req, res) => {
  const ctx = getSessionContext(req);
  const { id } = req.params;
  const job = db.prepare('SELECT * FROM production_jobs WHERE id = ? AND workspace_id = ?').get(id, ctx.workspaceId) as
    | {
        id: string;
        format: 'long' | 'short';
        target_duration_sec: number;
        production_mode: string;
        script_id: string | null;
      }
    | undefined;
  if (!job) {
    res.status(404).json({ error: 'Job not found in workspace.' });
    return;
  }

  try {
    assertCanProduceFormat(job.format, {
      excludeJobId: job.id,
      isRerenderExistingJob: Boolean(job.script_id),
    });
    const capCheck = checkCapacityForVideoCompletion({
      format: job.format,
      targetDurationSec: job.target_duration_sec,
      productionMode: job.production_mode,
      hasExistingScript: Boolean(job.script_id),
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
  } catch (err: unknown) {
    if (err instanceof ProductionLimitExceededError) {
      res.status(429).json({
        error: err.message,
        code: 'PRODUCTION_LIMIT_REACHED',
        limitsStatus: err.status,
      });
      return;
    }
    if (err instanceof QuotaPausedError) {
      res.status(429).json({
        error: err.message,
        code: 'GOOGLE_AI_CAPACITY_REACHED',
        retryAfterAt: err.retryAfterAt,
        resetVerified: err.resetVerified,
      });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    return;
  }

  db.prepare(
    `UPDATE production_jobs
     SET status = 'queued', error_message = NULL, pause_reason = NULL, retry_after_at = NULL,
         retry_count = retry_count + 1
     WHERE id = ?`
  ).run(id);
  setImmediate(() => processQueueTick());
  res.json({ ok: true });
});

apiRouter.post('/jobs/:id/cancel', (req, res) => {
  const ctx = getSessionContext(req);
  const job = db
    .prepare('SELECT id, topic_id, script_id FROM production_jobs WHERE id = ? AND workspace_id = ?')
    .get(req.params.id, ctx.workspaceId) as
    | { id: string; topic_id: string | null; script_id: string | null }
    | undefined;
  if (!job) {
    res.status(404).json({ error: 'Job not found in workspace.' });
    return;
  }
  db.prepare(`UPDATE production_jobs SET status = 'cancelled' WHERE id = ? AND workspace_id = ?`).run(
    req.params.id,
    ctx.workspaceId
  );
  if (job.topic_id) {
    const activeOther = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM production_jobs WHERE topic_id = ? AND id != ? AND status IN ('queued','running','paused')`
        )
        .get(job.topic_id, job.id) as { c: number }
    ).c;
    if (activeOther === 0) {
      db.prepare(`UPDATE topics SET status = 'planned' WHERE id = ? AND status = 'in_production'`).run(job.topic_id);
    }
  }
  if (job.script_id) {
    const activeOther = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM production_jobs WHERE script_id = ? AND id != ? AND status IN ('queued','running','paused')`
        )
        .get(job.script_id, job.id) as { c: number }
    ).c;
    const completedVideo = (
      db.prepare(`SELECT COUNT(*) as c FROM videos WHERE script_id = ?`).get(job.script_id) as { c: number }
    ).c;
    if (activeOther === 0 && completedVideo === 0) {
      db.prepare(
        `UPDATE scripts SET status = 'approved', updated_at = datetime('now') WHERE id = ? AND status = 'in_production'`
      ).run(job.script_id);
    }
  }
  res.json({ ok: true });
});

// DOWNLOAD CENTRE, PICKUP COLLECTION & HISTORY TRACKER (Workspace isolated)
apiRouter.get('/videos', (req, res) => {
  const ctx = getSessionContext(req);
  const { channelId, format, month, search } = req.query;
  const where: string[] = ['v.workspace_id = ?'];
  const params: unknown[] = [ctx.workspaceId];
  if (channelId) {
    where.push('v.channel_id = ?');
    params.push(channelId);
  }
  if (format) {
    where.push('v.format = ?');
    params.push(format);
  }
  if (month) {
    where.push('v.production_month = ?');
    params.push(month);
  }
  if (search) {
    where.push('v.title LIKE ?');
    params.push(`%${String(search)}%`);
  }
  const rows = db
    .prepare(
      `SELECT v.*, COALESCE(c.name, 'Channel') as channel_name, COALESCE(c.niche, 'Education') as channel_niche, c.logo_url as channel_logo
       FROM videos v LEFT JOIN channels c ON c.id = v.channel_id WHERE ${where.join(' AND ')} ORDER BY v.created_at DESC`
    )
    .all(...params);
  res.json(rows);
});

// VERIFIED DOWNLOAD HISTORY LIFECYCLE
apiRouter.post('/videos/:id/downloads/start', async (req, res) => {
  const ctx = getSessionContext(req);
  const video = db.prepare('SELECT * FROM videos WHERE id = ?').get(req.params.id) as
    | (Record<string, unknown> & {
        id: string;
        workspace_id: string;
        title: string;
        file_size_bytes: number;
        download_count: number;
        download_status: string;
      })
    | undefined;
  if (!video) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  if (video.workspace_id !== ctx.workspaceId) {
    res.status(403).json({ error: 'Access denied: video belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
    return;
  }
  const { asset = 'mp4' } = (req.body || {}) as { asset?: string };
  let resolvedAudioPath: string | undefined =
    typeof video.master_audio_path === 'string' ? video.master_audio_path : undefined;
  if (asset === 'audio' && (!resolvedAudioPath || !fs.existsSync(resolvedAudioPath))) {
    resolvedAudioPath = (await ensureMasterMp3ForVideo(video)) || undefined;
  }
  const assetPathMap: Record<string, string | undefined> = {
    mp4: typeof video.mp4_path === 'string' ? video.mp4_path : undefined,
    audio: resolvedAudioPath,
    'thumbnail-png': typeof video.thumbnail_png_path === 'string' ? video.thumbnail_png_path : undefined,
    'thumbnail-jpg': typeof video.thumbnail_jpg_path === 'string' ? video.thumbnail_jpg_path : undefined,
    subtitles: typeof video.subtitle_srt_path === 'string' ? video.subtitle_srt_path : undefined,
    vtt: typeof video.subtitle_vtt_path === 'string' ? video.subtitle_vtt_path : undefined,
    script: typeof video.script_txt_path === 'string' ? video.script_txt_path : undefined,
    description: typeof video.description_txt_path === 'string' ? video.description_txt_path : undefined,
    metadata: typeof video.metadata_json_path === 'string' ? video.metadata_json_path : undefined,
    'policy-report': typeof video.policy_report_txt_path === 'string' ? video.policy_report_txt_path : undefined,
    zip: typeof video.package_zip_path === 'string' ? video.package_zip_path : undefined,
  };
  const resolvedAssetPath = assetPathMap[asset];
  let exactAssetSize = asset === 'mp4' ? video.file_size_bytes || 0 : 0;
  if (resolvedAssetPath && fs.existsSync(resolvedAssetPath)) {
    try {
      exactAssetSize = fs.statSync(resolvedAssetPath).size;
    } catch {
      // keep fallback size
    }
  }

  const attemptCount = (
    db.prepare(`SELECT COUNT(*) as c FROM download_history WHERE video_id = ?`).get(video.id) as {
      c: number;
    }
  ).c;
  const attemptNumber = attemptCount + 1;
  const attemptId = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const safeFilename = `${sanitizePathSegment(video.title)}-${asset}`;
  db.prepare(`
    INSERT INTO download_history (
      id, video_id, asset, filename, file_size_bytes, confirmed_by, attempt_number, status, bytes_expected, started_at
    )
    VALUES (?, ?, ?, ?, ?, '', ?, 'started', ?, datetime('now'))
  `).run(
    attemptId,
    video.id,
    asset,
    safeFilename,
    exactAssetSize,
    attemptNumber,
    exactAssetSize
  );

  if ((video.download_count || 0) === 0 && video.download_status !== 'downloaded') {
    db.prepare(`UPDATE videos SET download_status = 'downloading' WHERE id = ?`).run(video.id);
  }

  res.status(201).json({
    attemptId,
    attemptNumber,
    videoId: video.id,
    asset,
    fileSizeBytes: exactAssetSize,
  });
});

apiRouter.post('/videos/:id/downloads/:attemptId/ack', (req, res) => {
  const ctx = getSessionContext(req);
  const { id, attemptId } = req.params;
  const { status, bytesReceived, confirmedBy, errorMessage } = (req.body || {}) as {
    status: 'completed' | 'needs_confirmation' | 'failed';
    bytesReceived?: number;
    confirmedBy?: string;
    errorMessage?: string;
  };

  if (!['completed', 'needs_confirmation', 'failed'].includes(status)) {
    res.status(400).json({ error: 'Invalid download acknowledgement status.' });
    return;
  }

  const video = db.prepare('SELECT * FROM videos WHERE id = ?').get(id) as
    | { id: string; workspace_id: string; download_count: number; download_status: string }
    | undefined;
  if (!video) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  if (video.workspace_id !== ctx.workspaceId) {
    res.status(403).json({ error: 'Access denied: video belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
    return;
  }

  const attempt = db
    .prepare('SELECT * FROM download_history WHERE id = ? AND video_id = ?')
    .get(attemptId, id) as { id: string; status: string } | undefined;

  if (!attempt) {
    res.status(404).json({ error: 'Download attempt not found.' });
    return;
  }

  const tx = db.transaction(() => {
    const alreadyCompletedAttempt = attempt.status === 'completed';

    db.prepare(`
      UPDATE download_history
      SET status = ?,
          bytes_received = COALESCE(?, bytes_received),
          confirmed_by = COALESCE(?, confirmed_by),
          error_message = ?,
          completed_at = CASE WHEN ? IN ('completed','failed') THEN datetime('now') ELSE completed_at END
      WHERE id = ?
    `).run(
      status,
      bytesReceived ?? null,
      confirmedBy ?? null,
      errorMessage ?? null,
      status,
      attemptId
    );

    if (status === 'completed') {
      const increment = alreadyCompletedAttempt ? 0 : 1;
      db.prepare(`
        UPDATE videos
        SET download_status = 'downloaded',
            download_count = COALESCE(download_count, 0) + ?,
            last_downloaded_at = datetime('now')
        WHERE id = ?
      `).run(increment, id);
    } else if (status === 'needs_confirmation') {
      // Never lie or mark downloaded if file write to user storage wasn't verifiable
      if ((video.download_count || 0) === 0) {
        db.prepare(`UPDATE videos SET download_status = 'needs_confirmation' WHERE id = ?`).run(id);
      }
    } else if (status === 'failed') {
      // Do NOT increment download_count or mark downloaded
      if ((video.download_count || 0) === 0) {
        db.prepare(`UPDATE videos SET download_status = 'failed' WHERE id = ?`).run(id);
      }
    }
  });
  tx.immediate();

  const updatedVideo = db
    .prepare(
      `SELECT v.*, COALESCE(c.name, 'Channel') as channel_name, COALESCE(c.niche, 'Education') as channel_niche
       FROM videos v LEFT JOIN channels c ON c.id = v.channel_id WHERE v.id = ?`
    )
    .get(id);
  const updatedAttempt = db.prepare(`SELECT * FROM download_history WHERE id = ?`).get(attemptId);
  res.json({ video: updatedVideo, attempt: updatedAttempt });
});

apiRouter.get('/videos/:id/download-history', (req, res) => {
  const ctx = getSessionContext(req);
  const video = db.prepare('SELECT id, workspace_id FROM videos WHERE id = ?').get(req.params.id) as
    | { id: string; workspace_id: string }
    | undefined;
  if (!video) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  if (video.workspace_id !== ctx.workspaceId) {
    res.status(403).json({ error: 'Access denied: video belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
    return;
  }
  const rows = db
    .prepare(`SELECT * FROM download_history WHERE video_id = ? ORDER BY attempt_number DESC`)
    .all(req.params.id);
  res.json(rows);
});

// MANUAL USED / NOT USED MANAGEMENT (ZERO YOUTUBE CONNECTION)
apiRouter.post('/videos/:id/mark-used', (req, res) => {
  const ctx = getSessionContext(req);
  const { id } = req.params;
  const { used, youtubeUrl, notes } = (req.body || {}) as {
    used: boolean;
    youtubeUrl?: string;
    notes?: string;
  };
  const video = db.prepare('SELECT id, workspace_id FROM videos WHERE id = ?').get(id) as
    | { id: string; workspace_id: string }
    | undefined;
  if (!video) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  if (video.workspace_id !== ctx.workspaceId) {
    res.status(403).json({ error: 'Access denied: video belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
    return;
  }

  if (used) {
    db.prepare(`
      UPDATE videos
      SET used_status = 1,
          used_at = COALESCE(used_at, datetime('now')),
          used_youtube_url = ?,
          used_notes = ?
      WHERE id = ?
    `).run(youtubeUrl?.trim() || '', notes?.trim() || '', id);
  } else {
    db.prepare(`
      UPDATE videos
      SET used_status = 0,
          used_at = NULL,
          used_youtube_url = '',
          used_notes = ''
      WHERE id = ?
    `).run(id);
  }

  res.json(
    db
      .prepare(
        `SELECT v.*, COALESCE(c.name, 'Channel') as channel_name, COALESCE(c.niche, 'Education') as channel_niche
         FROM videos v LEFT JOIN channels c ON c.id = v.channel_id WHERE v.id = ?`
      )
      .get(id)
  );
});

// DAILY CONTENT PICKUP & PERSONAL VIDEO COLLECTION HUB (Workspace isolated)
apiRouter.get('/pickup', (req, res) => {
  const ctx = getSessionContext(req);
  const wid = ctx.workspaceId;
  const isFounder = ctx.accountType === 'founder';
  const limitsStatus = isFounder ? getProductionLimitsStatus({ includeInFlightRunning: true }) : null;
  const wsMeta = db.prepare(`SELECT timezone FROM workspaces WHERE id = ?`).get(wid) as
    | { timezone?: string }
    | undefined;
  const tz = isFounder ? (limitsStatus!.config.timezone || 'Africa/Lagos') : (wsMeta?.timezone || 'UTC');
  const boundaries = getCalendarBoundaries(new Date(), tz);
  const todayDate = boundaries.todayDate;
  const yesterdayDate = shiftDays(todayDate, -1);
  const last7Start = shiftDays(todayDate, -6);
  const planUsage = getWorkspaceSubscriptionAndUsage(wid);

  const mode = String(req.query.mode || 'all');
  const dateParam = String(req.query.date || '');
  const startDateParam = String(req.query.startDate || '');
  const endDateParam = String(req.query.endDate || '');
  const downloadFilter = String(req.query.downloadFilter || 'all');
  const usedFilter = String(req.query.usedFilter || 'all');
  const formatFilter = String(req.query.format || 'all');
  const channelFilter = String(req.query.channelId || '');
  const search = String(req.query.search || '').trim().toLowerCase();

  const rawVideos = db
    .prepare(
      `SELECT v.*, COALESCE(c.name, 'Channel') as channel_name, COALESCE(c.niche, 'Education') as channel_niche, c.logo_url as channel_logo
       FROM videos v LEFT JOIN channels c ON c.id = v.channel_id
       WHERE v.workspace_id = ?
       ORDER BY v.created_at DESC`
    )
    .all(wid) as Array<Record<string, unknown>>;

  const historyRows = db
    .prepare(`SELECT * FROM download_history ORDER BY attempt_number DESC`)
    .all() as Array<Record<string, unknown>>;
  const historyByVideo = new Map<string, Array<Record<string, unknown>>>();
  for (const h of historyRows) {
    const vid = String(h.video_id);
    const list = historyByVideo.get(vid) || [];
    list.push(h);
    historyByVideo.set(vid, list);
  }

  const availableDateSet = new Set<string>();
  const allEnriched = rawVideos.map((v) => {
    const pDate = getEffectiveProductionDate(
      { production_date: String(v.production_date || ''), created_at: String(v.created_at) },
      tz
    );
    availableDateSet.add(pDate);
    const channelName = String(v.channel_name || 'Channel');
    const channelNiche = String(v.channel_niche || 'Education');
    const companion = getVideoCompanion(v, channelName, channelNiche);
    const attempts = historyByVideo.get(String(v.id)) || [];
    const downloadCount = Number(v.download_count || 0);
    const alreadyDownloaded = downloadCount > 0 || v.download_status === 'downloaded';
    const alreadyUsed = Number(v.used_status || 0) === 1;
    let normalizedDownloadStatus = String(v.download_status || 'not_downloaded');
    if (alreadyDownloaded) normalizedDownloadStatus = 'downloaded';

    return {
      ...v,
      production_date: pDate,
      download_count: downloadCount,
      download_status: normalizedDownloadStatus,
      alreadyDownloaded,
      alreadyUsed,
      companion,
      downloadHistory: attempts.slice(0, 8),
    } as Record<string, unknown> & {
      production_date: string;
      download_count: number;
      download_status: string;
      alreadyDownloaded: boolean;
      alreadyUsed: boolean;
      companion: UploadCompanion;
      downloadHistory: Array<Record<string, unknown>>;
    };
  });

  // Compute independent Collection Totals across Daily / Weekly / Monthly / Yearly / All-Time
  const buildBucketTotals = (predicate: (pDate: string) => boolean) => {
    let produced = 0;
    let downloaded = 0;
    let notDownloaded = 0;
    let used = 0;
    let downloadedNotUsed = 0;
    for (const v of allEnriched) {
      if (!predicate(v.production_date)) continue;
      produced++;
      if (v.alreadyDownloaded) downloaded++;
      else notDownloaded++;
      if (v.alreadyUsed) used++;
      if (v.alreadyDownloaded && !v.alreadyUsed) downloadedNotUsed++;
    }
    return { produced, downloaded, notDownloaded, used, downloadedNotUsed };
  };

  const collectionTotals = {
    daily: buildBucketTotals((d) => d === todayDate),
    weekly: buildBucketTotals((d) => d >= boundaries.weekStartDate),
    monthly: buildBucketTotals((d) => d >= boundaries.monthStartDate),
    yearly: buildBucketTotals((d) => d >= boundaries.yearStartDate),
    allTime: buildBucketTotals(() => true),
  };

  // Active Jobs / Paused / Failed summary (strictly separate from completed downloadable videos)
  const pendingAndPausedJobs = db
    .prepare(
      `SELECT j.*, COALESCE(c.name, 'Channel') as channel_name
       FROM production_jobs j LEFT JOIN channels c ON c.id = j.channel_id
       WHERE j.workspace_id = ? AND j.status IN ('queued', 'running', 'paused', 'failed')
       ORDER BY j.created_at DESC LIMIT 20`
    )
    .all(wid) as Array<Record<string, unknown>>;

  const currentlyProducing = pendingAndPausedJobs.filter(
    (j) => j.status === 'queued' || j.status === 'running'
  ).length;
  const failedOrIncomplete = pendingAndPausedJobs.filter((j) => j.status === 'failed').length;
  const waitingForQuota = pendingAndPausedJobs.filter((j) => j.status === 'paused').length;

  const todaySummary = {
    todayDate,
    todayDisplayLabel: formatReadableDateHeading(todayDate, tz),
    readyToDownload: collectionTotals.daily.produced,
    notDownloaded: collectionTotals.daily.notDownloaded,
    downloaded: collectionTotals.daily.downloaded,
    used: collectionTotals.daily.used,
    downloadedNotUsed: collectionTotals.daily.downloadedNotUsed,
    currentlyProducing,
    failedOrIncomplete,
    waitingForQuota,
    nextProductionDate: isFounder && limitsStatus ? limitsStatus.periods.daily.nextResetLocal : null,
  };

  // Filter videos according to selected mode + filters
  const filteredVideos = allEnriched.filter((v) => {
    const pDate = v.production_date;
    if (mode === 'today' && pDate !== todayDate) return false;
    if (mode === 'yesterday' && pDate !== yesterdayDate) return false;
    if (mode === 'last7' && pDate < last7Start) return false;
    if (mode === 'week' && pDate < boundaries.weekStartDate) return false;
    if (mode === 'month' && pDate < boundaries.monthStartDate) return false;
    if (mode === 'year' && pDate < boundaries.yearStartDate) return false;
    if (mode === 'date' && dateParam && pDate !== dateParam) return false;
    if (mode === 'range') {
      if (startDateParam && pDate < startDateParam) return false;
      if (endDateParam && pDate > endDateParam) return false;
    }

    if (downloadFilter === 'downloaded' && !v.alreadyDownloaded) return false;
    if (downloadFilter === 'not_downloaded' && v.alreadyDownloaded) return false;
    if (downloadFilter === 'needs_confirmation' && v.download_status !== 'needs_confirmation') {
      return false;
    }

    if (usedFilter === 'used' && !v.alreadyUsed) return false;
    if (usedFilter === 'not_used' && v.alreadyUsed) return false;

    if (formatFilter === 'long' && String(v.format || '') !== 'long') return false;
    if (formatFilter === 'short' && String(v.format || '') !== 'short') return false;

    if (channelFilter && String(v.channel_id || '') !== channelFilter) return false;
    if (search && !String(v.title || '').toLowerCase().includes(search)) return false;

    return true;
  });

  // Group filtered completed videos by Date -> Channel
  const groupedMap = new Map<
    string,
    {
      date: string;
      dateLabel: string;
      channels: Map<string, { channelId: string; channelName: string; videos: typeof filteredVideos }>;
    }
  >();

  for (const v of filteredVideos) {
    let dateBucket = groupedMap.get(v.production_date);
    if (!dateBucket) {
      dateBucket = {
        date: v.production_date,
        dateLabel: formatReadableDateHeading(v.production_date, tz),
        channels: new Map(),
      };
      groupedMap.set(v.production_date, dateBucket);
    }
    const chId = String(v.channel_id || '');
    const chName = String(v.channel_name || 'Channel');
    let chBucket = dateBucket.channels.get(chId);
    if (!chBucket) {
      chBucket = { channelId: chId, channelName: chName, videos: [] };
      dateBucket.channels.set(chId, chBucket);
    }
    chBucket.videos.push(v);
  }

  const groupedByDateAndChannel = Array.from(groupedMap.values())
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((d) => ({
      date: d.date,
      dateLabel: d.dateLabel,
      channels: Array.from(d.channels.values()),
    }));

  const availableDates = Array.from(availableDateSet).sort().reverse();

  res.json({
    timezone: tz,
    todayDate,
    yesterdayDate,
    todayDisplayLabel: todaySummary.todayDisplayLabel,
    todaySummary,
    collectionTotals,
    planUsage,
    limitsStatus,
    allocation: isFounder ? calculateIntelligentAllocation() : null,
    projects: isFounder ? getGoogleAiProjectsReport() : [],
    quotas: isFounder ? getAllProviderQuotasReport() : [],
    availableDates,
    videos: filteredVideos,
    groupedByDateAndChannel,
    pendingAndPausedJobs,
  });
});

apiRouter.post('/pickup/download-token', (req: Request, res: Response) => {
  if (!hasValidSessionOrPin(req)) {
    res.status(401).json({
      error: 'Authentication required to generate pickup package link.',
      code: 'SESSION_EXPIRED',
    });
    return;
  }
  const ctx = getSessionContext(req);
  const issued = issueDownloadToken('pickup', 'pickup', 180, ctx.workspaceId);
  res.json(issued);
});

apiRouter.post('/pickup/bulk-daily', async (req: Request, res: Response) => {
  const ctx = getSessionContext(req);
  if (!checkRateLimit(`daily-batch:${ctx.workspaceId}`, 5)) {
    res.status(429).json({ error: 'Daily varied batch already triggered moments ago. Check Processing queue below.' });
    return;
  }

  try {
    const {
      channelId,
      includeLong = true,
      includeShort = true,
      mixMode = 'more_shorts',
      focusTheme,
      assetMode = 'video',
      fillCapacity = true,
    } = (req.body || {}) as {
      channelId?: string;
      includeLong?: boolean;
      includeShort?: boolean;
      mixMode?: 'more_shorts' | 'balanced' | 'shorts_only' | 'long_only';
      focusTheme?: string;
      assetMode?: 'video' | 'audio_kit';
      fillCapacity?: boolean;
    };
    const resolvedAssetMode: 'video' | 'audio_kit' = assetMode === 'audio_kit' ? 'audio_kit' : 'video';
    const resolvedMixMode: 'more_shorts' | 'balanced' | 'shorts_only' | 'long_only' =
      mixMode === 'balanced' || mixMode === 'shorts_only' || mixMode === 'long_only'
        ? mixMode
        : 'more_shorts';

    const wantLong = resolvedMixMode === 'shorts_only' ? false : Boolean(includeLong);
    const wantShort = resolvedMixMode === 'long_only' ? false : Boolean(includeShort);

    const allChannels = db
      .prepare(
        `SELECT * FROM channels WHERE workspace_id = ? AND status = 'active' ORDER BY created_at DESC`
      )
      .all(ctx.workspaceId) as Array<ChannelRecord & { production_mode?: string }>;

    const chosenChannel = channelId
      ? allChannels.find((c) => c.id === channelId) ||
        (db.prepare('SELECT * FROM channels WHERE id = ? AND workspace_id = ?').get(channelId, ctx.workspaceId) as
          | (ChannelRecord & { production_mode?: string })
          | undefined)
      : allChannels[0];

    if (!chosenChannel) {
      res.status(404).json({ error: 'No active channel found in workspace. Activate or create a channel first.' });
      return;
    }

    // Determine permitted Long + Short counts today (scaling cleanly to remaining Google AI Studio quota/credits & safety limits)
    let allowedLong = 0;
    let allowedShort = 0;

    if (ctx.accountType === 'founder') {
      const alloc = calculateIntelligentAllocation();
      const totalCap = Math.max(0, fillCapacity ? alloc.limitRemainingTotalToday : Math.min(2, alloc.limitRemainingTotalToday));
      const ttsUnits = Math.max(0, alloc.apiSupportedShortToday);

      if (resolvedMixMode === 'more_shorts' && wantLong && wantShort) {
        allowedLong = Math.min(alloc.recommendedMix.longCount, alloc.allowedLongNow, totalCap);
        allowedShort = Math.min(
          alloc.recommendedMix.shortCount,
          alloc.allowedShortNow,
          Math.max(0, totalCap - allowedLong),
          Math.max(0, ttsUnits - allowedLong * 2)
        );
        // If totalCap <= 1 or TTS units didn't allow Long+Short, ensure at least Shorts or Long fits
        if (allowedLong === 0 && allowedShort === 0 && totalCap > 0) {
          if (alloc.allowedShortNow > 0) {
            allowedShort = Math.min(alloc.allowedShortNow, totalCap, ttsUnits);
          } else if (alloc.allowedLongNow > 0) {
            allowedLong = Math.min(alloc.allowedLongNow, totalCap);
          }
        }
      } else if (resolvedMixMode === 'balanced' && wantLong && wantShort) {
        const longShare = Math.min(alloc.allowedLongNow, Math.max(1, Math.floor(totalCap / 2)), Math.floor(ttsUnits / 2));
        allowedLong = longShare;
        allowedShort = Math.min(
          alloc.allowedShortNow,
          Math.max(0, totalCap - allowedLong),
          Math.max(0, ttsUnits - allowedLong * 2)
        );
      } else if (wantShort && !wantLong) {
        allowedLong = 0;
        allowedShort = Math.min(alloc.allowedShortNow, totalCap, ttsUnits);
      } else if (wantLong && !wantShort) {
        allowedLong = Math.min(alloc.allowedLongNow, totalCap, Math.floor(ttsUnits / 2) || alloc.allowedLongNow);
        allowedShort = 0;
      }
    } else {
      const planOverview = getWorkspaceSubscriptionAndUsage(ctx.workspaceId);
      const rem = planOverview.remaining.videosToday;
      if (rem <= 0) {
        res.status(429).json({
          error: `Daily plan video allowance (${planOverview.effectivePlan.daily_video_limit}) reached for today.`,
          code: 'PLAN_DAILY_VIDEO_LIMIT',
        });
        return;
      }
      const cap = fillCapacity ? rem : Math.min(2, rem);
      if (wantLong && wantShort) {
        if (resolvedMixMode === 'balanced') {
          allowedLong = Math.floor(cap / 2) || (cap >= 1 ? 1 : 0);
          allowedShort = Math.max(0, cap - allowedLong);
        } else {
          // more_shorts: 1 Long (if >= 2 slots left) + all remaining slots as Shorts
          allowedLong = cap >= 2 ? 1 : 0;
          allowedShort = Math.max(0, cap - allowedLong);
        }
      } else if (wantShort) {
        allowedShort = cap;
      } else if (wantLong) {
        allowedLong = cap;
      }
    }

    if (allowedLong === 0 && allowedShort === 0) {
      res.status(429).json({
        error: 'Today’s daily production allowance or Google AI capacity window is already full. Check Production Limits / Google AI Capacity.',
        code: 'PRODUCTION_LIMIT_REACHED',
      });
      return;
    }

    // Build interleaved slots (Short first for rapid turnaround, then Long, then remaining Shorts)
    const activeRotation = channelId || allChannels.length === 0 ? [chosenChannel] : allChannels;
    const rawShorts: Array<{ ch: ChannelRecord & { production_mode?: string }; format: 'short'; dur: number }> = [];
    const rawLongs: Array<{ ch: ChannelRecord & { production_mode?: string }; format: 'long'; dur: number }> = [];

    for (let i = 0; i < allowedShort; i++) {
      const ch = activeRotation[i % activeRotation.length];
      rawShorts.push({
        ch,
        format: 'short',
        dur: Math.min(55, Math.max(35, ch.short_duration_min || 45)),
      });
    }
    for (let i = 0; i < allowedLong; i++) {
      const ch = activeRotation[i % activeRotation.length];
      rawLongs.push({
        ch,
        format: 'long',
        dur: Math.min(480, Math.max(240, ch.long_duration_min || 300)),
      });
    }

    const slotsToFill: Array<{ ch: ChannelRecord & { production_mode?: string }; format: 'long' | 'short'; dur: number }> = [];
    let sIdx = 0;
    let lIdx = 0;
    while (sIdx < rawShorts.length || lIdx < rawLongs.length) {
      if (sIdx < rawShorts.length) slotsToFill.push(rawShorts[sIdx++]);
      if (lIdx < rawLongs.length) slotsToFill.push(rawLongs[lIdx++]);
      if (sIdx < rawShorts.length) slotsToFill.push(rawShorts[sIdx++]);
    }

    const priorTitles = Array.from(
      new Set(getWorkspaceExistingTitles(ctx.workspaceId).map((e) => e.title))
    );

    // Batched creative research grouped by (channelId, format) to keep Gemini LLM calls lean (1 call per format/channel)
    const topicQueueByKey = new Map<string, Array<{ id: string | null; title: string; calendarSlotId?: string }>>();
    const groupNeeds = new Map<string, { ch: ChannelRecord & { production_mode?: string }; format: 'long' | 'short'; count: number }>();
    for (const slot of slotsToFill) {
      const key = `${slot.ch.id}:${slot.format}`;
      const existing = groupNeeds.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        groupNeeds.set(key, { ch: slot.ch, format: slot.format, count: 1 });
      }
    }

    for (const [key, need] of groupNeeds.entries()) {
      const list: Array<{ id: string | null; title: string; calendarSlotId?: string }> = [];
      const isTechChannel = /tech|ai|software|cyber|gadget|digital/i.test(`${need.ch.niche} ${need.ch.description}`);
      const creativeFocus = focusTheme?.trim()
        ? focusTheme.trim()
        : isTechChannel
          ? 'Vary across breaking tech & AI news, real smartphones/gadgets/hardware, underrated apps & websites, cybersecurity alerts, and future tech breakthroughs — creative non-regular angles only'
          : `Vary across breaking developments, real tools/gadgets/examples, myth-busting investigations, and future trends in ${need.ch.niche}`;

      try {
        const researchedRaw = await researchTopicsForChannel(need.ch, priorTitles, {
          count: Math.min(12, need.count + 2),
          format: need.format,
          focusQuery: creativeFocus,
          creativeBias: true,
        });
        const researched = filterUniqueResearchedTopics(ctx.workspaceId, researchedRaw, priorTitles);

        for (let rIdx = 0; rIdx < researched.length && list.length < need.count; rIdx++) {
          const top = researched[rIdx];
          const tid = `top-${Date.now()}-${rIdx}-${Math.random().toString(36).slice(2, 6)}`;
          const overall = Math.round((top.relevance_score + top.originality_score + top.interest_score) / 3);
          const targetDur =
            need.format === 'short'
              ? Math.min(55, Math.max(35, top.target_duration_sec || need.ch.short_duration_min || 45))
              : Math.min(480, Math.max(240, top.target_duration_sec || need.ch.long_duration_min || 300));
          db.prepare(`
            INSERT INTO topics (
              id, workspace_id, channel_id, title, angle, format, category,
              relevance_score, originality_score, interest_score, overall_score,
              research_summary, references_json, target_duration_sec, status, monetisation_score, monetisation_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?, ?)
          `).run(
            tid,
            ctx.workspaceId,
            need.ch.id,
            top.title,
            top.angle,
            need.format,
            top.category,
            top.relevance_score,
            top.originality_score,
            top.interest_score,
            overall,
            top.research_summary,
            JSON.stringify(top.references || []),
            targetDur,
            top.monetisation_score ?? overall,
            JSON.stringify(top.monetisation || {})
          );
          priorTitles.push(top.title);
          list.push({ id: tid, title: top.title });
        }
      } catch {
        // Fall back smoothly to genuinely unused, non-duplicate topics & planned calendar slots below
      }

      if (list.length < need.count) {
        const remainingNeed = need.count - list.length;
        const unusedTopics = db
          .prepare(
            `SELECT id, title FROM topics
             WHERE channel_id = ? AND workspace_id = ? AND status IN ('idea','planned') AND format = ?
             ORDER BY COALESCE(monetisation_score, overall_score) DESC, overall_score DESC
             LIMIT ?`
          )
          .all(need.ch.id, ctx.workspaceId, need.format, remainingNeed + 25) as Array<{ id: string; title: string }>;

        for (const ut of unusedTopics) {
          if (list.length >= need.count) break;
          const dup = findDuplicateProductionMatch(ctx.workspaceId, ut.title, { topicId: ut.id });
          if (dup) {
            db.prepare(`UPDATE topics SET status = ? WHERE id = ?`).run(
              dup.existingJobActive ? 'in_production' : 'produced',
              ut.id
            );
            continue;
          }
          if (
            !list.some((x) => x.id === ut.id || x.title.toLowerCase() === ut.title.toLowerCase()) &&
            filterUniqueResearchedTopics(ctx.workspaceId, [{ title: ut.title }], list.map((l) => l.title)).length > 0
          ) {
            list.push(ut);
          }
        }
      }

      // If still short (e.g. Gemini in cooldown & ideas exhausted), pull unique non-repeating planned calendar slots
      if (list.length < need.count) {
        ensure365CalendarForWorkspace(ctx.workspaceId);
        const calCandidates = db
          .prepare(
            `SELECT id, topic_id, title FROM release_calendar
             WHERE workspace_id = ? AND channel_id = ? AND format = ? AND status = 'planned'
             ORDER BY day_number ASC LIMIT 40`
          )
          .all(ctx.workspaceId, need.ch.id, need.format) as Array<{
          id: string;
          topic_id: string | null;
          title: string;
        }>;
        for (const cal of calCandidates) {
          if (list.length >= need.count) break;
          if (findDuplicateProductionMatch(ctx.workspaceId, cal.title, { topicId: cal.topic_id })) continue;
          if (list.some((x) => x.title.toLowerCase() === cal.title.toLowerCase())) continue;
          list.push({ id: cal.topic_id, title: cal.title, calendarSlotId: cal.id });
        }
      }

      topicQueueByKey.set(key, list);
    }

    const batchId = `daily-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const queuedJobIds: string[] = [];
    const queuedTitles: string[] = [];
    const channelsUsed: string[] = [];
    const errors: string[] = [];
    let queuedLongCount = 0;
    let queuedShortCount = 0;

    for (let idx = 0; idx < slotsToFill.length; idx++) {
      const slot = slotsToFill[idx];
      const key = `${slot.ch.id}:${slot.format}`;
      const queueList = topicQueueByKey.get(key) || [];
      const chosenTopic = queueList.shift();
      if (!chosenTopic) {
        errors.push(`No remaining unique non-repeating ${slot.format} topics available right now.`);
        continue;
      }

      try {
        const jid = enqueueProductionJob({
          workspaceId: ctx.workspaceId,
          channelId: slot.ch.id,
          topicId: chosenTopic.id || null,
          batchId,
          editingOptions: {
            patternSeed: Math.floor(Date.now() / 1000) + idx * 17 + Math.floor(Math.random() * 13),
          },
          title: chosenTopic.title,
          format: slot.format,
          targetDurationSec: slot.dur,
          productionMode: slot.ch.production_mode || 'hybrid',
          assetMode: resolvedAssetMode,
          voiceName: slot.ch.voice_name,
          burnCaptions: true,
        });
        if (chosenTopic.calendarSlotId) {
          db.prepare(`UPDATE release_calendar SET status = 'queued', job_id = ? WHERE id = ?`).run(
            jid,
            chosenTopic.calendarSlotId
          );
        }
        queuedJobIds.push(jid);
        queuedTitles.push(chosenTopic.title);
        if (slot.format === 'long') queuedLongCount++;
        else queuedShortCount++;
        channelsUsed.push(
          `${slot.ch.name} (${slot.format}${resolvedAssetMode === 'audio_kit' ? ' audio kit' : ''})`
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(msg);
        if (err instanceof DuplicateVideoError) {
          continue;
        }
        if (err instanceof QuotaPausedError || err instanceof ProductionLimitExceededError) {
          break;
        }
      }
    }

    if (queuedJobIds.length === 0) {
      res.status(429).json({
        error: errors[0] || 'Could not queue today’s varied batch due to limit or AI capacity rules.',
      });
      return;
    }

    res.status(201).json({
      batchId,
      queuedCount: queuedJobIds.length,
      queuedLongCount,
      queuedShortCount,
      queuedJobIds,
      titles: queuedTitles,
      channelsUsed,
      message: `Queued ${queuedJobIds.length} creative non-repeating job(s) (${queuedLongCount} Long + ${queuedShortCount} Shorts) tailored to your remaining Google AI capacity. Watch Live Queue below; completed videos land in Ready to Download.`,
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

async function handlePickupArchiveDownload(req: Request, res: Response) {
  try {
    const dlToken =
      (typeof req.headers['x-download-token'] === 'string' && req.headers['x-download-token']) ||
      (typeof req.query.dl_token === 'string' ? req.query.dl_token : '');
    const tokenWid = dlToken ? verifySignedToken(dlToken, 'download')?.wid : undefined;
    const effectiveWid = tokenWid || getSessionContext(req).workspaceId;

    const limitsCfg = getProductionLimitsConfig();
    const tz = limitsCfg.timezone || 'Africa/Lagos';
    const boundaries = getCalendarBoundaries(new Date(), tz);
    const todayDate = boundaries.todayDate;
    const yesterdayDate = shiftDays(todayDate, -1);
    const last7Start = shiftDays(todayDate, -6);

    const source = req.method === 'POST' ? (req.body || {}) : req.query;
    const mode = String(source.mode || 'today');
    const packageKind: 'full' | 'audio_kits' =
      source.packageKind === 'audio_kits' ? 'audio_kits' : 'full';
    const dateParam = String(source.date || '');
    const startDateParam = String(source.startDate || '');
    const endDateParam = String(source.endDate || '');
    const onlyUndownloaded =
      source.onlyUndownloaded === true ||
      source.onlyUndownloaded === '1' ||
      source.onlyUndownloaded === 'true';
    const requestedIds: string[] = Array.isArray(source.videoIds)
      ? source.videoIds.map(String)
      : typeof source.videoIds === 'string' && source.videoIds.trim()
        ? source.videoIds.split(',').map((s: string) => s.trim())
        : [];

    const rawVideos = db
      .prepare(
        `SELECT v.*, COALESCE(c.name, 'Channel') as channel_name, COALESCE(c.niche, 'Education') as channel_niche
         FROM videos v LEFT JOIN channels c ON c.id = v.channel_id
         WHERE v.workspace_id = ?
         ORDER BY v.created_at DESC`
      )
      .all(effectiveWid) as Array<Record<string, unknown>>;

    const selected = rawVideos.filter((v) => {
      const pDate = getEffectiveProductionDate(
        { production_date: String(v.production_date || ''), created_at: String(v.created_at) },
        tz
      );
      if (requestedIds.length > 0) {
        return requestedIds.includes(String(v.id));
      }
      if (onlyUndownloaded) {
        const isDownloaded = Number(v.download_count || 0) > 0 || v.download_status === 'downloaded';
        if (isDownloaded) return false;
      }
      if (mode === 'today') return pDate === todayDate;
      if (mode === 'yesterday') return pDate === yesterdayDate;
      if (mode === 'last7') return pDate >= last7Start;
      if (mode === 'week') return pDate >= boundaries.weekStartDate;
      if (mode === 'month') return pDate >= boundaries.monthStartDate;
      if (mode === 'year') return pDate >= boundaries.yearStartDate;
      if (mode === 'date' && dateParam) return pDate === dateParam;
      if (mode === 'range') {
        if (startDateParam && pDate < startDateParam) return false;
        if (endDateParam && pDate > endDateParam) return false;
      }
      return true;
    });

    if (selected.length === 0) {
      res.status(404).json({
        error: 'No completed items found for the requested pickup selection.',
      });
      return;
    }

    // Materialize MP3 audio files before starting the streaming ZIP archive
    const mp3PathMap = new Map<string, string>();
    for (const v of selected) {
      const mp3Path = await ensureMasterMp3ForVideo(v);
      if (mp3Path) mp3PathMap.set(String(v.id), mp3Path);
    }

    const labelPart =
      mode === 'today'
        ? todayDate
        : mode === 'yesterday'
          ? yesterdayDate
          : mode === 'date' && dateParam
            ? dateParam
            : onlyUndownloaded
              ? `remaining-undownloaded-${todayDate}`
              : `collection-${todayDate}`;

    const zipFilename =
      packageKind === 'audio_kits'
        ? `Tubamintai-Bulk-Audios-Kits-${sanitizePathSegment(labelPart)}.zip`
        : `SimeonJr-YouTube-Factory-${sanitizePathSegment(labelPart)}.zip`;

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'X-Included-Video-Ids',
      selected.map((v) => String(v.id)).join(',')
    );
    res.setHeader('Content-Disposition', `attachment; filename="${zipFilename}"`);

    const archive = new ZipArchive({ zlib: { level: 5 } });
    archive.pipe(res);

    const guideBuckets = new Map<
      string,
      {
        dateStr: string;
        channelName: string;
        items: Array<{
          videoId: string;
          title: string;
          format: 'long' | 'short';
          durationSec: number;
          companion: UploadCompanion;
        }>;
      }
    >();

    for (let idx = 0; idx < selected.length; idx++) {
      const v = selected[idx];
      const pDate = getEffectiveProductionDate(
        { production_date: String(v.production_date || ''), created_at: String(v.created_at) },
        tz
      );
      const channelName = String(v.channel_name || 'Channel');
      const channelNiche = String(v.channel_niche || 'Education');
      const channelFolder = sanitizePathSegment(channelName);
      const rootPrefix =
        packageKind === 'audio_kits'
          ? `Tubamintai-Audio-YouTube-Kits/${pDate}/${channelFolder}`
          : `SimeonJr-YouTube-Factory/${pDate}/${channelFolder}`;
      const videoSlug = sanitizePathSegment(`${String(v.title)}_${String(v.id).slice(-6)}`);
      const mp3Path = mp3PathMap.get(String(v.id));

      const addFileIfExists = (filePath: unknown, targetPath: string) => {
        if (typeof filePath === 'string' && filePath && fs.existsSync(filePath)) {
          archive.file(filePath, { name: targetPath });
        }
      };

      if (packageKind === 'audio_kits') {
        const numPrefix = String(idx + 1).padStart(2, '0');
        addFileIfExists(mp3Path, `${rootPrefix}/01_Audios/${numPrefix}_${videoSlug}.mp3`);
        addFileIfExists(v.thumbnail_png_path, `${rootPrefix}/02_Thumbnails/${numPrefix}_${videoSlug}-thumbnail.png`);
        addFileIfExists(v.thumbnail_jpg_path, `${rootPrefix}/02_Thumbnails/${numPrefix}_${videoSlug}-thumbnail.jpg`);
        addFileIfExists(v.subtitle_srt_path, `${rootPrefix}/03_Subtitles/${numPrefix}_${videoSlug}.srt`);
        addFileIfExists(v.subtitle_vtt_path, `${rootPrefix}/03_Subtitles/${numPrefix}_${videoSlug}.vtt`);
        addFileIfExists(v.script_txt_path, `${rootPrefix}/04_Scripts_And_Descriptions/${numPrefix}_${videoSlug}-script.txt`);
        addFileIfExists(v.description_txt_path, `${rootPrefix}/04_Scripts_And_Descriptions/${numPrefix}_${videoSlug}-description.txt`);
        addFileIfExists(v.metadata_json_path, `${rootPrefix}/05_Metadata_And_Policy/${numPrefix}_${videoSlug}-metadata.json`);
        addFileIfExists(v.policy_report_txt_path, `${rootPrefix}/05_Metadata_And_Policy/${numPrefix}_${videoSlug}-policy-report.txt`);
      } else {
        addFileIfExists(v.mp4_path, `${rootPrefix}/Videos/${videoSlug}.mp4`);
        addFileIfExists(mp3Path, `${rootPrefix}/Audio/${videoSlug}.mp3`);
        addFileIfExists(v.thumbnail_png_path, `${rootPrefix}/Thumbnails/${videoSlug}-thumbnail.png`);
        addFileIfExists(v.thumbnail_jpg_path, `${rootPrefix}/Thumbnails/${videoSlug}-thumbnail.jpg`);
        addFileIfExists(v.subtitle_srt_path, `${rootPrefix}/Subtitles/${videoSlug}.srt`);
        addFileIfExists(v.subtitle_vtt_path, `${rootPrefix}/Subtitles/${videoSlug}.vtt`);
        addFileIfExists(v.script_txt_path, `${rootPrefix}/Scripts/${videoSlug}-script.txt`);
        addFileIfExists(v.description_txt_path, `${rootPrefix}/Descriptions/${videoSlug}-description.txt`);
        addFileIfExists(v.metadata_json_path, `${rootPrefix}/Metadata/${videoSlug}-metadata.json`);
        addFileIfExists(v.policy_report_txt_path, `${rootPrefix}/Policy-Reports/${videoSlug}-policy-report.txt`);
      }

      const companion = getVideoCompanion(v, channelName, channelNiche);
      const compPath =
        packageKind === 'audio_kits'
          ? `${rootPrefix}/05_Metadata_And_Policy/${videoSlug}-upload-companion.json`
          : `${rootPrefix}/Metadata/${videoSlug}-upload-companion.json`;
      archive.append(JSON.stringify(companion, null, 2), { name: compPath });

      const bucketKey = `${pDate}::${channelFolder}`;
      let bucket = guideBuckets.get(bucketKey);
      if (!bucket) {
        bucket = { dateStr: pDate, channelName, items: [] };
        guideBuckets.set(bucketKey, bucket);
      }
      bucket.items.push({
        videoId: String(v.id),
        title: String(v.title),
        format: v.format === 'short' ? 'short' : 'long',
        durationSec: Number(v.duration_sec || 0),
        companion,
      });
    }

    for (const [bucketKey, bucket] of guideBuckets.entries()) {
      const [pDate, channelFolder] = bucketKey.split('::');
      const checklistTxt = formatUploadChecklistText({
        dateLabel: formatReadableDateHeading(pDate, tz),
        channelName: bucket.channelName,
        items: bucket.items,
      });
      const guideName =
        packageKind === 'audio_kits'
          ? `Tubamintai-Audio-YouTube-Kits/${pDate}/${channelFolder}/Upload-Guide-Checklist.txt`
          : `SimeonJr-YouTube-Factory/${pDate}/${channelFolder}/Upload-Guide-Checklist.txt`;
      archive.append(checklistTxt, { name: guideName });
    }

    const scheduleCsvText = buildCalendar365Csv(effectiveWid);
    const csvEntryName =
      packageKind === 'audio_kits'
        ? `Tubamintai-Audio-YouTube-Kits/00_YOUTUBE_365_SCHEDULE.csv`
        : `SimeonJr-YouTube-Factory/00_YOUTUBE_365_SCHEDULE.csv`;
    archive.append(scheduleCsvText, { name: csvEntryName });

    if (packageKind === 'audio_kits') {
      archive.append(
        [
          'TUBAMINTAI — BULK AUDIO + FULL YOUTUBE UPLOAD KITS PACKAGE',
          `Generated: ${new Date().toISOString()} (${tz})`,
          `Included Audio Items: ${selected.length}`,
          '',
          'INCLUDED PER ITEM:',
          '- 01_Audios/*.mp3 : 192kbps copyright-free normalized neural narration MP3',
          '- 02_Thumbnails/*.png & .jpg : Clickable channel-branded thumbnails',
          '- 03_Subtitles/*.srt & .vtt : Synchronized caption files for YouTube Studio',
          '- 04_Scripts_And_Descriptions/*.txt : Full script + timestamps + SEO description + hashtags',
          '- 05_Metadata_And_Policy/* : Policy compliance audit + upload timing & metadata JSON',
          '- 00_YOUTUBE_365_SCHEDULE.csv : Complete 365-day channel schedule (Day 1..365 with exact WAT upload times)',
        ].join('\n'),
        { name: `Tubamintai-Audio-YouTube-Kits/00_MASTER_UPLOAD_GUIDE.txt` }
      );
    }

    await archive.finalize();
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to package pickup archive.' });
    }
  }
}

apiRouter.get('/pickup/download', (req: Request, res: Response, next) => {
  requirePrivateAssetAuth(
    req,
    res,
    () => {
      void handlePickupArchiveDownload(req, res);
    },
    { videoId: 'pickup', asset: 'pickup' }
  );
  void next;
});

apiRouter.post('/pickup/download', (req: Request, res: Response, next) => {
  requirePrivateAssetAuth(
    req,
    res,
    () => {
      void handlePickupArchiveDownload(req, res);
    },
    { videoId: 'pickup', asset: 'pickup' }
  );
  void next;
});

apiRouter.patch('/videos/:id/preserve', (req, res) => {
  const ctx = getSessionContext(req);
  const { preserved } = req.body as { preserved: boolean };
  db.prepare('UPDATE videos SET preserved = ? WHERE id = ? AND workspace_id = ?').run(
    preserved ? 1 : 0,
    req.params.id,
    ctx.workspaceId
  );
  res.json({ ok: true });
});

apiRouter.delete('/videos/:id', (req, res) => {
  const ctx = getSessionContext(req);
  const video = db.prepare('SELECT * FROM videos WHERE id = ? AND workspace_id = ?').get(req.params.id, ctx.workspaceId) as
    | {
        preserved: number;
        mp4_path: string;
        thumbnail_png_path: string;
        thumbnail_jpg_path: string;
        subtitle_srt_path: string;
        subtitle_vtt_path: string;
        script_txt_path: string;
        metadata_json_path: string;
        description_txt_path: string;
        package_zip_path: string;
        master_audio_path?: string;
      }
    | undefined;
  if (!video) {
    res.status(404).json({ error: 'Video not found in workspace.' });
    return;
  }
  for (const p of [
    video.mp4_path,
    video.master_audio_path || '',
    video.thumbnail_png_path,
    video.thumbnail_jpg_path,
    video.subtitle_srt_path,
    video.subtitle_vtt_path,
    video.script_txt_path,
    video.metadata_json_path,
    video.description_txt_path,
    video.package_zip_path,
  ]) {
    try {
      if (p && fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      // ignore
    }
  }
  db.prepare('DELETE FROM videos WHERE id = ? AND workspace_id = ?').run(req.params.id, ctx.workspaceId);
  res.json({ ok: true });
});

// Short-lived Signed Download Token Endpoints (prevents cross-origin cookie interstitials)
apiRouter.post('/videos/:id/download-token', (req: Request, res: Response) => {
  if (!hasValidSessionOrPin(req)) {
    res.status(401).json({
      error: 'Authentication required to generate download link.',
      code: 'SESSION_EXPIRED',
    });
    return;
  }
  const ctx = getSessionContext(req);
  const video = db.prepare('SELECT workspace_id FROM videos WHERE id = ?').get(req.params.id) as
    | { workspace_id: string }
    | undefined;
  if (!video) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  if (video.workspace_id !== ctx.workspaceId) {
    res.status(403).json({ error: 'Access denied: video belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
    return;
  }
  const { asset } = req.body as { asset?: string };
  const targetAsset = asset || 'mp4';
  const issued = issueDownloadToken(req.params.id, targetAsset, 180, ctx.workspaceId);
  res.json(issued);
});

apiRouter.post('/videos/batch-download-token', (req: Request, res: Response) => {
  if (!hasValidSessionOrPin(req)) {
    res.status(401).json({
      error: 'Authentication required for batch downloads.',
      code: 'SESSION_EXPIRED',
    });
    return;
  }
  const ctx = getSessionContext(req);
  const issued = issueDownloadToken('batch', 'batch', 180, ctx.workspaceId);
  res.json(issued);
});

// Recheck Pre-Download Policy Report for any existing video
apiRouter.post('/videos/:id/recheck-policy', (req: Request, res: Response) => {
  const ctx = getSessionContext(req);
  const video = db.prepare('SELECT * FROM videos WHERE id = ? AND workspace_id = ?').get(req.params.id, ctx.workspaceId) as
    | Record<string, string>
    | undefined;
  if (!video) {
    res.status(404).json({ error: 'Video not found in workspace.' });
    return;
  }
  const channel = db.prepare('SELECT * FROM channels WHERE id = ?').get(video.channel_id) as
    | ChannelRecord
    | undefined;
  if (!channel) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }
  const scriptText =
    video.script_txt_path && fs.existsSync(video.script_txt_path)
      ? fs.readFileSync(video.script_txt_path, 'utf8')
      : video.title;
  const descText =
    video.description_txt_path && fs.existsSync(video.description_txt_path)
      ? fs.readFileSync(video.description_txt_path, 'utf8')
      : '';
  const sceneCount = (
    db.prepare('SELECT COUNT(*) as c FROM job_scenes WHERE job_id = ?').get(video.job_id) as {
      c: number;
    }
  ).c;

  const report = runPolicyComplianceAudit({
    channelId: channel.id,
    channelName: channel.name,
    channelNiche: channel.niche,
    scriptId: video.script_id || null,
    title: video.title,
    format: video.format === 'short' ? 'short' : 'long',
    fullText: scriptText,
    description: descText,
    sceneCount: Math.max(1, sceneCount),
    providersUsed: (video.visual_provider || 'ffmpeg-motion-graphics')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    voiceName: video.voice_name || 'Charon',
  });

  const policyReportTxtPath = path.join(STORAGE_PATHS.packages, `${video.job_id}_policy_report.txt`);
  fs.writeFileSync(policyReportTxtPath, formatPolicyReportText(video.title, report), 'utf8');

  db.prepare(
    `UPDATE videos SET policy_status = ?, policy_report_json = ?, policy_report_txt_path = ? WHERE id = ?`
  ).run(report.status, JSON.stringify(report), policyReportTxtPath, video.id);

  res.json(db.prepare('SELECT * FROM videos WHERE id = ?').get(video.id));
});

apiRouter.post('/videos/:id/trim-edit', async (req: Request, res: Response) => {
  const ctx = getSessionContext(req);
  try {
    const { startSec, endSec, title } = (req.body || {}) as {
      startSec?: number;
      endSec?: number;
      title?: string;
    };
    const video = db
      .prepare('SELECT * FROM videos WHERE id = ? AND workspace_id = ?')
      .get(req.params.id, ctx.workspaceId) as Record<string, unknown> | undefined;
    if (!video || typeof video.mp4_path !== 'string' || !fs.existsSync(video.mp4_path)) {
      res.status(404).json({ error: 'Source video not found in workspace.' });
      return;
    }

    const sSec = Math.max(0, Number(startSec || 0));
    const origDur = Number(video.duration_sec || 30);
    const eSec = endSec !== undefined && Number(endSec) > sSec + 2 ? Math.min(origDur, Number(endSec)) : origDur;
    const clipDur = Math.max(2, eSec - sSec);
    const editJobId = `job-edit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const editVideoId = `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const editTitle = (title || `${String(video.title)} (Edited Cut)`).trim();
    const safeSlug = sanitizePathSegment(editTitle).toLowerCase().slice(0, 48);
    const outMp4 = path.join(STORAGE_PATHS.renders, `${editJobId}_${safeSlug || 'edited'}.mp4`);

    await runFfmpeg([
      '-y',
      '-ss',
      String(sSec),
      '-i',
      video.mp4_path,
      '-t',
      String(Number(clipDur.toFixed(2))),
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-movflags',
      '+faststart',
      outMp4,
    ]);

    const info = await getMediaInfo(outMp4);
    const productionDate = formatDateInTimezone(new Date(), 'UTC');
    db.prepare(`
      INSERT INTO production_jobs (
        id, workspace_id, channel_id, title, format, aspect_ratio, resolution, target_duration_sec,
        production_mode, voice_name, burn_captions, status, current_step, progress_pct, total_scenes, completed_scenes,
        estimated_cost_usd, actual_cost_usd, visual_provider_used, started_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'edited_cut', ?, 0, 'completed', 'completed', 100, 1, 1, 0, 0, 'ffmpeg-editor', datetime('now'), datetime('now'))
    `).run(
      editJobId,
      ctx.workspaceId,
      String(video.channel_id),
      editTitle,
      String(video.format || 'long'),
      String(video.aspect_ratio || '16:9'),
      `${info.width || 1920}x${info.height || 1080}`,
      Math.round(info.durationSec),
      String(video.voice_name || 'Charon')
    );

    db.prepare(`
      INSERT INTO videos (
        id, workspace_id, job_id, channel_id, title, format, aspect_ratio, resolution,
        duration_sec, file_size_bytes, mp4_path, thumbnail_png_path, thumbnail_jpg_path,
        subtitle_srt_path, subtitle_vtt_path, script_txt_path, metadata_json_path,
        description_txt_path, package_zip_path, visual_provider, voice_name,
        metadata_json, qc_passed, qc_report_json, policy_status, policy_report_json,
        policy_report_txt_path, production_date, companion_json,
        actual_cost_usd, production_month, preserved
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ffmpeg-editor', ?, ?, 1, '{}', 'passed', '{}', '', ?, ?, 0, ?, 1)
    `).run(
      editVideoId,
      ctx.workspaceId,
      editJobId,
      String(video.channel_id),
      editTitle,
      String(video.format || 'long'),
      String(video.aspect_ratio || '16:9'),
      `${info.width || 1920}x${info.height || 1080}`,
      info.durationSec,
      info.fileSizeBytes,
      outMp4,
      String(video.thumbnail_png_path || ''),
      String(video.thumbnail_jpg_path || ''),
      String(video.subtitle_srt_path || ''),
      String(video.subtitle_vtt_path || ''),
      String(video.script_txt_path || ''),
      String(video.metadata_json_path || ''),
      String(video.description_txt_path || ''),
      String(video.package_zip_path || ''),
      String(video.voice_name || 'Charon'),
      String(video.metadata_json || '{}'),
      productionDate,
      String(video.companion_json || '{}'),
      productionDate.slice(0, 7)
    );

    res.status(201).json(db.prepare('SELECT * FROM videos WHERE id = ?').get(editVideoId));
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Authenticated Private Stream & Download Endpoints (Strict workspace isolation)
apiRouter.get('/videos/:id/stream', (req: Request, res: Response, next) => {
  const video = db.prepare('SELECT mp4_path, workspace_id FROM videos WHERE id = ?').get(req.params.id) as
    | { mp4_path: string; workspace_id: string }
    | undefined;
  if (!video) {
    res.status(404).json({ error: 'Video file not found.' });
    return;
  }
  requirePrivateAssetAuth(req, res, () => {
    if (!fs.existsSync(video.mp4_path)) {
      res.status(404).json({ error: 'Video file not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(path.resolve(video.mp4_path));
  }, { allowMediaToken: true, videoId: req.params.id, asset: 'mp4', workspaceId: video.workspace_id });
  void next;
});

apiRouter.get('/videos/:id/thumbnail', (req: Request, res: Response, next) => {
  const ext = req.query.format === 'jpg' ? 'jpg' : 'png';
  const video = db
    .prepare('SELECT thumbnail_png_path, thumbnail_jpg_path, workspace_id FROM videos WHERE id = ?')
    .get(req.params.id) as
    | { thumbnail_png_path: string; thumbnail_jpg_path: string; workspace_id: string }
    | undefined;
  if (!video) {
    res.status(404).json({ error: 'Thumbnail not found.' });
    return;
  }
  requirePrivateAssetAuth(req, res, () => {
    const filePath = ext === 'jpg' ? video.thumbnail_jpg_path : video.thumbnail_png_path;
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Thumbnail not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(path.resolve(filePath));
  }, { allowMediaToken: true, videoId: req.params.id, workspaceId: video.workspace_id });
  void next;
});

apiRouter.get('/videos/:id/download/:asset', (req: Request, res: Response, next) => {
  const { id, asset } = req.params;
  const video = db.prepare('SELECT * FROM videos WHERE id = ?').get(id) as
    | Record<string, string>
    | undefined;
  if (!video) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  requirePrivateAssetAuth(req, res, () => {
    void (async () => {
      try {
        const safeName = (video.title || 'video')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 60);

        let masterMp3Path = video.master_audio_path || '';
        if (asset === 'audio' && (!masterMp3Path || !fs.existsSync(masterMp3Path))) {
          masterMp3Path = await ensureMasterMp3ForVideo(video);
        }

        // Lazily materialize policy_report.txt for legacy videos if needed
        let policyTxtPath = video.policy_report_txt_path;
        if (asset === 'policy-report' && (!policyTxtPath || !fs.existsSync(policyTxtPath))) {
          policyTxtPath = path.join(STORAGE_PATHS.packages, `${video.job_id}_policy_report.txt`);
          const rep = (() => {
            try {
              const parsed = JSON.parse(video.policy_report_json || '{}');
              if (parsed?.statusLabel) return parsed;
            } catch {
              // fallback
            }
            return runPolicyComplianceAudit({
              channelId: video.channel_id,
              channelName: 'Channel',
              channelNiche: 'AI & Business Technology',
              scriptId: video.script_id || null,
              title: video.title,
              format: video.format === 'short' ? 'short' : 'long',
              fullText: video.script_txt_path && fs.existsSync(video.script_txt_path) ? fs.readFileSync(video.script_txt_path, 'utf8') : video.title,
              description: video.description_txt_path && fs.existsSync(video.description_txt_path) ? fs.readFileSync(video.description_txt_path, 'utf8') : '',
              sceneCount: 4,
              providersUsed: [video.visual_provider || 'ffmpeg-motion-graphics'],
              voiceName: video.voice_name || 'Charon',
            });
          })();
          fs.writeFileSync(policyTxtPath, formatPolicyReportText(video.title, rep), 'utf8');
          db.prepare('UPDATE videos SET policy_report_txt_path = ?, policy_report_json = ? WHERE id = ?').run(
            policyTxtPath,
            JSON.stringify(rep),
            video.id
          );
        }

        const map: Record<string, { path: string; filename: string; contentType: string }> = {
          mp4: { path: video.mp4_path, filename: `${safeName}.mp4`, contentType: 'video/mp4' },
          audio: { path: masterMp3Path, filename: `${safeName}-audio.mp3`, contentType: 'audio/mpeg' },
          'thumbnail-png': { path: video.thumbnail_png_path, filename: `${safeName}-thumbnail.png`, contentType: 'image/png' },
          'thumbnail-jpg': { path: video.thumbnail_jpg_path, filename: `${safeName}-thumbnail.jpg`, contentType: 'image/jpeg' },
          subtitles: { path: video.subtitle_srt_path, filename: `${safeName}-subtitles.srt`, contentType: 'application/x-subrip' },
          vtt: { path: video.subtitle_vtt_path, filename: `${safeName}-subtitles.vtt`, contentType: 'text/vtt; charset=utf-8' },
          script: { path: video.script_txt_path, filename: `${safeName}-script.txt`, contentType: 'text/plain; charset=utf-8' },
          description: { path: video.description_txt_path, filename: `${safeName}-description.txt`, contentType: 'text/plain; charset=utf-8' },
          metadata: { path: video.metadata_json_path, filename: `${safeName}-metadata.json`, contentType: 'application/json; charset=utf-8' },
          'policy-report': { path: policyTxtPath, filename: `${safeName}-policy-report.txt`, contentType: 'text/plain; charset=utf-8' },
          zip: { path: video.package_zip_path, filename: `${safeName}-publishing-package.zip`, contentType: 'application/zip' },
        };

        const entry = map[asset];
        if (!entry || !entry.path || !fs.existsSync(entry.path)) {
          res.status(404).json({ error: `Asset ${asset} not available.` });
          return;
        }

        res.setHeader('Content-Type', entry.contentType);
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.download(path.resolve(entry.path), entry.filename);
      } catch (err) {
        if (!res.headersSent) {
          res.status(500).json({ error: err instanceof Error ? err.message : 'Download error.' });
        }
      }
    })();
  }, { videoId: id, asset, workspaceId: video.workspace_id });
  void next;
});

apiRouter.post('/videos/batch-download', (req: Request, res: Response, next) => {
  requirePrivateAssetAuth(req, res, () => {
    const dlToken =
      (typeof req.headers['x-download-token'] === 'string' && req.headers['x-download-token']) ||
      (typeof req.query.dl_token === 'string' ? req.query.dl_token : '');
    const effectiveWid =
      (dlToken ? verifySignedToken(dlToken, 'download')?.wid : undefined) ||
      getSessionContext(req).workspaceId;

    const { videoIds } = req.body as { videoIds: string[] };
    if (!Array.isArray(videoIds) || videoIds.length === 0) {
      res.status(400).json({ error: 'Select at least one video for batch download.' });
      return;
    }

    const placeholders = videoIds.map(() => '?').join(',');
    const videos = db
      .prepare(`SELECT id, title, package_zip_path, mp4_path FROM videos WHERE workspace_id = ? AND id IN (${placeholders})`)
      .all(effectiveWid, ...videoIds) as Array<{ id: string; title: string; package_zip_path: string; mp4_path: string }>;

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="simeonjr-factory-batch-${Date.now()}.zip"`);

    const archive = new ZipArchive({ zlib: { level: 5 } });
    archive.pipe(res);
    for (const v of videos) {
      const slug = v.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 48);
      if (v.package_zip_path && fs.existsSync(v.package_zip_path)) {
        archive.file(v.package_zip_path, { name: `${slug}_${v.id}.zip` });
      } else if (v.mp4_path && fs.existsSync(v.mp4_path)) {
        archive.file(v.mp4_path, { name: `${slug}_${v.id}.mp4` });
      }
    }
    archive.finalize();
  }, { videoId: 'batch', asset: 'batch' });
  void next;
});

// COST MANAGEMENT (Workspace-scoped for customers; full studio telemetry for Founder)
apiRouter.get('/costs', (req, res) => {
  const ctx = getSessionContext(req);
  const isFounder = ctx.accountType === 'founder';

  const logs = isFounder
    ? db
        .prepare(
          `SELECT l.*, c.name as channel_name FROM cost_logs l LEFT JOIN channels c ON c.id = l.channel_id ORDER BY l.created_at DESC LIMIT 100`
        )
        .all()
    : db
        .prepare(
          `SELECT l.*, c.name as channel_name FROM cost_logs l INNER JOIN channels c ON c.id = l.channel_id WHERE c.workspace_id = ? ORDER BY l.created_at DESC LIMIT 100`
        )
        .all(ctx.workspaceId);

  const byChannel = isFounder
    ? db
        .prepare(
          `SELECT COALESCE(c.name, 'Studio Global') as channel_name, SUM(l.cost_usd) as total_usd, COUNT(l.id) as operations FROM cost_logs l LEFT JOIN channels c ON c.id = l.channel_id GROUP BY l.channel_id`
        )
        .all()
    : db
        .prepare(
          `SELECT c.name as channel_name, SUM(l.cost_usd) as total_usd, COUNT(l.id) as operations FROM cost_logs l INNER JOIN channels c ON c.id = l.channel_id WHERE c.workspace_id = ? GROUP BY l.channel_id`
        )
        .all(ctx.workspaceId);

  const byProvider = isFounder
    ? db
        .prepare(
          `SELECT provider, model, SUM(cost_usd) as total_usd, COUNT(id) as operations FROM cost_logs GROUP BY provider, model`
        )
        .all()
    : db
        .prepare(
          `SELECT l.provider, l.model, SUM(l.cost_usd) as total_usd, COUNT(l.id) as operations FROM cost_logs l INNER JOIN channels c ON c.id = l.channel_id WHERE c.workspace_id = ? GROUP BY l.provider, l.model`
        )
        .all(ctx.workspaceId);

  const dailyUsd = isFounder
    ? (
        db
          .prepare(
            `SELECT COALESCE(SUM(cost_usd), 0) as total FROM cost_logs WHERE date(created_at) = date('now')`
          )
          .get() as { total: number }
      ).total
    : (
        db
          .prepare(
            `SELECT COALESCE(SUM(l.cost_usd), 0) as total FROM cost_logs l INNER JOIN channels c ON c.id = l.channel_id WHERE c.workspace_id = ? AND date(l.created_at) = date('now')`
          )
          .get(ctx.workspaceId) as { total: number }
      ).total;

  const weeklyUsd = isFounder
    ? (
        db
          .prepare(
            `SELECT COALESCE(SUM(cost_usd), 0) as total FROM cost_logs WHERE created_at >= datetime('now', '-7 days')`
          )
          .get() as { total: number }
      ).total
    : (
        db
          .prepare(
            `SELECT COALESCE(SUM(l.cost_usd), 0) as total FROM cost_logs l INNER JOIN channels c ON c.id = l.channel_id WHERE c.workspace_id = ? AND l.created_at >= datetime('now', '-7 days')`
          )
          .get(ctx.workspaceId) as { total: number }
      ).total;

  const monthlyUsd = isFounder
    ? getMonthlySpendUsd()
    : (
        db
          .prepare(
            `SELECT COALESCE(SUM(l.cost_usd), 0) as total FROM cost_logs l INNER JOIN channels c ON c.id = l.channel_id WHERE c.workspace_id = ? AND strftime('%Y-%m', l.created_at) = strftime('%Y-%m', 'now')`
          )
          .get(ctx.workspaceId) as { total: number }
      ).total;
  const monthlyBudgetUsd = getSetting<number>('monthly_budget_usd', 50);

  res.json({
    summary: {
      dailyUsd: Number(dailyUsd.toFixed(4)),
      weeklyUsd: Number(weeklyUsd.toFixed(4)),
      monthlyUsd: Number(monthlyUsd.toFixed(4)),
      monthlyBudgetUsd,
    },
    byChannel,
    byProvider,
    logs,
  });
});

// API CONFIGURATIONS (FOUNDER ONLY)
apiRouter.get('/api-configs', (req, res) => {
  if (!requireFounder(req, res)) return;
  const rows = db.prepare('SELECT * FROM api_configs ORDER BY category ASC, priority ASC').all();
  res.json(rows);
});

apiRouter.patch('/api-configs/:id', (req, res) => {
  if (!requireFounder(req, res)) return;
  const { enabled, priority, model_name } = req.body as {
    enabled?: boolean;
    priority?: number;
    model_name?: string;
  };
  const updates: string[] = [];
  const params: unknown[] = [];
  if (enabled !== undefined) {
    updates.push('enabled = ?');
    params.push(enabled ? 1 : 0);
  }
  if (priority !== undefined) {
    updates.push('priority = ?');
    params.push(Number(priority));
  }
  if (model_name !== undefined) {
    updates.push('model_name = ?');
    params.push(model_name);
  }
  if (updates.length > 0) {
    updates.push(`updated_at = datetime('now')`);
    db.prepare(`UPDATE api_configs SET ${updates.join(', ')} WHERE id = ?`).run(
      ...params,
      req.params.id
    );
  }
  res.json(db.prepare('SELECT * FROM api_configs WHERE id = ?').get(req.params.id));
});

// SYSTEM SETTINGS & DATABASE BACKUP (FOUNDER ONLY)
apiRouter.get('/settings', (req, res) => {
  if (!requireFounder(req, res)) return;
  const rows = db.prepare('SELECT key, value_json FROM system_settings').all() as Array<{
    key: string;
    value_json: string;
  }>;
  const result: Record<string, unknown> = {};
  for (const r of rows) {
    if (r.key === 'download_signing_secret') continue;
    try {
      result[r.key] = JSON.parse(r.value_json);
    } catch {
      result[r.key] = r.value_json;
    }
  }
  res.json(result);
});

apiRouter.put('/settings', (req, res) => {
  if (!requireFounder(req, res)) return;
  const body = req.body as Record<string, unknown>;
  for (const [k, v] of Object.entries(body)) {
    if (k === 'download_signing_secret') continue;
    setSetting(k, v);
  }
  res.json({ ok: true });
});

// DAILY AUTOPILOT TRIGGER
apiRouter.post('/autopilot/run', async (req, res) => {
  if (!requireFounder(req, res)) return;
  try {
    const result = await runDailyAutopilotAll({ forceToday: true });
    res.json(result);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POLICY COMPLIANCE REFERENCES (DYNAMICALLY UPDATABLE WITHOUT REBUILD)
apiRouter.get('/policy-references', (_req, res) => {
  res.json(db.prepare('SELECT * FROM policy_references ORDER BY id ASC').all());
});

apiRouter.post('/policy-references', (req, res) => {
  if (!requireFounder(req, res)) return;
  const { title, url, category, summary, checked_date } = req.body as {
    title: string;
    url: string;
    category?: string;
    summary?: string;
    checked_date?: string;
  };
  if (!title || !url) {
    res.status(400).json({ error: 'title and url are required.' });
    return;
  }
  const id = `pol-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  db.prepare(
    `INSERT INTO policy_references (id, title, url, category, summary, checked_date) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    title,
    url,
    category || 'Platform Policy',
    summary || '',
    checked_date || new Date().toISOString().slice(0, 10)
  );
  res.status(201).json(db.prepare('SELECT * FROM policy_references WHERE id = ?').get(id));
});

apiRouter.patch('/policy-references/:id', (req, res) => {
  if (!requireFounder(req, res)) return;
  const { title, url, category, summary, checked_date } = req.body as Record<string, string>;
  const updates: string[] = [];
  const params: unknown[] = [];
  for (const [k, v] of Object.entries({ title, url, category, summary, checked_date })) {
    if (v !== undefined) {
      updates.push(`${k} = ?`);
      params.push(v);
    }
  }
  if (updates.length > 0) {
    updates.push(`updated_at = datetime('now')`);
    db.prepare(`UPDATE policy_references SET ${updates.join(', ')} WHERE id = ?`).run(
      ...params,
      req.params.id
    );
  }
  res.json(db.prepare('SELECT * FROM policy_references WHERE id = ?').get(req.params.id));
});

apiRouter.get('/system/backup-db', (req, res, next) => {
  requirePrivateAssetAuth(req, res, () => {
    const ctx = getSessionContext(req);
    if (ctx.accountType !== 'founder') {
      res.status(403).json({
        error: 'Founder privileges required to download database backup.',
        code: 'FOUNDER_ONLY',
      });
      return;
    }
    if (!fs.existsSync(DB_PATH)) {
      res.status(404).json({ error: 'Database file not found.' });
      return;
    }
    res.download(DB_PATH, `simeonjr-factory-backup-${new Date().toISOString().slice(0, 10)}.db`);
  }, { workspaceId: 'ws-founder' });
  void next;
});

// =========================================================================
// FOUNDER & COMMERCIAL CUSTOMER WORKSPACES, PLANS, BILLING, ADMIN & SUPPORT
// =========================================================================
apiRouter.post('/auth/register-customer', (req, res) => {
  const ipKey = req.ip || 'global';
  if (!checkRateLimit(`reg:${ipKey}`, 10)) {
    res.status(429).json({ error: 'Too many signup attempts. Please wait a minute and try again.' });
    return;
  }

  const {
    workspaceName,
    fullName,
    email,
    password,
    acceptTerms,
    defaultNiche,
    nicheStyle,
    language,
    timezone,
    region,
  } = (req.body || {}) as {
    workspaceName?: string;
    fullName?: string;
    email?: string;
    password?: string;
    planId?: string;
    acceptTerms?: boolean;
    defaultNiche?: string;
    nicheStyle?: string;
    language?: string;
    timezone?: string;
    region?: string;
  };
  if (!workspaceName?.trim() || !email?.trim() || !password || password.length < 6) {
    res.status(400).json({ error: 'Workspace name, valid email, and password (min 6 chars) are required.' });
    return;
  }
  if (!acceptTerms) {
    res.status(400).json({ error: 'You must accept the Terms of Service, Privacy Policy, and Refund Policy.' });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
  if (existingUser) {
    res.status(409).json({ error: 'An account with that email already exists.' });
    return;
  }

  // Every commercial customer ALWAYS begins on Free Creator ('free') until paid transfer is manually verified
  const freePlan = getPlanById('free') || getPublicPlans()[0];
  const assignedPlanId = 'free';
  const retentionDays = freePlan?.retention_days || 30;
  const quotaBytes = freePlan?.storage_quota_bytes || 2 * 1024 ** 3;
  const chosenNiche = (defaultNiche || 'AI & Business Technology').trim();
  const chosenStyle = (nicheStyle || 'documentary').trim();
  const chosenLang = (language || 'English').trim();
  const chosenTz = (timezone || 'UTC').trim();
  const chosenRegion = (region || 'Global').trim();

  const wid = `ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const uid = `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const slug = `${sanitizePathSegment(workspaceName)}-${wid.slice(-4)}`;
  const chId = `ch-${wid.slice(-6)}-${Math.random().toString(36).slice(2, 5)}`;

  db.transaction(() => {
    db.prepare(`
      INSERT INTO workspaces (
        id, name, slug, account_type, plan_id, retention_days, storage_quota_bytes,
        is_active, default_niche, preferred_language, timezone, region
      ) VALUES (?, ?, ?, 'customer', ?, ?, ?, 1, ?, ?, ?, ?)
    `).run(
      wid,
      workspaceName.trim(),
      slug,
      assignedPlanId,
      retentionDays,
      quotaBytes,
      chosenNiche,
      chosenLang,
      chosenTz,
      chosenRegion
    );

    db.prepare(`
      INSERT INTO users (
        id, workspace_id, email, full_name, role, password_hash,
        onboarding_completed, accepted_terms_at, email_verified, preferred_language, timezone
      ) VALUES (?, ?, ?, ?, 'customer', ?, 1, datetime('now'), 0, ?, ?)
    `).run(
      uid,
      wid,
      normalizedEmail,
      (fullName || workspaceName).trim(),
      hashPassword(password),
      chosenLang,
      chosenTz
    );

    db.prepare(`
      INSERT INTO workspace_subscriptions (id, workspace_id, plan_id, status)
      VALUES (?, ?, 'free', 'active')
    `).run(`sub-${wid}`, wid);

    db.prepare(`
      INSERT INTO channels (
        id, workspace_id, name, slug, niche, niche_style, region, description, target_audience, language,
        logo_url, banner_url, primary_color, secondary_color, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '/src/assets/images/tech_explained_logo_1795084875409.jpg', '/src/assets/images/factory_studio_backdrop_1795084876231.jpg', '#795BFA', '#3985FF', 'active')
    `).run(
      chId,
      wid,
      `${workspaceName.trim()} Channel`,
      `ch-${slug}`,
      chosenNiche,
      chosenStyle,
      chosenRegion,
      `Isolated TUBAMINTAI production channel for ${chosenNiche}.`,
      `Global ${chosenLang}-speaking audience in ${chosenRegion}`,
      chosenLang
    );
  }).immediate();

  const verif = issueEmailVerificationCode(uid, normalizedEmail);
  const session = issueSessionToken(7200, { wid, uid, role: 'customer' });
  const media = issueMediaToken(3600, wid);

  res.status(201).json({
    sessionToken: session.token,
    mediaToken: media.token,
    expiresAt: session.expiresAt,
    workspace: db.prepare('SELECT * FROM workspaces WHERE id = ?').get(wid),
    user: {
      id: uid,
      email: normalizedEmail,
      full_name: (fullName || workspaceName).trim(),
      role: 'customer',
      email_verified: 0,
      preferred_language: chosenLang,
      timezone: chosenTz,
    },
    verificationRequired: true,
    verificationCodePreview: verif.code,
  });
});

apiRouter.post('/auth/login-customer', (req, res) => {
  const ipKey = req.ip || 'global';
  if (!checkRateLimit(`login:${ipKey}`, 20)) {
    res.status(429).json({ error: 'Too many sign-in attempts. Please wait a minute and try again.' });
    return;
  }

  const { email, password } = (req.body || {}) as { email?: string; password?: string };
  if (!email?.trim() || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }
  const user = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(email.trim().toLowerCase()) as
    | {
        id: string;
        workspace_id: string;
        email: string;
        full_name: string;
        role: 'founder' | 'admin' | 'customer';
        password_hash: string;
        email_verified?: number;
        is_suspended?: number;
        preferred_language?: string;
        timezone?: string;
      }
    | undefined;
  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const ws = db.prepare('SELECT * FROM workspaces WHERE id = ?').get(user.workspace_id) as
    | { id: string; is_suspended?: number; is_active?: number }
    | undefined;

  if (user.is_suspended === 1 || ws?.is_suspended === 1 || ws?.is_active === 0) {
    res.status(403).json({
      error: 'This account or workspace has been suspended. Please contact support.',
      code: 'ACCOUNT_SUSPENDED',
    });
    return;
  }

  const session = issueSessionToken(7200, { wid: user.workspace_id, uid: user.id, role: user.role });
  const media = issueMediaToken(3600, user.workspace_id);
  res.json({
    sessionToken: session.token,
    mediaToken: media.token,
    expiresAt: session.expiresAt,
    workspace: ws,
    user: {
      id: user.id,
      email: user.email,
      full_name: user.full_name,
      role: user.role,
      email_verified: user.email_verified ?? 0,
      preferred_language: user.preferred_language || 'English',
      timezone: user.timezone || 'UTC',
    },
  });
});

apiRouter.post('/auth/logout-customer', (_req, res) => {
  res.json({ ok: true, signedOut: true });
});

apiRouter.post('/auth/verify-email', (req, res) => {
  const ctx = getSessionContext(req);
  const { code } = (req.body || {}) as { code?: string };
  if (!code?.trim()) {
    res.status(400).json({ error: 'Verification code is required.' });
    return;
  }
  const result = verifyEmailCode(ctx.userId, code);
  if (!result.verified) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ verified: true });
});

apiRouter.post('/auth/resend-verification', (req, res) => {
  const ctx = getSessionContext(req);
  const user = db.prepare('SELECT id, email FROM users WHERE id = ?').get(ctx.userId) as
    | { id: string; email: string }
    | undefined;
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const verif = issueEmailVerificationCode(user.id, user.email);
  res.json({ ok: true, expiresAt: verif.expiresAt, verificationCodePreview: verif.code });
});

// GDPR DATA EXPORT & ACCOUNT DELETION
apiRouter.get('/account/export', (req, res) => {
  const ctx = getSessionContext(req);
  const user = db
    .prepare(
      `SELECT id, workspace_id, email, full_name, role, email_verified, preferred_language, timezone, created_at
       FROM users WHERE id = ?`
    )
    .get(ctx.userId);
  const workspace = db.prepare(`SELECT * FROM workspaces WHERE id = ?`).get(ctx.workspaceId);
  const channels = db.prepare(`SELECT * FROM channels WHERE workspace_id = ?`).all(ctx.workspaceId);
  const topics = db.prepare(`SELECT * FROM topics WHERE workspace_id = ?`).all(ctx.workspaceId);
  const scripts = db.prepare(`SELECT * FROM scripts WHERE workspace_id = ?`).all(ctx.workspaceId);
  const videos = db.prepare(`SELECT id, title, format, duration_sec, production_date, created_at FROM videos WHERE workspace_id = ?`).all(ctx.workspaceId);
  const payments = db
    .prepare(`SELECT id, plan_id, transaction_reference, amount, currency, status, created_at, reviewed_at FROM payment_requests WHERE workspace_id = ?`)
    .all(ctx.workspaceId);

  res.setHeader('Content-Disposition', `attachment; filename="tubamintai-account-export-${ctx.workspaceId}.json"`);
  res.json({ exportedAt: new Date().toISOString(), user, workspace, channels, topics, scripts, videos, payments });
});

apiRouter.delete('/account', (req, res) => {
  const ctx = getSessionContext(req);
  if (ctx.accountType === 'founder' || ctx.workspaceId === 'ws-founder') {
    res.status(403).json({ error: 'Founder studio workspace cannot be deleted via self-service.' });
    return;
  }
  const { password } = (req.body || {}) as { password?: string };
  const user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(ctx.userId) as
    | { id: string; password_hash: string }
    | undefined;
  if (!user || !password || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: 'Valid password confirmation is required to delete your account.' });
    return;
  }

  // Cleanup stored files for this customer workspace cleanly
  const vids = db.prepare(`SELECT mp4_path, thumbnail_png_path, thumbnail_jpg_path, package_zip_path FROM videos WHERE workspace_id = ?`).all(ctx.workspaceId) as Array<Record<string, string>>;
  for (const v of vids) {
    for (const p of Object.values(v)) {
      try {
        if (p && fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }
  }
  const assets = db.prepare(`SELECT file_path FROM media_assets WHERE workspace_id = ?`).all(ctx.workspaceId) as Array<{ file_path: string }>;
  for (const a of assets) {
    try {
      if (a.file_path && fs.existsSync(a.file_path)) fs.unlinkSync(a.file_path);
    } catch {
      // ignore
    }
  }

  db.prepare(`DELETE FROM workspaces WHERE id = ?`).run(ctx.workspaceId);
  res.json({ ok: true, deletedWorkspaceId: ctx.workspaceId });
});

// BILLING, SUBSCRIPTIONS & BANK TRANSFER CHECKOUT
apiRouter.get('/billing/overview', (req, res) => {
  const ctx = getSessionContext(req);
  const usageOverview = getWorkspaceSubscriptionAndUsage(ctx.workspaceId);
  const plans = getPublicPlans();
  const bankConfig = getBankTransferConfig(true);
  const payments = db
    .prepare(
      `SELECT pr.*, sp.name as plan_name
       FROM payment_requests pr
       LEFT JOIN subscription_plans sp ON sp.id = pr.plan_id
       WHERE pr.workspace_id = ?
       ORDER BY pr.created_at DESC
       LIMIT 30`
    )
    .all(ctx.workspaceId);
  const refunds = db
    .prepare(`SELECT * FROM refund_records WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 20`)
    .all(ctx.workspaceId);

  res.json({
    usageOverview,
    plans,
    bankConfig,
    payments,
    refunds,
  });
});

apiRouter.post('/billing/checkout-intent', (req, res) => {
  const ctx = getSessionContext(req);
  if (!checkRateLimit(`checkout:${ctx.workspaceId}`, 12)) {
    res.status(429).json({ error: 'Too many checkout attempts. Please wait a minute.' });
    return;
  }
  try {
    const { planId } = (req.body || {}) as { planId?: string };
    if (!planId) {
      res.status(400).json({ error: 'planId is required.' });
      return;
    }
    const intent = createCheckoutIntent({
      workspaceId: ctx.workspaceId,
      userId: ctx.userId,
      planId,
    });
    res.status(201).json({
      ...intent.paymentRequest,
      plan: intent.plan,
      bankConfig: intent.bankConfig,
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/billing/submit-payment', proofUpload.single('proof'), (req, res) => {
  const ctx = getSessionContext(req);
  const file = req.file;
  try {
    const body = (req.body || {}) as {
      paymentId?: string;
      bankReference?: string;
      customerNote?: string;
    };
    if (!body.paymentId || !body.bankReference) {
      if (file && fs.existsSync(file.path)) fs.unlinkSync(file.path);
      res.status(400).json({ error: 'paymentId and bankReference are required.' });
      return;
    }
    let finalProofPath = '';
    if (file) {
      const ext = path.extname(file.originalname || '') || '.png';
      finalProofPath = `${file.path}${ext.toLowerCase()}`;
      fs.renameSync(file.path, finalProofPath);
    }
    const updated = submitPaymentTransfer({
      workspaceId: ctx.workspaceId,
      userId: ctx.userId,
      paymentId: body.paymentId,
      submittedBankRef: body.bankReference,
      proofFilePath: finalProofPath,
      proofMimeType: file?.mimetype || '',
      customerNote: body.customerNote,
    });
    res.json(updated);
  } catch (err: unknown) {
    if (file && fs.existsSync(file.path)) {
      try {
        fs.unlinkSync(file.path);
      } catch {
        // ignore
      }
    }
    const msg = err instanceof Error ? err.message : String(err);
    const status = msg.includes('already been submitted') ? 409 : 400;
    res.status(status).json({ error: msg });
  }
});

apiRouter.get('/billing/proof/:paymentId', (req, res, next) => {
  const row = db
    .prepare(`SELECT workspace_id, proof_file_path, proof_mime_type FROM payment_requests WHERE id = ?`)
    .get(req.params.paymentId) as
    | { workspace_id: string; proof_file_path: string; proof_mime_type: string }
    | undefined;
  if (!row || !row.proof_file_path || !fs.existsSync(row.proof_file_path)) {
    res.status(404).json({ error: 'Payment proof file not found.' });
    return;
  }
  requirePrivateAssetAuth(
    req,
    res,
    () => {
      const ctx = getSessionContext(req);
      if (ctx.accountType !== 'founder' && ctx.workspaceId !== row.workspace_id) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }
      res.setHeader('Content-Type', row.proof_mime_type || 'application/octet-stream');
      res.sendFile(path.resolve(row.proof_file_path));
    },
    { allowMediaToken: true }
  );
  void next;
});

// =========================================================================
// FOUNDER SAAS ADMIN CONTROL PLANE (STRICTLY FOUNDER ONLY)
// =========================================================================
apiRouter.get('/admin/overview', (req, res) => {
  if (!requireFounder(req, res)) return;
  res.json(getAdminDashboardSummary());
});

apiRouter.put('/admin/bank-config', (req, res) => {
  if (!requireFounder(req, res)) return;
  try {
    const updated = updateBankTransferConfig((req.body || {}) as Record<string, unknown>);
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/admin/packages', (req, res) => {
  if (!requireFounder(req, res)) return;
  try {
    const created = createSubscriptionPlan(req.body);
    res.status(201).json(created);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.patch('/admin/packages/:id', (req, res) => {
  if (!requireFounder(req, res)) return;
  try {
    const updated = updateSubscriptionPlan(req.params.id, req.body);
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/admin/payments', (req, res) => {
  if (!requireFounder(req, res)) return;
  res.json(getAdminDashboardSummary().paymentQueue);
});

apiRouter.post('/admin/payments/:id/approve', (req, res) => {
  if (!requireFounder(req, res)) return;
  try {
    const { reviewerNote } = (req.body || {}) as { reviewerNote?: string };
    const updated = approvePaymentRequest({
      paymentId: req.params.id,
      reviewerNote,
      actor: 'Founder',
    });
    res.json(updated);
  } catch (err: unknown) {
    res.status(409).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/admin/payments/:id/reject', (req, res) => {
  if (!requireFounder(req, res)) return;
  try {
    const { reviewerNote } = (req.body || {}) as { reviewerNote?: string };
    const updated = rejectPaymentRequest({
      paymentId: req.params.id,
      reviewerNote: reviewerNote || '',
      actor: 'Founder',
    });
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/admin/payments/:id/refund', (req, res) => {
  if (!requireFounder(req, res)) return;
  try {
    const { amount, reason, reference } = (req.body || {}) as {
      amount?: number;
      reason?: string;
      reference?: string;
    };
    const record = recordRefund({
      paymentId: req.params.id,
      amount,
      reason: reason || '',
      reference,
      actor: 'Founder',
    });
    res.status(201).json(record);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.patch('/admin/workspaces/:id/control', (req, res) => {
  if (!requireFounder(req, res)) return;
  const { id } = req.params;
  if (id === 'ws-founder') {
    res.status(403).json({ error: 'Cannot modify suspension state of Founder workspace.' });
    return;
  }
  const target = db.prepare(`SELECT * FROM workspaces WHERE id = ?`).get(id) as
    | { id: string; plan_id: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Workspace not found.' });
    return;
  }
  const { suspended, planId, durationDays } = (req.body || {}) as {
    suspended?: boolean;
    planId?: string;
    durationDays?: number;
  };
  if (suspended !== undefined) {
    const flag = suspended ? 1 : 0;
    db.prepare(`UPDATE workspaces SET is_suspended = ?, updated_at = datetime('now') WHERE id = ?`).run(flag, id);
    db.prepare(`UPDATE users SET is_suspended = ? WHERE workspace_id = ?`).run(flag, id);
  }
  if (planId) {
    const plan = getPlanById(planId);
    if (!plan) {
      res.status(400).json({ error: 'Plan not found.' });
      return;
    }
    const now = new Date();
    const days = Math.max(1, Number(durationDays || plan.duration_days || 30));
    const expIso = plan.id === 'free' ? null : new Date(now.getTime() + days * 86400 * 1000).toISOString();
    const graceIso = expIso ? new Date(Date.parse(expIso) + 3 * 86400 * 1000).toISOString() : null;
    db.prepare(
      `UPDATE workspaces SET plan_id = ?, storage_quota_bytes = ?, retention_days = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(plan.id, plan.storage_quota_bytes, plan.retention_days, id);
    db.prepare(`
      INSERT INTO workspace_subscriptions (id, workspace_id, plan_id, status, started_at, expires_at, grace_until, updated_at)
      VALUES (?, ?, ?, 'active', ?, ?, ?, datetime('now'))
      ON CONFLICT(workspace_id) DO UPDATE SET
        plan_id = excluded.plan_id,
        status = 'active',
        started_at = excluded.started_at,
        expires_at = excluded.expires_at,
        grace_until = excluded.grace_until,
        updated_at = datetime('now')
    `).run(`sub-${id}`, id, plan.id, now.toISOString(), expIso, graceIso);
  }
  res.json(db.prepare(`SELECT * FROM workspaces WHERE id = ?`).get(id));
});

apiRouter.patch('/admin/support/:id', (req, res) => {
  if (!requireFounder(req, res)) return;
  const { adminReply, status } = (req.body || {}) as { adminReply?: string; status?: string };
  db.prepare(
    `UPDATE support_tickets
     SET admin_reply = COALESCE(?, admin_reply),
         status = COALESCE(?, status),
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(adminReply ?? null, status ?? null, req.params.id);
  res.json(db.prepare(`SELECT * FROM support_tickets WHERE id = ?`).get(req.params.id));
});

apiRouter.get('/workspaces', (req, res) => {
  const ctx = getSessionContext(req);
  const current = db.prepare('SELECT * FROM workspaces WHERE id = ?').get(ctx.workspaceId);
  const currentUser = db
    .prepare(
      'SELECT id, workspace_id, email, full_name, role, email_verified, preferred_language, timezone, onboarding_completed, accepted_terms_at FROM users WHERE id = ?'
    )
    .get(ctx.userId);
  const allWorkspaces =
    ctx.accountType === 'founder'
      ? db.prepare('SELECT * FROM workspaces ORDER BY account_type DESC, created_at DESC').all()
      : [current];

  const dbPlans = getPublicPlans();
  const plans =
    ctx.accountType === 'founder'
      ? [
          { id: 'founder_unlimited', name: 'Founder Studio', priceMonthlyUsd: 0, currency: 'USD', retentionDays: 0, retentionLabel: 'Permanent (Never Auto-Deleted)', storageLimitLabel: 'Unlimited' },
          ...dbPlans.map((p) => ({
            id: p.id,
            name: p.name,
            priceMonthlyUsd: p.price_amount,
            currency: p.currency,
            retentionDays: p.retention_days,
            retentionLabel: `${p.retention_days} Days after marked Used`,
            storageLimitLabel: `${Math.round(p.storage_quota_bytes / 1024 ** 3)} GB`,
          })),
        ]
      : dbPlans.map((p) => ({
          id: p.id,
          name: p.name,
          priceMonthlyUsd: p.price_amount,
          currency: p.currency,
          retentionDays: p.retention_days,
          retentionLabel: `${p.retention_days} Days after marked Used`,
          storageLimitLabel: `${Math.round(p.storage_quota_bytes / 1024 ** 3)} GB`,
        }));

  res.json({ current, currentUser, workspaces: allWorkspaces, plans });
});

apiRouter.patch('/workspaces/:id', (req, res) => {
  const ctx = getSessionContext(req);
  if (ctx.workspaceId !== req.params.id && ctx.accountType !== 'founder') {
    res.status(403).json({ error: 'Cannot modify another workspace.' });
    return;
  }
  const target = db.prepare('SELECT * FROM workspaces WHERE id = ?').get(req.params.id) as
    | { id: string; account_type: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Workspace not found.' });
    return;
  }
  const { name, retentionDays, defaultNiche, preferredLanguage, timezone, region } = (req.body || {}) as {
    name?: string;
    retentionDays?: number;
    defaultNiche?: string;
    preferredLanguage?: string;
    timezone?: string;
    region?: string;
  };
  // Enforce Founder permanence; plan upgrades MUST go through billing verification or Founder Admin
  const finalRetention =
    target.account_type === 'founder'
      ? 0
      : typeof retentionDays === 'number'
        ? Math.max(7, Math.round(retentionDays))
        : undefined;

  const updates: string[] = [];
  const params: unknown[] = [];
  if (name?.trim()) {
    updates.push('name = ?');
    params.push(name.trim());
  }
  if (defaultNiche?.trim()) {
    updates.push('default_niche = ?');
    params.push(defaultNiche.trim());
  }
  if (preferredLanguage?.trim()) {
    updates.push('preferred_language = ?');
    params.push(preferredLanguage.trim());
    db.prepare(`UPDATE users SET preferred_language = ? WHERE workspace_id = ?`).run(
      preferredLanguage.trim(),
      req.params.id
    );
  }
  if (timezone?.trim()) {
    updates.push('timezone = ?');
    params.push(timezone.trim());
    db.prepare(`UPDATE users SET timezone = ? WHERE workspace_id = ?`).run(timezone.trim(), req.params.id);
  }
  if (region?.trim()) {
    updates.push('region = ?');
    params.push(region.trim());
  }
  if (finalRetention !== undefined) {
    updates.push('retention_days = ?');
    params.push(finalRetention);
  }
  if (updates.length > 0) {
    updates.push(`updated_at = datetime('now')`);
    db.prepare(`UPDATE workspaces SET ${updates.join(', ')} WHERE id = ?`).run(...params, req.params.id);
  }
  res.json(db.prepare('SELECT * FROM workspaces WHERE id = ?').get(req.params.id));
});

apiRouter.post('/system/enforce-retention', (req, res) => {
  const ctx = getSessionContext(req);
  if (ctx.accountType !== 'founder') {
    res.status(403).json({ error: 'Founder privileges required.' });
    return;
  }
  const result = enforceWorkspaceRetention();
  res.json(result);
});

apiRouter.get('/support', (req, res) => {
  const ctx = getSessionContext(req);
  const rows = db
    .prepare('SELECT * FROM support_tickets WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(ctx.workspaceId);
  res.json(rows);
});

apiRouter.post('/support', (req, res) => {
  const ctx = getSessionContext(req);
  const { email, category, subject, message, diagnosticContext } = (req.body || {}) as {
    email?: string;
    category?: string;
    subject?: string;
    message?: string;
    diagnosticContext?: Record<string, unknown>;
  };
  if (!subject?.trim() || !message?.trim()) {
    res.status(400).json({ error: 'Subject and message are required.' });
    return;
  }
  const id = `tkt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  db.prepare(`
    INSERT INTO support_tickets (id, workspace_id, user_email, category, subject, message, diagnostic_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    ctx.workspaceId,
    (email || '').trim(),
    category || 'technical',
    subject.trim(),
    message.trim(),
    JSON.stringify({ ...(diagnosticContext || {}), appVersion: '3.0.0', timestamp: new Date().toISOString() })
  );
  res.status(201).json(db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(id));
});

// =========================================================================
// MULTI-SOURCE MEDIA ENGINE, USER UPLOADS & SOURCE-VIDEO PROCESSING
// =========================================================================
apiRouter.get('/media', (req, res) => {
  const ctx = getSessionContext(req);
  const kind = req.query.kind ? String(req.query.kind) : '';
  const rows = kind
    ? db
        .prepare('SELECT * FROM media_assets WHERE workspace_id = ? AND kind = ? ORDER BY created_at DESC')
        .all(ctx.workspaceId, kind)
    : db
        .prepare('SELECT * FROM media_assets WHERE workspace_id = ? ORDER BY created_at DESC')
        .all(ctx.workspaceId);
  res.json(rows);
});

apiRouter.post('/media/upload', mediaUpload.single('file'), async (req, res) => {
  const ctx = getSessionContext(req);
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'Multipart media file is required under field "file".' });
    return;
  }
  try {
    const body = (req.body || {}) as {
      title?: string;
      channelId?: string;
      sourceProvider?: string;
      sourceUrl?: string;
      licenseName?: string;
      licenseStatus?: 'commercial_verified' | 'attribution_required' | 'personal_only' | 'restricted';
      attributionText?: string;
      commercialUsePermitted?: string | boolean;
      attributionRequired?: string | boolean;
      tags?: string;
    };
    const asset = await registerUploadedMediaAsset({
      workspaceId: ctx.workspaceId,
      channelId: body.channelId || null,
      tempFilePath: file.path,
      originalName: file.originalname,
      mimeType: file.mimetype,
      title: body.title,
      sourceProvider: body.sourceProvider || 'user_upload',
      sourceUrl: body.sourceUrl || '',
      licenseName: body.licenseName,
      licenseStatus: body.licenseStatus,
      attributionText: body.attributionText,
      commercialUsePermitted:
        body.commercialUsePermitted !== undefined
          ? body.commercialUsePermitted === true || body.commercialUsePermitted === 'true' || body.commercialUsePermitted === '1'
          : undefined,
      attributionRequired:
        body.attributionRequired !== undefined
          ? body.attributionRequired === true || body.attributionRequired === 'true' || body.attributionRequired === '1'
          : undefined,
      tags: body.tags ? body.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
    });
    res.status(201).json(asset);
  } catch (err: unknown) {
    try {
      if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
    } catch {
      // ignore
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/media/pixabay-search', async (req, res) => {
  try {
    const { query, kind, perPage } = (req.body || {}) as {
      query?: string;
      kind?: 'video' | 'image' | 'illustration' | 'all';
      perPage?: number;
    };
    const result = await searchPixabayMedia({
      query: query || 'business technology',
      kind: kind || 'all',
      perPage: perPage || 8,
    });
    res.json(result);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/media/pixabay-import', async (req, res) => {
  const ctx = getSessionContext(req);
  try {
    const { item, channelId } = (req.body || {}) as { item: PixabaySearchResult; channelId?: string };
    if (!item?.downloadUrl) {
      res.status(400).json({ error: 'Valid Pixabay search item is required.' });
      return;
    }
    const saved = await importPixabayAsset({
      workspaceId: ctx.workspaceId,
      channelId: channelId || null,
      item,
    });
    res.status(201).json(saved);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/media/source-to-video', async (req, res) => {
  const ctx = getSessionContext(req);
  const { mediaAssetId, channelId, title, format, targetDurationSec, mode } = (req.body || {}) as {
    mediaAssetId: string;
    channelId: string;
    title?: string;
    format?: 'long' | 'short';
    targetDurationSec?: number;
    mode?: 'direct_edit' | 'ai_narrated';
  };

  if (!mediaAssetId || !channelId) {
    res.status(400).json({ error: 'mediaAssetId and channelId are required.' });
    return;
  }

  const asset = db
    .prepare('SELECT * FROM media_assets WHERE id = ? AND workspace_id = ?')
    .get(mediaAssetId, ctx.workspaceId) as MediaAssetRecord | undefined;
  if (!asset || !fs.existsSync(asset.file_path)) {
    res.status(404).json({ error: 'Uploaded source media not found in workspace.' });
    return;
  }

  if (asset.commercial_use_permitted !== 1 || asset.monetisation_cleared !== 1) {
    res.status(422).json({
      error: 'Source asset is marked non-commercial or restricted. Only commercially cleared media can be packaged for monetisation.',
      code: 'LICENSE_BLOCKED',
    });
    return;
  }

  const channel = db
    .prepare('SELECT * FROM channels WHERE id = ? AND workspace_id = ?')
    .get(channelId, ctx.workspaceId) as ChannelRecord | undefined;
  if (!channel) {
    res.status(404).json({ error: 'Target channel not found in workspace.' });
    return;
  }

  const fmt: 'long' | 'short' = format === 'short' ? 'short' : 'long';
  const finalTitle = (title || `${asset.title} — ${fmt === 'short' ? 'Vertical Short' : 'Edited Release'}`).trim();

  if (mode === 'ai_narrated') {
    try {
      const dur = Number(targetDurationSec || (fmt === 'short' ? 45 : Math.min(300, Math.max(30, asset.duration_sec || 60))));
      const jobId = enqueueProductionJob({
        workspaceId: ctx.workspaceId,
        channelId: channel.id,
        sourceMediaId: asset.id,
        title: finalTitle,
        format: fmt,
        targetDurationSec: dur,
        productionMode: 'hybrid',
      });
      res.status(201).json({
        mode: 'ai_narrated',
        job: db.prepare('SELECT * FROM production_jobs WHERE id = ?').get(jobId),
      });
      return;
    } catch (err: unknown) {
      if (err instanceof ProductionLimitExceededError || err instanceof QuotaPausedError) {
        res.status(429).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
      return;
    }
  }

  // Direct Edit mode: zero-AI-quota FFmpeg reformat + subtitles + thumbnail + QC + Policy + ZIP straight into Download Centre
  try {
    if (ctx.workspaceId === 'ws-founder') {
      assertCanProduceFormat(fmt);
    } else {
      assertWorkspacePlanQuota(ctx.workspaceId, 'video', 1);
    }
  } catch (err: unknown) {
    if (err instanceof PlanQuotaError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof ProductionLimitExceededError) {
      res.status(429).json({ error: err.message, code: 'PRODUCTION_LIMIT_REACHED', limitsStatus: err.status });
      return;
    }
    throw err;
  }

  const jobId = `job-src-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const tempDir = path.join(STORAGE_PATHS.clips, `tmp_${jobId}`);
  fs.mkdirSync(tempDir, { recursive: true });
  const isShort = fmt === 'short';
  const width = isShort ? 1080 : 1920;
  const height = isShort ? 1920 : 1080;
  const aspectRatio = isShort ? '9:16' : '16:9';
  const safeSlug = sanitizePathSegment(finalTitle).toLowerCase().slice(0, 48);
  const outMp4Path = path.join(STORAGE_PATHS.renders, `${jobId}_${safeSlug || 'source-video'}.mp4`);

  try {
    const dur = Math.max(2, Math.min(asset.duration_sec || 30, Number(targetDurationSec || (isShort ? 45 : asset.duration_sec || 30))));
    await extractMediaSegmentClip({
      inputPath: asset.file_path,
      startSec: 0,
      durationSec: dur,
      width,
      height,
      cropMode: isShort ? 'center_zoom' : 'cinematic_fit',
      includeAudio: true,
      outPath: outMp4Path,
    });

    const mp4Info = await getMediaInfo(outMp4Path);
    const srtPath = path.join(STORAGE_PATHS.subtitles, `${jobId}.srt`);
    const vttPath = path.join(STORAGE_PATHS.subtitles, `${jobId}.vtt`);
    const assPath = path.join(STORAGE_PATHS.subtitles, `${jobId}.ass`);
    buildSynchronizedSubtitles({
      scenes: [{ narrationText: finalTitle, actualDurationSec: Math.max(2, mp4Info.durationSec) }],
      srtPath,
      vttPath,
      assPath,
      width,
      height,
    });

    const thumbPngPath = path.join(STORAGE_PATHS.thumbnails, `${jobId}.png`);
    const thumbJpgPath = path.join(STORAGE_PATHS.thumbnails, `${jobId}.jpg`);
    await generateThumbnails({
      title: finalTitle,
      channelName: channel.name,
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

    const descriptionText = `${finalTitle}\n\nProcessed from source video asset (${asset.title}) in ${channel.name}.\nLicense: ${asset.license_name}${asset.attribution_required && asset.attribution_text ? `\nAttribution: ${asset.attribution_text}` : ''}`;
    const metadataObj = {
      suggested_title: finalTitle,
      description: descriptionText,
      keywords: [channel.niche, finalTitle],
      tags: [channel.name, isShort ? 'shorts' : 'video'],
      hashtags: [isShort ? '#shorts' : '#video'],
      chapters: [],
    };
    fs.writeFileSync(scriptTxtPath, `${finalTitle}\nSource asset: ${asset.title}`, 'utf8');
    fs.writeFileSync(descTxtPath, descriptionText, 'utf8');
    fs.writeFileSync(metaJsonPath, JSON.stringify(metadataObj, null, 2), 'utf8');

    const qcReport = await runQualityControl({
      mp4Path: outMp4Path,
      thumbnailPngPath: thumbPngPath,
      thumbnailJpgPath: thumbJpgPath,
      srtPath,
      expectedWidth: width,
      expectedHeight: height,
      expectedScenes: 1,
      sceneClipPaths: [outMp4Path],
    });

    const policyReport = runPolicyComplianceAudit({
      channelId: channel.id,
      channelName: channel.name,
      channelNiche: channel.niche,
      scriptId: null,
      title: finalTitle,
      format: fmt,
      fullText: `${finalTitle}\n${descriptionText}`,
      description: descriptionText,
      sceneCount: 3,
      providersUsed: [`source-video:${asset.source_provider}`],
      voiceName: 'Source Video Audio',
      assetLicenses: [
        {
          provider: asset.source_provider,
          licenseName: asset.license_name,
          commercialUsePermitted: asset.commercial_use_permitted === 1,
          attributionRequired: asset.attribution_required === 1,
          attributionText: asset.attribution_text,
          sourceUrl: asset.source_url,
        },
      ],
    });
    fs.writeFileSync(policyReportTxtPath, formatPolicyReportText(finalTitle, policyReport), 'utf8');

    const productionDate = formatDateInTimezone(new Date(), getProductionLimitsConfig().timezone || 'Africa/Lagos');
    const companion = buildUploadCompanion({
      title: finalTitle,
      channelName: channel.name,
      channelNiche: channel.niche,
      format: fmt,
      metadata: metadataObj,
      providersUsed: [`source-video:${asset.source_provider}`],
      voiceName: 'Original Source Audio',
      policyReport,
      productionDate,
    });
    const videoId = `vid-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    fs.writeFileSync(
      checklistTxtPath,
      formatUploadChecklistText({
        dateLabel: productionDate,
        channelName: channel.name,
        items: [{ videoId, title: finalTitle, format: fmt, durationSec: mp4Info.durationSec, companion }],
      }),
      'utf8'
    );

    await createZipFile(zipPath, [
      { src: outMp4Path, name: `${safeSlug || 'video'}.mp4` },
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

    db.prepare(`
      INSERT INTO production_jobs (
        id, workspace_id, channel_id, source_media_id, title, format, aspect_ratio, resolution,
        target_duration_sec, production_mode, voice_name, burn_captions,
        status, current_step, progress_pct, total_scenes, completed_scenes,
        estimated_cost_usd, actual_cost_usd, visual_provider_used, started_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'source_video_direct', 'Source Audio', 0, 'completed', 'completed', 100, 1, 1, 0, 0, ?, datetime('now'), datetime('now'))
    `).run(jobId, ctx.workspaceId, channel.id, asset.id, finalTitle, fmt, aspectRatio, `${width}x${height}`, Math.round(mp4Info.durationSec), `source-video:${asset.source_provider}`);

    db.prepare(`
      INSERT INTO videos (
        id, workspace_id, job_id, channel_id, source_media_id, title, format, aspect_ratio, resolution,
        duration_sec, file_size_bytes, mp4_path, thumbnail_png_path, thumbnail_jpg_path,
        subtitle_srt_path, subtitle_vtt_path, script_txt_path, metadata_json_path,
        description_txt_path, package_zip_path, visual_provider, voice_name,
        metadata_json, qc_passed, qc_report_json, policy_status, policy_report_json,
        policy_report_txt_path, production_date, companion_json,
        actual_cost_usd, production_month, preserved, licensing_summary_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Source Audio', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1, ?)
    `).run(
      videoId,
      ctx.workspaceId,
      jobId,
      channel.id,
      asset.id,
      finalTitle,
      fmt,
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
      `source-video:${asset.source_provider}`,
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
            provider: asset.source_provider,
            licenseName: asset.license_name,
            commercialUsePermitted: asset.commercial_use_permitted === 1,
            attributionRequired: asset.attribution_required === 1,
            attributionText: asset.attribution_text,
          },
        ],
      })
    );

    res.status(201).json({
      mode: 'direct_edit',
      video: db.prepare('SELECT * FROM videos WHERE id = ?').get(videoId),
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

apiRouter.get('/media/:id/asset', (req, res, next) => {
  const asset = db.prepare('SELECT file_path, mime_type, workspace_id FROM media_assets WHERE id = ?').get(req.params.id) as
    | { file_path: string; mime_type: string; workspace_id: string }
    | undefined;
  if (!asset) {
    res.status(404).json({ error: 'Media asset not found.' });
    return;
  }
  requirePrivateAssetAuth(req, res, () => {
    if (!fs.existsSync(asset.file_path)) {
      res.status(404).json({ error: 'File missing on disk.' });
      return;
    }
    res.setHeader('Content-Type', asset.mime_type || 'application/octet-stream');
    res.sendFile(path.resolve(asset.file_path));
  }, { allowMediaToken: true, workspaceId: asset.workspace_id });
  void next;
});

apiRouter.delete('/media/:id', (req, res) => {
  const ctx = getSessionContext(req);
  const asset = db
    .prepare('SELECT file_path FROM media_assets WHERE id = ? AND workspace_id = ?')
    .get(req.params.id, ctx.workspaceId) as { file_path: string } | undefined;
  if (!asset) {
    res.status(404).json({ error: 'Media asset not found in workspace.' });
    return;
  }
  try {
    if (asset.file_path && fs.existsSync(asset.file_path)) fs.unlinkSync(asset.file_path);
  } catch {
    // ignore
  }
  db.prepare('DELETE FROM media_assets WHERE id = ? AND workspace_id = ?').run(req.params.id, ctx.workspaceId);
  res.json({ ok: true });
});

// =========================================================================
// YOUTUBE ORGANIC GROWTH ENGINE & OPTIONAL READ-ONLY OAUTH
// =========================================================================
apiRouter.get('/growth/overview', (req, res) => {
  const ctx = getSessionContext(req);
  const channelId = String(req.query.channelId || '');
  const channel = channelId
    ? (db.prepare('SELECT id FROM channels WHERE id = ? AND workspace_id = ?').get(channelId, ctx.workspaceId) as { id: string } | undefined)
    : (db.prepare('SELECT id FROM channels WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1').get(ctx.workspaceId) as { id: string } | undefined);

  if (!channel) {
    res.status(404).json({ error: 'No channel found in workspace.' });
    return;
  }
  res.json(getGrowthOverview(ctx.workspaceId, channel.id));
});

apiRouter.post('/growth/analyze-gaps', async (req, res) => {
  const ctx = getSessionContext(req);
  try {
    const { channelId, focusGoal } = (req.body || {}) as { channelId?: string; focusGoal?: string };
    if (!channelId) {
      res.status(400).json({ error: 'channelId is required.' });
      return;
    }
    const ch = db.prepare('SELECT id, workspace_id FROM channels WHERE id = ?').get(channelId) as
      | { id: string; workspace_id: string }
      | undefined;
    if (!ch) {
      res.status(404).json({ error: 'Channel not found.' });
      return;
    }
    if (ch.workspace_id !== ctx.workspaceId) {
      res.status(403).json({ error: 'Access denied: channel belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
      return;
    }
    const gaps = await generateChannelGrowthIntelligence({
      channelId,
      workspaceId: ctx.workspaceId,
      focusGoal,
    });
    res.json({ gaps, overview: getGrowthOverview(ctx.workspaceId, channelId) });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/growth/ypp-snapshot', (req, res) => {
  const ctx = getSessionContext(req);
  const { channelId, subscribers, views, watchHours, shortsViews90d } = (req.body || {}) as {
    channelId: string;
    subscribers?: number;
    views?: number;
    watchHours?: number;
    shortsViews90d?: number;
  };
  if (!channelId) {
    res.status(400).json({ error: 'channelId is required.' });
    return;
  }
  const ch = db.prepare('SELECT id, workspace_id FROM channels WHERE id = ?').get(channelId) as
    | { id: string; workspace_id: string }
    | undefined;
  if (!ch) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }
  if (ch.workspace_id !== ctx.workspaceId) {
    res.status(403).json({ error: 'Access denied: channel belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
    return;
  }
  const subs = Math.max(0, Number(subscribers || 0));
  const wh = Math.max(0, Number(watchHours || 0));
  const v = Math.max(0, Number(views || 0));
  const sv = Math.max(0, Number(shortsViews90d || 0));

  db.prepare(`
    INSERT INTO channel_analytics_snapshots (
      id, channel_id, workspace_id, source, snapshot_date, subscribers, views, watch_hours
    ) VALUES (?, ?, ?, 'manual_studio_entry', date('now'), ?, ?, ?)
  `).run(`snap-${Date.now()}`, channelId, ctx.workspaceId, subs, v, wh);

  db.prepare(`
    INSERT INTO channel_growth_profiles (
      channel_id, workspace_id, ypp_subscribers, ypp_watch_hours, ypp_shorts_views_90d, ypp_status_note, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'Updated manually from verified YouTube Studio figures.', datetime('now'))
    ON CONFLICT(channel_id) DO UPDATE SET
      ypp_subscribers = excluded.ypp_subscribers,
      ypp_watch_hours = excluded.ypp_watch_hours,
      ypp_shorts_views_90d = excluded.ypp_shorts_views_90d,
      ypp_status_note = excluded.ypp_status_note,
      updated_at = datetime('now')
  `).run(channelId, ctx.workspaceId, subs, wh, sv);

  refreshChannelLearningProfile(channelId, ctx.workspaceId);
  res.json(getGrowthOverview(ctx.workspaceId, channelId));
});

apiRouter.get('/growth/youtube/auth-url', (req, res) => {
  const ctx = getSessionContext(req);
  const channelId = String(req.query.channelId || 'ch-tech-explained');
  const origin = process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host')}`;
  res.json(buildYouTubeOAuthUrl({ origin, workspaceId: ctx.workspaceId, channelId }));
});

const handleYouTubeCallbackRoute = async (req: Request, res: Response) => {
  const code = String(req.query.code || '');
  const state = String(req.query.state || '');
  const error = String(req.query.error || '');
  const origin = process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host')}`;

  let result: { ok: boolean; channelTitle?: string; error?: string };
  if (error) {
    result = { ok: false, error };
  } else if (!code) {
    result = { ok: false, error: 'Missing authorization code.' };
  } else {
    result = await exchangeYouTubeOAuthCode({ code, state, origin });
  }

  const eventType = result.ok ? 'OAUTH_AUTH_SUCCESS' : 'OAUTH_AUTH_ERROR';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html><html><body style="background:#09090B;color:#FAFAFA;font-family:sans-serif;padding:32px;text-align:center;">
    <h2>${result.ok ? 'YouTube Analytics Connected' : 'YouTube OAuth Failed'}</h2>
    <p>${result.ok ? `Connected ${result.channelTitle || 'Channel'}` : (result.error || 'Cancelled')}</p>
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: ${JSON.stringify(eventType)}, detail: ${JSON.stringify(result)} }, '*');
        setTimeout(() => window.close(), 600);
      }
    </script>
  </body></html>`);
};

apiRouter.get('/growth/youtube/callback', handleYouTubeCallbackRoute);
apiRouter.get('/growth/youtube/callback/', handleYouTubeCallbackRoute);

apiRouter.patch('/growth/youtube/settings', (req, res) => {
  const ctx = getSessionContext(req);
  const body = (req.body || {}) as {
    channelId?: string;
    autoUploadEnabled?: boolean;
    defaultPrivacy?: 'scheduled' | 'private' | 'unlisted';
  };
  const channelId = body.channelId || 'ch-tech-explained';
  const row = db
    .prepare('SELECT id FROM youtube_connections WHERE channel_id = ? AND workspace_id = ?')
    .get(channelId, ctx.workspaceId) as { id: string } | undefined;

  if (!row) {
    res.status(404).json({ error: 'Connect YouTube for this channel first before updating auto-upload settings.' });
    return;
  }

  const nextAuto = typeof body.autoUploadEnabled === 'boolean' ? (body.autoUploadEnabled ? 1 : 0) : undefined;
  const nextPrivacy =
    body.defaultPrivacy && ['scheduled', 'private', 'unlisted'].includes(body.defaultPrivacy)
      ? body.defaultPrivacy
      : undefined;

  if (nextAuto !== undefined && nextPrivacy !== undefined) {
    db.prepare(
      `UPDATE youtube_connections SET auto_upload_enabled = ?, default_privacy = ? WHERE channel_id = ? AND workspace_id = ?`
    ).run(nextAuto, nextPrivacy, channelId, ctx.workspaceId);
  } else if (nextAuto !== undefined) {
    db.prepare(`UPDATE youtube_connections SET auto_upload_enabled = ? WHERE channel_id = ? AND workspace_id = ?`).run(
      nextAuto,
      channelId,
      ctx.workspaceId
    );
  } else if (nextPrivacy !== undefined) {
    db.prepare(`UPDATE youtube_connections SET default_privacy = ? WHERE channel_id = ? AND workspace_id = ?`).run(
      nextPrivacy,
      channelId,
      ctx.workspaceId
    );
  }

  res.json(getGrowthOverview(ctx.workspaceId, channelId));
});

function extractBearerToken(req: Request): string | undefined {
  const custom = req.headers['x-google-access-token'];
  if (typeof custom === 'string' && custom.trim()) {
    return custom.trim();
  }
  const raw = req.headers.authorization;
  if (!raw || typeof raw !== 'string') return undefined;
  const match = raw.match(/^Bearer\s+(.+)$/i);
  const candidate = match?.[1]?.trim();
  if (!candidate) return undefined;
  // Avoid mistaking an internal workspace session token for a Google OAuth token when x-google-access-token is absent
  if (candidate.startsWith('tbm_') || candidate.startsWith('sess_')) return undefined;
  return candidate;
}

apiRouter.post('/growth/youtube/connect-token', async (req, res) => {
  const ctx = getSessionContext(req);
  const body = (req.body || {}) as { channelId?: string; accessToken?: string };
  const channelId = body.channelId || 'ch-tech-explained';
  const accessToken = extractBearerToken(req) || body.accessToken?.trim();
  if (!accessToken) {
    res.status(401).json({ error: 'Missing Authorization Bearer token from Google sign-in.' });
    return;
  }
  try {
    const result = await connectYouTubeWithAccessToken({
      accessToken,
      workspaceId: ctx.workspaceId,
      channelId,
    });
    res.json({
      ok: true,
      channelTitle: result.channelTitle,
      youtubeChannelId: result.youtubeChannelId,
      overview: getGrowthOverview(ctx.workspaceId, channelId),
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/growth/youtube/disconnect', (req, res) => {
  const ctx = getSessionContext(req);
  const { channelId } = (req.body || {}) as { channelId?: string };
  const targetChannelId = channelId || 'ch-tech-explained';
  db.prepare(
    `UPDATE youtube_connections
     SET connected = 0, auto_upload_enabled = 0, access_token_enc = '', refresh_token_enc = '', expires_at = NULL, scopes = ''
     WHERE channel_id = ? AND workspace_id = ?`
  ).run(targetChannelId, ctx.workspaceId);
  res.json(getGrowthOverview(ctx.workspaceId, targetChannelId));
});

apiRouter.post('/videos/:id/youtube-upload', async (req, res) => {
  const ctx = getSessionContext(req);
  const bearerToken = extractBearerToken(req);
  const video = db
    .prepare('SELECT id, workspace_id, channel_id, format FROM videos WHERE id = ?')
    .get(req.params.id) as
    | { id: string; workspace_id: string; channel_id: string; format: 'long' | 'short' }
    | undefined;

  if (!video) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  if (video.workspace_id !== ctx.workspaceId) {
    res.status(403).json({ error: 'Access denied: video belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
    return;
  }

  const body = (req.body || {}) as {
    privacyMode?: 'scheduled' | 'private' | 'unlisted' | 'public';
    scheduleDate?: string;
    publishTimeWat?: string;
  };

  try {
    let scheduleDate = body.scheduleDate;
    let publishTimeWat = body.publishTimeWat;
    if ((body.privacyMode || 'scheduled') === 'scheduled' && (!scheduleDate || !publishTimeWat)) {
      const slot = findNextAvailableYouTubeScheduleSlot(
        ctx.workspaceId,
        video.channel_id,
        video.format
      );
      scheduleDate = slot.scheduleDate;
      publishTimeWat = slot.publishTimeWat;
    }

    const result = await uploadVideoToYouTube({
      videoId: video.id,
      workspaceId: ctx.workspaceId,
      privacyMode: body.privacyMode || 'scheduled',
      scheduleDate,
      publishTimeWat,
      accessTokenOverride: bearerToken,
    });
    const updated = db
      .prepare(
        `SELECT v.*, COALESCE(c.name, 'Channel') as channel_name, COALESCE(c.niche, 'Education') as channel_niche
         FROM videos v LEFT JOIN channels c ON c.id = v.channel_id WHERE v.id = ?`
      )
      .get(video.id);
    res.json({ ok: true, upload: result, video: updated });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/growth/youtube/ready-packages', (req, res) => {
  const ctx = getSessionContext(req);
  const channelIdParam = typeof req.query.channelId === 'string' ? req.query.channelId.trim() : '';
  const filterByChannel = Boolean(channelIdParam && channelIdParam !== 'all');

  const readyRows = db
    .prepare(
      `SELECT v.id, v.channel_id, v.title, v.format, v.duration_sec, v.file_size_bytes,
              v.mp4_path, v.thumbnail_png_path, v.thumbnail_jpg_path,
              v.companion_json, v.metadata_json, v.used_status,
              v.youtube_upload_status, v.youtube_upload_error, v.created_at,
              COALESCE(c.name, 'Channel') as channel_name,
              COALESCE(c.niche, 'Technology') as channel_niche
       FROM videos v
       LEFT JOIN channels c ON c.id = v.channel_id
       WHERE v.workspace_id = ?
         AND v.production_mode != 'audio_kit'
         AND (v.youtube_video_id IS NULL OR v.youtube_video_id = '')
         ${filterByChannel ? 'AND v.channel_id = ?' : ''}
       ORDER BY v.created_at ASC
       LIMIT 50`
    )
    .all(...(filterByChannel ? [ctx.workspaceId, channelIdParam] : [ctx.workspaceId])) as Array<
    Record<string, unknown>
  >;

  const usedSlotKeys = new Set<string>();
  const readyPackages = readyRows
    .filter((row) => Boolean(row.mp4_path && fs.existsSync(String(row.mp4_path))))
    .map((row) => {
      const format = String(row.format || 'long') === 'short' ? 'short' : 'long';
      const chId = String(row.channel_id || '');
      const slot = findNextAvailableYouTubeScheduleSlot(
        ctx.workspaceId,
        chId,
        format,
        usedSlotKeys
      );
      usedSlotKeys.add(`${slot.scheduleDate} ${slot.publishTimeWat} WAT`);

      let companion: Record<string, unknown> = {};
      let meta: Record<string, unknown> = {};
      try {
        companion = JSON.parse(String(row.companion_json || '{}'));
      } catch {
        companion = {};
      }
      try {
        meta = JSON.parse(String(row.metadata_json || '{}'));
      } catch {
        meta = {};
      }
      const rawTags = Array.isArray(companion.tags)
        ? companion.tags
        : Array.isArray(meta.tags)
          ? meta.tags
          : [];
      const desc = String(companion.description || meta.description || '').trim();
      const hasThumb = Boolean(
        (row.thumbnail_jpg_path && fs.existsSync(String(row.thumbnail_jpg_path))) ||
          (row.thumbnail_png_path && fs.existsSync(String(row.thumbnail_png_path)))
      );

      return {
        id: String(row.id),
        channel_id: chId,
        channel_name: String(row.channel_name || 'Channel'),
        channel_niche: String(row.channel_niche || 'Technology'),
        title: String(row.title),
        format,
        duration_sec: Number(row.duration_sec || 0),
        file_size_bytes: Number(row.file_size_bytes || 0),
        used_status: Number(row.used_status || 0),
        youtube_upload_status: String(row.youtube_upload_status || 'not_uploaded'),
        youtube_upload_error: row.youtube_upload_error ? String(row.youtube_upload_error) : null,
        created_at: String(row.created_at || ''),
        hasCustomThumbnail: hasThumb,
        tagsCount: rawTags.length,
        seoDescriptionPreview: desc.slice(0, 140),
        suggestedSchedule: slot,
      };
    });

  const uploadedRows = db
    .prepare(
      `SELECT v.id, v.channel_id, v.title, v.format, v.duration_sec,
              v.youtube_video_id, v.youtube_upload_status, v.youtube_scheduled_for,
              v.youtube_uploaded_at, COALESCE(c.name, 'Channel') as channel_name
       FROM videos v
       LEFT JOIN channels c ON c.id = v.channel_id
       WHERE v.workspace_id = ?
         AND v.youtube_video_id IS NOT NULL
         AND v.youtube_video_id != ''
         ${filterByChannel ? 'AND v.channel_id = ?' : ''}
       ORDER BY COALESCE(v.youtube_uploaded_at, v.created_at) DESC
       LIMIT 20`
    )
    .all(...(filterByChannel ? [ctx.workspaceId, channelIdParam] : [ctx.workspaceId]));

  res.json({
    readyPackages,
    uploadedPackages: uploadedRows,
  });
});

apiRouter.post('/pickup/youtube-bulk-upload', async (req, res) => {
  const ctx = getSessionContext(req);
  const bearerToken = extractBearerToken(req);
  const body = (req.body || {}) as {
    videoIds?: string[];
    items?: Array<{ videoId: string; scheduleDate?: string; publishTimeWat?: string }>;
    onlyUnuploaded?: boolean;
    privacyMode?: 'scheduled' | 'private' | 'unlisted';
  };

  const itemOverrideMap = new Map<string, { scheduleDate?: string; publishTimeWat?: string }>();
  const requestedIds: string[] = [];
  if (Array.isArray(body.items) && body.items.length > 0) {
    for (const item of body.items) {
      if (item && typeof item.videoId === 'string' && item.videoId.trim()) {
        const id = item.videoId.trim();
        requestedIds.push(id);
        itemOverrideMap.set(id, {
          scheduleDate: item.scheduleDate?.trim() || undefined,
          publishTimeWat: item.publishTimeWat?.trim() || undefined,
        });
      }
    }
  } else if (Array.isArray(body.videoIds) && body.videoIds.length > 0) {
    for (const id of body.videoIds) {
      if (typeof id === 'string' && id.trim()) requestedIds.push(id.trim());
    }
  }

  let targetRows: Array<{ id: string; channel_id: string; format: 'long' | 'short'; title: string }> = [];
  if (requestedIds.length > 0) {
    const uniqueIds = Array.from(new Set(requestedIds)).slice(0, 30);
    const placeholders = uniqueIds.map(() => '?').join(', ');
    const fetched = db
      .prepare(
        `SELECT id, channel_id, format, title FROM videos
         WHERE workspace_id = ? AND id IN (${placeholders}) AND production_mode != 'audio_kit'
         ORDER BY created_at ASC`
      )
      .all(ctx.workspaceId, ...uniqueIds) as Array<{
      id: string;
      channel_id: string;
      format: 'long' | 'short';
      title: string;
    }>;
    const byId = new Map(fetched.map((r) => [r.id, r]));
    targetRows = uniqueIds.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => Boolean(r));
  } else {
    targetRows = db
      .prepare(
        `SELECT id, channel_id, format, title FROM videos
         WHERE workspace_id = ?
           AND production_mode != 'audio_kit'
           AND (youtube_video_id IS NULL OR youtube_video_id = '')
           ${body.onlyUnuploaded !== false ? 'AND used_status = 0' : ''}
         ORDER BY created_at ASC
         LIMIT 20`
      )
      .all(ctx.workspaceId) as Array<{
      id: string;
      channel_id: string;
      format: 'long' | 'short';
      title: string;
    }>;
  }

  if (targetRows.length === 0) {
    res.status(400).json({ error: 'No ready MP4 videos available to upload to YouTube.' });
    return;
  }

  const uploaded: Array<{
    videoId: string;
    title: string;
    youtubeVideoId: string;
    youtubeUrl: string;
    scheduledForWat: string | null;
    scheduledForIso: string | null;
  }> = [];
  const failed: Array<{ videoId: string; title: string; error: string }> = [];
  const usedSlotKeys = new Set<string>();

  for (const row of targetRows) {
    const customSlot = itemOverrideMap.get(row.id);
    if (customSlot?.scheduleDate && customSlot?.publishTimeWat) {
      usedSlotKeys.add(`${customSlot.scheduleDate} ${customSlot.publishTimeWat} WAT`);
    }
  }

  for (const row of targetRows) {
    try {
      const privacyMode = body.privacyMode || 'scheduled';
      let scheduleDate: string | undefined;
      let publishTimeWat: string | undefined;
      if (privacyMode === 'scheduled') {
        const customSlot = itemOverrideMap.get(row.id);
        if (customSlot?.scheduleDate && customSlot?.publishTimeWat) {
          scheduleDate = customSlot.scheduleDate;
          publishTimeWat = customSlot.publishTimeWat;
        } else {
          const slot = findNextAvailableYouTubeScheduleSlot(
            ctx.workspaceId,
            row.channel_id,
            row.format,
            usedSlotKeys
          );
          scheduleDate = slot.scheduleDate;
          publishTimeWat = slot.publishTimeWat;
          usedSlotKeys.add(`${slot.scheduleDate} ${slot.publishTimeWat} WAT`);
        }
      }
      const resUpload = await uploadVideoToYouTube({
        videoId: row.id,
        workspaceId: ctx.workspaceId,
        privacyMode,
        scheduleDate,
        publishTimeWat,
        accessTokenOverride: bearerToken,
      });
      uploaded.push({
        videoId: row.id,
        title: row.title,
        youtubeVideoId: resUpload.youtubeVideoId,
        youtubeUrl: resUpload.youtubeUrl,
        scheduledForWat: resUpload.scheduledForWat,
        scheduledForIso: resUpload.scheduledPublishAtUtc,
      });
    } catch (err: unknown) {
      failed.push({
        videoId: row.id,
        title: row.title,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  res.json({
    ok: uploaded.length > 0,
    uploadedCount: uploaded.length,
    failedCount: failed.length,
    uploaded,
    failed,
  });
});

// =========================================================================
// AUTONOMOUS FINANCE & WEALTH ENGINE (5 PILLARS · 7-TO-1 · YOUTUBE DATA API v3)
// =========================================================================
apiRouter.get('/finance-engine/overview', (req, res) => {
  try {
    const ctx = getSessionContext(req);
    res.json({
      ...getFinanceEngineOverview(ctx.workspaceId),
      youtubeUploader: getYouTubeUploaderOverview(ctx.workspaceId, 20),
      communityPoster: getCommunityPosterOverview(ctx.workspaceId, 20),
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/finance-engine/refill', async (req, res) => {
  const ctx = getSessionContext(req);
  const force = Boolean((req.body as { force?: boolean } | undefined)?.force);
  try {
    const refill = await refillFinanceTopicQueueIfNeeded(ctx.workspaceId, { force });
    res.json({
      refill,
      overview: getFinanceEngineOverview(ctx.workspaceId),
      youtubeUploader: getYouTubeUploaderOverview(ctx.workspaceId, 20),
      communityPoster: getCommunityPosterOverview(ctx.workspaceId, 20),
    });
  } catch (err: unknown) {
    if (err instanceof QuotaPausedError) {
      res.status(429).json({ error: err.message, code: 'QUOTA_PAUSED' });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/finance-engine/run-next', async (req, res) => {
  const ctx = getSessionContext(req);
  try {
    const channel = getFinanceChannelRecord(ctx.workspaceId);
    if (!channel) {
      res.status(404).json({ error: 'Finance & Wealth channel is not initialized in this workspace.' });
      return;
    }
    const result = await runAutopilotForChannel(channel, { forceToday: true });
    res.json({
      result,
      overview: getFinanceEngineOverview(ctx.workspaceId),
      youtubeUploader: getYouTubeUploaderOverview(ctx.workspaceId, 20),
      communityPoster: getCommunityPosterOverview(ctx.workspaceId, 20),
    });
  } catch (err: unknown) {
    if (err instanceof QuotaPausedError) {
      res.status(429).json({ error: err.message, code: 'QUOTA_PAUSED' });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/youtube-uploader/status', (req, res) => {
  try {
    const ctx = getSessionContext(req);
    res.json(getYouTubeUploaderOverview(ctx.workspaceId, 30));
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/community-poster/status', (req, res) => {
  try {
    const ctx = getSessionContext(req);
    res.json(getCommunityPosterOverview(ctx.workspaceId, 25));
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/community-poster/generate', async (req, res) => {
  const ctx = getSessionContext(req);
  const body = (req.body || {}) as {
    postType?: 'POLL' | 'IMAGE_TEASER';
    pillarName?: string;
    videoTitle?: string;
    scheduledDate?: string;
  };
  try {
    const post = await generateStandaloneCommunityPostForSlot({
      workspaceId: ctx.workspaceId,
      postType: body.postType === 'IMAGE_TEASER' ? 'IMAGE_TEASER' : 'POLL',
      pillarName: body.pillarName,
      videoTitle: body.videoTitle,
      scheduledDate: body.scheduledDate,
    });
    res.status(201).json({
      post,
      communityPoster: getCommunityPosterOverview(ctx.workspaceId, 20),
    });
  } catch (err: unknown) {
    if (err instanceof QuotaPausedError) {
      res.status(429).json({ error: err.message, code: 'QUOTA_PAUSED' });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/community-poster/:id/publish', async (req, res) => {
  const ctx = getSessionContext(req);
  const postId = String(req.params.id || '').trim();
  if (!postId) {
    res.status(400).json({ error: 'Community post ID is required.' });
    return;
  }
  try {
    const result = await publishCommunityPostById(ctx.workspaceId, postId);
    res.json({
      result,
      communityPoster: getCommunityPosterOverview(ctx.workspaceId, 20),
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// =========================================================================
// AI VERTICAL SHORTS RETENTION REMIXER (3-5 VARIATIONS FROM LIBRARY)
// =========================================================================
apiRouter.get('/growth/shorts-remixer/sources', async (req, res) => {
  try {
    const ctx = getSessionContext(req);
    const channelId = typeof req.query.channelId === 'string' ? req.query.channelId.trim() : undefined;
    const sources = await listHighPerformingLibraryCandidates(ctx.workspaceId, channelId);
    res.json({ sources });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/growth/shorts-remixer/analyze', async (req, res) => {
  const ctx = getSessionContext(req);
  const body = (req.body || {}) as { sourceVideoId?: string; clipCount?: number };
  const sourceVideoId = String(body.sourceVideoId || '').trim();
  if (!sourceVideoId) {
    res.status(400).json({ error: 'sourceVideoId is required.' });
    return;
  }

  const videoCheck = db
    .prepare('SELECT id, workspace_id FROM videos WHERE id = ?')
    .get(sourceVideoId) as { id: string; workspace_id: string } | undefined;
  if (!videoCheck) {
    res.status(404).json({ error: 'Source video not found.' });
    return;
  }
  if (videoCheck.workspace_id !== ctx.workspaceId) {
    res.status(403).json({ error: 'Access denied: video belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
    return;
  }

  try {
    const analysis = await analyzeVideoForRetentionShorts({
      workspaceId: ctx.workspaceId,
      sourceVideoId,
      clipCount: body.clipCount,
    });
    res.json(analysis);
  } catch (err: unknown) {
    if (err instanceof QuotaPausedError) {
      res.status(429).json({
        error: err.message,
        code: 'GOOGLE_AI_CAPACITY_REACHED',
        retryAfterAt: err.retryAfterAt,
        resetVerified: err.resetVerified,
      });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/growth/shorts-remixer/generate', async (req, res) => {
  const ctx = getSessionContext(req);
  const body = (req.body || {}) as {
    sourceVideoId?: string;
    variations?: ShortsRemixVariationPlan[];
  };
  const sourceVideoId = String(body.sourceVideoId || '').trim();
  if (!sourceVideoId) {
    res.status(400).json({ error: 'sourceVideoId is required.' });
    return;
  }
  if (!Array.isArray(body.variations) || body.variations.length === 0) {
    res.status(400).json({ error: 'Select at least 1 clip variation to render.' });
    return;
  }

  const videoCheck = db
    .prepare('SELECT id, workspace_id, channel_id FROM videos WHERE id = ?')
    .get(sourceVideoId) as { id: string; workspace_id: string; channel_id: string } | undefined;
  if (!videoCheck) {
    res.status(404).json({ error: 'Source video not found.' });
    return;
  }
  if (videoCheck.workspace_id !== ctx.workspaceId) {
    res.status(403).json({ error: 'Access denied: video belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
    return;
  }

  try {
    const result = await generateVerticalShortsVariations({
      workspaceId: ctx.workspaceId,
      sourceVideoId,
      variations: body.variations,
    });
    if (result.generatedCount > 0) {
      refreshChannelLearningProfile(videoCheck.channel_id, ctx.workspaceId);
    }
    res.status(201).json(result);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// =========================================================================
// GAMING & LIVE STREAMING STUDIO
// =========================================================================
apiRouter.get('/gaming/hardware', async (_req, res) => {
  res.json(await probeGamingHardwareAndEncoders());
});

apiRouter.get('/gaming/profiles', (req, res) => {
  const ctx = getSessionContext(req);
  const rows = db
    .prepare(`SELECT * FROM gaming_profiles WHERE workspace_id IN ('ws-founder', ?) ORDER BY genre ASC`)
    .all(ctx.workspaceId);
  res.json(rows);
});

apiRouter.get('/gaming/recordings', (req, res) => {
  const ctx = getSessionContext(req);
  const rows = db
    .prepare('SELECT * FROM gaming_recordings WHERE workspace_id = ? ORDER BY created_at DESC')
    .all(ctx.workspaceId);
  res.json(rows);
});

apiRouter.post('/gaming/recordings/upload', mediaUpload.single('file'), async (req, res) => {
  const ctx = getSessionContext(req);
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'Gameplay MP4 recording file is required under field "file".' });
    return;
  }
  try {
    const body = (req.body || {}) as {
      title?: string;
      gameTitle?: string;
      genre?: string;
      channelId?: string;
      profileId?: string;
    };
    const id = `grec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const destDir = path.join(STORAGE_PATHS.gameplay, ctx.workspaceId);
    fs.mkdirSync(destDir, { recursive: true });
    const ext = path.extname(file.originalname || '') || '.mp4';
    const destPath = path.join(destDir, `${id}${ext.toLowerCase()}`);
    fs.renameSync(file.path, destPath);

    const analysis = await analyzeGameplayHighlights({ filePath: destPath });
    const channelRow =
      (body.channelId
        ? db.prepare('SELECT id FROM channels WHERE id = ? AND workspace_id = ?').get(body.channelId, ctx.workspaceId)
        : db.prepare('SELECT id FROM channels WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1').get(ctx.workspaceId)) as
        | { id: string }
        | undefined;

    db.prepare(`
      INSERT INTO gaming_recordings (
        id, workspace_id, channel_id, profile_id, title, game_title, genre, source_type,
        file_path, duration_sec, width, height, file_size_bytes, highlights_json, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'upload', ?, ?, ?, ?, ?, ?, 'analyzed')
    `).run(
      id,
      ctx.workspaceId,
      channelRow?.id || 'ch-tech-explained',
      body.profileId || null,
      (body.title || file.originalname || 'Gameplay Capture').trim(),
      (body.gameTitle || 'Gameplay Session').trim(),
      body.genre || 'Action',
      destPath,
      analysis.durationSec,
      analysis.width,
      analysis.height,
      analysis.fileSizeBytes,
      JSON.stringify(analysis.highlights)
    );

    res.status(201).json(db.prepare('SELECT * FROM gaming_recordings WHERE id = ?').get(id));
  } catch (err: unknown) {
    try {
      if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
    } catch {
      // ignore
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/gaming/recordings/:id/render', async (req, res) => {
  const ctx = getSessionContext(req);
  try {
    const { format, highlightIds, title, channelId } = (req.body || {}) as {
      format?: 'short' | 'long';
      highlightIds?: string[];
      title?: string;
      channelId?: string;
    };
    const rec = db
      .prepare('SELECT channel_id FROM gaming_recordings WHERE id = ? AND workspace_id = ?')
      .get(req.params.id, ctx.workspaceId) as { channel_id: string } | undefined;
    if (!rec) {
      res.status(404).json({ error: 'Gameplay recording not found in workspace.' });
      return;
    }
    const rendered = await renderGameplayHighlightToVideo({
      workspaceId: ctx.workspaceId,
      recordingId: req.params.id,
      channelId: channelId || rec.channel_id,
      format: format === 'long' ? 'long' : 'short',
      highlightIds,
      title,
    });
    res.status(201).json({
      ...rendered,
      video: db.prepare('SELECT * FROM videos WHERE id = ?').get(rendered.videoId),
    });
  } catch (err: unknown) {
    if (err instanceof ProductionLimitExceededError) {
      res.status(429).json({ error: err.message, code: 'PRODUCTION_LIMIT_REACHED', limitsStatus: err.status });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/gaming/obs/query', async (req, res) => {
  const { url, password, command } = (req.body || {}) as {
    url?: string;
    password?: string;
    command?: 'status' | 'start_record' | 'stop_record' | 'start_stream' | 'stop_stream';
  };
  const result = await queryObsWebSocketV5({
    url: url || 'ws://127.0.0.1:4455',
    password,
    command: command || 'status',
  });
  res.json(result);
});

apiRouter.get('/gaming/streams', (req, res) => {
  const ctx = getSessionContext(req);
  res.json(
    db
      .prepare('SELECT * FROM live_streams WHERE workspace_id = ? ORDER BY created_at DESC')
      .all(ctx.workspaceId)
  );
});

apiRouter.post('/gaming/streams', (req, res) => {
  const ctx = getSessionContext(req);
  const { channelId, title, description, gameTitle, genre, privacyStatus, scheduledStartAt, obsScene } = (req.body || {}) as {
    channelId?: string;
    title?: string;
    description?: string;
    gameTitle?: string;
    genre?: string;
    privacyStatus?: string;
    scheduledStartAt?: string;
    obsScene?: string;
  };
  if (!title?.trim()) {
    res.status(400).json({ error: 'Stream broadcast title is required.' });
    return;
  }
  let resolvedChannelId = '';
  if (channelId) {
    const ch = db.prepare('SELECT id, workspace_id FROM channels WHERE id = ?').get(channelId) as
      | { id: string; workspace_id: string }
      | undefined;
    if (!ch) {
      res.status(404).json({ error: 'Channel not found.' });
      return;
    }
    if (ch.workspace_id !== ctx.workspaceId) {
      res.status(403).json({ error: 'Access denied: channel belongs to another workspace.', code: 'WORKSPACE_FORBIDDEN' });
      return;
    }
    resolvedChannelId = ch.id;
  } else {
    const firstCh = db
      .prepare('SELECT id FROM channels WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1')
      .get(ctx.workspaceId) as { id: string } | undefined;
    if (!firstCh) {
      res.status(404).json({ error: 'No channel found in workspace.' });
      return;
    }
    resolvedChannelId = firstCh.id;
  }
  const id = `live-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  db.prepare(`
    INSERT INTO live_streams (
      id, workspace_id, channel_id, title, description, game_title, genre,
      privacy_status, scheduled_start_at, obs_scene, approved_to_publish, approved_to_go_live, stream_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'draft')
  `).run(
    id,
    ctx.workspaceId,
    resolvedChannelId,
    title.trim(),
    (description || '').trim(),
    (gameTitle || '').trim(),
    genre || 'Action',
    privacyStatus || 'unlisted',
    scheduledStartAt || null,
    obsScene || 'Main Gameplay'
  );
  res.status(201).json(db.prepare('SELECT * FROM live_streams WHERE id = ?').get(id));
});

apiRouter.post('/gaming/streams/:id/approve', (req, res) => {
  const ctx = getSessionContext(req);
  const { approvedToPublish, approvedToGoLive, rtmpConfigured } = (req.body || {}) as {
    approvedToPublish?: boolean;
    approvedToGoLive?: boolean;
    rtmpConfigured?: boolean;
  };
  const existing = db
    .prepare('SELECT * FROM live_streams WHERE id = ? AND workspace_id = ?')
    .get(req.params.id, ctx.workspaceId) as { id: string; approved_to_publish: number; approved_to_go_live: number; rtmp_configured: number } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Stream staging entry not found.' });
    return;
  }
  const pub = approvedToPublish !== undefined ? (approvedToPublish ? 1 : 0) : existing.approved_to_publish;
  const goLive = approvedToGoLive !== undefined ? (approvedToGoLive ? 1 : 0) : existing.approved_to_go_live;
  const rtmp = rtmpConfigured !== undefined ? (rtmpConfigured ? 1 : 0) : existing.rtmp_configured;
  const status = pub === 1 && goLive === 1 ? 'ready' : 'draft';
  db.prepare(`
    UPDATE live_streams
    SET approved_to_publish = ?, approved_to_go_live = ?, rtmp_configured = ?, stream_status = ?, updated_at = datetime('now')
    WHERE id = ? AND workspace_id = ?
  `).run(pub, goLive, rtmp, status, req.params.id, ctx.workspaceId);
  res.json(db.prepare('SELECT * FROM live_streams WHERE id = ?').get(req.params.id));
});

// =========================================================================
// 365-DAY AUTONOMOUS YOUTUBE CONTENT & UPLOAD CALENDAR
// =========================================================================
apiRouter.get('/calendar-365', (req: Request, res: Response) => {
  const ctx = getSessionContext(req);
  res.json(get365CalendarView(ctx.workspaceId));
});

apiRouter.post('/calendar-365/generate', (req: Request, res: Response) => {
  const ctx = getSessionContext(req);
  const { forceRegenerate, channelIds, productionType } = (req.body || {}) as {
    forceRegenerate?: boolean;
    channelIds?: string[];
    productionType?: 'video' | 'audio_kit';
  };
  ensure365CalendarForWorkspace(ctx.workspaceId, {
    forceRegenerate: Boolean(forceRegenerate),
    channelIds: Array.isArray(channelIds) && channelIds.length > 0 ? channelIds : undefined,
    productionType: productionType === 'audio_kit' ? 'audio_kit' : 'video',
  });
  res.json(get365CalendarView(ctx.workspaceId));
});

apiRouter.post('/calendar-365/:id/produce', (req: Request, res: Response) => {
  const ctx = getSessionContext(req);
  const slot = db
    .prepare('SELECT * FROM release_calendar WHERE id = ? AND workspace_id = ?')
    .get(req.params.id, ctx.workspaceId) as ReleaseCalendarSlot | undefined;

  if (!slot) {
    res.status(404).json({ error: 'Calendar slot not found in workspace.' });
    return;
  }

  const channel = db
    .prepare('SELECT * FROM channels WHERE id = ? AND workspace_id = ?')
    .get(slot.channel_id, ctx.workspaceId) as
    | (ChannelRecord & { production_mode?: string })
    | undefined;

  if (!channel) {
    res.status(404).json({ error: 'Target channel not found.' });
    return;
  }

  const { assetMode } = (req.body || {}) as { assetMode?: 'video' | 'audio_kit' };
  const resolvedAssetMode: 'video' | 'audio_kit' =
    assetMode === 'audio_kit' || (!assetMode && slot.production_type === 'audio_kit')
      ? 'audio_kit'
      : 'video';

  try {
    const jobId = enqueueProductionJob({
      workspaceId: ctx.workspaceId,
      channelId: channel.id,
      topicId: slot.topic_id || null,
      editingOptions: { patternSeed: slot.day_number },
      title: slot.title,
      format: slot.format === 'short' ? 'short' : 'long',
      targetDurationSec:
        slot.format === 'short'
          ? Math.min(55, Math.max(35, channel.short_duration_min || 45))
          : Math.min(480, Math.max(240, channel.long_duration_min || 300)),
      productionMode: channel.production_mode || 'economy',
      assetMode: resolvedAssetMode,
      voiceName: channel.voice_name || 'Charon',
      burnCaptions: true,
    });

    db.prepare(
      `UPDATE release_calendar SET status = 'queued', job_id = ?, production_type = ? WHERE id = ?`
    ).run(jobId, resolvedAssetMode, slot.id);

    const updated = db.prepare('SELECT * FROM release_calendar WHERE id = ?').get(slot.id);
    res.status(201).json({ jobId, slot: updated });
  } catch (err: unknown) {
    if (err instanceof ProductionLimitExceededError) {
      res.status(429).json({
        error: err.message,
        code: 'PRODUCTION_LIMIT_REACHED',
        limitsStatus: err.status,
      });
      return;
    }
    if (err instanceof QuotaPausedError) {
      res.status(429).json({
        error: err.message,
        code: 'GOOGLE_AI_CAPACITY_REACHED',
        retryAfterAt: err.retryAfterAt,
        resetVerified: err.resetVerified,
      });
      return;
    }
    if (err instanceof DuplicateVideoError) {
      db.prepare(`UPDATE release_calendar SET status = 'skipped' WHERE id = ?`).run(slot.id);
      res.status(409).json({
        error: err.message,
        code: err.code,
        matchedTitle: err.matchedTitle,
      });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/calendar-365/export-csv', (req: Request, res: Response) => {
  const ctx = getSessionContext(req);
  const csvText = buildCalendar365Csv(ctx.workspaceId);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', 'attachment; filename="tubamintai-365-day-youtube-schedule.csv"');
  res.send(csvText);
});

// =========================================================================
// STICKMAN & CARTOON ANIMATION PRODUCER STUDIO
// =========================================================================
interface SavedStickmanPackRecord {
  id: string;
  nicheOrTopic: string;
  cartoonStyle: '2d_stickman' | 'whiteboard_cartoon' | 'flat_cartoon' | 'comic_storybook';
  format: 'long' | 'short';
  videoCount: number;
  modelUsed: string;
  createdAt: string;
  videos: StickmanVideoPackItem[];
}

apiRouter.get('/stickman/packs', (req: Request, res: Response) => {
  const ctx = getSessionContext(req);
  const packs = getSetting<SavedStickmanPackRecord[]>(`stickman_packs_${ctx.workspaceId}`, []);
  res.json({ packs });
});

apiRouter.post('/stickman/generate-pack', async (req: Request, res: Response) => {
  const ctx = getSessionContext(req);
  const body = (req.body || {}) as {
    nicheOrTopic?: string;
    videoCount?: number;
    cartoonStyle?: '2d_stickman' | 'whiteboard_cartoon' | 'flat_cartoon' | 'comic_storybook';
    format?: 'long' | 'short';
    focusAngles?: string;
  };
  const nicheOrTopic = String(body.nicheOrTopic || '').trim();
  if (!nicheOrTopic) {
    res.status(400).json({ error: 'Please enter a niche or topic for your stickman/cartoon batch.' });
    return;
  }

  const videoCount = Math.max(1, Math.min(5, Number(body.videoCount || 3)));
  const cartoonStyle = body.cartoonStyle || '2d_stickman';
  const format = body.format === 'short' ? 'short' : 'long';

  try {
    const excludeTitles = getWorkspaceExistingTitles(ctx.workspaceId).map((e) => e.title);
    const generated = await generateStickmanProductionPack({
      nicheOrTopic,
      videoCount,
      cartoonStyle,
      format,
      focusAngles: body.focusAngles,
      excludeTitles,
    });
    const record: SavedStickmanPackRecord = {
      id: `stk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nicheOrTopic,
      cartoonStyle,
      format,
      videoCount: generated.videos.length,
      modelUsed: generated.modelUsed,
      createdAt: new Date().toISOString(),
      videos: generated.videos,
    };
    const existing = getSetting<SavedStickmanPackRecord[]>(`stickman_packs_${ctx.workspaceId}`, []);
    const updated = [record, ...existing].slice(0, 12);
    setSetting(`stickman_packs_${ctx.workspaceId}`, updated);
    res.status(201).json({ pack: record, packs: updated });
  } catch (err: unknown) {
    if (err instanceof QuotaPausedError) {
      res.status(429).json({
        error: err.message,
        code: 'GOOGLE_AI_CAPACITY_REACHED',
        retryAfterAt: err.retryAfterAt,
      });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/stickman/produce-videos', (req: Request, res: Response) => {
  const ctx = getSessionContext(req);
  const body = (req.body || {}) as {
    channelId?: string;
    createStickmanChannelIfMissing?: boolean;
    cartoonStyle?: '2d_stickman' | 'whiteboard_cartoon' | 'flat_cartoon' | 'comic_storybook';
    format?: 'long' | 'short';
    assetMode?: 'video' | 'audio_kit';
    items?: StickmanVideoPackItem[];
  };

  if (!Array.isArray(body.items) || body.items.length === 0) {
    res.status(400).json({ error: 'Select at least 1 stickman production pack video to render.' });
    return;
  }

  let channel = (
    body.channelId
      ? db.prepare('SELECT * FROM channels WHERE id = ? AND workspace_id = ?').get(body.channelId, ctx.workspaceId)
      : undefined
  ) as (ChannelRecord & { production_mode?: string }) | undefined;

  if (!channel && body.createStickmanChannelIfMissing) {
    const newChId = `ch-stickman-${Date.now().toString(36)}`;
    db.prepare(`
      INSERT INTO channels (
        id, workspace_id, name, niche, niche_style, description, target_audience, language, region,
        categories_json, voice_name, voice_accent, voice_speed, voice_tone, visual_style,
        primary_color, secondary_color, long_duration_min, long_duration_max, short_duration_min, short_duration_max,
        long_per_week, shorts_per_week
      ) VALUES (?, ?, 'Stickman Stories Studio', 'Stickman & Cartoon Animation', 'animation',
        'Original 2D minimalist stickman storytelling explaining psychology, money, tech, and life truths.',
        'Curious global learners aged 16-40', 'English', 'Global',
        '["Stickman Storytelling","Visual Explainers","Original Cartoons"]', 'Puck', 'Neutral Clear', 1.04,
        'Expressive witty cartoon storyteller', '2D minimalist stickman animation on clean off-white textured background',
        '#DC2626', '#2563EB', 90, 240, 45, 65, 3, 7)
    `).run(newChId, ctx.workspaceId);
    channel = db.prepare('SELECT * FROM channels WHERE id = ?').get(newChId) as ChannelRecord & { production_mode?: string };
  }

  if (!channel) {
    channel = db
      .prepare('SELECT * FROM channels WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1')
      .get(ctx.workspaceId) as (ChannelRecord & { production_mode?: string }) | undefined;
  }

  if (!channel) {
    res.status(404).json({ error: 'No channel found in workspace.' });
    return;
  }

  const format: 'long' | 'short' = body.format === 'short' ? 'short' : 'long';
  const useStickmanTheme = !body.cartoonStyle || body.cartoonStyle === '2d_stickman' || body.cartoonStyle === 'whiteboard_cartoon';
  const queuedJobs: Array<{ jobId: string; title: string; scriptId: string }> = [];
  const stoppedReasons: string[] = [];

  for (let i = 0; i < body.items.length; i++) {
    const item = body.items[i];
    const title = (item.viralTitleOptions?.[0] || `Stickman Episode ${i + 1}`).trim();
    const dup = findDuplicateProductionMatch(ctx.workspaceId, title);
    if (dup) {
      stoppedReasons.push(dup.reason);
      continue;
    }
    const scenes = (item.sceneBySceneAnimationPrompts || []).map((sc, sIdx) => ({
      scene_number: sc.sceneNumber || sIdx + 1,
      narration: sc.narrationSegment || '',
      visual_description: `${sc.sceneTitle}. ${item.characterLockDescription}`.trim(),
      visual_prompt: sc.visualPrompt,
      visual_layout: useStickmanTheme ? 'stickman_scene' : 'illustrated_story',
      visual_theme: useStickmanTheme ? 'stickman_paper' : sIdx % 2 === 0 ? 'royal_violet' : 'sunrise_gold',
      scene_badge: (sc.sceneTitle || `SCENE ${sIdx + 1}`).toUpperCase().slice(0, 28),
      diagram_points: (sc.diagramPoints || []).slice(0, 3),
      approximate_duration_sec: Math.max(6, Math.round((sc.narrationSegment || '').split(/\s+/).length / 2.25)),
      transition: 'fade',
      subtitle_text: sc.sceneTitle || title,
    }));

    const totalSec = Math.max(45, scenes.reduce((sum, s) => sum + s.approximate_duration_sec, 0));
    const scriptId = `scr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const topicId = `top-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    db.prepare(`
      INSERT INTO topics (
        id, workspace_id, channel_id, title, angle, format, category, status,
        relevance_score, originality_score, interest_score, overall_score, monetisation_score
      ) VALUES (?, ?, ?, ?, ?, ?, 'Stickman Animation', 'in_production', 90, 94, 90, 91, 90)
    `).run(topicId, ctx.workspaceId, channel.id, title, item.characterLockDescription.slice(0, 140), format);

    const metadataPayload = {
      suggested_title: title,
      description: item.youtubeDescription || '',
      keywords: (item.tagsAndKeywords || []).slice(0, 10),
      tags: item.tagsAndKeywords || [],
      hashtags: (item.tagsAndKeywords || []).filter((t) => t.startsWith('#')).slice(0, 5),
      chapters: scenes.map((sc, idx) => ({
        timestamp: `0:${String(idx * 10).padStart(2, '0')}`,
        title: sc.subtitle_text,
      })),
    };

    db.prepare(`
      INSERT INTO scripts (
        id, workspace_id, channel_id, topic_id, title, format, script_type, target_duration_sec,
        hook, intro, conclusion, cta, full_text, scenes_json, metadata_json, status
      ) VALUES (?, ?, ?, ?, ?, ?, '2D Stickman Animation', ?, ?, '', '', '', ?, ?, ?, 'in_production')
    `).run(
      scriptId,
      ctx.workspaceId,
      channel.id,
      topicId,
      title,
      format,
      totalSec,
      scenes[0]?.narration || '',
      item.voiceoverScript || scenes.map((s) => s.narration).join('\n\n'),
      JSON.stringify(scenes),
      JSON.stringify(metadataPayload)
    );

    try {
      const jobId = enqueueProductionJob({
        workspaceId: ctx.workspaceId,
        channelId: channel.id,
        scriptId,
        topicId,
        title,
        format,
        targetDurationSec: totalSec,
        productionMode: channel.production_mode || 'economy',
        assetMode: body.assetMode === 'audio_kit' ? 'audio_kit' : 'video',
        voiceName: channel.voice_name || 'Puck',
        burnCaptions: true,
        editingOptions: { patternSeed: i + 1 },
      });
      queuedJobs.push({ jobId, title, scriptId });
    } catch (err: unknown) {
      stoppedReasons.push(err instanceof Error ? err.message : String(err));
      break;
    }
  }

  if (queuedJobs.length === 0) {
    res.status(429).json({
      error: stoppedReasons[0] || 'Could not queue stickman videos due to daily or AI capacity limits.',
      code: 'STICKMAN_QUEUE_BLOCKED',
    });
    return;
  }

  res.status(201).json({
    ok: true,
    channelId: channel.id,
    channelName: channel.name,
    queuedCount: queuedJobs.length,
    queuedJobs,
    partialWarning: stoppedReasons[0] || null,
  });
});


