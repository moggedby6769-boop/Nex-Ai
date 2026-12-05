import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { db, UPLOADS_DIR, getPlatformSettings } from '../db.ts';
import {
  requireAuth,
  sanitizeUserPublic,
  normalizeUzPhone,
  normalizeUsername,
  createNotification,
  type AuthenticatedRequest,
} from '../security.ts';
import { isUserOnline, sendToUser } from '../realtime.ts';

export const socialRouter = Router();

socialRouter.use(requireAuth);

socialRouter.get('/friends/locations', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const own = db.prepare(`SELECT sharing_enabled FROM friend_locations WHERE user_id = ?`).get(userId) as { sharing_enabled: number } | undefined;
  const friends = db.prepare(`
    SELECT u.id, u.full_name, u.username, u.avatar_url, fl.latitude, fl.longitude, fl.accuracy, fl.updated_at
    FROM contacts mine
    JOIN contacts mutual ON mutual.user_id = mine.contact_id AND mutual.contact_id = mine.user_id
    JOIN users u ON u.id = mine.contact_id AND u.status = 'approved'
    JOIN friend_locations fl ON fl.user_id = u.id AND fl.sharing_enabled = 1
    WHERE mine.user_id = ?
    ORDER BY fl.updated_at DESC
  `).all(userId);
  res.json({ sharingEnabled: Boolean(own?.sharing_enabled), friends });
});

socialRouter.post('/friends/location', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const enabled = req.body?.enabled === true;
  if (!enabled) {
    db.prepare(`UPDATE friend_locations SET sharing_enabled = 0, updated_at = datetime('now') WHERE user_id = ?`).run(userId);
    return res.json({ ok: true, sharingEnabled: false });
  }
  const latitude = Number(req.body?.latitude);
  const longitude = Number(req.body?.longitude);
  const accuracy = Number(req.body?.accuracy || 0);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180 || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100000) {
    return res.status(400).json({ error: 'Valid device coordinates are required.' });
  }
  db.prepare(`
    INSERT INTO friend_locations (user_id, latitude, longitude, accuracy, sharing_enabled, updated_at)
    VALUES (?, ?, ?, ?, 1, datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET latitude = excluded.latitude, longitude = excluded.longitude,
      accuracy = excluded.accuracy, sharing_enabled = 1, updated_at = datetime('now')
  `).run(userId, latitude, longitude, accuracy);
  res.json({ ok: true, sharingEnabled: true });
});


function getMutualContactsCount(viewerId: number, targetId: number): number {
  if (viewerId === targetId) return 0;
  const row = db
    .prepare(
      `SELECT COUNT(*) as c
       FROM contacts c1
       JOIN contacts c2 ON c2.contact_id = c1.contact_id
       WHERE c1.user_id = ? AND c2.user_id = ?`
    )
    .get(viewerId, targetId) as { c: number } | undefined;
  return row?.c || 0;
}

