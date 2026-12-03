/**
 * One-Time Local YouTube Data API v3 OAuth 2.0 Refresh Token Generator
 *
 * Usage:
 *   npm run youtube:auth
 *
 * Prerequisites in .env (or shell environment):
 *   YOUTUBE_CLIENT_ID="..."
 *   YOUTUBE_CLIENT_SECRET="..."
 *
 * Ensure the redirect URI below (default http://127.0.0.1:8787/oauth2callback)
 * is listed under "Authorized redirect URIs" on your Google Cloud OAuth Client.
 */
import 'dotenv/config';
import http from 'http';
import readline from 'readline';
import { URL } from 'url';

const CLIENT_ID = (process.env.YOUTUBE_CLIENT_ID || process.env.CLIENT_ID || '').trim();
const CLIENT_SECRET = (process.env.YOUTUBE_CLIENT_SECRET || process.env.CLIENT_SECRET || '').trim();
const PORT = Number(process.env.YOUTUBE_OAUTH_PORT || 8787);
const REDIRECT_URI =
  (process.env.YOUTUBE_OAUTH_REDIRECT_URI || '').trim() ||
  `http://127.0.0.1:${PORT}/oauth2callback`;

const SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
];

function buildAuthUrl(): string {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', CLIENT_ID);
  url.searchParams.set('redirect_uri', REDIRECT_URI);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', SCOPES.join(' '));
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  return url.toString();
}

async function exchangeCodeForTokens(code: string) {
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: code.trim(),
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      redirect_uri: REDIRECT_URI,
      grant_type: 'authorization_code',
    }),
  });

  const data = (await resp.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };

  if (!resp.ok || data.error) {
    throw new Error(
      `OAuth token exchange failed (${resp.status}): ${data.error || ''} ${data.error_description || ''}`.trim()
    );
  }
  return data;
}

function extractCodeFromInput(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    const parsed = new URL(trimmed);
    const code = parsed.searchParams.get('code');
    if (code) return code;
  }
  return trimmed;
}

async function main() {
  if (!CLIENT_ID || !CLIENT_SECRET) {
    console.error(
      '\nERROR: Missing YOUTUBE_CLIENT_ID or YOUTUBE_CLIENT_SECRET in environment / .env.\n' +
        'Add them to your .env or AI Studio Secrets first, then re-run: npm run youtube:auth\n'
    );
    process.exit(1);
  }

  const authUrl = buildAuthUrl();
  console.log('\n==============================================================');
  console.log('YouTube Data API v3 — One-Time OAuth 2.0 Refresh Token Setup');
  console.log('==============================================================');
  console.log(`Redirect URI : ${REDIRECT_URI}`);
  console.log(`Scopes       : ${SCOPES.join(', ')}`);
  console.log('\n1. Open this URL in your browser and authorize your YouTube channel:\n');
  console.log(authUrl);
  console.log('\n2. Waiting for Google redirect on localhost (or paste the redirected URL / ?code= below)...\n');

  let completed = false;
  const finishWithCode = async (code: string, server?: http.Server, rl?: readline.Interface) => {
    if (completed) return;
    completed = true;
    try {
      const tokens = await exchangeCodeForTokens(code);
      if (!tokens.refresh_token) {
        console.warn(
          '\nWARNING: Google did not return a refresh_token. Revoke previous app access at https://myaccount.google.com/permissions and re-run with prompt=consent.\n'
        );
      } else {
        console.log('\nSUCCESS! Copy these values into your .env / AI Studio Secrets:\n');
        console.log(`YOUTUBE_REFRESH_TOKEN="${tokens.refresh_token}"`);
        console.log(`YOUTUBE_DEFAULT_PRIVACY="private"`);
        console.log(`YOUTUBE_PUBLISH_HOUR_UTC="14"`);
        console.log(`YOUTUBE_DAILY_QUOTA_LIMIT="10000"\n`);
      }
    } catch (err) {
      console.error('\nToken exchange failed:', err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    } finally {
      rl?.close();
      server?.close();
    }
  };

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
      if (!reqUrl.pathname.startsWith('/oauth2callback')) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const errParam = reqUrl.searchParams.get('error');
      const codeParam = reqUrl.searchParams.get('code');
      if (errParam) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<h2>Authorization Cancelled</h2><p>${errParam}</p>`);
        completed = true;
        rl.close();
        server.close();
        process.exitCode = 1;
        return;
      }
      if (!codeParam) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('Missing authorization code.');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        '<h2>Authorization Complete</h2><p>You can close this tab and return to your terminal to copy YOUTUBE_REFRESH_TOKEN.</p>'
      );
      await finishWithCode(codeParam, server, rl);
    } catch (err) {
      res.writeHead(500);
      res.end(err instanceof Error ? err.message : 'Callback error');
    }
  });

  server.listen(PORT, '127.0.0.1', () => {
    rl.on('line', async (line) => {
      if (!line.trim()) return;
      try {
        const extracted = extractCodeFromInput(line);
        await finishWithCode(extracted, server, rl);
      } catch (err) {
        console.error('Invalid code/URL input:', err instanceof Error ? err.message : String(err));
      }
    });
  });

  server.on('error', () => {
    console.log(`Port ${PORT} busy — paste the full redirected URL or ?code= value directly here:`);
    rl.on('line', async (line) => {
      if (!line.trim()) return;
      const extracted = extractCodeFromInput(line);
      await finishWithCode(extracted, undefined, rl);
    });
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
