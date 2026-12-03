export type NavSection =
  | 'downloads'
  | 'overview'
  | 'limits'
  | 'channels'
  | 'research'
  | 'planner'
  | 'scripts'
  | 'voice'
  | 'video-studio'
  | 'shorts'
  | 'stickman-studio'
  | 'thumbnails'
  | 'media-library'
  | 'growth'
  | 'gaming'
  | 'queue'
  | 'compliance'
  | 'library'
  | 'history'
  | 'billing'
  | 'workspaces'
  | 'costs'
  | 'apis'
  | 'settings'
  | 'founder-admin'
  | 'legal';

export interface WorkspaceAccount {
  id: string;
  name: string;
  slug: string;
  account_type: 'founder' | 'customer';
  plan_id: string;
  retention_days: number;
  storage_quota_bytes: number;
  is_active: number;
  is_suspended?: number;
  default_niche?: string;
  preferred_language?: string;
  timezone?: string;
  region?: string;
  created_at: string;
  updated_at?: string;
}

export interface WorkspaceUser {
  id: string;
  workspace_id: string;
  email: string;
  full_name: string;
  role: 'founder' | 'admin' | 'customer';
  email_verified?: number;
  verified_at?: string | null;
  preferred_language?: string;
  timezone?: string;
  is_suspended?: number;
  onboarding_completed: number;
  accepted_terms_at: string | null;
}

export interface WorkspacePlan {
  id: string;
  name: string;
  priceMonthlyUsd: number;
  currency?: string;
  retentionDays: number;
  retentionLabel: string;
  storageLimitLabel: string;
}

export interface WorkspacesResponse {
  current: WorkspaceAccount;
  currentUser: WorkspaceUser | null;
  workspaces: WorkspaceAccount[];
  plans: WorkspacePlan[];
}

