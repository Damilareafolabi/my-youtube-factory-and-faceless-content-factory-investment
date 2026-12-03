import crypto from 'crypto';
import { saveChannelOAuthTokens, getChannelRefreshToken } from '../db/index.js';
import { YOUTUBE_SCOPES } from '../lib/youtubeAuth.js';
import { uploadVideoToYouTube } from '../../server/services/youtubeUploader.js';
import { syncChannelYouTubeAnalytics } from '../../server/services/youtubeAnalytics.js';

export function buildStandaloneYouTubeOAuthUrl(opts: {
  origin: string;
  workspaceId: string;
  channelId: string;
}): { configured: boolean; authUrl?: string; redirectUri: string; reason?: string } {
  const clientId = (process.env.YOUTUBE_CLIENT_ID || process.env.CLIENT_ID || '').trim();
  const clientSecret = (process.env.YOUTUBE_CLIENT_SECRET || process.env.CLIENT_SECRET || '').trim();
  const redirectUri = `${opts.origin.replace(/\/$/, '')}/auth/youtube/callback`;

  if (!clientId || !clientSecret) {
    return {
      configured: false,
      redirectUri,
      reason: 'YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET are required in .env.',
    };
  }

  const state = Buffer.from(
    JSON.stringify({
      wid: opts.workspaceId,
      cid: opts.channelId,
      nonce: crypto.randomBytes(6).toString('hex'),
    }),
    'utf8'
  ).toString('base64url');

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope: YOUTUBE_SCOPES.join(' '),
    state,
  });

  return {
    configured: true,
    redirectUri,
    authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
  };
}

export async function handleStandaloneYouTubeCallback(opts: {
  code: string;
  state: string;
  origin: string;
}): Promise<{ ok: boolean; channelTitle?: string; youtubeChannelId?: string; error?: string }> {
  const clientId = (process.env.YOUTUBE_CLIENT_ID || process.env.CLIENT_ID || '').trim();
  const clientSecret = (process.env.YOUTUBE_CLIENT_SECRET || process.env.CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    return { ok: false, error: 'YouTube OAuth credentials not configured.' };
  }

  let parsedState: { wid?: string; cid?: string } = {};
  try {
    parsedState = JSON.parse(Buffer.from(opts.state, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, error: 'Invalid OAuth state parameter.' };
  }

  const workspaceId = parsedState.wid || 'ws-founder';
  const channelId = parsedState.cid || 'ch-finance-wealth';
  const redirectUri = `${opts.origin.replace(/\/$/, '')}/auth/youtube/callback`;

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

  let youtubeChannelId = '';
  let channelTitle = 'Connected YouTube Channel';
  try {
    const chResp = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
      { headers: { Authorization: `Bearer ${tokens.access_token}` } }
    );
    if (chResp.ok) {
      const chJson = (await chResp.json()) as {
        items?: Array<{ id?: string; snippet?: { title?: string } }>;
      };
      youtubeChannelId = chJson.items?.[0]?.id || '';
      channelTitle = chJson.items?.[0]?.snippet?.title || channelTitle;
    }
  } catch {
    // Non-fatal; channel lookup optional
  }

  saveChannelOAuthTokens({
    workspaceId,
    channelId,
    youtubeChannelId,
    youtubeChannelTitle: channelTitle,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresInSec: tokens.expires_in || 3600,
    scopes: tokens.scope,
  });

  return { ok: true, channelTitle, youtubeChannelId };
}

export {
  getChannelRefreshToken,
  uploadVideoToYouTube,
  syncChannelYouTubeAnalytics,
};
