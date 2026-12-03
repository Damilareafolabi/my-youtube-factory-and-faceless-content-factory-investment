import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { DATA_DIR, db } from '../db.js';
import { decryptOAuthToken, encryptOAuthToken } from './growth.js';
import { FINANCE_EDUCATIONAL_DISCLAIMER } from './gemini.js';
import { getCalendarBoundaries, getProductionLimitsConfig } from './limits.js';
import { attachYouTubeVideoToCommunityPost } from './communityPoster.js';

export const YOUTUBE_UPLOAD_LOG_FILE = path.join(DATA_DIR, 'youtube_upload_log.json');
export const QUOTA_UNITS_VIDEO_INSERT = 1600;
export const QUOTA_UNITS_THUMBNAIL_SET = 50;

export type YouTubePrivacyOption = 'scheduled' | 'private' | 'unlisted' | 'public';

export interface YouTubeUploadResult {
  ok: boolean;
  videoId: string;
  youtubeVideoId: string;
  youtubeUrl: string;
  status: 'scheduled' | 'published' | 'private' | 'unlisted';
  privacyStatusSent: 'private' | 'unlisted' | 'public';
  scheduledForWat: string | null;
  scheduledPublishAtUtc: string | null;
  categoryId: string;
  quotaUnitsSpent: number;
  retryAttempts: number;
  thumbnailUploaded: boolean;
  thumbnailWarning?: string;
  playlistAdded?: string | null;
  funnelCommentPosted?: boolean;
  localFileCleaned?: boolean;
}

interface EnvTokenCache {
  accessToken: string;
  expiresAtMs: number;
}

let cachedEnvAccessToken: EnvTokenCache | null = null;

function readEnvCredentials() {
  const clientId = (process.env.YOUTUBE_CLIENT_ID || process.env.CLIENT_ID || '').trim();
  const clientSecret = (process.env.YOUTUBE_CLIENT_SECRET || process.env.CLIENT_SECRET || '').trim();
  const refreshToken = (process.env.YOUTUBE_REFRESH_TOKEN || process.env.REFRESH_TOKEN || '').trim();
  const rawPrivacy = (process.env.YOUTUBE_DEFAULT_PRIVACY || 'private').trim().toLowerCase();
  const defaultPrivacy: YouTubePrivacyOption =
    rawPrivacy === 'unlisted' || rawPrivacy === 'scheduled' || rawPrivacy === 'public'
      ? rawPrivacy
      : 'private';
  const publishHourUtc = Math.max(
    0,
    Math.min(23, Number(process.env.YOUTUBE_PUBLISH_HOUR_UTC || 14))
  );
  const dailyQuotaLimit = Math.max(
    1600,
    Number(process.env.YOUTUBE_DAILY_QUOTA_LIMIT || 10000)
  );
  return {
    clientId,
    clientSecret,
    refreshToken,
    defaultPrivacy,
    publishHourUtc,
    dailyQuotaLimit,
  };
}

export function getEnvOAuthReadiness() {
  const env = readEnvCredentials();
  return {
    hasClientId: Boolean(env.clientId),
    hasClientSecret: Boolean(env.clientSecret),
    hasEnvRefreshToken: Boolean(env.refreshToken),
    silentEnvAuthReady: Boolean(env.clientId && env.clientSecret && env.refreshToken),
    defaultPrivacy: env.defaultPrivacy,
    publishHourUtc: env.publishHourUtc,
    publishHourWat: (env.publishHourUtc + 1) % 24,
    dailyQuotaLimit: env.dailyQuotaLimit,
  };
}

function getTodayQuotaDateUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getYouTubeDailyQuotaStatus() {
  const { dailyQuotaLimit } = readEnvCredentials();
  const quotaDateUtc = getTodayQuotaDateUtc();
  const row = db
    .prepare(`SELECT * FROM youtube_quota_daily WHERE quota_date_utc = ?`)
    .get(quotaDateUtc) as
    | {
        quota_date_utc: string;
        units_used: number;
        quota_limit: number;
        uploads_count: number;
        thumbnails_count: number;
        updated_at: string;
      }
    | undefined;

  const unitsUsed = row?.units_used || 0;
  const remainingUnits = Math.max(0, dailyQuotaLimit - unitsUsed);

  return {
    quotaDateUtc,
    unitsUsed,
    quotaLimit: dailyQuotaLimit,
    remainingUnits,
    uploadsToday: row?.uploads_count || 0,
    thumbnailsToday: row?.thumbnails_count || 0,
    unitsPerUpload: QUOTA_UNITS_VIDEO_INSERT,
    maxUploadsPerDay: Math.floor(dailyQuotaLimit / QUOTA_UNITS_VIDEO_INSERT),
    canUploadVideo: remainingUnits >= QUOTA_UNITS_VIDEO_INSERT,
  };
}