socialRouter.patch('/me', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const body = req.body || {};

  const updates: string[] = [];
  const params: any[] = [];

  if (typeof body.full_name === 'string') {
    const clean = body.full_name.trim();
    if (clean.length < 2 || clean.length > 64) {
      return res.status(400).json({ error: 'Full name must be 2–64 characters.' });
    }
    updates.push('full_name = ?');
    params.push(clean);
  }

  if (typeof body.username === 'string') {
    const uname = normalizeUsername(body.username);
    if (!uname) {
      return res.status(400).json({ error: 'Invalid username format.' });
    }
    const taken = db.prepare(`SELECT id FROM users WHERE username = ? AND id != ?`).get(uname, userId);
    if (taken) {
      return res.status(409).json({ error: 'Username is already taken.' });
    }
    updates.push('username = ?');
    params.push(uname);
  }

  if (typeof body.bio === 'string') {
    updates.push('bio = ?');
    params.push(body.bio.trim().slice(0, 200));
  }

  if (typeof body.avatar_url === 'string') {
    const url = body.avatar_url.trim();
    if (url && !url.startsWith('/api/media/') && !url.startsWith('/src/assets/')) {
      return res.status(400).json({ error: 'Invalid avatar path.' });
    }
    updates.push('avatar_url = ?');
    params.push(url);
  }

  const privacyFields = ['privacy_online', 'privacy_last_seen', 'privacy_phone', 'privacy_photo'] as const;
  for (const pf of privacyFields) {
    if (typeof body[pf] === 'string') {
      if (!['everyone', 'contacts', 'nobody'].includes(body[pf])) {
        return res.status(400).json({ error: `Invalid ${pf} value.` });
      }
      updates.push(`${pf} = ?`);
      params.push(body[pf]);
    }
  }

  if (typeof body.language === 'string' && ['en', 'ru', 'uz'].includes(body.language)) {
    updates.push('language = ?');
    params.push(body.language);
  }

  if (typeof body.theme_mode === 'string' && ['dark', 'light'].includes(body.theme_mode)) {
    updates.push('theme_mode = ?');
    params.push(body.theme_mode);
  }

  if (typeof body.accent_color === 'string' && ['blue', 'violet', 'cyan', 'emerald', 'amber', 'rose'].includes(body.accent_color)) {
    updates.push('accent_color = ?');
    params.push(body.accent_color);
  }

  if (typeof body.chat_wallpaper === 'string') {
    updates.push('chat_wallpaper = ?');
    params.push(body.chat_wallpaper.slice(0, 180));
  }

  if (typeof body.bubble_style === 'string' && ['rounded', 'sharp', 'minimal', 'glass'].includes(body.bubble_style)) {
    updates.push('bubble_style = ?');
    params.push(body.bubble_style);
  }

  if (typeof body.emoji_status === 'string') {
    updates.push('emoji_status = ?');
    params.push(body.emoji_status.trim().slice(0, 16));
  }

  if (typeof body.profile_color === 'string' && ['bronze', 'blue', 'violet', 'green', 'rose', 'graphite'].includes(body.profile_color)) {
    updates.push('profile_color = ?');
    params.push(body.profile_color);
  }

  if (body.profile_music === null) {
    updates.push('profile_music_json = ?');
    params.push('{}');
  } else if (body.profile_music && typeof body.profile_music === 'object') {
    const pm = body.profile_music;
    const title = String(pm.title || '').trim().slice(0, 120);
    const artist = String(pm.artist || '').trim().slice(0, 120);
    if (!title) {
      return res.status(400).json({ error: 'Track title is required for profile music.' });
    }
    const cleanSafeUrl = (raw: unknown) => {
      const val = String(raw || '').trim();
      if (!val) return '';
      if (val.startsWith('/api/media/') || val.startsWith('/src/assets/')) return val.slice(0, 300);
      try {
        const parsed = new URL(val);
        if (parsed.protocol === 'https:') return val.slice(0, 300);
      } catch {}
      return '';
    };
    const sanitizedMusic = {
      id: String(pm.id || `track-${Date.now()}`).slice(0, 80),
      title,
      artist: artist || 'Unknown Artist',
      coverUrl: cleanSafeUrl(pm.coverUrl),
      audioUrl: cleanSafeUrl(pm.audioUrl),
      preset: typeof pm.preset === 'string' ? pm.preset.slice(0, 32) : 'obsidian',
      durationSec: Number.isFinite(Number(pm.durationSec)) ? Math.max(5, Math.min(3600, Math.round(Number(pm.durationSec)))) : 45,
      source: ['builtin', 'licensed_api', 'uploaded'].includes(pm.source) ? pm.source : 'builtin',
    };
    updates.push('profile_music_json = ?');
    params.push(JSON.stringify(sanitizedMusic));
  }

  if (typeof body.avatar_decoration === 'string') {
    const dec = body.avatar_decoration;
    if (dec === 'none') {
      updates.push('avatar_decoration = ?');
      params.push('none');
    } else {
      const owned = db
        .prepare(
          `SELECT s.slug, s.is_premium_only FROM store_items s
           JOIN user_purchases up ON up.item_id = s.id
           WHERE up.user_id = ? AND s.category = 'avatar_decoration'`
        )
        .all(userId) as { slug: string; is_premium_only: number }[];
      const canUse =
        owned.some((o) => o.slug === dec) ||
        (req.authUser!.is_premium && ['violet-orbit', 'cyan-pulse', 'titanium-halo'].includes(dec));
      if (!canUse) {
        return res.status(403).json({ error: 'Purchase this avatar decoration in the NEX Store first.' });
      }
      updates.push('avatar_decoration = ?');
      params.push(dec);
    }
  }

  if (typeof body.profile_theme === 'string') {
    updates.push('profile_theme = ?');
    params.push(body.profile_theme.slice(0, 40));
  }

  const boolFields = [
    'animations_enabled',
    'notif_private',
    'notif_group',
    'notif_channel',
    'notif_story',
    'notif_sound',
    'notif_vibrate',
    'send_sound',
    'send_by_enter',
  ] as const;
  for (const bf of boolFields) {
    if (typeof body[bf] === 'boolean') {
      updates.push(`${bf} = ?`);
      params.push(body[bf] ? 1 : 0);
    }
  }

  if (updates.length > 0) {
    updates.push(`updated_at = datetime('now')`);
    params.push(userId);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  }

  const updated = db.prepare(`SELECT * FROM users WHERE id = ?`).get(userId) as any;
  const wallet = db.prepare(`SELECT balance FROM stars_wallets WHERE user_id = ?`).get(userId) as { balance: number } | undefined;
  let profileMusic: any = null;
  try {
    const parsed = JSON.parse(updated.profile_music_json || '{}');
    if (parsed && parsed.title) profileMusic = parsed;
  } catch {
    profileMusic = null;
  }

  res.json({
    user: {
      id: updated.id,
      phone: updated.phone,
      username: updated.username,
      full_name: updated.full_name,
      bio: updated.bio || '',
      avatar_url: updated.avatar_url || '',
      role: updated.role,
      status: updated.status,
      is_verified: Boolean(updated.is_verified),
      is_premium: Boolean(updated.is_premium),
      premium_expires_at: updated.premium_expires_at || null,
      avatar_decoration: updated.avatar_decoration || 'none',
      profile_theme: updated.profile_theme || 'graphite',
      emoji_status: updated.emoji_status || '',
      profile_color: updated.profile_color || 'bronze',
      profile_music: profileMusic,
      privacy_online: updated.privacy_online,
      privacy_last_seen: updated.privacy_last_seen,
      privacy_phone: updated.privacy_phone,
      privacy_photo: updated.privacy_photo,
      language: updated.language || 'en',
      theme_mode: updated.theme_mode || 'dark',
      accent_color: updated.accent_color || 'blue',
      chat_wallpaper: updated.chat_wallpaper || 'graphite_waves',
      bubble_style: updated.bubble_style || 'rounded',
      animations_enabled: Boolean(updated.animations_enabled),
      notif_private: Boolean(updated.notif_private),
      notif_group: Boolean(updated.notif_group),
      notif_channel: Boolean(updated.notif_channel),
      notif_story: Boolean(updated.notif_story),
      notif_sound: Boolean(updated.notif_sound),
      notif_vibrate: Boolean(updated.notif_vibrate),
      send_sound: updated.send_sound === undefined ? true : Boolean(updated.send_sound),
      send_by_enter: updated.send_by_enter === undefined ? true : Boolean(updated.send_by_enter),
      stars_balance: wallet?.balance ?? 0,
      last_login_at: updated.last_login_at || null,
      created_at: updated.created_at,
    },
  });
});

