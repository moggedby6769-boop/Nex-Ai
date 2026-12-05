import { Router } from 'express';
import crypto from 'crypto';
import { db, getPlatformSettings } from '../db.ts';
import {
  requireAuth,
  sanitizeUserPublic,
  createNotification,
  normalizeUsername,
  type AuthenticatedRequest,
} from '../security.ts';
import { isUserOnline, sendToChatMembers, sendToUser } from '../realtime.ts';

export const messagingRouter = Router();

messagingRouter.use(requireAuth);

function publishDueScheduledMessages() {
  const due = db
    .prepare(
      `SELECT id, chat_id, sender_id FROM messages
       WHERE scheduled_for IS NOT NULL AND datetime(scheduled_for) <= datetime('now')`
    )
    .all() as { id: number; chat_id: number; sender_id: number }[];
  for (const row of due) {
    db.prepare(`UPDATE messages SET scheduled_for = NULL, created_at = datetime('now') WHERE id = ?`).run(row.id);
    const hydrated = hydrateMessage(row.id, row.sender_id);
    if (hydrated) {
      sendToChatMembers(row.chat_id, 'message:new', { chatId: row.chat_id, message: hydrated });
    }
  }
}

function hydrateMessage(messageId: number, viewerId: number) {
  const m = db
    .prepare(
      `SELECT m.*, u.full_name as sender_name, u.username as sender_username, u.avatar_url as sender_avatar,
              u.is_verified as sender_verified, u.is_premium as sender_premium, u.avatar_decoration as sender_decoration
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.id = ?`
    )
    .get(messageId) as any;
  if (!m) return null;

  let replyPreview = null;
  if (m.reply_to_id) {
    const r = db
      .prepare(
        `SELECT m2.id, m2.content, m2.type, u2.full_name as sender_name
         FROM messages m2 JOIN users u2 ON u2.id = m2.sender_id WHERE m2.id = ?`
      )
      .get(m.reply_to_id) as any;
    if (r) replyPreview = r;
  }

  const reactions = db
    .prepare(
      `SELECT emoji, COUNT(*) as count,
              MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) as reacted_by_me
       FROM message_reactions WHERE message_id = ?
       GROUP BY emoji`
    )
    .all(viewerId, messageId) as any[];

  const readsCount = (
    db.prepare(`SELECT COUNT(*) as c FROM message_reads WHERE message_id = ? AND user_id != ?`).get(messageId, m.sender_id) as {
      c: number;
    }
  ).c;

  let pollData = null;
  if (m.type === 'poll') {
    let meta: any = {};
    try {
      meta = JSON.parse(m.metadata_json || '{}');
    } catch {
      meta = {};
    }
    const options: string[] = Array.isArray(meta.options) ? meta.options : [];
    const votes = db
      .prepare(`SELECT option_index, COUNT(*) as count FROM poll_votes WHERE message_id = ? GROUP BY option_index`)
      .all(messageId) as { option_index: number; count: number }[];
    const myVote = db
      .prepare(`SELECT option_index FROM poll_votes WHERE message_id = ? AND user_id = ?`)
      .get(messageId, viewerId) as { option_index: number } | undefined;

    pollData = {
      question: meta.question || m.content,
      options: options.map((opt, idx) => ({
        text: opt,
        votes: votes.find((v) => v.option_index === idx)?.count || 0,
      })),
      my_vote: myVote ? myVote.option_index : null,
    };
  }

  let metadata: any = {};
  try {
    metadata = JSON.parse(m.metadata_json || '{}');
  } catch {
    metadata = {};
  }

  // Enrich gift message with live opened state if inventoryId is attached
  if (m.type === 'gift' && metadata?.inventoryId) {
    const inv = db.prepare(`SELECT is_opened, serial_number, owner_id FROM gift_inventory WHERE id = ?`).get(Number(metadata.inventoryId)) as
      | { is_opened: number; serial_number: string; owner_id: number }
      | undefined;
    if (inv) {
      metadata.isOpened = Boolean(inv.is_opened);
      metadata.serialNumber = metadata.serialNumber || inv.serial_number;
      metadata.ownerId = inv.owner_id;
    }
  }

  return {
    id: m.id,
    chat_id: m.chat_id,
    sender_id: m.sender_id,
    sender_name: m.sender_name,
    sender_username: m.sender_username,
    sender_avatar: m.sender_avatar || '',
    sender_verified: Boolean(m.sender_verified),
    sender_premium: Boolean(m.sender_premium),
    sender_decoration: m.sender_decoration || 'none',
    type: m.type,
    content: m.deleted_for_all ? '' : m.content,
    media_url: m.deleted_for_all ? '' : m.media_url,
    media_name: m.media_name,
    media_mime: m.media_mime,
    media_size: m.media_size,
    media_duration: m.media_duration,
    reply_to_id: m.reply_to_id,
    reply_preview: replyPreview,
    forwarded_from_id: m.forwarded_from_id,
    forwarded_from_name: m.forwarded_from_name,
    metadata,
    poll: pollData,
    is_pinned: Boolean(m.is_pinned),
    is_edited: Boolean(m.is_edited),
    deleted_for_all: Boolean(m.deleted_for_all),
    scheduled_for: m.scheduled_for,
    views_count: m.views_count,
    reactions: reactions.map((r) => ({ emoji: r.emoji, count: r.count, reacted_by_me: Boolean(r.reacted_by_me) })),
    is_read: readsCount > 0,
    client_msg_id: m.client_msg_id || metadata?.clientMsgId || null,
    created_at: m.created_at,
    updated_at: m.updated_at,
  };
}