function recordYouTubeQuotaSpent(unitsDelta: number, kind: 'upload' | 'thumbnail') {
  const { dailyQuotaLimit } = readEnvCredentials();
  const quotaDateUtc = getTodayQuotaDateUtc();
  db.prepare(
    `INSERT INTO youtube_quota_daily (quota_date_utc, units_used, quota_limit, uploads_count, thumbnails_count, updated_at)
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(quota_date_utc) DO UPDATE SET
       units_used = units_used + excluded.units_used,
       quota_limit = excluded.quota_limit,
       uploads_count = uploads_count + excluded.uploads_count,
       thumbnails_count = thumbnails_count + excluded.thumbnails_count,
       updated_at = datetime('now')`
  ).run(
    quotaDateUtc,
    unitsDelta,
    dailyQuotaLimit,
    kind === 'upload' ? 1 : 0,
    kind === 'thumbnail' ? 1 : 0
  );
}

function appendJsonUploadLog(entry: Record<string, unknown>) {
  try {
    let existing: Array<Record<string, unknown>> = [];
    if (fs.existsSync(YOUTUBE_UPLOAD_LOG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(YOUTUBE_UPLOAD_LOG_FILE, 'utf-8')) as unknown;
      if (Array.isArray(parsed)) existing = parsed as Array<Record<string, unknown>>;
    }
    const next = [entry, ...existing].slice(0, 200);
    fs.mkdirSync(path.dirname(YOUTUBE_UPLOAD_LOG_FILE), { recursive: true });
    fs.writeFileSync(YOUTUBE_UPLOAD_LOG_FILE, JSON.stringify(next, null, 2), 'utf-8');
  } catch {
    // Non-fatal file log error
  }
}

function shiftDateDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + delta, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

/**
 * Converts a YYYY-MM-DD date + HH:MM time in Africa/Lagos (UTC+1) into ISO-8601 UTC.
 * Example: 15:00 WAT -> 14:00:00Z (peak US East morning / UK afternoon overlap).
 */
export function watScheduleToIsoUtc(dateStr: string, hhmmWat?: string): string {
  const env = readEnvCredentials();
  const fallbackWat = `${String((env.publishHourUtc + 1) % 24).padStart(2, '0')}:00`;
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = (hhmmWat || fallbackWat).split(':').map(Number);
  const utcMs = Date.UTC(y, (m || 1) - 1, d || 1, (Number.isFinite(hh) ? hh : env.publishHourUtc + 1) - 1, Number.isFinite(mm) ? mm : 0, 0);
  const minFutureMs = Date.now() + 15 * 60 * 1000;
  const finalMs = Math.max(utcMs, minFutureMs);
  return new Date(finalMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function findNextAvailableYouTubeScheduleSlot(
  workspaceId: string,
  channelId: string,
  format: 'long' | 'short',
  excludeSlotKeys?: Set<string>
): { scheduleDate: string; publishTimeWat: string } {
  const env = readEnvCredentials();
  const peakWatTime = `${String((env.publishHourUtc + 1) % 24).padStart(2, '0')}:00`;
  const limits = getProductionLimitsConfig();
  const tz = limits.timezone || 'Africa/Lagos';
  const todayDate = getCalendarBoundaries(new Date(), tz).todayDate;
  const tomorrowDate = shiftDateDays(todayDate, 1);

  const alreadyTaken = new Set<string>(
    (
      db
        .prepare(
          `SELECT youtube_scheduled_for FROM videos
           WHERE workspace_id = ? AND youtube_scheduled_for IS NOT NULL AND youtube_scheduled_for != ''`
        )
        .all(workspaceId) as Array<{ youtube_scheduled_for: string }>
    ).map((r) => r.youtube_scheduled_for.trim())
  );

  const futureCalendarSlots = db
    .prepare(
      `SELECT scheduled_date, upload_time_wat, format
       FROM release_calendar
       WHERE workspace_id = ? AND scheduled_date >= ?
       ORDER BY scheduled_date ASC, upload_time_wat ASC
       LIMIT 180`
    )
    .all(workspaceId, tomorrowDate) as Array<{
    scheduled_date: string;
    upload_time_wat: string;
    format: 'long' | 'short';
  }>;

  for (const s of futureCalendarSlots) {
    if (s.format !== format) continue;
    const t = s.upload_time_wat || peakWatTime;
    const key = `${s.scheduled_date} ${t} WAT`;
    if (!alreadyTaken.has(key) && !excludeSlotKeys?.has(key)) {
      return { scheduleDate: s.scheduled_date, publishTimeWat: t };
    }
  }

  const defaultTime = channelId === 'ch-finance-wealth' ? peakWatTime : format === 'short' ? peakWatTime : '15:00';
  for (let offset = 1; offset <= 365; offset++) {
    const dateCandidate = shiftDateDays(todayDate, offset);
    const key = `${dateCandidate} ${defaultTime} WAT`;
    if (!alreadyTaken.has(key) && !excludeSlotKeys?.has(key)) {
      return { scheduleDate: dateCandidate, publishTimeWat: defaultTime };
    }
  }

  return { scheduleDate: tomorrowDate, publishTimeWat: defaultTime };
}

async function refreshWithEnvToken(): Promise<string> {
  const env = readEnvCredentials();
  if (!env.clientId || !env.clientSecret || !env.refreshToken) {
    throw new Error('Environment YOUTUBE_REFRESH_TOKEN is not configured.');
  }
  if (cachedEnvAccessToken && Date.now() < cachedEnvAccessToken.expiresAtMs - 90_000) {
    return cachedEnvAccessToken.accessToken;
  }

  const resp = await fetchWithBackoff(
    () =>
      fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: env.clientId,
          client_secret: env.clientSecret,
          refresh_token: env.refreshToken,
          grant_type: 'refresh_token',
        }),
      }),
    'OAuth2 refresh_token exchange'
  );

  if (!resp.response.ok) {
    const errTxt = await resp.response.text();
    throw new Error(`YouTube env refresh token exchange failed (${resp.response.status}): ${errTxt.slice(0, 200)}`);
  }

  const data = (await resp.response.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error('Google OAuth token endpoint did not return an access_token.');
  }

  cachedEnvAccessToken = {
    accessToken: data.access_token,
    expiresAtMs: Date.now() + Number(data.expires_in || 3600) * 1000,
  };
  return data.access_token;
}