socialRouter.get('/storage-usage', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const dbPath = path.resolve(process.cwd(), 'data', 'nex.db');
  let dbBytes = 0;
  try {
    dbBytes = fs.statSync(dbPath).size;
  } catch {}

  let uploadsCount = 0;
  let uploadsBytes = 0;
  try {
    if (fs.existsSync(UPLOADS_DIR)) {
      const files = fs.readdirSync(UPLOADS_DIR);
      uploadsCount = files.length;
      for (const f of files) {
        try {
          uploadsBytes += fs.statSync(path.join(UPLOADS_DIR, f)).size;
        } catch {}
      }
    }
  } catch {}

  const myStats = db
    .prepare(
      `SELECT COUNT(*) as total_messages,
              SUM(CASE WHEN media_url != '' THEN 1 ELSE 0 END) as media_messages,
              COALESCE(SUM(media_size), 0) as media_bytes
       FROM messages WHERE sender_id = ? AND deleted_for_all = 0`
    )
    .get(userId) as { total_messages: number; media_messages: number; media_bytes: number };

  const platform = getPlatformSettings();
  const maxMb = req.authUser!.is_premium
    ? Math.max(50, Number(platform.stories_max_file_mb) || 50)
    : Math.min(25, Number(platform.stories_max_file_mb) || 50);

  res.json({
    storage: {
      databaseBytes: dbBytes,
      uploadsCount,
      uploadsBytes,
      myTotalMessages: myStats?.total_messages || 0,
      myMediaMessages: myStats?.media_messages || 0,
      myMediaBytes: myStats?.media_bytes || 0,
      maxUploadMb: maxMb,
    },
  });
});