function parseChatTheme(raw?: string) {
  if (!raw || raw === '{}') return null;
  try {
    const parsed = JSON.parse(raw);
    return Object.keys(parsed).length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function buildChatSummary(chatRow: any, viewerId: number) {
  let title = chatRow.title;
  let avatarUrl = chatRow.avatar_url || '';
  let peer: any = null;

  if (chatRow.type === 'private') {
    const peerRow = db
      .prepare(
        `SELECT u.*, EXISTS(SELECT 1 FROM contacts ct WHERE ct.user_id = ? AND ct.contact_id = u.id) as is_contact
         FROM chat_members cm
         JOIN users u ON u.id = cm.user_id
         WHERE cm.chat_id = ? AND cm.user_id != ?
         LIMIT 1`
      )
      .get(viewerId, chatRow.id, viewerId) as any;

    if (peerRow) {
      const pub = sanitizeUserPublic(peerRow, viewerId, Boolean(peerRow.is_contact));
      peer = { ...pub, online: pub.can_see_online ? isUserOnline(peerRow.id) : false };
      title = peer.full_name;
      avatarUrl = peer.avatar_url;
    }
  }

  const lastMsg = db
    .prepare(
      `SELECT m.*, u.full_name as sender_name
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.chat_id = ? AND m.scheduled_for IS NULL
         AND NOT EXISTS (SELECT 1 FROM message_deletions md WHERE md.message_id = m.id AND md.user_id = ?)
       ORDER BY m.created_at DESC, m.id DESC LIMIT 1`
    )
    .get(chatRow.id, viewerId) as any;

  let lastMessageRead = false;
  if (lastMsg && lastMsg.sender_id === viewerId) {
    lastMessageRead = Boolean(
      db.prepare(`SELECT 1 FROM message_reads WHERE message_id = ? AND user_id != ?`).get(lastMsg.id, viewerId)
    );
  }

  const unreadCount = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM messages m
         WHERE m.chat_id = ? AND m.sender_id != ? AND m.scheduled_for IS NULL AND m.deleted_for_all = 0
           AND m.id > ?
           AND NOT EXISTS (SELECT 1 FROM message_deletions md WHERE md.message_id = m.id AND md.user_id = ?)`
      )
      .get(chatRow.id, viewerId, chatRow.last_read_message_id || 0, viewerId) as { c: number }
  ).c;

  const memberCount = (
    db.prepare(`SELECT COUNT(*) as c FROM chat_members WHERE chat_id = ? AND is_banned = 0`).get(chatRow.id) as { c: number }
  ).c;

  const pinnedMsg = db
    .prepare(`SELECT id, content, type FROM messages WHERE chat_id = ? AND is_pinned = 1 AND deleted_for_all = 0 ORDER BY id DESC LIMIT 1`)
    .get(chatRow.id);

  return {
    id: chatRow.id,
    type: chatRow.type,
    title,
    description: chatRow.description || '',
    avatar_url: avatarUrl,
    username: chatRow.username || null,
    is_public: Boolean(chatRow.is_public),
    invite_code: chatRow.invite_code || null,
    my_role: chatRow.my_role,
    can_post: Boolean(chatRow.can_post),
    can_delete: Boolean(chatRow.can_delete),
    can_ban: Boolean(chatRow.can_ban),
    can_invite: Boolean(chatRow.can_invite),
    is_pinned: Boolean(chatRow.is_pinned),
    is_archived: Boolean(chatRow.is_archived),
    is_muted: Boolean(chatRow.is_muted),
    marked_unread: Boolean(chatRow.marked_unread),
    draft_text: chatRow.draft_text || '',
    chat_theme: parseChatTheme(chatRow.chat_theme_json),
    last_read_message_id: chatRow.last_read_message_id || 0,
    unread_count: chatRow.marked_unread && unreadCount === 0 ? 1 : unreadCount,
    member_count: memberCount,
    comments_enabled: Boolean(chatRow.comments_enabled),
    peer,
    pinned_message: pinnedMsg || null,
    last_message: lastMsg
      ? {
          id: lastMsg.id,
          type: lastMsg.type,
          content: lastMsg.deleted_for_all ? 'Message deleted' : lastMsg.content,
          sender_id: lastMsg.sender_id,
          sender_name: lastMsg.sender_name,
          created_at: lastMsg.created_at,
          is_read: lastMessageRead,
        }
      : null,
    updated_at: lastMsg?.created_at || chatRow.updated_at,
  };
}

const CHAT_SELECT_COLS = `
  c.*, cm.role as my_role, cm.can_post, cm.can_delete, cm.can_ban, cm.can_invite,
  cm.is_pinned, cm.is_archived, cm.is_muted, cm.marked_unread, cm.draft_text, cm.chat_theme_json, cm.last_read_message_id
`;

messagingRouter.get('/chats', (req: AuthenticatedRequest, res) => {
  publishDueScheduledMessages();
  const userId = req.authUser!.id;
  const rows = db
    .prepare(
      `SELECT ${CHAT_SELECT_COLS}
       FROM chats c
       JOIN chat_members cm ON cm.chat_id = c.id
       WHERE cm.user_id = ? AND cm.is_banned = 0`
    )
    .all(userId) as any[];

  const chats = rows.map((r) => buildChatSummary(r, userId));
  chats.sort((a, b) => {
    if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
    return String(b.updated_at).localeCompare(String(a.updated_at));
  });

  res.json({ chats });
});

messagingRouter.get('/chats/saved', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const chatRow = db
    .prepare(
      `SELECT ${CHAT_SELECT_COLS}
       FROM chats c JOIN chat_members cm ON cm.chat_id = c.id
       WHERE c.type = 'saved' AND cm.user_id = ? LIMIT 1`
    )
    .get(userId);
  if (!chatRow) {
    return res.status(404).json({ error: 'Saved Messages not found.' });
  }
  res.json({ chat: buildChatSummary(chatRow, userId) });
});

messagingRouter.post('/chats/private', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const targetUserId = Number(req.body?.userId);
  if (!Number.isInteger(targetUserId) || targetUserId === userId) {
    return res.status(400).json({ error: 'Invalid recipient user ID.' });
  }
  const target = db.prepare(`SELECT id, status FROM users WHERE id = ?`).get(targetUserId) as any;
  if (!target || target.status !== 'approved') {
    return res.status(404).json({ error: 'User not found.' });
  }

  let existing = db
    .prepare(
      `SELECT c.id FROM chats c
       JOIN chat_members cm1 ON cm1.chat_id = c.id AND cm1.user_id = ?
       JOIN chat_members cm2 ON cm2.chat_id = c.id AND cm2.user_id = ?
       WHERE c.type = 'private'`
    )
    .get(userId, targetUserId) as { id: number } | undefined;

  let chatId = existing?.id;
  if (!chatId) {
    chatId = db.transaction(() => {
      const info = db.prepare(`INSERT INTO chats (type, title, created_by) VALUES ('private', '', ?)`).run(userId);
      const id = Number(info.lastInsertRowid);
      db.prepare(`INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete) VALUES (?, ?, 'member', 1, 1)`).run(id, userId);
      db.prepare(`INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete) VALUES (?, ?, 'member', 1, 1)`).run(
        id,
        targetUserId
      );
      return id;
    })();
  }

  const chatRow = db
    .prepare(
      `SELECT ${CHAT_SELECT_COLS}
       FROM chats c JOIN chat_members cm ON cm.chat_id = c.id
       WHERE c.id = ? AND cm.user_id = ?`
    )
    .get(chatId, userId);

  res.json({ chat: buildChatSummary(chatRow, userId) });
});

messagingRouter.post('/chats/group', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const title = String(req.body?.title || '').trim();
  const description = String(req.body?.description || '').trim().slice(0, 300);
  const avatarUrl = String(req.body?.avatar_url || '').trim();
  const isPublic = req.body?.is_public ? 1 : 0;
  const memberIds: number[] = Array.isArray(req.body?.memberIds) ? req.body.memberIds.map(Number) : [];

  if (title.length < 2 || title.length > 80) {
    return res.status(400).json({ error: 'Group name must be 2–80 characters.' });
  }
  const inviteCode = crypto.randomBytes(6).toString('hex');

  const chatId = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO chats (type, title, description, avatar_url, is_public, invite_code, created_by)
         VALUES ('group', ?, ?, ?, ?, ?, ?)`
      )
      .run(title, description, avatarUrl, isPublic, inviteCode, userId);
    const id = Number(info.lastInsertRowid);
    db.prepare(
      `INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete, can_ban, can_invite)
       VALUES (?, ?, 'owner', 1, 1, 1, 1)`
    ).run(id, userId);

    for (const mid of memberIds) {
      if (Number.isInteger(mid) && mid !== userId) {
        const exists = db.prepare(`SELECT 1 FROM users WHERE id = ? AND status = 'approved'`).get(mid);
        if (exists) {
          db.prepare(
            `INSERT OR IGNORE INTO chat_members (chat_id, user_id, role, can_post, can_delete, can_ban, can_invite)
             VALUES (?, ?, 'member', 1, 0, 0, 1)`
          ).run(id, mid);
        }
      }
    }

    db.prepare(`INSERT INTO messages (chat_id, sender_id, type, content) VALUES (?, ?, 'system', ?)`).run(
      id,
      userId,
      `${req.authUser!.full_name} created group "${title}"`
    );
    return id;
  })();

  for (const mid of memberIds) {
    if (Number.isInteger(mid) && mid !== userId) {
      const notif = createNotification(mid, 'group_invite', 'Added to Group', `${req.authUser!.full_name} added you to ${title}.`, {
        chatId,
      });
      sendToUser(mid, 'notification:new', notif);
    }
  }

  const chatRow = db
    .prepare(`SELECT ${CHAT_SELECT_COLS} FROM chats c JOIN chat_members cm ON cm.chat_id = c.id WHERE c.id = ? AND cm.user_id = ?`)
    .get(chatId, userId);

  res.status(201).json({ chat: buildChatSummary(chatRow, userId) });
});