export async function getValidYouTubeAccessToken(
  workspaceId: string,
  channelId: string,
  accessTokenOverride?: string
): Promise<{
  accessToken: string;
  authSource: 'override' | 'env_refresh_token' | 'db_oauth';
  youtubeChannelTitle: string;
  youtubeChannelId: string;
  connectionId: string;
}> {
  const override = accessTokenOverride?.trim();
  if (override) {
    return {
      accessToken: override,
      authSource: 'override',
      youtubeChannelTitle: 'Connected YouTube Channel',
      youtubeChannelId: '',
      connectionId: '',
    };
  }

  const conn =
    (db
      .prepare(
        `SELECT * FROM youtube_connections WHERE workspace_id = ? AND channel_id = ? AND connected = 1`
      )
      .get(workspaceId, channelId) as Record<string, unknown> | undefined) ||
    (db
      .prepare(
        `SELECT * FROM youtube_connections WHERE workspace_id = ? AND connected = 1 ORDER BY updated_at DESC LIMIT 1`
      )
      .get(workspaceId) as Record<string, unknown> | undefined);

  const env = readEnvCredentials();
  if (env.clientId && env.clientSecret && env.refreshToken) {
    const token = await refreshWithEnvToken();
    return {
      accessToken: token,
      authSource: 'env_refresh_token',
      youtubeChannelTitle: String(conn?.youtube_channel_title || 'Autonomous YouTube Channel'),
      youtubeChannelId: String(conn?.youtube_channel_id || ''),
      connectionId: String(conn?.id || ''),
    };
  }

  if (!conn) {
    throw new Error(
      'No YouTube OAuth credentials configured. Set YOUTUBE_REFRESH_TOKEN in environment (via npm run youtube:auth) or connect Google Sign-In in YouTube & Growth.'
    );
  }

  const scopes = String(conn.scopes || '');
  if (!scopes.includes('youtube.upload')) {
    throw new Error(
      'Connected YouTube account only has read-only access. Sign in with Google again or configure YOUTUBE_REFRESH_TOKEN.'
    );
  }

  const accessToken = decryptOAuthToken(String(conn.access_token_enc || ''));
  const refreshToken = decryptOAuthToken(String(conn.refresh_token_enc || ''));
  const expiresAtMs = conn.expires_at ? Date.parse(String(conn.expires_at)) : 0;
  const needsRefresh = !accessToken || (expiresAtMs > 0 && Date.now() > expiresAtMs - 90_000);

  if (!needsRefresh && accessToken) {
    return {
      accessToken,
      authSource: 'db_oauth',
      youtubeChannelTitle: String(conn.youtube_channel_title || 'Connected YouTube Channel'),
      youtubeChannelId: String(conn.youtube_channel_id || ''),
      connectionId: String(conn.id),
    };
  }

  if (!refreshToken || !env.clientId || !env.clientSecret) {
    db.prepare(`UPDATE youtube_connections SET last_error = ?, updated_at = datetime('now') WHERE id = ?`).run(
      'Google upload session expired. Refresh Google sign-in or set YOUTUBE_REFRESH_TOKEN.',
      String(conn.id)
    );
    throw new Error(
      'Your Google YouTube upload session expired. Reconnect Google Sign-In or set YOUTUBE_REFRESH_TOKEN.'
    );
  }

  const refreshResp = await fetchWithBackoff(
    () =>
      fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: env.clientId,
          client_secret: env.clientSecret,
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        }),
      }),
    'DB OAuth token refresh'
  );

  if (!refreshResp.response.ok) {
    const errTxt = await refreshResp.response.text();
    db.prepare(`UPDATE youtube_connections SET last_error = ?, updated_at = datetime('now') WHERE id = ?`).run(
      `Token refresh failed: ${errTxt.slice(0, 180)}`,
      String(conn.id)
    );
    throw new Error('YouTube authorization expired. Reconnect your YouTube channel.');
  }

  const refreshed = (await refreshResp.response.json()) as {
    access_token: string;
    expires_in?: number;
  };
  const nextExpiresAt = refreshed.expires_in
    ? new Date(Date.now() + refreshed.expires_in * 1000).toISOString()
    : null;

  db.prepare(
    `UPDATE youtube_connections
     SET access_token_enc = ?, expires_at = ?, token_refreshed_at = datetime('now'), last_error = NULL, updated_at = datetime('now')
     WHERE id = ?`
  ).run(encryptOAuthToken(refreshed.access_token), nextExpiresAt, String(conn.id));

  return {
    accessToken: refreshed.access_token,
    authSource: 'db_oauth',
    youtubeChannelTitle: String(conn.youtube_channel_title || 'Connected YouTube Channel'),
    youtubeChannelId: String(conn.youtube_channel_id || ''),
    connectionId: String(conn.id),
  };
}

