import {
  AnalyticsWindowDays,
  AdminDashboardOverview,
  AnimationBlueprint,
  BillingOverviewResponse,
  BrandPresetDefinition,
  BulkEstimateResponse,
  Calendar365Response,
  Channel,
  ChannelAnalyticsReport,
  CommunityPosterOverview,
  CommunityPosterPost,
  FinanceEngineOverview,
  GrowthOverview,
  LaunchpadKit,
  PaymentRequestRecord,
  PublicCatalogResponse,
  ReleaseCalendarSlot,
  RemixSourceCandidate,
  ShortsRemixAnalysisResult,
  ShortsRemixGenerateResult,
  ShortsRemixVariationPlan,
  StickmanPackRecord,
  StickmanVideoPackItem,
  SubscriptionPlan,
  VideoRecord,
  WorkspaceAccount,
  WorkspaceUser,
  YouTubeIntelligenceResponse,
  YouTubeReadyPackagesResponse,
  YouTubeUploaderOverview,
} from '../types';
import { getYouTubeAccessToken } from './youtubeAuth';

const SESSION_KEY = 'tbm_session_token';
const SESSION_EXP_KEY = 'tbm_session_exp';
const MEDIA_KEY = 'tbm_media_token';
const MEDIA_EXP_KEY = 'tbm_media_exp';
const ENTERED_STUDIO_KEY = 'tbm_entered_studio';
const WORKSPACE_CACHE_KEY = 'tbm_workspace_json';
const LEGACY_SESSION_KEY = 'sjf_session_token';

let activePin = '';
let sessionToken = '';
let sessionExpiresAt = 0;
let mediaToken = '';
let mediaExpiresAt = 0;
let currentWorkspace: WorkspaceAccount | null = null;
let currentUser: WorkspaceUser | null = null;
let sessionExpiredHandler: (() => void) | null = null;

try {
  sessionToken = localStorage.getItem(SESSION_KEY) || localStorage.getItem(LEGACY_SESSION_KEY) || '';
  sessionExpiresAt = Number(localStorage.getItem(SESSION_EXP_KEY) || 0);
  mediaToken = localStorage.getItem(MEDIA_KEY) || '';
  mediaExpiresAt = Number(localStorage.getItem(MEDIA_EXP_KEY) || 0);
  const wsRaw = localStorage.getItem(WORKSPACE_CACHE_KEY);
  if (wsRaw) currentWorkspace = JSON.parse(wsRaw) as WorkspaceAccount;
} catch {
  // ignore storage errors in restricted environments
}

export function setSessionExpiredHandler(fn: () => void) {
  sessionExpiredHandler = fn;
}

export function setFactoryPin(pin: string) {
  activePin = pin;
}

export function getFactoryPin(): string {
  return activePin;
}

export function getActiveWorkspace(): WorkspaceAccount | null {
  return currentWorkspace;
}

export function getActiveUser(): WorkspaceUser | null {
  return currentUser;
}

export function hasEnteredStudio(): boolean {
  try {
    return localStorage.getItem(ENTERED_STUDIO_KEY) === '1' && hasStoredValidSession();
  } catch {
    return false;
  }
}

export function markEnteredStudio(entered: boolean) {
  try {
    if (entered) localStorage.setItem(ENTERED_STUDIO_KEY, '1');
    else localStorage.removeItem(ENTERED_STUDIO_KEY);
  } catch {
    // ignore
  }
}