messagingRouter.post('/chats/channel', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const title = String(req.body?.title || '').trim();
  const description = String(req.body?.description || '').trim().slice(0, 300);
  const avatarUrl = String(req.body?.avatar_url || '').trim();
  const isPublic = req.body?.is_public ? 1 : 0;
  const username = req.body?.username ? normalizeUsername(String(req.body.username)) : null;

  if (title.length < 2 || title.length > 80) {
    return res.status(400).json({ error: 'Channel name must be 2–80 characters.' });
  }
  if (isPublic && !username) {
    return res.status(400).json({ error: 'Public channels require a valid @username.' });
  }
  if (username) {
    const taken = db.prepare(`SELECT 1 FROM chats WHERE username = ?`).get(username);
    if (taken) {
      return res.status(409).json({ error: 'Channel username is already taken.' });
    }
  }
  const inviteCode = crypto.randomBytes(6).toString('hex');

  const chatId = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO chats (type, title, description, avatar_url, username, is_public, invite_code, created_by)
         VALUES ('channel', ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(title, description, avatarUrl, username, isPublic, inviteCode, userId);
    const id = Number(info.lastInsertRowid);
    db.prepare(
      `INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete, can_ban, can_invite)
       VALUES (?, ?, 'owner', 1, 1, 1, 1)`
    ).run(id, userId);
    db.prepare(`INSERT INTO messages (chat_id, sender_id, type, content) VALUES (?, ?, 'system', ?)`).run(
      id,
      userId,
      `Channel "${title}" created`
    );
    return id;
  })();

  const chatRow = db
    .prepare(`SELECT ${CHAT_SELECT_COLS} FROM chats c JOIN chat_members cm ON cm.chat_id = c.id WHERE c.id = ? AND cm.user_id = ?`)
    .get(chatId, userId);

  res.status(201).json({ chat: buildChatSummary(chatRow, userId) });
});

messagingRouter.get('/channels/discover', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const rows = db
    .prepare(
      `SELECT c.id, c.type, c.title, c.description, c.avatar_url, c.username, c.invite_code,
              (SELECT COUNT(*) FROM chat_members cm WHERE cm.chat_id = c.id AND cm.is_banned = 0) as member_count,
              EXISTS(SELECT 1 FROM chat_members cm WHERE cm.chat_id = c.id AND cm.user_id = ? AND cm.is_banned = 0) as is_subscribed
       FROM chats c
       WHERE c.is_public = 1 AND c.type IN ('channel', 'group')
       ORDER BY member_count DESC LIMIT 40`
    )
    .all(userId);
  res.json({ items: rows });
});

