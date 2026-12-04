import { Router } from 'express';
import crypto from 'crypto';
import {
  db,
  getPlatformSettings,
  hashPassword,
  verifyPassword,
  ensureUserBootstrap,
  SUPER_ADMIN_PHONE,
} from '../db.ts';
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
  isDevAdminCodeEnabled,
  isAdminClaimNeeded,
  verifyAdminAccessCode,
  requireAuth,
  verifyCsrfForCookieMutation,
  logAdminAudit,
  createNotification,
  type AuthenticatedRequest,
} from '../security.ts';
import { sendToUser } from '../realtime.ts';

export const authRouter = Router();

function getDeviceName(ua: string): string {
  if (/iphone/i.test(ua)) return 'iPhone Safari';
  if (/ipad/i.test(ua)) return 'iPad';
  if (/android/i.test(ua)) return 'Android Browser';
  if (/macintosh|mac os/i.test(ua)) return 'macOS Browser';
  if (/windows/i.test(ua)) return 'Windows Browser';
  if (/linux/i.test(ua)) return 'Linux Browser';
  return 'Web Client';
}

function formatSelfUser(u: any) {
  const wallet = db
    .prepare(`SELECT balance, total_earned, total_spent FROM stars_wallets WHERE user_id = ?`)
    .get(u.id) as { balance: number; total_earned: number; total_spent: number } | undefined;

  let profileMusic: any = null;
  try {
    const parsed = JSON.parse(u.profile_music_json || '{}');
    if (parsed && parsed.title) profileMusic = parsed;
  } catch {
    profileMusic = null;
  }

  return {
    id: u.id,
    phone: u.phone,
    username: u.username,
    full_name: u.full_name,
    bio: u.bio || '',
    avatar_url: u.avatar_url || '',
    role: u.role,
    status: u.status,
    is_verified: Boolean(u.is_verified),
    is_premium: Boolean(u.is_premium),
    premium_expires_at: u.premium_expires_at || null,
    avatar_decoration: u.avatar_decoration || 'none',
    profile_theme: u.profile_theme || 'graphite',
    emoji_status: u.emoji_status || '',
    profile_color: u.profile_color || 'bronze',
    profile_music: profileMusic,
    privacy_online: u.privacy_online,
    privacy_last_seen: u.privacy_last_seen,
    privacy_phone: u.privacy_phone,
    privacy_photo: u.privacy_photo,
    language: u.language || 'en',
    theme_mode: u.theme_mode || 'dark',
    accent_color: u.accent_color || 'blue',
    chat_wallpaper: u.chat_wallpaper || 'graphite_waves',
    bubble_style: u.bubble_style || 'rounded',
    animations_enabled: Boolean(u.animations_enabled),
    notif_private: Boolean(u.notif_private),
    notif_group: Boolean(u.notif_group),
    notif_channel: Boolean(u.notif_channel),
    notif_story: Boolean(u.notif_story),
    notif_sound: Boolean(u.notif_sound),
    notif_vibrate: Boolean(u.notif_vibrate),
    send_sound: u.send_sound === undefined ? true : Boolean(u.send_sound),
    send_by_enter: u.send_by_enter === undefined ? true : Boolean(u.send_by_enter),
    stars_balance: wallet?.balance ?? 0,
    last_login_at: u.last_login_at || null,
    created_at: u.created_at,
  };
}

function getVaultAccounts(vaultId?: string) {
  if (!vaultId) return [];
  const rows = db
    .prepare(
      `SELECT da.user_id, da.is_active, u.full_name, u.username, u.avatar_url, u.role, u.is_premium, u.is_verified,
              (SELECT COUNT(*) FROM notifications n WHERE n.user_id = u.id AND n.is_read = 0) as unread_notifications
       FROM device_accounts da
       JOIN sessions s ON s.id = da.session_id
       JOIN users u ON u.id = da.user_id
       WHERE da.vault_id = ? AND s.revoked_at IS NULL AND datetime(s.expires_at) > datetime('now') AND u.status = 'approved'
       ORDER BY da.added_at ASC`
    )
    .all(vaultId) as any[];
  return rows.map((r) => ({
    id: r.user_id,
    full_name: r.full_name,
    username: r.username,
    avatar_url: r.avatar_url || '',
    role: r.role,
    is_premium: Boolean(r.is_premium),
    is_verified: Boolean(r.is_verified),
    is_active: Boolean(r.is_active),
    unread_notifications: r.unread_notifications || 0,
  }));
}

