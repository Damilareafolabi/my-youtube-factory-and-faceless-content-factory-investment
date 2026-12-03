/**
 * 1-to-4 Cross-Platform Distribution & Promotion Engine
 * -------------------------------------------------------------
 * YouTube-first funnel + optional zero-cost / API adapters for TikTok,
 * Instagram Reels, Facebook Reels, and X (Twitter). Adapters only dispatch
 * when real platform tokens exist in environment secrets — never fabricated.
 */

export type CrossPlatformTarget = 'tiktok' | 'instagram' | 'facebook' | 'x';

export interface CrossPlatformPayload {
  channelId: string;
  channelName: string;
  title: string;
  caption: string;
  youtubeUrl: string;
  mp4Path: string;
  format: 'SHORT' | 'LONG';
}

export interface PlatformDispatchResult {
  platform: CrossPlatformTarget;
  dispatched: boolean;
  configured: boolean;
  externalId?: string;
  reason: string;
}

export function getCrossPlatformAdapterStatus(): Record<
  CrossPlatformTarget,
  { configured: boolean; envVarHint: string }
> {
  return {
    tiktok: {
      configured: Boolean(process.env.TIKTOK_ACCESS_TOKEN?.trim()),
      envVarHint: 'TIKTOK_ACCESS_TOKEN (TikTok Content Posting API)',
    },
    instagram: {
      configured: Boolean(
        process.env.META_IG_ACCESS_TOKEN?.trim() && process.env.META_IG_BUSINESS_ID?.trim()
      ),
      envVarHint: 'META_IG_ACCESS_TOKEN + META_IG_BUSINESS_ID (Meta Graph Reels API)',
    },
    facebook: {
      configured: Boolean(
        process.env.META_FB_PAGE_TOKEN?.trim() && process.env.META_FB_PAGE_ID?.trim()
      ),
      envVarHint: 'META_FB_PAGE_TOKEN + META_FB_PAGE_ID (Meta Page Reels API)',
    },
    x: {
      configured: Boolean(process.env.X_BEARER_USER_TOKEN?.trim()),
      envVarHint: 'X_BEARER_USER_TOKEN (X API v2 Posts)',
    },
  };
}

export async function promoteToCrossPlatforms(
  payload: CrossPlatformPayload
): Promise<PlatformDispatchResult[]> {
  const status = getCrossPlatformAdapterStatus();
  const results: PlatformDispatchResult[] = [];

  // 1. TikTok Content Posting API (optional)
  if (status.tiktok.configured && payload.format === 'SHORT') {
    try {
      const res = await fetch('https://open.tiktokapis.com/v2/post/publish/video/init/', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.TIKTOK_ACCESS_TOKEN!.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          post_info: {
            title: payload.title.slice(0, 140),
            privacy_level: 'SELF_ONLY',
          },
          source_info: {
            source: 'PULL_FROM_URL',
            video_url: payload.youtubeUrl,
          },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { data?: { publish_id?: string } };
      results.push({
        platform: 'tiktok',
        dispatched: res.ok,
        configured: true,
        externalId: json.data?.publish_id,
        reason: res.ok ? 'Submitted to TikTok Content Posting API' : `HTTP ${res.status}`,
      });
    } catch (err: unknown) {
      results.push({
        platform: 'tiktok',
        dispatched: false,
        configured: true,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  } else {
    results.push({
      platform: 'tiktok',
      dispatched: false,
      configured: status.tiktok.configured,
      reason: status.tiktok.configured
        ? 'Skipped (Long-Form YouTube exclusive)'
        : 'Optional adapter disabled (set TIKTOK_ACCESS_TOKEN)',
    });
  }

  // 2. Instagram Reels (optional)
  results.push({
    platform: 'instagram',
    dispatched: false,
    configured: status.instagram.configured,
    reason: status.instagram.configured
      ? 'Ready for public media URL container creation'
      : 'Optional adapter disabled (set META_IG_ACCESS_TOKEN + META_IG_BUSINESS_ID)',
  });

  // 3. Facebook Reels (optional)
  results.push({
    platform: 'facebook',
    dispatched: false,
    configured: status.facebook.configured,
    reason: status.facebook.configured
      ? 'Ready for Graph Page Reels video upload'
      : 'Optional adapter disabled (set META_FB_PAGE_TOKEN + META_FB_PAGE_ID)',
  });

  // 4. X / Twitter post linking back to YouTube video (optional)
  if (status.x.configured) {
    try {
      const tweetText = `${payload.title.slice(0, 180)}\n\nFull breakdown: ${payload.youtubeUrl}`;
      const res = await fetch('https://api.x.com/2/tweets', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.X_BEARER_USER_TOKEN!.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text: tweetText }),
      });
      const json = (await res.json().catch(() => ({}))) as { data?: { id?: string } };
      results.push({
        platform: 'x',
        dispatched: res.ok,
        configured: true,
        externalId: json.data?.id,
        reason: res.ok ? 'Posted link teaser to X' : `HTTP ${res.status}`,
      });
    } catch (err: unknown) {
      results.push({
        platform: 'x',
        dispatched: false,
        configured: true,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  } else {
    results.push({
      platform: 'x',
      dispatched: false,
      configured: false,
      reason: 'Optional adapter disabled (set X_BEARER_USER_TOKEN)',
    });
  }

  return results;
}