messagingRouter.post('/chats/:id/subscribe', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const chatId = Number(req.params.id);
  const chat = db.prepare(`SELECT * FROM chats WHERE id = ? AND type IN ('channel', 'group')`).get(chatId) as any;
  if (!chat) return res.status(404).json({ error: 'Channel or group not found.' });
  const existing = db.prepare(`SELECT is_banned FROM chat_members WHERE chat_id = ? AND user_id = ?`).get(chatId, userId) as any;
  if (existing?.is_banned) return res.status(403).json({ error: 'You are banned from this community.' });
  if (!chat.is_public && !existing) {
    return res.status(403).json({ error: 'Private community requires an invite link.' });
  }

  const role = chat.type === 'channel' ? 'subscriber' : 'member';
  const canPost = chat.type === 'channel' ? 0 : 1;
  db.prepare(`INSERT OR IGNORE INTO chat_members (chat_id, user_id, role, can_post) VALUES (?, ?, ?, ?)`).run(chatId, userId, role, canPost);

  const chatRow = db
    .prepare(`SELECT ${CHAT_SELECT_COLS} FROM chats c JOIN chat_members cm ON cm.chat_id = c.id WHERE c.id = ? AND cm.user_id = ?`)
    .get(chatId, userId);

  res.json({ chat: buildChatSummary(chatRow, userId) });
});

messagingRouter.post('/chats/:id/unsubscribe', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const chatId = Number(req.params.id);
  const member = db.prepare(`SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?`).get(chatId, userId) as any;
  if (!member) return res.status(404).json({ error: 'Not a member.' });
  if (member.role === 'owner') return res.status(400).json({ error: 'Owner cannot leave without deleting or transferring ownership.' });
  db.prepare(`DELETE FROM chat_members WHERE chat_id = ? AND user_id = ?`).run(chatId, userId);
  res.json({ success: true });
});

messagingRouter.post('/chats/join/:code', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const code = String(req.params.code || '').trim();
  const chat = db.prepare(`SELECT * FROM chats WHERE invite_code = ?`).get(code) as any;
  if (!chat) return res.status(404).json({ error: 'Invalid or expired invite link.' });

  const existing = db.prepare(`SELECT is_banned FROM chat_members WHERE chat_id = ? AND user_id = ?`).get(chat.id, userId) as any;
  if (existing?.is_banned) return res.status(403).json({ error: 'You are banned from this chat.' });

  const role = chat.type === 'channel' ? 'subscriber' : 'member';
  const canPost = chat.type === 'channel' ? 0 : 1;
  db.prepare(`INSERT OR IGNORE INTO chat_members (chat_id, user_id, role, can_post) VALUES (?, ?, ?, ?)`).run(
    chat.id,
    userId,
    role,
    canPost
  );

  const chatRow = db
    .prepare(`SELECT ${CHAT_SELECT_COLS} FROM chats c JOIN chat_members cm ON cm.chat_id = c.id WHERE c.id = ? AND cm.user_id = ?`)
    .get(chat.id, userId);

  res.json({ chat: buildChatSummary(chatRow, userId) });
});

messagingRouter.patch('/chats/:id/preferences', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const chatId = Number(req.params.id);
  const body = req.body || {};

  const member = db.prepare(`SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ? AND is_banned = 0`).get(chatId, userId);
  if (!member) return res.status(404).json({ error: 'Chat not found.' });

  const updates: string[] = [];
  const params: any[] = [];
  for (const field of ['is_pinned', 'is_archived', 'is_muted', 'marked_unread'] as const) {
    if (typeof body[field] === 'boolean') {
      updates.push(`${field} = ?`);
      params.push(body[field] ? 1 : 0);
    }
  }
  if (typeof body.draft_text === 'string') {
    updates.push('draft_text = ?');
    params.push(body.draft_text.slice(0, 2000));
  }

  if (updates.length > 0) {
    params.push(chatId, userId);
    db.prepare(`UPDATE chat_members SET ${updates.join(', ')} WHERE chat_id = ? AND user_id = ?`).run(...params);
  }
  res.json({ success: true });
});

messagingRouter.patch('/chats/:id/customization', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const chatId = Number(req.params.id);
  const body = req.body || {};

  const member = db.prepare(`SELECT chat_theme_json FROM chat_members WHERE chat_id = ? AND user_id = ? AND is_banned = 0`).get(chatId, userId) as
    | { chat_theme_json: string }
    | undefined;
  if (!member) return res.status(404).json({ error: 'Chat not found.' });

  if (body.reset) {
    db.prepare(`UPDATE chat_members SET chat_theme_json = '{}' WHERE chat_id = ? AND user_id = ?`).run(chatId, userId);
    return res.json({ success: true, chat_theme: null });
  }

  const prev = parseChatTheme(member.chat_theme_json) || {};
  const next: Record<string, any> = { ...prev };

  if (typeof body.presetName === 'string') next.presetName = body.presetName.slice(0, 40);
  if (typeof body.wallpaperPreset === 'string') next.wallpaperPreset = body.wallpaperPreset.slice(0, 60);
  if (typeof body.customWallpaperUrl === 'string') {
    const url = body.customWallpaperUrl.trim();
    if (!url || url.startsWith('/api/media/') || url.startsWith('/src/assets/')) {
      next.customWallpaperUrl = url;
    }
  }
  if (typeof body.outgoingColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.outgoingColor)) {
    next.outgoingColor = body.outgoingColor;
  } else if (body.outgoingColor === '') {
    delete next.outgoingColor;
  }
  if (typeof body.incomingColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.incomingColor)) {
    next.incomingColor = body.incomingColor;
  } else if (body.incomingColor === '') {
    delete next.incomingColor;
  }
  if (typeof body.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.accentColor)) {
    next.accentColor = body.accentColor;
  } else if (body.accentColor === '') {
    delete next.accentColor;
  }
  if (typeof body.bubbleStyle === 'string' && ['rounded', 'sharp', 'minimal', 'glass'].includes(body.bubbleStyle)) {
    next.bubbleStyle = body.bubbleStyle;
  }
  if (typeof body.textSize === 'number' && Number.isFinite(body.textSize)) {
    next.textSize = Math.max(12, Math.min(20, Math.round(body.textSize)));
  }
  if (typeof body.wallpaperBlur === 'number' && Number.isFinite(body.wallpaperBlur)) {
    next.wallpaperBlur = Math.max(0, Math.min(24, Math.round(body.wallpaperBlur)));
  }
  if (typeof body.wallpaperBrightness === 'number' && Number.isFinite(body.wallpaperBrightness)) {
    next.wallpaperBrightness = Math.max(30, Math.min(140, Math.round(body.wallpaperBrightness)));
  }
  if (typeof body.wallpaperParallax === 'boolean') {
    next.wallpaperParallax = body.wallpaperParallax;
  }
  if (typeof body.wallpaperScale === 'number' && Number.isFinite(body.wallpaperScale)) {
    next.wallpaperScale = Math.max(100, Math.min(250, Math.round(body.wallpaperScale)));
  }
  if (typeof body.wallpaperOffsetX === 'number' && Number.isFinite(body.wallpaperOffsetX)) {
    next.wallpaperOffsetX = Math.max(-100, Math.min(100, Math.round(body.wallpaperOffsetX)));
  }
  if (typeof body.wallpaperOffsetY === 'number' && Number.isFinite(body.wallpaperOffsetY)) {
    next.wallpaperOffsetY = Math.max(-100, Math.min(100, Math.round(body.wallpaperOffsetY)));
  }

  db.prepare(`UPDATE chat_members SET chat_theme_json = ? WHERE chat_id = ? AND user_id = ?`).run(JSON.stringify(next), chatId, userId);
  res.json({ success: true, chat_theme: next });
});

