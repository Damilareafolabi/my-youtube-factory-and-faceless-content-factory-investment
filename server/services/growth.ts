import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { db } from '../db.js';
import { assertProviderQuotaAvailable, recordProviderUsageEvent } from './quota.js';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY not configured.');
  }
  return new GoogleGenAI({ apiKey });
}

export interface RetentionAuditResult {
  score: number;
  hookStrength: number;
  pacingScore: number;
  ctaScore: number;
  strengths: string[];
  improvements: string[];
}

export function scoreScriptRetention(params: {
  title: string;
  hook: string;
  fullText: string;
  format: 'long' | 'short';
  sceneCount: number;
}): RetentionAuditResult {
  const hookWords = params.hook.trim().split(/\s+/).filter(Boolean).length;
  const totalWords = params.fullText.trim().split(/\s+/).filter(Boolean).length;
  const hasQuestionOrContrast = /\?|stop|instead|before|mistake|secret|how|why|without/i.test(
    `${params.title} ${params.hook}`
  );
  const hasCta = /subscribe|comment|next|checklist|download|save|try/i.test(params.fullText);

  let hookStrength = 68;
  if (hookWords >= 10 && hookWords <= 45) hookStrength += 14;
  if (hasQuestionOrContrast) hookStrength += 12;

  let pacingScore = 70;
  const wordsPerScene = params.sceneCount > 0 ? totalWords / params.sceneCount : totalWords;
  if (params.format === 'short' && params.sceneCount >= 3 && wordsPerScene <= 45) pacingScore += 20;
  else if (params.format === 'long' && params.sceneCount >= 5 && wordsPerScene <= 140) pacingScore += 20;
  else if (params.sceneCount >= 3) pacingScore += 10;

  const ctaScore = hasCta ? 88 : 62;
  const score = Math.min(98, Math.round((hookStrength + pacingScore + ctaScore) / 3));

  const strengths: string[] = [];
  const improvements: string[] = [];

  if (hasQuestionOrContrast) strengths.push('Title/hook uses curiosity contrast or problem framing.');
  else improvements.push('Open the first 5 seconds with a clear stakes statement or measurable workflow contrast.');

  if (pacingScore >= 85) strengths.push(`Scene pacing averages ${Math.round(wordsPerScene)} words per scene transition.`);
  else improvements.push('Break dense paragraphs into tighter visual scene beats every 12-20 seconds.');

  if (hasCta) strengths.push('Includes natural educational takeaway / next-step prompt.');
  else improvements.push('Add a concrete next-video bridge or practical summary prompt near the outro.');

  return { score, hookStrength: Math.min(98, hookStrength), pacingScore: Math.min(98, pacingScore), ctaScore, strengths, improvements };
}