socialRouter.get('/calls', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const calls = db
    .prepare(
      `SELECT cl.*,
              c1.full_name as caller_name, c1.username as caller_username, c1.avatar_url as caller_avatar,
              c2.full_name as callee_name, c2.username as callee_username, c2.avatar_url as callee_avatar
       FROM calls cl
       JOIN users c1 ON c1.id = cl.caller_id
       JOIN users c2 ON c2.id = cl.callee_id
       WHERE cl.caller_id = ? OR cl.callee_id = ?
       ORDER BY cl.started_at DESC LIMIT 40`
    )
    .all(userId, userId);
  res.json({ calls });
});

socialRouter.get('/discover', (req: AuthenticatedRequest, res) => {
  const viewerId = req.authUser!.id;
  const platform = getPlatformSettings();
  if (!platform.discovery_enabled) {
    return res.json({ enabled: false, suggestedUsers: [], publicCommunities: [] });
  }

  const rawSuggested = db
    .prepare(
      `SELECT u.*,
              EXISTS(SELECT 1 FROM contact_requests cr WHERE cr.from_user_id = ? AND cr.to_user_id = u.id AND cr.status = 'pending') as pending_outgoing
       FROM users u
       WHERE u.id != ?
         AND u.status = 'approved'
         AND NOT EXISTS (SELECT 1 FROM contacts ct WHERE ct.user_id = ? AND ct.contact_id = u.id)
         AND NOT EXISTS (SELECT 1 FROM blocked_users bu WHERE (bu.user_id = ? AND bu.blocked_id = u.id) OR (bu.user_id = u.id AND bu.blocked_id = ?))
       ORDER BY u.is_verified DESC, u.is_premium DESC, datetime(u.last_seen_at) DESC
       LIMIT 24`
    )
    .all(viewerId, viewerId, viewerId, viewerId, viewerId) as any[];

  const suggestedUsers = rawSuggested
    .map((u) => {
      const pub = sanitizeUserPublic(u, viewerId, false);
      const mutualCount = getMutualContactsCount(viewerId, u.id);
      return {
        ...pub,
        online: pub.can_see_online ? isUserOnline(u.id) : false,
        is_contact: false,
        pending_outgoing: Boolean(u.pending_outgoing),
        mutual_contacts_count: mutualCount,
      };
    })
    .sort((a, b) => b.mutual_contacts_count - a.mutual_contacts_count);

  const publicCommunities = db
    .prepare(
      `SELECT c.id, c.type, c.title, c.description, c.avatar_url, c.username, c.invite_code,
              (SELECT COUNT(*) FROM chat_members cm WHERE cm.chat_id = c.id AND cm.is_banned = 0) as member_count,
              EXISTS(SELECT 1 FROM chat_members cm WHERE cm.chat_id = c.id AND cm.user_id = ? AND cm.is_banned = 0) as is_member
       FROM chats c
       WHERE c.is_public = 1 AND c.type IN ('channel', 'group')
       ORDER BY member_count DESC LIMIT 30`
    )
    .all(viewerId)
    .map((c: any) => ({ ...c, is_member: Boolean(c.is_member) }));

  res.json({
    enabled: true,
    suggestedUsers,
    publicCommunities,
  });
});