messagingRouter.delete('/chats/:id', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const chatId = Number(req.params.id);
  const chat = db.prepare(`SELECT type FROM chats WHERE id = ?`).get(chatId) as any;
  if (!chat) return res.status(404).json({ error: 'Chat not found.' });
  if (chat.type === 'saved') return res.status(400).json({ error: 'Saved Messages cannot be deleted.' });

  const member = db.prepare(`SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?`).get(chatId, userId) as any;
  if (!member) return res.status(404).json({ error: 'Chat not found.' });

  if (chat.type === 'private') {
    const msgs = db.prepare(`SELECT id FROM messages WHERE chat_id = ?`).all(chatId) as { id: number }[];
    db.transaction(() => {
      for (const m of msgs) {
        db.prepare(`INSERT OR IGNORE INTO message_deletions (message_id, user_id) VALUES (?, ?)`).run(m.id, userId);
      }
      db.prepare(`UPDATE chat_members SET is_archived = 1 WHERE chat_id = ? AND user_id = ?`).run(chatId, userId);
    })();
    return res.json({ success: true });
  }

  if (member.role === 'owner') {
    db.prepare(`DELETE FROM chats WHERE id = ?`).run(chatId);
  } else {
    db.prepare(`DELETE FROM chat_members WHERE chat_id = ? AND user_id = ?`).run(chatId, userId);
  }
  res.json({ success: true });
});

messagingRouter.get('/chats/:id/details', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const chatId = Number(req.params.id);
  const member = db.prepare(`SELECT * FROM chat_members WHERE chat_id = ? AND user_id = ? AND is_banned = 0`).get(chatId, userId) as any;
  if (!member) return res.status(403).json({ error: 'Access denied.' });

  const chat = db.prepare(`SELECT * FROM chats WHERE id = ?`).get(chatId) as any;
  const members = db
    .prepare(
      `SELECT cm.user_id, cm.role, cm.can_post, cm.can_delete, cm.can_ban, cm.can_invite, cm.is_banned, cm.joined_at,
              u.full_name, u.username, u.avatar_url, u.is_verified, u.is_premium
       FROM chat_members cm
       JOIN users u ON u.id = cm.user_id
       WHERE cm.chat_id = ?
       ORDER BY CASE cm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.full_name ASC`
    )
    .all(chatId) as any[];

  const media = db
    .prepare(
      `SELECT id, type, media_url, media_name, media_size, created_at
       FROM messages
       WHERE chat_id = ? AND deleted_for_all = 0 AND type IN ('image', 'video', 'document', 'audio', 'voice', 'video_note')
         AND NOT EXISTS (SELECT 1 FROM message_deletions md WHERE md.message_id = messages.id AND md.user_id = ?)
       ORDER BY created_at DESC LIMIT 60`
    )
    .all(chatId, userId);

  res.json({
    chat,
    members: members.map((m) => ({
      ...m,
      is_verified: Boolean(m.is_verified),
      is_premium: Boolean(m.is_premium),
      online: isUserOnline(m.user_id),
    })),
    media,
  });
});

