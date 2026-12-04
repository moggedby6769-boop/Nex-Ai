/**
 * Isolated PostgreSQL implementation of core chat message endpoints.
 * This router is not mounted until the complete API migration is verified.
 */
import { Router, type Request, type Response } from 'express';
import crypto from 'crypto';
import type { Pool } from 'pg';
import { createPostgresRequireAuth } from '../postgres-security.ts';
import { normalizeUsername } from '../auth-shared.ts';
import { withPostgresTransaction } from '../postgres.ts';
import { sendPostgresToChatMembers, sendPostgresToUser, isPostgresUserOnline } from '../postgres-realtime.ts';

async function hydratePostgresMessage(pool: Pool, messageId: number, viewerId: number) {
  const result = await pool.query(
    `SELECT m.*, u.full_name AS sender_name, u.username AS sender_username,
            u.avatar_url AS sender_avatar, u.is_verified AS sender_verified,
            u.is_premium AS sender_premium, u.avatar_decoration AS sender_decoration
     FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = $1 LIMIT 1`,
    [messageId],
  );
  const m = result.rows[0];
  if (!m) return null;

  let replyPreview: any = null;
  if (m.reply_to_id) {
    const reply = await pool.query(
      `SELECT m.id, m.content, m.type, u.full_name AS sender_name
       FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = $1 LIMIT 1`,
      [m.reply_to_id],
    );
    replyPreview = reply.rows[0] || null;
  }

  const [reactionsResult, readsResult] = await Promise.all([
    pool.query(
      `SELECT emoji, COUNT(*)::int AS count,
              MAX(CASE WHEN user_id = $1 THEN 1 ELSE 0 END) AS reacted_by_me
       FROM message_reactions WHERE message_id = $2 GROUP BY emoji`,
      [viewerId, messageId],
    ),
    pool.query('SELECT COUNT(*)::int AS count FROM message_reads WHERE message_id = $1 AND user_id <> $2', [messageId, m.sender_id]),
  ]);

  let metadata: any = {};
  try { metadata = JSON.parse(m.metadata_json || '{}'); } catch { metadata = {}; }
  let poll: any = null;
  if (m.type === 'poll') {
    const [votes, myVote] = await Promise.all([
      pool.query('SELECT option_index, COUNT(*)::int AS count FROM poll_votes WHERE message_id = $1 GROUP BY option_index', [messageId]),
      pool.query('SELECT option_index FROM poll_votes WHERE message_id = $1 AND user_id = $2 LIMIT 1', [messageId, viewerId]),
    ]);
    const options: string[] = Array.isArray(metadata.options) ? metadata.options : [];
    poll = {
      question: metadata.question || m.content,
      options: options.map((option, index) => ({
        text: option,
        votes: Number(votes.rows.find(row => Number(row.option_index) === index)?.count || 0),
      })),
      my_vote: myVote.rows[0] ? Number(myVote.rows[0].option_index) : null,
    };
  }
  if (m.type === 'gift' && metadata?.inventoryId) {
    const inventory = await pool.query(
      'SELECT is_opened, serial_number, owner_id FROM gift_inventory WHERE id = $1 LIMIT 1',
      [Number(metadata.inventoryId)],
    );
    if (inventory.rows[0]) {
      metadata.isOpened = Boolean(inventory.rows[0].is_opened);
      metadata.serialNumber = metadata.serialNumber || inventory.rows[0].serial_number;
      metadata.ownerId = Number(inventory.rows[0].owner_id);
    }
  }

  return {
    id: Number(m.id),
    chat_id: Number(m.chat_id),
    sender_id: Number(m.sender_id),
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
    media_size: Number(m.media_size || 0),
    media_duration: Number(m.media_duration || 0),
    reply_to_id: m.reply_to_id ? Number(m.reply_to_id) : null,
    reply_preview: replyPreview,
    forwarded_from_id: m.forwarded_from_id ? Number(m.forwarded_from_id) : null,
    forwarded_from_name: m.forwarded_from_name,
    metadata,
    poll,
    is_pinned: Boolean(m.is_pinned),
    is_edited: Boolean(m.is_edited),
    deleted_for_all: Boolean(m.deleted_for_all),
    scheduled_for: m.scheduled_for,
    views_count: Number(m.views_count || 0),
    reactions: reactionsResult.rows.map(row => ({
      emoji: row.emoji, count: Number(row.count), reacted_by_me: Boolean(row.reacted_by_me),
    })),
    is_read: Number(readsResult.rows[0]?.count || 0) > 0,
    client_msg_id: m.client_msg_id || metadata?.clientMsgId || null,
    created_at: m.created_at,
    updated_at: m.updated_at,
  };
}