socialRouter.get('/users/:id', (req: AuthenticatedRequest, res) => {
  const viewerId = req.authUser!.id;
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId)) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }

  const target = db.prepare(`SELECT * FROM users WHERE id = ?`).get(targetId) as any;
  if (!target) {
    return res.status(404).json({ error: 'User not found.' });
  }

  const isContact = Boolean(db.prepare(`SELECT 1 FROM contacts WHERE user_id = ? AND contact_id = ?`).get(viewerId, targetId));
  const isBlocked = Boolean(db.prepare(`SELECT 1 FROM blocked_users WHERE user_id = ? AND blocked_id = ?`).get(viewerId, targetId));
  const blockedByTarget = Boolean(db.prepare(`SELECT 1 FROM blocked_users WHERE user_id = ? AND blocked_id = ?`).get(targetId, viewerId));
  const isFavorite = Boolean(
    db.prepare(`SELECT is_favorite FROM contacts WHERE user_id = ? AND contact_id = ?`).get(viewerId, targetId)
  );
  const isCloseFriend = Boolean(
    db.prepare(`SELECT 1 FROM close_friends WHERE user_id = ? AND friend_id = ?`).get(viewerId, targetId)
  );
  const pendingOutgoing = Boolean(
    db.prepare(`SELECT 1 FROM contact_requests WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending'`).get(viewerId, targetId)
  );

  const pub = sanitizeUserPublic(target, viewerId, isContact);
  const mutualContactsCount = getMutualContactsCount(viewerId, targetId);

  const mutualGroups = db
    .prepare(
      `SELECT c.id, c.title, c.avatar_url,
              (SELECT COUNT(*) FROM chat_members cm WHERE cm.chat_id = c.id AND cm.is_banned = 0) as member_count
       FROM chats c
       JOIN chat_members cm1 ON cm1.chat_id = c.id AND cm1.user_id = ? AND cm1.is_banned = 0
       JOIN chat_members cm2 ON cm2.chat_id = c.id AND cm2.user_id = ? AND cm2.is_banned = 0
       WHERE c.type = 'group'`
    )
    .all(viewerId, targetId);

  const privateChat = db
    .prepare(
      `SELECT c.id FROM chats c
       JOIN chat_members cm1 ON cm1.chat_id = c.id AND cm1.user_id = ?
       JOIN chat_members cm2 ON cm2.chat_id = c.id AND cm2.user_id = ?
       WHERE c.type = 'private'`
    )
    .get(viewerId, targetId) as { id: number } | undefined;

  const sharedMedia = privateChat
    ? db
        .prepare(
          `SELECT id, type, media_url, media_name, created_at
           FROM messages
           WHERE chat_id = ? AND deleted_for_all = 0 AND type IN ('image', 'video', 'document', 'audio')
             AND NOT EXISTS (SELECT 1 FROM message_deletions md WHERE md.message_id = messages.id AND md.user_id = ?)
           ORDER BY created_at DESC LIMIT 24`
        )
        .all(privateChat.id, viewerId)
    : [];

  const gifts = db
    .prepare(
      `SELECT gi.id, gi.gift_id, gi.owner_id, gi.message, gi.serial_number, gi.is_opened, gi.attributes_json,
              gi.is_anonymous, gi.is_displayed_on_profile, gi.is_pinned, gi.display_order, gi.upgrade_level,
              gi.custom_finish, gi.custom_backdrop, gi.sent_at, gi.purchased_at,
              g.name, g.description, g.image_url, g.emoji_fallback, g.collection_name, g.model_type, g.accent_color,
              g.secondary_color, g.material_finish, g.backdrop_style, g.animation_type, g.pattern_type,
              g.rarity, g.price_stars, g.total_supply, g.item_code,
              ml.id as listing_id, ml.price_stars as listing_price_stars,
              CASE WHEN gi.is_anonymous = 1 AND gi.owner_id != ? THEN NULL ELSE s.full_name END as sender_name,
              CASE WHEN gi.is_anonymous = 1 AND gi.owner_id != ? THEN NULL ELSE s.username END as sender_username
       FROM gift_inventory gi
       JOIN gifts g ON g.id = gi.gift_id
       LEFT JOIN users s ON s.id = gi.sender_id
       LEFT JOIN gift_marketplace_listings ml ON ml.inventory_id = gi.id AND ml.status = 'active'
       WHERE gi.owner_id = ? AND (gi.is_displayed_on_profile = 1 OR gi.owner_id = ?)
       ORDER BY gi.is_pinned DESC, gi.display_order ASC, COALESCE(gi.sent_at, gi.purchased_at) DESC LIMIT 40`
    )
    .all(viewerId, viewerId, targetId, viewerId)
    .map((g: any) => ({
      ...g,
      is_opened: Boolean(g.is_opened),
      is_pinned: Boolean(g.is_pinned),
      is_displayed_on_profile: Boolean(g.is_displayed_on_profile),
      attributes: (() => {
        try {
          return JSON.parse(g.attributes_json || '{}');
        } catch {
          return {};
        }
      })(),
    }));

  res.json({
    profile: {
      ...pub,
      online: pub.can_see_online ? isUserOnline(targetId) : false,
      is_contact: isContact,
      is_blocked: isBlocked,
      blocked_by_target: blockedByTarget,
      is_favorite: isFavorite,
      is_close_friend: isCloseFriend,
      pending_outgoing: pendingOutgoing,
      mutual_contacts_count: mutualContactsCount,
      private_chat_id: privateChat?.id || null,
      mutual_groups: mutualGroups,
      shared_media: sharedMedia,
      gifts,
      created_at: target.created_at,
    },
  });
});