messagingRouter.patch('/chats/:id', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const chatId = Number(req.params.id);
  const member = db.prepare(`SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?`).get(chatId, userId) as any;
  if (!member || (member.role !== 'owner' && member.role !== 'admin')) {
    return res.status(403).json({ error: 'Only group or channel admins can edit settings.' });
  }
  const { title, description, avatar_url, is_public, comments_enabled } = req.body || {};
  const updates: string[] = [];
  const params: any[] = [];
  if (typeof title === 'string' && title.trim().length >= 2) {
    updates.push('title = ?');
    params.push(title.trim().slice(0, 80));
  }
  if (typeof description === 'string') {
    updates.push('description = ?');
    params.push(description.trim().slice(0, 300));
  }
  if (typeof avatar_url === 'string') {
    updates.push('avatar_url = ?');
    params.push(avatar_url.trim());
  }
  if (typeof is_public === 'boolean') {
    updates.push('is_public = ?');
    params.push(is_public ? 1 : 0);
  }
  if (typeof comments_enabled === 'boolean') {
    updates.push('comments_enabled = ?');
    params.push(comments_enabled ? 1 : 0);
  }
  if (updates.length > 0) {
    updates.push(`updated_at = datetime('now')`);
    params.push(chatId);
    db.prepare(`UPDATE chats SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  }
  res.json({ success: true });
});

messagingRouter.post('/chats/:id/members', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const chatId = Number(req.params.id);
  const targetUserId = Number(req.body?.userId);
  const member = db.prepare(`SELECT role, can_invite FROM chat_members WHERE chat_id = ? AND user_id = ?`).get(chatId, userId) as any;
  if (!member || (!member.can_invite && member.role !== 'owner' && member.role !== 'admin')) {
    return res.status(403).json({ error: 'You do not have permission to invite members.' });
  }
  const chat = db.prepare(`SELECT type, title FROM chats WHERE id = ?`).get(chatId) as any;
  if (!chat || (chat.type !== 'group' && chat.type !== 'channel')) {
    return res.status(400).json({ error: 'Can only add members to groups or channels.' });
  }
  const target = db.prepare(`SELECT id, full_name, status FROM users WHERE id = ?`).get(targetUserId) as any;
  if (!target || target.status !== 'approved') return res.status(404).json({ error: 'User not found.' });

  const role = chat.type === 'channel' ? 'subscriber' : 'member';
  const canPost = chat.type === 'channel' ? 0 : 1;
  db.prepare(
    `INSERT INTO chat_members (chat_id, user_id, role, can_post, is_banned) VALUES (?, ?, ?, ?, 0)
     ON CONFLICT(chat_id, user_id) DO UPDATE SET is_banned = 0`
  ).run(chatId, targetUserId, role, canPost);

  const notif = createNotification(targetUserId, 'group_invite', 'Community Invitation', `${req.authUser!.full_name} added you to ${chat.title}.`, {
    chatId,
  });
  sendToUser(targetUserId, 'notification:new', notif);
  res.json({ success: true });
});

messagingRouter.patch('/chats/:id/members/:targetId', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const chatId = Number(req.params.id);
  const targetId = Number(req.params.targetId);
  const actor = db.prepare(`SELECT role, can_ban FROM chat_members WHERE chat_id = ? AND user_id = ?`).get(chatId, userId) as any;
  if (!actor || (actor.role !== 'owner' && actor.role !== 'admin' && !actor.can_ban)) {
    return res.status(403).json({ error: 'Insufficient permissions.' });
  }
  const target = db.prepare(`SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?`).get(chatId, targetId) as any;
  if (!target || target.role === 'owner') {
    return res.status(400).json({ error: 'Cannot modify chat owner.' });
  }

  const { role, is_banned, can_post, remove } = req.body || {};
  if (remove) {
    db.prepare(`DELETE FROM chat_members WHERE chat_id = ? AND user_id = ?`).run(chatId, targetId);
    return res.json({ success: true });
  }
  if (typeof role === 'string' && ['admin', 'member', 'subscriber'].includes(role) && actor.role === 'owner') {
    db.prepare(
      `UPDATE chat_members SET role = ?, can_post = ?, can_delete = ?, can_ban = ?, can_invite = ? WHERE chat_id = ? AND user_id = ?`
    ).run(role, role === 'admin' ? 1 : 0, role === 'admin' ? 1 : 0, role === 'admin' ? 1 : 0, 1, chatId, targetId);
  }
  if (typeof is_banned === 'boolean') {
    db.prepare(`UPDATE chat_members SET is_banned = ? WHERE chat_id = ? AND user_id = ?`).run(is_banned ? 1 : 0, chatId, targetId);
  }
  if (typeof can_post === 'boolean') {
    db.prepare(`UPDATE chat_members SET can_post = ? WHERE chat_id = ? AND user_id = ?`).run(can_post ? 1 : 0, chatId, targetId);
  }
  res.json({ success: true });
});

messagingRouter.get('/chats/:id/messages', (req: AuthenticatedRequest, res) => {
  publishDueScheduledMessages();
  const userId = req.authUser!.id;
  const chatId = Number(req.params.id);
  const search = String(req.query.q || '').trim();
  const limit = Math.min(Number(req.query.limit) || 60, 100);
  const beforeId = Number(req.query.beforeId) || 0;

  const member = db.prepare(`SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ? AND is_banned = 0`).get(chatId, userId) as any;
  if (!member) {
    return res.status(403).json({ error: 'You are not a member of this chat.' });
  }

  let sql = `SELECT id FROM messages WHERE chat_id = ? AND (scheduled_for IS NULL OR sender_id = ?)
             AND NOT EXISTS (SELECT 1 FROM message_deletions md WHERE md.message_id = messages.id AND md.user_id = ?)`;
  const params: any[] = [chatId, userId, userId];

  if (search) {
    sql += ` AND content LIKE ?`;
    params.push(`%${search}%`);
  }
  if (beforeId > 0) {
    sql += ` AND id < ?`;
    params.push(beforeId);
  }
  sql += ` ORDER BY id DESC LIMIT ?`;
  params.push(limit);

  const ids = db.prepare(sql).all(...params) as { id: number }[];
  const messages = ids.reverse().map((r) => hydrateMessage(r.id, userId)).filter(Boolean);

  const chat = db.prepare(`SELECT type FROM chats WHERE id = ?`).get(chatId) as { type: string } | undefined;
  if (chat?.type === 'channel' && ids.length > 0) {
    const stmt = db.prepare(`UPDATE messages SET views_count = views_count + 1 WHERE id = ? AND sender_id != ?`);
    for (const r of ids) {
      stmt.run(r.id, userId);
    }
  }

  res.json({ messages });
});

messagingRouter.post('/chats/:id/messages', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const chatId = Number(req.params.id);
  const member = db
    .prepare(`SELECT role, can_post FROM chat_members WHERE chat_id = ? AND user_id = ? AND is_banned = 0`)
    .get(chatId, userId) as any;

  if (!member) return res.status(403).json({ error: 'You are not a member of this chat.' });
  if (!member.can_post && member.role !== 'owner' && member.role !== 'admin') {
    return res.status(403).json({ error: 'Only channel administrators can publish posts.' });
  }

  const chat = db.prepare(`SELECT type FROM chats WHERE id = ?`).get(chatId) as { type: string };
  if (chat.type === 'private') {
    const peer = db.prepare(`SELECT user_id FROM chat_members WHERE chat_id = ? AND user_id != ?`).get(chatId, userId) as
      | { user_id: number }
      | undefined;
    if (peer) {
      const blocked = db
        .prepare(`SELECT 1 FROM blocked_users WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)`)
        .get(userId, peer.user_id, peer.user_id, userId);
      if (blocked) {
        return res.status(403).json({ error: 'Messaging is unavailable because one user blocked the other.' });
      }
    }
  }

  const body = req.body || {};
  const type = String(body.type || 'text');
  const allowedTypes = ['text', 'image', 'video', 'document', 'audio', 'voice', 'video_note', 'sticker', 'gif', 'location', 'poll'];
  if (!allowedTypes.includes(type)) {
    return res.status(400).json({ error: 'Unsupported message type.' });
  }

  const content = String(body.content || '').trim().slice(0, 4000);
  const mediaUrl = String(body.media_url || '').trim();
  const mediaName = String(body.media_name || '').trim().slice(0, 180);
  const mediaMime = String(body.media_mime || '').trim().slice(0, 100);
  const mediaSize = Number(body.media_size) || 0;
  const mediaDuration = Number(body.media_duration) || 0;
  const replyToId = body.reply_to_id ? Number(body.reply_to_id) : null;
  const forwardedFromId = body.forwarded_from_id ? Number(body.forwarded_from_id) : null;
  const forwardedFromName = String(body.forwarded_from_name || '').trim().slice(0, 80);
  const metadataJson = JSON.stringify(body.metadata || {});
  const scheduledFor = body.scheduled_for ? String(body.scheduled_for) : null;
  const clientMsgId = typeof body.client_msg_id === 'string' ? body.client_msg_id.trim().slice(0, 80) : '';

  if (type === 'text' && !content && !forwardedFromId) {
    return res.status(400).json({ error: 'Message content cannot be empty.' });
  }

  if (clientMsgId) {
    const existing = db
      .prepare(`SELECT id FROM messages WHERE chat_id = ? AND sender_id = ? AND client_msg_id = ? LIMIT 1`)
      .get(chatId, userId, clientMsgId) as { id: number } | undefined;
    if (existing) {
      return res.status(200).json({ message: hydrateMessage(existing.id, userId), deduplicated: true });
    }
  }

  const info = db
    .prepare(
      `INSERT INTO messages (chat_id, sender_id, type, content, media_url, media_name, media_mime, media_size, media_duration,
                             reply_to_id, forwarded_from_id, forwarded_from_name, metadata_json, scheduled_for, client_msg_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      chatId,
      userId,
      type,
      content,
      mediaUrl,
      mediaName,
      mediaMime,
      mediaSize,
      mediaDuration,
      replyToId,
      forwardedFromId,
      forwardedFromName,
      metadataJson,
      scheduledFor,
      clientMsgId || null
    );

  const msgId = Number(info.lastInsertRowid);
  db.prepare(`UPDATE chats SET updated_at = datetime('now') WHERE id = ?`).run(chatId);
  db.prepare(`UPDATE chat_members SET draft_text = '', last_read_message_id = ?, marked_unread = 0 WHERE chat_id = ? AND user_id = ?`).run(
    msgId,
    chatId,
    userId
  );

  const hydrated = hydrateMessage(msgId, userId);
  if (!scheduledFor) {
    sendToChatMembers(chatId, 'message:new', { chatId, message: hydrated });

    const peers = db
      .prepare(`SELECT user_id, is_muted FROM chat_members WHERE chat_id = ? AND user_id != ? AND is_banned = 0`)
      .all(chatId, userId) as { user_id: number; is_muted: number }[];
    for (const p of peers) {
      if (!p.is_muted && !isUserOnline(p.user_id)) {
        createNotification(p.user_id, 'message', req.authUser!.full_name, content || `[${type}]`, { chatId, messageId: msgId });
      }
    }
  }

  res.status(201).json({ message: hydrated });
});

