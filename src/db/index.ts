import { db } from '../../server/db.js';
import { decryptOAuthToken, encryptOAuthToken } from '../../server/services/growth.js';

export type DatabaseDriver = 'sqlite' | 'postgres';

export interface AutopilotUserRow {
  id: string;
  workspace_id: string;
  email: string;
  full_name: string;
  role: 'admin' | 'founder' | 'user' | 'customer';
  is_admin: boolean;
  credits: number;
  plan: string;
}

export interface AutopilotChannelRow {
  id: string;
  user_id: string;
  workspace_id: string;
  channel_name: string;
  youtube_channel_id: string;
  niche_prompt: string;
  brand_bible_json: string;
  launchpad_kit_json: string;
  analytics_strategy_json: string;
  has_refresh_token: boolean;
  publish_hour_utc: number;
  is_active: boolean;
  long_per_week: number;
  shorts_per_week: number;
}

export interface AutopilotJobRow {
  id: string;
  channel_id: string;
  format: 'SHORT' | 'LONG';
  topic: string;
  script_json: string;
  status: 'PENDING' | 'RENDERED' | 'UPLOADED' | 'FAILED';
  video_path: string;
  thumbnail_path: string;
  youtube_video_id: string;
  scheduled_for: string | null;
  attempts: number;
  error_log: string;
  created_at: string;
}

export function getActiveDatabaseDriver(): {
  driver: DatabaseDriver;
  connectionLabel: string;
  zeroCostLocal: boolean;
} {
  const postgresUrl = (process.env.DATABASE_URL || '').trim();
  if (postgresUrl && postgresUrl.startsWith('postgres')) {
    return {
      driver: 'postgres',
      connectionLabel: 'PostgreSQL / Supabase (DATABASE_URL configured — running SQLite primary bridge)',
      zeroCostLocal: false,
    };
  }
  return {
    driver: 'sqlite',
    connectionLabel: 'Local SQLite (data/factory.db · $0.00/mo)',
    zeroCostLocal: true,
  };
}