socialRouter.get('/search', (req: AuthenticatedRequest, res) => {
  const viewerId = req.authUser!.id;
  const q = String(req.query.q || '').trim();
  if (!q) {
    return res.json({ users: [], contacts: [], chats: [], messages: [], channels: [] });
  }
  const like = `%${q.replace(/^@/, '')}%`;
  const phoneLookup = normalizeUzPhone(q);

  const contacts = db
    .prepare(
      `SELECT u.*, 1 as is_contact FROM contacts ct
       JOIN users u ON u.id = ct.contact_id
       WHERE ct.user_id = ? AND u.status = 'approved'
         AND (u.full_name LIKE ? OR u.username LIKE ? OR (u.phone = ? AND u.privacy_phone != 'nobody'))
       LIMIT 20`
    )
    .all(viewerId, like, like, phoneLookup || '') as any[];

  const rawUsers = db
    .prepare(
      `SELECT u.*,
              EXISTS(SELECT 1 FROM contacts ct WHERE ct.user_id = ? AND ct.contact_id = u.id) as is_contact,
              EXISTS(SELECT 1 FROM contact_requests cr WHERE cr.from_user_id = ? AND cr.to_user_id = u.id AND cr.status = 'pending') as pending_outgoing
       FROM users u
       WHERE u.id != ? AND u.status = 'approved'
         AND NOT EXISTS (SELECT 1 FROM blocked_users bu WHERE (bu.user_id = ? AND bu.blocked_id = u.id) OR (bu.user_id = u.id AND bu.blocked_id = ?))
         AND (
           u.username LIKE ?
           OR u.full_name LIKE ?
           OR (
             ? != '' AND u.phone = ? AND (
               u.privacy_phone = 'everyone'
               OR (u.privacy_phone = 'contacts' AND EXISTS(SELECT 1 FROM contacts ct WHERE ct.user_id = u.id AND ct.contact_id = ?))
             )
           )
         )
       LIMIT 24`
    )
    .all(viewerId, viewerId, viewerId, viewerId, viewerId, like, like, phoneLookup || '', phoneLookup || '', viewerId) as any[];

  const users = rawUsers.map((u) => {
    const pub = sanitizeUserPublic(u, viewerId, Boolean(u.is_contact));
    return {
      ...pub,
      online: pub.can_see_online ? isUserOnline(u.id) : false,
      is_contact: Boolean(u.is_contact),
      pending_outgoing: Boolean(u.pending_outgoing),
      mutual_contacts_count: getMutualContactsCount(viewerId, u.id),
    };
  });

  const chats = db
    .prepare(
      `SELECT c.id, c.type, c.title, c.username, c.avatar_url, c.is_public
       FROM chats c
       JOIN chat_members cm ON cm.chat_id = c.id AND cm.user_id = ? AND cm.is_banned = 0
       WHERE c.title LIKE ? OR c.username LIKE ?
       LIMIT 20`
    )
    .all(viewerId, like, like);

  const channels = db
    .prepare(
      `SELECT c.id, c.type, c.title, c.description, c.username, c.avatar_url,
              (SELECT COUNT(*) FROM chat_members cm WHERE cm.chat_id = c.id AND cm.is_banned = 0) as member_count,
              EXISTS(SELECT 1 FROM chat_members cm WHERE cm.chat_id = c.id AND cm.user_id = ? AND cm.is_banned = 0) as is_member
       FROM chats c
       WHERE c.is_public = 1 AND c.type IN ('channel', 'group') AND (c.title LIKE ? OR c.username LIKE ? OR c.description LIKE ?)
       LIMIT 20`
    )
    .all(viewerId, like, like, like);

  const messages = db
    .prepare(
      `SELECT m.id, m.chat_id, m.content, m.type, m.created_at, c.title as chat_title, c.type as chat_type, u.full_name as sender_name
       FROM messages m
       JOIN chats c ON c.id = m.chat_id
       JOIN chat_members cm ON cm.chat_id = c.id AND cm.user_id = ? AND cm.is_banned = 0
       JOIN users u ON u.id = m.sender_id
       WHERE m.deleted_for_all = 0 AND m.content LIKE ?
         AND NOT EXISTS (SELECT 1 FROM message_deletions md WHERE md.message_id = m.id AND md.user_id = ?)
       ORDER BY m.created_at DESC LIMIT 30`
    )
    .all(viewerId, like, viewerId);

  res.json({
    contacts: contacts.map((c) => {
      const pub = sanitizeUserPublic(c, viewerId, true);
      return { ...pub, online: pub.can_see_online ? isUserOnline(c.id) : false };
    }),
    users,
    chats,
    channels,
    messages,
  });
});

