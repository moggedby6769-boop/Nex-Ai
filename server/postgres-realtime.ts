/**
 * PostgreSQL-backed WebSocket presence and signaling.
 * This module has no dependency on the legacy SQLite database.
 */
import { WebSocketServer, WebSocket } from 'ws';
import type { Server as HttpServer } from 'http';
import type { Pool } from 'pg';
import { hashToken, parseCookies, VAULT_COOKIE_NAME } from './auth-shared.ts';
import { resolvePostgresSession } from './postgres-auth.ts';

interface SocketMeta { ws: WebSocket; userId: number; sessionId: number; }
const userSockets = new Map<number, Set<WebSocket>>();
const socketMeta = new WeakMap<WebSocket, SocketMeta>();

export function isPostgresUserOnline(userId: number): boolean {
  const set = userSockets.get(userId);
  return Boolean(set && set.size);
}
export function getPostgresOnlineUserIds(): number[] { return Array.from(userSockets.keys()); }

export function sendPostgresToUser(userId: number,event: string,payload: unknown) {
  const set=userSockets.get(userId);
  if(!set?.size)return;
  const serialized=JSON.stringify({event,payload});
  for(const ws of set)if(ws.readyState===WebSocket.OPEN)ws.send(serialized);
}

export async function sendPostgresToChatMembers(pool: Pool,chatId: number,event: string,payload: unknown,excludeUserId?: number) {
  const members=await pool.query('SELECT user_id FROM chat_members WHERE chat_id=$1 AND is_banned=0',[chatId]);
  for(const member of members.rows){
    const id=Number(member.user_id);
    if(excludeUserId&&id===excludeUserId)continue;
    sendPostgresToUser(id,event,payload);
  }
}

export async function broadcastPostgresPresence(pool: Pool,userId: number,online: boolean) {
  const user=await pool.query('SELECT privacy_online,last_seen_at FROM users WHERE id=$1',[userId]);
  if(!user.rows[0]||user.rows[0].privacy_online==='nobody')return;
  const peers=await pool.query(
    'SELECT DISTINCT cm2.user_id FROM chat_members cm1 JOIN chat_members cm2 ON cm2.chat_id=cm1.chat_id WHERE cm1.user_id=$1 AND cm2.user_id<>$1 AND cm2.is_banned=0 '+
    'UNION SELECT user_id FROM contacts WHERE contact_id=$1',
    [userId],
  );
  for(const peer of peers.rows){
    const peerId=Number(peer.user_id);
    if(user.rows[0].privacy_online==='contacts'){
      const contact=await pool.query('SELECT 1 FROM contacts WHERE user_id=$1 AND contact_id=$2',[userId,peerId]);
      if(!contact.rows[0])continue;
    }
    sendPostgresToUser(peerId,'presence:update',{userId,online,lastSeenAt:user.rows[0].last_seen_at});
  }
}

async function authenticatePostgresWs(pool: Pool,req: any) {
  try {
    const url=new URL(req.url||'/','http://localhost');
    const token=url.searchParams.get('token');
    const cookies=parseCookies(req.headers?.cookie);
    const session=await resolvePostgresSession(pool,{
      bearerTokenHash:token?hashToken(token):undefined,
      vaultId:token?undefined:cookies[VAULT_COOKIE_NAME],
    });
    if(!session)return null;
    return {userId:Number(session.user.id),sessionId:Number(session.sessionId)};
  } catch { return null; }
}

export function attachPostgresWebSocketServer(server: HttpServer,pool: Pool) {
  const wss=new WebSocketServer({noServer:true});
  server.on('upgrade',(req,socket,head)=>{
    try {
      const url=new URL(req.url||'/','http://localhost');
      if(url.pathname!=='/ws')return;
      wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));
    } catch { socket.destroy(); }
  });

  wss.on('connection',(ws,req)=>{
    void (async()=>{
      const auth=await authenticatePostgresWs(pool,req);
      if(!auth){ws.close(4001,'Unauthorized');return;}
      const {userId,sessionId}=auth;
      socketMeta.set(ws,{ws,userId,sessionId});
      let set=userSockets.get(userId);
      if(!set){set=new Set();userSockets.set(userId,set);}
      const wasOffline=set.size===0;
      set.add(ws);
      await pool.query('UPDATE users SET last_seen_at=NOW()::text WHERE id=$1',[userId]);
      if(wasOffline)await broadcastPostgresPresence(pool,userId,true);
      ws.send(JSON.stringify({event:'ws:ready',payload:{userId}}));

      ws.on('message',raw=>{
        void (async()=>{
          try {
            const msg=JSON.parse(raw.toString()) as {event?:string;payload?:any};
            if(!msg||typeof msg.event!=='string')return;
            const meta=socketMeta.get(ws);
            if(!meta)return;
            if(msg.event==='typing'){
              const chatId=Number(msg.payload?.chatId);
              if(!Number.isSafeInteger(chatId)||chatId<=0)return;
              const member=await pool.query('SELECT 1 FROM chat_members WHERE chat_id=$1 AND user_id=$2 AND is_banned=0',[chatId,meta.userId]);
              if(!member.rows[0])return;
              await sendPostgresToChatMembers(pool,chatId,'typing:update',{chatId,userId:meta.userId,isTyping:Boolean(msg.payload?.isTyping)},meta.userId);
            }
            const callEvents=['call:offer','call:answer','call:ice','call:reject','call:end','call:ringing'];
            if(callEvents.includes(msg.event)){
              const callId=Number(msg.payload?.callId),targetUserId=Number(msg.payload?.targetUserId);
              if(!Number.isSafeInteger(callId)||!Number.isSafeInteger(targetUserId))return;
              const found=await pool.query('SELECT * FROM calls WHERE id=$1 AND (caller_id=$2 OR callee_id=$2) LIMIT 1',[callId,meta.userId]);
              const call=found.rows[0];
              if(!call||(targetUserId!==Number(call.caller_id)&&targetUserId!==Number(call.callee_id)))return;
              if(msg.event==='call:reject'){
                await pool.query("UPDATE calls SET status='rejected',ended_at=NOW()::text WHERE id=$1",[callId]);
              }else if(msg.event==='call:end'){
                await pool.query(
                  "UPDATE calls SET status=CASE WHEN status='ringing' THEN 'missed' ELSE 'ended' END,ended_at=NOW()::text,"+
                  "duration_sec=CASE WHEN answered_at IS NOT NULL THEN GREATEST(0,FLOOR(EXTRACT(EPOCH FROM (NOW()-answered_at::timestamptz)))::bigint) ELSE 0 END WHERE id=$1",
                  [callId],
                );
              }else if(msg.event==='call:answer'){
                await pool.query("UPDATE calls SET status='active',answered_at=NOW()::text WHERE id=$1",[callId]);
              }
              sendPostgresToUser(targetUserId,msg.event,{...msg.payload,fromUserId:meta.userId});
            }
          } catch { /* Ignore malformed or unauthorized socket payloads. */ }
        })();
      });

      ws.on('close',()=>{
        void (async()=>{
          const meta=socketMeta.get(ws);
          if(!meta)return;
          const current=userSockets.get(meta.userId);
          if(current){
            current.delete(ws);
            if(current.size===0){
              userSockets.delete(meta.userId);
              await pool.query('UPDATE users SET last_seen_at=NOW()::text WHERE id=$1',[meta.userId]).catch(()=>{});
              await broadcastPostgresPresence(pool,meta.userId,false).catch(()=>{});
            }
          }
        })();
      });
    })();
  });
  return wss;
}