export function setAuthSession(data: {
  sessionToken?: string;
  expiresAt?: string;
  mediaToken?: string;
  mediaExpiresAt?: string;
  workspace?: WorkspaceAccount | null;
  user?: WorkspaceUser | null;
  enterStudio?: boolean;
}) {
  if (data.sessionToken) {
    sessionToken = data.sessionToken;
    sessionExpiresAt = data.expiresAt ? Date.parse(data.expiresAt) : Date.now() + 3600_000;
    try {
      localStorage.setItem(SESSION_KEY, sessionToken);
      localStorage.setItem(SESSION_EXP_KEY, String(sessionExpiresAt));
    } catch {
      // ignore
    }
  }
  if (data.mediaToken) {
    mediaToken = data.mediaToken;
    mediaExpiresAt = data.mediaExpiresAt ? Date.parse(data.mediaExpiresAt) : Date.now() + 1800_000;
    try {
      localStorage.setItem(MEDIA_KEY, mediaToken);
      localStorage.setItem(MEDIA_EXP_KEY, String(mediaExpiresAt));
    } catch {
      // ignore
    }
  }
  if (data.workspace !== undefined) {
    currentWorkspace = data.workspace;
    try {
      if (data.workspace) {
        localStorage.setItem(WORKSPACE_CACHE_KEY, JSON.stringify(data.workspace));
      } else {
        localStorage.removeItem(WORKSPACE_CACHE_KEY);
      }
    } catch {
      // ignore
    }
  }
  if (data.user !== undefined) {
    currentUser = data.user;
  }
  if (data.enterStudio !== false && (data.sessionToken || data.workspace)) {
    markEnteredStudio(true);
  }
}

export function clearAuthSession() {
  sessionToken = '';
  sessionExpiresAt = 0;
  mediaToken = '';
  mediaExpiresAt = 0;
  currentWorkspace = null;
  currentUser = null;
  activePin = '';
  try {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(LEGACY_SESSION_KEY);
    localStorage.removeItem(SESSION_EXP_KEY);
    localStorage.removeItem(MEDIA_KEY);
    localStorage.removeItem(MEDIA_EXP_KEY);
    localStorage.removeItem(ENTERED_STUDIO_KEY);
    localStorage.removeItem(WORKSPACE_CACHE_KEY);
  } catch {
    // ignore
  }
}

export function hasStoredValidSession(): boolean {
  return Boolean(sessionToken && Date.now() < sessionExpiresAt - 10_000);
}

export async function enterFounderSession(pin?: string): Promise<{
  ok: boolean;
  pinRequired?: boolean;
  error?: string;
  workspace?: WorkspaceAccount | null;
}> {
  if (pin !== undefined) setFactoryPin(pin);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (pin) headers['x-factory-pin'] = pin;
    const res = await fetch('/api/auth/session', {
      method: 'POST',
      headers,
      credentials: 'same-origin',
      body: JSON.stringify(pin ? { pin } : {}),
    });
    const body = (await res.json()) as {
      error?: string;
      code?: string;
      sessionToken?: string;
      expiresAt?: string;
      mediaToken?: string;
      mediaExpiresAt?: string;
      workspace?: WorkspaceAccount;
    };
    if (!res.ok) {
      return {
        ok: false,
        pinRequired: body.code === 'PIN_REQUIRED' || res.status === 401,
        error: body.error || 'Founder verification required.',
      };
    }
    setAuthSession({
      sessionToken: body.sessionToken,
      expiresAt: body.expiresAt,
      mediaToken: body.mediaToken,
      mediaExpiresAt: body.mediaExpiresAt,
      workspace: body.workspace || null,
      enterStudio: true,
    });
    return { ok: true, workspace: body.workspace || null };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error.' };
  }
}

export async function signOutToLanding(): Promise<void> {
  try {
    await fetch('/api/auth/logout-customer', { method: 'POST', credentials: 'same-origin' });
  } catch {
    // ignore
  }
  clearAuthSession();
}

export async function refreshAuthSession(force = false): Promise<boolean> {
  if (!force && hasStoredValidSession() && mediaToken && Date.now() < mediaExpiresAt - 60_000) {
    return true;
  }
  if (!hasEnteredStudio() && !force && !activePin && !sessionToken) {
    return false;
  }
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (sessionToken) headers['Authorization'] = `Bearer ${sessionToken}`;
    if (activePin) headers['x-factory-pin'] = activePin;

    const res = await fetch('/api/auth/session', {
      method: 'POST',
      headers,
      credentials: 'same-origin',
      body: JSON.stringify(activePin ? { pin: activePin } : {}),
    });
    if (!res.ok) {
      if (res.status === 401) {
        clearAuthSession();
        sessionExpiredHandler?.();
      }
      return false;
    }
    const data = (await res.json()) as {
      sessionToken?: string;
      expiresAt?: string;
      mediaToken?: string;
      mediaExpiresAt?: string;
      workspace?: WorkspaceAccount;
    };
    setAuthSession({ ...data, enterStudio: true });
    return true;
  } catch {
    return false;
  }
}