function resolveVaultIdForRequest(req: any): string | undefined {
  const cookies = parseCookies(req.headers?.cookie);
  const cookieVault = cookies[VAULT_COOKIE_NAME];
  if (cookieVault && db.prepare(`SELECT 1 FROM device_vaults WHERE vault_id = ?`).get(cookieVault)) {
    return cookieVault;
  }
  const authHeader = req.headers?.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const raw = authHeader.slice(7).trim();
    if (raw) {
      const tokenHash = hashToken(raw);
      const row = db
        .prepare(
          `SELECT da.vault_id FROM sessions s
           JOIN device_accounts da ON da.session_id = s.id
           WHERE s.token_hash = ? AND s.revoked_at IS NULL AND datetime(s.expires_at) > datetime('now')
           LIMIT 1`
        )
        .get(tokenHash) as { vault_id: string } | undefined;
      if (row?.vault_id) return row.vault_id;
    }
  }
  return undefined;
}

function rotateSessionToken(sessionId: number): string {
  const newToken = generateSessionToken();
  const newHash = hashToken(newToken);
  db.prepare(`UPDATE sessions SET token_hash = ?, last_active_at = datetime('now') WHERE id = ?`).run(newHash, sessionId);
  return newToken;
}

function createSessionAndAttachVault(
  req: any,
  res: any,
  userId: number
): { token: string; sessionId: number; vaultId: string } {
  const existingVaultId = resolveVaultIdForRequest(req);
  const token = generateSessionToken();
  const tokenHash = hashToken(token);
  const ua = String(req.headers['user-agent'] || '').slice(0, 240);
  const ip = String(req.ip || req.socket.remoteAddress || '').slice(0, 80);
  const deviceName = getDeviceName(ua);

  const info = db
    .prepare(
      `INSERT INTO sessions (user_id, token_hash, device_name, user_agent, ip_address, expires_at)
       VALUES (?, ?, ?, ?, ?, datetime('now', '+30 days'))`
    )
    .run(userId, tokenHash, deviceName, ua, ip);
  const sessionId = Number(info.lastInsertRowid);

  let vaultId = existingVaultId;
  if (!vaultId || !db.prepare(`SELECT 1 FROM device_vaults WHERE vault_id = ?`).get(vaultId)) {
    vaultId = crypto.randomBytes(24).toString('hex');
    db.prepare(`INSERT INTO device_vaults (vault_id) VALUES (?)`).run(vaultId);
  }

  db.prepare(`UPDATE device_accounts SET is_active = 0 WHERE vault_id = ?`).run(vaultId);
  db.prepare(
    `INSERT INTO device_accounts (vault_id, session_id, user_id, is_active)
     VALUES (?, ?, ?, 1)
     ON CONFLICT(vault_id, user_id) DO UPDATE SET session_id = excluded.session_id, is_active = 1`
  ).run(vaultId, sessionId, userId);

  setVaultCookie(req, res, vaultId);
  return { token, sessionId, vaultId };
}

authRouter.get('/admin-bootstrap-status', (_req, res) => {
  res.json({
    needsClaim: isAdminClaimNeeded(),
    superAdminPhone: SUPER_ADMIN_PHONE,
    devCodeEnabled: isDevAdminCodeEnabled(),
  });
});

