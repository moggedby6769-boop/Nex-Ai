/**
 * Isolated PostgreSQL implementation of the core auth endpoints.
 * Not mounted by server.ts until the full migration is verified.
 */
import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import {
  rateLimit,
  normalizeUzPhone,
  normalizeUsername,
  generateSessionToken,
  hashToken,
  parseCookies,
  VAULT_COOKIE_NAME,
  setVaultCookie,
  isDevAdminCodeEnabled,
} from '../auth-shared.ts';
import {
  registerPostgresUser,
  getPostgresUserForLogin,
  markPostgresUserLogin,
  resolvePostgresVaultId,
  createPostgresSessionAndAttachVault,
  getPostgresVaultAccounts,
  resolvePostgresSession,
} from '../postgres-auth.ts';
import { SUPER_ADMIN_PHONE } from '../auth-constants.ts';
import { hashPassword, verifyPassword as verifyPostgresPassword } from '../password.ts';

function getDeviceName(ua: string): string {
  if (/iphone/i.test(ua)) return 'iPhone Safari';
  if (/ipad/i.test(ua)) return 'iPad';
  if (/android/i.test(ua)) return 'Android Browser';
  if (/macintosh|mac os/i.test(ua)) return 'macOS Browser';
  if (/windows/i.test(ua)) return 'Windows Browser';
  if (/linux/i.test(ua)) return 'Linux Browser';
  return 'Web Client';
}

async function formatPostgresSelfUser(pool: Pool, user: any) {
  const wallet = await pool.query(
    'SELECT balance, total_earned, total_spent FROM stars_wallets WHERE user_id = $1 LIMIT 1',
    [user.id]
  );
  let profileMusic: any = null;
  try {
    const parsed = JSON.parse(user.profile_music_json || '{}');
    if (parsed?.title) profileMusic = parsed;
  } catch {
    profileMusic = null;
  }
  return {
    id: Number(user.id),
    phone: user.phone,
    username: user.username,
    full_name: user.full_name,
    bio: user.bio || '',
    avatar_url: user.avatar_url || '',
    role: user.role,
    status: user.status,
    is_verified: Boolean(user.is_verified),
    is_premium: Boolean(user.is_premium),
    premium_expires_at: user.premium_expires_at || null,
    avatar_decoration: user.avatar_decoration || 'none',
    profile_theme: user.profile_theme || 'graphite',
    emoji_status: user.emoji_status || '',
    profile_color: user.profile_color || 'bronze',
    profile_music: profileMusic,
    privacy_online: user.privacy_online,
    privacy_last_seen: user.privacy_last_seen,
    privacy_phone: user.privacy_phone,
    privacy_photo: user.privacy_photo,
    language: user.language || 'en',
    theme_mode: user.theme_mode || 'dark',
    accent_color: user.accent_color || 'blue',
    chat_wallpaper: user.chat_wallpaper || 'graphite_waves',
    bubble_style: user.bubble_style || 'rounded',
    animations_enabled: Boolean(user.animations_enabled),
    notif_private: Boolean(user.notif_private),
    notif_group: Boolean(user.notif_group),
    notif_channel: Boolean(user.notif_channel),
    notif_story: Boolean(user.notif_story),
    notif_sound: Boolean(user.notif_sound),
    notif_vibrate: Boolean(user.notif_vibrate),
    send_sound: user.send_sound === undefined ? true : Boolean(user.send_sound),
    send_by_enter: user.send_by_enter === undefined ? true : Boolean(user.send_by_enter),
    stars_balance: Number(wallet.rows[0]?.balance || 0),
    last_login_at: user.last_login_at || null,
    created_at: user.created_at,
  };
}