socialRouter.get('/contacts', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const rows = db
    .prepare(
      `SELECT ct.is_favorite, ct.nickname, ct.created_at as added_at, u.*
       FROM contacts ct
       JOIN users u ON u.id = ct.contact_id
       WHERE ct.user_id = ? AND u.status = 'approved'
       ORDER BY ct.is_favorite DESC, u.full_name ASC`
    )
    .all(userId) as any[];

  const contacts = rows.map((r) => {
    const pub = sanitizeUserPublic(r, userId, true);
    return {
      ...pub,
      is_favorite: Boolean(r.is_favorite),
      nickname: r.nickname || '',
      online: pub.can_see_online ? isUserOnline(r.id) : false,
    };
  });

  const incomingRequests = db
    .prepare(
      `SELECT cr.id, cr.from_user_id, cr.created_at, u.full_name, u.username, u.avatar_url, u.is_verified, u.is_premium
       FROM contact_requests cr
       JOIN users u ON u.id = cr.from_user_id
       WHERE cr.to_user_id = ? AND cr.status = 'pending'
       ORDER BY cr.created_at DESC`
    )
    .all(userId);

  const outgoingRequests = db
    .prepare(
      `SELECT cr.id, cr.to_user_id, cr.created_at, u.full_name, u.username, u.avatar_url
       FROM contact_requests cr
       JOIN users u ON u.id = cr.to_user_id
       WHERE cr.from_user_id = ? AND cr.status = 'pending'
       ORDER BY cr.created_at DESC`
    )
    .all(userId);

  res.json({ contacts, incomingRequests, outgoingRequests });
});

socialRouter.post('/contacts/request', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const targetUserId = Number(req.body?.userId);
  if (!Number.isInteger(targetUserId) || targetUserId === userId) {
    return res.status(400).json({ error: 'Invalid contact user.' });
  }
  const target = db.prepare(`SELECT id, full_name, status FROM users WHERE id = ?`).get(targetUserId) as any;
  if (!target || target.status !== 'approved') {
    return res.status(404).json({ error: 'User not found.' });
  }
  const blocked = db
    .prepare(`SELECT 1 FROM blocked_users WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)`)
    .get(userId, targetUserId, targetUserId, userId);
  if (blocked) {
    return res.status(403).json({ error: 'Cannot send contact request due to block settings.' });
  }
  const alreadyContact = db.prepare(`SELECT 1 FROM contacts WHERE user_id = ? AND contact_id = ?`).get(userId, targetUserId);
  if (alreadyContact) {
    return res.status(409).json({ error: 'Already in your contacts.' });
  }

  const reverse = db
    .prepare(`SELECT id FROM contact_requests WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending'`)
    .get(targetUserId, userId) as { id: number } | undefined;

  if (reverse) {
    db.transaction(() => {
      db.prepare(`UPDATE contact_requests SET status = 'accepted', updated_at = datetime('now') WHERE id = ?`).run(reverse.id);
      db.prepare(`INSERT OR IGNORE INTO contacts (user_id, contact_id) VALUES (?, ?)`).run(userId, targetUserId);
      db.prepare(`INSERT OR IGNORE INTO contacts (user_id, contact_id) VALUES (?, ?)`).run(targetUserId, userId);
    })();
    return res.json({ status: 'accepted' });
  }

  db.prepare(
    `INSERT INTO contact_requests (from_user_id, to_user_id, status)
     VALUES (?, ?, 'pending')
     ON CONFLICT(from_user_id, to_user_id) DO UPDATE SET status = 'pending', updated_at = datetime('now')`
  ).run(userId, targetUserId);

  const notif = createNotification(
    targetUserId,
    'contact_request',
    'New Contact Request',
    `${req.authUser!.full_name} (@${req.authUser!.username}) wants to add you as a contact.`,
    { fromUserId: userId }
  );
  sendToUser(targetUserId, 'notification:new', notif);

  res.status(201).json({ status: 'pending' });
});