messagingRouter.post('/chats/:id/read', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const chatId = Number(req.params.id);
  const upToId = Number(req.body?.messageId) || 0;

  const member = db.prepare(`SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?`).get(chatId, userId);
  if (!member) return res.status(403).json({ error: 'Access denied.' });

  const latestId =
    upToId ||
    ((db.prepare(`SELECT MAX(id) as maxId FROM messages WHERE chat_id = ? AND scheduled_for IS NULL`).get(chatId) as any)?.maxId || 0);

  db.prepare(`UPDATE chat_members SET last_read_message_id = MAX(last_read_message_id, ?), marked_unread = 0 WHERE chat_id = ? AND user_id = ?`).run(
    latestId,
    chatId,
    userId
  );

  const unreadMsgs = db
    .prepare(`SELECT id FROM messages WHERE chat_id = ? AND id <= ? AND sender_id != ?`)
    .all(chatId, latestId, userId) as { id: number }[];

  const stmt = db.prepare(`INSERT OR IGNORE INTO message_reads (message_id, user_id) VALUES (?, ?)`);
  for (const m of unreadMsgs) {
    stmt.run(m.id, userId);
  }

  sendToChatMembers(chatId, 'chat:read', { chatId, userId, lastReadMessageId: latestId }, userId);
  res.json({ success: true, lastReadMessageId: latestId });
});

messagingRouter.patch('/messages/:id', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const msgId = Number(req.params.id);
  const content = String(req.body?.content || '').trim().slice(0, 4000);
  if (!content) return res.status(400).json({ error: 'Message content cannot be empty.' });

  const msg = db.prepare(`SELECT * FROM messages WHERE id = ?`).get(msgId) as any;
  if (!msg || msg.sender_id !== userId || msg.deleted_for_all) {
    return res.status(403).json({ error: 'You can only edit your own active messages.' });
  }
  db.prepare(`UPDATE messages SET content = ?, is_edited = 1, updated_at = datetime('now') WHERE id = ?`).run(content, msgId);
  const hydrated = hydrateMessage(msgId, userId);
  sendToChatMembers(msg.chat_id, 'message:updated', { chatId: msg.chat_id, message: hydrated });
  res.json({ message: hydrated });
});

messagingRouter.delete('/messages/:id', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const msgId = Number(req.params.id);
  const scope = String(req.query.scope || req.body?.scope || 'me');

  const msg = db.prepare(`SELECT * FROM messages WHERE id = ?`).get(msgId) as any;
  if (!msg) return res.status(404).json({ error: 'Message not found.' });

  const member = db.prepare(`SELECT role, can_delete FROM chat_members WHERE chat_id = ? AND user_id = ?`).get(msg.chat_id, userId) as any;
  if (!member) return res.status(403).json({ error: 'Access denied.' });

  if (scope === 'everyone') {
    const canDeleteAll = msg.sender_id === userId || member.role === 'owner' || member.role === 'admin' || member.can_delete;
    if (!canDeleteAll) {
      return res.status(403).json({ error: 'You do not have permission to delete this message for everyone.' });
    }
    db.prepare(`UPDATE messages SET deleted_for_all = 1, content = '', media_url = '', updated_at = datetime('now') WHERE id = ?`).run(msgId);
    sendToChatMembers(msg.chat_id, 'message:deleted', { chatId: msg.chat_id, messageId: msgId, scope: 'everyone' });
  } else {
    db.prepare(`INSERT OR IGNORE INTO message_deletions (message_id, user_id) VALUES (?, ?)`).run(msgId, userId);
  }
  res.json({ success: true });
});