export function createPostgresAuthRouter(pool: Pool) {
  const router = Router();

  router.post('/register', rateLimit('register', 15, 60_000), async (req: Request, res: Response) => {
    const phone = normalizeUzPhone(String(req.body?.phone || ''));
    const username = normalizeUsername(String(req.body?.username || ''));
    const fullName = String(req.body?.fullName || '').trim();
    const password = String(req.body?.password || '');
    const avatarUrl = String(req.body?.avatarUrl || '').trim();

    if (!phone) return res.status(400).json({ error: 'Enter a valid Uzbekistan phone number (+998XXXXXXXXX).' });
    if (!fullName || fullName.length < 2 || fullName.length > 64) {
      return res.status(400).json({ error: 'Full name must be between 2 and 64 characters.' });
    }
    if (!username) return res.status(400).json({ error: 'Username must be 3–24 characters (letters, numbers, underscore).' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    if (avatarUrl && !avatarUrl.startsWith('/api/media/') && !avatarUrl.startsWith('/src/assets/')) {
      return res.status(400).json({ error: 'Invalid avatar URL.' });
    }

    try {
      const result = await registerPostgresUser(pool, {
        phone, username, fullName, avatarUrl, passwordHash: hashPassword(password),
      });
      return res.status(201).json({
        status: result.status,
        message: result.status === 'pending'
          ? 'Registration submitted. An administrator must approve your account before you can sign in.'
          : 'Registration successful. You can now sign in.',
      });
    } catch (error: any) {
      if (error?.code === '23505') {
        const constraint = String(error.constraint || '');
        return res.status(409).json({
          error: constraint.includes('phone')
            ? 'An account with this phone number already exists.'
            : 'This username is already taken.',
        });
      }
      console.error('NEX PostgreSQL registration failed.');
      return res.status(503).json({ error: 'Registration service temporarily unavailable.' });
    }
  });

  router.post('/login', rateLimit('login', 20, 60_000), async (req: Request, res: Response) => {
    const identifier = String(req.body?.identifier || '').trim();
    const password = String(req.body?.password || '');
    if (!identifier || !password) {
      return res.status(400).json({ error: 'Phone number or username and password are required.' });
    }

    try {
      const user = await getPostgresUserForLogin(
        pool,
        identifier,
        normalizeUzPhone(identifier),
        normalizeUsername(identifier),
      );
      if (!user) return res.status(401).json({ error: 'Invalid credentials.' });

      let valid = false;
      if (user.phone === SUPER_ADMIN_PHONE && process.env.NEX_ADMIN_PASSWORD) {
        valid = password === process.env.NEX_ADMIN_PASSWORD || verifyPostgresPassword(password, user.password_hash);
      } else {
        valid = verifyPostgresPassword(password, user.password_hash);
      }
      if (!valid && isDevAdminCodeEnabled() && user.phone === SUPER_ADMIN_PHONE && password === '8901') {
        valid = true;
      }
      if (!valid) return res.status(401).json({ error: 'Invalid credentials.' });

      if (user.status === 'suspended' && user.suspended_until) {
        const expiry = Date.parse(String(user.suspended_until));
        if (!Number.isNaN(expiry) && expiry <= Date.now()) {
          await pool.query(
            "UPDATE users SET status = 'approved', suspended_until = NULL, suspension_reason = '' WHERE id = $1",
            [user.id],
          );
          user.status = 'approved';
        }
      }
      if (user.status === 'pending') {
        return res.status(403).json({ error: 'Your registration is awaiting administrator approval.', accountStatus: 'pending' });
      }
      if (user.status === 'rejected') {
        return res.status(403).json({ error: 'Your registration request was declined by an administrator.', accountStatus: 'rejected' });
      }
      if (user.status === 'suspended' || user.status === 'banned') {
        const detail = user.suspension_reason ? ` Reason: ${user.suspension_reason}.` : '';
        return res.status(403).json({ error: `This account is currently ${user.status}.${detail}`, accountStatus: user.status });
      }

      const refreshedUser = await markPostgresUserLogin(pool, Number(user.id)) || user;
      const cookies = parseCookies(req.headers.cookie);
      const bearer = req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice(7).trim()
        : '';
      const existingVaultId = await resolvePostgresVaultId(
        pool,
        cookies[VAULT_COOKIE_NAME],
        bearer ? hashToken(bearer) : undefined,
      );
      const token = generateSessionToken();
      const ua = String(req.headers['user-agent'] || '').slice(0, 240);
      const ip = String(req.ip || req.socket.remoteAddress || '').slice(0, 80);
      const session = await createPostgresSessionAndAttachVault(pool, {
        userId: Number(user.id),
        tokenHash: hashToken(token),
        deviceName: getDeviceName(ua),
        userAgent: ua,
        ipAddress: ip,
        existingVaultId,
      });
      setVaultCookie(req as any, res as any, session.vaultId);
      return res.json({
        token,
        user: await formatPostgresSelfUser(pool, refreshedUser),
        accounts: await getPostgresVaultAccounts(pool, session.vaultId),
      });
    } catch {
      console.error('NEX PostgreSQL login failed.');
      return res.status(503).json({ error: 'Login service temporarily unavailable.' });
    }
  });

  router.get('/me', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization;
      const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const cookies = parseCookies(req.headers.cookie);
      const vaultId = await resolvePostgresVaultId(
        pool,
        cookies[VAULT_COOKIE_NAME],
        bearer ? hashToken(bearer) : undefined,
      );
      const resolved = await resolvePostgresSession(pool, {
        bearerTokenHash: bearer ? hashToken(bearer) : undefined,
        vaultId,
      });
      const accounts = await getPostgresVaultAccounts(pool, vaultId);
      if (!resolved) return res.json({ user: null, accounts });
      if (resolved.vaultId) setVaultCookie(req as any, res as any, resolved.vaultId);
      return res.json({ user: await formatPostgresSelfUser(pool, resolved.user), accounts });
    } catch {
      console.error('NEX PostgreSQL /me lookup failed.');
      return res.status(503).json({ error: 'Authentication service temporarily unavailable.' });
    }
  });

  return router;
}
