/**
 * Database-independent authentication primitives shared by SQLite and PostgreSQL.
 * Keep this module free of db.ts imports so PostgreSQL-only routes do not
 * initialize or touch the legacy SQLite database.
 */
import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';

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
    if (bucket.count >= maxRequests) return res.status(429).json({ error: 'Too many requests. Please slow down and try again shortly.' });
    bucket.count += 1;
    return next();
  };
}
export function normalizeUzPhone(input: string): string | null {
  const digits = input.replace(/[^\d]/g, '');
  if (digits.length === 9) return `+998${digits}`;
  if (digits.length === 12 && digits.startsWith('998')) return `+${digits}`;
  return null;
}
export function normalizeUsername(input: string): string | null {
  const clean = input.trim().replace(/^@/, '').toLowerCase();
  return /^[a-z0-9_]{3,24}$/.test(clean) ? clean : null;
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
  const parts = [`${VAULT_COOKIE_NAME}=${encodeURIComponent(vaultId)}`, 'Path=/', 'HttpOnly', `Max-Age=${60 * 60 * 24 * 30}`, isHttps ? 'SameSite=None' : 'SameSite=Lax'];
  if (isHttps) parts.push('Secure', 'Partitioned');
  res.setHeader('Set-Cookie', parts.join('; '));
}
export function clearVaultCookie(req: Request, res: Response) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
  const parts = [`${VAULT_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0', isHttps ? 'SameSite=None' : 'SameSite=Lax'];
  if (isHttps) parts.push('Secure', 'Partitioned');
  res.setHeader('Set-Cookie', parts.join('; '));
}
export function isDevAdminCodeEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' && process.env.NEX_ENABLE_DEV_ADMIN_CODE === 'true';
}
export function verifyCsrfForCookieMutation(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (req.headers.authorization?.startsWith('Bearer ')) return true;
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith === 'XMLHttpRequest' || requestedWith === 'NEX') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (origin && host) {
    try { return new URL(origin).host === host; } catch { return false; }
  }
  return false;
}

export function verifyAdminAccessCode(rawCode: string): boolean {
  const clean = String(rawCode || '').trim();
  const configuredCode = (process.env.NEX_ADMIN_ACCESS_CODE || '').trim();
  if (!clean || !configuredCode) return false;
  const actual = crypto.createHash('sha256').update(clean).digest();
  const expected = crypto.createHash('sha256').update(configuredCode).digest();
  return crypto.timingSafeEqual(actual, expected);
}