function parsePostgresChatTheme(raw?: string) {
  if (!raw || raw === '{}') return null;
  try { const parsed = JSON.parse(raw); return Object.keys(parsed).length ? parsed : null; }
  catch { return null; }
}
function sanitizePostgresPublicUser(user: any, viewerId: number, isContact: boolean) {
  const own = Number(user.id) === viewerId;
  const canSeePhone = own || user.privacy_phone === 'everyone' || (user.privacy_phone === 'contacts' && isContact);
  const canSeePhoto = own || user.privacy_photo === 'everyone' || (user.privacy_photo === 'contacts' && isContact);
  const canSeeLastSeen = own || user.privacy_last_seen === 'everyone' || (user.privacy_last_seen === 'contacts' && isContact);
  const canSeeOnline = own || user.privacy_online === 'everyone' || (user.privacy_online === 'contacts' && isContact);
  let profileMusic: any = null;
  try { const parsed = JSON.parse(user.profile_music_json || '{}'); if (parsed?.title) profileMusic = parsed; } catch { profileMusic = null; }
  return {
    id: Number(user.id), username: user.username, full_name: user.full_name, bio: user.bio || '',
    avatar_url: canSeePhoto ? user.avatar_url || '' : '', phone: canSeePhone ? user.phone : null,
    role: user.role, status: user.status, is_verified: Boolean(user.is_verified), is_premium: Boolean(user.is_premium),
    avatar_decoration: user.avatar_decoration || 'none', profile_theme: user.profile_theme || 'graphite',
    emoji_status: user.emoji_status || '', profile_color: user.profile_color || 'bronze',
    profile_music: profileMusic, last_seen_at: canSeeLastSeen ? user.last_seen_at : null, can_see_online: canSeeOnline,
  };
}
async function buildPostgresChatSummary(pool: Pool, row: any, viewerId: number) {
  let title = row.title;
  let avatarUrl = row.avatar_url || '';
  let peer: any = null;
  if (row.type === 'private') {
    const peerResult = await pool.query(
      `SELECT u.*, EXISTS(SELECT 1 FROM contacts ct WHERE ct.user_id = $1 AND ct.contact_id = u.id) AS is_contact
       FROM chat_members cm JOIN users u ON u.id = cm.user_id
       WHERE cm.chat_id = $2 AND cm.user_id <> $1 LIMIT 1`,
      [viewerId, row.id],
    );
    if (peerResult.rows[0]) {
      const peerRow = peerResult.rows[0];
      peer = { ...sanitizePostgresPublicUser(peerRow, viewerId, Boolean(peerRow.is_contact)), online: false };
      title = peer.full_name;
      avatarUrl = peer.avatar_url;
    }
  }
  const [lastResult, unreadResult, memberResult, pinnedResult] = await Promise.all([
    pool.query(
      `SELECT m.*, u.full_name AS sender_name FROM messages m JOIN users u ON u.id = m.sender_id
       WHERE m.chat_id = $1 AND m.scheduled_for IS NULL
         AND NOT EXISTS (SELECT 1 FROM message_deletions md WHERE md.message_id = m.id AND md.user_id = $2)
       ORDER BY m.created_at DESC, m.id DESC LIMIT 1`,
      [row.id, viewerId],
    ),
    pool.query(
      `SELECT COUNT(*)::int AS count FROM messages m
       WHERE m.chat_id = $1 AND m.sender_id <> $2 AND m.scheduled_for IS NULL AND m.deleted_for_all = 0
         AND m.id > $3 AND NOT EXISTS (SELECT 1 FROM message_deletions md WHERE md.message_id = m.id AND md.user_id = $2)`,
      [row.id, viewerId, row.last_read_message_id || 0],
    ),
    pool.query('SELECT COUNT(*)::int AS count FROM chat_members WHERE chat_id = $1 AND is_banned = 0', [row.id]),
    pool.query('SELECT id, content, type FROM messages WHERE chat_id = $1 AND is_pinned = 1 AND deleted_for_all = 0 ORDER BY id DESC LIMIT 1', [row.id]),
  ]);
  const last = lastResult.rows[0];
  let lastRead = false;
  if (last && Number(last.sender_id) === viewerId) {
    const read = await pool.query('SELECT 1 FROM message_reads WHERE message_id = $1 AND user_id <> $2 LIMIT 1', [last.id, viewerId]);
    lastRead = Boolean(read.rows[0]);
  }
  const unreadCount = Number(unreadResult.rows[0]?.count || 0);
  return {
    id: Number(row.id), type: row.type, title, description: row.description || '', avatar_url: avatarUrl,
    username: row.username || null, is_public: Boolean(row.is_public), invite_code: row.invite_code || null,
    my_role: row.my_role, can_post: Boolean(row.can_post), can_delete: Boolean(row.can_delete),
    can_ban: Boolean(row.can_ban), can_invite: Boolean(row.can_invite), is_pinned: Boolean(row.is_pinned),
    is_archived: Boolean(row.is_archived), is_muted: Boolean(row.is_muted), marked_unread: Boolean(row.marked_unread),
    draft_text: row.draft_text || '', chat_theme: parsePostgresChatTheme(row.chat_theme_json),
    last_read_message_id: Number(row.last_read_message_id || 0),
    unread_count: row.marked_unread && unreadCount === 0 ? 1 : unreadCount,
    member_count: Number(memberResult.rows[0]?.count || 0), comments_enabled: Boolean(row.comments_enabled), peer,
    pinned_message: pinnedResult.rows[0] || null,
    last_message: last ? {
      id: Number(last.id), type: last.type, content: last.deleted_for_all ? 'Message deleted' : last.content,
      sender_id: Number(last.sender_id), sender_name: last.sender_name, created_at: last.created_at, is_read: lastRead,
    } : null,
    updated_at: last?.created_at || row.updated_at,
  };
}
const POSTGRES_CHAT_SELECT = `
  c.*, cm.role AS my_role, cm.can_post, cm.can_delete, cm.can_ban, cm.can_invite,
  cm.is_pinned, cm.is_archived, cm.is_muted, cm.marked_unread, cm.draft_text,
  cm.chat_theme_json, cm.last_read_message_id
`;

