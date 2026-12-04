/**
 * Isolated PostgreSQL implementation of NEX profile and contact endpoints.
 * Not mounted until the full backend migration is verified.
 */
import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import { createPostgresRequireAuth } from '../postgres-security.ts';
import { normalizeUsername } from '../auth-shared.ts';
import { withPostgresTransaction } from '../postgres.ts';

function publicPostgresUser(user: any, viewerId: number, isContact = false) {
  const own = Number(user.id) === viewerId;
  const phoneVisible = own || user.privacy_phone === 'everyone' || (user.privacy_phone === 'contacts' && isContact);
  const photoVisible = own || user.privacy_photo === 'everyone' || (user.privacy_photo === 'contacts' && isContact);
  const lastSeenVisible = own || user.privacy_last_seen === 'everyone' || (user.privacy_last_seen === 'contacts' && isContact);
  const onlineVisible = own || user.privacy_online === 'everyone' || (user.privacy_online === 'contacts' && isContact);
  let music: any = null;
  try { const parsed = JSON.parse(user.profile_music_json || '{}'); if (parsed?.title) music = parsed; } catch { music = null; }
  return {
    id: Number(user.id), username: user.username, full_name: user.full_name, bio: user.bio || '',
    avatar_url: photoVisible ? user.avatar_url || '' : '', phone: phoneVisible ? user.phone : null,
    role: user.role, status: user.status, is_verified: Boolean(user.is_verified), is_premium: Boolean(user.is_premium),
    avatar_decoration: user.avatar_decoration || 'none', profile_theme: user.profile_theme || 'graphite',
    emoji_status: user.emoji_status || '', profile_color: user.profile_color || 'bronze',
    profile_music: music, last_seen_at: lastSeenVisible ? user.last_seen_at : null, can_see_online: onlineVisible,
  };
}

async function formatPostgresSelfUser(pool: Pool, user: any) {
  const wallet = await pool.query('SELECT balance FROM stars_wallets WHERE user_id = $1 LIMIT 1', [user.id]);
  const pub = publicPostgresUser(user, Number(user.id), true);
  return {
    ...pub, phone: user.phone, premium_expires_at: user.premium_expires_at || null,
    privacy_online: user.privacy_online, privacy_last_seen: user.privacy_last_seen,
    privacy_phone: user.privacy_phone, privacy_photo: user.privacy_photo,
    language: user.language || 'en', theme_mode: user.theme_mode || 'dark',
    accent_color: user.accent_color || 'blue', chat_wallpaper: user.chat_wallpaper || 'graphite_waves',
    bubble_style: user.bubble_style || 'rounded', animations_enabled: Boolean(user.animations_enabled),
    notif_private: Boolean(user.notif_private), notif_group: Boolean(user.notif_group),
    notif_channel: Boolean(user.notif_channel), notif_story: Boolean(user.notif_story),
    notif_sound: Boolean(user.notif_sound), notif_vibrate: Boolean(user.notif_vibrate),
    send_sound: user.send_sound === undefined ? true : Boolean(user.send_sound),
    send_by_enter: user.send_by_enter === undefined ? true : Boolean(user.send_by_enter),
    stars_balance: Number(wallet.rows[0]?.balance || 0), last_login_at: user.last_login_at || null,
    created_at: user.created_at,
  };
}

