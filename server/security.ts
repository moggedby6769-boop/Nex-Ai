import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { db, SUPER_ADMIN_PHONE } from './db.ts';

export const VAULT_COOKIE_NAME = 'nex_vault';

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(keyPrefix: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please slow down and try again shortly.' });
    }
    bucket.count += 1;
    return next();
  };
}

export function normalizeUzPhone(input: string): string | null {
  const digits = input.replace(/[^\d]/g, '');
  if (digits.length === 9) {
    return `+998${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('998')) {
    return `+${digits}`;
  }
  return null;
}

export function normalizeUsername(input: string): string | null {
  const clean = input.trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(clean)) return null;
  return clean;
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    if (key) out[key] = val;
  }
  return out;
}

export function setVaultCookie(req: Request, res: Response, vaultId: string) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
  const parts = [
    `${VAULT_COOKIE_NAME}=${encodeURIComponent(vaultId)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${60 * 60 * 24 * 30}`,
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    parts.push('Secure');
    parts.push('Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearVaultCookie(req: Request, res: Response) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
  const parts = [
    `${VAULT_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    parts.push('Secure');
    parts.push('Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

const DEFAULT_ADMIN_ACCESS_DIGEST = 'ca16fdb2e68c59327c6d0e819f04726adc4e1fdfb2d01e0a9b9d8eca1a00fc87';

export function verifyAdminAccessCode(rawCode: string): boolean {
  const clean = String(rawCode || '').trim();
  if (!clean) return false;
  const envOverride = (process.env.NEX_ADMIN_ACCESS_CODE || '').trim();
  if (envOverride) {
    const a = crypto.createHash('sha256').update(clean).digest();
    const b = crypto.createHash('sha256').update(envOverride).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const actual = crypto.createHash('sha256').update(`nex-adm:${clean}`).digest();
  const expected = Buffer.from(DEFAULT_ADMIN_ACCESS_DIGEST, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export function isDevAdminCodeEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' && process.env.NEX_ENABLE_DEV_ADMIN_CODE === 'true';
}

export function isAdminClaimNeeded(): boolean {
  const envPass = (process.env.NEX_ADMIN_PASSWORD || '').trim();
  if (envPass) return false;
  const admin = db.prepare('SELECT password_hash FROM users WHERE phone = ?').get(SUPER_ADMIN_PHONE) as
    | { password_hash: string }
    | undefined;
  return !admin || !admin.password_hash;
}

export interface AuthUser {
  id: number;
  phone: string;
  username: string;
  full_name: string;
  bio: string;
  avatar_url: string;
  role: 'user' | 'moderator' | 'admin' | 'super_admin';
  status: 'pending' | 'approved' | 'rejected' | 'suspended' | 'banned';
  is_verified: number;
  is_premium: number;
  premium_expires_at: string | null;
  avatar_decoration: string;
  profile_theme: string;
  privacy_online: string;
  privacy_last_seen: string;
  privacy_phone: string;
  privacy_photo: string;
  language: 'en' | 'ru' | 'uz';
  theme_mode: 'dark' | 'light';
  accent_color: string;
  chat_wallpaper: string;
  bubble_style: string;
  animations_enabled: number;
  notif_private: number;
  notif_group: number;
  notif_channel: number;
  notif_story: number;
  notif_sound: number;
  notif_vibrate: number;
  emoji_status?: string;
  profile_color?: string;
  profile_music_json?: string;
  send_sound?: number;
  send_by_enter?: number;
  last_login_at?: string | null;
  suspended_until?: string | null;
  suspension_reason?: string;
  last_seen_at: string;
  created_at: string;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
  authSessionId?: number;
  vaultId?: string;
}

export function verifyCsrfForCookieMutation(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (req.headers.authorization?.startsWith('Bearer ')) return true;
  const xRequestedWith = req.headers['x-requested-with'];
  if (xRequestedWith === 'XMLHttpRequest' || xRequestedWith === 'NEX') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function resolveSessionFromRequest(req: Request): { user: AuthUser; sessionId: number; vaultId?: string } | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const rawToken = authHeader.slice(7).trim();
    if (rawToken) {
      const tokenHash = hashToken(rawToken);
      const row = db
        .prepare(
          `SELECT s.id as session_id, u.*
           FROM sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = ? AND s.revoked_at IS NULL AND datetime(s.expires_at) > datetime('now')`
        )
        .get(tokenHash) as (AuthUser & { session_id: number }) | undefined;
      if (row && row.status === 'suspended' && row.suspended_until) {
        const until = Date.parse(row.suspended_until.endsWith('Z') ? row.suspended_until : `${row.suspended_until}Z`);
        if (!Number.isNaN(until) && until <= Date.now()) {
          db.prepare(`UPDATE users SET status = 'approved', suspended_until = NULL, suspension_reason = '' WHERE id = ?`).run(row.id);
          row.status = 'approved';
        }
      }
      if (row && row.status === 'approved') {
        db.prepare(`UPDATE sessions SET last_active_at = datetime('now') WHERE id = ?`).run(row.session_id);
        db.prepare(`UPDATE users SET last_seen_at = datetime('now') WHERE id = ?`).run(row.id);
        const { session_id, ...user } = row;
        return { user, sessionId: session_id };
      }
    }
  }

  const cookies = parseCookies(req.headers.cookie);
  const vaultId = cookies[VAULT_COOKIE_NAME];
  if (vaultId) {
    const row = db
      .prepare(
        `SELECT s.id as session_id, da.vault_id, u.*
         FROM device_accounts da
         JOIN sessions s ON s.id = da.session_id
         JOIN users u ON u.id = da.user_id
         WHERE da.vault_id = ? AND da.is_active = 1 AND s.revoked_at IS NULL AND datetime(s.expires_at) > datetime('now')`
      )
      .get(vaultId) as (AuthUser & { session_id: number; vault_id: string }) | undefined;
    if (row && row.status === 'suspended' && row.suspended_until) {
      const until = Date.parse(row.suspended_until.endsWith('Z') ? row.suspended_until : `${row.suspended_until}Z`);
      if (!Number.isNaN(until) && until <= Date.now()) {
        db.prepare(`UPDATE users SET status = 'approved', suspended_until = NULL, suspension_reason = '' WHERE id = ?`).run(row.id);
        row.status = 'approved';
      }
    }
    if (row && row.status === 'approved') {
      db.prepare(`UPDATE sessions SET last_active_at = datetime('now') WHERE id = ?`).run(row.session_id);
      db.prepare(`UPDATE users SET last_seen_at = datetime('now') WHERE id = ?`).run(row.id);
      const { session_id, vault_id, ...user } = row;
      return { user, sessionId: session_id, vaultId: vault_id };
    }
  }

  return null;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!verifyCsrfForCookieMutation(req)) {
    return res.status(403).json({ error: 'CSRF validation failed for session request.' });
  }
  const resolved = resolveSessionFromRequest(req);
  if (!resolved) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  // Auto-expire premium if expiration date passed
  if (resolved.user.is_premium && resolved.user.premium_expires_at) {
    const exp = Date.parse(resolved.user.premium_expires_at);
    if (!Number.isNaN(exp) && exp < Date.now()) {
      db.prepare(`UPDATE users SET is_premium = 0 WHERE id = ?`).run(resolved.user.id);
      resolved.user.is_premium = 0;
    }
  }
  req.authUser = resolved.user;
  req.authSessionId = resolved.sessionId;
  req.vaultId = resolved.vaultId;
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    const role = req.authUser?.role;
    if (role !== 'moderator' && role !== 'admin' && role !== 'super_admin') {
      return res.status(403).json({ error: 'Administrator privileges required.' });
    }
    next();
  });
}

export function requireSeniorAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    const role = req.authUser?.role;
    if (role !== 'admin' && role !== 'super_admin') {
      return res.status(403).json({ error: 'Senior administrator privileges required.' });
    }
    next();
  });
}

