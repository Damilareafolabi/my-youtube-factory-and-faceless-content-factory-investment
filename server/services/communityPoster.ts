import fs from 'fs';
import path from 'path';
import { DATA_DIR, db, formatDateInTimezone } from '../db.js';
import { ChannelRecord, GeneratedCommunityPost, generateWealthMechanicsCommunityPost } from './gemini.js';
import { getProductionLimitsConfig } from './limits.js';

export const YOUTUBE_SESSION_FILE = path.resolve(
  process.cwd(),
  process.env.YOUTUBE_SESSION_PATH || path.join(DATA_DIR, 'youtube_session.json')
);
export const COMMUNITY_POST_LOG_FILE = path.join(DATA_DIR, 'community_post_log.json');

export interface CommunityPostRecord {
  id: string;
  workspace_id: string;
  channel_id: string;
  script_id: string | null;
  video_id: string | null;
  youtube_video_id: string;
  post_type: 'POLL' | 'IMAGE_TEASER';
  scheduled_date: string;
  publish_time_wat: string;
  publish_at_utc: string | null;
  question_text: string;
  poll_options_json: string;
  pinned_comment_answer: string;
  image_path: string;
  youtube_post_url: string;
  status: 'planned' | 'publishing' | 'published' | 'failed';
  error_message: string | null;
  published_at: string | null;
  created_at: string;
}

function appendCommunityLog(entry: Record<string, unknown>) {
  try {
    let existing: Array<Record<string, unknown>> = [];
    if (fs.existsSync(COMMUNITY_POST_LOG_FILE)) {
      const raw = JSON.parse(fs.readFileSync(COMMUNITY_POST_LOG_FILE, 'utf-8')) as unknown;
      if (Array.isArray(raw)) existing = raw as Array<Record<string, unknown>>;
    }
    const next = [entry, ...existing].slice(0, 150);
    fs.mkdirSync(path.dirname(COMMUNITY_POST_LOG_FILE), { recursive: true });
    fs.writeFileSync(COMMUNITY_POST_LOG_FILE, JSON.stringify(next, null, 2), 'utf-8');
  } catch {
    // non-fatal log error
  }
}

function shiftYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + delta, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function getUtcDayOfWeek(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0)).getUTCDay(); // 0=Sun,2=Tue,4=Thu
}

/**
 * Computes 15:00 WAT (14:00 UTC) +/- 15 minutes random/deterministic jitter.
 */
export function computeCommunityPublishWindow(scheduledDate: string): {
  publishTimeWat: string;
  publishAtUtc: string;
} {
  const jitterMins = Math.floor(Math.random() * 31) - 15; // [-15, +15]
  const [y, m, d] = scheduledDate.split('-').map(Number);
  const baseUtcMs = Date.UTC(y, (m || 1) - 1, d || 1, 14, 0, 0); // 14:00 UTC = 15:00 WAT
  const targetMs = baseUtcMs + jitterMins * 60 * 1000;
  const targetDt = new Date(targetMs);
  const watDt = new Date(targetMs + 60 * 60 * 1000);
  const hh = String(watDt.getUTCHours()).padStart(2, '0');
  const mm = String(watDt.getUTCMinutes()).padStart(2, '0');
  return {
    publishTimeWat: `${hh}:${mm}`,
    publishAtUtc: targetDt.toISOString().replace(/\.\d{3}Z$/, 'Z'),
  };
}

/**
 * Finds the next Community Post slot date matching Tue/Thu (POLL) or Sun (IMAGE_TEASER).
 */