export function refreshChannelLearningProfile(channelId: string, workspaceId: string) {
  const videos = db
    .prepare(
      `SELECT id, title, format, duration_sec, used_status, download_count, created_at
       FROM videos WHERE channel_id = ? AND workspace_id = ? ORDER BY created_at DESC LIMIT 50`
    )
    .all(channelId, workspaceId) as Array<{
    id: string;
    title: string;
    format: string;
    duration_sec: number;
    used_status: number;
    download_count: number;
    created_at: string;
  }>;

  const snapshots = db
    .prepare(
      `SELECT * FROM channel_analytics_snapshots
       WHERE channel_id = ? AND workspace_id = ? ORDER BY snapshot_date DESC LIMIT 12`
    )
    .all(channelId, workspaceId) as Array<{
    subscribers: number;
    views: number;
    watch_hours: number;
    ctr_pct: number | null;
    avg_view_duration_sec: number | null;
    snapshot_date: string;
    source: string;
  }>;

  const latestSnap = snapshots[0];
  const longs = videos.filter((v) => v.format === 'long');
  const shorts = videos.filter((v) => v.format === 'short');

  const winningFormats = [
    {
      format: 'long',
      producedCount: longs.length,
      usedCount: longs.filter((v) => v.used_status === 1).length,
      avgDurationSec: longs.length
        ? Math.round(longs.reduce((a, b) => a + b.duration_sec, 0) / longs.length)
        : 360,
    },
    {
      format: 'short',
      producedCount: shorts.length,
      usedCount: shorts.filter((v) => v.used_status === 1).length,
      avgDurationSec: shorts.length
        ? Math.round(shorts.reduce((a, b) => a + b.duration_sec, 0) / shorts.length)
        : 45,
    },
  ];

  const topHooks = videos.slice(0, 5).map((v) => v.title);
  const subs = latestSnap?.subscribers || 0;
  const watchHours = latestSnap?.watch_hours || 0;

  db.prepare(`
    INSERT INTO channel_growth_profiles (
      channel_id, workspace_id, winning_formats_json, top_hooks_json,
      ypp_subscribers, ypp_watch_hours, ypp_shorts_views_90d, ypp_status_note, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, datetime('now'))
    ON CONFLICT(channel_id) DO UPDATE SET
      winning_formats_json = excluded.winning_formats_json,
      top_hooks_json = excluded.top_hooks_json,
      ypp_subscribers = CASE WHEN excluded.ypp_subscribers > 0 THEN excluded.ypp_subscribers ELSE channel_growth_profiles.ypp_subscribers END,
      ypp_watch_hours = CASE WHEN excluded.ypp_watch_hours > 0 THEN excluded.ypp_watch_hours ELSE channel_growth_profiles.ypp_watch_hours END,
      updated_at = datetime('now')
  `).run(
    channelId,
    workspaceId,
    JSON.stringify(winningFormats),
    JSON.stringify(topHooks),
    subs,
    watchHours,
    latestSnap
      ? `Synced from verified ${latestSnap.source} snapshot (${latestSnap.snapshot_date}).`
      : 'No external analytics connected yet. Showing real produced-video inventory only — zero fabricated views or RPM.'
  );
}