/**
 * Exponential backoff retries for transient network exceptions & HTTP 5xx server errors.
 */
async function fetchWithBackoff(
  makeRequest: () => Promise<Response>,
  label: string,
  maxRetries = 3
): Promise<{ response: Response; retryAttempts: number }> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await makeRequest();
      if (response.status >= 500 && response.status < 600 && attempt < maxRetries) {
        const delayMs = 1500 * Math.pow(2, attempt) + Math.floor(Math.random() * 400);
        console.warn(`[YouTubeUploader] ${label} hit HTTP ${response.status}; retrying in ${delayMs}ms (attempt ${attempt + 1}/${maxRetries})`);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      return { response, retryAttempts: attempt };
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        const delayMs = 1500 * Math.pow(2, attempt) + Math.floor(Math.random() * 400);
        console.warn(`[YouTubeUploader] ${label} network error; retrying in ${delayMs}ms (attempt ${attempt + 1}/${maxRetries}):`, err);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`${label} failed after ${maxRetries} retries.`);
}

export function pickYouTubeCategoryId(channelId: string, niche: string): string {
  const hay = (niche || '').toLowerCase();
  if (channelId === 'ch-finance-wealth' || hay.includes('finance') || hay.includes('wealth') || hay.includes('education')) {
    return '27'; // Education — highest advertiser trust for Finance & Educational channels
  }
  if (hay.includes('tech') || hay.includes('ai') || hay.includes('software') || hay.includes('science')) {
    return '28';
  }
  if (hay.includes('gaming') || hay.includes('game')) return '20';
  if (hay.includes('animation') || hay.includes('story') || hay.includes('folktale')) return '1';
  return '27';
}

function buildTrimmedTags(rawTags: unknown): string[] {
  const arr = Array.isArray(rawTags)
    ? rawTags.map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean)
    : [];
  const out: string[] = [];
  let charBudget = 0;
  for (const tag of arr) {
    const clean = tag.slice(0, 40);
    if (!clean) continue;
    if (charBudget + clean.length + 2 > 450) break;
    out.push(clean);
    charBudget += clean.length + 2;
  }
  return out;
}

const playlistIdCache = new Map<string, string>();

async function addVideoToChannelPlaylist(
  accessToken: string,
  channelId: string,
  channelName: string,
  format: 'long' | 'short',
  youtubeVideoId: string
): Promise<string | null> {
  try {
    const playlistTitle =
      format === 'short'
        ? `${channelName || 'Studio'} — Shorts Feed`
        : `${channelName || 'Studio'} — Deep Dives`;
    const cacheKey = `${channelId}:${playlistTitle}`;
    let playlistId = playlistIdCache.get(cacheKey) || '';

    if (!playlistId) {
      const listRes = await fetch(
        'https://www.googleapis.com/youtube/v3/playlists?part=snippet&mine=true&maxResults=25',
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (listRes.ok) {
        const listJson = (await listRes.json()) as {
          items?: Array<{ id?: string; snippet?: { title?: string } }>;
        };
        const found = (listJson.items || []).find(
          (pl) => (pl.snippet?.title || '').toLowerCase() === playlistTitle.toLowerCase()
        );
        if (found?.id) {
          playlistId = found.id;
        }
      }
    }

    if (!playlistId) {
      const createRes = await fetch(
        'https://www.googleapis.com/youtube/v3/playlists?part=snippet,status',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            snippet: {
              title: playlistTitle,
              description: `Automated ${format === 'short' ? 'Shorts' : 'Long-Form'} playlist for ${channelName}.`,
            },
            status: { privacyStatus: 'public' },
          }),
        }
      );
      if (createRes.ok) {
        const created = (await createRes.json()) as { id?: string };
        playlistId = created.id || '';
      }
    }

    if (!playlistId) return null;
    playlistIdCache.set(cacheKey, playlistId);

    const insertRes = await fetch(
      'https://www.googleapis.com/youtube/v3/playlistItems?part=snippet',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          snippet: {
            playlistId,
            resourceId: {
              kind: 'youtube#video',
              videoId: youtubeVideoId,
            },
          },
        }),
      }
    );
    return insertRes.ok ? playlistTitle : null;
  } catch {
    return null;
  }
}