export function findNextCommunitySlotDate(
  workspaceId: string,
  postType: 'POLL' | 'IMAGE_TEASER',
  preferredDate?: string
): string {
  const limits = getProductionLimitsConfig();
  const tz = limits.timezone || 'Africa/Lagos';
  const today = getCalendarToday(tz);
  const start = preferredDate && preferredDate >= today ? preferredDate : today;
  const targetDays = postType === 'IMAGE_TEASER' ? [0] : [2, 4];

  for (let offset = 0; offset < 28; offset++) {
    const candidate = shiftYmd(start, offset);
    if (!targetDays.includes(getUtcDayOfWeek(candidate))) continue;
    const exists = db
      .prepare(
        `SELECT id FROM community_posts
         WHERE workspace_id = ? AND channel_id = 'ch-finance-wealth' AND scheduled_date = ?`
      )
      .get(workspaceId, candidate) as { id: string } | undefined;
    if (!exists) return candidate;
  }
  return start;
}

function getCalendarToday(tz: string): string {
  return formatDateInTimezone(new Date(), tz);
}

export function enqueueCommunityPostFromScript(params: {
  workspaceId: string;
  channelId: string;
  scriptId: string;
  videoId?: string | null;
  youtubeVideoId?: string;
  imagePath?: string;
  scheduledDateHint?: string;
  communityPost: GeneratedCommunityPost;
}): string {
  const postType: 'POLL' | 'IMAGE_TEASER' =
    params.communityPost.post_type === 'IMAGE_TEASER' ? 'IMAGE_TEASER' : 'POLL';

  // If this video already has a scheduled community_posts row, update its video link/image cleanly
  if (params.videoId) {
    const existing = db
      .prepare(`SELECT id FROM community_posts WHERE workspace_id = ? AND video_id = ? LIMIT 1`)
      .get(params.workspaceId, params.videoId) as { id: string } | undefined;
    if (existing) {
      db.prepare(
        `UPDATE community_posts
         SET youtube_video_id = COALESCE(NULLIF(?, ''), youtube_video_id),
             image_path = COALESCE(NULLIF(?, ''), image_path)
         WHERE id = ?`
      ).run(params.youtubeVideoId || '', params.imagePath || '', existing.id);
      return existing.id;
    }
  }

  const slotDate = findNextCommunitySlotDate(params.workspaceId, postType, params.scheduledDateHint);
  const win = computeCommunityPublishWindow(slotDate);
  const id = `cp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const cleanOptions = (params.communityPost.poll_options || [])
    .map((o) => String(o).trim().slice(0, 64))
    .filter(Boolean)
    .slice(0, 4);

  db.prepare(
    `INSERT INTO community_posts (
      id, workspace_id, channel_id, script_id, video_id, youtube_video_id,
      post_type, scheduled_date, publish_time_wat, publish_at_utc,
      question_text, poll_options_json, pinned_comment_answer, image_path, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'planned')`
  ).run(
    id,
    params.workspaceId,
    params.channelId,
    params.scriptId,
    params.videoId || null,
    params.youtubeVideoId || '',
    postType,
    slotDate,
    win.publishTimeWat,
    win.publishAtUtc,
    String(params.communityPost.question_text || '').trim().slice(0, 219),
    JSON.stringify(cleanOptions),
    String(params.communityPost.pinned_comment_answer || '').trim(),
    params.imagePath || ''
  );

  return id;
}

export function attachYouTubeVideoToCommunityPost(
  workspaceId: string,
  videoId: string,
  youtubeVideoId: string
) {
  if (!youtubeVideoId) return;
  db.prepare(
    `UPDATE community_posts
     SET youtube_video_id = ?
     WHERE workspace_id = ? AND video_id = ? AND (youtube_video_id IS NULL OR youtube_video_id = '')`
  ).run(youtubeVideoId, workspaceId, videoId);
}

export function resolvePinnedCommentText(
  workspaceId: string,
  channelId: string,
  post: CommunityPostRecord
): string {
  let ytVideoId = (post.youtube_video_id || '').trim();
  if (!ytVideoId && post.video_id) {
    const vid = db
      .prepare(`SELECT youtube_video_id FROM videos WHERE id = ?`)
      .get(post.video_id) as { youtube_video_id?: string } | undefined;
    if (vid?.youtube_video_id) ytVideoId = vid.youtube_video_id.trim();
  }
  if (!ytVideoId) {
    const latestVid = db
      .prepare(
        `SELECT youtube_video_id FROM videos
         WHERE workspace_id = ? AND channel_id = ? AND youtube_video_id IS NOT NULL AND youtube_video_id != ''
         ORDER BY COALESCE(youtube_uploaded_at, created_at) DESC LIMIT 1`
      )
      .get(workspaceId, channelId) as { youtube_video_id?: string } | undefined;
    if (latestVid?.youtube_video_id) ytVideoId = latestVid.youtube_video_id.trim();
  }

  const videoUrl = ytVideoId
    ? `https://www.youtube.com/watch?v=${ytVideoId}`
    : 'https://www.youtube.com/@WealthMechanics';

  const raw = (post.pinned_comment_answer || '').trim();
  if (!raw) return `Full visual breakdown on Wealth Mechanics: ${videoUrl}`;
  return raw.includes('[VIDEO_LINK]') ? raw.replace(/\[VIDEO_LINK\]/g, videoUrl) : `${raw} ${videoUrl}`;
}