export async function generateChannelGrowthIntelligence(opts: {
  channelId: string;
  workspaceId: string;
  focusGoal?: string;
}) {
  const channel = db
    .prepare('SELECT * FROM channels WHERE id = ? AND workspace_id = ?')
    .get(opts.channelId, opts.workspaceId) as
    | { id: string; name: string; niche: string; target_audience: string }
    | undefined;
  if (!channel) throw new Error('Channel not found in current workspace.');

  const existingTitles = (
    db
      .prepare('SELECT title FROM topics WHERE channel_id = ? ORDER BY created_at DESC LIMIT 20')
      .all(channel.id) as Array<{ title: string }>
  ).map((t) => t.title);

  let gapIdeas: Array<{
    angleTitle: string;
    format: 'long' | 'short';
    audiencePainPoint: string;
    hookLine: string;
    thumbnailConcept: string;
    seriesName: string;
  }> = [];

  if (process.env.GEMINI_API_KEY?.trim()) {
    try {
      assertProviderQuotaAvailable('pq-gemini-text');
      const ai = getAiClient();
      const resp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `You are an ethical YouTube organic growth strategist for "${channel.name}".
Niche: ${channel.niche}
Audience: ${channel.target_audience}
Goal: ${opts.focusGoal || 'High-intent evergreen educational series & organic viewer retention'}
Avoid repeating existing titles: ${existingTitles.join(' | ')}

Propose 4 underserved content-gap episodes with crisp hooks and contrasting high-clarity thumbnail concepts (no clickbait lies, no guaranteed views/income).`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          tools: [{ googleSearch: {} }],
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              gaps: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    angleTitle: { type: Type.STRING },
                    format: { type: Type.STRING },
                    audiencePainPoint: { type: Type.STRING },
                    hookLine: { type: Type.STRING },
                    thumbnailConcept: { type: Type.STRING },
                    seriesName: { type: Type.STRING },
                  },
                  required: ['angleTitle', 'format', 'audiencePainPoint', 'hookLine', 'thumbnailConcept', 'seriesName'],
                },
              },
            },
            required: ['gaps'],
          },
        },
      });
      recordProviderUsageEvent({
        providerId: 'pq-gemini-text',
        provider: 'google-gemini',
        model: 'gemini-4-hydrogen',
        operation: 'growth_gap_analysis',
        requestsDelta: 1,
        tokensUsed: resp.usageMetadata?.totalTokenCount || 900,
        status: 'ok',
      });
      const parsed = JSON.parse(resp.text || '{}') as { gaps?: typeof gapIdeas };
      if (parsed.gaps?.length) gapIdeas = parsed.gaps;
    } catch {
      // Deterministic grounded fallback below when offline or capacity paused
    }
  }

  if (gapIdeas.length === 0) {
    gapIdeas = [
      {
        angleTitle: `${channel.name}: 5 Costly Beginner Mistakes & How Pros Fix Them`,
        format: 'long',
        audiencePainPoint: 'Viewers lose hours to fragmented setups and unclear comparisons.',
        hookLine: 'Most teams waste half their software budget on overlapping tools — here is the lean fix.',
        thumbnailConcept: 'Split screen: Cluttered Stack vs Clean 3-Tool System with crisp bold contrast',
        seriesName: 'Architecture Deep Dive',
      },
      {
        angleTitle: `60-Second Workflow Audit: Automate This Weekly Report`,
        format: 'short',
        audiencePainPoint: 'Manual Friday spreadsheet formatting burns productive time.',
        hookLine: 'Stop rebuilding that status sheet manually every Friday.',
        thumbnailConcept: 'Vertical bold "BEFORE 45m -> AFTER 90s" comparison frame',
        seriesName: 'Daily Productivity Shorts',
      },
    ];
  }

  db.prepare(`
    INSERT INTO channel_growth_profiles (channel_id, workspace_id, audience_gaps_json, strategy_json, updated_at)
    VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT(channel_id) DO UPDATE SET
      audience_gaps_json = excluded.audience_gaps_json,
      strategy_json = excluded.strategy_json,
      updated_at = datetime('now')
  `).run(
    channel.id,
    opts.workspaceId,
    JSON.stringify(gapIdeas),
    JSON.stringify({
      lastAnalyzedAt: new Date().toISOString(),
      focusGoal: opts.focusGoal || 'Sustainable evergreen search + high-retention series',
      recommendedCadence: '1 Long + 1 Short daily (within active strict factory ceilings)',
    })
  );

  refreshChannelLearningProfile(channel.id, opts.workspaceId);
  return gapIdeas;
}

function getTokenEncryptionKey(): Buffer {
  const envSecret =
    process.env.FACTORY_TOKEN_SECRET?.trim() || process.env.FACTORY_SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  const row = db
    .prepare(`SELECT value_json FROM system_settings WHERE key = 'download_signing_secret'`)
    .get() as { value_json: string } | undefined;
  let secret = '';
  if (row) {
    try {
      const parsed = JSON.parse(row.value_json);
      if (typeof parsed === 'string' && parsed.length >= 16) secret = parsed;
    } catch {
      // ignore
    }
  }
  if (!secret) {
    secret = crypto.randomBytes(32).toString('hex');
    db.prepare(
      `INSERT OR REPLACE INTO system_settings (key, value_json, updated_at) VALUES ('download_signing_secret', ?, datetime('now'))`
    ).run(JSON.stringify(secret));
  }
  return crypto.createHash('sha256').update(secret).digest();
}

