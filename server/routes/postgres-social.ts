/**
 * Isolated PostgreSQL implementation of NEX profile and contact endpoints.
 * Not mounted until the full backend migration is verified.
 */
import { Router, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import type { Pool } from 'pg';
import { createPostgresRequireAuth } from '../postgres-security.ts';
import { normalizeUsername, normalizeUzPhone } from '../auth-shared.ts';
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



  router.get('/friends/locations', async (req: Request,res: Response) => {
    const userId=Number((req as any).authUser.id);
    try {
      const [own,friends]=await Promise.all([
        pool.query('SELECT sharing_enabled FROM friend_locations WHERE user_id=$1',[userId]),
        pool.query(
          "SELECT u.id,u.full_name,u.username,u.avatar_url,fl.latitude,fl.longitude,fl.accuracy,fl.updated_at "+
          "FROM contacts mine JOIN contacts mutual ON mutual.user_id=mine.contact_id AND mutual.contact_id=mine.user_id "+
          "JOIN users u ON u.id=mine.contact_id AND u.status='approved' "+
          "JOIN friend_locations fl ON fl.user_id=u.id AND fl.sharing_enabled=1 WHERE mine.user_id=$1 ORDER BY fl.updated_at DESC",
          [userId],
        ),
      ]);
      return res.json({sharingEnabled:Boolean(own.rows[0]?.sharing_enabled),friends:friends.rows.map(row=>({...row,id:Number(row.id)}))});
    } catch { return res.status(503).json({error:'Friend locations are temporarily unavailable.'}); }
  });

  router.post('/friends/location', async (req: Request,res: Response) => {
    const userId=Number((req as any).authUser.id);
    const enabled=req.body?.enabled===true;
    try {
      if(!enabled){
        await pool.query("UPDATE friend_locations SET sharing_enabled=0,updated_at=NOW()::text WHERE user_id=$1",[userId]);
        return res.json({ok:true,sharingEnabled:false});
      }
      const latitude=Number(req.body?.latitude),longitude=Number(req.body?.longitude),accuracy=Number(req.body?.accuracy||0);
      if(!Number.isFinite(latitude)||latitude < -90||latitude>90||!Number.isFinite(longitude)||longitude < -180||longitude>180||!Number.isFinite(accuracy)||accuracy<0||accuracy>100000){
        return res.status(400).json({error:'Valid device coordinates are required.'});
      }
      await pool.query(
        "INSERT INTO friend_locations (user_id,latitude,longitude,accuracy,sharing_enabled,updated_at) VALUES ($1,$2,$3,$4,1,NOW()::text) "+
        "ON CONFLICT (user_id) DO UPDATE SET latitude=EXCLUDED.latitude,longitude=EXCLUDED.longitude,accuracy=EXCLUDED.accuracy,sharing_enabled=1,updated_at=NOW()::text",
        [userId,latitude,longitude,accuracy],
      );
      return res.json({ok:true,sharingEnabled:true});
    } catch { return res.status(503).json({error:'Location sharing could not be updated.'}); }
  });

  router.get('/storage-usage', async (req: Request,res: Response) => {
    const userId=Number((req as any).authUser.id);
    try {
      const [dbSize,stats,setting]=await Promise.all([
        pool.query('SELECT pg_database_size(current_database())::bigint AS bytes'),
        pool.query("SELECT COUNT(*)::int AS total_messages,COUNT(*) FILTER (WHERE media_url<>'')::int AS media_messages,COALESCE(SUM(media_size),0)::bigint AS media_bytes FROM messages WHERE sender_id=$1 AND deleted_for_all=0",[userId]),
        pool.query("SELECT value_json FROM platform_settings WHERE key='stories_max_file_mb' LIMIT 1"),
      ]);
      const volume=process.env.RAILWAY_VOLUME_MOUNT_PATH?.trim();
      const uploadsDir=path.resolve(process.env.NEX_UPLOADS_DIR || (volume ? path.join(volume,'uploads') : path.resolve(process.cwd(),'uploads')));
      let uploadsCount=0,uploadsBytes=0;
      try {
        if(fs.existsSync(uploadsDir)){
          for(const file of fs.readdirSync(uploadsDir)){
            try{const stat=fs.statSync(path.join(uploadsDir,file));if(stat.isFile()){uploadsCount++;uploadsBytes+=stat.size;}}catch{}
          }
        }
      } catch {}
      let maxSetting=50;
      try{maxSetting=Number(JSON.parse(setting.rows[0]?.value_json||'50'))||50;}catch{}
      const premium=Boolean((req as any).authUser.is_premium);
      const maxMb=premium?Math.max(50,maxSetting):Math.min(25,maxSetting);
      return res.json({storage:{
        databaseBytes:Number(dbSize.rows[0].bytes),uploadsCount,uploadsBytes,
        myTotalMessages:Number(stats.rows[0].total_messages),myMediaMessages:Number(stats.rows[0].media_messages),
        myMediaBytes:Number(stats.rows[0].media_bytes),maxUploadMb:maxMb,
      }});
    } catch { return res.status(503).json({error:'Storage usage is temporarily unavailable.'}); }
  });

  router.get('/calls', async (req: Request,res: Response) => {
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

  router.get('/discover', async (req: Request,res: Response) => {
    const viewerId=Number((req as any).authUser.id);
    try {
      const setting=await pool.query("SELECT value_json FROM platform_settings WHERE key='discovery_enabled' LIMIT 1");
      let enabled=true;
      if(setting.rows[0]){try{enabled=JSON.parse(setting.rows[0].value_json)!==false;}catch{}}
      if(!enabled)return res.json({enabled:false,suggestedUsers:[],publicCommunities:[]});
      const [users,communities]=await Promise.all([
        pool.query(
          "SELECT u.*,EXISTS(SELECT 1 FROM contact_requests cr WHERE cr.from_user_id=$1 AND cr.to_user_id=u.id AND cr.status='pending') AS pending_outgoing "+
          "FROM users u WHERE u.id<>$1 AND u.status='approved' "+
          "AND NOT EXISTS(SELECT 1 FROM contacts ct WHERE ct.user_id=$1 AND ct.contact_id=u.id) "+
          "AND NOT EXISTS(SELECT 1 FROM blocked_users bu WHERE (bu.user_id=$1 AND bu.blocked_id=u.id) OR (bu.user_id=u.id AND bu.blocked_id=$1)) "+
          "ORDER BY u.is_verified DESC,u.is_premium DESC,u.last_seen_at DESC LIMIT 24",
          [viewerId],
        ),
        pool.query(
          "SELECT c.id,c.type,c.title,c.description,c.avatar_url,c.username,c.invite_code,"+
          "(SELECT COUNT(*)::int FROM chat_members cm WHERE cm.chat_id=c.id AND cm.is_banned=0) AS member_count,"+
          "EXISTS(SELECT 1 FROM chat_members cm WHERE cm.chat_id=c.id AND cm.user_id=$1 AND cm.is_banned=0) AS is_member "+
          "FROM chats c WHERE c.is_public=1 AND c.type IN ('channel','group') ORDER BY member_count DESC LIMIT 30",
          [viewerId],
        ),
      ]);
      const suggested=await Promise.all(users.rows.map(async user=>{
        const mutual=await pool.query('SELECT COUNT(*)::int AS count FROM contacts a JOIN contacts b ON b.contact_id=a.contact_id WHERE a.user_id=$1 AND b.user_id=$2',[viewerId,user.id]);
        return {...publicPostgresUser(user,viewerId,false),online:false,is_contact:false,pending_outgoing:Boolean(user.pending_outgoing),mutual_contacts_count:Number(mutual.rows[0]?.count||0)};
      }));
      suggested.sort((a,b)=>b.mutual_contacts_count-a.mutual_contacts_count);
      return res.json({enabled:true,suggestedUsers:suggested,publicCommunities:communities.rows.map(row=>({...row,id:Number(row.id),member_count:Number(row.member_count),is_member:Boolean(row.is_member)}))});
    } catch { return res.status(503).json({error:'Discovery is temporarily unavailable.'}); }
  });

  router.post('/reports', async (req: Request,res: Response) => {
    const reporterId=Number((req as any).authUser.id);
    const targetType=String(req.body?.targetType||'');
    const targetId=Number(req.body?.targetId);
    const reason=String(req.body?.reason||'').trim().slice(0,120);
    const details=String(req.body?.details||'').trim().slice(0,1000);
    if(!['user','message','group','channel'].includes(targetType)||!Number.isSafeInteger(targetId)||targetId<1||!reason){
      return res.status(400).json({error:'Report target type, ID, and reason are required.'});
    }
    try {
      const inserted=await pool.query(
        'INSERT INTO reports (reporter_id,target_type,target_id,reason,details) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [reporterId,targetType,String(targetId),reason,details],
      );
      const reportId=Number(inserted.rows[0].id);
      const admins=await pool.query("SELECT id FROM users WHERE role IN ('moderator','admin','super_admin') AND status='approved'");
      for(const admin of admins.rows){
        await pool.query(
          "INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,'moderation','New Moderation Report',$2,$3)",
          [admin.id,String((req as any).authUser.full_name||'A user')+' reported a '+targetType+' ('+reason+').',JSON.stringify({reportId,targetType,targetId})],
        );
      }
      return res.status(201).json({success:true,reportId});
    } catch { return res.status(503).json({error:'Report could not be submitted.'}); }
  });

  router.get('/search', async (req: Request, res: Response) => {
    const viewerId = Number((req as any).authUser.id);
    const query = String(req.query.q || '').trim().slice(0, 100);
    if (!query) return res.json({ users: [], contacts: [], chats: [], messages: [], channels: [] });
    const like = `%${query.replace(/^@/, '')}%`;
    const phone = normalizeUzPhone(query) || '';
    try {
      const [contactRows, userRows, chatRows, channelRows, messageRows] = await Promise.all([
        pool.query(
          `SELECT u.* FROM contacts ct JOIN users u ON u.id = ct.contact_id
           WHERE ct.user_id = $1 AND u.status = 'approved'
             AND (u.full_name ILIKE $2 OR u.username ILIKE $2 OR (u.phone = $3 AND u.privacy_phone <> 'nobody'))
           LIMIT 20`,
          [viewerId, like, phone],
        ),
        pool.query(
          `SELECT u.*,
            EXISTS(SELECT 1 FROM contacts ct WHERE ct.user_id = $1 AND ct.contact_id = u.id) AS is_contact,
            EXISTS(SELECT 1 FROM contact_requests cr WHERE cr.from_user_id = $1 AND cr.to_user_id = u.id AND cr.status = 'pending') AS pending_outgoing,
            (SELECT COUNT(*)::int FROM contacts a JOIN contacts b ON b.contact_id = a.contact_id WHERE a.user_id = $1 AND b.user_id = u.id) AS mutual_contacts_count
           FROM users u
           WHERE u.id <> $1 AND u.status = 'approved'
             AND NOT EXISTS(SELECT 1 FROM blocked_users bu WHERE (bu.user_id = $1 AND bu.blocked_id = u.id) OR (bu.user_id = u.id AND bu.blocked_id = $1))
             AND (u.username ILIKE $2 OR u.full_name ILIKE $2 OR ($3 <> '' AND u.phone = $3 AND
               (u.privacy_phone = 'everyone' OR (u.privacy_phone = 'contacts' AND EXISTS(SELECT 1 FROM contacts ct WHERE ct.user_id = u.id AND ct.contact_id = $1)))))
           LIMIT 24`,
          [viewerId, like, phone],
        ),
        pool.query(
          `SELECT c.id, c.type, c.title, c.username, c.avatar_url, c.is_public
           FROM chats c JOIN chat_members cm ON cm.chat_id = c.id AND cm.user_id = $1 AND cm.is_banned = 0
           WHERE c.title ILIKE $2 OR c.username ILIKE $2 LIMIT 20`,
          [viewerId, like],
        ),
        pool.query(
          `SELECT c.id, c.type, c.title, c.description, c.username, c.avatar_url,
            (SELECT COUNT(*)::int FROM chat_members cm WHERE cm.chat_id = c.id AND cm.is_banned = 0) AS member_count,
            EXISTS(SELECT 1 FROM chat_members cm WHERE cm.chat_id = c.id AND cm.user_id = $1 AND cm.is_banned = 0) AS is_member
           FROM chats c WHERE c.is_public = 1 AND c.type IN ('channel', 'group')
             AND (c.title ILIKE $2 OR c.username ILIKE $2 OR c.description ILIKE $2) LIMIT 20`,
          [viewerId, like],
        ),
        pool.query(
          `SELECT m.id, m.chat_id, m.content, m.type, m.created_at, c.title AS chat_title, c.type AS chat_type, u.full_name AS sender_name
           FROM messages m JOIN chats c ON c.id = m.chat_id
           JOIN chat_members cm ON cm.chat_id = c.id AND cm.user_id = $1 AND cm.is_banned = 0
           JOIN users u ON u.id = m.sender_id
           WHERE m.deleted_for_all = 0 AND m.content ILIKE $2
             AND NOT EXISTS(SELECT 1 FROM message_deletions md WHERE md.message_id = m.id AND md.user_id = $1)
           ORDER BY m.created_at DESC LIMIT 30`,
          [viewerId, like],
        ),
      ]);
      return res.json({
        contacts: contactRows.rows.map(row => ({ ...publicPostgresUser(row, viewerId, true), online: false })),
        users: userRows.rows.map(row => ({
          ...publicPostgresUser(row, viewerId, Boolean(row.is_contact)), online: false,
          is_contact: Boolean(row.is_contact), pending_outgoing: Boolean(row.pending_outgoing),
          mutual_contacts_count: Number(row.mutual_contacts_count || 0),
        })),
        chats: chatRows.rows.map(row => ({ ...row, id: Number(row.id), is_public: Boolean(row.is_public) })),
        channels: channelRows.rows.map(row => ({ ...row, id: Number(row.id), member_count: Number(row.member_count), is_member: Boolean(row.is_member) })),
        messages: messageRows.rows.map(row => ({ ...row, id: Number(row.id), chat_id: Number(row.chat_id) })),
      });
    } catch {
      return res.status(503).json({ error: 'Search is temporarily unavailable.' });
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


  router.get('/users/:id', async (req: Request,res: Response) => {
    const viewerId=Number((req as any).authUser.id),targetId=Number(req.params.id);
    if(!Number.isSafeInteger(targetId)||targetId<1)return res.status(400).json({error:'Invalid user ID.'});
    try {
      const targetResult=await pool.query('SELECT * FROM users WHERE id=$1 LIMIT 1',[targetId]);
      const target=targetResult.rows[0];
      if(!target)return res.status(404).json({error:'User not found.'});
      const [contact,blocked,blockedBy,favorite,closeFriend,pending,mutualCount,mutualGroups,privateChat]=await Promise.all([
        pool.query('SELECT 1 FROM contacts WHERE user_id=$1 AND contact_id=$2',[viewerId,targetId]),
        pool.query('SELECT 1 FROM blocked_users WHERE user_id=$1 AND blocked_id=$2',[viewerId,targetId]),
        pool.query('SELECT 1 FROM blocked_users WHERE user_id=$1 AND blocked_id=$2',[targetId,viewerId]),
        pool.query('SELECT is_favorite FROM contacts WHERE user_id=$1 AND contact_id=$2',[viewerId,targetId]),
        pool.query('SELECT 1 FROM close_friends WHERE user_id=$1 AND friend_id=$2',[viewerId,targetId]),
        pool.query("SELECT 1 FROM contact_requests WHERE from_user_id=$1 AND to_user_id=$2 AND status='pending'",[viewerId,targetId]),
        pool.query('SELECT COUNT(*)::int AS count FROM contacts a JOIN contacts b ON b.contact_id=a.contact_id WHERE a.user_id=$1 AND b.user_id=$2',[viewerId,targetId]),
        pool.query(
          "SELECT c.id,c.title,c.avatar_url,(SELECT COUNT(*)::int FROM chat_members cm WHERE cm.chat_id=c.id AND cm.is_banned=0) AS member_count "+
          "FROM chats c JOIN chat_members cm1 ON cm1.chat_id=c.id AND cm1.user_id=$1 AND cm1.is_banned=0 "+
          "JOIN chat_members cm2 ON cm2.chat_id=c.id AND cm2.user_id=$2 AND cm2.is_banned=0 WHERE c.type='group'",
          [viewerId,targetId],
        ),
        pool.query("SELECT c.id FROM chats c JOIN chat_members cm1 ON cm1.chat_id=c.id AND cm1.user_id=$1 JOIN chat_members cm2 ON cm2.chat_id=c.id AND cm2.user_id=$2 WHERE c.type='private' LIMIT 1",[viewerId,targetId]),
      ]);
      const isContact=Boolean(contact.rows[0]);
      const privateChatId=privateChat.rows[0]?Number(privateChat.rows[0].id):null;
      const [sharedMedia,gifts]=await Promise.all([
        privateChatId?pool.query(
          "SELECT id,type,media_url,media_name,created_at FROM messages WHERE chat_id=$1 AND deleted_for_all=0 AND type IN ('image','video','document','audio') "+
          "AND NOT EXISTS (SELECT 1 FROM message_deletions md WHERE md.message_id=messages.id AND md.user_id=$2) ORDER BY created_at DESC LIMIT 24",
          [privateChatId,viewerId],
        ):Promise.resolve({rows:[]}),
        pool.query(
          "SELECT gi.id,gi.gift_id,gi.owner_id,gi.message,gi.serial_number,gi.is_opened,gi.attributes_json,gi.is_anonymous,gi.is_displayed_on_profile,gi.is_pinned,gi.display_order,gi.upgrade_level,gi.custom_finish,gi.custom_backdrop,gi.sent_at,gi.purchased_at,"+
          "g.name,g.description,g.image_url,g.emoji_fallback,g.collection_name,g.model_type,g.accent_color,g.secondary_color,g.material_finish,g.backdrop_style,g.animation_type,g.pattern_type,g.rarity,g.price_stars,g.total_supply,g.item_code,"+
          "ml.id AS listing_id,ml.price_stars AS listing_price_stars,"+
          "CASE WHEN gi.is_anonymous=1 AND gi.owner_id<>$1 THEN NULL ELSE s.full_name END AS sender_name,"+
          "CASE WHEN gi.is_anonymous=1 AND gi.owner_id<>$1 THEN NULL ELSE s.username END AS sender_username "+
          "FROM gift_inventory gi JOIN gifts g ON g.id=gi.gift_id LEFT JOIN users s ON s.id=gi.sender_id "+
          "LEFT JOIN gift_marketplace_listings ml ON ml.inventory_id=gi.id AND ml.status='active' "+
          "WHERE gi.owner_id=$2 AND (gi.is_displayed_on_profile=1 OR gi.owner_id=$1) "+
          "ORDER BY gi.is_pinned DESC,gi.display_order ASC,COALESCE(gi.sent_at,gi.purchased_at) DESC LIMIT 40",
          [viewerId,targetId],
        ),
      ]);
      const profile=publicPostgresUser(target,viewerId,isContact);
      return res.json({profile:{
        ...profile,online:false,is_contact:isContact,is_blocked:Boolean(blocked.rows[0]),blocked_by_target:Boolean(blockedBy.rows[0]),
        is_favorite:Boolean(favorite.rows[0]?.is_favorite),is_close_friend:Boolean(closeFriend.rows[0]),
        pending_outgoing:Boolean(pending.rows[0]),mutual_contacts_count:Number(mutualCount.rows[0]?.count||0),
        private_chat_id:privateChatId,mutual_groups:mutualGroups.rows.map(row=>({...row,id:Number(row.id),member_count:Number(row.member_count)})),
        shared_media:sharedMedia.rows.map(row=>({...row,id:Number(row.id)})),
        gifts:gifts.rows.map(g=>{let attributes:any={};try{attributes=JSON.parse(g.attributes_json||'{}')}catch{};return {...g,id:Number(g.id),gift_id:Number(g.gift_id),owner_id:Number(g.owner_id),is_opened:Boolean(g.is_opened),is_pinned:Boolean(g.is_pinned),is_displayed_on_profile:Boolean(g.is_displayed_on_profile),attributes};}),
        created_at:target.created_at,
      }});
    } catch {
      return res.status(503).json({error:'User profile is temporarily unavailable.'});
    }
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