messagingRouter.post('/messages/:id/react', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const msgId = Number(req.params.id);
  const emoji = String(req.body?.emoji || '').trim().slice(0, 16);
  if (!emoji) return res.status(400).json({ error: 'Emoji is required.' });

  const msg = db.prepare(`SELECT chat_id FROM messages WHERE id = ?`).get(msgId) as { chat_id: number } | undefined;
  if (!msg) return res.status(404).json({ error: 'Message not found.' });
  const member = db.prepare(`SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ? AND is_banned = 0`).get(msg.chat_id, userId);
  if (!member) return res.status(403).json({ error: 'Access denied.' });

  const existing = db.prepare(`SELECT 1 FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?`).get(msgId, userId, emoji);
  if (existing) {
    db.prepare(`DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?`).run(msgId, userId, emoji);
  } else {
    db.prepare(`INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)`).run(msgId, userId, emoji);
  }

  const reactions = db
    .prepare(`SELECT emoji, COUNT(*) as count FROM message_reactions WHERE message_id = ? GROUP BY emoji`)
    .all(msgId);
  sendToChatMembers(msg.chat_id, 'message:reaction', { chatId: msg.chat_id, messageId: msgId, reactions });
  res.json({ reactions });
});

messagingRouter.post('/messages/:id/pin', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const msgId = Number(req.params.id);
  const msg = db.prepare(`SELECT chat_id, is_pinned FROM messages WHERE id = ?`).get(msgId) as any;
  if (!msg) return res.status(404).json({ error: 'Message not found.' });
  const member = db.prepare(`SELECT role FROM chat_members WHERE chat_id = ? AND user_id = ?`).get(msg.chat_id, userId) as any;
  if (!member) return res.status(403).json({ error: 'Access denied.' });

  const nextPin = msg.is_pinned ? 0 : 1;
  db.prepare(`UPDATE messages SET is_pinned = ? WHERE id = ?`).run(nextPin, msgId);
  const hydrated = hydrateMessage(msgId, userId);
  sendToChatMembers(msg.chat_id, 'message:updated', { chatId: msg.chat_id, message: hydrated });
  res.json({ is_pinned: Boolean(nextPin) });
});

messagingRouter.post('/messages/:id/vote', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const msgId = Number(req.params.id);
  const optionIndex = Number(req.body?.optionIndex);
  const msg = db.prepare(`SELECT chat_id, type FROM messages WHERE id = ?`).get(msgId) as any;
  if (!msg || msg.type !== 'poll') return res.status(404).json({ error: 'Poll not found.' });
  const member = db.prepare(`SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ? AND is_banned = 0`).get(msg.chat_id, userId);
  if (!member) return res.status(403).json({ error: 'Access denied.' });

  db.prepare(
    `INSERT INTO poll_votes (message_id, user_id, option_index) VALUES (?, ?, ?)
     ON CONFLICT(message_id, user_id) DO UPDATE SET option_index = excluded.option_index`
  ).run(msgId, userId, optionIndex);

  const hydrated = hydrateMessage(msgId, userId);
  sendToChatMembers(msg.chat_id, 'message:updated', { chatId: msg.chat_id, message: hydrated });
  res.json({ message: hydrated });
});

messagingRouter.get('/calls/ice-config', (_req, res) => {
  const iceServers: any[] = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
  const turnUrl = (process.env.TURN_SERVER_URL || '').trim();
  const turnUser = (process.env.TURN_USERNAME || '').trim();
  const turnCred = (process.env.TURN_CREDENTIAL || '').trim();
  const turnConfigured = Boolean(turnUrl && turnUser && turnCred);

  if (turnConfigured) {
    iceServers.push({
      urls: turnUrl,
      username: turnUser,
      credential: turnCred,
    });
  }

  res.json({
    iceServers,
    turnConfigured,
    missingCredentials: turnConfigured ? [] : ['TURN_SERVER_URL', 'TURN_USERNAME', 'TURN_CREDENTIAL'],
  });
});

messagingRouter.get('/calls/history', (req: AuthenticatedRequest, res) => {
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

messagingRouter.post('/calls', (req: AuthenticatedRequest, res) => {
  const platform = getPlatformSettings();
  if (!platform.calls_enabled) {
    return res.status(403).json({ error: 'Voice & video calls are currently disabled by platform administrators.' });
  }

  const callerId = req.authUser!.id;
  const calleeId = Number(req.body?.calleeId);
  const callType = req.body?.callType === 'video' ? 'video' : 'audio';
  const chatId = req.body?.chatId ? Number(req.body.chatId) : null;

  if (!Number.isInteger(calleeId) || calleeId === callerId) {
    return res.status(400).json({ error: 'Invalid call recipient.' });
  }
  const callee = db.prepare(`SELECT id, full_name, status FROM users WHERE id = ?`).get(calleeId) as any;
  if (!callee || callee.status !== 'approved') return res.status(404).json({ error: 'User not found.' });

  const blocked = db
    .prepare(`SELECT 1 FROM blocked_users WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)`)
    .get(callerId, calleeId, calleeId, callerId);
  if (blocked) return res.status(403).json({ error: 'Call blocked by user privacy settings.' });

  const info = db
    .prepare(`INSERT INTO calls (chat_id, caller_id, callee_id, call_type, status) VALUES (?, ?, ?, ?, 'ringing')`)
    .run(chatId, callerId, calleeId, callType);
  const callId = Number(info.lastInsertRowid);

  const peerOnline = isUserOnline(calleeId);
  if (!peerOnline) {
    db.prepare(`UPDATE calls SET status = 'missed', ended_at = datetime('now') WHERE id = ?`).run(callId);
    return res.status(409).json({
      error: `${callee.full_name} is currently offline and unreachable for live WebRTC calls.`,
      callId,
      peerOnline: false,
    });
  }

  sendToUser(calleeId, 'call:incoming', {
    callId,
    chatId,
    callType,
    caller: {
      id: callerId,
      full_name: req.authUser!.full_name,
      username: req.authUser!.username,
      avatar_url: req.authUser!.avatar_url,
    },
  });

  res.status(201).json({ callId, peerOnline: true });
});