export function encryptOAuthToken(plain: string): string {
  if (!plain) return '';
  const key = getTokenEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `gcm1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptOAuthToken(stored: string): string {
  if (!stored) return '';
  if (!stored.startsWith('gcm1:')) return stored;
  try {
    const [, ivB64, tagB64, dataB64] = stored.split(':');
    const key = getTokenEncryptionKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivB64, 'base64url')
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64url')),
      decipher.final(),
    ]);
    return dec.toString('utf8');
  } catch {
    return '';
  }
}

export function hasFirebaseOAuthConfig(): boolean {
  return fs.existsSync(path.resolve('firebase-applet-config.json'));
}

export function getYouTubeOAuthStatus(workspaceId: string, channelId?: string) {
  const clientId = process.env.YOUTUBE_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET?.trim() || '';
  const firebaseReady = hasFirebaseOAuthConfig();
  const configured = firebaseReady || Boolean(clientId && clientSecret);
  const authMode: 'google_signin' | 'oauth_env' = firebaseReady ? 'google_signin' : 'oauth_env';

  const conn = channelId
    ? (db
        .prepare(
          `SELECT id, channel_id, youtube_channel_id, youtube_channel_title, connected,
                  auto_upload_enabled, default_privacy, last_synced_at, token_refreshed_at,
                  last_error, scopes, expires_at, refresh_token_enc
           FROM youtube_connections WHERE workspace_id = ? AND channel_id = ?`
        )
        .get(workspaceId, channelId) as Record<string, unknown> | undefined)
    : (db
        .prepare(
          `SELECT id, channel_id, youtube_channel_id, youtube_channel_title, connected,
                  auto_upload_enabled, default_privacy, last_synced_at, token_refreshed_at,
                  last_error, scopes, expires_at, refresh_token_enc
           FROM youtube_connections WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 1`
        )
        .get(workspaceId) as Record<string, unknown> | undefined);

  const scopesStr = String(conn?.scopes || '');
  const hasUploadScope = scopesStr.includes('youtube.upload');
  const hasAnalyticsScope = scopesStr.includes('yt-analytics.readonly');
  const connected = Boolean(conn && conn.connected === 1);
  const expiresAtMs = conn?.expires_at ? Date.parse(String(conn.expires_at)) : 0;
  const hasActiveAccessToken = Boolean(connected && expiresAtMs > Date.now() + 60_000);
  const hasRefreshFallback = Boolean(connected && conn?.refresh_token_enc && clientId && clientSecret);
  const tokenActive = hasActiveAccessToken || hasRefreshFallback;

  const safeConn = conn
    ? {
        id: conn.id,
        channel_id: conn.channel_id,
        youtube_channel_id: conn.youtube_channel_id,
        youtube_channel_title: conn.youtube_channel_title,
        connected: conn.connected,
        auto_upload_enabled: conn.auto_upload_enabled,
        default_privacy: conn.default_privacy,
        last_synced_at: conn.last_synced_at,
        token_refreshed_at: conn.token_refreshed_at,
        last_error: conn.last_error,
        scopes: conn.scopes,
        expires_at: conn.expires_at,
      }
    : null;

  return {
    configured,
    authMode,
    connected,
    hasUploadScope,
    hasAnalyticsScope,
    tokenActive,
    autoUploadEnabled: Boolean(conn && conn.auto_upload_enabled === 1),
    defaultPrivacy: String(conn?.default_privacy || 'scheduled'),
    connection: safeConn,
    note: configured
      ? connected
        ? hasUploadScope
          ? tokenActive
            ? 'YouTube account connected and upload session active. Ready for automated uploads and staggered scheduled publishing.'
            : 'YouTube channel linked, but your Google session expired. Click Sign in with Google to refresh upload access.'
          : 'YouTube is connected with read-only access. Sign in with Google again and allow video upload permissions.'
        : 'Click Sign in with Google to connect your YouTube account for automated uploads and staggered scheduling.'
      : 'YouTube sign-in is not configured yet.',
  };
}

export async function connectYouTubeWithAccessToken(opts: {
  accessToken: string;
  workspaceId: string;
  channelId: string;
}): Promise<{ ok: boolean; channelTitle: string; youtubeChannelId: string; error?: string }> {
  const token = opts.accessToken.trim();
  if (!token) {
    throw new Error('Missing Google OAuth access token.');
  }

  let grantedScopes =
    'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly';
  let expiresInSec = 3500;
  try {
    const infoResp = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`
    );
    if (infoResp.ok) {
      const info = (await infoResp.json()) as { scope?: string; expires_in?: string | number };
      if (info.scope) grantedScopes = info.scope;
      if (info.expires_in) expiresInSec = Number(info.expires_in) || expiresInSec;
    } else {
      const errTxt = await infoResp.text();
      throw new Error(`Invalid Google access token (${infoResp.status}): ${errTxt.slice(0, 140)}`);
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Invalid Google access token')) {
      throw err;
    }
  }

  if (!grantedScopes.includes('youtube.upload')) {
    throw new Error(
      'Please allow YouTube upload permissions in the Google sign-in popup so automated uploads and scheduling can run.'
    );
  }

  let ytChannelId = '';
  let ytChannelTitle = 'Connected YouTube Channel';
  let subs = 0;
  let views = 0;

  const chResp = await fetch(
    'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!chResp.ok) {
    const chErr = await chResp.text();
    throw new Error(
      `Could not verify your YouTube channel (${chResp.status}). Ensure YouTube Data API v3 is enabled and this Google account owns a YouTube channel. (${chErr.slice(0, 140)})`
    );
  }
  const chJson = (await chResp.json()) as {
    items?: Array<{
      id: string;
      snippet?: { title?: string };
      statistics?: { subscriberCount?: string; viewCount?: string };
    }>;
  };
  const first = chJson.items?.[0];
  if (!first) {
    throw new Error(
      'No YouTube channel was found on that Google account. Create or select the Google/Brand account that owns your YouTube channel.'
    );
  }
  ytChannelId = first.id;
  ytChannelTitle = first.snippet?.title || ytChannelTitle;
  subs = Number(first.statistics?.subscriberCount || 0);
  views = Number(first.statistics?.viewCount || 0);

  const connId = `yt-${opts.workspaceId}-${opts.channelId}`;
  const expiresAt = new Date(Date.now() + Math.max(300, expiresInSec - 60) * 1000).toISOString();
  const encAccess = encryptOAuthToken(token);

  const existing = db
    .prepare('SELECT id, auto_upload_enabled FROM youtube_connections WHERE id = ?')
    .get(connId) as { id: string; auto_upload_enabled?: number } | undefined;

  // Enable auto-upload by default on fresh connection so automated uploads start working immediately
  const autoUploadVal = existing ? Number(existing.auto_upload_enabled ?? 1) : 1;

  db.prepare(`
    INSERT INTO youtube_connections (
      id, workspace_id, channel_id, youtube_channel_id, youtube_channel_title,
      access_token_enc, refresh_token_enc, expires_at, scopes, connected, auto_upload_enabled,
      default_privacy, last_synced_at, token_refreshed_at, last_error, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, 1, ?, 'scheduled', datetime('now'), datetime('now'), NULL, datetime('now'))
    ON CONFLICT(id) DO UPDATE SET
      youtube_channel_id = excluded.youtube_channel_id,
      youtube_channel_title = excluded.youtube_channel_title,
      access_token_enc = excluded.access_token_enc,
      expires_at = excluded.expires_at,
      scopes = excluded.scopes,
      connected = 1,
      auto_upload_enabled = COALESCE(youtube_connections.auto_upload_enabled, 1),
      last_synced_at = datetime('now'),
      token_refreshed_at = datetime('now'),
      last_error = NULL,
      updated_at = datetime('now')
  `).run(
    connId,
    opts.workspaceId,
    opts.channelId,
    ytChannelId,
    ytChannelTitle,
    encAccess,
    expiresAt,
    grantedScopes,
    autoUploadVal
  );

  if (subs > 0 || views > 0) {
    const snapId = `snap-${Date.now()}`;
    db.prepare(`
      INSERT INTO channel_analytics_snapshots (
        id, channel_id, workspace_id, source, snapshot_date, subscribers, views, watch_hours
      ) VALUES (?, ?, ?, 'youtube_oauth', date('now'), ?, ?, 0)
    `).run(snapId, opts.channelId, opts.workspaceId, subs, views);
    refreshChannelLearningProfile(opts.channelId, opts.workspaceId);
  }

  return {
    ok: true,
    channelTitle: ytChannelTitle,
    youtubeChannelId: ytChannelId,
  };
}

