/**
 * Isolated PostgreSQL implementation of core chat message endpoints.
 * This router is not mounted until the complete API migration is verified.
 */
import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import { createPostgresRequireAuth } from '../postgres-security.ts';
import { withPostgresTransaction } from '../postgres.ts';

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

export function createPostgresMessagingRouter(pool: Pool) {
  const router = Router();
  router.use(createPostgresRequireAuth(pool));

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
      return res.json({ message: await hydratePostgresMessage(pool, messageId, userId) });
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

  return router;
}
