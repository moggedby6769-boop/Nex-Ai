/**
 * Isolated PostgreSQL implementation of the core auth endpoints.
 * Not mounted by server.ts until the full migration is verified.
 */
import { Router, type Request, type Response } from 'express';
import crypto from 'crypto';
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
  clearVaultCookie,
  verifyCsrfForCookieMutation,
  verifyAdminAccessCode,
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
  getPostgresSessionByToken,
  getPostgresActiveVaultSession,
  rotatePostgresSessionToken,
  revokePostgresSession,
  isPostgresAdminClaimNeeded,
} from '../postgres-auth.ts';
import { SUPER_ADMIN_PHONE } from '../auth-constants.ts';
import { hashPassword, verifyPassword as verifyPostgresPassword } from '../password.ts';
import { createPostgresRequireAuth } from '../postgres-security.ts';
import { withPostgresTransaction } from '../postgres.ts';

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
    // Registration intentionally does not accept avatar uploads; users can add a photo later in profile settings.
    const avatarUrl = '';

    if (!phone) return res.status(400).json({ error: 'Enter a valid Uzbekistan phone number (+998XXXXXXXXX).' });
    if (!fullName || fullName.length < 2 || fullName.length > 64) {
      return res.status(400).json({ error: 'Full name must be between 2 and 64 characters.' });
    }
    if (!username) return res.status(400).json({ error: 'Username must be 3–24 characters (letters, numbers, underscore).' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    try {
      const result = await registerPostgresUser(pool, {
        phone, username, fullName, avatarUrl, passwordHash: hashPassword(password),
      });
      return res.status(201).json({
        status: result.status,
        message: result.status === 'pending'
          ? 'Заявка отправлена. Если администратор не примет решение, аккаунт автоматически активируется через 45 секунд.'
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
    const phone = normalizeUzPhone(identifier);
    if (!phone || !password) {
      return res.status(400).json({ error: 'Enter your full Uzbekistan phone number (+998XXXXXXXXX) and password.' });
    }

    try {
      const user = await getPostgresUserForLogin(
        pool,
        phone,
        phone,
        null,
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
      if (!resolved) {
        // A deleted account is retained as a tombstone so an existing session
        // can distinguish administrative deletion from an expired login.
        const sessionRow = bearer
          ? await getPostgresSessionByToken(pool, hashToken(bearer))
          : vaultId
            ? await getPostgresActiveVaultSession(pool, vaultId)
            : null;
        if (sessionRow?.status === 'rejected' && sessionRow?.suspension_reason === 'deleted_by_admin') {
          clearVaultCookie(req as any, res as any);
          return res.json({ token: null, user: null, accounts: [], accountDeleted: true });
        }
        return res.json({ user: null, accounts });
      }
      if (resolved.vaultId) setVaultCookie(req as any, res as any, resolved.vaultId);
      return res.json({ user: await formatPostgresSelfUser(pool, resolved.user), accounts });
    } catch {
      console.error('NEX PostgreSQL /me lookup failed.');
      return res.status(503).json({ error: 'Authentication service temporarily unavailable.' });
    }
  });


  const requirePostgresAuth = createPostgresRequireAuth(pool);

  router.post('/admin-login', rateLimit('admin_login', 10, 60_000), async (req: Request, res: Response) => {
    const accessCode = String(req.body?.accessCode || '').trim();
    if (!accessCode) return res.status(400).json({ error: 'Administrator access code is required.' });
    if (!verifyAdminAccessCode(accessCode)) return res.status(401).json({ error: 'Invalid administrator access code.' });
    try {
      // A valid server-side admin code activates only the one fixed super-admin identity.
      const found = await getPostgresUserForLogin(pool, SUPER_ADMIN_PHONE, SUPER_ADMIN_PHONE, null);
      if (!found) return res.status(401).json({ error: 'The configured administrator account is missing. Contact the app owner to provision it.' });
      if (found.status !== 'approved') return res.status(403).json({ error: `Administrator account is currently ${found.status}.` });
      const promoted = await pool.query(
        "UPDATE users SET role = 'super_admin', updated_at = NOW()::text WHERE id = $1 AND phone = $2 RETURNING *",
        [found.id, SUPER_ADMIN_PHONE],
      );
      const user = promoted.rows[0];
      if (!user) return res.status(403).json({ error: 'Administrator identity verification failed.' });
      const refreshed = await markPostgresUserLogin(pool, Number(user.id)) || user;
      const cookies = parseCookies(req.headers.cookie);
      const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : '';
      const existingVaultId = await resolvePostgresVaultId(pool, cookies[VAULT_COOKIE_NAME], bearer ? hashToken(bearer) : undefined);
      const token = generateSessionToken();
      const ua = String(req.headers['user-agent'] || '').slice(0, 240);
      const ip = String(req.ip || req.socket.remoteAddress || '').slice(0, 80);
      const session = await createPostgresSessionAndAttachVault(pool, {
        userId: Number(user.id), tokenHash: hashToken(token), deviceName: getDeviceName(ua),
        userAgent: ua, ipAddress: ip, existingVaultId,
      });
      setVaultCookie(req, res, session.vaultId);
      return res.json({ token, user: await formatPostgresSelfUser(pool, refreshed), accounts: await getPostgresVaultAccounts(pool, session.vaultId) });
    } catch {
      console.error('NEX PostgreSQL admin login failed.');
      return res.status(503).json({ error: 'Administrator login service temporarily unavailable.' });
    }
  });

  router.post('/switch', async (req: Request, res: Response) => {
    if (!verifyCsrfForCookieMutation(req)) return res.status(403).json({ error: 'CSRF validation failed.' });
    const targetUserId = Number(req.body?.userId);
    if (!Number.isInteger(targetUserId)) return res.status(400).json({ error: 'Invalid account switch request.' });
    try {
      const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : '';
      const cookies = parseCookies(req.headers.cookie);
      const vaultId = await resolvePostgresVaultId(pool, cookies[VAULT_COOKIE_NAME], bearer ? hashToken(bearer) : undefined);
      if (!vaultId) return res.status(400).json({ error: 'No active device account vault found.' });
      const target = await pool.query(
        `SELECT da.session_id, u.* FROM device_accounts da
         JOIN sessions s ON s.id = da.session_id JOIN users u ON u.id = da.user_id
         WHERE da.vault_id = $1 AND da.user_id = $2 AND s.revoked_at IS NULL
           AND s.expires_at::timestamptz > NOW() AND u.status = 'approved' LIMIT 1`,
        [vaultId, targetUserId],
      );
      if (!target.rows[0]) return res.status(404).json({ error: 'Account session is not available on this device.' });
      await pool.query('UPDATE device_accounts SET is_active = 0 WHERE vault_id = $1', [vaultId]);
      await pool.query('UPDATE device_accounts SET is_active = 1 WHERE vault_id = $1 AND user_id = $2', [vaultId, targetUserId]);
      const token = generateSessionToken();
      const rotated = await rotatePostgresSessionToken(pool, Number(target.rows[0].session_id), hashToken(token));
      if (!rotated) return res.status(409).json({ error: 'Account session expired. Please sign in again.' });
      setVaultCookie(req, res, vaultId);
      return res.json({ token, user: await formatPostgresSelfUser(pool, target.rows[0]), accounts: await getPostgresVaultAccounts(pool, vaultId) });
    } catch {
      console.error('NEX PostgreSQL account switch failed.');
      return res.status(503).json({ error: 'Account switching is temporarily unavailable.' });
    }
  });

  router.post('/logout', requirePostgresAuth, async (req: Request, res: Response) => {
    const auth = req as any;
    try {
      const userId = Number(auth.authUser.id);
      const sessionId = Number(auth.authSessionId);
      const vaultId = auth.vaultId as string | undefined;
      await revokePostgresSession(pool, sessionId, userId);
      if (vaultId) {
        const remaining = await getPostgresVaultAccounts(pool, vaultId);
        if (remaining.length) {
          const nextId = Number(remaining[0].id);
          await pool.query('UPDATE device_accounts SET is_active = 0 WHERE vault_id = $1', [vaultId]);
          await pool.query('UPDATE device_accounts SET is_active = 1 WHERE vault_id = $1 AND user_id = $2', [vaultId, nextId]);
          const next = await pool.query('SELECT session_id FROM device_accounts WHERE vault_id = $1 AND user_id = $2', [vaultId, nextId]);
          const token = generateSessionToken();
          if (next.rows[0]) await rotatePostgresSessionToken(pool, Number(next.rows[0].session_id), hashToken(token));
          const user = await pool.query('SELECT * FROM users WHERE id = $1', [nextId]);
          setVaultCookie(req, res, vaultId);
          return res.json({ token: next.rows[0] ? token : null, user: user.rows[0] ? await formatPostgresSelfUser(pool, user.rows[0]) : null, accounts: await getPostgresVaultAccounts(pool, vaultId) });
        }
      }
      clearVaultCookie(req, res);
      return res.json({ token: null, user: null, accounts: [] });
    } catch {
      console.error('NEX PostgreSQL logout failed.');
      return res.status(503).json({ error: 'Logout service temporarily unavailable.' });
    }
  });

  router.get('/sessions', requirePostgresAuth, async (req: Request, res: Response) => {
    try {
      const auth = req as any;
      const result = await pool.query(
        `SELECT id, device_name, user_agent, ip_address, created_at, last_active_at, expires_at
         FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at::timestamptz > NOW()
         ORDER BY last_active_at DESC`,
        [auth.authUser.id],
      );
      return res.json({ sessions: result.rows.map(row => ({ ...row, is_current: Number(row.id) === Number(auth.authSessionId) })) });
    } catch {
      return res.status(503).json({ error: 'Session list temporarily unavailable.' });
    }
  });

  router.delete('/sessions/:id', requirePostgresAuth, async (req: Request, res: Response) => {
    const auth = req as any;
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId)) return res.status(400).json({ error: 'Invalid session ID.' });
    if (sessionId === Number(auth.authSessionId)) return res.status(400).json({ error: 'Use Log Out to end the current session.' });
    try {
      const revoked = await revokePostgresSession(pool, sessionId, Number(auth.authUser.id));
      if (!revoked) return res.status(404).json({ error: 'Session not found.' });
      return res.json({ success: true });
    } catch {
      return res.status(503).json({ error: 'Session revocation temporarily unavailable.' });
    }
  });

  router.post('/change-password', requirePostgresAuth, async (req: Request, res: Response) => {
    const auth = req as any;
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    try {
      const result = await pool.query('SELECT password_hash FROM users WHERE id = $1 LIMIT 1', [auth.authUser.id]);
      if (!result.rows[0] || !verifyPostgresPassword(currentPassword, result.rows[0].password_hash)) {
        return res.status(401).json({ error: 'Current password is incorrect.' });
      }
      await pool.query('UPDATE users SET password_hash = $1, updated_at = NOW()::text WHERE id = $2', [hashPassword(newPassword), auth.authUser.id]);
      return res.json({ success: true });
    } catch {
      return res.status(503).json({ error: 'Password service temporarily unavailable.' });
    }
  });


  router.get('/admin-bootstrap-status', async (_req: Request, res: Response) => {
    try {
      return res.json({
        needsClaim: await isPostgresAdminClaimNeeded(pool, SUPER_ADMIN_PHONE),
        superAdminPhone: SUPER_ADMIN_PHONE,
        devCodeEnabled: isDevAdminCodeEnabled(),
      });
    } catch {
      return res.status(503).json({ error: 'Administrator status is temporarily unavailable.' });
    }
  });

  router.post('/claim-super-admin', rateLimit('claim_admin', 10, 60_000), async (req: Request, res: Response) => {
    if (!(await isPostgresAdminClaimNeeded(pool, SUPER_ADMIN_PHONE))) {
      return res.status(403).json({ error: 'Super-administrator credentials are already configured.' });
    }
    const password = String(req.body?.password || '');
    if (password.length < 8) return res.status(400).json({ error: 'Administrator password must be at least 8 characters.' });
    try {
      const admin = await pool.query("SELECT * FROM users WHERE phone = $1 LIMIT 1", [SUPER_ADMIN_PHONE]);
      if (!admin.rows[0] || admin.rows[0].password_hash) {
        return res.status(403).json({ error: 'Super-administrator account has already been claimed.' });
      }
      const updated = await withPostgresTransaction(pool, async client => {
        const result = await client.query(
          "UPDATE users SET password_hash = $1, updated_at = NOW()::text WHERE id = $2 AND COALESCE(password_hash, '') = '' RETURNING *",
          [hashPassword(password), admin.rows[0].id],
        );
        if (!result.rows[0]) throw new Error('ADMIN_ALREADY_CLAIMED');
        const userId = Number(result.rows[0].id);
        await client.query('INSERT INTO stars_wallets (user_id, balance, total_earned, total_spent) VALUES ($1, 0, 0, 0) ON CONFLICT (user_id) DO NOTHING', [userId]);
        const saved = await client.query("SELECT id FROM chats WHERE type = 'saved' AND created_by = $1 LIMIT 1", [userId]);
        if (!saved.rows[0]) {
          const chat = await client.query("INSERT INTO chats (type, title, description, created_by) VALUES ('saved', 'Saved Messages', 'Personal cloud notes and saved media', $1) RETURNING id", [userId]);
          await client.query("INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete, can_ban, can_invite) VALUES ($1, $2, 'owner', 1, 1, 0, 0) ON CONFLICT (chat_id, user_id) DO NOTHING", [chat.rows[0].id, userId]);
        }
        return result.rows[0];
      });
      const ua = String(req.headers['user-agent'] || '').slice(0, 240);
      const ip = String(req.ip || req.socket.remoteAddress || '').slice(0, 80);
      const token = generateSessionToken();
      const cookies = parseCookies(req.headers.cookie);
      const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : '';
      const existingVaultId = await resolvePostgresVaultId(pool, cookies[VAULT_COOKIE_NAME], bearer ? hashToken(bearer) : undefined);
      const session = await createPostgresSessionAndAttachVault(pool, {
        userId: Number(updated.id), tokenHash: hashToken(token), deviceName: getDeviceName(ua),
        userAgent: ua, ipAddress: ip, existingVaultId,
      });
      setVaultCookie(req, res, session.vaultId);
      return res.json({ token, user: await formatPostgresSelfUser(pool, updated), accounts: await getPostgresVaultAccounts(pool, session.vaultId) });
    } catch (error: any) {
      if (error?.message === 'ADMIN_ALREADY_CLAIMED') return res.status(403).json({ error: 'Super-administrator account has already been claimed.' });
      console.error('NEX PostgreSQL administrator claim failed.');
      return res.status(503).json({ error: 'Administrator setup is temporarily unavailable.' });
    }
  });

  router.post('/remove-account', async (req: Request, res: Response) => {
    if (!verifyCsrfForCookieMutation(req)) return res.status(403).json({ error: 'CSRF validation failed.' });
    const targetUserId = Number(req.body?.userId);
    if (!Number.isInteger(targetUserId)) return res.status(400).json({ error: 'Invalid remove account request.' });
    try {
      const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : '';
      const cookies = parseCookies(req.headers.cookie);
      const vaultId = await resolvePostgresVaultId(pool, cookies[VAULT_COOKIE_NAME], bearer ? hashToken(bearer) : undefined);
      if (!vaultId) {
        if (bearer) {
          const session = await pool.query("SELECT id, user_id FROM sessions WHERE token_hash = $1 AND revoked_at IS NULL", [hashToken(bearer)]);
          if (session.rows[0] && Number(session.rows[0].user_id) === targetUserId) {
            await revokePostgresSession(pool, Number(session.rows[0].id));
            clearVaultCookie(req, res);
            return res.json({ token: null, user: null, accounts: [] });
          }
        }
        return res.status(400).json({ error: 'No active device account vault found.' });
      }
      const existing = await pool.query('SELECT session_id, is_active FROM device_accounts WHERE vault_id = $1 AND user_id = $2', [vaultId, targetUserId]);
      if (!existing.rows[0]) {
        const accounts = await getPostgresVaultAccounts(pool, vaultId);
        const active = accounts.find(account => account.is_active) || accounts[0];
        const user = active ? await pool.query('SELECT * FROM users WHERE id = $1', [active.id]) : null;
        return res.json({ user: user?.rows[0] ? await formatPostgresSelfUser(pool, user.rows[0]) : null, accounts });
      }
      const wasActive = Boolean(existing.rows[0].is_active);
      await revokePostgresSession(pool, Number(existing.rows[0].session_id));
      const remaining = await getPostgresVaultAccounts(pool, vaultId);
      let token: string | null = null;
      let activeUser: any = null;
      if (remaining.length) {
        const nextId = wasActive ? Number(remaining[0].id) : Number((remaining.find(account => account.is_active) || remaining[0]).id);
        await pool.query('UPDATE device_accounts SET is_active = 0 WHERE vault_id = $1', [vaultId]);
        await pool.query('UPDATE device_accounts SET is_active = 1 WHERE vault_id = $1 AND user_id = $2', [vaultId, nextId]);
        const next = await pool.query('SELECT session_id FROM device_accounts WHERE vault_id = $1 AND user_id = $2', [vaultId, nextId]);
        if (wasActive && next.rows[0]) {
          token = generateSessionToken();
          await rotatePostgresSessionToken(pool, Number(next.rows[0].session_id), hashToken(token));
        }
        const user = await pool.query('SELECT * FROM users WHERE id = $1', [nextId]);
        activeUser = user.rows[0] ? await formatPostgresSelfUser(pool, user.rows[0]) : null;
        setVaultCookie(req, res, vaultId);
      } else clearVaultCookie(req, res);
      return res.json({ ...(wasActive || !remaining.length ? { token } : {}), user: activeUser, accounts: await getPostgresVaultAccounts(pool, vaultId) });
    } catch {
      console.error('NEX PostgreSQL account removal failed.');
      return res.status(503).json({ error: 'Account removal is temporarily unavailable.' });
    }
  });

  router.post('/request-password-reset', rateLimit('pw_reset', 5, 60_000), async (req: Request, res: Response) => {
    const identifier = String(req.body?.identifier || '').trim();
    const reason = String(req.body?.reason || '').trim().slice(0, 300);
    const newPassword = String(req.body?.newPassword || '');
    if (!identifier) return res.status(400).json({ error: 'Phone number or username is required.' });
    if (newPassword.length < 6) return res.status(400).json({ error: 'Please choose a new password of at least 6 characters.' });
    try {
      const user = await getPostgresUserForLogin(pool, identifier, normalizeUzPhone(identifier), normalizeUsername(identifier));
      if (!user) return res.json({ success: true, message: 'If this account exists, a password recovery request has been queued for administrator review.' });
      const inserted = await pool.query(
        "INSERT INTO password_resets (user_id, status, reason, new_password_hash) VALUES ($1, 'pending', $2, $3) RETURNING id",
        [user.id, reason || 'User requested password reset', hashPassword(newPassword)],
      );
      const admins = await pool.query("SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND status = 'approved'");
      for (const admin of admins.rows) {
        await pool.query(
          "INSERT INTO notifications (user_id, type, title, body, data_json) VALUES ($1, 'security', 'Password Recovery Request', $2, $3)",
          [admin.id, `${user.full_name} (@${user.username}) requested a password reset.`, JSON.stringify({ resetId: Number(inserted.rows[0].id), userId: Number(user.id) })],
        );
      }
      return res.json({ success: true, message: 'Password recovery request submitted. Once an administrator approves it, you can sign in with your new password.' });
    } catch {
      console.error('NEX PostgreSQL password reset request failed.');
      return res.status(503).json({ error: 'Password recovery is temporarily unavailable.' });
    }
  });

  router.post('/email-verification/request', requirePostgresAuth, rateLimit('email_verify_request', 5, 60_000), async (req: Request, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return res.status(400).json({ error: 'Enter a valid email address.' });
    try {
      const auth = req as any;
      await pool.query(
        `INSERT INTO email_verifications (user_id, email, status, code_hash, code_expires_at, attempts, updated_at)
         VALUES ($1, $2, 'pending', '', NULL, 0, NOW()::text)
         ON CONFLICT (user_id) DO UPDATE SET email = EXCLUDED.email, status = 'pending', code_hash = '', code_expires_at = NULL, attempts = 0, updated_at = NOW()::text`,
        [auth.authUser.id, email],
      );
      return res.json({ success: true, status: 'pending', message: 'Email request sent to administrators.' });
    } catch {
      return res.status(503).json({ error: 'Email verification is temporarily unavailable.' });
    }
  });

  router.post('/email-verification/confirm', requirePostgresAuth, rateLimit('email_verify_confirm', 8, 60_000), async (req: Request, res: Response) => {
    const code = String(req.body?.code || '').trim();
    if (!/^\d{6}$/.test(code)) return res.status(400).json({ error: 'Enter the 6-digit code.' });
    try {
      const auth = req as any;
      const result = await pool.query('SELECT * FROM email_verifications WHERE user_id = $1 LIMIT 1', [auth.authUser.id]);
      const row = result.rows[0];
      if (!row || row.status !== 'code_sent' || !row.code_hash || !row.code_expires_at) return res.status(400).json({ error: 'There is no active email verification code.' });
      if (Date.parse(String(row.code_expires_at).endsWith('Z') ? String(row.code_expires_at) : `${row.code_expires_at}Z`) < Date.now()) {
        await pool.query("UPDATE email_verifications SET code_hash = '', status = 'pending', updated_at = NOW()::text WHERE user_id = $1", [auth.authUser.id]);
        return res.status(400).json({ error: 'Code expired. Ask an administrator to send a new one.' });
      }
      if (Number(row.attempts) >= 8) return res.status(429).json({ error: 'Too many attempts. Ask an administrator for a new code.' });
      const actual = crypto.createHash('sha256').update(code).digest();
      const expected = Buffer.from(String(row.code_hash), 'hex');
      const matches = expected.length === actual.length && crypto.timingSafeEqual(actual, expected);
      if (!matches) {
        await pool.query('UPDATE email_verifications SET attempts = attempts + 1, updated_at = NOW()::text WHERE user_id = $1', [auth.authUser.id]);
        return res.status(400).json({ error: 'Incorrect code.' });
      }
      await pool.query("UPDATE email_verifications SET status = 'verified', code_hash = '', code_expires_at = NULL, updated_at = NOW()::text WHERE user_id = $1", [auth.authUser.id]);
      return res.json({ success: true, status: 'verified', email: row.email });
    } catch {
      return res.status(503).json({ error: 'Email verification is temporarily unavailable.' });
    }
  });

  router.get('/email-verification/status', requirePostgresAuth, async (req: Request, res: Response) => {
    try {
      const auth = req as any;
      const result = await pool.query('SELECT email, status FROM email_verifications WHERE user_id = $1 LIMIT 1', [auth.authUser.id]);
      return res.json({ email: result.rows[0]?.email || '', status: result.rows[0]?.status || 'none' });
    } catch {
      return res.status(503).json({ error: 'Email verification status is temporarily unavailable.' });
    }
  });

  return router;
}