authRouter.post('/claim-super-admin', rateLimit('claim_admin', 10, 60_000), (req, res) => {
  if (!isAdminClaimNeeded()) {
    return res.status(403).json({ error: 'Super-administrator credentials are already configured.' });
  }
  const password = String(req.body?.password || '');
  if (password.length < 8) {
    return res.status(400).json({ error: 'Administrator password must be at least 8 characters.' });
  }
  const admin = db.prepare(`SELECT * FROM users WHERE phone = ?`).get(SUPER_ADMIN_PHONE) as any;
  if (!admin || admin.password_hash) {
    return res.status(403).json({ error: 'Super-administrator account has already been claimed.' });
  }

  const hash = hashPassword(password);
  const result = db
    .prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ? AND password_hash = ''`)
    .run(hash, admin.id);

  if (result.changes === 0) {
    return res.status(403).json({ error: 'Super-administrator account has already been claimed.' });
  }

  ensureUserBootstrap(admin.id);
  const { token, vaultId } = createSessionAndAttachVault(req, res, admin.id);
  logAdminAudit(admin.id, 'super_admin_claimed', 'user', admin.id, { phone: SUPER_ADMIN_PHONE }, req.ip || '');

  const updated = db.prepare(`SELECT * FROM users WHERE id = ?`).get(admin.id);
  res.json({
    token,
    user: formatSelfUser(updated),
    accounts: getVaultAccounts(vaultId),
  });
});

authRouter.post('/register', rateLimit('register', 15, 60_000), (req, res) => {
  const phone = normalizeUzPhone(String(req.body?.phone || ''));
  const username = normalizeUsername(String(req.body?.username || ''));
  const fullName = String(req.body?.fullName || '').trim();
  const password = String(req.body?.password || '');
  const avatarUrl = String(req.body?.avatarUrl || '').trim();

  if (!phone) {
    return res.status(400).json({ error: 'Enter a valid Uzbekistan phone number (+998XXXXXXXXX).' });
  }
  if (!fullName || fullName.length < 2 || fullName.length > 64) {
    return res.status(400).json({ error: 'Full name must be between 2 and 64 characters.' });
  }
  if (!username) {
    return res.status(400).json({ error: 'Username must be 3–24 characters (letters, numbers, underscore).' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }
  if (avatarUrl && !avatarUrl.startsWith('/api/media/') && !avatarUrl.startsWith('/src/assets/')) {
    return res.status(400).json({ error: 'Invalid avatar URL.' });
  }

  const existingPhone = db.prepare(`SELECT id FROM users WHERE phone = ?`).get(phone);
  if (existingPhone) {
    return res.status(409).json({ error: 'An account with this phone number already exists.' });
  }
  const existingUsername = db.prepare(`SELECT id FROM users WHERE username = ?`).get(username);
  if (existingUsername) {
    return res.status(409).json({ error: 'This username is already taken.' });
  }

  const approvalRequired = getPlatformSettings().registration_approval_required !== false;
  const initialStatus = approvalRequired ? 'pending' : 'approved';
  const info = db
    .prepare(
      `INSERT INTO users (phone, username, full_name, avatar_url, password_hash, role, status)
       VALUES (?, ?, ?, ?, ?, 'user', ?)`
    )
    .run(phone, username, fullName, avatarUrl, hashPassword(password), initialStatus);

  const newUserId = Number(info.lastInsertRowid);
  ensureUserBootstrap(newUserId);

  // Notify approved administrators when manual approval is enabled.
  if (approvalRequired) {
    const admins = db
      .prepare(`SELECT id FROM users WHERE role IN ('admin', 'super_admin', 'moderator') AND status = 'approved'`)
      .all() as { id: number }[];

    for (const admin of admins) {
      const notif = createNotification(
        admin.id,
        'admin_approval',
        'New Registration Request',
        `${fullName} (@${username}, ${phone}) requested access to NEX.`,
        { userId: newUserId, username, phone }
      );
      sendToUser(admin.id, 'notification:new', notif);
    }
  }

  res.status(201).json({
    status: initialStatus,
    message: approvalRequired
      ? 'Registration submitted. An administrator must approve your account before you can sign in.'
      : 'Registration successful. You can now sign in.',
  });
});

authRouter.post('/login', rateLimit('login', 20, 60_000), (req, res) => {
  const identifierRaw = String(req.body?.identifier || '').trim();
  const password = String(req.body?.password || '');

  if (!identifierRaw || !password) {
    return res.status(400).json({ error: 'Phone number or username and password are required.' });
  }

  const normalizedPhone = normalizeUzPhone(identifierRaw);
  const normalizedUsername = normalizeUsername(identifierRaw);

  const user = db
    .prepare(
      `SELECT * FROM users WHERE phone = ? OR username = ?`
    )
    .get(normalizedPhone || identifierRaw, normalizedUsername || identifierRaw.toLowerCase()) as any;

  if (!user) {
    return res.status(401).json({ error: 'Invalid credentials.' });
  }

  // Verify password (including dev-only 8901 when explicitly enabled in non-production)
  let valid = false;
  if (user.phone === SUPER_ADMIN_PHONE && process.env.NEX_ADMIN_PASSWORD) {
    valid = password === process.env.NEX_ADMIN_PASSWORD || verifyPassword(password, user.password_hash);
  } else {
    valid = verifyPassword(password, user.password_hash);
  }

  if (!valid && isDevAdminCodeEnabled() && user.phone === SUPER_ADMIN_PHONE && password === '8901') {
    valid = true;
  }

  if (!valid) {
    return res.status(401).json({ error: 'Invalid credentials.' });
  }

  if (user.status === 'suspended' && user.suspended_until) {
    const until = Date.parse(user.suspended_until.endsWith('Z') ? user.suspended_until : `${user.suspended_until}Z`);
    if (!Number.isNaN(until) && until <= Date.now()) {
      db.prepare(`UPDATE users SET status = 'approved', suspended_until = NULL, suspension_reason = '' WHERE id = ?`).run(user.id);
      user.status = 'approved';
    }
  }

  if (user.status === 'pending') {
    return res.status(403).json({
      error: 'Your registration is awaiting administrator approval.',
      accountStatus: 'pending',
    });
  }
  if (user.status === 'rejected') {
    return res.status(403).json({
      error: 'Your registration request was declined by an administrator.',
      accountStatus: 'rejected',
    });
  }
  if (user.status === 'suspended' || user.status === 'banned') {
    const detail = user.suspension_reason ? ` Reason: ${user.suspension_reason}.` : '';
    return res.status(403).json({
      error: `This account is currently ${user.status}.${detail}`,
      accountStatus: user.status,
    });
  }

  db.prepare(`UPDATE users SET last_login_at = datetime('now'), last_seen_at = datetime('now') WHERE id = ?`).run(user.id);
  const refreshedUser = db.prepare(`SELECT * FROM users WHERE id = ?`).get(user.id) as any;

  ensureUserBootstrap(user.id);
  const { token, vaultId } = createSessionAndAttachVault(req, res, user.id);

  if (user.role === 'admin' || user.role === 'super_admin' || user.role === 'moderator') {
    logAdminAudit(user.id, 'admin_login', 'user', user.id, { role: user.role }, req.ip || '');
  }

  res.json({
    token,
    user: formatSelfUser(refreshedUser || user),
    accounts: getVaultAccounts(vaultId),
  });
});

// Dedicated Administrator Portal Authentication
authRouter.post('/admin-login', rateLimit('admin_login', 10, 60_000), (req, res) => {
  const accessCode = String(req.body?.accessCode || '').trim();
  const identifierRaw = String(req.body?.identifier || '').trim();

  if (!accessCode) {
    return res.status(400).json({ error: 'Administrator access code is required.' });
  }

  if (!verifyAdminAccessCode(accessCode)) {
    return res.status(401).json({ error: 'Invalid administrator access code.' });
  }

  let targetUser: any = null;
  if (identifierRaw) {
    const normalizedPhone = normalizeUzPhone(identifierRaw);
    const normalizedUsername = normalizeUsername(identifierRaw);
    targetUser = db
      .prepare(`SELECT * FROM users WHERE phone = ? OR username = ?`)
      .get(normalizedPhone || identifierRaw, normalizedUsername || identifierRaw.toLowerCase());
  } else {
    targetUser = db.prepare(`SELECT * FROM users WHERE phone = ?`).get(SUPER_ADMIN_PHONE);
  }

  if (!targetUser) {
    return res.status(401).json({ error: 'Administrator account not found.' });
  }

  // Strictly enforce verified administrator role; never elevate ordinary users
  if (targetUser.role !== 'moderator' && targetUser.role !== 'admin' && targetUser.role !== 'super_admin') {
    return res.status(403).json({
      error: 'Access denied. This account does not have authorized administrator privileges.',
    });
  }

  if (targetUser.status !== 'approved') {
    return res.status(403).json({
      error: `Administrator account is currently ${targetUser.status}.`,
    });
  }

  db.prepare(`UPDATE users SET last_login_at = datetime('now'), last_seen_at = datetime('now') WHERE id = ?`).run(targetUser.id);
  const refreshedAdmin = db.prepare(`SELECT * FROM users WHERE id = ?`).get(targetUser.id) as any;

  ensureUserBootstrap(targetUser.id);
  const { token, vaultId } = createSessionAndAttachVault(req, res, targetUser.id);
  logAdminAudit(
    targetUser.id,
    'admin_portal_login',
    'user',
    targetUser.id,
    { role: targetUser.role, via: 'admin_portal' },
    req.ip || ''
  );

  res.json({
    token,
    user: formatSelfUser(refreshedAdmin || targetUser),
    accounts: getVaultAccounts(vaultId),
  });
});

authRouter.get('/me', (req, res) => {
  const vaultId = resolveVaultIdForRequest(req);
  const accounts = getVaultAccounts(vaultId);

  // A deleted account is retained as a minimal tombstone so this endpoint can
  // distinguish deletion from an ordinary expired session and release its identifiers.
  let deletedAccount: any = null;
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const raw = authHeader.slice(7).trim();
    if (raw) {
      deletedAccount = db.prepare(
        `SELECT u.id, s.id AS session_id, da.vault_id
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN device_accounts da ON da.session_id = s.id
         WHERE s.token_hash = ? AND s.revoked_at IS NULL
           AND datetime(s.expires_at) > datetime('now')
           AND u.status = 'rejected' AND u.suspension_reason = 'deleted_by_admin'
         LIMIT 1`
      ).get(hashToken(raw));
    }
  }
  if (!deletedAccount && vaultId) {
    deletedAccount = db.prepare(
      `SELECT u.id, s.id AS session_id, da.vault_id
       FROM device_accounts da
       JOIN sessions s ON s.id = da.session_id
       JOIN users u ON u.id = da.user_id
       WHERE da.vault_id = ? AND da.is_active = 1
         AND s.revoked_at IS NULL AND datetime(s.expires_at) > datetime('now')
         AND u.status = 'rejected' AND u.suspension_reason = 'deleted_by_admin'
       LIMIT 1`
    ).get(vaultId);
  }

  if (deletedAccount) {
    const remaining = getVaultAccounts(vaultId || deletedAccount.vault_id);
    if (remaining.length > 0 && (vaultId || deletedAccount.vault_id)) {
      const activeVault = vaultId || deletedAccount.vault_id;
      const nextId = remaining[0].id;
      db.prepare(`UPDATE device_accounts SET is_active = 0 WHERE vault_id = ?`).run(activeVault);
      db.prepare(`UPDATE device_accounts SET is_active = 1 WHERE vault_id = ? AND user_id = ?`).run(activeVault, nextId);
      const next = db.prepare(`SELECT da.session_id, u.* FROM device_accounts da JOIN users u ON u.id = da.user_id WHERE da.vault_id = ? AND da.user_id = ?`).get(activeVault, nextId) as any;
      const nextToken = next?.session_id ? rotateSessionToken(next.session_id) : null;
      setVaultCookie(req, res, activeVault);
      return res.json({ token: nextToken, user: next ? formatSelfUser(next) : null, accounts: getVaultAccounts(activeVault), accountDeleted: false });
    }
    clearVaultCookie(req, res);
    return res.json({ user: null, accounts: [], accountDeleted: true });
  }

  // Check Bearer or active vault account
  let activeUser: any = null;
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const raw = authHeader.slice(7).trim();
    if (raw) {
      const tokenHash = hashToken(raw);
      activeUser = db
        .prepare(
          `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = ? AND s.revoked_at IS NULL AND datetime(s.expires_at) > datetime('now') AND u.status = 'approved'`
        )
        .get(tokenHash);
    }
  }
  if (!activeUser && vaultId) {
    activeUser = db
      .prepare(
        `SELECT u.* FROM device_accounts da
         JOIN sessions s ON s.id = da.session_id
         JOIN users u ON u.id = da.user_id
         WHERE da.vault_id = ? AND da.is_active = 1 AND s.revoked_at IS NULL AND datetime(s.expires_at) > datetime('now') AND u.status = 'approved'`
      )
      .get(vaultId);
  }

  if (!activeUser) {
    return res.json({ user: null, accounts });
  }

  if (activeUser.is_premium && activeUser.premium_expires_at) {
    const exp = Date.parse(activeUser.premium_expires_at);
    if (!Number.isNaN(exp) && exp < Date.now()) {
      db.prepare(`UPDATE users SET is_premium = 0 WHERE id = ?`).run(activeUser.id);
      activeUser.is_premium = 0;
    }
  }

  res.json({
    user: formatSelfUser(activeUser),
    accounts,
  });
});

authRouter.post('/switch', (req, res) => {
  if (!verifyCsrfForCookieMutation(req)) {
    return res.status(403).json({ error: 'CSRF validation failed.' });
  }
  const vaultId = resolveVaultIdForRequest(req);
  const targetUserId = Number(req.body?.userId);

  if (!vaultId || !Number.isInteger(targetUserId)) {
    return res.status(400).json({ error: 'Invalid account switch request.' });
  }

  const targetAccount = db
    .prepare(
      `SELECT da.session_id, u.*
       FROM device_accounts da
       JOIN sessions s ON s.id = da.session_id
       JOIN users u ON u.id = da.user_id
       WHERE da.vault_id = ? AND da.user_id = ? AND s.revoked_at IS NULL AND datetime(s.expires_at) > datetime('now') AND u.status = 'approved'`
    )
    .get(vaultId, targetUserId) as any;

  if (!targetAccount) {
    return res.status(404).json({ error: 'Account session is not available on this device.' });
  }

  db.prepare(`UPDATE device_accounts SET is_active = 0 WHERE vault_id = ?`).run(vaultId);
  db.prepare(`UPDATE device_accounts SET is_active = 1 WHERE vault_id = ? AND user_id = ?`).run(vaultId, targetUserId);

  const newToken = rotateSessionToken(targetAccount.session_id);
  setVaultCookie(req, res, vaultId);

  res.json({
    token: newToken,
    user: formatSelfUser(targetAccount),
    accounts: getVaultAccounts(vaultId),
  });
});

authRouter.post('/remove-account', (req, res) => {
  if (!verifyCsrfForCookieMutation(req)) {
    return res.status(403).json({ error: 'CSRF validation failed.' });
  }
  const vaultId = resolveVaultIdForRequest(req);
  const targetUserId = Number(req.body?.userId);

  if (!Number.isInteger(targetUserId)) {
    return res.status(400).json({ error: 'Invalid remove account request.' });
  }

  if (!vaultId) {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      const tokenHash = hashToken(authHeader.slice(7).trim());
      const sess = db
        .prepare(`SELECT id, user_id FROM sessions WHERE token_hash = ? AND revoked_at IS NULL`)
        .get(tokenHash) as { id: number; user_id: number } | undefined;
      if (sess && sess.user_id === targetUserId) {
        db.prepare(`UPDATE sessions SET revoked_at = datetime('now') WHERE id = ?`).run(sess.id);
        clearVaultCookie(req, res);
        return res.json({ token: null, user: null, accounts: [] });
      }
    }
    return res.status(400).json({ error: 'No active device account vault found.' });
  }

  const existing = db
    .prepare(`SELECT session_id, is_active FROM device_accounts WHERE vault_id = ? AND user_id = ?`)
    .get(vaultId, targetUserId) as { session_id: number; is_active: number } | undefined;

  if (!existing) {
    const accounts = getVaultAccounts(vaultId);
    const activeAcc = accounts.find((a) => a.is_active) || accounts[0];
    const activeRow = activeAcc ? db.prepare(`SELECT * FROM users WHERE id = ?`).get(activeAcc.id) : null;
    return res.json({
      token: undefined,
      user: activeRow ? formatSelfUser(activeRow) : null,
      accounts,
    });
  }

  db.prepare(`UPDATE sessions SET revoked_at = datetime('now') WHERE id = ?`).run(existing.session_id);
  db.prepare(`DELETE FROM device_accounts WHERE vault_id = ? AND user_id = ?`).run(vaultId, targetUserId);

  const remaining = getVaultAccounts(vaultId);
  let nextToken: string | null = null;
  let activeUserRow: any = null;

  if (remaining.length > 0) {
    const nextActiveId = existing.is_active
      ? remaining[0].id
      : remaining.find((a) => a.is_active)?.id || remaining[0].id;
    db.prepare(`UPDATE device_accounts SET is_active = 0 WHERE vault_id = ?`).run(vaultId);
    db.prepare(`UPDATE device_accounts SET is_active = 1 WHERE vault_id = ? AND user_id = ?`).run(vaultId, nextActiveId);
    const activeVaultRow = db
      .prepare(`SELECT session_id FROM device_accounts WHERE vault_id = ? AND user_id = ?`)
      .get(vaultId, nextActiveId) as { session_id: number } | undefined;
    if (activeVaultRow && existing.is_active) {
      nextToken = rotateSessionToken(activeVaultRow.session_id);
    }
    activeUserRow = db.prepare(`SELECT * FROM users WHERE id = ?`).get(nextActiveId);
    setVaultCookie(req, res, vaultId);
  } else {
    clearVaultCookie(req, res);
  }

  res.json({
    ...(existing.is_active || remaining.length === 0 ? { token: nextToken } : {}),
    user: activeUserRow ? formatSelfUser(activeUserRow) : null,
    accounts: getVaultAccounts(vaultId),
  });
});

authRouter.post('/logout', requireAuth, (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const sessionId = req.authSessionId!;
  const vaultId = req.vaultId || resolveVaultIdForRequest(req);

  db.prepare(`UPDATE sessions SET revoked_at = datetime('now') WHERE id = ?`).run(sessionId);

  if (vaultId) {
    db.prepare(`DELETE FROM device_accounts WHERE vault_id = ? AND user_id = ?`).run(vaultId, userId);
    const remaining = getVaultAccounts(vaultId);
    if (remaining.length > 0) {
      const nextId = remaining[0].id;
      db.prepare(`UPDATE device_accounts SET is_active = 1 WHERE vault_id = ? AND user_id = ?`).run(vaultId, nextId);
      const nextVaultRow = db
        .prepare(`SELECT session_id FROM device_accounts WHERE vault_id = ? AND user_id = ?`)
        .get(vaultId, nextId) as { session_id: number } | undefined;
      const nextToken = nextVaultRow ? rotateSessionToken(nextVaultRow.session_id) : null;
      const nextUser = db.prepare(`SELECT * FROM users WHERE id = ?`).get(nextId);
      setVaultCookie(req, res, vaultId);
      return res.json({
        token: nextToken,
        user: nextUser ? formatSelfUser(nextUser) : null,
        accounts: getVaultAccounts(vaultId),
      });
    }
    clearVaultCookie(req, res);
  }

  res.json({ token: null, user: null, accounts: [] });
});

authRouter.get('/sessions', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT id, device_name, user_agent, ip_address, created_at, last_active_at, expires_at
       FROM sessions
       WHERE user_id = ? AND revoked_at IS NULL AND datetime(expires_at) > datetime('now')
       ORDER BY last_active_at DESC`
    )
    .all(req.authUser!.id) as any[];

  res.json({
    sessions: rows.map((r) => ({
      ...r,
      is_current: r.id === req.authSessionId,
    })),
  });
});