async function postShortFunnelFirstComment(
  accessToken: string,
  channelId: string,
  format: 'long' | 'short',
  youtubeVideoId: string,
  privacyStatusSent: string
): Promise<boolean> {
  if (format !== 'short' || privacyStatusSent === 'private') return false;
  try {
    const latestLong = db
      .prepare(
        `SELECT title, youtube_video_id
         FROM videos
         WHERE channel_id = ? AND format = 'long' AND youtube_video_id != ''
         ORDER BY COALESCE(youtube_uploaded_at, created_at) DESC
         LIMIT 1`
      )
      .get(channelId) as { title?: string; youtube_video_id?: string } | undefined;

    const waitlistUrl = (process.env.SAAS_WAITLIST_URL || '').trim();
    const commentLines: string[] = [];
    if (latestLong?.youtube_video_id) {
      commentLines.push(
        `Watch the full deep-dive breakdown "${latestLong.title || 'Full Episode'}": https://www.youtube.com/watch?v=${latestLong.youtube_video_id}`
      );
    }
    if (channelId === 'ch-ai-hustle-lab' && waitlistUrl) {
      commentLines.push(`Automate workflows like this 100% hands-free: ${waitlistUrl}`);
    }
    if (commentLines.length === 0) return false;

    const res = await fetch(
      'https://www.googleapis.com/youtube/v3/commentThreads?part=snippet',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          snippet: {
            videoId: youtubeVideoId,
            topLevelComment: {
              snippet: {
                textOriginal: commentLines.join('\n\n'),
              },
            },
          },
        }),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function uploadVideoToYouTube(opts: {
  workspaceId: string;
  videoId: string;
  privacyMode?: YouTubePrivacyOption;
  scheduleDate?: string;
  publishTimeWat?: string;
  accessTokenOverride?: string;
}): Promise<YouTubeUploadResult> {
  const env = readEnvCredentials();
  const video = db
    .prepare(
      `SELECT v.*, COALESCE(c.niche, 'Education') as channel_niche, c.name as channel_name
       FROM videos v
       LEFT JOIN channels c ON c.id = v.channel_id
       WHERE v.id = ? AND v.workspace_id = ?`
    )
    .get(opts.videoId, opts.workspaceId) as Record<string, unknown> | undefined;

  if (!video) {
    throw new Error('Video not found in workspace.');
  }

  const mp4Path = String(video.mp4_path || '');
  if (!mp4Path || !fs.existsSync(mp4Path)) {
    throw new Error('Video MP4 file is missing or this item is audio-only without an MP4 file.');
  }

  // Quota check BEFORE upload
  const quotaStatus = getYouTubeDailyQuotaStatus();
  if (!quotaStatus.canUploadVideo) {
    throw new Error(
      `YouTube Data API daily quota limit reached (${quotaStatus.unitsUsed}/${quotaStatus.quotaLimit} units used today; 1,600 units required per upload). Resets at 00:00 UTC.`
    );
  }

  const channelId = String(video.channel_id || '');
  const channelNiche = String(video.channel_niche || '');
  const format: 'long' | 'short' = String(video.format || 'long') === 'short' ? 'short' : 'long';
  const isFinance =
    channelId === 'ch-finance-wealth' ||
    channelNiche.toLowerCase().includes('finance') ||
    channelNiche.toLowerCase().includes('wealth');

  const { accessToken, authSource } = await getValidYouTubeAccessToken(
    opts.workspaceId,
    channelId,
    opts.accessTokenOverride
  );

  let companion: Record<string, unknown> = {};
  let metaJson: Record<string, unknown> = {};
  let scriptMetaJson: Record<string, unknown> = {};
  let scriptPillar = '';

  try {
    companion = JSON.parse(String(video.companion_json || '{}'));
  } catch {
    companion = {};
  }
  try {
    metaJson = JSON.parse(String(video.metadata_json || '{}'));
  } catch {
    metaJson = {};
  }

  if (video.script_id) {
    const scr = db
      .prepare(`SELECT metadata_json, pillar FROM scripts WHERE id = ?`)
      .get(String(video.script_id)) as { metadata_json?: string; pillar?: string } | undefined;
    if (scr?.pillar) scriptPillar = scr.pillar;
    if (scr?.metadata_json) {
      try {
        scriptMetaJson = JSON.parse(scr.metadata_json);
      } catch {
        scriptMetaJson = {};
      }
    }
  }

  const titleOptions = Array.isArray((metaJson as { youtube_metadata?: { title_options?: string[] } }).youtube_metadata?.title_options)
    ? (metaJson as { youtube_metadata: { title_options: string[] } }).youtube_metadata.title_options
    : Array.isArray((scriptMetaJson as { title_options?: string[] }).title_options)
      ? (scriptMetaJson as { title_options: string[] }).title_options
      : [];

  const chosenTitle = String(
    titleOptions[0] || companion.title || metaJson.suggested_title || video.title || 'Financial Mechanics Explained'
  ).trim();

  // Keep Wealth Mechanics titles crisp (<55 chars); append #Shorts safely only if under limit
  const maxTitleLen = isFinance ? 54 : 100;
  const safeTitle =
    format === 'short' && !/#shorts/i.test(chosenTitle) && chosenTitle.length <= maxTitleLen - 8
      ? `${chosenTitle} #Shorts`
      : chosenTitle.slice(0, maxTitleLen);

  // Build SEO description + mandatory non-advisory disclaimer + hashtags (#Shorts for shorts)
  let baseDesc = String(companion.description || metaJson.description || chosenTitle).trim();
  if (isFinance && !/not financial advice/i.test(baseDesc)) {
    baseDesc = `${baseDesc}\n\n${FINANCE_EDUCATIONAL_DISCLAIMER}`;
  }
  const rawHashtags = Array.isArray(metaJson.hashtags)
    ? metaJson.hashtags.map((h) => String(h).trim()).filter(Boolean)
    : [];
  if (format === 'short' && !rawHashtags.some((h) => /#shorts/i.test(h)) && !/#shorts/i.test(baseDesc)) {
    rawHashtags.push('#Shorts');
  }
  if (rawHashtags.length > 0) {
    const missingTags = rawHashtags.filter((h) => !baseDesc.toLowerCase().includes(h.toLowerCase()));
    if (missingTags.length > 0) {
      baseDesc = `${baseDesc}\n\n${missingTags.join(' ')}`;
    }
  }
  const safeDescription = baseDesc.slice(0, 4900);

  const tags = buildTrimmedTags(companion.tags || metaJson.tags || []);
  const categoryId = pickYouTubeCategoryId(channelId, channelNiche);

  const privacyMode: YouTubePrivacyOption = opts.privacyMode || env.defaultPrivacy;
  const useSchedule = privacyMode === 'scheduled';
  let scheduledForWat: string | null = null;
  let scheduledPublishAtUtc: string | null = null;

  if (useSchedule) {
    const slot =
      opts.scheduleDate && opts.publishTimeWat
        ? { scheduleDate: opts.scheduleDate, publishTimeWat: opts.publishTimeWat }
        : findNextAvailableYouTubeScheduleSlot(opts.workspaceId, channelId, format);
    scheduledForWat = `${slot.scheduleDate} ${slot.publishTimeWat} WAT`;
    scheduledPublishAtUtc = watScheduleToIsoUtc(slot.scheduleDate, slot.publishTimeWat);
  }

  const privacyStatusSent: 'private' | 'unlisted' | 'public' = useSchedule
    ? 'private'
    : privacyMode;

  db.prepare(
    `UPDATE videos SET youtube_upload_status = 'uploading', youtube_upload_error = NULL WHERE id = ?`
  ).run(opts.videoId);

  let totalRetries = 0;
  let quotaSpent = 0;

  try {
    const stat = fs.statSync(mp4Path);
    const bodyMeta = {
      snippet: {
        title: safeTitle,
        description: safeDescription,
        tags,
        categoryId,
        defaultLanguage: 'en',
      },
      status: {
        privacyStatus: privacyStatusSent,
        ...(useSchedule && scheduledPublishAtUtc ? { publishAt: scheduledPublishAtUtc } : {}),
        selfDeclaredMadeForKids: false,
        containsSyntheticMedia: true,
      },
    };

    // 1. Initiate Resumable Upload Session with exponential backoff
    const initCall = await fetchWithBackoff(
      () =>
        fetch(
          'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json; charset=UTF-8',
              'X-Upload-Content-Length': String(stat.size),
              'X-Upload-Content-Type': 'video/mp4',
            },
            body: JSON.stringify(bodyMeta),
          }
        ),
      'YouTube resumable session init'
    );
    totalRetries += initCall.retryAttempts;

    if (!initCall.response.ok) {
      const errTxt = await initCall.response.text();
      throw new Error(`YouTube upload init failed (${initCall.response.status}): ${errTxt.slice(0, 260)}`);
    }

    const uploadUrl = initCall.response.headers.get('location');
    if (!uploadUrl) {
      throw new Error('YouTube API did not return a resumable upload session URL.');
    }

    // 2. Upload MP4 binary stream (creating fresh stream on any retry)
    const putCall = await fetchWithBackoff(
      () => {
        const nodeStream = fs.createReadStream(mp4Path);
        const webStream = Readable.toWeb(nodeStream) as unknown as BodyInit;
        return fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'video/mp4',
            'Content-Length': String(stat.size),
          },
          body: webStream,
          // @ts-expect-error Node fetch requires duplex for streaming Readable bodies
          duplex: 'half',
        });
      },
      'YouTube MP4 binary upload'
    );
    totalRetries += putCall.retryAttempts;

    if (!putCall.response.ok) {
      const errTxt = await putCall.response.text();
      throw new Error(`YouTube MP4 upload failed (${putCall.response.status}): ${errTxt.slice(0, 260)}`);
    }

    const uploadedJson = (await putCall.response.json()) as { id?: string };
    const ytVideoId = uploadedJson.id || '';
    if (!ytVideoId) {
      throw new Error('YouTube upload completed without returning a video ID.');
    }

    recordYouTubeQuotaSpent(QUOTA_UNITS_VIDEO_INSERT, 'upload');
    quotaSpent += QUOTA_UNITS_VIDEO_INSERT;

    // 3. Custom Thumbnail Upload (best-effort if quota allows & channel phone-verified)
    let thumbnailUploaded = false;
    let thumbnailWarning: string | undefined;
    const thumbPath =
      (video.thumbnail_jpg_path && fs.existsSync(String(video.thumbnail_jpg_path))
        ? String(video.thumbnail_jpg_path)
        : video.thumbnail_png_path && fs.existsSync(String(video.thumbnail_png_path))
          ? String(video.thumbnail_png_path)
          : '') || '';

    const postUploadQuota = getYouTubeDailyQuotaStatus();
    if (thumbPath && postUploadQuota.remainingUnits >= QUOTA_UNITS_THUMBNAIL_SET) {
      try {
        const thumbBytes = fs.readFileSync(thumbPath);
        const thumbMime = thumbPath.endsWith('.png') ? 'image/png' : 'image/jpeg';
        const thumbCall = await fetchWithBackoff(
          () =>
            fetch(
              `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(ytVideoId)}`,
              {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  'Content-Type': thumbMime,
                },
                body: thumbBytes,
              }
            ),
          'YouTube custom thumbnail upload',
          1
        );
        if (thumbCall.response.ok) {
          thumbnailUploaded = true;
          recordYouTubeQuotaSpent(QUOTA_UNITS_THUMBNAIL_SET, 'thumbnail');
          quotaSpent += QUOTA_UNITS_THUMBNAIL_SET;
        } else {
          const tErr = await thumbCall.response.text();
          thumbnailWarning = `Thumbnail skipped (${thumbCall.response.status}): ${tErr.slice(0, 120)}`;
        }
      } catch (tEx) {
        thumbnailWarning = tEx instanceof Error ? tEx.message : 'Thumbnail upload skipped.';
      }
    }

    const youtubeUrl = `https://www.youtube.com/watch?v=${ytVideoId}`;
    const finalStatus: YouTubeUploadResult['status'] = useSchedule
      ? 'scheduled'
      : privacyMode === 'public'
        ? 'published'
        : privacyMode;

    db.prepare(
      `UPDATE videos
       SET youtube_video_id = ?,
           youtube_upload_status = ?,
           youtube_scheduled_for = ?,
           youtube_upload_error = NULL,
           youtube_uploaded_at = datetime('now'),
           used_status = 1,
           used_at = COALESCE(used_at, datetime('now')),
           used_youtube_url = ?,
           used_notes = COALESCE(NULLIF(used_notes, ''), ?)
       WHERE id = ?`
    ).run(
      ytVideoId,
      finalStatus,
      scheduledForWat,
      youtubeUrl,
      useSchedule && scheduledForWat
        ? `Uploaded & scheduled via YouTube Data API v3 for ${scheduledForWat}`
        : `Uploaded via YouTube Data API v3 (${privacyStatusSent})`,
      opts.videoId
    );

    const logId = `ytlog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const responsePayload = {
      youtubeVideoId: ytVideoId,
      youtubeUrl,
      authSource,
      categoryId,
      privacyStatusSent,
      publishAtUtc: scheduledPublishAtUtc,
      containsSyntheticMedia: true,
      selfDeclaredMadeForKids: false,
      thumbnailUploaded,
      thumbnailWarning: thumbnailWarning || null,
    };

    db.prepare(
      `INSERT INTO youtube_upload_logs (
        id, workspace_id, channel_id, video_id, youtube_video_id, title, format,
        pillar, category_id, privacy_status, publish_at_utc, quota_units_spent,
        retry_attempts, status, error_message, response_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
    ).run(
      logId,
      opts.workspaceId,
      channelId,
      opts.videoId,
      ytVideoId,
      safeTitle,
      format,
      scriptPillar,
      categoryId,
      privacyStatusSent,
      scheduledPublishAtUtc,
      quotaSpent,
      totalRetries,
      finalStatus,
      JSON.stringify(responsePayload)
    );

    appendJsonUploadLog({
      id: logId,
      timestamp: new Date().toISOString(),
      videoId: opts.videoId,
      youtubeVideoId: ytVideoId,
      youtubeUrl,
      title: safeTitle,
      format,
      pillar: scriptPillar,
      categoryId,
      privacyStatus: privacyStatusSent,
      publishAtUtc: scheduledPublishAtUtc,
      quotaUnitsSpent: quotaSpent,
      retryAttempts: totalRetries,
      status: finalStatus,
      thumbnailUploaded,
    });

    attachYouTubeVideoToCommunityPost(opts.workspaceId, opts.videoId, ytVideoId);

    const playlistAdded = await addVideoToChannelPlaylist(
      accessToken,
      channelId,
      String(video.channel_name || 'Studio'),
      format,
      ytVideoId
    );

    const funnelCommentPosted = await postShortFunnelFirstComment(
      accessToken,
      channelId,
      format,
      ytVideoId,
      privacyStatusSent
    );

    let localFileCleaned = false;
    if (process.env.DELETE_LOCAL_AFTER_UPLOAD === 'true' && mp4Path && fs.existsSync(mp4Path)) {
      try {
        fs.unlinkSync(mp4Path);
        localFileCleaned = true;
      } catch {
        localFileCleaned = false;
      }
    }

    console.log(
      `[YouTubeUploader] Uploaded "${safeTitle}" -> ${ytVideoId} (privacy=${privacyStatusSent}${scheduledPublishAtUtc ? ` publishAt=${scheduledPublishAtUtc}` : ''}, quota=${quotaSpent}, playlist=${playlistAdded || 'none'})`
    );

    return {
      ok: true,
      videoId: opts.videoId,
      youtubeVideoId: ytVideoId,
      youtubeUrl,
      status: finalStatus,
      privacyStatusSent,
      scheduledForWat,
      scheduledPublishAtUtc,
      categoryId,
      quotaUnitsSpent: quotaSpent,
      retryAttempts: totalRetries,
      thumbnailUploaded,
      thumbnailWarning,
      playlistAdded,
      funnelCommentPosted,
      localFileCleaned,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    db.prepare(
      `UPDATE videos SET youtube_upload_status = 'failed', youtube_upload_error = ? WHERE id = ?`
    ).run(msg, opts.videoId);

    const logId = `ytlog-err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    db.prepare(
      `INSERT INTO youtube_upload_logs (
        id, workspace_id, channel_id, video_id, youtube_video_id, title, format,
        pillar, category_id, privacy_status, publish_at_utc, quota_units_spent,
        retry_attempts, status, error_message, response_json
      ) VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, 'failed', ?, '{}')`
    ).run(
      logId,
      opts.workspaceId,
      channelId,
      opts.videoId,
      safeTitle,
      format,
      scriptPillar,
      categoryId,
      privacyStatusSent,
      scheduledPublishAtUtc,
      quotaSpent,
      totalRetries,
      msg
    );

    appendJsonUploadLog({
      id: logId,
      timestamp: new Date().toISOString(),
      videoId: opts.videoId,
      title: safeTitle,
      format,
      status: 'failed',
      retryAttempts: totalRetries,
      quotaUnitsSpent: quotaSpent,
      error: msg,
    });

    throw err;
  }
}

export function getYouTubeUploaderOverview(workspaceId = 'ws-founder', limit = 25) {
  const readiness = getEnvOAuthReadiness();
  const quota = getYouTubeDailyQuotaStatus();
  const connectedDbRow = db
    .prepare(
      `SELECT channel_id, youtube_channel_title, auto_upload_enabled, default_privacy
       FROM youtube_connections
       WHERE workspace_id = ? AND connected = 1
       ORDER BY updated_at DESC LIMIT 1`
    )
    .get(workspaceId) as
    | {
        channel_id: string;
        youtube_channel_title: string;
        auto_upload_enabled: number;
        default_privacy: string;
      }
    | undefined;

  const logs = db
    .prepare(
      `SELECT id, channel_id, video_id, youtube_video_id, title, format, pillar,
              category_id, privacy_status, publish_at_utc, quota_units_spent,
              retry_attempts, status, error_message, created_at
       FROM youtube_upload_logs
       WHERE workspace_id = ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(workspaceId, limit);

  return {
    readiness: {
      ...readiness,
      hasConnectedDbOAuth: Boolean(connectedDbRow),
      connectedChannelTitle: connectedDbRow?.youtube_channel_title || null,
      dbAutoUploadEnabled: Boolean(connectedDbRow?.auto_upload_enabled === 1),
    },
    quota,
    logs,
  };
}