export function testDatabaseHealth(): { ok: boolean; driver: DatabaseDriver; detail: string } {
  try {
    const row = db.prepare('SELECT 1 AS alive').get() as { alive?: number } | undefined;
    const info = getActiveDatabaseDriver();
    return {
      ok: row?.alive === 1,
      driver: info.driver,
      detail: info.connectionLabel,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      driver: 'sqlite',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

export function listAutopilotUsers(): AutopilotUserRow[] {
  const rows = db
    .prepare(
      `SELECT u.id, u.workspace_id, u.email, u.full_name, u.role, u.is_admin,
              COALESCE(w.plan_id, 'free') AS plan_id
       FROM users u
       LEFT JOIN workspaces w ON w.id = u.workspace_id
       ORDER BY u.is_admin DESC, u.created_at ASC`
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((r) => {
    const roleRaw = String(r.role || 'customer');
    const isAdmin = Number(r.is_admin || 0) === 1 || roleRaw === 'founder' || roleRaw === 'admin';
    return {
      id: String(r.id),
      workspace_id: String(r.workspace_id || 'ws-founder'),
      email: String(r.email || ''),
      full_name: String(r.full_name || ''),
      role: isAdmin ? 'admin' : 'user',
      is_admin: isAdmin,
      credits: isAdmin ? 999999 : 30,
      plan: String(r.plan_id || 'free'),
    };
  });
}

export function canWorkspaceRunFreeAsAdmin(workspaceId: string): boolean {
  const adminUser = db
    .prepare(
      `SELECT id FROM users
       WHERE workspace_id = ? AND (is_admin = 1 OR role IN ('founder', 'admin'))
       LIMIT 1`
    )
    .get(workspaceId) as { id?: string } | undefined;
  return Boolean(adminUser?.id);
}

export function listAutopilotChannels(workspaceId?: string): AutopilotChannelRow[] {
  const query = workspaceId
    ? `SELECT c.*, yc.youtube_channel_id AS yt_channel_id, yc.refresh_token_enc
       FROM channels c
       LEFT JOIN youtube_connections yc ON yc.channel_id = c.id AND yc.workspace_id = c.workspace_id AND yc.connected = 1
       WHERE c.workspace_id = ?
       ORDER BY CASE c.id
         WHEN 'ch-finance-wealth' THEN 1
         WHEN 'ch-tech-explained' THEN 2
         WHEN 'ch-ai-hustle-lab' THEN 3
         ELSE 4
       END, c.created_at ASC`
    : `SELECT c.*, yc.youtube_channel_id AS yt_channel_id, yc.refresh_token_enc
       FROM channels c
       LEFT JOIN youtube_connections yc ON yc.channel_id = c.id AND yc.workspace_id = c.workspace_id AND yc.connected = 1
       ORDER BY CASE c.id
         WHEN 'ch-finance-wealth' THEN 1
         WHEN 'ch-tech-explained' THEN 2
         WHEN 'ch-ai-hustle-lab' THEN 3
         ELSE 4
       END, c.created_at ASC`;

  const rows = (workspaceId ? db.prepare(query).all(workspaceId) : db.prepare(query).all()) as Array<
    Record<string, unknown>
  >;

  return rows.map((r) => ({
    id: String(r.id),
    user_id: String(r.workspace_id || 'ws-founder'),
    workspace_id: String(r.workspace_id || 'ws-founder'),
    channel_name: String(r.name || ''),
    youtube_channel_id: String(r.yt_channel_id || ''),
    niche_prompt: String(r.niche || ''),
    brand_bible_json: String(r.brand_bible_json || '{}'),
    launchpad_kit_json: String(r.launchpad_kit_json || '{}'),
    analytics_strategy_json: String(r.analytics_strategy_json || '{}'),
    has_refresh_token: Boolean(r.refresh_token_enc && String(r.refresh_token_enc).trim().length > 0),
    publish_hour_utc: Number(r.publish_hour_utc ?? 14),
    is_active: String(r.status || 'paused') === 'active',
    long_per_week: Number(r.long_per_week ?? 1),
    shorts_per_week: Number(r.shorts_per_week ?? 6),
  }));
}

export function saveChannelOAuthTokens(params: {
  workspaceId: string;
  channelId?: string;
  youtubeChannelId: string;
  youtubeChannelTitle: string;
  accessToken: string;
  refreshToken?: string;
  expiresInSec?: number;
  scopes?: string;
}): void {
  const expiresAt = new Date(Date.now() + (params.expiresInSec || 3600) * 1000).toISOString();
  const encAccess = encryptOAuthToken(params.accessToken);
  const channelId = params.channelId || 'ch-finance-wealth';
  const existing = db
    .prepare(`SELECT id, refresh_token_enc FROM youtube_connections WHERE workspace_id = ? AND channel_id = ? LIMIT 1`)
    .get(params.workspaceId, channelId) as { id?: string; refresh_token_enc?: string } | undefined;

  const encRefresh = params.refreshToken
    ? encryptOAuthToken(params.refreshToken)
    : existing?.refresh_token_enc || '';

  if (existing?.id) {
    db.prepare(
      `UPDATE youtube_connections
       SET youtube_channel_id = ?, youtube_channel_title = ?, access_token_enc = ?, refresh_token_enc = ?,
           expires_at = ?, token_refreshed_at = datetime('now'),
           scopes = COALESCE(?, scopes), connected = 1, last_error = NULL, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      params.youtubeChannelId,
      params.youtubeChannelTitle,
      encAccess,
      encRefresh,
      expiresAt,
      params.scopes || null,
      existing.id
    );
  } else {
    const id = `ytc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    db.prepare(
      `INSERT INTO youtube_connections (
        id, workspace_id, channel_id, youtube_channel_id, youtube_channel_title,
        access_token_enc, refresh_token_enc, expires_at, scopes,
        auto_upload_enabled, default_privacy, connected
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'scheduled', 1)`
    ).run(
      id,
      params.workspaceId,
      channelId,
      params.youtubeChannelId,
      params.youtubeChannelTitle,
      encAccess,
      encRefresh,
      expiresAt,
      params.scopes ||
        'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly'
    );
  }
}

export function getChannelRefreshToken(workspaceId: string): string {
  const row = db
    .prepare(`SELECT refresh_token_enc FROM youtube_connections WHERE workspace_id = ? AND connected = 1 LIMIT 1`)
    .get(workspaceId) as { refresh_token_enc?: string } | undefined;
  return row?.refresh_token_enc ? decryptOAuthToken(row.refresh_token_enc) : '';
}

export function listAutopilotJobs(channelId?: string, limit = 50): AutopilotJobRow[] {
  const sql = channelId
    ? `SELECT pj.id, pj.channel_id, pj.format, COALESCE(pj.title, t.title, 'Untitled') AS topic,
              COALESCE(s.scenes_json, '{}') AS script_json, pj.status, pj.retry_count,
              pj.error_message, pj.scheduled_for, pj.created_at,
              v.mp4_path, v.thumbnail_jpg_path, v.thumbnail_png_path, v.youtube_video_id, v.youtube_upload_status
       FROM production_jobs pj
       LEFT JOIN topics t ON t.id = pj.topic_id
       LEFT JOIN scripts s ON s.id = pj.script_id
       LEFT JOIN videos v ON v.job_id = pj.id
       WHERE pj.channel_id = ?
       ORDER BY pj.created_at DESC
       LIMIT ?`
    : `SELECT pj.id, pj.channel_id, pj.format, COALESCE(pj.title, t.title, 'Untitled') AS topic,
              COALESCE(s.scenes_json, '{}') AS script_json, pj.status, pj.retry_count,
              pj.error_message, pj.scheduled_for, pj.created_at,
              v.mp4_path, v.thumbnail_jpg_path, v.thumbnail_png_path, v.youtube_video_id, v.youtube_upload_status
       FROM production_jobs pj
       LEFT JOIN topics t ON t.id = pj.topic_id
       LEFT JOIN scripts s ON s.id = pj.script_id
       LEFT JOIN videos v ON v.job_id = pj.id
       ORDER BY pj.created_at DESC
       LIMIT ?`;

  const rows = (channelId
    ? db.prepare(sql).all(channelId, limit)
    : db.prepare(sql).all(limit)) as Array<Record<string, unknown>>;

  return rows.map((r) => {
    const rawStatus = String(r.status || 'queued');
    const ytStatus = String(r.youtube_upload_status || '');
    const ytId = String(r.youtube_video_id || '');
    let mappedStatus: AutopilotJobRow['status'] = 'PENDING';
    if (ytId || ytStatus === 'published' || ytStatus === 'scheduled') {
      mappedStatus = 'UPLOADED';
    } else if (rawStatus === 'completed') {
      mappedStatus = 'RENDERED';
    } else if (rawStatus === 'failed') {
      mappedStatus = 'FAILED';
    }

    return {
      id: String(r.id),
      channel_id: String(r.channel_id || ''),
      format: String(r.format || 'short').toLowerCase() === 'long' ? 'LONG' : 'SHORT',
      topic: String(r.topic || 'Untitled'),
      script_json: String(r.script_json || '{}'),
      status: mappedStatus,
      video_path: String(r.mp4_path || ''),
      thumbnail_path: String(r.thumbnail_jpg_path || r.thumbnail_png_path || ''),
      youtube_video_id: ytId,
      scheduled_for: r.scheduled_for ? String(r.scheduled_for) : null,
      attempts: Number(r.retry_count || 0),
      error_log: String(r.error_message || ''),
      created_at: String(r.created_at || ''),
    };
  });
}

export function applySubscriptionPlanUpdate(params: {
  email: string;
  planId: string;
  provider: 'paystack' | 'lemonsqueezy' | 'stripe';
  reference?: string;
}): { updated: boolean; workspaceId?: string; planId: string } {
  const user = db
    .prepare(`SELECT id, workspace_id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1`)
    .get(params.email) as { id?: string; workspace_id?: string } | undefined;

  if (!user?.workspace_id) {
    return { updated: false, planId: params.planId };
  }

  db.prepare(
    `UPDATE workspaces
     SET plan_id = ?, is_active = 1, updated_at = datetime('now')
     WHERE id = ?`
  ).run(params.planId, user.workspace_id);

  return {
    updated: true,
    workspaceId: user.workspace_id,
    planId: params.planId,
  };
}