export interface SubscriptionPlan {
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

export interface WorkspaceUsageOverview {
  workspaceId: string;
  effectivePlan: SubscriptionPlan;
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

export interface BankTransferConfig {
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
  plan_name?: string;
  workspace_name?: string;
  user_email?: string;
  user_name?: string;
  transaction_reference: string;
  submitted_bank_ref: string;
  amount: number;
  currency: string;
  status: 'awaiting_transfer' | 'pending_verification' | 'approved' | 'rejected' | 'refunded';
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

export interface RefundRecord {
  id: string;
  payment_id: string;
  workspace_id: string;
  workspace_name?: string;
  amount: number;
  currency: string;
  reason: string;
  reference: string;
  recorded_by: string;
  created_at: string;
}

export interface BillingOverviewResponse {
  usageOverview: WorkspaceUsageOverview;
  plans: SubscriptionPlan[];
  bankConfig: BankTransferConfig;
  payments: PaymentRequestRecord[];
  refunds: RefundRecord[];
}

export interface PublicCatalogResponse {
  brand: {
    name: string;
    slogan: string;
    subSlogan: string;
    founder: string;
    supportEmail: string;
  };
  plans: SubscriptionPlan[];
  niches: Array<{
    id: string;
    name: string;
    style: string;
    sampleAngles: string[];
  }>;
  faqs: Array<{
    q: string;
    a: string;
  }>;
}

export interface BulkEstimateResponse {
  batchCount: number;
  format: 'long' | 'short';
  targetDurationSec: number;
  estimatedPerVideoCostUsd: number;
  estimatedTotalCostUsd: number;
  allowed: boolean;
  blockReason: string;
  planRemaining: WorkspaceUsageOverview['remaining'];
}

export interface AdminCustomerRow {
  user_id: string;
  email: string;
  full_name: string;
  role: 'founder' | 'admin' | 'customer';
  email_verified: number;
  user_suspended: number;
  preferred_language: string;
  timezone: string;
  joined_at: string;
  workspace_id: string;
  workspace_name: string;
  account_type: 'founder' | 'customer';
  plan_id: string;
  workspace_suspended: number;
  retention_days: number;
  storage_quota_bytes: number;
  subscription_status: string | null;
  subscription_started_at: string | null;
  subscription_expires_at: string | null;
  channel_count: number;
  video_count: number;
  script_count: number;
  storage_used_bytes: number;
}

export interface AdminDashboardOverview {
  plans: SubscriptionPlan[];
  bankConfig: BankTransferConfig;
  revenueByCurrency: Array<{
    currency: string;
    verified_total: number;
    approved_count: number;
    pending_count: number;
    rejected_count: number;
  }>;
  refundsByCurrency: Array<{
    currency: string;
    refunded_total: number;
    refund_count: number;
  }>;
  paymentQueue: PaymentRequestRecord[];
  customers: AdminCustomerRow[];
  supportTickets: Array<SupportTicket & { workspace_name?: string }>;
  auditLogs: Array<{
    id: string;
    payment_id: string;
    workspace_id: string;
    workspace_name?: string;
    actor: string;
    action: string;
    previous_status: string;
    next_status: string;
    detail_json: string;
    created_at: string;
  }>;
  refunds: RefundRecord[];
  systemHealth: {
    totalStorageBytes: number;
    totalUsers: number;
    totalCommercialWorkspaces: number;
    totalVideosPlatformWide: number;
    activeQueuedJobs: number;
    recentAiFailures: Array<{
      id: string;
      provider: string;
      model: string;
      operation: string;
      status: string;
      http_status: number | null;
      error_message: string | null;
      created_at: string;
    }>;
  };
}

export interface SupportTicket {
  id: string;
  workspace_id: string;
  user_email: string;
  category: string;
  subject: string;
  message: string;
  status: string;
  admin_reply?: string;
  created_at: string;
  updated_at?: string;
}

export interface MediaAsset {
  id: string;
  workspace_id: string;
  channel_id: string | null;
  kind: 'video' | 'image' | 'audio';
  title: string;
  file_path: string;
  mime_type: string;
  file_size_bytes: number;
  duration_sec: number;
  width: number;
  height: number;
  source_provider: string;
  source_url: string;
  license_name: string;
  license_status: 'commercial_verified' | 'attribution_required' | 'personal_only' | 'restricted';
  attribution_text: string;
  commercial_use_permitted: number;
  attribution_required: number;
  monetisation_cleared: number;
  tags_json: string;
  created_at: string;
}

export interface PixabaySearchResult {
  id: string;
  kind: 'video' | 'image' | 'illustration';
  title: string;
  previewUrl: string;
  downloadUrl: string;
  pageUrl: string;
  width: number;
  height: number;
  durationSec: number;
  tags: string[];
  licenseName: string;
  author: string;
}

export interface GrowthGapIdea {
  angleTitle: string;
  format: 'long' | 'short';
  audiencePainPoint: string;
  hookLine: string;
  thumbnailConcept: string;
  seriesName: string;
}

export interface GrowthRetentionAudit {
  scriptId: string;
  title: string;
  format: 'long' | 'short';
  score: number;
  hookStrength: number;
  pacingScore: number;
  ctaScore: number;
  strengths: string[];
  improvements: string[];
}

export interface GrowthOverview {
  channelId: string;
  youtubeOAuth: {
    configured: boolean;
    authMode?: 'google_signin' | 'oauth_env';
    connected: boolean;
    hasUploadScope?: boolean;
    hasAnalyticsScope?: boolean;
    tokenActive?: boolean;
    autoUploadEnabled?: boolean;
    defaultPrivacy?: 'scheduled' | 'private' | 'unlisted';
    connection: {
      id: string;
      channel_id: string;
      youtube_channel_id: string;
      youtube_channel_title: string;
      connected: number;
      auto_upload_enabled?: number;
      default_privacy?: 'scheduled' | 'private' | 'unlisted';
      last_synced_at: string | null;
      last_error: string | null;
      scopes: string;
      expires_at?: string | null;
    } | null;
    note: string;
  };
  profile: {
    channel_id: string;
    ypp_subscribers: number;
    ypp_watch_hours: number;
    ypp_shorts_views_90d: number;
    ypp_status_note: string;
    strategy?: {
      lastAnalyzedAt?: string;
      focusGoal?: string;
      recommendedCadence?: string;
    };
    winningFormats?: Array<{
      format: string;
      producedCount: number;
      usedCount: number;
      avgDurationSec: number;
    }>;
    topHooks?: string[];
    audienceGaps?: GrowthGapIdea[];
  } | null;
  yppReadiness: {
    subscribers: number;
    subscribersTarget: number;
    watchHours: number;
    watchHoursTarget: number;
    shortsViews90d: number;
    shortsViewsTarget: number;
    eligibleEstimate: boolean;
    disclaimer: string;
  };
  snapshots: Array<{
    id: string;
    source: string;
    snapshot_date: string;
    subscribers: number;
    views: number;
    watch_hours: number;
    ctr_pct: number | null;
    avg_view_duration_sec: number | null;
  }>;
  retentionAudits: GrowthRetentionAudit[];
}

export interface ReadyYouTubePackage {
  id: string;
  channel_id: string;
  channel_name: string;
  channel_niche: string;
  title: string;
  format: 'long' | 'short';
  duration_sec: number;
  file_size_bytes: number;
  used_status: number;
  youtube_upload_status: string;
  youtube_upload_error: string | null;
  created_at: string;
  hasCustomThumbnail: boolean;
  tagsCount: number;
  seoDescriptionPreview: string;
  suggestedSchedule: {
    scheduleDate: string;
    publishTimeWat: string;
  };
}

export interface YouTubeReadyPackagesResponse {
  readyPackages: ReadyYouTubePackage[];
  uploadedPackages: Array<{
    id: string;
    channel_id: string;
    channel_name: string;
    title: string;
    format: 'long' | 'short';
    duration_sec: number;
    youtube_video_id: string;
    youtube_upload_status: string;
    youtube_scheduled_for: string | null;
    youtube_uploaded_at: string | null;
  }>;
}

export interface RemixSourceCandidate {
  id: string;
  channel_id: string;
  channel_name: string;
  channel_niche: string;
  title: string;
  format: 'long' | 'short';
  resolution: string;
  duration_sec: number;
  file_size_bytes: number;
  download_count: number;
  used_status: number;
  youtube_video_id: string | null;
  hasTranscript: boolean;
  retentionAuditScore: number | null;
  performanceScore: number;
  signalBadges: string[];
  created_at: string;
}

export interface ShortsRemixVariationPlan {
  variationIndex: number;
  variationTitle: string;
  hookBanner: string;
  angleStyle: string;
  startSec: number;
  endSec: number;
  playbackSpeed: number;
  estimatedDurationSec: number;
  retentionScore: number;
  whyItRetains: string;
  description: string;
  tags: string[];
}

export interface ShortsRemixAnalysisResult {
  sourceVideo: RemixSourceCandidate;
  realDurationSec: number;
  transcriptCueCount: number;
  sourceSummary: string;
  modelUsed: string;
  variations: ShortsRemixVariationPlan[];
}

export interface GeneratedShortVariationResult {
  variationIndex: number;
  videoId: string;
  jobId: string;
  title: string;
  hookBanner: string;
  angleStyle: string;
  durationSec: number;
  resolution: string;
  fileSizeBytes: number;
  retentionScore: number;
  qcPassed: boolean;
  policyStatus: string;
}

export interface ShortsRemixGenerateResult {
  ok: boolean;
  generatedCount: number;
  failedCount: number;
  videos: GeneratedShortVariationResult[];
  failed: Array<{ variationIndex: number; title: string; error: string }>;
}

export interface GamingHardwareReport {
  cpuModel: string;
  cpuCores: number;
  totalRamGb: number;
  freeRamGb: number;
  platform: string;
  recommendedProfile: string;
  availableEncoders: {
    nvenc: boolean;
    vaapi: boolean;
    qsv: boolean;
    libx264: boolean;
  };
  captureGuidance: string;
}

export interface GamingProfile {
  id: string;
  workspace_id: string;
  name: string;
  genre: string;
  recommended_bitrate_kbps: number;
  recommended_fps: number;
  pacing_style: string;
  highlight_sensitivity: number;
  obs_scene_template: string;
  notes: string;
}

export interface GamingHighlight {
  id: string;
  label: string;
  startSec: number;
  durationSec: number;
  peakType: 'scene_action' | 'audio_spike' | 'key_moment';
  score: number;
}

export interface GamingRecording {
  id: string;
  workspace_id: string;
  channel_id: string;
  profile_id: string | null;
  title: string;
  game_title: string;
  genre: string;
  source_type: string;
  file_path: string;
  duration_sec: number;
  width: number;
  height: number;
  file_size_bytes: number;
  highlights_json: string;
  status: string;
  created_at: string;
}

export interface LiveStreamRecord {
  id: string;
  workspace_id: string;
  channel_id: string;
  title: string;
  description: string;
  game_title: string;
  genre: string;
  privacy_status: string;
  scheduled_start_at: string | null;
  obs_scene: string;
  rtmp_configured: number;
  approved_to_publish: number;
  approved_to_go_live: number;
  stream_status: string;
  created_at: string;
}

export interface Channel {
  id: string;
  workspace_id?: string;
  name: string;
  slug: string;
  niche: string;
  niche_style?: string;
  region?: string;
  description: string;
  target_audience: string;
  language: string;
  logo_url: string;
  banner_url: string;
  primary_color: string;
  secondary_color: string;
  categories_json: string;
  voice_name: string;
  voice_accent: string;
  voice_speed: number;
  voice_tone: string;
  visual_style: string;
  long_duration_min: number;
  long_duration_max: number;
  short_duration_min: number;
  short_duration_max: number;
  long_per_week: number;
  shorts_per_week: number;
  production_frequency: 'daily' | 'weekly' | 'monthly';
  preferred_time: string;
  production_mode: 'economy' | 'hybrid' | 'veo';
  auto_schedule_enabled: number;
  intro_enabled: number;
  outro_enabled: number;
  status: 'active' | 'paused' | 'inactive';
  brand_bible_json?: string;
  launchpad_kit_json?: string;
  analytics_strategy_json?: string;
  publish_hour_utc?: number;
  created_at: string;
}

export interface MonetisationDimension {
  score: number;
  note: string;
  label?: string;
  estimated_usd?: number;
}

export interface MonetisationEvaluation {
  composite_value_score: number;
  commercial_audience_value: MonetisationDimension;
  advertiser_relevance: MonetisationDimension;
  search_interest: MonetisationDimension;
  audience_geography: MonetisationDimension;
  affiliate_opportunities: MonetisationDimension;
  sponsorship_potential: MonetisationDimension;
  competition_level: MonetisationDimension;
  originality_score: MonetisationDimension;
  research_confidence: MonetisationDimension;
  production_cost_efficiency: MonetisationDimension;
  disclosure_note: string;
}

export interface Topic {
  id: string;
  channel_id: string;
  channel_name?: string;
  title: string;
  angle: string;
  format: 'long' | 'short';
  category: string;
  relevance_score: number;
  originality_score: number;
  interest_score: number;
  overall_score: number;
  monetisation_score?: number;
  monetisation_json?: string;
  research_summary: string;
  references_json: string;
  target_duration_sec: number;
  status: string;
  created_at: string;
}

export interface ContentPlan {
  id: string;
  channel_id: string;
  channel_name?: string;
  period_type: 'daily' | 'weekly' | 'monthly' | 'yearly';
  period_label: string;
  theme: string;
  topics_json: string;
  status: string;
  created_at: string;
}

export interface ScriptScene {
  scene_number: number;
  narration: string;
  visual_description: string;
  visual_prompt: string;
  approximate_duration_sec: number;
  transition: string;
  subtitle_text: string;
}

export interface ScriptRecord {
  id: string;
  channel_id: string;
  channel_name?: string;
  topic_id: string | null;
  title: string;
  format: 'long' | 'short';
  script_type: string;
  target_duration_sec: number;
  hook: string;
  intro: string;
  conclusion: string;
  cta: string;
  full_text: string;
  scenes_json: string;
  metadata_json: string;
  status: string;
  created_at: string;
}

export interface ProductionJob {
  id: string;
  channel_id: string;
  channel_name?: string;
  script_id: string | null;
  topic_id: string | null;
  source_media_id?: string | null;
  batch_id?: string | null;
  scheduled_for?: string | null;
  editing_options_json?: string | null;
  title: string;
  format: 'long' | 'short';
  aspect_ratio: string;
  resolution: string;
  target_duration_sec: number;
  production_mode: string;
  voice_name: string;
  burn_captions: number;
  status: 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
  current_step: string;
  progress_pct: number;
  total_scenes: number;
  completed_scenes: number;
  estimated_cost_usd: number;
  actual_cost_usd: number;
  visual_provider_used: string;
  error_message: string | null;
  pause_reason?: string | null;
  retry_after_at?: string | null;
  logs_json: string;
  retry_count: number;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface JobScene {
  id: string;
  job_id: string;
  scene_number: number;
  narration_text: string;
  visual_description: string;
  duration_sec: number;
  audio_duration_sec: number | null;
  audio_status: string;
  visual_type: string;
  visual_provider: string;
  visual_status: string;
  error_message: string | null;
}

export interface PolicyCheckItem {
  category: string;
  status: 'pass' | 'warning' | 'fail';
  summary: string;
  detail: string;
}

export interface PolicyComplianceReport {
  status: 'passed' | 'warning' | 'failed';
  statusLabel:
    | 'Passed automated checks'
    | 'Warning — human review required'
    | 'Failed — correction required';
  checkedAt: string;
  disclaimer: string;
  originalityReview: PolicyCheckItem;
  reusedContentRisk: PolicyCheckItem;
  copyrightAndLicensing: PolicyCheckItem;
  communityGuidelinesRisk: PolicyCheckItem;
  advertiserSuitabilityRisk: PolicyCheckItem;
  syntheticContentDisclosure: PolicyCheckItem & {
    disclosureRecommended: boolean;
    provenanceSources: string[];
  };
  factualAccuracyReview: PolicyCheckItem;
  unresolvedWarnings: string[];
  failureReasons: string[];
  policyReferencesUsed: Array<{ title: string; url: string; checked_date: string }>;
}

export interface PolicyReference {
  id: string;
  title: string;
  url: string;
  category: string;
  summary: string;
  checked_date: string;
  updated_at?: string;
}

export interface UploadCompanion {
  suggestedTitle: string;
  description: string;
  keywords: string[];
  tags: string[];
  hashtags: string[];
  chapters: Array<{ timestamp: string; title: string }>;
  categorySuggestion: string;
  audienceClassification: 'not_made_for_kids' | 'review_made_for_kids';
  audienceGuidance: string;
  syntheticDisclosureRequired: boolean;
  syntheticDisclosureGuidance: string;
  recommendedVisibility: 'Public' | 'Unlisted' | 'Private' | 'Scheduled';
  visibilityReasoning: string;
  recommendedPublishWindow: string;
  bestDaysOfWeek?: string[];
  uploadLeadTimeNote?: string;
  pinnedCommentPrompt?: string;
  endScreenBridge?: string;
  algorithmTips?: string[];
  copyrightAndProvenance: string;
  policyStatusLabel: string;
  manualUploadChecklist: string[];
}

export interface PostingWindowRecommendation {
  nicheCategory: string;
  format: 'long' | 'short';
  studioTimezone: string;
  primaryWindowLocal: string;
  secondaryWindowLocal: string;
  targetAudienceWindow: string;
  bestDaysOfWeek: string[];
  uploadLeadTimeNote: string;
  reasoning: string;
}

export interface YouTubeAlgorithmPlaybook {
  nicheSummary: string;
  postingWindow: PostingWindowRecommendation;
  discoveryEngines: Array<{
    surface: string;
    primarySignals: string[];
    creatorAction: string;
  }>;
  retentionBlueprint: {
    first3SecondsRule: string;
    first30SecondsRule: string;
    patternInterruptCadence: string;
    endScreenBingeRule: string;
  };
  packagingRules: {
    thumbnailComposition: string;
    titleFormula: string;
    pinnedCommentPrompt: string;
    captionsAndMetadata: string;
    audienceSettingGuidance: string;
  };
  antiRepetitionChecklist: string[];
}

export interface YouTubeIntelligenceResponse {
  channelId: string | null;
  channelName: string;
  niche: string;
  nicheStyle: string;
  region: string;
  studioTimezone: string;
  longSchedule: PostingWindowRecommendation;
  shortSchedule: PostingWindowRecommendation;
  playbook: YouTubeAlgorithmPlaybook;
}

export interface AnimationBlueprint {
  id: string;
  name: string;
  tagline: string;
  growthRating: string;
  audienceType: 'general_all_ages' | 'kids_safe_family';
  recommendedFormatMix: string;
  visualRenderingApproach: string;
  voicePersona: 'Zephyr' | 'Puck' | 'Kore' | 'Charon' | 'Fenrir';
  voiceTone: string;
  nicheStyle: 'animation' | 'folktale';
  primaryColor: string;
  secondaryColor: string;
  bestPostingTimeLocal: string;
  bestDays: string[];
  categories: string[];
  sampleTitles: string[];
  whyItGrowsFast: string;
  channelDescription: string;
  targetAudience: string;
  visualStyleDirective: string;
}

export interface DownloadAttemptRecord {
  id: string;
  video_id: string;
  asset: string;
  attempt_number: number;
  status: 'started' | 'completed' | 'needs_confirmation' | 'failed';
  bytes_expected: number;
  bytes_received: number;
  confirmed_by: string | null;
  error_message: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface VideoRecord {
  id: string;
  workspace_id?: string;
  job_id: string;
  channel_id: string;
  channel_name?: string;
  channel_niche?: string;
  channel_logo?: string;
  script_id: string | null;
  source_media_id?: string | null;
  title: string;
  format: 'long' | 'short';
  aspect_ratio: string;
  resolution: string;
  duration_sec: number;
  file_size_bytes: number;
  mp4_path?: string;
  master_audio_path?: string;
  production_mode?: string;
  visual_provider: string;
  voice_name: string;
  metadata_json: string;
  qc_passed: number;
  qc_report_json: string;
  policy_status?: string;
  policy_report_json?: string;
  licensing_summary_json?: string;
  companion_json?: string;
  companion?: UploadCompanion;
  actual_cost_usd: number;
  production_month: string;
  production_date?: string;
  download_count?: number;
  last_downloaded_at?: string | null;
  download_status?: 'not_downloaded' | 'downloading' | 'needs_confirmation' | 'downloaded' | 'failed';
  used_status?: number;
  used_at?: string | null;
  used_youtube_url?: string | null;
  used_notes?: string | null;
  youtube_video_id?: string | null;
  youtube_upload_status?: 'not_uploaded' | 'uploading' | 'scheduled' | 'uploaded' | 'failed';
  youtube_scheduled_for?: string | null;
  youtube_upload_error?: string | null;
  youtube_uploaded_at?: string | null;
  alreadyDownloaded?: boolean;
  alreadyUsed?: boolean;
  downloadHistory?: DownloadAttemptRecord[];
  preserved: number;
  created_at: string;
}

export interface ReleaseCalendarSlot {
  id: string;
  workspace_id: string;
  channel_id: string;
  channel_name?: string;
  channel_niche?: string;
  topic_id: string | null;
  day_number: number;
  scheduled_date: string;
  format: 'long' | 'short';
  production_type: 'video' | 'audio_kit';
  narrative_framework: string;
  title: string;
  angle: string;
  category: string;
  upload_time_wat: string;
  schedule_window_label: string;
  audience_timezone_window: string;
  best_days_note: string;
  monetisation_score: number;
  copyright_status: string;
  status: 'planned' | 'queued' | 'produced' | 'skipped';
  job_id: string | null;
  video_id: string | null;
  created_at: string;
}

export interface FreeCapacitySummary {
  tierLabel: string;
  dailyRequestsSafetyCap: number;
  ttsDailySafetyCap: number;
  textDailySafetyCap: number;
  maxFullVideosPerDayFreeTier: number;
  maxAudioKitsPerDayFreeTier: number;
  recommendedDailyMix: string;
  founderDailyCeilingTotal: number | null;
  remainingTodayLong: number;
  remainingTodayShort: number;
  recommendedMix?: { longCount: number; shortCount: number; totalCount: number };
  apiOptimalMix?: { longCount: number; shortCount: number; totalCount: number };
  note: string;
}

export interface Calendar365Response {
  timezone: string;
  todayDate: string;
  tomorrowDate: string;
  tomorrowDayLabel: string;
  totalDays: number;
  totalSlots?: number;
  stats: {
    producedCount: number;
    queuedCount: number;
    plannedCount: number;
  };
  freeCapacitySummary: FreeCapacitySummary;
  todaySlots: ReleaseCalendarSlot[];
  tomorrowSlots: ReleaseCalendarSlot[];
  next7Days: ReleaseCalendarSlot[];
  calendarDays: ReleaseCalendarSlot[];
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

export interface GoogleAiKeyRecord {
  id: string;
  project_id_ref: string;
  label: string;
  env_var_name: string;
  key_fingerprint: string;
  usage_context: 'build_dev' | 'deployed_app';
  is_primary: number;
  enabled: number;
  activeInEnv?: boolean;
  created_at: string;
}

export interface GoogleAiProjectReport {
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
  quotaMultiplier: number;
  quotaPoolingNote: string;
  keys: GoogleAiKeyRecord[];
  modelCount: number;
  providerReportedInfo: 'available' | 'unavailable';
  safeDailyRpdCap: number;
  estimatedRemainingDailyRequests: number;
  estimatedRemainingMonthlySpendUsd: number;
  activeCooldownUntil: string | null;
  usage: {
    requestsLastMinute: number;
    tokensLastMinute: number;
    dailyRequests: number;
    monthlyRequests: number;
    dailyTokens: number;
    dailyImages: number;
    dailyVideoRequests: number;
    dailySpendUsd: number;
    monthlySpendUsd: number;
    deployedAppRequestsToday: number;
    buildDevRequestsToday: number;
    providerErrorsToday: number;
  };
}

export interface ProviderQuotaReport {
  id: string;
  project_id_ref: string;
  projectDisplayName: string;
  cloudProjectId: string;
  provider: string;
  display_name: string;
  model: string;
  category: string;
  env_key_name: string;
  keyIdentifier: string;
  keyConfigured: boolean;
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
  last_verified_at: string | null;
  quota_exposed_by_provider: number;
  quota_documentation_note: string;
  last_rate_limit_at: string | null;
  retry_after_until: string | null;
  last_error: string | null;
  safeDailyRequestLimit: number;
  safeRemainingDailyRequests: number;
  estimatedRemainingDailyRequests: number;
  estimatedRemainingMonthlyRequests: number;
  providerReportedInfo: Record<string, unknown> | 'unavailable';
  remainingQuotaSource: string;
  cooldownActive: boolean;
  usage: {
    requestsLastMinute: number;
    tokensLastMinute: number;
    dailyRequests: number;
    monthlyRequests: number;
    dailyTokens: number;
    monthlyTokens: number;
    dailyImages: number;
    monthlyImages: number;
    dailyVideoRequests: number;
    monthlyVideoRequests: number;
    dailySpendUsd: number;
    monthlySpendUsd: number;
    rateLimitHits: number;
    failedRequests: number;
  };
}

export interface IntelligentAllocation {
  limitingFactor: 'none' | 'production_limit' | 'google_ai_capacity';
  apiExhausted: boolean;
  allowedLongNow: number;
  allowedShortNow: number;
  limitRemainingLongToday: number;
  limitRemainingShortToday: number;
  apiSupportedLongToday: number;
  apiSupportedShortToday: number;
  capacityBanner: {
    title: string;
    message: string;
    providerId: string;
    model: string;
    reason: string;
    resetIso: string | null;
    resetVerified: boolean;
    resetNote: string;
  } | null;
}

export interface QuotasApiResponse {
  projects: GoogleAiProjectReport[];
  quotas: ProviderQuotaReport[];
  allocation: IntelligentAllocation;
  recentEvents: Array<{
    id: string;
    provider_id: string;
    project_id_ref: string;
    provider: string;
    model: string;
    key_identifier: string;
    operation: string;
    requests_delta: number;
    tokens_used: number;
    images_generated: number;
    video_requests: number;
    actual_cost_usd: number;
    status: string;
    http_status: number | null;
    error_message: string | null;
    environment_context: string;
    created_at: string;
  }>;
}

export interface PickupCollectionBucket {
  produced: number;
  downloaded: number;
  notDownloaded: number;
  used: number;
  downloadedNotUsed: number;
}

export interface PickupCollectionResponse {
  accountType?: 'founder' | 'customer';
  timezone: string;
  todayDate: string;
  yesterdayDate: string;
  todayDisplayLabel: string;
  todaySummary: {
    todayDate: string;
    todayDisplayLabel: string;
    readyToDownload: number;
    notDownloaded: number;
    downloaded: number;
    used: number;
    downloadedNotUsed: number;
    currentlyProducing: number;
    failedOrIncomplete: number;
    waitingForQuota: number;
    nextProductionDate: string | null;
  };
  collectionTotals: {
    daily: PickupCollectionBucket;
    weekly: PickupCollectionBucket;
    monthly: PickupCollectionBucket;
    yearly: PickupCollectionBucket;
    allTime: PickupCollectionBucket;
  };
  planUsage?: WorkspaceUsageOverview;
  limitsStatus?: ProductionLimitsStatus | null;
  allocation?: IntelligentAllocation | null;
  projects?: GoogleAiProjectReport[];
  quotas?: ProviderQuotaReport[];
  availableDates: string[];
  videos: VideoRecord[];
  groupedByDateAndChannel: Array<{
    date: string;
    dateLabel: string;
    channels: Array<{
      channelId: string;
      channelName: string;
      videos: VideoRecord[];
    }>;
  }>;
  pendingAndPausedJobs: ProductionJob[];
}

export interface OverviewData {
  workspaceId?: string;
  accountType?: 'founder' | 'customer';
  planUsage?: WorkspaceUsageOverview;
  metrics: {
    totalChannels: number;
    activeChannels: number;
    totalVideos: number;
    totalShorts: number;
    completedAll: number;
    processingJobs: number;
    pausedJobs?: number;
    failedJobs: number;
    upcomingTopics: number;
    storageBytes: number;
    totalCostUsd: number;
    monthlySpendUsd: number;
    monthlyBudgetUsd: number;
  };
  collectionStats?: {
    totalProduced: number;
    downloadedVideos: number;
    notDownloadedVideos: number;
    needsConfirmationVideos: number;
    usedVideos: number;
    downloadedNotUsedVideos: number;
    todayProduced: number;
    todayReadyToDownload: number;
  };
  limitsStatus?: ProductionLimitsStatus | null;
  allocation?: IntelligentAllocation | null;
  projects?: GoogleAiProjectReport[];
  recentVideos: VideoRecord[];
  activeJobs: ProductionJob[];
}

export interface ApiConfig {
  id: string;
  provider_name: string;
  category: string;
  enabled: number;
  priority: number;
  model_name: string;
  config_json: string;
  status: string;
}

export interface CostSummaryResponse {
  summary: {
    dailyUsd: number;
    weeklyUsd: number;
    monthlyUsd: number;
    monthlyBudgetUsd: number;
  };
  byChannel: Array<{ channel_name: string; total_usd: number; operations: number }>;
  byProvider: Array<{ provider: string; model: string; total_usd: number; operations: number }>;
  logs: Array<{
    id: string;
    channel_name?: string;
    provider: string;
    model: string;
    operation: string;
    units: number;
    unit_type: string;
    cost_usd: number;
    created_at: string;
  }>;
}

export interface StickmanScenePromptItem {
  sceneNumber: number;
  sceneTitle: string;
  narrationSegment: string;
  visualPrompt: string;
  diagramPoints: string[];
}

export interface StickmanVideoPackItem {
  videoIndex: number;
  viralTitleOptions: string[];
  voiceoverScript: string;
  characterLockDescription: string;
  sceneBySceneAnimationPrompts: StickmanScenePromptItem[];
  thumbnailPrompt: string;
  thumbnailOverlayWords: string;
  youtubeDescription: string;
  tagsAndKeywords: string[];
}

export interface StickmanPackRecord {
  id: string;
  nicheOrTopic: string;
  cartoonStyle: '2d_stickman' | 'whiteboard_cartoon' | 'flat_cartoon' | 'comic_storybook';
  format: 'long' | 'short';
  videoCount: number;
  modelUsed: string;
  createdAt: string;
  videos: StickmanVideoPackItem[];
}

export interface YouTubeUploaderOverview {
  readiness: {
    hasClientId: boolean;
    hasClientSecret: boolean;
    hasEnvRefreshToken: boolean;
    silentEnvAuthReady: boolean;
    defaultPrivacy: 'scheduled' | 'private' | 'unlisted' | 'public';
    publishHourUtc: number;
    publishHourWat: number;
    dailyQuotaLimit: number;
    hasConnectedDbOAuth: boolean;
    connectedChannelTitle: string | null;
    dbAutoUploadEnabled: boolean;
  };
  quota: {
    quotaDateUtc: string;
    unitsUsed: number;
    quotaLimit: number;
    remainingUnits: number;
    uploadsToday: number;
    thumbnailsToday: number;
    unitsPerUpload: number;
    maxUploadsPerDay: number;
    canUploadVideo: boolean;
  };
  logs: Array<{
    id: string;
    channel_id: string;
    video_id: string;
    youtube_video_id: string;
    title: string;
    format: 'long' | 'short';
    pillar: string;
    category_id: string;
    privacy_status: string;
    publish_at_utc: string | null;
    quota_units_spent: number;
    retry_attempts: number;
    status: string;
    error_message: string | null;
    created_at: string;
  }>;
}

export interface FinanceEngineOverview {
  channelId: string;
  channelActive: boolean;
  channelStatus: string;
  pendingCount: number;
  autoRefillThreshold: number;
  needsRefill: boolean;
  refillBatchSize: number;
  cadence: {
    shortsPerWeek: number;
    longPerWeek: number;
    shortsDays: string;
    longDay: string;
    minFunnelShortsPerWeek: number;
    peakPublishUtc: string;
    peakPublishWat: string;
  };
  historyCount: number;
  pillars: Array<{
    id: string;
    name: string;
    focus: string;
    pendingCount: number;
    producedCount: number;
    totalCount: number;
  }>;
  upcomingQueue: Array<{
    id: string;
    title: string;
    titleOptions: string[];
    format: 'long' | 'short';
    dayOfWeek: string;
    scheduledDate: string;
    pillar: string;
    pillarName: string;
    isFunnelHook: boolean;
    funnelParentTopicId: string | null;
    funnelParentTitle: string | null;
    targetDurationSec: number;
    status: string;
    monetisationScore: number;
  }>;
  youtubeUploader?: YouTubeUploaderOverview;
  communityPoster?: CommunityPosterOverview;
}

export interface CommunityPosterPost {
  id: string;
  channel_id: string;
  script_id: string | null;
  video_id: string | null;
  youtube_video_id: string;
  post_type: 'POLL' | 'IMAGE_TEASER';
  scheduled_date: string;
  publish_time_wat: string;
  publish_at_utc: string | null;
  question_text: string;
  pollOptions: string[];
  pinned_comment_answer: string;
  image_path: string;
  youtube_post_url: string;
  status: 'planned' | 'publishing' | 'published' | 'failed';
  error_message: string | null;
  published_at: string | null;
  created_at: string;
}

export interface CommunityPosterOverview {
  autoPostEnabled: boolean;
  sessionReady: boolean;
  sessionPath: string;
  scheduleRule: string;
  posts: CommunityPosterPost[];
}




export interface BrandBible {
  niche: string;
  brandTagline: string;
  visualArtDirection: string;
  colorPalette: {
    primary: string;
    secondary: string;
    background: string;
    accent: string;
  };
  narratorVoice: 'Charon' | 'Puck' | 'Kore' | 'Fenrir' | 'Zephyr';
  narratorTone: string;
  evergreenPillars: Array<{
    key: string;
    name: string;
    description: string;
  }>;
  safetyAndMonetizationRules: string[];
  recommendedCategoryId: string;
  recommendedCategoryName: string;
}

export interface StudioChecklistItem {
  id: string;
  studioTab: 'Branding' | 'Basic Info' | 'Channel & Upload Defaults' | 'Feature Eligibility';
  title: string;
  instruction: string;
  copyFieldLabel?: string;
  copyValue?: string;
  completed: boolean;
}

export interface LaunchpadKit {
  channelId: string;
  channelName: string;
  niche: string;
  generatedAt: string;
  brandBible: BrandBible;
  identityAndSeo: {
    handleSuggestions: string[];
    seoDescription: string;
    channelKeywords: string;
    disclaimerLine: string;
  };
  uploadDefaults: {
    madeForKids: false;
    categoryId: string;
    categoryName: string;
    defaultLanguage: string;
    commentsPolicy: string;
    syntheticMediaDisclosure: boolean;
    watermarkDisplayTime: 'Entire video';
  };
  brandingAssets: {
    profilePngUrl: string;
    profileSize: '800x800';
    bannerPngUrl: string;
    bannerSize: '2048x1152';
    watermarkPngUrl: string;
    watermarkSize: '150x150';
    generatedFilesOnDisk: boolean;
  };
  checklist: StudioChecklistItem[];
}

export interface BrandPresetDefinition {
  id: string;
  name: string;
  niche: string;
  description: string;
  voiceName: 'Charon' | 'Puck' | 'Kore' | 'Fenrir' | 'Zephyr';
  primaryColor: string;
  secondaryColor: string;
  categoryId: string;
  categoryName: string;
  tagline: string;
  pillars: Array<{ key: string; name: string; description: string }>;
  safetyRules: string[];
}

export type AnalyticsWindowDays = 7 | 28 | 90;

export interface ChannelAnalyticsReport {
  channelId: string;
  channelName: string;
  windowDays: AnalyticsWindowDays;
  connected: boolean;
  hasAnalyticsScope: boolean;
  coldStartMode: boolean;
  dataStatusLabel: string;
  syncedAt: string | null;
  metrics: {
    views: number;
    watchTimeHours: number;
    subscribersGained: number;
    subscribersLost: number;
    netSubscribers: number;
    avgViewDurationSec: number;
    avgViewPercentage: number;
    ctrPct: number | null;
    impressions: number;
  };
  topVideos: Array<{
    videoId: string;
    title: string;
    views: number;
    watchTimeHours: number;
    avgViewDurationSec: number;
    avgViewPercentage: number;
    subscribersGained: number;
    likes: number;
    comments: number;
    publishedAt?: string;
  }>;
  trafficSources: Array<{
    source: string;
    label: string;
    views: number;
    watchTimeHours: number;
    sharePct: number;
  }>;
  demographics: Array<{
    ageGroup: string;
    gender: string;
    viewerPercentage: number;
  }>;
  geographies: Array<{
    country: string;
    views: number;
    watchTimeHours: number;
  }>;
  dailySeries: Array<{
    date: string;
    views: number;
    watchTimeHours: number;
  }>;
  strategy: {
    generatedAt: string;
    mode: 'cold_start' | 'data_driven';
    summary: string;
    winningTopics: string[];
    winningHookPatterns: string[];
    retiredAngles: string[];
    topDemographics: string[];
    recommendations: string[];
    coldStartPlan?: {
      headline: string;
      experiments: Array<{
        day: number;
        subAngle: string;
        hookTemplate: string;
        goal: string;
      }>;
    };
  };
  actionItems: string[];
}