export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (sessionToken) headers['Authorization'] = `Bearer ${sessionToken}`;
  if (activePin) headers['x-factory-pin'] = activePin;
  return headers;
}

export function withPinQuery(url: string): string {
  const params: string[] = [];
  if (activePin) params.push(`pin=${encodeURIComponent(activePin)}`);
  if (mediaToken) params.push(`media_token=${encodeURIComponent(mediaToken)}`);
  if (params.length === 0) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}${params.join('&')}`;
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  await refreshAuthSession(false);

  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...getAuthHeaders(),
    ...(options.headers as Record<string, string> | undefined),
  };

  let res = await fetch(url, { ...options, headers, credentials: 'same-origin' });
  if (res.status === 401) {
    const renewed = await refreshAuthSession(true);
    if (renewed) {
      const retryHeaders: Record<string, string> = {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...getAuthHeaders(),
        ...(options.headers as Record<string, string> | undefined),
      };
      res = await fetch(url, { ...options, headers: retryHeaders, credentials: 'same-origin' });
    }
  }

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: string; code?: string };
      if (errBody.error) msg = errBody.error;
      if (res.status === 401 && errBody.code === 'SESSION_EXPIRED') {
        sessionExpiredHandler?.();
      }
      if (res.status === 403 && errBody.code === 'ACCOUNT_SUSPENDED') {
        clearAuthSession();
        sessionExpiredHandler?.();
      }
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export async function uploadFormData<T>(url: string, formData: FormData): Promise<T> {
  return apiFetch<T>(url, {
    method: 'POST',
    body: formData,
  });
}

// Public & Account SaaS Endpoints
export async function fetchPublicCatalog(): Promise<PublicCatalogResponse> {
  const res = await fetch('/api/public/catalog', { credentials: 'same-origin' });
  if (!res.ok) throw new Error('Unable to load platform catalog.');
  return res.json() as Promise<PublicCatalogResponse>;
}

export async function verifyEmailCodeApi(code: string): Promise<{ verified: boolean }> {
  return apiFetch<{ verified: boolean }>('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export async function resendVerificationApi(): Promise<{
  ok: boolean;
  expiresAt: string;
  verificationCodePreview: string;
}> {
  return apiFetch('/api/auth/resend-verification', { method: 'POST', body: '{}' });
}

export async function fetchBillingOverview(): Promise<BillingOverviewResponse> {
  return apiFetch<BillingOverviewResponse>('/api/billing/overview');
}

export async function createCheckoutIntentApi(planId: string): Promise<PaymentRequestRecord> {
  return apiFetch<PaymentRequestRecord>('/api/billing/checkout-intent', {
    method: 'POST',
    body: JSON.stringify({ planId }),
  });
}

export async function submitPaymentTransferApi(params: {
  paymentId: string;
  bankReference: string;
  customerNote?: string;
  proofFile?: File | null;
}): Promise<PaymentRequestRecord> {
  const fd = new FormData();
  fd.append('paymentId', params.paymentId);
  fd.append('bankReference', params.bankReference);
  if (params.customerNote) fd.append('customerNote', params.customerNote);
  if (params.proofFile) fd.append('proof', params.proofFile);
  return uploadFormData<PaymentRequestRecord>('/api/billing/submit-payment', fd);
}

export async function exportAccountDataApi(): Promise<void> {
  await refreshAuthSession(false);
  const res = await fetch('/api/account/export', {
    headers: getAuthHeaders(),
    credentials: 'same-origin',
  });
  if (!res.ok) throw new Error('Failed to export account data.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tubamintai-account-export-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function deleteCustomerAccountApi(password: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>('/api/account', {
    method: 'DELETE',
    body: JSON.stringify({ password }),
  });
}

// Bulk Production & Trim Video Editing
export async function estimateBulkJobsApi(input: {
  batchCount: number;
  format: 'long' | 'short';
  targetDurationSec: number;
  productionMode: string;
}): Promise<BulkEstimateResponse> {
  return apiFetch<BulkEstimateResponse>('/api/jobs/bulk/estimate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function createBulkJobsApi(input: {
  channelId: string;
  batchCount: number;
  format: 'long' | 'short';
  targetDurationSec: number;
  productionMode: string;
  voiceName?: string;
  burnCaptions?: boolean;
  focusTheme?: string;
  scheduledFor?: string;
  editingOptions?: {
    trimStartSec?: number;
    trimEndSec?: number;
    ambientMusicOverride?: 'auto' | 'none';
  };
}): Promise<{
  batchId: string;
  requestedCount: number;
  queuedCount: number;
  queuedJobIds: string[];
  partialWarning?: string | null;
}> {
  return apiFetch('/api/jobs/bulk', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function trimEditVideoApi(
  videoId: string,
  input: { startSec: number; endSec?: number; title?: string }
): Promise<VideoRecord> {
  return apiFetch<VideoRecord>(`/api/videos/${videoId}/trim-edit`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// YouTube Algorithm Intelligence, Animation Blueprints & 1-Click Varied Daily Batch
export async function fetchYouTubeIntelligenceApi(
  channelId?: string,
  format: 'long' | 'short' = 'long'
): Promise<YouTubeIntelligenceResponse> {
  const qs = new URLSearchParams();
  if (channelId) qs.set('channelId', channelId);
  qs.set('format', format);
  return apiFetch<YouTubeIntelligenceResponse>(`/api/youtube/intelligence?${qs.toString()}`);
}

export async function fetchAnimationBlueprintsApi(): Promise<{ blueprints: AnimationBlueprint[] }> {
  return apiFetch<{ blueprints: AnimationBlueprint[] }>('/api/youtube/animation-blueprints');
}

export async function createChannelFromBlueprintApi(input: {
  blueprintId: string;
  name?: string;
  productionMode?: 'economy' | 'hybrid' | 'veo';
}): Promise<{ channel: Channel; blueprint: AnimationBlueprint }> {
  return apiFetch<{ channel: Channel; blueprint: AnimationBlueprint }>('/api/channels/from-blueprint', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function triggerDailyVariedBatchApi(input: {
  channelId?: string;
  includeLong?: boolean;
  includeShort?: boolean;
  mixMode?: 'more_shorts' | 'balanced' | 'shorts_only' | 'long_only';
  fillCapacity?: boolean;
  focusTheme?: string;
  assetMode?: 'video' | 'audio_kit';
}): Promise<{
  batchId: string;
  queuedCount: number;
  queuedLongCount?: number;
  queuedShortCount?: number;
  queuedJobIds: string[];
  titles?: string[];
  channelsUsed: string[];
  message: string;
}> {
  return apiFetch('/api/pickup/bulk-daily', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// 365-Day Autonomous Content & Upload Schedule Calendar
export async function fetchCalendar365Api(): Promise<Calendar365Response> {
  return apiFetch<Calendar365Response>('/api/calendar-365');
}

export async function regenerateCalendar365Api(input: {
  forceRegenerate?: boolean;
  channelIds?: string[];
  productionType?: 'video' | 'audio_kit';
}): Promise<Calendar365Response> {
  return apiFetch<Calendar365Response>('/api/calendar-365/generate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function produceCalendarSlotApi(
  slotId: string,
  assetMode: 'video' | 'audio_kit' = 'video'
): Promise<{ jobId: string; slot: ReleaseCalendarSlot }> {
  return apiFetch<{ jobId: string; slot: ReleaseCalendarSlot }>(`/api/calendar-365/${slotId}/produce`, {
    method: 'POST',
    body: JSON.stringify({ assetMode }),
  });
}

export async function downloadCalendar365CsvApi(): Promise<void> {
  await refreshAuthSession(false);
  const res = await fetch('/api/calendar-365/export-csv', {
    headers: getAuthHeaders(),
    credentials: 'same-origin',
  });
  if (!res.ok) throw new Error('Unable to export 365-day YouTube schedule CSV.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tubamintai-365-day-youtube-schedule.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// Founder Admin SaaS Control Plane
export async function fetchAdminOverviewApi(): Promise<AdminDashboardOverview> {
  return apiFetch<AdminDashboardOverview>('/api/admin/overview');
}

export async function updateAdminBankConfigApi(payload: {
  bank_name: string;
  account_name: string;
  account_number: string;
  supported_currency: string;
  payment_instructions: string;
  reference_prefix: string;
  reference_rules: string;
}) {
  return apiFetch('/api/admin/bank-config', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function createAdminPackageApi(payload: Partial<SubscriptionPlan> & { name: string }) {
  return apiFetch<SubscriptionPlan>('/api/admin/packages', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateAdminPackageApi(id: string, payload: Partial<SubscriptionPlan>) {
  return apiFetch<SubscriptionPlan>(`/api/admin/packages/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function approvePaymentApi(paymentId: string, reviewerNote?: string) {
  return apiFetch<PaymentRequestRecord>(`/api/admin/payments/${paymentId}/approve`, {
    method: 'POST',
    body: JSON.stringify({ reviewerNote }),
  });
}

