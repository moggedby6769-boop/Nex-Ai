import { WebSocketServer, WebSocket } from 'ws';
import type { Server as HttpServer } from 'http';
import { db } from './db.ts';
import { hashToken, parseCookies, VAULT_COOKIE_NAME } from './security.ts';

interface SocketMeta {
  ws: WebSocket;
  userId: number;
  sessionId: number;
}

const userSockets = new Map<number, Set<WebSocket>>();
const socketMeta = new WeakMap<WebSocket, SocketMeta>();

export function isUserOnline(userId: number): boolean {
  const set = userSockets.get(userId);
  return Boolean(set && set.size > 0);
}

export function getOnlineUserIds(): number[] {
  return Array.from(userSockets.keys());
}

export function sendToUser(userId: number, event: string, payload: unknown) {
  const set = userSockets.get(userId);
  if (!set || set.size === 0) return;
  const serialized = JSON.stringify({ event, payload });
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

export function sendToChatMembers(chatId: number, event: string, payload: unknown, excludeUserId?: number) {
  const members = db
    .prepare(`SELECT user_id FROM chat_members WHERE chat_id = ? AND is_banned = 0`)
    .all(chatId) as { user_id: number }[];
  for (const m of members) {
    if (excludeUserId && m.user_id === excludeUserId) continue;
    sendToUser(m.user_id, event, payload);
  }
}

export function broadcastPresence(userId: number, online: boolean) {
  const user = db.prepare(`SELECT privacy_online, last_seen_at FROM users WHERE id = ?`).get(userId) as
    | { privacy_online: string; last_seen_at: string }
    | undefined;
  if (!user || user.privacy_online === 'nobody') return;

  // Notify users who share a chat or are contacts
  const peers = db
    .prepare(
      `SELECT DISTINCT cm2.user_id
       FROM chat_members cm1
       JOIN chat_members cm2 ON cm2.chat_id = cm1.chat_id
       WHERE cm1.user_id = ? AND cm2.user_id != ? AND cm2.is_banned = 0
       UNION
       SELECT user_id FROM contacts WHERE contact_id = ?`
    )
    .all(userId, userId, userId) as { user_id: number }[];

  for (const p of peers) {
    if (user.privacy_online === 'contacts') {
      const isContact = db
        .prepare(`SELECT 1 FROM contacts WHERE user_id = ? AND contact_id = ?`)
        .get(userId, p.user_id);
      if (!isContact) continue;
    }
    sendToUser(p.user_id, 'presence:update', {
      userId,
      online,
      lastSeenAt: user.last_seen_at,
    });
  }
}

function authenticateWsConnection(req: any): { userId: number; sessionId: number } | null {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    const tokenParam = url.searchParams.get('token');
    if (tokenParam) {
      const tokenHash = hashToken(tokenParam);
      const row = db
        .prepare(
          `SELECT s.id as session_id, u.id as user_id, u.status
           FROM sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = ? AND s.revoked_at IS NULL AND datetime(s.expires_at) > datetime('now')`
        )
        .get(tokenHash) as { session_id: number; user_id: number; status: string } | undefined;
      if (row && row.status === 'approved') {
        return { userId: row.user_id, sessionId: row.session_id };
      }
    }

    const cookies = parseCookies(req.headers?.cookie);
    const vaultId = cookies[VAULT_COOKIE_NAME];
    if (vaultId) {
      const row = db
        .prepare(
          `SELECT s.id as session_id, u.id as user_id, u.status
           FROM device_accounts da
           JOIN sessions s ON s.id = da.session_id
           JOIN users u ON u.id = da.user_id
           WHERE da.vault_id = ? AND da.is_active = 1 AND s.revoked_at IS NULL AND datetime(s.expires_at) > datetime('now')`
        )
        .get(vaultId) as { session_id: number; user_id: number; status: string } | undefined;
      if (row && row.status === 'approved') {
        return { userId: row.user_id, sessionId: row.session_id };
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function attachWebSocketServer(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      if (url.pathname !== '/ws') return;
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws, req) => {
    const auth = authenticateWsConnection(req);
    if (!auth) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    const { userId, sessionId } = auth;
    socketMeta.set(ws, { ws, userId, sessionId });

    let set = userSockets.get(userId);
    if (!set) {
      set = new Set();
      userSockets.set(userId, set);
    }
    const wasOffline = set.size === 0;
    set.add(ws);

    db.prepare(`UPDATE users SET last_seen_at = datetime('now') WHERE id = ?`).run(userId);
    if (wasOffline) {
      broadcastPresence(userId, true);
    }

    ws.send(JSON.stringify({ event: 'ws:ready', payload: { userId } }));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { event?: string; payload?: any };
        if (!msg || typeof msg.event !== 'string') return;
        const meta = socketMeta.get(ws);
        if (!meta) return;

        if (msg.event === 'typing') {
          const chatId = Number(msg.payload?.chatId);
          const isTyping = Boolean(msg.payload?.isTyping);
          if (!Number.isInteger(chatId) || chatId <= 0) return;
          const member = db
            .prepare(`SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ? AND is_banned = 0`)
            .get(chatId, meta.userId);
          if (!member) return;
          sendToChatMembers(
            chatId,
            'typing:update',
            { chatId, userId: meta.userId, isTyping },
            meta.userId
          );
        }

        // WebRTC signaling events relayed strictly between call participants
        if (
          msg.event === 'call:offer' ||
          msg.event === 'call:answer' ||
          msg.event === 'call:ice' ||
          msg.event === 'call:reject' ||
          msg.event === 'call:end' ||
          msg.event === 'call:ringing'
        ) {
          const callId = Number(msg.payload?.callId);
          const targetUserId = Number(msg.payload?.targetUserId);
          if (!Number.isInteger(callId) || !Number.isInteger(targetUserId)) return;

          const callRow = db
            .prepare(`SELECT * FROM calls WHERE id = ? AND (caller_id = ? OR callee_id = ?)`)
            .get(callId, meta.userId, meta.userId) as
            | { id: number; caller_id: number; callee_id: number; call_type: string; status: string }
            | undefined;
          if (!callRow) return;

          if (targetUserId !== callRow.caller_id && targetUserId !== callRow.callee_id) return;

          if (msg.event === 'call:reject') {
            db.prepare(`UPDATE calls SET status = 'rejected', ended_at = datetime('now') WHERE id = ?`).run(callId);
          } else if (msg.event === 'call:end') {
            db.prepare(
              `UPDATE calls SET status = CASE WHEN status = 'ringing' THEN 'missed' ELSE 'ended' END,
               ended_at = datetime('now'),
               duration_sec = CASE WHEN answered_at IS NOT NULL THEN CAST((julianday('now') - julianday(answered_at)) * 86400 AS INTEGER) ELSE 0 END
               WHERE id = ?`
            ).run(callId);
          } else if (msg.event === 'call:answer') {
            db.prepare(`UPDATE calls SET status = 'active', answered_at = datetime('now') WHERE id = ?`).run(callId);
          }

          sendToUser(targetUserId, msg.event, {
            ...msg.payload,
            fromUserId: meta.userId,
          });
        }
      } catch {
        // Ignore malformed socket payloads
      }
    });

    ws.on('close', () => {
      const meta = socketMeta.get(ws);
      if (!meta) return;
      const uSet = userSockets.get(meta.userId);
      if (uSet) {
        uSet.delete(ws);
        if (uSet.size === 0) {
          userSockets.delete(meta.userId);
          db.prepare(`UPDATE users SET last_seen_at = datetime('now') WHERE id = ?`).run(meta.userId);
          broadcastPresence(meta.userId, false);
        }
      }
    });
  });

  return wss;
}