export function createPostgresMessagingRouter(pool: Pool) {
  const router = Router();
  router.use(createPostgresRequireAuth(pool));


  router.get('/chats', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    try {
      const result = await pool.query(`SELECT ${POSTGRES_CHAT_SELECT} FROM chats c JOIN chat_members cm ON cm.chat_id = c.id WHERE cm.user_id = $1 AND cm.is_banned = 0`, [userId]);
      const chats = await Promise.all(result.rows.map(row => buildPostgresChatSummary(pool, row, userId)));
      chats.sort((a, b) => a.is_pinned !== b.is_pinned ? (a.is_pinned ? -1 : 1) : String(b.updated_at).localeCompare(String(a.updated_at)));
      return res.json({ chats });
    } catch {
      console.error('NEX PostgreSQL chat list failed.');
      return res.status(503).json({ error: 'Chat list is temporarily unavailable.' });
    }
  });

  router.get('/chats/saved', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    try {
      const result = await pool.query(`SELECT ${POSTGRES_CHAT_SELECT} FROM chats c JOIN chat_members cm ON cm.chat_id = c.id WHERE c.type = 'saved' AND cm.user_id = $1 LIMIT 1`, [userId]);
      if (!result.rows[0]) return res.status(404).json({ error: 'Saved Messages not found.' });
      return res.json({ chat: await buildPostgresChatSummary(pool, result.rows[0], userId) });
    } catch { return res.status(503).json({ error: 'Saved Messages are temporarily unavailable.' }); }
  });

  router.post('/chats/private', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const targetUserId = Number(req.body?.userId);
    if (!Number.isSafeInteger(targetUserId) || targetUserId < 1 || targetUserId === userId) return res.status(400).json({ error: 'Invalid recipient user ID.' });
    try {
      const target = await pool.query('SELECT id, status FROM users WHERE id = $1 LIMIT 1', [targetUserId]);
      if (!target.rows[0] || target.rows[0].status !== 'approved') return res.status(404).json({ error: 'User not found.' });
      const existing = await pool.query(
        `SELECT c.id FROM chats c
         JOIN chat_members cm1 ON cm1.chat_id = c.id AND cm1.user_id = $1
         JOIN chat_members cm2 ON cm2.chat_id = c.id AND cm2.user_id = $2
         WHERE c.type = 'private' LIMIT 1`,
        [userId, targetUserId],
      );
      let chatId = existing.rows[0] ? Number(existing.rows[0].id) : 0;
      if (!chatId) {
        chatId = await withPostgresTransaction(pool, async client => {
          const created = await client.query("INSERT INTO chats (type, title, created_by) VALUES ('private', '', $1) RETURNING id", [userId]);
          const id = Number(created.rows[0].id);
          await client.query("INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete) VALUES ($1, $2, 'member', 1, 1), ($1, $3, 'member', 1, 1)", [id, userId, targetUserId]);
          return id;
        });
      }
      const row = await pool.query(`SELECT ${POSTGRES_CHAT_SELECT} FROM chats c JOIN chat_members cm ON cm.chat_id = c.id WHERE c.id = $1 AND cm.user_id = $2 LIMIT 1`, [chatId, userId]);
      return res.json({ chat: await buildPostgresChatSummary(pool, row.rows[0], userId) });
    } catch {
      console.error('NEX PostgreSQL private chat creation failed.');
      return res.status(503).json({ error: 'Private chat could not be created.' });
    }
  });


  router.post('/chats/group', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const actorName = String((req as any).authUser.full_name || 'A user');
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim().slice(0, 300);
    const avatarUrl = String(req.body?.avatar_url || '').trim();
    const isPublic = req.body?.is_public ? 1 : 0;
    const memberIds: number[] = Array.isArray(req.body?.memberIds) ? req.body.memberIds.map(Number) : [];
    if (title.length < 2 || title.length > 80) return res.status(400).json({ error: 'Group name must be 2–80 characters.' });
    const inviteCode = crypto.randomBytes(6).toString('hex');
    try {
      const chatId = await withPostgresTransaction(pool, async client => {
        const created = await client.query(
          "INSERT INTO chats (type, title, description, avatar_url, is_public, invite_code, created_by) VALUES ('group', $1, $2, $3, $4, $5, $6) RETURNING id",
          [title, description, avatarUrl, isPublic, inviteCode, userId],
        );
        const id = Number(created.rows[0].id);
        await client.query(
          "INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete, can_ban, can_invite) VALUES ($1, $2, 'owner', 1, 1, 1, 1)",
          [id, userId],
        );
        for (const targetId of [...new Set(memberIds)]) {
          if (!Number.isSafeInteger(targetId) || targetId < 1 || targetId === userId) continue;
          const exists = await client.query("SELECT 1 FROM users WHERE id = $1 AND status = 'approved'", [targetId]);
          if (exists.rows[0]) {
            await client.query(
              "INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete, can_ban, can_invite) VALUES ($1, $2, 'member', 1, 0, 0, 1) ON CONFLICT (chat_id, user_id) DO NOTHING",
              [id, targetId],
            );
          }
        }
        await client.query(
          "INSERT INTO messages (chat_id, sender_id, type, content) VALUES ($1, $2, 'system', $3)",
          [id, userId, `${actorName} created group "${title}"`],
        );
        return id;
      });
      const row = await pool.query(`SELECT ${POSTGRES_CHAT_SELECT} FROM chats c JOIN chat_members cm ON cm.chat_id = c.id WHERE c.id = $1 AND cm.user_id = $2`, [chatId, userId]);
      return res.status(201).json({ chat: await buildPostgresChatSummary(pool, row.rows[0], userId) });
    } catch {
      console.error('NEX PostgreSQL group creation failed.');
      return res.status(503).json({ error: 'Group could not be created.' });
    }
  });

  router.post('/chats/channel', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim().slice(0, 300);
    const avatarUrl = String(req.body?.avatar_url || '').trim();
    const isPublic = req.body?.is_public ? 1 : 0;
    const username = req.body?.username ? normalizeUsername(String(req.body.username)) : null;
    if (title.length < 2 || title.length > 80) return res.status(400).json({ error: 'Channel name must be 2–80 characters.' });
    if (isPublic && !username) return res.status(400).json({ error: 'Public channels require a valid @username.' });
    const inviteCode = crypto.randomBytes(6).toString('hex');
    try {
      const created = await withPostgresTransaction(pool, async client => {
        const result = await client.query(
          "INSERT INTO chats (type, title, description, avatar_url, username, is_public, invite_code, created_by) VALUES ('channel', $1, $2, $3, $4, $5, $6, $7) RETURNING id",
          [title, description, avatarUrl, username, isPublic, inviteCode, userId],
        );
        const id = Number(result.rows[0].id);
        await client.query(
          "INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete, can_ban, can_invite) VALUES ($1, $2, 'owner', 1, 1, 1, 1)",
          [id, userId],
        );
        await client.query("INSERT INTO messages (chat_id, sender_id, type, content) VALUES ($1, $2, 'system', $3)", [id, userId, `Channel "${title}" created`]);
        return id;
      });
      const row = await pool.query(`SELECT ${POSTGRES_CHAT_SELECT} FROM chats c JOIN chat_members cm ON cm.chat_id = c.id WHERE c.id = $1 AND cm.user_id = $2`, [created, userId]);
      return res.status(201).json({ chat: await buildPostgresChatSummary(pool, row.rows[0], userId) });
    } catch (error: any) {
      if (error?.code === '23505') return res.status(409).json({ error: 'Channel username is already taken.' });
      console.error('NEX PostgreSQL channel creation failed.');
      return res.status(503).json({ error: 'Channel could not be created.' });
    }
  });


  router.get('/channels/discover', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    try {
      const result = await pool.query(
        `SELECT c.id, c.type, c.title, c.description, c.avatar_url, c.username, c.invite_code,
          (SELECT COUNT(*)::int FROM chat_members cm WHERE cm.chat_id = c.id AND cm.is_banned = 0) AS member_count,
          EXISTS(SELECT 1 FROM chat_members cm WHERE cm.chat_id = c.id AND cm.user_id = $1 AND cm.is_banned = 0) AS is_subscribed
         FROM chats c WHERE c.is_public = 1 AND c.type IN ('channel', 'group')
         ORDER BY member_count DESC LIMIT 40`,
        [userId],
      );
      return res.json({ items: result.rows.map(row => ({ ...row, id: Number(row.id), member_count: Number(row.member_count), is_subscribed: Boolean(row.is_subscribed) })) });
    } catch { return res.status(503).json({ error: 'Community discovery is temporarily unavailable.' }); }
  });

  router.post('/chats/:id/subscribe', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const chatId = Number(req.params.id);
    if (!Number.isSafeInteger(chatId) || chatId < 1) return res.status(400).json({ error: 'Invalid chat ID.' });
    try {
      const found = await pool.query("SELECT * FROM chats WHERE id = $1 AND type IN ('channel', 'group') LIMIT 1", [chatId]);
      const chat = found.rows[0];
      if (!chat) return res.status(404).json({ error: 'Channel or group not found.' });
      const existing = await pool.query('SELECT is_banned FROM chat_members WHERE chat_id = $1 AND user_id = $2 LIMIT 1', [chatId, userId]);
      if (existing.rows[0]?.is_banned) return res.status(403).json({ error: 'You are banned from this community.' });
      if (!chat.is_public && !existing.rows[0]) return res.status(403).json({ error: 'Private community requires an invite link.' });
      const role = chat.type === 'channel' ? 'subscriber' : 'member';
      const canPost = chat.type === 'channel' ? 0 : 1;
      await pool.query(
        'INSERT INTO chat_members (chat_id, user_id, role, can_post) VALUES ($1, $2, $3, $4) ON CONFLICT (chat_id, user_id) DO NOTHING',
        [chatId, userId, role, canPost],
      );
      const row = await pool.query(`SELECT ${POSTGRES_CHAT_SELECT} FROM chats c JOIN chat_members cm ON cm.chat_id = c.id WHERE c.id = $1 AND cm.user_id = $2`, [chatId, userId]);
      return res.json({ chat: await buildPostgresChatSummary(pool, row.rows[0], userId) });
    } catch { return res.status(503).json({ error: 'Could not join this community.' }); }
  });

  router.post('/chats/:id/unsubscribe', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const chatId = Number(req.params.id);
    if (!Number.isSafeInteger(chatId) || chatId < 1) return res.status(400).json({ error: 'Invalid chat ID.' });
    try {
      const member = await pool.query('SELECT role FROM chat_members WHERE chat_id = $1 AND user_id = $2 LIMIT 1', [chatId, userId]);
      if (!member.rows[0]) return res.status(404).json({ error: 'Not a member.' });
      if (member.rows[0].role === 'owner') return res.status(400).json({ error: 'Owner cannot leave without deleting or transferring ownership.' });
      await pool.query('DELETE FROM chat_members WHERE chat_id = $1 AND user_id = $2', [chatId, userId]);
      return res.json({ success: true });
    } catch { return res.status(503).json({ error: 'Could not leave this community.' }); }
  });

  router.post('/chats/join/:code', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const code = String(req.params.code || '').trim();
    try {
      const found = await pool.query('SELECT * FROM chats WHERE invite_code = $1 LIMIT 1', [code]);
      const chat = found.rows[0];
      if (!chat) return res.status(404).json({ error: 'Invalid or expired invite link.' });
      const existing = await pool.query('SELECT is_banned FROM chat_members WHERE chat_id = $1 AND user_id = $2 LIMIT 1', [chat.id, userId]);
      if (existing.rows[0]?.is_banned) return res.status(403).json({ error: 'You are banned from this chat.' });
      const role = chat.type === 'channel' ? 'subscriber' : 'member';
      const canPost = chat.type === 'channel' ? 0 : 1;
      await pool.query(
        'INSERT INTO chat_members (chat_id, user_id, role, can_post) VALUES ($1, $2, $3, $4) ON CONFLICT (chat_id, user_id) DO NOTHING',
        [chat.id, userId, role, canPost],
      );
      const row = await pool.query(`SELECT ${POSTGRES_CHAT_SELECT} FROM chats c JOIN chat_members cm ON cm.chat_id = c.id WHERE c.id = $1 AND cm.user_id = $2`, [chat.id, userId]);
      return res.json({ chat: await buildPostgresChatSummary(pool, row.rows[0], userId) });
    } catch { return res.status(503).json({ error: 'Could not join using this invite link.' }); }
  });


  router.patch('/chats/:id/preferences', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const chatId = Number(req.params.id);
    const body = req.body || {};
    try {
      const member = await pool.query('SELECT 1 FROM chat_members WHERE chat_id = $1 AND user_id = $2 AND is_banned = 0', [chatId, userId]);
      if (!member.rows[0]) return res.status(404).json({ error: 'Chat not found.' });
      const allowed = ['is_pinned', 'is_archived', 'is_muted', 'marked_unread'] as const;
      const updates: string[] = [];
      const values: any[] = [];
      for (const field of allowed) {
        if (typeof body[field] === 'boolean') {
          values.push(body[field] ? 1 : 0);
          updates.push(`${field} = ${values.length}`);
        }
      }
      if (typeof body.draft_text === 'string') {
        values.push(body.draft_text.slice(0, 2000));
        updates.push(`draft_text = ${values.length}`);
      }
      if (updates.length) {
        values.push(chatId, userId);
        await pool.query(`UPDATE chat_members SET ${updates.join(', ')} WHERE chat_id = ${values.length - 1} AND user_id = ${values.length}`, values);
      }
      return res.json({ success: true });
    } catch { return res.status(503).json({ error: 'Chat preferences could not be saved.' }); }
  });

  router.patch('/chats/:id/customization', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const chatId = Number(req.params.id);
    const body = req.body || {};
    try {
      const member = await pool.query('SELECT chat_theme_json FROM chat_members WHERE chat_id = $1 AND user_id = $2 AND is_banned = 0', [chatId, userId]);
      if (!member.rows[0]) return res.status(404).json({ error: 'Chat not found.' });
      if (body.reset) {
        await pool.query("UPDATE chat_members SET chat_theme_json = '{}' WHERE chat_id = $1 AND user_id = $2", [chatId, userId]);
        return res.json({ success: true, chat_theme: null });
      }
      const previous = parsePostgresChatTheme(member.rows[0].chat_theme_json) || {};
      const next: Record<string, any> = { ...previous };
      if (typeof body.presetName === 'string') next.presetName = body.presetName.slice(0, 40);
      if (typeof body.wallpaperPreset === 'string') next.wallpaperPreset = body.wallpaperPreset.slice(0, 60);
      if (typeof body.customWallpaperUrl === 'string') {
        const url = body.customWallpaperUrl.trim();
        if (!url || url.startsWith('/api/media/') || url.startsWith('/src/assets/')) next.customWallpaperUrl = url;
      }
      for (const field of ['outgoingColor', 'incomingColor', 'accentColor']) {
        if (typeof body[field] === 'string' && /^#[0-9a-fA-F]{6}$/.test(body[field])) next[field] = body[field];
        else if (body[field] === '') delete next[field];
      }
      if (typeof body.bubbleStyle === 'string' && ['rounded', 'sharp', 'minimal', 'glass'].includes(body.bubbleStyle)) next.bubbleStyle = body.bubbleStyle;
      const bounded: Record<string, [number, number]> = {
        textSize: [12, 20], wallpaperBlur: [0, 24], wallpaperBrightness: [30, 140],
        wallpaperScale: [100, 250], wallpaperOffsetX: [-100, 100], wallpaperOffsetY: [-100, 100],
      };
      for (const [field, [min, max]] of Object.entries(bounded)) {
        if (typeof body[field] === 'number' && Number.isFinite(body[field])) next[field] = Math.max(min, Math.min(max, Math.round(body[field])));
      }
      if (typeof body.wallpaperParallax === 'boolean') next.wallpaperParallax = body.wallpaperParallax;
      await pool.query('UPDATE chat_members SET chat_theme_json = $1 WHERE chat_id = $2 AND user_id = $3', [JSON.stringify(next), chatId, userId]);
      return res.json({ success: true, chat_theme: next });
    } catch { return res.status(503).json({ error: 'Chat customization could not be saved.' }); }
  });

  router.delete('/chats/:id', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const chatId = Number(req.params.id);
    try {
      const chatResult = await pool.query('SELECT type FROM chats WHERE id = $1 LIMIT 1', [chatId]);
      const chat = chatResult.rows[0];
      if (!chat) return res.status(404).json({ error: 'Chat not found.' });
      if (chat.type === 'saved') return res.status(400).json({ error: 'Saved Messages cannot be deleted.' });
      const member = await pool.query('SELECT role FROM chat_members WHERE chat_id = $1 AND user_id = $2 LIMIT 1', [chatId, userId]);
      if (!member.rows[0]) return res.status(404).json({ error: 'Chat not found.' });
      if (chat.type === 'private') {
        await withPostgresTransaction(pool, async client => {
          await client.query(
            'INSERT INTO message_deletions (message_id, user_id) SELECT id, $2 FROM messages WHERE chat_id = $1 ON CONFLICT (message_id, user_id) DO NOTHING',
            [chatId, userId],
          );
          await client.query('UPDATE chat_members SET is_archived = 1 WHERE chat_id = $1 AND user_id = $2', [chatId, userId]);
        });
        return res.json({ success: true });
      }
      if (member.rows[0].role === 'owner') await pool.query('DELETE FROM chats WHERE id = $1', [chatId]);
      else await pool.query('DELETE FROM chat_members WHERE chat_id = $1 AND user_id = $2', [chatId, userId]);
      return res.json({ success: true });
    } catch { return res.status(503).json({ error: 'Chat could not be deleted.' }); }
  });

  router.get('/chats/:id/details', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const chatId = Number(req.params.id);
    try {
      const member = await pool.query('SELECT 1 FROM chat_members WHERE chat_id = $1 AND user_id = $2 AND is_banned = 0', [chatId, userId]);
      if (!member.rows[0]) return res.status(403).json({ error: 'Access denied.' });
      const [chat, members, media] = await Promise.all([
        pool.query('SELECT * FROM chats WHERE id = $1', [chatId]),
        pool.query(
          `SELECT cm.user_id, cm.role, cm.can_post, cm.can_delete, cm.can_ban, cm.can_invite, cm.is_banned, cm.joined_at,
                  u.full_name, u.username, u.avatar_url, u.is_verified, u.is_premium
           FROM chat_members cm JOIN users u ON u.id = cm.user_id
           WHERE cm.chat_id = $1
           ORDER BY CASE cm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.full_name ASC`,
          [chatId],
        ),
        pool.query(
          `SELECT id, type, media_url, media_name, media_size, created_at FROM messages
           WHERE chat_id = $1 AND deleted_for_all = 0 AND type IN ('image', 'video', 'document', 'audio', 'voice', 'video_note')
             AND NOT EXISTS (SELECT 1 FROM message_deletions md WHERE md.message_id = messages.id AND md.user_id = $2)
           ORDER BY created_at DESC LIMIT 60`,
          [chatId, userId],
        ),
      ]);
      return res.json({
        chat: chat.rows[0],
        members: members.rows.map(row => ({
          ...row, user_id: Number(row.user_id), is_verified: Boolean(row.is_verified),
          is_premium: Boolean(row.is_premium), online: false,
        })),
        media: media.rows.map(row => ({ ...row, id: Number(row.id), media_size: Number(row.media_size || 0) })),
      });
    } catch { return res.status(503).json({ error: 'Chat details are temporarily unavailable.' }); }
  });

  router.patch('/chats/:id', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const chatId = Number(req.params.id);
    const body = req.body || {};
    try {
      const member = await pool.query('SELECT role FROM chat_members WHERE chat_id = $1 AND user_id = $2', [chatId, userId]);
      if (!member.rows[0] || !['owner', 'admin'].includes(member.rows[0].role)) {
        return res.status(403).json({ error: 'Only group or channel admins can edit settings.' });
      }
      const updates: string[] = [];
      const values: any[] = [];
      const add = (column: string, value: any) => { values.push(value); updates.push(`${column} = ${values.length}`); };
      if (typeof body.title === 'string' && body.title.trim().length >= 2) add('title', body.title.trim().slice(0, 80));
      if (typeof body.description === 'string') add('description', body.description.trim().slice(0, 300));
      if (typeof body.avatar_url === 'string') add('avatar_url', body.avatar_url.trim());
      if (typeof body.is_public === 'boolean') add('is_public', body.is_public ? 1 : 0);
      if (typeof body.comments_enabled === 'boolean') add('comments_enabled', body.comments_enabled ? 1 : 0);
      if (updates.length) {
        values.push(chatId);
        await pool.query(`UPDATE chats SET ${updates.join(', ')}, updated_at = NOW()::text WHERE id = ${values.length}`, values);
      }
      return res.json({ success: true });
    } catch { return res.status(503).json({ error: 'Chat settings could not be updated.' }); }
  });

  router.post('/chats/:id/members', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const chatId = Number(req.params.id);
    const targetUserId = Number(req.body?.userId);
    try {
      const actor = await pool.query('SELECT role, can_invite FROM chat_members WHERE chat_id = $1 AND user_id = $2', [chatId, userId]);
      if (!actor.rows[0] || (!actor.rows[0].can_invite && !['owner', 'admin'].includes(actor.rows[0].role))) {
        return res.status(403).json({ error: 'You do not have permission to invite members.' });
      }
      const chatResult = await pool.query("SELECT type, title FROM chats WHERE id = $1", [chatId]);
      const chat = chatResult.rows[0];
      if (!chat || !['group', 'channel'].includes(chat.type)) return res.status(400).json({ error: 'Can only add members to groups or channels.' });
      const target = await pool.query("SELECT id FROM users WHERE id = $1 AND status = 'approved'", [targetUserId]);
      if (!target.rows[0]) return res.status(404).json({ error: 'User not found.' });
      const role = chat.type === 'channel' ? 'subscriber' : 'member';
      const canPost = chat.type === 'channel' ? 0 : 1;
      await pool.query(
        `INSERT INTO chat_members (chat_id, user_id, role, can_post, is_banned) VALUES ($1, $2, $3, $4, 0)
         ON CONFLICT (chat_id, user_id) DO UPDATE SET is_banned = 0`,
        [chatId, targetUserId, role, canPost],
      );
      return res.json({ success: true });
    } catch { return res.status(503).json({ error: 'Member could not be added.' }); }
  });

  router.patch('/chats/:id/members/:targetId', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const chatId = Number(req.params.id);
    const targetId = Number(req.params.targetId);
    const body = req.body || {};
    try {
      const actor = await pool.query('SELECT role, can_ban FROM chat_members WHERE chat_id = $1 AND user_id = $2', [chatId, userId]);
      if (!actor.rows[0] || (actor.rows[0].role !== 'owner' && actor.rows[0].role !== 'admin' && !actor.rows[0].can_ban)) {
        return res.status(403).json({ error: 'Insufficient permissions.' });
      }
      const target = await pool.query('SELECT role FROM chat_members WHERE chat_id = $1 AND user_id = $2', [chatId, targetId]);
      if (!target.rows[0] || target.rows[0].role === 'owner') return res.status(400).json({ error: 'Cannot modify chat owner.' });
      if (body.remove) {
        await pool.query('DELETE FROM chat_members WHERE chat_id = $1 AND user_id = $2', [chatId, targetId]);
        return res.json({ success: true });
      }
      if (typeof body.role === 'string' && ['admin', 'member', 'subscriber'].includes(body.role) && actor.rows[0].role === 'owner') {
        const admin = body.role === 'admin' ? 1 : 0;
        await pool.query(
          'UPDATE chat_members SET role = $1, can_post = $2, can_delete = $3, can_ban = $4, can_invite = 1 WHERE chat_id = $5 AND user_id = $6',
          [body.role, admin, admin, admin, chatId, targetId],
        );
      }
      if (typeof body.is_banned === 'boolean') await pool.query('UPDATE chat_members SET is_banned = $1 WHERE chat_id = $2 AND user_id = $3', [body.is_banned ? 1 : 0, chatId, targetId]);
      if (typeof body.can_post === 'boolean') await pool.query('UPDATE chat_members SET can_post = $1 WHERE chat_id = $2 AND user_id = $3', [body.can_post ? 1 : 0, chatId, targetId]);
      return res.json({ success: true });
    } catch { return res.status(503).json({ error: 'Member permissions could not be updated.' }); }
  });

  router.get('/chats/:id/messages', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const chatId = Number(req.params.id);
    const search = String(req.query.q || '').trim().slice(0, 200);
    const limit = Math.max(1, Math.min(Number(req.query.limit) || 60, 100));
    const beforeId = Number(req.query.beforeId) || 0;
    if (!Number.isSafeInteger(chatId) || chatId < 1) return res.status(400).json({ error: 'Invalid chat ID.' });
    try {
      const member = await pool.query(
        'SELECT role FROM chat_members WHERE chat_id = $1 AND user_id = $2 AND is_banned = 0 LIMIT 1',
        [chatId, userId],
      );
      if (!member.rows[0]) return res.status(403).json({ error: 'You are not a member of this chat.' });

      const params: any[] = [chatId, userId, userId];
      let sql = `SELECT id FROM messages
        WHERE chat_id = $1 AND (scheduled_for IS NULL OR sender_id = $2)
          AND NOT EXISTS (SELECT 1 FROM message_deletions md WHERE md.message_id = messages.id AND md.user_id = $3)`;
      if (search) { params.push(`%${search}%`); sql += ` AND content ILIKE $${params.length}`; }
      if (beforeId > 0) { params.push(beforeId); sql += ` AND id < $${params.length}`; }
      params.push(limit);
      sql += ` ORDER BY id DESC LIMIT $${params.length}`;
      const ids = await pool.query(sql, params);
      const ordered = ids.rows.reverse();
      const messages = await Promise.all(ordered.map(row => hydratePostgresMessage(pool, Number(row.id), userId)));
      const chat = await pool.query('SELECT type FROM chats WHERE id = $1', [chatId]);
      if (chat.rows[0]?.type === 'channel' && ordered.length) {
        await pool.query(
          'UPDATE messages SET views_count = views_count + 1 WHERE id = ANY($1::bigint[]) AND sender_id <> $2',
          [ordered.map(row => Number(row.id)), userId],
        );
      }
      return res.json({ messages: messages.filter(Boolean) });
    } catch {
      console.error('NEX PostgreSQL message history failed.');
      return res.status(503).json({ error: 'Message history is temporarily unavailable.' });
    }
  });

  router.post('/chats/:id/messages', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const chatId = Number(req.params.id);
    if (!Number.isSafeInteger(chatId) || chatId < 1) return res.status(400).json({ error: 'Invalid chat ID.' });
    const body = req.body || {};
    try {
      const memberResult = await pool.query(
        'SELECT role, can_post FROM chat_members WHERE chat_id = $1 AND user_id = $2 AND is_banned = 0 LIMIT 1',
        [chatId, userId],
      );
      const member = memberResult.rows[0];
      if (!member) return res.status(403).json({ error: 'You are not a member of this chat.' });
      if (!member.can_post && member.role !== 'owner' && member.role !== 'admin') {
        return res.status(403).json({ error: 'Only channel administrators can publish posts.' });
      }
      const chatResult = await pool.query('SELECT type FROM chats WHERE id = $1 LIMIT 1', [chatId]);
      const chat = chatResult.rows[0];
      if (!chat) return res.status(404).json({ error: 'Chat not found.' });
      if (chat.type === 'private') {
        const peer = await pool.query('SELECT user_id FROM chat_members WHERE chat_id = $1 AND user_id <> $2 LIMIT 1', [chatId, userId]);
        if (peer.rows[0]) {
          const blocked = await pool.query(
            'SELECT 1 FROM blocked_users WHERE (user_id = $1 AND blocked_id = $2) OR (user_id = $2 AND blocked_id = $1) LIMIT 1',
            [userId, peer.rows[0].user_id],
          );
          if (blocked.rows[0]) return res.status(403).json({ error: 'Messaging is unavailable because one user blocked the other.' });
        }
      }

      const type = String(body.type || 'text');
      const allowedTypes = ['text', 'image', 'video', 'document', 'audio', 'voice', 'video_note', 'sticker', 'gif', 'location', 'poll'];
      if (!allowedTypes.includes(type)) return res.status(400).json({ error: 'Unsupported message type.' });
      const content = String(body.content || '').trim().slice(0, 4000);
      const mediaUrl = String(body.media_url || '').trim();
      const mediaName = String(body.media_name || '').trim().slice(0, 180);
      const mediaMime = String(body.media_mime || '').trim().slice(0, 100);
      const mediaSize = Math.max(0, Number(body.media_size) || 0);
      const mediaDuration = Math.max(0, Number(body.media_duration) || 0);
      const replyToId = body.reply_to_id ? Number(body.reply_to_id) : null;
      const forwardedFromId = body.forwarded_from_id ? Number(body.forwarded_from_id) : null;
      const forwardedFromName = String(body.forwarded_from_name || '').trim().slice(0, 80);
      const metadataJson = JSON.stringify(body.metadata || {});
      const scheduledFor = body.scheduled_for ? String(body.scheduled_for) : null;
      const clientMsgId = typeof body.client_msg_id === 'string' ? body.client_msg_id.trim().slice(0, 80) : '';
      if (type === 'text' && !content && !forwardedFromId) return res.status(400).json({ error: 'Message content cannot be empty.' });
      if (replyToId) {
        const reply = await pool.query('SELECT 1 FROM messages WHERE id = $1 AND chat_id = $2 LIMIT 1', [replyToId, chatId]);
        if (!reply.rows[0]) return res.status(400).json({ error: 'Reply target is not in this chat.' });
      }
      if (clientMsgId) {
        const existing = await pool.query(
          'SELECT id FROM messages WHERE chat_id = $1 AND sender_id = $2 AND client_msg_id = $3 LIMIT 1',
          [chatId, userId, clientMsgId],
        );
        if (existing.rows[0]) {
          return res.status(200).json({ message: await hydratePostgresMessage(pool, Number(existing.rows[0].id), userId), deduplicated: true });
        }
      }

      const inserted = await withPostgresTransaction(pool, async client => {
        const result = await client.query(
          `INSERT INTO messages
            (chat_id, sender_id, type, content, media_url, media_name, media_mime, media_size, media_duration,
             reply_to_id, forwarded_from_id, forwarded_from_name, metadata_json, scheduled_for, client_msg_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
           RETURNING id`,
          [chatId, userId, type, content, mediaUrl, mediaName, mediaMime, mediaSize, mediaDuration,
           replyToId, forwardedFromId, forwardedFromName, metadataJson, scheduledFor, clientMsgId || null],
        );
        const messageId = Number(result.rows[0].id);
        await client.query('UPDATE chats SET updated_at = NOW()::text WHERE id = $1', [chatId]);
        await client.query(
          'UPDATE chat_members SET draft_text = $1, last_read_message_id = $2, marked_unread = 0 WHERE chat_id = $3 AND user_id = $4',
          ['', messageId, chatId, userId],
        );
        return messageId;
      });
      const message = await hydratePostgresMessage(pool, inserted, userId);
      await sendPostgresToChatMembers(pool, chatId, 'message:new', { chatId, message }, userId);
      return res.status(201).json({ message });
    } catch {
      console.error('NEX PostgreSQL message send failed.');
      return res.status(503).json({ error: 'Message could not be sent right now.' });
    }
  });

  router.post('/chats/:id/read', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const chatId = Number(req.params.id);
    const requestedId = Number(req.body?.messageId) || 0;
    if (!Number.isSafeInteger(chatId) || chatId < 1 || !Number.isSafeInteger(requestedId) || requestedId < 0) {
      return res.status(400).json({ error: 'Invalid read receipt.' });
    }
    try {
      const member = await pool.query(
        'SELECT 1 FROM chat_members WHERE chat_id = $1 AND user_id = $2',
        [chatId, userId],
      );
      if (!member.rows[0]) return res.status(403).json({ error: 'Access denied.' });
      let latestId = requestedId;
      if (!latestId) {
        const latest = await pool.query(
          'SELECT COALESCE(MAX(id), 0) AS max_id FROM messages WHERE chat_id = $1 AND scheduled_for IS NULL',
          [chatId],
        );
        latestId = Number(latest.rows[0]?.max_id || 0);
      }
      await withPostgresTransaction(pool, async client => {
        await client.query(
          'UPDATE chat_members SET last_read_message_id = GREATEST(last_read_message_id, $1), marked_unread = 0 WHERE chat_id = $2 AND user_id = $3',
          [latestId, chatId, userId],
        );
        await client.query(
          `INSERT INTO message_reads (message_id, user_id)
           SELECT id, $2 FROM messages
           WHERE chat_id = $1 AND id <= $3 AND sender_id <> $2
           ON CONFLICT (message_id, user_id) DO NOTHING`,
          [chatId, userId, latestId],
        );
      });
      return res.json({ success: true, lastReadMessageId: latestId });
    } catch {
      return res.status(503).json({ error: 'Read status could not be updated.' });
    }
  });

  router.patch('/messages/:id', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const messageId = Number(req.params.id);
    const content = String(req.body?.content || '').trim().slice(0, 4000);
    if (!Number.isSafeInteger(messageId) || messageId < 1) return res.status(400).json({ error: 'Invalid message ID.' });
    if (!content) return res.status(400).json({ error: 'Message content cannot be empty.' });
    try {
      const found = await pool.query('SELECT * FROM messages WHERE id = $1 LIMIT 1', [messageId]);
      const message = found.rows[0];
      if (!message || Number(message.sender_id) !== userId || message.deleted_for_all) {
        return res.status(403).json({ error: 'You can only edit your own active messages.' });
      }
      await pool.query('UPDATE messages SET content = $1, is_edited = 1, updated_at = NOW()::text WHERE id = $2', [content, messageId]);
      const hydrated = await hydratePostgresMessage(pool, messageId, userId);
      await sendPostgresToChatMembers(pool, Number(message.chat_id), 'message:updated', { chatId: Number(message.chat_id), message: hydrated }, userId);
      return res.json({ message: hydrated });
    } catch {
      return res.status(503).json({ error: 'Message could not be edited.' });
    }
  });

  router.delete('/messages/:id', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const messageId = Number(req.params.id);
    const scope = String(req.query.scope || req.body?.scope || 'me');
    if (!Number.isSafeInteger(messageId) || messageId < 1) return res.status(400).json({ error: 'Invalid message ID.' });
    try {
      const found = await pool.query('SELECT * FROM messages WHERE id = $1 LIMIT 1', [messageId]);
      const message = found.rows[0];
      if (!message) return res.status(404).json({ error: 'Message not found.' });
      const membership = await pool.query(
        'SELECT role, can_delete FROM chat_members WHERE chat_id = $1 AND user_id = $2 LIMIT 1',
        [message.chat_id, userId],
      );
      const member = membership.rows[0];
      if (!member) return res.status(403).json({ error: 'Access denied.' });
      if (scope === 'everyone') {
        const allowed = Number(message.sender_id) === userId || member.role === 'owner' || member.role === 'admin' || Boolean(member.can_delete);
        if (!allowed) return res.status(403).json({ error: 'You do not have permission to delete this message for everyone.' });
        await pool.query(
          'UPDATE messages SET deleted_for_all = 1, content = $1, media_url = $2, updated_at = NOW()::text WHERE id = $3',
          ['', '', messageId],
        );
      } else {
        await pool.query(
          'INSERT INTO message_deletions (message_id, user_id) VALUES ($1, $2) ON CONFLICT (message_id, user_id) DO NOTHING',
          [messageId, userId],
        );
      }
      return res.json({ success: true });
    } catch {
      return res.status(503).json({ error: 'Message could not be deleted.' });
    }
  });

  router.post('/messages/:id/react', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const messageId = Number(req.params.id);
    const emoji = String(req.body?.emoji || '').trim().slice(0, 16);
    if (!Number.isSafeInteger(messageId) || messageId < 1) return res.status(400).json({ error: 'Invalid message ID.' });
    if (!emoji) return res.status(400).json({ error: 'Emoji is required.' });
    try {
      const found = await pool.query('SELECT chat_id FROM messages WHERE id = $1 LIMIT 1', [messageId]);
      if (!found.rows[0]) return res.status(404).json({ error: 'Message not found.' });
      const membership = await pool.query(
        'SELECT 1 FROM chat_members WHERE chat_id = $1 AND user_id = $2 AND is_banned = 0 LIMIT 1',
        [found.rows[0].chat_id, userId],
      );
      if (!membership.rows[0]) return res.status(403).json({ error: 'Access denied.' });
      await withPostgresTransaction(pool, async client => {
        const existing = await client.query(
          'SELECT 1 FROM message_reactions WHERE message_id = $1 AND user_id = $2 AND emoji = $3',
          [messageId, userId, emoji],
        );
        if (existing.rows[0]) {
          await client.query('DELETE FROM message_reactions WHERE message_id = $1 AND user_id = $2 AND emoji = $3', [messageId, userId, emoji]);
        } else {
          await client.query('INSERT INTO message_reactions (message_id, user_id, emoji) VALUES ($1, $2, $3)', [messageId, userId, emoji]);
        }
      });
      const reactions = await pool.query(
        'SELECT emoji, COUNT(*)::int AS count FROM message_reactions WHERE message_id = $1 GROUP BY emoji',
        [messageId],
      );
      return res.json({ reactions: reactions.rows.map(row => ({ emoji: row.emoji, count: Number(row.count) })) });
    } catch {
      return res.status(503).json({ error: 'Reaction could not be updated.' });
    }
  });

  router.post('/messages/:id/pin', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const messageId = Number(req.params.id);
    if (!Number.isSafeInteger(messageId) || messageId < 1) return res.status(400).json({ error: 'Invalid message ID.' });
    try {
      const found = await pool.query('SELECT chat_id, is_pinned FROM messages WHERE id = $1 LIMIT 1', [messageId]);
      if (!found.rows[0]) return res.status(404).json({ error: 'Message not found.' });
      const member = await pool.query('SELECT role FROM chat_members WHERE chat_id = $1 AND user_id = $2 LIMIT 1', [found.rows[0].chat_id, userId]);
      if (!member.rows[0]) return res.status(403).json({ error: 'Access denied.' });
      const nextPin = found.rows[0].is_pinned ? 0 : 1;
      await pool.query('UPDATE messages SET is_pinned = $1 WHERE id = $2', [nextPin, messageId]);
      return res.json({ is_pinned: Boolean(nextPin) });
    } catch {
      return res.status(503).json({ error: 'Message pin status could not be changed.' });
    }
  });

  router.post('/messages/:id/vote', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const messageId = Number(req.params.id);
    const optionIndex = Number(req.body?.optionIndex);
    if (!Number.isSafeInteger(messageId) || messageId < 1 || !Number.isInteger(optionIndex) || optionIndex < 0) {
      return res.status(400).json({ error: 'Invalid poll vote.' });
    }
    try {
      const found = await pool.query('SELECT chat_id, type, metadata_json FROM messages WHERE id = $1 LIMIT 1', [messageId]);
      if (!found.rows[0] || found.rows[0].type !== 'poll') return res.status(404).json({ error: 'Poll not found.' });
      const member = await pool.query(
        'SELECT 1 FROM chat_members WHERE chat_id = $1 AND user_id = $2 AND is_banned = 0 LIMIT 1',
        [found.rows[0].chat_id, userId],
      );
      if (!member.rows[0]) return res.status(403).json({ error: 'Access denied.' });
      let metadata: any = {};
      try { metadata = JSON.parse(found.rows[0].metadata_json || '{}'); } catch { metadata = {}; }
      if (!Array.isArray(metadata.options) || optionIndex >= metadata.options.length) {
        return res.status(400).json({ error: 'Poll option does not exist.' });
      }
      await pool.query(
        `INSERT INTO poll_votes (message_id, user_id, option_index) VALUES ($1, $2, $3)
         ON CONFLICT (message_id, user_id) DO UPDATE SET option_index = EXCLUDED.option_index`,
        [messageId, userId, optionIndex],
      );
      return res.json({ message: await hydratePostgresMessage(pool, messageId, userId) });
    } catch {
      return res.status(503).json({ error: 'Poll vote could not be saved.' });
    }
  });


  router.get('/calls/ice-config', (_req: Request,res: Response) => {
    const iceServers:any[]=[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun1.l.google.com:19302'}];
    const turnUrl=(process.env.TURN_SERVER_URL||'').trim();
    const turnUser=(process.env.TURN_USERNAME||'').trim();
    const turnCred=(process.env.TURN_CREDENTIAL||'').trim();
    const turnConfigured=Boolean(turnUrl&&turnUser&&turnCred);
    if(turnConfigured)iceServers.push({urls:turnUrl,username:turnUser,credential:turnCred});
    return res.json({iceServers,turnConfigured,missingCredentials:turnConfigured?[]:['TURN_SERVER_URL','TURN_USERNAME','TURN_CREDENTIAL']});
  });

  router.get('/calls/history', async (req: Request,res: Response) => {
    const userId=Number((req as any).authUser.id);
    try {
      const calls=await pool.query(
        "SELECT cl.*,c1.full_name AS caller_name,c1.username AS caller_username,c1.avatar_url AS caller_avatar,"+
        "c2.full_name AS callee_name,c2.username AS callee_username,c2.avatar_url AS callee_avatar "+
        "FROM calls cl JOIN users c1 ON c1.id=cl.caller_id JOIN users c2 ON c2.id=cl.callee_id "+
        "WHERE cl.caller_id=$1 OR cl.callee_id=$1 ORDER BY cl.started_at DESC LIMIT 40",
        [userId],
      );
      return res.json({calls:calls.rows.map(row=>({...row,id:Number(row.id),caller_id:Number(row.caller_id),callee_id:Number(row.callee_id)}))});
    } catch { return res.status(503).json({error:'Call history is temporarily unavailable.'}); }
  });


  router.post('/calls', async (req: Request,res: Response) => {
    const callerId=Number((req as any).authUser.id);
    const calleeId=Number(req.body?.calleeId);
    const callType=req.body?.callType==='video'?'video':'audio';
    const chatId=req.body?.chatId?Number(req.body.chatId):null;
    try {
      const setting=await pool.query("SELECT value_json FROM platform_settings WHERE key='calls_enabled' LIMIT 1");
      if(setting.rows[0]){
        let enabled=true;try{enabled=JSON.parse(setting.rows[0].value_json)!==false;}catch{}
        if(!enabled)return res.status(403).json({error:'Voice & video calls are currently disabled by platform administrators.'});
      }
      if(!Number.isSafeInteger(calleeId)||calleeId<1||calleeId===callerId)return res.status(400).json({error:'Invalid call recipient.'});
      const callee=await pool.query("SELECT id,full_name,status FROM users WHERE id=$1 LIMIT 1",[calleeId]);
      if(!callee.rows[0]||callee.rows[0].status!=='approved')return res.status(404).json({error:'User not found.'});
      const blocked=await pool.query('SELECT 1 FROM blocked_users WHERE (user_id=$1 AND blocked_id=$2) OR (user_id=$2 AND blocked_id=$1) LIMIT 1',[callerId,calleeId]);
      if(blocked.rows[0])return res.status(403).json({error:'Call blocked by user privacy settings.'});
      if(chatId){
        const member=await pool.query('SELECT 1 FROM chat_members WHERE chat_id=$1 AND user_id=$2 AND is_banned=0',[chatId,callerId]);
        if(!member.rows[0])return res.status(403).json({error:'Call chat is not available.'});
      }
      const caller=(req as any).authUser;
      const inserted=await pool.query(
        "INSERT INTO calls (chat_id,caller_id,callee_id,call_type,status) VALUES ($1,$2,$3,$4,'ringing') RETURNING id",
        [chatId,callerId,calleeId,callType],
      );
      const callId=Number(inserted.rows[0].id);
      if(!isPostgresUserOnline(calleeId)){
        await pool.query("UPDATE calls SET status='missed',ended_at=NOW()::text WHERE id=$1",[callId]);
        return res.status(409).json({error:callee.rows[0].full_name+' is currently offline and unreachable for live WebRTC calls.',callId,peerOnline:false});
      }
      sendPostgresToUser(calleeId,'call:incoming',{
        callId,chatId,callType,
        caller:{id:callerId,full_name:caller.full_name,username:caller.username,avatar_url:caller.avatar_url},
      });
      return res.status(201).json({callId,peerOnline:true});
    } catch { return res.status(503).json({error:'Call could not be started.'}); }
  });

  return router;
}