authRouter.delete('/sessions/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const sessionId = Number(req.params.id);
  if (!Number.isInteger(sessionId)) {
    return res.status(400).json({ error: 'Invalid session ID.' });
  }
  if (sessionId === req.authSessionId) {
    return res.status(400).json({ error: 'Use Log Out to end the current session.' });
  }
  const info = db
    .prepare(`UPDATE sessions SET revoked_at = datetime('now') WHERE id = ? AND user_id = ?`)
    .run(sessionId, req.authUser!.id);
  if (info.changes === 0) {
    return res.status(404).json({ error: 'Session not found.' });
  }
  db.prepare(`DELETE FROM device_accounts WHERE session_id = ?`).run(sessionId);
  res.json({ success: true });
});

authRouter.post('/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  }
  const row = db.prepare(`SELECT password_hash FROM users WHERE id = ?`).get(req.authUser!.id) as { password_hash: string };
  if (!verifyPassword(currentPassword, row.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
    hashPassword(newPassword),
    req.authUser!.id
  );
  res.json({ success: true });
});

authRouter.post('/request-password-reset', rateLimit('pw_reset', 5, 60_000), (req, res) => {
  const identifier = String(req.body?.identifier || '').trim();
  const reason = String(req.body?.reason || '').trim().slice(0, 300);
  const newPassword = String(req.body?.newPassword || '');
  if (!identifier) {
    return res.status(400).json({ error: 'Phone number or username is required.' });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'Please choose a new password of at least 6 characters.' });
  }
  const phone = normalizeUzPhone(identifier);
  const username = normalizeUsername(identifier);
  const user = db
    .prepare(`SELECT id, full_name, username, phone FROM users WHERE phone = ? OR username = ?`)
    .get(phone || identifier, username || identifier.toLowerCase()) as any;
  if (!user) {
    // Do not enumerate users blatantly; return generic confirmation
    return res.json({
      success: true,
      message: 'If this account exists, a password recovery request has been queued for administrator review.',
    });
  }

  const info = db
    .prepare(`INSERT INTO password_resets (user_id, status, reason, new_password_hash) VALUES (?, 'pending', ?, ?)`)
    .run(user.id, reason || 'User requested password reset', hashPassword(newPassword));

  const admins = db
    .prepare(`SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND status = 'approved'`)
    .all() as { id: number }[];
  for (const a of admins) {
    const notif = createNotification(
      a.id,
      'security',
      'Password Recovery Request',
      `${user.full_name} (@${user.username}) requested a password reset.`,
      { resetId: Number(info.lastInsertRowid), userId: user.id }
    );
    sendToUser(a.id, 'notification:new', notif);
  }

  res.json({
    success: true,
    message: 'Password recovery request submitted. Once an administrator approves it, you can sign in with your new password.',
  });
});


