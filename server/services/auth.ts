import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { db, getSetting, setSetting } from '../db.js';

let cachedSecret: string | null = null;

function getSigningSecret(): string {
  if (cachedSecret) return cachedSecret;
  const envSecret = process.env.FACTORY_SESSION_SECRET?.trim();
  if (envSecret) {
    cachedSecret = envSecret;
    return cachedSecret;
  }
  const stored = getSetting<string>('download_signing_secret', '');
  if (stored && stored.length >= 32) {
    cachedSecret = stored;
    return cachedSecret;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  setSetting('download_signing_secret', generated);
  cachedSecret = generated;
  return cachedSecret;
}

interface TokenPayload {
  typ: 'session' | 'download' | 'media';
  sub?: string;
  asset?: string;
  wid?: string;
  uid?: string;
  role?: 'founder' | 'admin' | 'customer';
  exp: number;
  nonce: string;
}

export interface SessionContext {
  workspaceId: string;
  userId: string;
  role: 'founder' | 'admin' | 'customer';
  accountType: 'founder' | 'customer';
  authenticated: boolean;
  suspended?: boolean;
}

function isIdentitySuspended(workspaceId: string, userId?: string): boolean {
  if (workspaceId === 'ws-founder') return false;
  const ws = db.prepare(`SELECT is_suspended, is_active FROM workspaces WHERE id = ?`).get(workspaceId) as
    | { is_suspended?: number; is_active?: number }
    | undefined;
  if (!ws || ws.is_suspended === 1 || ws.is_active === 0) return true;
  if (userId) {
    const usr = db.prepare(`SELECT is_suspended FROM users WHERE id = ?`).get(userId) as
      | { is_suspended?: number }
      | undefined;
    if (usr && usr.is_suspended === 1) return true;
  }
  return false;
}

export function issueEmailVerificationCode(userId: string, email: string): { code: string; expiresAt: string } {
  const code = String(crypto.randomInt(100000, 999999));
  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  const id = `evt-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  db.prepare(`
    INSERT INTO email_verification_tokens (id, user_id, email, code, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, userId, email.trim().toLowerCase(), code, expiresAt);
  return { code, expiresAt };
}

export function verifyEmailCode(userId: string, code: string): { verified: boolean; error?: string } {
  const cleanCode = code.trim();
  const row = db
    .prepare(
      `SELECT * FROM email_verification_tokens
       WHERE user_id = ? AND used_at IS NULL
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(userId) as { id: string; code: string; expires_at: string } | undefined;

  if (!row) {
    return { verified: false, error: 'No active verification code found. Request a new code.' };
  }
  if (Date.now() > Date.parse(row.expires_at)) {
    return { verified: false, error: 'Verification code expired. Request a new code.' };
  }
  if (row.code !== cleanCode) {
    return { verified: false, error: 'Invalid verification code.' };
  }

  db.transaction(() => {
    db.prepare(`UPDATE email_verification_tokens SET used_at = datetime('now') WHERE id = ?`).run(row.id);
    db.prepare(`UPDATE users SET email_verified = 1, verified_at = datetime('now') WHERE id = ?`).run(userId);
  }).immediate();

  return { verified: true };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function signPayload(payload: TokenPayload): string {
  const secret = getSigningSecret();
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySignedToken(
  token: string,
  expectedType?: TokenPayload['typ']
): TokenPayload | null {
  try {
    if (!token || !token.includes('.')) return null;
    const [data, sig] = token.split('.');
    if (!data || !sig) return null;
    const secret = getSigningSecret();
    const expectedSig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as TokenPayload;
    if (typeof payload.exp !== 'number' || Date.now() > payload.exp) {
      return null;
    }
    if (expectedType && payload.typ !== expectedType) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function issueSessionToken(
  ttlSeconds = 3600,
  identity?: { wid?: string; uid?: string; role?: 'founder' | 'admin' | 'customer' }
): {
  token: string;
  expiresAt: string;
  expiresInSec: number;
} {
  const exp = Date.now() + ttlSeconds * 1000;
  const token = signPayload({
    typ: 'session',
    wid: identity?.wid || 'ws-founder',
    uid: identity?.uid || 'usr-founder',
    role: identity?.role || 'founder',
    exp,
    nonce: crypto.randomBytes(8).toString('hex'),
  });
  return {
    token,
    expiresAt: new Date(exp).toISOString(),
    expiresInSec: ttlSeconds,
  };
}

export function issueDownloadToken(
  videoId: string,
  asset: string,
  ttlSeconds = 180,
  workspaceId?: string
): {
  token: string;
  expiresAt: string;
  expiresInSec: number;
} {
  const exp = Date.now() + ttlSeconds * 1000;
  const token = signPayload({
    typ: 'download',
    sub: videoId,
    asset,
    wid: workspaceId || 'ws-founder',
    exp,
    nonce: crypto.randomBytes(8).toString('hex'),
  });
  return {
    token,
    expiresAt: new Date(exp).toISOString(),
    expiresInSec: ttlSeconds,
  };
}

export function issueMediaToken(ttlSeconds = 1800, workspaceId = 'ws-founder'): {
  token: string;
  expiresAt: string;
  expiresInSec: number;
} {
  const exp = Date.now() + ttlSeconds * 1000;
  const token = signPayload({
    typ: 'media',
    wid: workspaceId,
    exp,
    nonce: crypto.randomBytes(8).toString('hex'),
  });
  return {
    token,
    expiresAt: new Date(exp).toISOString(),
    expiresInSec: ttlSeconds,
  };
}

export function extractSessionToken(req: Request): string {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const customHeader = req.headers['x-factory-session'];
  if (typeof customHeader === 'string' && customHeader.trim()) {
    return customHeader.trim();
  }
  return '';
}

export function getSessionContext(req: Request): SessionContext {
  const configuredPin = process.env.FACTORY_ADMIN_PIN?.trim();
  const providedPin =
    req.headers['x-factory-pin']?.toString() ||
    (req.query.pin ? String(req.query.pin) : '');

  const sessionToken = extractSessionToken(req);
  if (sessionToken) {
    const verified = verifySignedToken(sessionToken, 'session');
    if (verified) {
      const wid = verified.wid || 'ws-founder';
      const uid = verified.uid || 'usr-founder';
      const role = verified.role || 'founder';
      const suspended = isIdentitySuspended(wid, uid);
      return {
        workspaceId: wid,
        userId: uid,
        role,
        accountType: role === 'customer' && wid !== 'ws-founder' ? 'customer' : 'founder',
        authenticated: !suspended,
        suspended,
      };
    }
  }

  if (configuredPin && providedPin === configuredPin) {
    return {
      workspaceId: 'ws-founder',
      userId: 'usr-founder',
      role: 'founder',
      accountType: 'founder',
      authenticated: true,
    };
  }

  // Zero-friction founder access when FACTORY_ADMIN_PIN is unset and no customer token is presented
  if (!configuredPin) {
    return {
      workspaceId: 'ws-founder',
      userId: 'usr-founder',
      role: 'founder',
      accountType: 'founder',
      authenticated: true,
    };
  }

  return {
    workspaceId: 'ws-founder',
    userId: 'usr-founder',
    role: 'founder',
    accountType: 'founder',
    authenticated: false,
  };
}

export function hasValidSessionOrPin(req: Request): boolean {
  const configuredPin = process.env.FACTORY_ADMIN_PIN?.trim();
  const providedPin =
    req.headers['x-factory-pin']?.toString() ||
    (req.query.pin ? String(req.query.pin) : '');

  if (configuredPin && providedPin === configuredPin) {
    return true;
  }

  const sessionToken = extractSessionToken(req);
  if (sessionToken && verifySignedToken(sessionToken, 'session')) {
    return true;
  }

  return false;
}

export function requirePrivateAssetAuth(
  req: Request,
  res: Response,
  next: NextFunction,
  opts: { allowMediaToken?: boolean; videoId?: string; asset?: string; workspaceId?: string } = {}
) {
  const sessionToken = extractSessionToken(req);
  const sessionPayload = sessionToken ? verifySignedToken(sessionToken, 'session') : null;
  const configuredPin = process.env.FACTORY_ADMIN_PIN?.trim();
  const providedPin =
    req.headers['x-factory-pin']?.toString() ||
    (req.query.pin ? String(req.query.pin) : '');

  if (sessionPayload) {
    const tokenWid = sessionPayload.wid || 'ws-founder';
    if (isIdentitySuspended(tokenWid, sessionPayload.uid)) {
      res.status(403).json({
        error: 'This account or workspace has been suspended. Contact support for assistance.',
        code: 'ACCOUNT_SUSPENDED',
      });
      return;
    }
    if (opts.workspaceId && opts.workspaceId !== tokenWid) {
      res.status(403).json({
        error: 'Access denied: asset belongs to another workspace.',
        code: 'WORKSPACE_FORBIDDEN',
      });
      return;
    }
    next();
    return;
  }

  if (configuredPin && providedPin === configuredPin) {
    if (opts.workspaceId && opts.workspaceId !== 'ws-founder') {
      res.status(403).json({
        error: 'Access denied: asset belongs to another workspace.',
        code: 'WORKSPACE_FORBIDDEN',
      });
      return;
    }
    next();
    return;
  }

  const dlToken =
    (typeof req.headers['x-download-token'] === 'string' && req.headers['x-download-token']) ||
    (typeof req.query.dl_token === 'string' ? req.query.dl_token : '');
  if (dlToken) {
    const payload = verifySignedToken(dlToken, 'download');
    if (
      payload &&
      (!opts.videoId || payload.sub === opts.videoId) &&
      (!opts.asset || payload.asset === opts.asset || payload.asset === 'any') &&
      (!opts.workspaceId || !payload.wid || payload.wid === opts.workspaceId)
    ) {
      next();
      return;
    }
    res.status(401).json({
      error: 'Download link expired or invalid. Refresh session and retry download.',
      code: 'DOWNLOAD_TOKEN_EXPIRED',
    });
    return;
  }

  if (opts.allowMediaToken) {
    const mediaToken =
      (typeof req.query.media_token === 'string' ? req.query.media_token : '') ||
      (typeof req.headers['x-media-token'] === 'string' ? req.headers['x-media-token'] : '');
    const mediaPayload = mediaToken ? verifySignedToken(mediaToken, 'media') : null;
    if (mediaPayload && (!opts.workspaceId || !mediaPayload.wid || mediaPayload.wid === opts.workspaceId)) {
      next();
      return;
    }
  }

  res.status(401).json({
    error: 'Authentication required to access private factory assets.',
    code: 'SESSION_EXPIRED',
  });
}

export function ensureDbReadyForAuth() {
  db.prepare('SELECT 1').get();
}