export function buildYouTubeOAuthUrl(opts: {
  origin: string;
  workspaceId: string;
  channelId: string;
}): { configured: boolean; authUrl?: string; redirectUri: string; reason?: string } {
  const clientId = process.env.YOUTUBE_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET?.trim() || '';
  const redirectUri = `${opts.origin.replace(/\/$/, '')}/api/growth/youtube/callback`;

  if (!clientId || !clientSecret) {
    return {
      configured: false,
      redirectUri,
      reason: 'YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET are not configured in runtime secrets.',
    };
  }

  const statePayload = Buffer.from(
    JSON.stringify({ wid: opts.workspaceId, cid: opts.channelId, nonce: crypto.randomBytes(6).toString('hex') }),
    'utf8'
  ).toString('base64url');

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope:
      'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly',
    state: statePayload,
  });

  return {
    configured: true,
    redirectUri,
    authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
  };
}

export async function exchangeYouTubeOAuthCode(opts: {
  code: string;
  state: string;
  origin: string;
}): Promise<{ ok: boolean; channelTitle?: string; error?: string }> {
  const clientId = process.env.YOUTUBE_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET?.trim() || '';
  if (!clientId || !clientSecret) {
    return { ok: false, error: 'YouTube OAuth credentials not configured.' };
  }

  let parsedState: { wid?: string; cid?: string } = {};
  try {
    parsedState = JSON.parse(Buffer.from(opts.state, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, error: 'Invalid OAuth state parameter.' };
  }

  const redirectUri = `${opts.origin.replace(/\/$/, '')}/api/growth/youtube/callback`;
  const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: opts.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  if (!tokenResp.ok) {
    const errText = await tokenResp.text();
    return { ok: false, error: `Google token exchange failed: ${errText.slice(0, 180)}` };
  }

  const tokens = (await tokenResp.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };

  let ytChannelId = '';
  let ytChannelTitle = 'Connected YouTube Channel';
  let subs = 0;
  let views = 0;

  try {
    const chResp = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
      { headers: { Authorization: `Bearer ${tokens.access_token}` } }
    );
    if (chResp.ok) {
      const chJson = (await chResp.json()) as {
        items?: Array<{
          id: string;
          snippet?: { title?: string };
          statistics?: { subscriberCount?: string; viewCount?: string };
        }>;
      };
      const first = chJson.items?.[0];
      if (first) {
        ytChannelId = first.id;
        ytChannelTitle = first.snippet?.title || ytChannelTitle;
        subs = Number(first.statistics?.subscriberCount || 0);
        views = Number(first.statistics?.viewCount || 0);
      }
    }
  } catch {
    // non-fatal metadata read
  }

  const workspaceId = parsedState.wid || 'ws-founder';
  const channelId = parsedState.cid || 'ch-tech-explained';
  const connId = `yt-${workspaceId}-${channelId}`;
  const expiresAt = tokens.expires_in
    ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
    : null;
  const encAccess = encryptOAuthToken(tokens.access_token);
  const encRefresh = tokens.refresh_token ? encryptOAuthToken(tokens.refresh_token) : '';

  db.prepare(`
    INSERT INTO youtube_connections (
      id, workspace_id, channel_id, youtube_channel_id, youtube_channel_title,
      access_token_enc, refresh_token_enc, expires_at, scopes, connected, last_synced_at, token_refreshed_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'), datetime('now'), datetime('now'))
    ON CONFLICT(id) DO UPDATE SET
      youtube_channel_id = excluded.youtube_channel_id,
      youtube_channel_title = excluded.youtube_channel_title,
      access_token_enc = excluded.access_token_enc,
      refresh_token_enc = CASE WHEN excluded.refresh_token_enc != '' THEN excluded.refresh_token_enc ELSE youtube_connections.refresh_token_enc END,
      expires_at = excluded.expires_at,
      scopes = excluded.scopes,
      connected = 1,
      last_synced_at = datetime('now'),
      token_refreshed_at = datetime('now'),
      last_error = NULL,
      updated_at = datetime('now')
  `).run(
    connId,
    workspaceId,
    channelId,
    ytChannelId,
    ytChannelTitle,
    encAccess,
    encRefresh,
    expiresAt,
    tokens.scope || ''
  );

  if (subs > 0 || views > 0) {
    const snapId = `snap-${Date.now()}`;
    db.prepare(`
      INSERT INTO channel_analytics_snapshots (
        id, channel_id, workspace_id, source, snapshot_date, subscribers, views, watch_hours
      ) VALUES (?, ?, ?, 'youtube_oauth', date('now'), ?, ?, 0)
    `).run(snapId, channelId, workspaceId, subs, views);
    refreshChannelLearningProfile(channelId, workspaceId);
  }

  return { ok: true, channelTitle: ytChannelTitle };
}

