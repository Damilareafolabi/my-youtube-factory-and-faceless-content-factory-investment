import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

export const ROOT_DIR = process.cwd();
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const STORAGE_DIR = path.join(ROOT_DIR, 'storage');

export const STORAGE_PATHS = {
  channels: path.join(STORAGE_DIR, 'channels'),
  audio: path.join(STORAGE_DIR, 'audio'),
  clips: path.join(STORAGE_DIR, 'clips'),
  images: path.join(STORAGE_DIR, 'images'),
  renders: path.join(STORAGE_DIR, 'renders'),
  thumbnails: path.join(STORAGE_DIR, 'thumbnails'),
  subtitles: path.join(STORAGE_DIR, 'subtitles'),
  packages: path.join(STORAGE_DIR, 'packages'),
  uploads: path.join(STORAGE_DIR, 'uploads'),
  gameplay: path.join(STORAGE_DIR, 'gameplay'),
  payment_proofs: path.join(STORAGE_DIR, 'payment_proofs'),
};

for (const dir of [DATA_DIR, STORAGE_DIR, ...Object.values(STORAGE_PATHS)]) {
  fs.mkdirSync(dir, { recursive: true });
}

export const DB_PATH = path.join(DATA_DIR, 'factory.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function formatDateInTimezone(date: Date, timeZone = 'Africa/Lagos'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value || '2026';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS channels (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      niche TEXT NOT NULL,
      description TEXT NOT NULL,
      target_audience TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'English',
      logo_url TEXT NOT NULL,
      banner_url TEXT NOT NULL,
      primary_color TEXT NOT NULL DEFAULT '#3B82F6',
      secondary_color TEXT NOT NULL DEFAULT '#8B5CF6',
      categories_json TEXT NOT NULL DEFAULT '[]',
      voice_name TEXT NOT NULL DEFAULT 'Charon',
      voice_accent TEXT NOT NULL DEFAULT 'International English',
      voice_speed REAL NOT NULL DEFAULT 1.0,
      voice_tone TEXT NOT NULL DEFAULT 'Clear, authoritative, engaging documentary host',
      visual_style TEXT NOT NULL DEFAULT 'Professional technology documentary, software demonstrations, animations and motion graphics',
      long_duration_min INTEGER NOT NULL DEFAULT 300,
      long_duration_max INTEGER NOT NULL DEFAULT 600,
      short_duration_min INTEGER NOT NULL DEFAULT 30,
      short_duration_max INTEGER NOT NULL DEFAULT 60,
      long_per_week INTEGER NOT NULL DEFAULT 2,
      shorts_per_week INTEGER NOT NULL DEFAULT 3,
      production_frequency TEXT NOT NULL DEFAULT 'daily',
      preferred_time TEXT NOT NULL DEFAULT '08:00',
      production_mode TEXT NOT NULL DEFAULT 'economy',
      auto_schedule_enabled INTEGER NOT NULL DEFAULT 0,
      intro_enabled INTEGER NOT NULL DEFAULT 1,
      outro_enabled INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS topics (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL,
      title TEXT NOT NULL,
      angle TEXT NOT NULL DEFAULT '',
      format TEXT NOT NULL DEFAULT 'long',
      category TEXT NOT NULL DEFAULT 'General',
      relevance_score INTEGER NOT NULL DEFAULT 85,
      originality_score INTEGER NOT NULL DEFAULT 85,
      interest_score INTEGER NOT NULL DEFAULT 85,
      overall_score INTEGER NOT NULL DEFAULT 85,
      research_summary TEXT NOT NULL DEFAULT '',
      references_json TEXT NOT NULL DEFAULT '[]',
      target_duration_sec INTEGER NOT NULL DEFAULT 300,
      status TEXT NOT NULL DEFAULT 'idea',
      scheduled_date TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS content_plans (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL,
      period_type TEXT NOT NULL,
      period_label TEXT NOT NULL,
      theme TEXT NOT NULL,
      topics_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS scripts (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL,
      topic_id TEXT,
      title TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'long',
      script_type TEXT NOT NULL DEFAULT 'Documentary Explainer',
      target_duration_sec INTEGER NOT NULL DEFAULT 300,
      hook TEXT NOT NULL DEFAULT '',
      intro TEXT NOT NULL DEFAULT '',
      conclusion TEXT NOT NULL DEFAULT '',
      cta TEXT NOT NULL DEFAULT '',
      full_text TEXT NOT NULL DEFAULT '',
      scenes_json TEXT NOT NULL DEFAULT '[]',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'draft',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS production_jobs (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL,
      script_id TEXT,
      topic_id TEXT,
      title TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'long',
      aspect_ratio TEXT NOT NULL DEFAULT '16:9',
      resolution TEXT NOT NULL DEFAULT '1920x1080',
      target_duration_sec INTEGER NOT NULL DEFAULT 300,
      production_mode TEXT NOT NULL DEFAULT 'economy',
      voice_name TEXT NOT NULL DEFAULT 'Charon',
      burn_captions INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'queued',
      current_step TEXT NOT NULL DEFAULT 'queued',
      progress_pct INTEGER NOT NULL DEFAULT 0,
      total_scenes INTEGER NOT NULL DEFAULT 0,
      completed_scenes INTEGER NOT NULL DEFAULT 0,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      actual_cost_usd REAL NOT NULL DEFAULT 0,
      visual_provider_used TEXT NOT NULL DEFAULT '',
      error_message TEXT,
      logs_json TEXT NOT NULL DEFAULT '[]',
      retry_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      started_at TEXT,
      completed_at TEXT,
      FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS job_scenes (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL,
      scene_number INTEGER NOT NULL,
      narration_text TEXT NOT NULL,
      visual_description TEXT NOT NULL DEFAULT '',
      visual_prompt TEXT NOT NULL DEFAULT '',
      subtitle_text TEXT NOT NULL DEFAULT '',
      duration_sec REAL NOT NULL DEFAULT 8,
      transition TEXT NOT NULL DEFAULT 'fade',
      audio_path TEXT,
      audio_duration_sec REAL,
      audio_status TEXT NOT NULL DEFAULT 'pending',
      visual_path TEXT,
      visual_type TEXT NOT NULL DEFAULT 'motion_graphics',
      visual_provider TEXT NOT NULL DEFAULT 'ffmpeg-motion-graphics',
      visual_status TEXT NOT NULL DEFAULT 'pending',
      error_message TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (job_id) REFERENCES production_jobs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS videos (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL UNIQUE,
      channel_id TEXT NOT NULL,
      script_id TEXT,
      title TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'long',
      aspect_ratio TEXT NOT NULL DEFAULT '16:9',
      resolution TEXT NOT NULL DEFAULT '1920x1080',
      duration_sec REAL NOT NULL DEFAULT 0,
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      mp4_path TEXT NOT NULL,
      thumbnail_png_path TEXT NOT NULL,
      thumbnail_jpg_path TEXT NOT NULL,
      subtitle_srt_path TEXT NOT NULL,
      subtitle_vtt_path TEXT NOT NULL,
      script_txt_path TEXT NOT NULL,
      metadata_json_path TEXT NOT NULL,
      description_txt_path TEXT NOT NULL,
      package_zip_path TEXT NOT NULL,
      visual_provider TEXT NOT NULL,
      voice_name TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      qc_passed INTEGER NOT NULL DEFAULT 1,
      qc_report_json TEXT NOT NULL DEFAULT '{}',
      actual_cost_usd REAL NOT NULL DEFAULT 0,
      production_month TEXT NOT NULL,
      preserved INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cost_logs (
      id TEXT PRIMARY KEY,
      job_id TEXT,
      channel_id TEXT,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      operation TEXT NOT NULL,
      units REAL NOT NULL DEFAULT 1,
      unit_type TEXT NOT NULL DEFAULT 'request',
      cost_usd REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS api_configs (
      id TEXT PRIMARY KEY,
      provider_name TEXT NOT NULL,
      category TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      priority INTEGER NOT NULL DEFAULT 1,
      model_name TEXT NOT NULL,
      config_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'configured',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS policy_references (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      category TEXT NOT NULL,
      summary TEXT NOT NULL,
      checked_date TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS production_limits (
      id TEXT PRIMARY KEY,
      daily_long_max INTEGER NOT NULL DEFAULT 1,
      daily_short_max INTEGER NOT NULL DEFAULT 1,
      daily_total_max INTEGER NOT NULL DEFAULT 2,
      weekly_long_max INTEGER NOT NULL DEFAULT 2,
      weekly_short_max INTEGER NOT NULL DEFAULT 3,
      weekly_total_max INTEGER NOT NULL DEFAULT 5,
      monthly_long_max INTEGER NOT NULL DEFAULT 8,
      monthly_short_max INTEGER NOT NULL DEFAULT 12,
      monthly_total_max INTEGER NOT NULL DEFAULT 20,
      yearly_long_max INTEGER NOT NULL DEFAULT 96,
      yearly_short_max INTEGER NOT NULL DEFAULT 144,
      yearly_total_max INTEGER NOT NULL DEFAULT 240,
      timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS production_limit_audit_log (
      id TEXT PRIMARY KEY,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      previous_json TEXT NOT NULL,
      next_json TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS provider_quotas (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      display_name TEXT NOT NULL,
      model TEXT NOT NULL,
      category TEXT NOT NULL,
      env_key_name TEXT NOT NULL DEFAULT 'GEMINI_API_KEY',
      enabled INTEGER NOT NULL DEFAULT 1,
      is_paid_model INTEGER NOT NULL DEFAULT 0,
      free_only_mode INTEGER NOT NULL DEFAULT 1,
      allow_paid_fallback INTEGER NOT NULL DEFAULT 0,
      auto_pause_on_limit INTEGER NOT NULL DEFAULT 1,
      daily_request_limit INTEGER NOT NULL DEFAULT 50,
      monthly_request_limit INTEGER NOT NULL DEFAULT 1000,
      daily_spend_cap_usd REAL NOT NULL DEFAULT 2.0,
      monthly_spend_cap_usd REAL NOT NULL DEFAULT 20.0,
      quota_exposed_by_provider INTEGER NOT NULL DEFAULT 0,
      quota_documentation_note TEXT NOT NULL DEFAULT '',
      last_rate_limit_at TEXT,
      retry_after_until TEXT,
      last_error TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS provider_usage_events (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      key_identifier TEXT NOT NULL,
      operation TEXT NOT NULL,
      requests_delta INTEGER NOT NULL DEFAULT 1,
      tokens_used INTEGER NOT NULL DEFAULT 0,
      images_generated INTEGER NOT NULL DEFAULT 0,
      video_requests INTEGER NOT NULL DEFAULT 0,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      actual_cost_usd REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ok',
      http_status INTEGER,
      error_message TEXT,
      job_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS google_ai_projects (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      environment_context TEXT NOT NULL DEFAULT 'deployed_app',
      billing_status TEXT NOT NULL DEFAULT 'unverified',
      daily_spending_limit_usd REAL NOT NULL DEFAULT 2.0,
      monthly_spending_limit_usd REAL NOT NULL DEFAULT 20.0,
      safety_allowance_pct INTEGER NOT NULL DEFAULT 85,
      project_rpm_limit INTEGER NOT NULL DEFAULT 15,
      project_tpm_limit INTEGER NOT NULL DEFAULT 250000,
      project_rpd_limit INTEGER NOT NULL DEFAULT 80,
      provider_quota_source TEXT NOT NULL DEFAULT 'unavailable',
      last_capacity_check_at TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS google_ai_keys (
      id TEXT PRIMARY KEY,
      project_id_ref TEXT NOT NULL,
      label TEXT NOT NULL,
      env_var_name TEXT NOT NULL,
      key_fingerprint TEXT NOT NULL,
      usage_context TEXT NOT NULL DEFAULT 'deployed_app',
      is_primary INTEGER NOT NULL DEFAULT 1,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id_ref) REFERENCES google_ai_projects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS download_history (
      id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL,
      asset TEXT NOT NULL,
      filename TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'started',
      confirmed_by TEXT NOT NULL DEFAULT '',
      error_message TEXT,
      attempt_number INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      account_type TEXT NOT NULL DEFAULT 'customer',
      plan_id TEXT NOT NULL DEFAULT 'starter',
      retention_days INTEGER NOT NULL DEFAULT 30,
      storage_quota_bytes INTEGER NOT NULL DEFAULT 5368709120,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer',
      password_hash TEXT NOT NULL DEFAULT '',
      onboarding_completed INTEGER NOT NULL DEFAULT 0,
      accepted_terms_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL DEFAULT 'ws-founder',
      channel_id TEXT,
      kind TEXT NOT NULL DEFAULT 'video',
      title TEXT NOT NULL,
      file_path TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'video/mp4',
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      duration_sec REAL NOT NULL DEFAULT 0,
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      source_provider TEXT NOT NULL DEFAULT 'user_upload',
      source_url TEXT NOT NULL DEFAULT '',
      license_name TEXT NOT NULL DEFAULT 'Creator Owned / Authorized Commercial Use',
      license_status TEXT NOT NULL DEFAULT 'commercial_verified',
      attribution_text TEXT NOT NULL DEFAULT '',
      commercial_use_permitted INTEGER NOT NULL DEFAULT 1,
      attribution_required INTEGER NOT NULL DEFAULT 0,
      monetisation_cleared INTEGER NOT NULL DEFAULT 1,
      tags_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS youtube_connections (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL DEFAULT 'ws-founder',
      channel_id TEXT NOT NULL DEFAULT 'ch-tech-explained',
      youtube_channel_id TEXT NOT NULL DEFAULT '',
      youtube_channel_title TEXT NOT NULL DEFAULT '',
      access_token_enc TEXT NOT NULL DEFAULT '',
      refresh_token_enc TEXT NOT NULL DEFAULT '',
      expires_at TEXT,
      scopes TEXT NOT NULL DEFAULT '',
      connected INTEGER NOT NULL DEFAULT 0,
      last_synced_at TEXT,
      last_error TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS channel_growth_profiles (
      channel_id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL DEFAULT 'ws-founder',
      strategy_json TEXT NOT NULL DEFAULT '{}',
      winning_formats_json TEXT NOT NULL DEFAULT '[]',
      top_hooks_json TEXT NOT NULL DEFAULT '[]',
      audience_gaps_json TEXT NOT NULL DEFAULT '[]',
      ypp_subscribers INTEGER NOT NULL DEFAULT 0,
      ypp_watch_hours REAL NOT NULL DEFAULT 0,
      ypp_shorts_views_90d INTEGER NOT NULL DEFAULT 0,
      ypp_status_note TEXT NOT NULL DEFAULT 'Connect official YouTube Data / Analytics API or manually enter verified Studio counts.',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS channel_analytics_snapshots (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL DEFAULT 'ws-founder',
      source TEXT NOT NULL DEFAULT 'manual',
      snapshot_date TEXT NOT NULL,
      subscribers INTEGER NOT NULL DEFAULT 0,
      views INTEGER NOT NULL DEFAULT 0,
      watch_hours REAL NOT NULL DEFAULT 0,
      ctr_pct REAL,
      avg_view_duration_sec REAL,
      metrics_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS gaming_profiles (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL DEFAULT 'ws-founder',
      genre TEXT NOT NULL,
      title TEXT NOT NULL,
      preset_fps INTEGER NOT NULL DEFAULT 60,
      preset_bitrate_kbps INTEGER NOT NULL DEFAULT 6000,
      encoder_preference TEXT NOT NULL DEFAULT 'auto',
      highlight_audio_db REAL NOT NULL DEFAULT -12.0,
      highlight_motion_threshold REAL NOT NULL DEFAULT 0.35,
      vertical_crop_mode TEXT NOT NULL DEFAULT 'center_zoom',
      subtitle_style TEXT NOT NULL DEFAULT 'bold_gaming',
      intro_hook_template TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS gaming_recordings (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL DEFAULT 'ws-founder',
      channel_id TEXT NOT NULL DEFAULT 'ch-tech-explained',
      profile_id TEXT,
      title TEXT NOT NULL,
      game_title TEXT NOT NULL DEFAULT '',
      genre TEXT NOT NULL DEFAULT 'Action',
      source_type TEXT NOT NULL DEFAULT 'upload',
      file_path TEXT NOT NULL,
      duration_sec REAL NOT NULL DEFAULT 0,
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      highlights_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'analyzed',
      produced_video_ids_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS live_streams (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL DEFAULT 'ws-founder',
      channel_id TEXT NOT NULL DEFAULT 'ch-tech-explained',
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      game_title TEXT NOT NULL DEFAULT '',
      genre TEXT NOT NULL DEFAULT 'Action',
      privacy_status TEXT NOT NULL DEFAULT 'unlisted',
      scheduled_start_at TEXT,
      obs_scene TEXT NOT NULL DEFAULT '',
      obs_status TEXT NOT NULL DEFAULT 'disconnected',
      rtmp_configured INTEGER NOT NULL DEFAULT 0,
      approved_to_publish INTEGER NOT NULL DEFAULT 0,
      approved_to_go_live INTEGER NOT NULL DEFAULT 0,
      stream_status TEXT NOT NULL DEFAULT 'draft',
      youtube_broadcast_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL DEFAULT 'ws-founder',
      user_email TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'technical',
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      diagnostic_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS subscription_plans (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      tagline TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      price_amount REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USD',
      billing_period TEXT NOT NULL DEFAULT 'monthly',
      duration_days INTEGER NOT NULL DEFAULT 30,
      daily_video_limit INTEGER NOT NULL DEFAULT 1,
      monthly_video_limit INTEGER NOT NULL DEFAULT 4,
      daily_script_limit INTEGER NOT NULL DEFAULT 3,
      monthly_script_limit INTEGER NOT NULL DEFAULT 20,
      bulk_batch_max INTEGER NOT NULL DEFAULT 5,
      max_channels INTEGER NOT NULL DEFAULT 2,
      storage_quota_bytes INTEGER NOT NULL DEFAULT 2147483648,
      retention_days INTEGER NOT NULL DEFAULT 30,
      features_json TEXT NOT NULL DEFAULT '{}',
      is_active INTEGER NOT NULL DEFAULT 1,
      is_public INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bank_transfer_configs (
      id TEXT PRIMARY KEY,
      bank_name TEXT NOT NULL DEFAULT '',
      account_name TEXT NOT NULL DEFAULT '',
      account_number TEXT NOT NULL DEFAULT '',
      supported_currency TEXT NOT NULL DEFAULT 'NGN',
      payment_instructions TEXT NOT NULL DEFAULT '',
      reference_prefix TEXT NOT NULL DEFAULT 'TBM',
      reference_rules TEXT NOT NULL DEFAULT '',
      is_configured INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_requests (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      transaction_reference TEXT NOT NULL UNIQUE,
      submitted_bank_ref TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USD',
      status TEXT NOT NULL DEFAULT 'awaiting_transfer',
      proof_file_path TEXT NOT NULL DEFAULT '',
      proof_mime_type TEXT NOT NULL DEFAULT '',
      customer_note TEXT NOT NULL DEFAULT '',
      reviewer_note TEXT NOT NULL DEFAULT '',
      submitted_at TEXT,
      reviewed_at TEXT,
      reviewed_by TEXT,
      subscription_start_at TEXT,
      subscription_expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_unique_bank_ref
      ON payment_requests(submitted_bank_ref)
      WHERE submitted_bank_ref != '' AND status IN ('pending_verification', 'approved');

    CREATE TABLE IF NOT EXISTS workspace_subscriptions (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL UNIQUE,
      plan_id TEXT NOT NULL DEFAULT 'free',
      status TEXT NOT NULL DEFAULT 'active',
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT,
      grace_until TEXT,
      source_payment_id TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS payment_audit_logs (
      id TEXT PRIMARY KEY,
      payment_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      previous_status TEXT NOT NULL DEFAULT '',
      next_status TEXT NOT NULL DEFAULT '',
      detail_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS refund_records (
      id TEXT PRIMARY KEY,
      payment_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USD',
      reason TEXT NOT NULL DEFAULT '',
      reference TEXT NOT NULL DEFAULT '',
      recorded_by TEXT NOT NULL DEFAULT 'Founder',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS email_verification_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      email TEXT NOT NULL,
      code TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS release_calendar (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL DEFAULT 'ws-founder',
      channel_id TEXT NOT NULL,
      topic_id TEXT,
      day_number INTEGER NOT NULL,
      scheduled_date TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'long',
      production_type TEXT NOT NULL DEFAULT 'video',
      narrative_framework TEXT NOT NULL DEFAULT 'Documentary Explainer',
      title TEXT NOT NULL,
      angle TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'General',
      upload_time_wat TEXT NOT NULL DEFAULT '14:00',
      schedule_window_label TEXT NOT NULL DEFAULT '',
      audience_timezone_window TEXT NOT NULL DEFAULT '',
      best_days_note TEXT NOT NULL DEFAULT '',
      monetisation_score INTEGER NOT NULL DEFAULT 88,
      copyright_status TEXT NOT NULL DEFAULT '100% Copyright-Free (Original Script, AI Narration & Royalty-Free/Original Visuals)',
      status TEXT NOT NULL DEFAULT 'planned',
      job_id TEXT,
      video_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_release_calendar_ws_date
      ON release_calendar(workspace_id, scheduled_date, day_number);

    CREATE TABLE IF NOT EXISTS youtube_quota_daily (
      quota_date_utc TEXT PRIMARY KEY,
      units_used INTEGER NOT NULL DEFAULT 0,
      quota_limit INTEGER NOT NULL DEFAULT 10000,
      uploads_count INTEGER NOT NULL DEFAULT 0,
      thumbnails_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS youtube_upload_logs (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL DEFAULT 'ws-founder',
      channel_id TEXT NOT NULL DEFAULT '',
      video_id TEXT NOT NULL DEFAULT '',
      youtube_video_id TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      format TEXT NOT NULL DEFAULT 'short',
      pillar TEXT NOT NULL DEFAULT '',
      category_id TEXT NOT NULL DEFAULT '27',
      privacy_status TEXT NOT NULL DEFAULT 'private',
      publish_at_utc TEXT,
      quota_units_spent INTEGER NOT NULL DEFAULT 0,
      retry_attempts INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      error_message TEXT,
      response_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS community_posts (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL DEFAULT 'ws-founder',
      channel_id TEXT NOT NULL DEFAULT 'ch-finance-wealth',
      script_id TEXT,
      video_id TEXT,
      youtube_video_id TEXT NOT NULL DEFAULT '',
      post_type TEXT NOT NULL DEFAULT 'POLL',
      scheduled_date TEXT NOT NULL,
      publish_time_wat TEXT NOT NULL DEFAULT '15:00',
      publish_at_utc TEXT,
      question_text TEXT NOT NULL,
      poll_options_json TEXT NOT NULL DEFAULT '[]',
      pinned_comment_answer TEXT NOT NULL DEFAULT '',
      image_path TEXT NOT NULL DEFAULT '',
      youtube_post_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'planned',
      error_message TEXT,
      published_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_community_posts_ws_date
      ON community_posts(workspace_id, scheduled_date, status);
  `);

  ensureColumn('topics', 'monetisation_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn('topics', 'monetisation_score', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('topics', 'pillar', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('topics', 'funnel_parent_topic_id', `TEXT`);
  ensureColumn('topics', 'is_funnel_hook', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('release_calendar', 'pillar', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('release_calendar', 'funnel_parent_topic_id', `TEXT`);
  ensureColumn('release_calendar', 'is_funnel_hook', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('scripts', 'pillar', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('scripts', 'community_post_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn('scripts', 'format_spec_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn('videos', 'policy_status', `TEXT NOT NULL DEFAULT 'passed'`);
  ensureColumn('videos', 'policy_report_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn('videos', 'policy_report_txt_path', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('videos', 'production_date', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('videos', 'companion_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn('videos', 'download_count', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('videos', 'last_downloaded_at', `TEXT`);
  ensureColumn('videos', 'download_status', `TEXT NOT NULL DEFAULT 'not_downloaded'`);
  ensureColumn('videos', 'used_status', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('videos', 'used_at', `TEXT`);
  ensureColumn('videos', 'used_youtube_url', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('videos', 'used_notes', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('videos', 'workspace_id', `TEXT NOT NULL DEFAULT 'ws-founder'`);
  ensureColumn('videos', 'source_media_id', `TEXT`);
  ensureColumn('videos', 'licensing_summary_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn('videos', 'master_audio_path', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('videos', 'production_mode', `TEXT NOT NULL DEFAULT 'video'`);
  ensureColumn('videos', 'youtube_video_id', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('videos', 'youtube_upload_status', `TEXT NOT NULL DEFAULT 'not_uploaded'`);
  ensureColumn('videos', 'youtube_scheduled_for', `TEXT`);
  ensureColumn('videos', 'youtube_upload_error', `TEXT`);
  ensureColumn('videos', 'youtube_uploaded_at', `TEXT`);
  ensureColumn('youtube_connections', 'auto_upload_enabled', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('youtube_connections', 'default_privacy', `TEXT NOT NULL DEFAULT 'scheduled'`);
  ensureColumn('youtube_connections', 'token_refreshed_at', `TEXT`);
  ensureColumn('channels', 'workspace_id', `TEXT NOT NULL DEFAULT 'ws-founder'`);
  ensureColumn('channels', 'niche_style', `TEXT NOT NULL DEFAULT 'documentary'`);
  ensureColumn('channels', 'region', `TEXT NOT NULL DEFAULT 'Global'`);
  ensureColumn('channels', 'brand_bible_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn('channels', 'launchpad_kit_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn('channels', 'watermark_url', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('channels', 'analytics_strategy_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn('channels', 'publish_hour_utc', `INTEGER NOT NULL DEFAULT 14`);

  db.exec(`
    CREATE TABLE IF NOT EXISTS channel_analytics_reports (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL DEFAULT 'ws-founder',
      channel_id TEXT NOT NULL,
      window_days INTEGER NOT NULL,
      views INTEGER NOT NULL DEFAULT 0,
      watch_time_hours REAL NOT NULL DEFAULT 0,
      subscribers_gained INTEGER NOT NULL DEFAULT 0,
      subscribers_lost INTEGER NOT NULL DEFAULT 0,
      net_subscribers INTEGER NOT NULL DEFAULT 0,
      avg_view_duration_sec REAL NOT NULL DEFAULT 0,
      avg_view_percentage REAL NOT NULL DEFAULT 0,
      ctr_pct REAL,
      impressions INTEGER NOT NULL DEFAULT 0,
      top_videos_json TEXT NOT NULL DEFAULT '[]',
      traffic_sources_json TEXT NOT NULL DEFAULT '[]',
      demographics_json TEXT NOT NULL DEFAULT '[]',
      geographies_json TEXT NOT NULL DEFAULT '[]',
      daily_series_json TEXT NOT NULL DEFAULT '[]',
      cold_start_mode INTEGER NOT NULL DEFAULT 1,
      raw_response_json TEXT NOT NULL DEFAULT '{}',
      synced_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE
    );
  `);
  ensureColumn('topics', 'workspace_id', `TEXT NOT NULL DEFAULT 'ws-founder'`);
  ensureColumn('content_plans', 'workspace_id', `TEXT NOT NULL DEFAULT 'ws-founder'`);
  ensureColumn('scripts', 'workspace_id', `TEXT NOT NULL DEFAULT 'ws-founder'`);
  ensureColumn('production_jobs', 'workspace_id', `TEXT NOT NULL DEFAULT 'ws-founder'`);
  ensureColumn('production_jobs', 'source_media_id', `TEXT`);
  ensureColumn('production_jobs', 'retry_after_at', `TEXT`);
  ensureColumn('production_jobs', 'pause_reason', `TEXT`);
  ensureColumn('production_jobs', 'batch_id', `TEXT`);
  ensureColumn('production_jobs', 'scheduled_for', `TEXT`);
  ensureColumn('production_jobs', 'editing_options_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn('production_jobs', 'asset_mode', `TEXT NOT NULL DEFAULT 'video'`);
  ensureColumn('users', 'email_verified', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('users', 'verified_at', `TEXT`);
  ensureColumn('users', 'preferred_language', `TEXT NOT NULL DEFAULT 'English'`);
  ensureColumn('users', 'timezone', `TEXT NOT NULL DEFAULT 'UTC'`);
  ensureColumn('users', 'is_suspended', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('users', 'is_admin', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('workspaces', 'is_suspended', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('workspaces', 'default_niche', `TEXT NOT NULL DEFAULT 'AI & Business Technology'`);
  ensureColumn('workspaces', 'preferred_language', `TEXT NOT NULL DEFAULT 'English'`);
  ensureColumn('workspaces', 'timezone', `TEXT NOT NULL DEFAULT 'UTC'`);
  ensureColumn('workspaces', 'region', `TEXT NOT NULL DEFAULT 'Global'`);
  ensureColumn('support_tickets', 'admin_reply', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('support_tickets', 'updated_at', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('provider_quotas', 'project_id_ref', `TEXT NOT NULL DEFAULT 'proj-default'`);
  ensureColumn('provider_quotas', 'rpm_limit', `INTEGER NOT NULL DEFAULT 15`);
  ensureColumn('provider_quotas', 'tpm_limit', `INTEGER NOT NULL DEFAULT 250000`);
  ensureColumn('provider_quotas', 'rpd_limit', `INTEGER NOT NULL DEFAULT 50`);
  ensureColumn('provider_quotas', 'provider_reported_limits_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn('provider_quotas', 'last_verified_at', `TEXT`);
  ensureColumn('provider_usage_events', 'project_id_ref', `TEXT NOT NULL DEFAULT 'proj-default'`);
  ensureColumn('provider_usage_events', 'environment_context', `TEXT NOT NULL DEFAULT 'deployed_app'`);
  ensureColumn('download_history', 'bytes_expected', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('download_history', 'bytes_received', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('download_history', 'started_at', `TEXT`);
  db.exec(`UPDATE download_history SET started_at = created_at WHERE started_at IS NULL`);
  db.exec(`UPDATE download_history SET bytes_expected = file_size_bytes WHERE bytes_expected = 0 AND file_size_bytes > 0`);

  // Backfill production_date cleanly for all existing completed videos using Africa/Lagos timezone
  const missingDates = db
    .prepare(`SELECT id, created_at FROM videos WHERE production_date = '' OR production_date IS NULL`)
    .all() as Array<{ id: string; created_at: string }>;
  for (const row of missingDates) {
    const iso = row.created_at.includes('T') ? row.created_at : row.created_at.replace(' ', 'T') + 'Z';
    const dt = new Date(iso);
    const localDate = formatDateInTimezone(Number.isNaN(dt.getTime()) ? new Date() : dt, 'Africa/Lagos');
    db.prepare(`UPDATE videos SET production_date = ? WHERE id = ?`).run(localDate, row.id);
  }

  seedInitialData();
}

function ensureColumn(table: string, column: string, definition: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function seedInitialData() {
  const existingChannel = db.prepare('SELECT id, name FROM channels WHERE id = ?').get('ch-tech-explained') as
    | { id: string; name: string }
    | undefined;

  if (!existingChannel) {
    db.prepare(`
      INSERT INTO channels (
        id, name, slug, niche, description, target_audience, language,
        logo_url, banner_url, primary_color, secondary_color, categories_json,
        voice_name, voice_accent, voice_speed, voice_tone, visual_style,
        long_duration_min, long_duration_max, short_duration_min, short_duration_max,
        long_per_week, shorts_per_week, production_frequency, preferred_time,
        production_mode, auto_schedule_enabled, intro_enabled, outro_enabled, status
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?
      )
    `).run(
      'ch-tech-explained',
      'Tech Explained',
      'tech-explained',
      'Artificial Intelligence, Smartphones & Gadgets, Apps & Software, Cybersecurity, Tech News, Digital Skills & Future Technology',
      'Tech Explained makes technology simple. Discover AI, gadgets, apps, software, websites, cybersecurity, digital innovations, emerging trends and the technologies shaping our world — explained clearly, practically and simply.\n\nOur content covers:\n- Artificial Intelligence and AI tools.\n- Smartphones, computers and gadgets.\n- Apps, websites and software.\n- Cybersecurity and online safety.\n- Technology news and innovations.\n- Internet, digital skills and useful tutorials.\n- Future technology and discoveries.\n\nOur positioning: Any technology, explained simply.',
      'Curious everyday technology users, students, creators, professionals, and lifelong learners globally',
      'English',
      '/src/assets/images/tech_explained_logo_1795084875409.jpg',
      '/src/assets/images/tech_explained_banner_1795084875232.jpg',
      '#3B82F6',
      '#8B5CF6',
      JSON.stringify([
        'Artificial Intelligence and AI tools',
        'Smartphones, computers and gadgets',
        'Apps, websites and software',
        'Cybersecurity and online safety',
        'Technology news and innovations',
        'Internet, digital skills and useful tutorials',
        'Future technology and discoveries',
      ]),
      'Charon',
      'International English',
      1.0,
      'Clear, practical, friendly technology explainer — any technology, explained simply',
      'Modern technology explainer diagrams, visual comparisons, animated workflows, gadget breakdowns and licensed visuals',
      300,
      600,
      30,
      60,
      2,
      3,
      'daily',
      '08:00',
      'economy',
      1,
      1,
      1,
      'active'
    );
  } else if (existingChannel.name === 'AI & Business Explained') {
    db.prepare(`
      UPDATE channels SET
        name = 'Tech Explained',
        slug = 'tech-explained',
        niche = 'Artificial Intelligence, Smartphones & Gadgets, Apps & Software, Cybersecurity, Tech News, Digital Skills & Future Technology',
        description = ?,
        target_audience = 'Curious everyday technology users, students, creators, professionals, and lifelong learners globally',
        categories_json = ?,
        voice_tone = 'Clear, practical, friendly technology explainer — any technology, explained simply',
        visual_style = 'Modern technology explainer diagrams, visual comparisons, animated workflows, gadget breakdowns and licensed visuals',
        production_frequency = 'daily',
        long_per_week = 2,
        shorts_per_week = 3,
        auto_schedule_enabled = 1,
        updated_at = datetime('now')
      WHERE id = 'ch-tech-explained'
    `).run(
      'Tech Explained makes technology simple. Discover AI, gadgets, apps, software, websites, cybersecurity, digital innovations, emerging trends and the technologies shaping our world — explained clearly, practically and simply.\n\nOur content covers:\n- Artificial Intelligence and AI tools.\n- Smartphones, computers and gadgets.\n- Apps, websites and software.\n- Cybersecurity and online safety.\n- Technology news and innovations.\n- Internet, digital skills and useful tutorials.\n- Future technology and discoveries.\n\nOur positioning: Any technology, explained simply.',
      JSON.stringify([
        'Artificial Intelligence and AI tools',
        'Smartphones, computers and gadgets',
        'Apps, websites and software',
        'Cybersecurity and online safety',
        'Technology news and innovations',
        'Internet, digital skills and useful tutorials',
        'Future technology and discoveries',
      ])
    );
  } else {
    // Align weekly schedule targets for ch-tech-explained if still on old 3/7 defaults
    db.prepare(`
      UPDATE channels SET long_per_week = 2, shorts_per_week = 3
      WHERE id = 'ch-tech-explained' AND long_per_week = 3 AND shorts_per_week = 7
    `).run();
  }

  // Seed separate standby universal future channels (distinct audiences, kept paused until activated)
  const insertStandby = db.prepare(`
    INSERT OR IGNORE INTO channels (
      id, name, slug, niche, description, target_audience, language,
      logo_url, banner_url, primary_color, secondary_color, categories_json,
      voice_name, voice_accent, voice_speed, voice_tone, visual_style,
      long_duration_min, long_duration_max, short_duration_min, short_duration_max,
      long_per_week, shorts_per_week, production_frequency, preferred_time,
      production_mode, auto_schedule_enabled, intro_enabled, outro_enabled, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'paused')
  `);

  const financePillars = [
    'Wealth Mechanics & Money Math',
    'Business Case Studies & Economics',
    'Making Money & Income Systems',
    'Saving & Investing Principles',
    'Risk Analysis & Wealth Management',
  ];

  insertStandby.run(
    'ch-finance-wealth',
    'Wealth Mechanics',
    'wealth-mechanics',
    'Evergreen Finance & Wealth Education: Wealth Mechanics & Money Math, Business Case Studies, Income Systems, Saving & Investing, and Risk Management',
    'Autonomous evergreen financial education channel ("Wealth Mechanics") teaching money math in USD ($), business economics, scalable income systems, saving principles, and risk management with strict YMYL compliance and zero stock/crypto tips.',
    'Working professionals, founders, builders, and global tier-1 learners seeking timeless financial mechanics and USD wealth education',
    'English',
    '/src/assets/images/tech_explained_logo_1795084875409.jpg',
    '/src/assets/images/factory_studio_backdrop_1795084876231.jpg',
    '#F59E0B',
    '#10B981',
    JSON.stringify(financePillars),
    'Charon',
    'International English',
    1.0,
    'Measured, authoritative, objective Wealth Mechanics host & visual storyteller',
    'Dark-mode 3D financial mechanics visuals with glowing gold (#F59E0B) and emerald (#10B981) accents, bold 3-5 word captions, and crisp analytical motion graphics',
    480,
    600,
    45,
    55,
    1,
    6,
    'daily',
    '15:00',
    'economy',
    1
  );

  // Align Wealth Mechanics brand & 7-to-1 cadence (Mon-Sat Shorts 45-55s + Sun Long 8-10m)
  db.prepare(`
    UPDATE channels
    SET name = 'Wealth Mechanics',
        slug = 'wealth-mechanics',
        niche = ?,
        description = ?,
        categories_json = ?,
        primary_color = '#F59E0B',
        secondary_color = '#10B981',
        visual_style = ?,
        long_duration_min = 480,
        long_duration_max = 600,
        short_duration_min = 45,
        short_duration_max = 55,
        long_per_week = 1,
        shorts_per_week = 6,
        production_frequency = 'daily',
        preferred_time = '15:00',
        auto_schedule_enabled = 1,
        status = 'active',
        updated_at = datetime('now')
    WHERE id = 'ch-finance-wealth'
      AND (name = 'Finance & Wealth Education' OR status = 'paused' OR long_duration_max = 720)
  `).run(
    'Evergreen Finance & Wealth Education: Wealth Mechanics & Money Math, Business Case Studies, Income Systems, Saving & Investing, and Risk Management',
    'Autonomous evergreen financial education channel ("Wealth Mechanics") teaching money math in USD ($), business economics, scalable income systems, saving principles, and risk management with strict YMYL compliance and zero stock/crypto tips.',
    JSON.stringify(financePillars),
    'Dark-mode 3D financial mechanics visuals with glowing gold (#F59E0B) and emerald (#10B981) accents, bold 3-5 word captions, and crisp analytical motion graphics'
  );

  // Seed AI SIDE HUSTLE LAB (active 3rd Brand Channel alongside Tech Explained & Wealth Mechanics)
  insertStandby.run(
    'ch-ai-hustle-lab',
    'AI SIDE HUSTLE LAB',
    'ai-side-hustle-lab',
    'AI Workflows, Automation Systems & Digital Freelance Skills',
    'Practical AI workflow systems, automation pipelines, and digital service skills for creators, builders, and solo operators.',
    'Creators, freelancers, solo founders, and automation builders seeking practical $0 AI workflows',
    'English',
    '/src/assets/images/tech_explained_logo_1795084875409.jpg',
    '/src/assets/images/factory_studio_backdrop_1795084876231.jpg',
    '#8B5CF6',
    '#25D6CB',
    JSON.stringify([
      'Zero-Cost AI Productivity Workflows',
      'No-Code & API Automation Blueprints',
      'High-Value Freelance Service Systems',
      'Tool Stack Comparisons & Audits',
      'Mistakes & Client Retention Playbooks',
    ]),
    'Puck',
    'International English',
    1.0,
    'Sharp, practical automation builder and workflow architect',
    'Crisp dark-mode workflow diagrams, automation node maps, and violet-cyan high-contrast motion graphics',
    480,
    600,
    45,
    55,
    1,
    6,
    'daily',
    '15:00',
    'economy',
    1
  );

  db.prepare(`
    UPDATE channels
    SET status = 'active',
        auto_schedule_enabled = 1,
        long_per_week = 1,
        shorts_per_week = 6,
        production_frequency = 'daily',
        updated_at = datetime('now')
    WHERE id = 'ch-ai-hustle-lab' AND status = 'paused'
  `).run();

  // Backfill default brand_bible_json for the 3 primary Brand Channels when empty
  const defaultBrandBibles: Record<string, Record<string, unknown>> = {
    'ch-tech-explained': {
      niche: 'Future Tech, Smartphones, AI Tools & Cybersecurity',
      brandTagline: 'Any Technology, Explained Simply',
      visualArtDirection: 'Modern dark-slate explainer diagrams, glowing cyan/blue hardware teardowns, clean kinetic typography.',
      colorPalette: { primary: '#3B82F6', secondary: '#25D6CB', background: '#0B0F17', accent: '#60A5FA' },
      narratorVoice: 'Charon',
      narratorTone: 'Clear, practical, friendly technology explainer',
      evergreenPillars: [
        { key: 'pillar_1', name: 'AI Systems & Practical Tools', description: 'How real AI architectures and free tools work day-to-day.' },
        { key: 'pillar_2', name: 'Hardware & Chip Engineering', description: 'Smartphones, batteries, silicon, and emerging consumer hardware teardowns.' },
        { key: 'pillar_3', name: 'Cybersecurity & Privacy Mechanics', description: 'Scam prevention, encryption, passwordless auth, and digital safety.' },
        { key: 'pillar_4', name: 'Software & Cloud Infrastructure', description: 'How everyday apps, networks, and cloud engines actually operate.' },
        { key: 'pillar_5', name: 'Future Tech & Discoveries', description: 'Robotics, energy storage, quantum computing, and verified breakthroughs.' },
      ],
      safetyAndMonetizationRules: [
        'Cite verifiable technical facts only — never invent specs, benchmarks, or release dates.',
        'Avoid unsafe hacking instructions; frame cybersecurity strictly around defense and education.',
      ],
      recommendedCategoryId: '28',
      recommendedCategoryName: 'Science & Technology',
    },
    'ch-finance-wealth': {
      niche: 'Finance, Wealth Mechanics & Economic Storytelling',
      brandTagline: 'Money Math, Leverage & Risk Explained',
      visualArtDirection: 'Dark-mode 3D financial mechanics visuals with glowing gold (#F59E0B) and emerald (#10B981) accents and crisp charts.',
      colorPalette: { primary: '#F59E0B', secondary: '#10B981', background: '#0B0F17', accent: '#FBBF24' },
      narratorVoice: 'Kore',
      narratorTone: 'Measured, authoritative, objective Wealth Mechanics host',
      evergreenPillars: financePillars.map((name, idx) => ({
        key: `pillar_${idx + 1}`,
        name,
        description: name,
      })),
      safetyAndMonetizationRules: [
        'Never recommend specific stock tickers or crypto tokens to buy or sell.',
        'Never guarantee investment returns, passive income, or get-rich-quick timelines.',
        'Include educational-only YMYL disclaimer and frame examples in transparent USD ($).',
      ],
      recommendedCategoryId: '27',
      recommendedCategoryName: 'Education',
    },
    'ch-ai-hustle-lab': {
      niche: 'AI Workflows, Automation Systems & Digital Freelance Skills',
      brandTagline: 'Repeatable AI Workflows & Automation',
      visualArtDirection: 'Crisp dark-mode automation node maps, SaaS blueprint UI diagrams, violet (#8B5CF6) and cyan (#25D6CB) accents.',
      colorPalette: { primary: '#8B5CF6', secondary: '#25D6CB', background: '#0B0F17', accent: '#A78BFA' },
      narratorVoice: 'Puck',
      narratorTone: 'Sharp, practical automation builder and workflow architect',
      evergreenPillars: [
        { key: 'pillar_1', name: 'Zero-Cost AI Productivity Workflows', description: 'Automating research, docs, and client deliverables with free tools.' },
        { key: 'pillar_2', name: 'No-Code & API Automation Blueprints', description: 'Connecting forms, spreadsheets, webhooks, and AI agents cleanly.' },
        { key: 'pillar_3', name: 'High-Value Freelance Service Systems', description: 'Productized video, design, and operations workflows.' },
        { key: 'pillar_4', name: 'Tool Stack Comparisons & Audits', description: 'Side-by-side workflow speed and cost breakdowns.' },
        { key: 'pillar_5', name: 'Mistakes & Client Retention Playbooks', description: 'Avoiding low-quality AI spam and building durable client trust.' },
      ],
      safetyAndMonetizationRules: [
        'Never promise guaranteed monthly income or effortless overnight earnings.',
        'Focus on real tool demonstrations, honest time savings, and verifiable unit economics.',
      ],
      recommendedCategoryId: '27',
      recommendedCategoryName: 'Education',
    },
  };

  for (const [channelId, bible] of Object.entries(defaultBrandBibles)) {
    db.prepare(`
      UPDATE channels
      SET brand_bible_json = ?, updated_at = datetime('now')
      WHERE id = ? AND (brand_bible_json IS NULL OR brand_bible_json = '' OR brand_bible_json = '{}')
    `).run(JSON.stringify(bible), channelId);
  }

  insertStandby.run(
    'ch-science-education',
    'Science & Premium Education',
    'science-premium-education',
    'Science Discoveries, Engineering, Space & Technology Breakthroughs',
    'Complex scientific breakthroughs, aerospace engineering, energy systems, and natural phenomena explained visually and accurately for curious global learners.',
    'Lifelong learners, students, educators, and STEM enthusiasts globally',
    'English',
    '/src/assets/images/tech_explained_logo_1795084875409.jpg',
    '/src/assets/images/factory_studio_backdrop_1795084876231.jpg',
    '#6366F1',
    '#06B6D4',
    JSON.stringify(['Engineering breakthroughs', 'Space & astronomy', 'Clean energy', 'Physics & computing', 'Scientific history']),
    'Zephyr',
    'International English',
    1.0,
    'Curious, authoritative science documentary narrator',
    'High-contrast scientific schematics, timeline cards, and deep-space inspired motion graphics',
    360,
    600,
    30,
    60,
    2,
    3,
    'weekly',
    '10:00',
    'economy',
    0
  );

  insertStandby.run(
    'ch-african-folktales',
    'African Animation & Folktales',
    'african-animation-folktales',
    'African Folktales, Animated Stories, Cultural History & Moral Lessons',
    'Original animated storytelling bringing classic and newly imagined African folktales, proverbs, historical legends, and character-driven moral lessons to life.',
    'Global families, cultural storytellers, diaspora audiences, and animation fans (note: review Made-for-Kids classification per episode)',
    'English',
    '/src/assets/images/tech_explained_logo_1795084875409.jpg',
    '/src/assets/images/factory_studio_backdrop_1795084876231.jpg',
    '#D97706',
    '#EA580C',
    JSON.stringify(['Animated folktales', 'African legends & kingdoms', 'Moral lesson stories', 'Anansi & Tortoise fables', 'Cultural proverbs']),
    'Kore',
    'Warm Storyteller English',
    0.96,
    'Warm, expressive African fireside storyteller and animated narrator',
    'Animated cartoon storytelling, warm illustrated storybook frames, vibrant folktale motifs and expressive scene transitions',
    240,
    480,
    35,
    60,
    2,
    3,
    'weekly',
    '16:00',
    'hybrid',
    0
  );

  // Seed or update high-value AI & Business topics
  const insertTopic = db.prepare(`
    INSERT OR IGNORE INTO topics (
      id, channel_id, title, angle, format, category,
      relevance_score, originality_score, interest_score, overall_score,
      research_summary, references_json, target_duration_sec, status,
      monetisation_score, monetisation_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const strategicTopics = [
    {
      id: 'top-ab-01',
      title: 'The AI Tools That Can Run an Entire Business',
      angle: 'Practical breakdown of how small teams combine AI workflow agents, CRM automation, billing, and customer support responsibly.',
      format: 'long',
      category: 'AI tools & business workflows',
      duration: 360,
      rel: 96,
      orig: 90,
      intr: 95,
      monScore: 91,
    },
    {
      id: 'top-ab-02',
      title: '7 Business Automations That Save Thousands of Hours',
      angle: 'Real-world operational automations for invoice processing, lead qualification, onboarding, and weekly reporting.',
      format: 'long',
      category: 'Business automation',
      duration: 340,
      rel: 95,
      orig: 91,
      intr: 93,
      monScore: 92,
    },
    {
      id: 'top-ab-03',
      title: 'Best AI Agents for Small Businesses',
      angle: 'Objective comparison of real autonomous and semi-autonomous software agents, pricing models, and security guardrails.',
      format: 'long',
      category: 'AI tools & business workflows',
      duration: 360,
      rel: 94,
      orig: 89,
      intr: 94,
      monScore: 90,
    },
    {
      id: 'top-ab-04',
      title: 'How Companies Are Using AI to Make Money',
      angle: 'Case-study analysis of documented B2B efficiency gains, automated customer service, and SaaS productization without hype.',
      format: 'long',
      category: 'AI business ideas',
      duration: 380,
      rel: 93,
      orig: 90,
      intr: 92,
      monScore: 89,
    },
    {
      id: 'top-ab-05',
      title: 'The Best CRM Software for Growing Businesses',
      angle: 'Neutral architectural comparison of HubSpot, Zoho, Pipedrive, and Salesforce for lean growing teams.',
      format: 'long',
      category: 'SaaS software comparisons',
      duration: 360,
      rel: 95,
      orig: 88,
      intr: 90,
      monScore: 94,
    },
    {
      id: 'top-ab-06',
      title: 'Cloud Computing Explained for Beginners',
      angle: 'Clear visual explanation of IaaS, PaaS, serverless compute, cloud storage costs, and how modern SaaS scales.',
      format: 'long',
      category: 'Cloud computing',
      duration: 330,
      rel: 92,
      orig: 91,
      intr: 90,
      monScore: 88,
    },
    {
      id: 'top-ab-07',
      title: 'How Cybercriminals Steal Business Data (And How Teams Defend Against It)',
      angle: 'Defensive cybersecurity walkthrough covering phishing tokens, MFA fatigue, exposed cloud buckets, and zero-trust basics.',
      format: 'long',
      category: 'Cybersecurity & data protection',
      duration: 360,
      rel: 95,
      orig: 92,
      intr: 94,
      monScore: 91,
    },
    {
      id: 'top-ab-08',
      title: '10 AI Business Ideas Worth Understanding',
      angle: 'Grounded evaluation of B2B micro-SaaS, compliance automation, localization workflows, and vertical AI services.',
      format: 'long',
      category: 'AI business ideas',
      duration: 400,
      rel: 91,
      orig: 88,
      intr: 93,
      monScore: 87,
    },
    {
      id: 'top-te-s01',
      title: 'One Free Browser Shortcut That Saves 30 Minutes Daily',
      angle: 'Quick vertical productivity workflow for knowledge workers and remote operators.',
      format: 'short',
      category: 'Digital productivity',
      duration: 45,
      rel: 94,
      orig: 86,
      intr: 95,
      monScore: 82,
    },
    {
      id: 'top-te-s02',
      title: 'Stop Paying for PDF Editors — Use This Free Open Tool Instead',
      angle: 'Fast 45-second breakdown of free open-source PDF editing without watermarks for small businesses.',
      format: 'short',
      category: 'SaaS software comparisons',
      duration: 45,
      rel: 96,
      orig: 89,
      intr: 96,
      monScore: 85,
    },
  ];

  for (const t of strategicTopics) {
    const overall = Math.round((t.rel + t.orig + t.intr) / 3);
    const defaultMon = JSON.stringify({
      composite_value_score: t.monScore,
      commercial_audience_value: { score: t.monScore, note: 'Strong B2B, founder, and software-buyer intent.' },
      advertiser_relevance: { score: t.monScore, note: 'Relevant to SaaS, cloud, productivity, and security advertisers.' },
      search_interest: { score: t.intr, note: 'Consistent evergreen search demand across commercial queries.' },
      audience_geography: { score: 88, note: 'High resonance in US, UK, Canada, EU, and emerging African tech hubs.' },
      affiliate_opportunities: { score: 86, note: 'Legitimate SaaS, cloud hosting, and workflow tool referrals.' },
      sponsorship_potential: { score: 85, note: 'Fits B2B software and cybersecurity sponsor integrations.' },
      competition_level: { score: 74, label: 'Medium-High', note: 'Differentiate via real architectural depth and honest pros/cons.' },
      originality_score: { score: t.orig, note: 'Practical workflow analysis avoids generic listicle repetition.' },
      research_confidence: { score: 90, note: 'Grounded in real documented software capabilities.' },
      production_cost_efficiency: { score: 94, estimated_usd: 0.015, note: 'High editorial value relative to low AI narration/render cost.' },
      disclosure_note: 'Evaluation reflects editorial & commercial positioning signals only — not guaranteed RPM, CPM, views, or YouTube Partner Programme approval.',
    });
    insertTopic.run(
      t.id,
      'ch-tech-explained',
      t.title,
      t.angle,
      t.format,
      t.category,
      t.rel,
      t.orig,
      t.intr,
      overall,
      'Strategic high-value AI, SaaS & business technology educational topic.',
      JSON.stringify([]),
      t.duration,
      'idea',
      t.monScore,
      defaultMon
    );
  }

  insertTopic.run(
    'top-af-01',
    'ch-african-folktales',
    'The Tortoise and the Drum of Wisdom — Animated African Folktale',
    'Original animated adaptation exploring why shared community wisdom outlasts selfish ambition.',
    'long',
    'Animated folktales',
    92,
    95,
    94,
    94,
    'Classic West African moral folktale adapted into stylized animated scenes with clear storytelling and lesson.',
    JSON.stringify([]),
    240,
    'idea',
    76,
    JSON.stringify({
      composite_value_score: 76,
      commercial_audience_value: { score: 68, note: 'Broad cultural and family storytelling audience; children-focused episodes may have personalized-ad limits.' },
      advertiser_relevance: { score: 70, note: 'Family-safe cultural, publishing, and educational brands.' },
      search_interest: { score: 84, note: 'Strong diaspora and educational search demand for African folktales.' },
      audience_geography: { score: 82, note: 'Nigeria, Ghana, Kenya, South Africa, UK, US, and global diaspora.' },
      affiliate_opportunities: { score: 65, note: 'Illustrated storybooks and cultural learning kits.' },
      sponsorship_potential: { score: 72, note: 'Cultural platforms and family education initiatives.' },
      competition_level: { score: 82, label: 'Low-Medium', note: 'High differentiation potential with original visual storytelling.' },
      originality_score: { score: 95, note: 'Original script, voice performance, and custom animated scenes.' },
      research_confidence: { score: 88, note: 'Rooted in documented oral storytelling traditions.' },
      production_cost_efficiency: { score: 85, estimated_usd: 0.08, note: 'Efficient stylized scene generation.' },
      disclosure_note: 'Evaluation reflects editorial & commercial positioning signals only — not guaranteed RPM, CPM, views, or YouTube Partner Programme approval.',
    })
  );

  insertTopic.run(
    'top-af-02',
    'ch-african-folktales',
    'Queen Amina of Zazzau: Strategy, Walls & Courage',
    'Animated historical story highlighting leadership, trade routes, and resilience in 16th-century Hausaland.',
    'long',
    'African legends & kingdoms',
    94,
    93,
    93,
    93,
    'Factual historical storytelling paired with animated illustrated scenes.',
    JSON.stringify([]),
    300,
    'idea',
    80,
    JSON.stringify({
      composite_value_score: 80,
      commercial_audience_value: { score: 76, note: 'General history and documentary audience (not restricted to young children).' },
      advertiser_relevance: { score: 78, note: 'Streaming documentaries, audiobooks, and education platforms.' },
      search_interest: { score: 86, note: 'Steady global interest in African kingdoms and history.' },
      audience_geography: { score: 84, note: 'Global English-speaking history audience.' },
      affiliate_opportunities: { score: 72, note: 'History books and educational subscriptions.' },
      sponsorship_potential: { score: 76, note: 'Documentary networks and language/learning apps.' },
      competition_level: { score: 84, label: 'Low', note: 'Underserved high-quality animated African history niche.' },
      originality_score: { score: 93, note: 'Original historical narrative and scene direction.' },
      research_confidence: { score: 91, note: 'Grounded in established West African historical records.' },
      production_cost_efficiency: { score: 85, estimated_usd: 0.09, note: 'Compact scene count with deep narration.' },
      disclosure_note: 'Evaluation reflects editorial & commercial positioning signals only — not guaranteed RPM, CPM, views, or YouTube Partner Programme approval.',
    })
  );

  const insertPolicyRef = db.prepare(`
    INSERT OR IGNORE INTO policy_references (id, title, url, category, summary, checked_date)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const policyRefs = [
    {
      id: 'pol-ypp-inauthentic',
      title: 'YouTube Channel Monetization Policies (Original & Inauthentic Content)',
      url: 'https://support.google.com/youtube/answer/1311392?hl=en',
      category: 'Monetization & Originality',
      summary: 'Requires meaningful original creative contribution; mass-produced, repetitive, or reused content without transformative value is ineligible.',
      checked_date: '2026-11-19',
    },
    {
      id: 'pol-synthetic-disclosure',
      title: 'Disclosing Altered or Synthetic Content',
      url: 'https://support.google.com/youtube/answer/14328491?hl=en',
      category: 'Synthetic Media',
      summary: 'Requires disclosure when realistic altered or synthetic visuals/audio could mislead viewers into thinking real people/events occurred.',
      checked_date: '2026-11-19',
    },
    {
      id: 'pol-advertiser-friendly',
      title: 'Advertiser-Friendly Content Guidelines',
      url: 'https://support.google.com/youtube/answer/6162278?hl=en',
      category: 'Advertiser Suitability',
      summary: 'Outlines topics and framing affecting ad suitability, including safety, sensitive events, and accurate context.',
      checked_date: '2026-11-19',
    },
    {
      id: 'pol-community-guidelines',
      title: 'YouTube Community Guidelines',
      url: 'https://www.youtube.com/howyoutubeworks/policies/community-guidelines/',
      category: 'Platform Safety',
      summary: 'Core safety rules prohibiting harmful misinformation, dangerous acts, harassment, and spam.',
      checked_date: '2026-11-19',
    },
    {
      id: 'pol-copyright-fair-use',
      title: 'Copyright & Licensing Guidance',
      url: 'https://support.google.com/youtube/answer/2797466?hl=en',
      category: 'Copyright',
      summary: 'Creators must hold commercial rights/licenses for all audio, footage, and visual assets used.',
      checked_date: '2026-11-19',
    },
  ];
  for (const r of policyRefs) {
    insertPolicyRef.run(r.id, r.title, r.url, r.category, r.summary, r.checked_date);
  }

  // Seed Strict Video Production Limit Controller defaults (hard ceilings)
  db.prepare(`
    INSERT OR IGNORE INTO production_limits (
      id, daily_long_max, daily_short_max, daily_total_max,
      weekly_long_max, weekly_short_max, weekly_total_max,
      monthly_long_max, monthly_short_max, monthly_total_max,
      yearly_long_max, yearly_short_max, yearly_total_max,
      timezone, enabled
    ) VALUES ('global', 1, 1, 2, 2, 3, 5, 8, 12, 20, 96, 144, 240, 'Africa/Lagos', 1)
  `).run();

  // Seed Google AI Project & Key Registry (project-level shared quota pool — multiple keys share 1x project pool)
  const rawGemini = process.env.GEMINI_API_KEY?.trim() || '';
  const maskedGemini = rawGemini
    ? rawGemini.length <= 8
      ? '***configured'
      : `env:GEMINI_API_KEY (***${rawGemini.slice(-4)})`
    : 'not_configured';
  const cloudProjectId =
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    process.env.GCLOUD_PROJECT?.trim() ||
    'google-ai-studio-default-project';

  db.prepare(`
    INSERT OR IGNORE INTO google_ai_projects (
      id, project_id, display_name, environment_context, billing_status,
      daily_spending_limit_usd, monthly_spending_limit_usd, safety_allowance_pct,
      project_rpm_limit, project_tpm_limit, project_rpd_limit,
      provider_quota_source, notes
    ) VALUES (?, ?, ?, 'deployed_app', 'unverified', 2.0, 20.0, 85, 15, 250000, 80, 'unavailable', ?)
  `).run(
    'proj-default',
    cloudProjectId,
    'Primary Google AI Studio / Gemini Project',
    'Google Gemini quotas apply at the Google Cloud project level. Multiple API keys in this project share this single project quota pool.'
  );

  db.prepare(`
    INSERT OR IGNORE INTO google_ai_keys (
      id, project_id_ref, label, env_var_name, key_fingerprint, usage_context, is_primary, enabled
    ) VALUES ('key-runtime-gemini', 'proj-default', 'Deployed App Runtime Key', 'GEMINI_API_KEY', ?, 'deployed_app', 1, ?)
  `).run(maskedGemini, rawGemini ? 1 : 0);

  db.prepare(`UPDATE google_ai_keys SET key_fingerprint = ?, enabled = ? WHERE id = 'key-runtime-gemini'`).run(
    maskedGemini,
    rawGemini ? 1 : 0
  );

  // Seed Provider Quota & Budget Protection entries
  const insertQuota = db.prepare(`
    INSERT OR IGNORE INTO provider_quotas (
      id, project_id_ref, provider, display_name, model, category, env_key_name,
      enabled, is_paid_model, free_only_mode, allow_paid_fallback, auto_pause_on_limit,
      daily_request_limit, monthly_request_limit, daily_spend_cap_usd, monthly_spend_cap_usd,
      rpm_limit, tpm_limit, rpd_limit,
      quota_exposed_by_provider, quota_documentation_note
    ) VALUES (?, 'proj-default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `);

  insertQuota.run(
    'pq-gemini-text',
    'google-gemini',
    'Google Gemini Text & Grounded Research',
    'gemini-4-hydrogen',
    'llm',
    'GEMINI_API_KEY',
    1,
    0,
    1,
    0,
    1,
    80,
    1500,
    1.5,
    15.0,
    15,
    250000,
    80,
    'Google Gemini Developer API does not return remaining daily quota headers in responses. Usage is tracked locally against conservative manual caps; see ai.google.dev/gemini-api/docs/rate-limits.'
  );
  insertQuota.run(
    'pq-gemini-tts',
    'google-gemini-tts',
    'Google Gemini Neural TTS Narration',
    'gemini-3.8-flash-lite-tts',
    'tts',
    'GEMINI_API_KEY',
    1,
    0,
    1,
    0,
    1,
    10,
    250,
    1.0,
    10.0,
    5,
    50000,
    10,
    'Free-tier preview TTS models currently enforce strict per-day request limits (observed 10 RPD on lite; fallback gemini-3.8-flash-tts). Multi-scene batching minimizes requests per video.'
  );
  insertQuota.run(
    'pq-gemini-image',
    'google-gemini-image',
    'Google Gemini Image Generation',
    'gemini-3.1-flash-lite-image',
    'image',
    'GEMINI_API_KEY',
    1,
    1,
    1,
    0,
    1,
    25,
    400,
    1.0,
    10.0,
    10,
    100000,
    25,
    'Image generation often requires billing/paid tier. Blocked in Free-Only mode unless Paid Fallback is explicitly enabled by owner.'
  );
  insertQuota.run(
    'pq-gemini-veo',
    'google-veo-omni',
    'Google Veo / Omni AI Video Generation',
    'gemini-omni-1.2-flash',
    'video',
    'GEMINI_API_KEY',
    1,
    1,
    1,
    0,
    1,
    10,
    100,
    2.5,
    25.0,
    2,
    50000,
    10,
    'Paid video-generation model. Blocked when Free-Only mode is active; falls back transparently to licensed stock or FFmpeg motion graphics.'
  );
  insertQuota.run(
    'pq-pexels',
    'pexels-stock',
    'Pexels Free Commercial Stock Footage',
    'pexels-v1',
    'stock_video',
    'PEXELS_API_KEY',
    process.env.PEXELS_API_KEY ? 1 : 0,
    0,
    1,
    0,
    1,
    150,
    3000,
    0.0,
    0.0,
    200,
    0,
    150,
    'Free commercial stock license; optional PEXELS_API_KEY secret. Standard Pexels API rate limit is 200 requests/hour.'
  );

  const defaultSettings: Record<string, unknown> = {
    monthly_budget_usd: Number(process.env.FACTORY_MONTHLY_BUDGET_USD || 50),
    max_concurrent_jobs: 1,
    storage_retention_days: Number(process.env.STORAGE_RETENTION_DAYS || 0),
    default_production_mode: 'economy',
    auto_pause_on_budget: true,
    default_video_resolution: '1920x1080',
    default_short_resolution: '1080x1920',
    default_fps: 30,
    ambient_music_enabled: true,
    owner_name: 'Afolabi Oluwadamilare Simeon',
    studio_name: 'SimeonJrStudios',
  };

  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO system_settings (key, value_json) VALUES (?, ?)
  `);
  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, JSON.stringify(v));
  }

  const defaultApis = [
    {
      id: 'api-gemini-text',
      provider_name: 'Google Gemini (Script & Research)',
      category: 'llm',
      enabled: 1,
      priority: 1,
      model_name: 'gemini-4-hydrogen',
      config_json: JSON.stringify({ grounding: 'googleSearch', thinkingLevel: 'LOW' }),
      status: process.env.GEMINI_API_KEY ? 'active' : 'missing_env',
    },
    {
      id: 'api-gemini-tts',
      provider_name: 'Google Gemini TTS (Narration)',
      category: 'tts',
      enabled: 1,
      priority: 1,
      model_name: 'gemini-3.8-flash-lite-tts',
      config_json: JSON.stringify({ sampleRate: 24000, format: 'wav' }),
      status: process.env.GEMINI_API_KEY ? 'active' : 'missing_env',
    },
    {
      id: 'api-gemini-veo',
      provider_name: 'Google Veo / Omni Flash (AI Video)',
      category: 'video',
      enabled: 1,
      priority: 1,
      model_name: 'gemini-omni-1.2-flash',
      config_json: JSON.stringify({ requiresPaidKey: true, resolution: '720p', fallbackOnLimit: true }),
      status: process.env.GEMINI_API_KEY ? 'available_with_paid_key' : 'missing_env',
    },
    {
      id: 'api-gemini-image',
      provider_name: 'Gemini Image (Scene & Thumbnail Frames)',
      category: 'image',
      enabled: 1,
      priority: 2,
      model_name: 'gemini-3.1-flash-lite-image',
      config_json: JSON.stringify({ requiresPaidKey: true, fallbackOnLimit: true }),
      status: process.env.GEMINI_API_KEY ? 'available_with_paid_key' : 'missing_env',
    },
    {
      id: 'api-pexels-stock',
      provider_name: 'Pexels Licensed Stock Video (Optional)',
      category: 'stock_video',
      enabled: process.env.PEXELS_API_KEY ? 1 : 0,
      priority: 3,
      model_name: 'pexels-v1',
      config_json: JSON.stringify({ license: 'Pexels Free Commercial License', optional: true }),
      status: process.env.PEXELS_API_KEY ? 'active' : 'optional_unconfigured',
    },
    {
      id: 'api-pixabay-stock',
      provider_name: 'Pixabay Free Commercial Stock Media (Optional)',
      category: 'stock_media',
      enabled: process.env.PIXABAY_API_KEY ? 1 : 0,
      priority: 2,
      model_name: 'pixabay-api',
      config_json: JSON.stringify({ license: 'Pixabay Content License (Commercial Safe)', optional: true }),
      status: process.env.PIXABAY_API_KEY ? 'active' : 'optional_unconfigured',
    },
    {
      id: 'api-youtube-oauth',
      provider_name: 'YouTube Data & Analytics API (Optional OAuth)',
      category: 'analytics',
      enabled: process.env.YOUTUBE_CLIENT_ID && process.env.YOUTUBE_CLIENT_SECRET ? 1 : 0,
      priority: 4,
      model_name: 'youtube-data-v3',
      config_json: JSON.stringify({ manualUploadOnly: true }),
      status: process.env.YOUTUBE_CLIENT_ID && process.env.YOUTUBE_CLIENT_SECRET ? 'configured' : 'optional_unconfigured',
    },
    {
      id: 'api-ffmpeg-local',
      provider_name: 'Local FFmpeg Motion & Rendering Engine',
      category: 'renderer',
      enabled: 1,
      priority: 1,
      model_name: 'ffmpeg-libx264-aac',
      config_json: JSON.stringify({ codec: 'h264', audioCodec: 'aac', fps: 30 }),
      status: 'active',
    },
  ];

  const insertApi = db.prepare(`
    INSERT OR IGNORE INTO api_configs (id, provider_name, category, enabled, priority, model_name, config_json, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const a of defaultApis) {
    insertApi.run(a.id, a.provider_name, a.category, a.enabled, a.priority, a.model_name, a.config_json, a.status);
  }

  insertQuota.run(
    'pq-pixabay',
    'pixabay-stock',
    'Pixabay Free Commercial Stock Video & Images',
    'pixabay-api',
    'stock_media',
    'PIXABAY_API_KEY',
    process.env.PIXABAY_API_KEY ? 1 : 0,
    0,
    1,
    0,
    1,
    200,
    5000,
    0.0,
    0.0,
    100,
    0,
    200,
    'Free commercial Pixabay Content License; optional PIXABAY_API_KEY secret supporting video, photo, and illustration searches.'
  );

  // Seed Founder Permanent Workspace (retention_days = 0 => never auto-deletes)
  db.prepare(`
    INSERT OR IGNORE INTO workspaces (
      id, name, slug, account_type, plan_id, retention_days, storage_quota_bytes, is_active
    ) VALUES (
      'ws-founder', 'SimeonJrStudios Founder Studio', 'founder-studio', 'founder', 'founder_unlimited', 0, 0, 1
    )
  `).run();

  db.prepare(`
    INSERT OR IGNORE INTO users (
      id, workspace_id, email, full_name, role, password_hash, onboarding_completed, accepted_terms_at, email_verified, verified_at
    ) VALUES (
      'usr-founder', 'ws-founder', 'dammyblack88@gmail.com', 'Afolabi Oluwadamilare Simeon', 'founder', '', 1, datetime('now'), 1, datetime('now')
    )
  `).run();

  db.prepare(`
    UPDATE users SET email_verified = 1, is_admin = 1, verified_at = COALESCE(verified_at, datetime('now'))
    WHERE id = 'usr-founder'
  `).run();

  // Seed configurable Tubamintai subscription plans (editable dynamically by Founder in Admin Console)
  const insertPlan = db.prepare(`
    INSERT OR IGNORE INTO subscription_plans (
      id, name, tagline, description, price_amount, currency, billing_period, duration_days,
      daily_video_limit, monthly_video_limit, daily_script_limit, monthly_script_limit,
      bulk_batch_max, max_channels, storage_quota_bytes, retention_days, features_json,
      is_active, is_public, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertPlan.run(
    'founder_unlimited',
    'Founder Studio',
    'Internal Owner Control Plane',
    'Permanent Founder studio workspace governed by internal Global Ceiling Controller settings.',
    0,
    'USD',
    'founder_internal',
    0,
    999,
    9999,
    999,
    9999,
    20,
    99,
    0,
    0,
    JSON.stringify({
      aiScripts: true,
      thumbnails: true,
      narration: true,
      videoEditing: true,
      bulkProduction: true,
      contentScheduling: true,
      uploadCompanion: true,
      policyChecks: true,
    }),
    1,
    0,
    0
  );

  insertPlan.run(
    'free',
    'Free Creator',
    'Free Forever Within Platform Capacity',
    'Start exploring universal niches, AI scripting, thumbnails, narration, and ready-to-upload packages with zero card required.',
    0,
    'USD',
    'free_forever',
    0,
    1,
    4,
    3,
    15,
    5,
    2,
    2 * 1024 ** 3,
    30,
    JSON.stringify({
      aiScripts: true,
      thumbnails: true,
      narration: true,
      videoEditing: true,
      bulkProduction: true,
      contentScheduling: true,
      uploadCompanion: true,
      policyChecks: true,
    }),
    1,
    1,
    1
  );

  insertPlan.run(
    'pro',
    'Pro Creator',
    'Consistent Weekly Channel Growth',
    'Higher monthly render allowances, 10-video batch generation, extended asset retention, and priority worker scheduling.',
    19,
    'USD',
    'monthly',
    30,
    4,
    30,
    15,
    120,
    10,
    5,
    20 * 1024 ** 3,
    60,
    JSON.stringify({
      aiScripts: true,
      thumbnails: true,
      narration: true,
      videoEditing: true,
      bulkProduction: true,
      contentScheduling: true,
      uploadCompanion: true,
      policyChecks: true,
      priorityQueue: true,
    }),
    1,
    1,
    2
  );

  insertPlan.run(
    'studio',
    'Studio / Business',
    'Multi-Niche Production Teams',
    'High-volume creator studios managing multiple brands, 20-video bulk batches, extended storage, and commercial packaging.',
    49,
    'USD',
    'monthly',
    30,
    10,
    100,
    35,
    350,
    20,
    15,
    100 * 1024 ** 3,
    90,
    JSON.stringify({
      aiScripts: true,
      thumbnails: true,
      narration: true,
      videoEditing: true,
      bulkProduction: true,
      contentScheduling: true,
      uploadCompanion: true,
      policyChecks: true,
      priorityQueue: true,
      multiChannelTeam: true,
    }),
    1,
    1,
    3
  );

  db.prepare(`
    INSERT OR IGNORE INTO workspace_subscriptions (id, workspace_id, plan_id, status)
    VALUES ('sub-founder', 'ws-founder', 'founder_unlimited', 'active')
  `).run();

  db.prepare(`
    INSERT OR IGNORE INTO bank_transfer_configs (
      id, bank_name, account_name, account_number, supported_currency,
      payment_instructions, reference_prefix, reference_rules, is_configured
    ) VALUES (
      'default', '', '', '', 'NGN',
      'Transfer the exact package amount to the bank account below and submit your bank transfer reference and receipt screenshot for manual Founder verification.',
      'TBM',
      'Always include your unique TBM-... checkout reference in your bank transfer narration.',
      0
    )
  `).run();

  // Seed 7 Gaming Studio Genre Presets
  const insertGamingProfile = db.prepare(`
    INSERT OR IGNORE INTO gaming_profiles (
      id, workspace_id, genre, title, preset_fps, preset_bitrate_kbps, encoder_preference,
      highlight_audio_db, highlight_motion_threshold, vertical_crop_mode, subtitle_style, intro_hook_template, notes
    ) VALUES (?, 'ws-founder', ?, ?, ?, ?, 'auto', ?, ?, ?, ?, ?, ?)
  `);
  const gamingGenres = [
    ['gp-action', 'Action', 'Action / Boss Fights & Combos', 60, 8000, -10.5, 0.35, 'center_zoom', 'bold_gaming', 'Wait until you see this final-second parry combo!', 'Captures boss phases, dodge timing, and crowd/SFX peaks.'],
    ['gp-adventure', 'Adventure', 'Adventure / Story & Exploration', 60, 6500, -14.0, 0.28, 'cinematic_fit', 'story_clean', 'This hidden area completely changed the entire run.', 'Preserves dialogue clarity and wide-aspect scenic discoveries.'],
    ['gp-shooting', 'Shooting', 'FPS / Tactical & Clutch Rounds', 60, 9000, -9.5, 0.38, 'center_zoom', 'high_impact', '1v4 clutch with almost zero health left — watch this.', 'Targets gunfire bursts, round wins, and sudden silence drops.'],
    ['gp-racing', 'Racing', 'Racing / Overtakes & Lap Records', 60, 8500, -11.0, 0.40, 'center_zoom', 'telemetry_hud', 'Last-lap overtake from P6 through the chicane.', 'Locks onto high-speed corner passes and photo finishes.'],
    ['gp-survival', 'Survival', 'Survival / Base Builds & Raids', 60, 6000, -12.0, 0.32, 'center_zoom', 'bold_gaming', 'Day 100 night raid nearly wiped out our entire base.', 'Balances tense quiet ambush buildup with sudden chaos peaks.'],
    ['gp-sports', 'Sports', 'Sports / Last-Minute Goals & Plays', 60, 8000, -10.0, 0.36, 'center_zoom', 'broadcast_pop', '90th-minute winner from outside the box!', 'Detects crowd roar spikes and camera-cut replays.'],
    ['gp-simulation', 'Simulation', 'Simulation / Tycoons & Precision Builds', 30, 5500, -15.0, 0.25, 'cinematic_fit', 'clean_tutorial', 'How this layout fixed our entire city bottleneck.', 'Crisp HUD readability for strategic builds and tutorials.'],
  ] as const;
  for (const g of gamingGenres) {
    insertGamingProfile.run(...g);
  }
}

export function getSetting<T>(key: string, fallback: T): T {
  const row = db.prepare('SELECT value_json FROM system_settings WHERE key = ?').get(key) as { value_json: string } | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return fallback;
  }
}

export function setSetting(key: string, value: unknown) {
  db.prepare(`
    INSERT INTO system_settings (key, value_json, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')
  `).run(key, JSON.stringify(value));
}

export function getMonthlySpendUsd(): number {
  const monthPrefix = new Date().toISOString().slice(0, 7);
  const row = db.prepare(`
    SELECT COALESCE(SUM(cost_usd), 0) as total
    FROM cost_logs
    WHERE strftime('%Y-%m', created_at) = ?
  `).get(monthPrefix) as { total: number };
  return Number((row?.total ?? 0).toFixed(4));
}

export function logCost(params: {
  jobId?: string | null;
  channelId?: string | null;
  provider: string;
  model: string;
  operation: string;
  units: number;
  unitType: string;
  costUsd: number;
}) {
  const id = `cost-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  db.prepare(`
    INSERT INTO cost_logs (id, job_id, channel_id, provider, model, operation, units, unit_type, cost_usd)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.jobId ?? null,
    params.channelId ?? null,
    params.provider,
    params.model,
    params.operation,
    params.units,
    params.unitType,
    params.costUsd
  );
}

/**
 * Commercial Customer Retention Policy Enforcer.
 * STRICT RULE: Founder workspace (account_type = 'founder' OR retention_days = 0)
 * is PERMANENT and MUST NEVER be auto-deleted.
 */
export function enforceWorkspaceRetention(): { deletedVideos: number; skippedFounder: boolean } {
  const commercialWorkspaces = db
    .prepare(
      `SELECT id, retention_days FROM workspaces WHERE account_type != 'founder' AND retention_days > 0`
    )
    .all() as Array<{ id: string; retention_days: number }>;

  let deletedVideos = 0;
  for (const ws of commercialWorkspaces) {
    const expired = db
      .prepare(
        `SELECT id, mp4_path, thumbnail_png_path, thumbnail_jpg_path, package_zip_path
         FROM videos
         WHERE workspace_id = ?
           AND used_status = 1
           AND preserved = 0
           AND datetime(created_at) < datetime('now', ?)`
      )
      .all(ws.id, `-${ws.retention_days} days`) as Array<{
      id: string;
      mp4_path: string;
      thumbnail_png_path: string;
      thumbnail_jpg_path: string;
      package_zip_path: string;
    }>;

    for (const v of expired) {
      for (const p of [v.mp4_path, v.thumbnail_png_path, v.thumbnail_jpg_path, v.package_zip_path]) {
        if (p && fs.existsSync(p)) {
          try {
            fs.unlinkSync(p);
          } catch {
            // ignore unlink errors
          }
        }
      }
      db.prepare('DELETE FROM videos WHERE id = ?').run(v.id);
      deletedVideos++;
    }
  }
  return { deletedVideos, skippedFounder: true };
}