export function hasPlaywrightSession(): boolean {
  return fs.existsSync(YOUTUBE_SESSION_FILE);
}

/**
 * Playwright Automation: publishes a YouTube Community Post (Poll or Image Teaser)
 * using saved session cookies in youtube_session.json and immediately comments with pinned_comment_answer.
 */
export async function publishCommunityPostById(
  workspaceId: string,
  postId: string
): Promise<{ ok: boolean; postUrl?: string; error?: string }> {
  const post = db
    .prepare(`SELECT * FROM community_posts WHERE id = ? AND workspace_id = ?`)
    .get(postId, workspaceId) as CommunityPostRecord | undefined;

  if (!post) {
    throw new Error('Community post not found in workspace.');
  }

  if (!hasPlaywrightSession()) {
    const errMsg = `Playwright session file not found at ${YOUTUBE_SESSION_FILE}. Run "npm run youtube:community-login" locally once to sign in and save youtube_session.json.`;
    db.prepare(
      `UPDATE community_posts SET status = 'failed', error_message = ? WHERE id = ?`
    ).run(errMsg, postId);
    appendCommunityLog({
      id: postId,
      timestamp: new Date().toISOString(),
      postType: post.post_type,
      status: 'failed',
      error: errMsg,
    });
    return { ok: false, error: errMsg };
  }

  db.prepare(
    `UPDATE community_posts SET status = 'publishing', error_message = NULL WHERE id = ?`
  ).run(postId);

  const ytConn = db
    .prepare(
      `SELECT youtube_channel_id FROM youtube_connections
       WHERE workspace_id = ? AND (channel_id = ? OR connected = 1)
       ORDER BY CASE WHEN channel_id = ? THEN 0 ELSE 1 END, updated_at DESC LIMIT 1`
    )
    .get(workspaceId, post.channel_id, post.channel_id) as { youtube_channel_id?: string } | undefined;

  const targetChannelId = ytConn?.youtube_channel_id?.trim() || '';
  const commentText = resolvePinnedCommentText(workspaceId, post.channel_id, post);
  let options: string[] = [];
  try {
    const parsedOpts = JSON.parse(post.poll_options_json || '[]') as unknown;
    if (Array.isArray(parsedOpts)) options = parsedOpts.map((x) => String(x)).filter(Boolean);
  } catch {
    options = [];
  }

  let browser: import('playwright').Browser | null = null;
  try {
    const { chromium } = await import('playwright');
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      storageState: YOUTUBE_SESSION_FILE,
      viewport: { width: 1360, height: 900 },
    });
    const page = await context.newPage();

    const communityUrl = targetChannelId
      ? `https://www.youtube.com/channel/${targetChannelId}/community`
      : 'https://studio.youtube.com/';

    await page.goto(communityUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForTimeout(3000);

    // If redirected to YouTube Studio, try opening Community / Posts tab or public channel community page
    if (page.url().includes('accounts.google.com')) {
      throw new Error('Saved YouTube session expired. Re-run "npm run youtube:community-login" to refresh cookies.');
    }

    if (page.url().includes('studio.youtube.com') && !targetChannelId) {
      const m = page.url().match(/\/channel\/(UC[\w-]+)/);
      if (m?.[1]) {
        await page.goto(`https://www.youtube.com/channel/${m[1]}/community`, {
          waitUntil: 'domcontentloaded',
          timeout: 45_000,
        });
        await page.waitForTimeout(2500);
      }
    }

    // Locate the Community post text box
    const postEditor = page.locator('[contenteditable="true"], textarea').first();
    await postEditor.waitFor({ state: 'visible', timeout: 20_000 });
    await postEditor.click();
    await postEditor.fill(post.question_text);

    if (post.post_type === 'POLL' && options.length >= 2) {
      // Click Poll / Text Poll button in YouTube Community composer
      const pollBtn = page.getByRole('button', { name: /poll/i }).first();
      await pollBtn.click({ timeout: 10_000 });
      await page.waitForTimeout(800);

      for (let i = 0; i < Math.min(4, options.length); i++) {
        if (i >= 2) {
          const addOptBtn = page.getByRole('button', { name: /add another option|add option/i }).first();
          if (await addOptBtn.isVisible().catch(() => false)) {
            await addOptBtn.click();
            await page.waitForTimeout(300);
          }
        }
        const optInputs = page.locator('input[aria-label*="option" i], input[placeholder*="Add option" i]');
        const targetInput = optInputs.nth(i);
        if (await targetInput.isVisible().catch(() => false)) {
          await targetInput.fill(options[i].slice(0, 65));
        }
      }
    } else if (post.post_type === 'IMAGE_TEASER' && post.image_path && fs.existsSync(post.image_path)) {
      const imgBtn = page.getByRole('button', { name: /image/i }).first();
      if (await imgBtn.isVisible().catch(() => false)) {
        await imgBtn.click();
        await page.waitForTimeout(600);
      }
      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.setInputFiles(post.image_path);
      await page.waitForTimeout(2500);
    }

    // Submit Community Post
    const publishBtn = page.getByRole('button', { name: /^post$/i }).first();
    await publishBtn.click({ timeout: 15_000 });
    await page.waitForTimeout(4000);

    // Open newest post permalink if available & post pinned_comment_answer
    const postLink = page.locator('a[href*="/post/"]').first();
    let postUrl = page.url();
    if (await postLink.isVisible().catch(() => false)) {
      const href = await postLink.getAttribute('href');
      if (href) {
        postUrl = href.startsWith('http') ? href : `https://www.youtube.com${href}`;
        await page.goto(postUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
        await page.waitForTimeout(2500);
      }
    }

    // Leave the pinned_comment_answer on the new thread
    const commentBox = page.locator('#simplebox-placeholder, #contenteditable-root').first();
    if (await commentBox.isVisible().catch(() => false)) {
      await commentBox.click();
      const editable = page.locator('#contenteditable-root').first();
      await editable.fill(commentText);
      const submitComment = page.locator('#submit-button button, ytd-button-renderer#submit-button').first();
      await submitComment.click({ timeout: 10_000 });
      await page.waitForTimeout(2500);
    }

    await context.storageState({ path: YOUTUBE_SESSION_FILE });
    await browser.close();
    browser = null;

    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE community_posts
       SET status = 'published', youtube_post_url = ?, published_at = ?, error_message = NULL
       WHERE id = ?`
    ).run(postUrl, nowIso, postId);

    appendCommunityLog({
      id: postId,
      timestamp: nowIso,
      postType: post.post_type,
      postUrl,
      status: 'published',
    });

    return { ok: true, postUrl };
  } catch (err: unknown) {
    if (browser) {
      await browser.close().catch(() => {});
    }
    const msg = err instanceof Error ? err.message : String(err);
    db.prepare(`UPDATE community_posts SET status = 'failed', error_message = ? WHERE id = ?`).run(
      msg,
      postId
    );
    appendCommunityLog({
      id: postId,
      timestamp: new Date().toISOString(),
      postType: post.post_type,
      status: 'failed',
      error: msg,
    });
    return { ok: false, error: msg };
  }
}

let communityTickInFlight = false;

export async function processDueCommunityPosts(workspaceId = 'ws-founder') {
  if (communityTickInFlight) return;
  if (process.env.YOUTUBE_COMMUNITY_AUTO_POST !== 'true') return;
  if (!hasPlaywrightSession()) return;

  communityTickInFlight = true;
  try {
    const duePosts = db
      .prepare(
        `SELECT id FROM community_posts
         WHERE workspace_id = ? AND status = 'planned'
           AND publish_at_utc IS NOT NULL AND datetime(publish_at_utc) <= datetime('now')
         ORDER BY scheduled_date ASC LIMIT 2`
      )
      .all(workspaceId) as Array<{ id: string }>;

    for (const row of duePosts) {
      await publishCommunityPostById(workspaceId, row.id);
    }
  } finally {
    communityTickInFlight = false;
  }
}

export async function generateStandaloneCommunityPostForSlot(params: {
  workspaceId: string;
  postType: 'POLL' | 'IMAGE_TEASER';
  pillarName?: string;
  videoTitle?: string;
  scheduledDate?: string;
}): Promise<CommunityPostRecord> {
  const channel = db
    .prepare(`SELECT * FROM channels WHERE id = 'ch-finance-wealth' AND workspace_id = ?`)
    .get(params.workspaceId) as ChannelRecord | undefined;
  if (!channel) {
    throw new Error('Wealth Mechanics channel is not initialized in this workspace.');
  }

  const pillar = params.pillarName || 'Wealth Mechanics & Money Math';
  const { post } = await generateWealthMechanicsCommunityPost({
    channel,
    postType: params.postType,
    pillarName: pillar,
    videoTitle: params.videoTitle,
  });

  const latestVid = db
    .prepare(
      `SELECT id, youtube_video_id, thumbnail_jpg_path, thumbnail_png_path
       FROM videos
       WHERE workspace_id = ? AND channel_id = 'ch-finance-wealth'
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(params.workspaceId) as
    | { id: string; youtube_video_id?: string; thumbnail_jpg_path?: string; thumbnail_png_path?: string }
    | undefined;

  const id = enqueueCommunityPostFromScript({
    workspaceId: params.workspaceId,
    channelId: channel.id,
    scriptId: `cp-standalone-${Date.now()}`,
    videoId: latestVid?.id || null,
    youtubeVideoId: latestVid?.youtube_video_id || '',
    imagePath: latestVid?.thumbnail_jpg_path || latestVid?.thumbnail_png_path || '',
    scheduledDateHint: params.scheduledDate,
    communityPost: post,
  });

  return db.prepare(`SELECT * FROM community_posts WHERE id = ?`).get(id) as CommunityPostRecord;
}

export function getCommunityPosterOverview(workspaceId = 'ws-founder', limit = 20) {
  const posts = db
    .prepare(
      `SELECT * FROM community_posts
       WHERE workspace_id = ?
       ORDER BY scheduled_date ASC, created_at DESC
       LIMIT ?`
    )
    .all(workspaceId, limit) as CommunityPostRecord[];

  return {
    autoPostEnabled: process.env.YOUTUBE_COMMUNITY_AUTO_POST === 'true',
    sessionReady: hasPlaywrightSession(),
    sessionPath: YOUTUBE_SESSION_FILE,
    scheduleRule: 'Tuesdays & Thursdays (POLL) + Sundays (IMAGE_TEASER) at 15:00 WAT (+/- 15m jitter)',
    posts: posts.map((p) => {
      let options: string[] = [];
      try {
        const parsed = JSON.parse(p.poll_options_json || '[]') as unknown;
        if (Array.isArray(parsed)) options = parsed.map((x) => String(x));
      } catch {
        options = [];
      }
      return {
        ...p,
        pollOptions: options,
      };
    }),
  };
}