export function getGrowthOverview(workspaceId: string, channelId: string) {
  refreshChannelLearningProfile(channelId, workspaceId);
  const profile = db
    .prepare('SELECT * FROM channel_growth_profiles WHERE channel_id = ?')
    .get(channelId) as Record<string, unknown> | undefined;
  const snapshots = db
    .prepare(
      'SELECT * FROM channel_analytics_snapshots WHERE channel_id = ? AND workspace_id = ? ORDER BY snapshot_date DESC LIMIT 12'
    )
    .all(channelId, workspaceId);
  const scripts = db
    .prepare(
      'SELECT id, title, format, hook, full_text, scenes_json FROM scripts WHERE channel_id = ? AND workspace_id = ? ORDER BY created_at DESC LIMIT 8'
    )
    .all(channelId, workspaceId) as Array<{
    id: string;
    title: string;
    format: 'long' | 'short';
    hook: string;
    full_text: string;
    scenes_json: string;
  }>;

  const retentionAudits = scripts.map((s) => {
    let sceneCount = 3;
    try {
      sceneCount = JSON.parse(s.scenes_json || '[]').length || 3;
    } catch {
      sceneCount = 3;
    }
    const audit = scoreScriptRetention({
      title: s.title,
      hook: s.hook || s.full_text.slice(0, 140),
      fullText: s.full_text,
      format: s.format,
      sceneCount,
    });
    return { scriptId: s.id, title: s.title, format: s.format, ...audit };
  });

  const subs = Number(profile?.ypp_subscribers || 0);
  const watchHours = Number(profile?.ypp_watch_hours || 0);
  const shortsViews = Number(profile?.ypp_shorts_views_90d || 0);

  return {
    channelId,
    youtubeOAuth: getYouTubeOAuthStatus(workspaceId, channelId),
    profile: profile
      ? {
          ...profile,
          strategy: JSON.parse(String(profile.strategy_json || '{}')),
          winningFormats: JSON.parse(String(profile.winning_formats_json || '[]')),
          topHooks: JSON.parse(String(profile.top_hooks_json || '[]')),
          audienceGaps: JSON.parse(String(profile.audience_gaps_json || '[]')),
        }
      : null,
    yppReadiness: {
      subscribers: subs,
      subscribersTarget: 1000,
      watchHours,
      watchHoursTarget: 4000,
      shortsViews90d: shortsViews,
      shortsViewsTarget: 10000000,
      eligibleEstimate: subs >= 1000 && (watchHours >= 4000 || shortsViews >= 10000000),
      disclaimer:
        'Only real synced or manually entered YouTube Studio metrics are displayed. The app never guarantees YPP approval or monetization.',
    },
    snapshots,
    retentionAudits,
  };
}