export async function rejectPaymentApi(paymentId: string, reviewerNote: string) {
  return apiFetch<PaymentRequestRecord>(`/api/admin/payments/${paymentId}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reviewerNote }),
  });
}

export async function recordRefundApi(
  paymentId: string,
  payload: { amount?: number; reason: string; reference?: string }
) {
  return apiFetch(`/api/admin/payments/${paymentId}/refund`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminControlWorkspaceApi(
  workspaceId: string,
  payload: { suspended?: boolean; planId?: string; durationDays?: number }
) {
  return apiFetch(`/api/admin/workspaces/${workspaceId}/control`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function adminReplySupportApi(
  ticketId: string,
  payload: { adminReply?: string; status?: string }
) {
  return apiFetch(`/api/admin/support/${ticketId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatUsd(amount: number): string {
  return `$${Number(amount || 0).toFixed(4)}`;
}

export function formatPlanPrice(amount: number, currency = 'USD'): string {
  if (!amount || amount <= 0) return 'Free';
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'USD',
      maximumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount}`;
  }
}

// Stickman & Cartoon Animation Producer Studio
export async function fetchStickmanPacksApi(): Promise<{ packs: StickmanPackRecord[] }> {
  return apiFetch<{ packs: StickmanPackRecord[] }>('/api/stickman/packs');
}

export async function generateStickmanPackApi(input: {
  nicheOrTopic: string;
  videoCount: number;
  cartoonStyle: '2d_stickman' | 'whiteboard_cartoon' | 'flat_cartoon' | 'comic_storybook';
  format: 'long' | 'short';
  focusAngles?: string;
}): Promise<{ pack: StickmanPackRecord; packs: StickmanPackRecord[] }> {
  return apiFetch<{ pack: StickmanPackRecord; packs: StickmanPackRecord[] }>('/api/stickman/generate-pack', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function produceStickmanVideosApi(input: {
  channelId?: string;
  createStickmanChannelIfMissing?: boolean;
  cartoonStyle: '2d_stickman' | 'whiteboard_cartoon' | 'flat_cartoon' | 'comic_storybook';
  format: 'long' | 'short';
  assetMode?: 'video' | 'audio_kit';
  items: StickmanVideoPackItem[];
}): Promise<{
  ok: boolean;
  channelId: string;
  channelName: string;
  queuedCount: number;
  queuedJobs: Array<{ jobId: string; title: string; scriptId: string }>;
  partialWarning?: string | null;
}> {
  return apiFetch('/api/stickman/produce-videos', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// Direct YouTube OAuth Upload, Scheduling & Channel Automation Settings
function getYouTubeTokenHeaders(): Record<string, string> {
  const token = getYouTubeAccessToken();
  if (!token) return {};
  const headers: Record<string, string> = {
    'x-google-access-token': token,
  };
  if (!sessionToken) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export async function connectYouTubeTokenApi(
  channelId: string,
  accessToken: string
): Promise<{
  ok: boolean;
  channelTitle: string;
  youtubeChannelId: string;
  overview: GrowthOverview;
}> {
  const headers: Record<string, string> = {
    'x-google-access-token': accessToken,
  };
  if (!sessionToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }
  return apiFetch('/api/growth/youtube/connect-token', {
    method: 'POST',
    headers,
    body: JSON.stringify({ channelId }),
  });
}

export async function updateYouTubeSettingsApi(input: {
  channelId: string;
  autoUploadEnabled?: boolean;
  defaultPrivacy?: 'scheduled' | 'private' | 'unlisted';
}): Promise<GrowthOverview> {
  return apiFetch<GrowthOverview>('/api/growth/youtube/settings', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function disconnectYouTubeApi(channelId: string): Promise<GrowthOverview> {
  return apiFetch<GrowthOverview>('/api/growth/youtube/disconnect', {
    method: 'POST',
    body: JSON.stringify({ channelId }),
  });
}

export async function uploadVideoToYouTubeApi(
  videoId: string,
  input?: {
    privacyMode?: 'scheduled' | 'private' | 'unlisted' | 'public';
    scheduleDate?: string;
    publishTimeWat?: string;
  }
): Promise<{
  ok: boolean;
  upload: {
    ok: boolean;
    videoId: string;
    youtubeVideoId: string;
    youtubeUrl: string;
    status: 'scheduled' | 'published';
    scheduledForWat: string | null;
    scheduledPublishAtUtc: string | null;
    thumbnailUploaded: boolean;
    thumbnailWarning?: string;
  };
  video: VideoRecord;
}> {
  return apiFetch(`/api/videos/${videoId}/youtube-upload`, {
    method: 'POST',
    headers: getYouTubeTokenHeaders(),
    body: JSON.stringify(input || { privacyMode: 'scheduled' }),
  });
}

export async function fetchYouTubeReadyPackagesApi(
  channelId?: string
): Promise<YouTubeReadyPackagesResponse> {
  const qs = channelId ? `?channelId=${encodeURIComponent(channelId)}` : '';
  return apiFetch<YouTubeReadyPackagesResponse>(`/api/growth/youtube/ready-packages${qs}`);
}

export async function bulkUploadVideosToYouTubeApi(input?: {
  videoIds?: string[];
  items?: Array<{ videoId: string; scheduleDate?: string; publishTimeWat?: string }>;
  onlyUnuploaded?: boolean;
  privacyMode?: 'scheduled' | 'private' | 'unlisted';
}): Promise<{
  ok: boolean;
  uploadedCount: number;
  failedCount: number;
  uploaded: Array<{
    videoId: string;
    title: string;
    youtubeVideoId: string;
    youtubeUrl: string;
    scheduledForWat: string | null;
    scheduledForIso: string | null;
  }>;
  failed: Array<{ videoId: string; title: string; error: string }>;
}> {
  return apiFetch('/api/pickup/youtube-bulk-upload', {
    method: 'POST',
    headers: getYouTubeTokenHeaders(),
    body: JSON.stringify(input || { onlyUnuploaded: true, privacyMode: 'scheduled' }),
  });
}

// AI Vertical Shorts Retention Remixer
export async function fetchShortsRemixSourcesApi(
  channelId?: string
): Promise<{ sources: RemixSourceCandidate[] }> {
  const qs = channelId ? `?channelId=${encodeURIComponent(channelId)}` : '';
  return apiFetch<{ sources: RemixSourceCandidate[] }>(`/api/growth/shorts-remixer/sources${qs}`);
}

export async function analyzeVideoForShortsRemixApi(input: {
  sourceVideoId: string;
  clipCount?: number;
}): Promise<ShortsRemixAnalysisResult> {
  return apiFetch<ShortsRemixAnalysisResult>('/api/growth/shorts-remixer/analyze', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function generateShortsRemixClipsApi(input: {
  sourceVideoId: string;
  variations: ShortsRemixVariationPlan[];
}): Promise<ShortsRemixGenerateResult> {
  return apiFetch<ShortsRemixGenerateResult>('/api/growth/shorts-remixer/generate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// Autonomous Finance & Wealth Engine (5 Pillars · 7-to-1 · YouTube Data API v3)
export async function fetchFinanceEngineOverviewApi(): Promise<FinanceEngineOverview> {
  return apiFetch<FinanceEngineOverview>('/api/finance-engine/overview');
}

export async function refillFinanceQueueApi(force = true): Promise<{
  refill: {
    triggered: boolean;
    reason: string;
    pendingBefore: number;
    pendingAfter: number;
    addedCount: number;
    modelUsed?: string;
  };
  overview: FinanceEngineOverview;
  youtubeUploader: YouTubeUploaderOverview;
  communityPoster: CommunityPosterOverview;
}> {
  return apiFetch('/api/finance-engine/refill', {
    method: 'POST',
    body: JSON.stringify({ force }),
  });
}

export async function runNextFinanceVideoApi(): Promise<{
  result: {
    queuedJobId?: string;
    researchedCount: number;
    reason?: string;
    limitLocked?: boolean;
    capacityPaused?: boolean;
  };
  overview: FinanceEngineOverview;
  youtubeUploader: YouTubeUploaderOverview;
  communityPoster: CommunityPosterOverview;
}> {
  return apiFetch('/api/finance-engine/run-next', {
    method: 'POST',
    body: '{}',
  });
}

export async function fetchYouTubeUploaderStatusApi(): Promise<YouTubeUploaderOverview> {
  return apiFetch<YouTubeUploaderOverview>('/api/youtube-uploader/status');
}

export async function generateCommunityPostApi(input: {
  postType: 'POLL' | 'IMAGE_TEASER';
  pillarName?: string;
  videoTitle?: string;
}): Promise<{
  post: CommunityPosterPost;
  communityPoster: CommunityPosterOverview;
}> {
  return apiFetch('/api/community-poster/generate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function publishCommunityPostApi(postId: string): Promise<{
  result: { ok: boolean; postUrl?: string; error?: string };
  communityPoster: CommunityPosterOverview;
}> {
  return apiFetch(`/api/community-poster/${encodeURIComponent(postId)}/publish`, {
    method: 'POST',
    body: '{}',
  });
}




// YouTube Studio Launchpad (Any User & Any Niche)
export async function fetchLaunchpadPresetsApi(): Promise<{ presets: BrandPresetDefinition[] }> {
  return apiFetch<{ presets: BrandPresetDefinition[] }>('/api/launchpad/presets');
}

export async function fetchChannelLaunchpadApi(channelId: string): Promise<{
  ok: boolean;
  generated: boolean;
  kit: LaunchpadKit | null;
}> {
  return apiFetch(`/api/channels/${encodeURIComponent(channelId)}/launchpad`);
}

export async function generateChannelLaunchpadApi(
  channelId: string,
  input?: { niche?: string; channelName?: string }
): Promise<{ ok: boolean; kit: LaunchpadKit }> {
  return apiFetch(`/api/channels/${encodeURIComponent(channelId)}/launchpad/generate`, {
    method: 'POST',
    body: JSON.stringify(input || {}),
  });
}

export async function toggleLaunchpadChecklistApi(
  channelId: string,
  itemId: string,
  completed: boolean
): Promise<{ ok: boolean; kit: LaunchpadKit }> {
  return apiFetch(`/api/channels/${encodeURIComponent(channelId)}/launchpad/checklist`, {
    method: 'PATCH',
    body: JSON.stringify({ itemId, completed }),
  });
}

// YouTube Analytics API & Self-Optimizing AI Co-Pilot
export async function fetchChannelAnalyticsReportApi(
  channelId: string,
  windowDays: AnalyticsWindowDays = 28
): Promise<{ ok: boolean; report: ChannelAnalyticsReport }> {
  return apiFetch(`/api/analytics/${encodeURIComponent(channelId)}/report?window=${windowDays}`);
}

export async function syncChannelAnalyticsApi(
  channelId: string,
  windowDays: AnalyticsWindowDays = 28
): Promise<{ ok: boolean; report: ChannelAnalyticsReport }> {
  return apiFetch(`/api/analytics/${encodeURIComponent(channelId)}/sync`, {
    method: 'POST',
    body: JSON.stringify({ windowDays }),
  });
}

export async function optimizeChannelFromAnalyticsApi(
  channelId: string,
  windowDays: AnalyticsWindowDays = 28
): Promise<{ ok: boolean; report: ChannelAnalyticsReport }> {
  return apiFetch(`/api/analytics/${encodeURIComponent(channelId)}/optimize`, {
    method: 'POST',
    body: JSON.stringify({ windowDays }),
  });
}

export async function askStudioAiAdvisorApi(
  channelId: string,
  question: string,
  windowDays: AnalyticsWindowDays = 28
): Promise<{ ok: boolean; answer: string; actionSteps: string[]; modelUsed: string }> {
  return apiFetch(`/api/analytics/${encodeURIComponent(channelId)}/advisor`, {
    method: 'POST',
    body: JSON.stringify({ question, windowDays }),
  });
}