export function createPostgresSocialRouter(pool: Pool) {
  const router = Router();
  router.use(createPostgresRequireAuth(pool));

  router.patch('/me', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const body = req.body || {};
    const updates: string[] = [];
    const values: any[] = [];
    const add = (column: string, value: any) => { values.push(value); updates.push(`${column} = $${values.length}`); };

    if (typeof body.full_name === 'string') {
      const clean = body.full_name.trim();
      if (clean.length < 2 || clean.length > 64) return res.status(400).json({ error: 'Full name must be 2–64 characters.' });
      add('full_name', clean);
    }
    if (typeof body.username === 'string') {
      const username = normalizeUsername(body.username);
      if (!username) return res.status(400).json({ error: 'Invalid username format.' });
      const taken = await pool.query('SELECT id FROM users WHERE username = $1 AND id <> $2 LIMIT 1', [username, userId]);
      if (taken.rows[0]) return res.status(409).json({ error: 'Username is already taken.' });
      add('username', username);
    }
    if (typeof body.bio === 'string') add('bio', body.bio.trim().slice(0, 200));
    if (typeof body.avatar_url === 'string') {
      const url = body.avatar_url.trim();
      if (url && !url.startsWith('/api/media/') && !url.startsWith('/src/assets/')) return res.status(400).json({ error: 'Invalid avatar path.' });
      add('avatar_url', url);
    }
    for (const field of ['privacy_online', 'privacy_last_seen', 'privacy_phone', 'privacy_photo']) {
      if (typeof body[field] === 'string') {
        if (!['everyone', 'contacts', 'nobody'].includes(body[field])) return res.status(400).json({ error: `Invalid ${field} value.` });
        add(field, body[field]);
      }
    }
    if (typeof body.language === 'string' && ['en', 'ru', 'uz'].includes(body.language)) add('language', body.language);
    if (typeof body.theme_mode === 'string' && ['dark', 'light'].includes(body.theme_mode)) add('theme_mode', body.theme_mode);
    if (typeof body.accent_color === 'string' && ['blue', 'violet', 'cyan', 'emerald', 'amber', 'rose'].includes(body.accent_color)) add('accent_color', body.accent_color);
    if (typeof body.chat_wallpaper === 'string') add('chat_wallpaper', body.chat_wallpaper.slice(0, 180));
    if (typeof body.bubble_style === 'string' && ['rounded', 'sharp', 'minimal', 'glass'].includes(body.bubble_style)) add('bubble_style', body.bubble_style);
    if (typeof body.emoji_status === 'string') add('emoji_status', body.emoji_status.trim().slice(0, 16));
    if (typeof body.profile_color === 'string' && ['bronze', 'blue', 'violet', 'green', 'rose', 'graphite'].includes(body.profile_color)) add('profile_color', body.profile_color);
    if (body.profile_music === null) add('profile_music_json', '{}');
    else if (body.profile_music && typeof body.profile_music === 'object') {
      const pm = body.profile_music;
      const title = String(pm.title || '').trim().slice(0, 120);
      const artist = String(pm.artist || '').trim().slice(0, 120);
      if (!title) return res.status(400).json({ error: 'Track title is required for profile music.' });
      const safeUrl = (raw: unknown) => {
        const value = String(raw || '').trim();
        if (!value) return '';
        if (value.startsWith('/api/media/') || value.startsWith('/src/assets/')) return value.slice(0, 300);
        try { if (new URL(value).protocol === 'https:') return value.slice(0, 300); } catch {}
        return '';
      };
      add('profile_music_json', JSON.stringify({
        id: String(pm.id || `track-${Date.now()}`).slice(0, 80), title,
        artist: artist || 'Unknown Artist', coverUrl: safeUrl(pm.coverUrl), audioUrl: safeUrl(pm.audioUrl),
        preset: typeof pm.preset === 'string' ? pm.preset.slice(0, 32) : 'obsidian',
        durationSec: Number.isFinite(Number(pm.durationSec)) ? Math.max(5, Math.min(3600, Math.round(Number(pm.durationSec)))) : 45,
        source: ['builtin', 'licensed_api', 'uploaded'].includes(pm.source) ? pm.source : 'builtin',
      }));
    }
    if (typeof body.avatar_decoration === 'string') {
      if (body.avatar_decoration === 'none') add('avatar_decoration', 'none');
      else {
        const owned = await pool.query(
          `SELECT s.slug FROM store_items s JOIN user_purchases up ON up.item_id = s.id
           WHERE up.user_id = $1 AND s.category = 'avatar_decoration'`,
          [userId],
        );
        const premium = Boolean((req as any).authUser.is_premium);
        const canUse = owned.rows.some(row => row.slug === body.avatar_decoration) ||
          (premium && ['violet-orbit', 'cyan-pulse', 'titanium-halo'].includes(body.avatar_decoration));
        if (!canUse) return res.status(403).json({ error: 'Purchase this avatar decoration in the NEX Store first.' });
        add('avatar_decoration', body.avatar_decoration);
      }
    }
    if (typeof body.profile_theme === 'string') add('profile_theme', body.profile_theme.slice(0, 40));
    for (const field of ['animations_enabled', 'notif_private', 'notif_group', 'notif_channel', 'notif_story', 'notif_sound', 'notif_vibrate', 'send_sound', 'send_by_enter']) {
      if (typeof body[field] === 'boolean') add(field, body[field] ? 1 : 0);
    }
    try {
      if (updates.length) {
        values.push(userId);
        await pool.query(`UPDATE users SET ${updates.join(', ')}, updated_at = NOW()::text WHERE id = $${values.length}`, values);
      }
      const updated = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [userId]);
      return res.json({ user: await formatPostgresSelfUser(pool, updated.rows[0]) });
    } catch {
      console.error('NEX PostgreSQL profile update failed.');
      return res.status(503).json({ error: 'Profile could not be updated.' });
    }
  });

  router.get('/contacts', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    try {
      const [contacts, incoming, outgoing] = await Promise.all([
        pool.query(
          `SELECT ct.is_favorite, ct.nickname, ct.created_at AS added_at, u.*
           FROM contacts ct JOIN users u ON u.id = ct.contact_id
           WHERE ct.user_id = $1 AND u.status = 'approved'
           ORDER BY ct.is_favorite DESC, u.full_name ASC`,
          [userId],
        ),
        pool.query(
          `SELECT cr.id, cr.from_user_id, cr.created_at, u.full_name, u.username, u.avatar_url, u.is_verified, u.is_premium
           FROM contact_requests cr JOIN users u ON u.id = cr.from_user_id
           WHERE cr.to_user_id = $1 AND cr.status = 'pending' ORDER BY cr.created_at DESC`,
          [userId],
        ),
        pool.query(
          `SELECT cr.id, cr.to_user_id, cr.created_at, u.full_name, u.username, u.avatar_url
           FROM contact_requests cr JOIN users u ON u.id = cr.to_user_id
           WHERE cr.from_user_id = $1 AND cr.status = 'pending' ORDER BY cr.created_at DESC`,
          [userId],
        ),
      ]);
      return res.json({
        contacts: contacts.rows.map(row => ({
          ...publicPostgresUser(row, userId, true), is_favorite: Boolean(row.is_favorite),
          nickname: row.nickname || '', online: false,
        })),
        incomingRequests: incoming.rows.map(row => ({ ...row, id: Number(row.id), from_user_id: Number(row.from_user_id), is_verified: Boolean(row.is_verified), is_premium: Boolean(row.is_premium) })),
        outgoingRequests: outgoing.rows.map(row => ({ ...row, id: Number(row.id), to_user_id: Number(row.to_user_id) })),
      });
    } catch { return res.status(503).json({ error: 'Contacts are temporarily unavailable.' }); }
  });

  router.post('/contacts/request', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const targetId = Number(req.body?.userId);
    if (!Number.isSafeInteger(targetId) || targetId < 1 || targetId === userId) return res.status(400).json({ error: 'Invalid contact user.' });
    try {
      const target = await pool.query("SELECT id, status FROM users WHERE id = $1 LIMIT 1", [targetId]);
      if (!target.rows[0] || target.rows[0].status !== 'approved') return res.status(404).json({ error: 'User not found.' });
      const blocked = await pool.query(
        'SELECT 1 FROM blocked_users WHERE (user_id = $1 AND blocked_id = $2) OR (user_id = $2 AND blocked_id = $1) LIMIT 1',
        [userId, targetId],
      );
      if (blocked.rows[0]) return res.status(403).json({ error: 'Cannot send contact request due to block settings.' });
      const already = await pool.query('SELECT 1 FROM contacts WHERE user_id = $1 AND contact_id = $2', [userId, targetId]);
      if (already.rows[0]) return res.status(409).json({ error: 'Already in your contacts.' });
      const reverse = await pool.query(
        "SELECT id FROM contact_requests WHERE from_user_id = $1 AND to_user_id = $2 AND status = 'pending' LIMIT 1",
        [targetId, userId],
      );
      if (reverse.rows[0]) {
        await withPostgresTransaction(pool, async client => {
          await client.query("UPDATE contact_requests SET status = 'accepted', updated_at = NOW()::text WHERE id = $1", [reverse.rows[0].id]);
          await client.query('INSERT INTO contacts (user_id, contact_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [userId, targetId]);
          await client.query('INSERT INTO contacts (user_id, contact_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [targetId, userId]);
        });
        return res.json({ status: 'accepted' });
      }
      await pool.query(
        `INSERT INTO contact_requests (from_user_id, to_user_id, status) VALUES ($1, $2, 'pending')
         ON CONFLICT (from_user_id, to_user_id) DO UPDATE SET status = 'pending', updated_at = NOW()::text`,
        [userId, targetId],
      );
      return res.json({ status: 'pending' });
    } catch { return res.status(503).json({ error: 'Contact request could not be sent.' }); }
  });

  router.post('/contacts/respond', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const requestId = Number(req.body?.requestId);
    const action = String(req.body?.action || '');
    if (!Number.isSafeInteger(requestId) || !['accept', 'reject'].includes(action)) return res.status(400).json({ error: 'Invalid request response.' });
    try {
      const found = await pool.query("SELECT * FROM contact_requests WHERE id = $1 AND to_user_id = $2 AND status = 'pending' LIMIT 1", [requestId, userId]);
      if (!found.rows[0]) return res.status(404).json({ error: 'Contact request not found.' });
      const row = found.rows[0];
      await withPostgresTransaction(pool, async client => {
        await client.query('UPDATE contact_requests SET status = $1, updated_at = NOW()::text WHERE id = $2', [action === 'accept' ? 'accepted' : 'rejected', requestId]);
        if (action === 'accept') {
          await client.query('INSERT INTO contacts (user_id, contact_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [userId, row.from_user_id]);
          await client.query('INSERT INTO contacts (user_id, contact_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [row.from_user_id, userId]);
        }
      });
      return res.json({ success: true, status: action === 'accept' ? 'accepted' : 'rejected' });
    } catch { return res.status(503).json({ error: 'Contact request could not be processed.' }); }
  });

  router.patch('/contacts/:id/favorite', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const contactId = Number(req.params.id);
    const result = await pool.query('UPDATE contacts SET is_favorite = $1 WHERE user_id = $2 AND contact_id = $3', [req.body?.isFavorite ? 1 : 0, userId, contactId]);
    if (!result.rowCount) return res.status(404).json({ error: 'Contact not found.' });
    return res.json({ success: true });
  });

  router.delete('/contacts/:id', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const contactId = Number(req.params.id);
    await pool.query('DELETE FROM contacts WHERE user_id = $1 AND contact_id = $2', [userId, contactId]);
    return res.json({ success: true });
  });

  router.get('/blocked-users', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const result = await pool.query(
      `SELECT u.id, u.full_name, u.username, u.avatar_url FROM blocked_users b
       JOIN users u ON u.id = b.blocked_id WHERE b.user_id = $1 ORDER BY u.full_name ASC`,
      [userId],
    );
    return res.json({ users: result.rows.map(row => ({ ...row, id: Number(row.id) })) });
  });

  router.post('/users/:id/block', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const targetId = Number(req.params.id);
    if (!Number.isSafeInteger(targetId) || targetId < 1 || targetId === userId) return res.status(400).json({ error: 'Invalid user.' });
    await pool.query('INSERT INTO blocked_users (user_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [userId, targetId]);
    return res.json({ success: true, blocked: true });
  });

  router.delete('/users/:id/block', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const targetId = Number(req.params.id);
    await pool.query('DELETE FROM blocked_users WHERE user_id = $1 AND blocked_id = $2', [userId, targetId]);
    return res.json({ success: true, blocked: false });
  });

  return router;
}