export function sanitizeUserPublic(user: any, viewerId: number, isContact = false) {
  const canSeePhone =
    user.id === viewerId ||
    user.privacy_phone === 'everyone' ||
    (user.privacy_phone === 'contacts' && isContact);
  const canSeePhoto =
    user.id === viewerId ||
    user.privacy_photo === 'everyone' ||
    (user.privacy_photo === 'contacts' && isContact);
  const canSeeLastSeen =
    user.id === viewerId ||
    user.privacy_last_seen === 'everyone' ||
    (user.privacy_last_seen === 'contacts' && isContact);
  const canSeeOnline =
    user.id === viewerId ||
    user.privacy_online === 'everyone' ||
    (user.privacy_online === 'contacts' && isContact);

  let profileMusic: any = null;
  try {
    const parsed = JSON.parse(user.profile_music_json || '{}');
    if (parsed && parsed.title) profileMusic = parsed;
  } catch {
    profileMusic = null;
  }

  return {
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    bio: user.bio || '',
    avatar_url: canSeePhoto ? user.avatar_url || '' : '',
    phone: canSeePhone ? user.phone : null,
    role: user.role,
    status: user.status,
    is_verified: Boolean(user.is_verified),
    is_premium: Boolean(user.is_premium),
    avatar_decoration: user.avatar_decoration || 'none',
    profile_theme: user.profile_theme || 'graphite',
    emoji_status: user.emoji_status || '',
    profile_color: user.profile_color || 'bronze',
    profile_music: profileMusic,
    last_seen_at: canSeeLastSeen ? user.last_seen_at : null,
    can_see_online: canSeeOnline,
  };
}

export function logAdminAudit(
  adminId: number | null,
  action: string,
  targetType: string,
  targetId: string | number,
  details: Record<string, unknown> = {},
  ipAddress = ''
) {
  db.prepare(
    `INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, details_json, ip_address)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(adminId, action, targetType, String(targetId), JSON.stringify(details), ipAddress);
}

export function createNotification(
  userId: number,
  type: string,
  title: string,
  body: string,
  data: Record<string, unknown> = {}
) {
  const info = db
    .prepare(`INSERT INTO notifications (user_id, type, title, body, data_json) VALUES (?, ?, ?, ?, ?)`)
    .run(userId, type, title, body, JSON.stringify(data));
  return db.prepare(`SELECT * FROM notifications WHERE id = ?`).get(Number(info.lastInsertRowid));
}