socialRouter.post('/contacts/respond', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const requestId = Number(req.body?.requestId);
  const action = String(req.body?.action || '');
  if (!Number.isInteger(requestId) || !['accept', 'reject'].includes(action)) {
    return res.status(400).json({ error: 'Invalid request response.' });
  }
  const reqRow = db
    .prepare(`SELECT * FROM contact_requests WHERE id = ? AND to_user_id = ? AND status = 'pending'`)
    .get(requestId, userId) as any;
  if (!reqRow) {
    return res.status(404).json({ error: 'Contact request not found.' });
  }

  db.transaction(() => {
    db.prepare(`UPDATE contact_requests SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(
      action === 'accept' ? 'accepted' : 'rejected',
      requestId
    );
    if (action === 'accept') {
      db.prepare(`INSERT OR IGNORE INTO contacts (user_id, contact_id) VALUES (?, ?)`).run(userId, reqRow.from_user_id);
      db.prepare(`INSERT OR IGNORE INTO contacts (user_id, contact_id) VALUES (?, ?)`).run(reqRow.from_user_id, userId);
    }
  })();

  if (action === 'accept') {
    const notif = createNotification(
      reqRow.from_user_id,
      'contact_accepted',
      'Contact Request Accepted',
      `${req.authUser!.full_name} accepted your contact request.`,
      { userId }
    );
    sendToUser(reqRow.from_user_id, 'notification:new', notif);
  }

  res.json({ success: true, status: action === 'accept' ? 'accepted' : 'rejected' });
});

socialRouter.patch('/contacts/:id/favorite', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const contactId = Number(req.params.id);
  const isFavorite = req.body?.isFavorite ? 1 : 0;
  const info = db
    .prepare(`UPDATE contacts SET is_favorite = ? WHERE user_id = ? AND contact_id = ?`)
    .run(isFavorite, userId, contactId);
  if (info.changes === 0) {
    return res.status(404).json({ error: 'Contact not found.' });
  }
  res.json({ success: true, is_favorite: Boolean(isFavorite) });
});

socialRouter.delete('/contacts/:id', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const contactId = Number(req.params.id);
  db.prepare(`DELETE FROM contacts WHERE user_id = ? AND contact_id = ?`).run(userId, contactId);
  res.json({ success: true });
});

socialRouter.get('/blocked-users', (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT u.id, u.full_name, u.username, u.avatar_url, bu.created_at as blocked_at
       FROM blocked_users bu
       JOIN users u ON u.id = bu.blocked_id
       WHERE bu.user_id = ?
       ORDER BY bu.created_at DESC`
    )
    .all(req.authUser!.id);
  res.json({ blockedUsers: rows });
});

socialRouter.post('/users/:id/block', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId === userId) {
    return res.status(400).json({ error: 'Invalid user.' });
  }
  db.prepare(`INSERT OR IGNORE INTO blocked_users (user_id, blocked_id) VALUES (?, ?)`).run(userId, targetId);
  res.json({ success: true, blocked: true });
});

socialRouter.delete('/users/:id/block', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const targetId = Number(req.params.id);
  db.prepare(`DELETE FROM blocked_users WHERE user_id = ? AND blocked_id = ?`).run(userId, targetId);
  res.json({ success: true, blocked: false });
});

socialRouter.post('/reports', (req: AuthenticatedRequest, res) => {
  const reporterId = req.authUser!.id;
  const targetType = String(req.body?.targetType || '');
  const targetId = Number(req.body?.targetId);
  const reason = String(req.body?.reason || '').trim();
  const details = String(req.body?.details || '').trim().slice(0, 1000);

  if (!['user', 'message', 'group', 'channel'].includes(targetType) || !Number.isInteger(targetId) || !reason) {
    return res.status(400).json({ error: 'Report target type, ID, and reason are required.' });
  }

  const info = db
    .prepare(`INSERT INTO reports (reporter_id, target_type, target_id, reason, details) VALUES (?, ?, ?, ?, ?)`)
    .run(reporterId, targetType, targetId, reason.slice(0, 120), details);

  const admins = db
    .prepare(`SELECT id FROM users WHERE role IN ('moderator', 'admin', 'super_admin') AND status = 'approved'`)
    .all() as { id: number }[];
  for (const a of admins) {
    const notif = createNotification(
      a.id,
      'moderation',
      'New Moderation Report',
      `${req.authUser!.full_name} reported a ${targetType} (${reason}).`,
      { reportId: Number(info.lastInsertRowid), targetType, targetId }
    );
    sendToUser(a.id, 'notification:new', notif);
  }

  res.status(201).json({ success: true, reportId: Number(info.lastInsertRowid) });
});