authRouter.post('/email-verification/request', requireAuth, rateLimit('email_verify_request', 5, 60_000), (req: AuthenticatedRequest, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }
  db.prepare(`INSERT INTO email_verifications (user_id, email, status, code_hash, code_expires_at, attempts, updated_at)
    VALUES (?, ?, 'pending', '', NULL, 0, datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, status = 'pending', code_hash = '', code_expires_at = NULL, attempts = 0, updated_at = datetime('now')`
  ).run(req.authUser!.id, email);
  res.json({ success: true, status: 'pending', message: 'Email request sent to administrators.' });
});

authRouter.post('/email-verification/confirm', requireAuth, rateLimit('email_verify_confirm', 8, 60_000), (req: AuthenticatedRequest, res) => {
  const code = String(req.body?.code || '').trim();
  if (!/^\d{6}$/.test(code)) return res.status(400).json({ error: 'Enter the 6-digit code.' });
  const row = db.prepare(`SELECT * FROM email_verifications WHERE user_id = ?`).get(req.authUser!.id) as any;
  if (!row || row.status !== 'code_sent' || !row.code_hash || !row.code_expires_at) {
    return res.status(400).json({ error: 'There is no active email verification code.' });
  }
  if (Date.parse(row.code_expires_at + 'Z') < Date.now()) {
    db.prepare(`UPDATE email_verifications SET code_hash = '', status = 'pending', updated_at = datetime('now') WHERE user_id = ?`).run(req.authUser!.id);
    return res.status(400).json({ error: 'Code expired. Ask an administrator to send a new one.' });
  }
  if (row.attempts >= 8) return res.status(429).json({ error: 'Too many attempts. Ask an administrator for a new code.' });
  const actual = crypto.createHash('sha256').update(code).digest();
  const expected = Buffer.from(row.code_hash, 'hex');
  const matches = expected.length === actual.length && crypto.timingSafeEqual(actual, expected);
  if (!matches) {
    db.prepare(`UPDATE email_verifications SET attempts = attempts + 1, updated_at = datetime('now') WHERE user_id = ?`).run(req.authUser!.id);
    return res.status(400).json({ error: 'Incorrect code.' });
  }
  db.prepare(`UPDATE email_verifications SET status = 'verified', code_hash = '', code_expires_at = NULL, updated_at = datetime('now') WHERE user_id = ?`).run(req.authUser!.id);
  res.json({ success: true, status: 'verified', email: row.email });
});

authRouter.get('/email-verification/status', requireAuth, (req: AuthenticatedRequest, res) => {
  const row = db.prepare(`SELECT email, status FROM email_verifications WHERE user_id = ?`).get(req.authUser!.id) as any;
  res.json({ email: row?.email || '', status: row?.status || 'none' });
});
