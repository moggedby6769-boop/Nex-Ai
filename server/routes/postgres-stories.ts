import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import { createPostgresRequireAuth } from '../postgres-security.ts';

const BUILTIN_AMBIENT_TRACKS = [
  { id: 'ambient-obsidian', title: 'Obsidian Drift', artist: 'NEX Studio Audio', durationSec: 45, preset: 'obsidian', source: 'builtin' },
  { id: 'ambient-violet', title: 'Violet Horizon', artist: 'NEX Studio Audio', durationSec: 45, preset: 'violet', source: 'builtin' },
  { id: 'ambient-cyan', title: 'Cyan Pulse', artist: 'NEX Studio Audio', durationSec: 45, preset: 'cyan', source: 'builtin' },
  { id: 'ambient-velvet', title: 'Velvet Night', artist: 'NEX Studio Audio', durationSec: 45, preset: 'velvet', source: 'builtin' },
  { id: 'ambient-tashkent', title: 'Samarkand Dawn', artist: 'NEX Studio Audio', durationSec: 45, preset: 'dawn', source: 'builtin' },
];

function parseJson(value: unknown, fallback: any) {
  try { return typeof value === 'string' ? JSON.parse(value) : value ?? fallback; } catch { return fallback; }
}

export function createPostgresStoriesRouter(pool: Pool) {
  const router = Router();
  router.use(createPostgresRequireAuth(pool));

  async function canView(story: any, viewerId: number) {
    if (Number(story.user_id) === viewerId) return true;
    if (Number(story.is_archived)) return false;
    const blocked = await pool.query(
      'SELECT 1 FROM blocked_users WHERE (user_id = $1 AND blocked_id = $2) OR (user_id = $2 AND blocked_id = $1) LIMIT 1',
      [story.user_id, viewerId],
    );
    if (blocked.rowCount) return false;
    const allowedIds = parseJson(story.privacy_user_ids_json, []);
    if (story.privacy === 'everyone') return true;
    if (story.privacy === 'selected') return Array.isArray(allowedIds) && allowedIds.includes(viewerId);
    if (story.privacy === 'except') return !Array.isArray(allowedIds) || !allowedIds.includes(viewerId);
    if (story.privacy === 'contacts') {
      const r = await pool.query('SELECT 1 FROM contacts WHERE user_id = $1 AND contact_id = $2', [story.user_id, viewerId]);
      return Boolean(r.rowCount);
    }
    if (story.privacy === 'close_friends') {
      const r = await pool.query('SELECT 1 FROM close_friends WHERE user_id = $1 AND friend_id = $2', [story.user_id, viewerId]);
      return Boolean(r.rowCount);
    }
    return false;
  }

  router.get('/stories', async (req: Request, res: Response) => {
    const viewerId = Number((req as any).authUser.id);
    try {
      const [settingsResult, rowsResult, archivedResult] = await Promise.all([
        pool.query("SELECT key, value_json FROM platform_settings WHERE key IN ('stories_enabled','stories_max_duration_hours','stories_max_video_sec','stories_max_file_mb')"),
        pool.query(`SELECT s.*, u.full_name, u.username, u.avatar_url, u.is_verified, u.is_premium, u.avatar_decoration, u.privacy_photo, u.privacy_online, u.privacy_last_seen, u.privacy_phone,
          EXISTS(SELECT 1 FROM story_views sv WHERE sv.story_id = s.id AND sv.viewer_id = $1) AS viewed_by_me,
          (SELECT COUNT(*)::int FROM story_views sv WHERE sv.story_id = s.id) AS views_count,
          (SELECT emoji FROM story_reactions sr WHERE sr.story_id = s.id AND sr.user_id = $1) AS my_reaction
          FROM stories s JOIN users u ON u.id = s.user_id
          WHERE u.status = 'approved' AND s.is_archived = 0 AND s.expires_at::timestamptz > NOW()
          ORDER BY s.created_at ASC`, [viewerId]),
        pool.query("SELECT * FROM stories WHERE user_id = $1 AND (is_archived = 1 OR expires_at::timestamptz <= NOW()) ORDER BY created_at DESC LIMIT 30", [viewerId]),
      ]);
      const settings = Object.fromEntries(settingsResult.rows.map(r => [r.key, parseJson(r.value_json, null)]));
      const byUser = new Map<number, any>();
      for (const row of rowsResult.rows) {
        if (!(await canView(row, viewerId))) continue;
        const ownerId = Number(row.user_id);
        const contact = await pool.query('SELECT 1 FROM contacts WHERE user_id = $1 AND contact_id = $2', [viewerId, ownerId]);
        if (!byUser.has(ownerId)) {
          const canSeePhoto = ownerId === viewerId || row.privacy_photo === 'everyone' || (row.privacy_photo === 'contacts' && Boolean(contact.rowCount));
          byUser.set(ownerId, {
            user: {
              id: ownerId, full_name: row.full_name, username: row.username,
              avatar_url: canSeePhoto ? row.avatar_url || '' : '',
              is_verified: Boolean(row.is_verified), is_premium: Boolean(row.is_premium),
              avatar_decoration: row.avatar_decoration || 'none',
            },
            stories: [], hasUnseen: false,
          });
        }
        const group = byUser.get(ownerId);
        const viewed = Boolean(row.viewed_by_me);
        if (!viewed) group.hasUnseen = true;
        group.stories.push({
          id: Number(row.id), user_id: ownerId, media_type: row.media_type, media_url: row.media_url,
          text_content: row.text_content, caption: row.caption, overlays: parseJson(row.overlays_json, []),
          settings: parseJson(row.settings_json, {}), bg_style: row.bg_style, music: parseJson(row.music_json, null),
          privacy: row.privacy, duration_hours: Number(row.duration_hours), viewed_by_me: viewed,
          views_count: ownerId === viewerId ? Number(row.views_count) : undefined,
          my_reaction: row.my_reaction || null, expires_at: row.expires_at, created_at: row.created_at,
        });
      }
      return res.json({
        feeds: Array.from(byUser.values()),
        archived: archivedResult.rows.map(a => ({ ...a, overlays: parseJson(a.overlays_json, []), music: parseJson(a.music_json, null), settings: parseJson(a.settings_json, {}) })),
        storySettings: {
          storiesEnabled: settings.stories_enabled !== false,
          maxDurationHours: Number(settings.stories_max_duration_hours) || 72,
          maxVideoSec: Number(settings.stories_max_video_sec) || 60,
          maxFileMb: Number(settings.stories_max_file_mb) || 50,
        },
      });
    } catch { return res.status(503).json({ error: 'Stories could not be loaded.' }); }
  });

  router.post('/stories', async (req: Request, res: Response) => {
    const user = (req as any).authUser;
    const userId = Number(user.id);
    const body = req.body || {};
    try {
      const settings = await pool.query("SELECT key, value_json FROM platform_settings WHERE key IN ('stories_enabled','stories_max_duration_hours')");
      const config = Object.fromEntries(settings.rows.map(r => [r.key, parseJson(r.value_json, null)]));
      if (config.stories_enabled === false) return res.status(403).json({ error: 'Stories publishing is currently disabled by platform administrators.' });
      const mediaType = ['image', 'video', 'text'].includes(body.media_type) ? body.media_type : 'text';
      const mediaUrl = String(body.media_url || '').trim();
      const textContent = String(body.text_content || '').trim().slice(0, 600);
      const caption = String(body.caption || '').trim().slice(0, 300);
      const bgStyle = String(body.bg_style || 'obsidian-violet').slice(0, 60);
      const privacy = ['everyone', 'contacts', 'close_friends', 'selected', 'except'].includes(body.privacy) ? body.privacy : 'everyone';
      const ids = Array.isArray(body.privacy_user_ids) ? body.privacy_user_ids.map(Number).filter(Number.isSafeInteger) : [];
      const maxHours = Number(config.stories_max_duration_hours) || 72;
      const choices = (user.is_premium ? [6,12,24,48,72] : [6,12,24]).filter(h => h <= maxHours);
      const requested = Number(body.duration_hours) || 24;
      const duration = choices.includes(requested) ? requested : choices[choices.length - 1] || 24;
      if (mediaType === 'text' && !textContent) return res.status(400).json({ error: 'Text story cannot be empty.' });
      if ((mediaType === 'image' || mediaType === 'video') && !mediaUrl) return res.status(400).json({ error: 'Media URL is required for photo/video stories.' });
      const raw = body.settings || {};
      const cleanSettings = {
        textAlign: ['left','center','right'].includes(raw.textAlign) ? raw.textAlign : 'center',
        textEffect: ['none','glow','float','neon','outline'].includes(raw.textEffect) ? raw.textEffect : 'none',
        fontId: ['display','sans','mono'].includes(raw.fontId) ? raw.fontId : 'display',
        textColor: typeof raw.textColor === 'string' ? raw.textColor.slice(0,20) : '#FFFFFF',
        trimStart: Number.isFinite(Number(raw.trimStart)) ? Math.max(0,Number(raw.trimStart)) : 0,
        trimEnd: Number.isFinite(Number(raw.trimEnd)) ? Math.max(0,Number(raw.trimEnd)) : 0,
        videoVolume: Number.isFinite(Number(raw.videoVolume)) ? Math.max(0,Math.min(1,Number(raw.videoVolume))) : 1,
        musicVolume: Number.isFinite(Number(raw.musicVolume)) ? Math.max(0,Math.min(1,Number(raw.musicVolume))) : 0.65,
      };
      const result = await pool.query(
        `INSERT INTO stories (user_id,media_type,media_url,text_content,caption,overlays_json,settings_json,bg_style,music_json,privacy,privacy_user_ids_json,duration_hours,expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,(NOW() + ($12::bigint * INTERVAL '1 hour'))::text) RETURNING *`,
        [userId,mediaType,mediaUrl,textContent,caption,JSON.stringify(Array.isArray(body.overlays)?body.overlays.slice(0,30):[]),JSON.stringify(cleanSettings),bgStyle,JSON.stringify(body.music||null),privacy,JSON.stringify(ids),duration],
      );
      const story = result.rows[0];
      return res.status(201).json({ story: { ...story, overlays: parseJson(story.overlays_json, []), settings: cleanSettings, music: parseJson(story.music_json, null) } });
    } catch { return res.status(503).json({ error: 'Story could not be published.' }); }
  });

  router.post('/stories/:id/view', async (req: Request, res: Response) => {
    const viewerId = Number((req as any).authUser.id);
    const storyId = Number(req.params.id);
    if (!Number.isSafeInteger(storyId) || storyId < 1) return res.status(400).json({ error: 'Invalid story ID.' });
    try {
      const found = await pool.query('SELECT * FROM stories WHERE id = $1 LIMIT 1', [storyId]);
      if (!found.rows[0] || !(await canView(found.rows[0], viewerId))) return res.status(404).json({ error: 'Story not found.' });
      if (Number(found.rows[0].user_id) !== viewerId) await pool.query('INSERT INTO story_views (story_id,viewer_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [storyId,viewerId]);
      return res.json({ success: true });
    } catch { return res.status(503).json({ error: 'Story view could not be recorded.' }); }
  });

  router.post('/stories/:id/react', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const storyId = Number(req.params.id);
    const emoji = String(req.body?.emoji || '').trim().slice(0, 16);
    if (!Number.isSafeInteger(storyId) || storyId < 1 || !emoji) return res.status(400).json({ error: 'Invalid story reaction.' });
    try {
      const found = await pool.query('SELECT * FROM stories WHERE id = $1 LIMIT 1', [storyId]);
      if (!found.rows[0] || !(await canView(found.rows[0], userId))) return res.status(404).json({ error: 'Story not found.' });
      await pool.query('INSERT INTO story_reactions (story_id,user_id,emoji) VALUES ($1,$2,$3) ON CONFLICT (story_id,user_id) DO UPDATE SET emoji = EXCLUDED.emoji, created_at = CURRENT_TIMESTAMP::text', [storyId,userId,emoji]);
      return res.json({ success: true, emoji });
    } catch { return res.status(503).json({ error: 'Story reaction could not be saved.' }); }
  });


  router.post('/stories/:id/reply', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const storyId = Number(req.params.id);
    const messageText = String(req.body?.text || '').trim().slice(0, 1000);
    if (!Number.isSafeInteger(storyId) || storyId < 1 || !messageText) {
      return res.status(400).json({ error: 'Reply text is required.' });
    }
    const client = await pool.connect();
    try {
      const storyResult = await client.query('SELECT * FROM stories WHERE id=$1', [storyId]);
      const story = storyResult.rows[0];
      if (!story || Number(story.user_id) === userId || !(await canView(story, userId))) {
        return res.status(404).json({ error: 'Story not available for reply.' });
      }
      await client.query('BEGIN');
      const existing = await client.query(
        `SELECT c.id FROM chats c
         JOIN chat_members cm1 ON cm1.chat_id=c.id AND cm1.user_id=$1 AND cm1.is_banned=0
         JOIN chat_members cm2 ON cm2.chat_id=c.id AND cm2.user_id=$2 AND cm2.is_banned=0
         WHERE c.type='private' ORDER BY c.id LIMIT 1`,
        [userId, Number(story.user_id)],
      );
      let chatId: number;
      if (existing.rows[0]) {
        chatId = Number(existing.rows[0].id);
      } else {
        const created = await client.query("INSERT INTO chats (type,title,created_by) VALUES ('private','',$1) RETURNING id", [userId]);
        chatId = Number(created.rows[0].id);
        await client.query("INSERT INTO chat_members (chat_id,user_id,role,can_post,can_delete) VALUES ($1,$2,'member',1,1),($1,$3,'member',1,1)", [chatId,userId,Number(story.user_id)]);
      }
      const metadata = { storyReply: { storyId, caption: story.caption || story.text_content || '' } };
      const inserted = await client.query(
        "INSERT INTO messages (chat_id,sender_id,type,content,metadata_json) VALUES ($1,$2,'text',$3,$4) RETURNING id,chat_id,sender_id,type,content,metadata_json,created_at",
        [chatId,userId,messageText,JSON.stringify(metadata)],
      );
      await client.query('UPDATE chats SET updated_at=CURRENT_TIMESTAMP::text WHERE id=$1',[chatId]);
      await client.query(
        "INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,'message','New message',$2,$3)",
        [Number(story.user_id),String((req as any).authUser.full_name || 'Someone') + ' replied to your story.',JSON.stringify({chatId,messageId:Number(inserted.rows[0].id),storyId})],
      );
      await client.query('COMMIT');
      return res.status(201).json({ success: true, chatId, message: { ...inserted.rows[0], metadata } });
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return res.status(503).json({ error: 'Story reply could not be sent.' });
    } finally {
      client.release();
    }
  });

  router.get('/stories/:id/viewers', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const storyId = Number(req.params.id);
    try {
      const owner = await pool.query('SELECT user_id FROM stories WHERE id = $1', [storyId]);
      if (!owner.rows[0]) return res.status(404).json({ error: 'Story not found.' });
      if (Number(owner.rows[0].user_id) !== userId) return res.status(403).json({ error: 'Access denied.' });
      const result = await pool.query(`SELECT u.id,u.full_name,u.username,u.avatar_url,u.is_verified,sv.viewed_at
        FROM story_views sv JOIN users u ON u.id = sv.viewer_id LEFT JOIN story_reactions sr ON sr.story_id = sv.story_id AND sr.user_id = sv.viewer_id WHERE sv.story_id = $1 ORDER BY sv.viewed_at DESC`, [storyId]);
      return res.json({ viewers: result.rows });
    } catch { return res.status(503).json({ error: 'Story viewers could not be loaded.' }); }
  });

  router.patch('/stories/:id/archive', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const storyId = Number(req.params.id);
    try {
      const isArchived = req.body?.is_archived ? 1 : 0;
      const result = await pool.query('UPDATE stories SET is_archived = $1 WHERE id = $2 AND user_id = $3 RETURNING is_archived', [isArchived,storyId,userId]);
      if (!result.rows[0]) return res.status(404).json({ error: 'Story not found.' });
      return res.json({ success: true, is_archived: Boolean(result.rows[0].is_archived) });
    } catch { return res.status(503).json({ error: 'Story archive status could not be changed.' }); }
  });

  router.delete('/stories/:id', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const storyId = Number(req.params.id);
    try {
      const result = await pool.query('DELETE FROM stories WHERE id = $1 AND user_id = $2 RETURNING id', [storyId,userId]);
      if (!result.rowCount) return res.status(404).json({ error: 'Story not found.' });
      return res.json({ success: true });
    } catch { return res.status(503).json({ error: 'Story could not be deleted.' }); }
  });

  router.get('/close-friends', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    try {
      const result = await pool.query(`SELECT u.id,u.full_name,u.username,u.avatar_url
        FROM close_friends cf JOIN users u ON u.id = cf.friend_id WHERE cf.user_id = $1 ORDER BY u.full_name`, [userId]);
      return res.json({ closeFriends: result.rows });
    } catch { return res.status(503).json({ error: 'Close friends could not be loaded.' }); }
  });

  router.post('/close-friends', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const friendId = Number(req.body?.userId ?? req.body?.user_id);
    if (!Number.isSafeInteger(friendId) || friendId < 1 || friendId === userId) return res.status(400).json({ error: 'Invalid close friend.' });
    try {
      const exists = await pool.query('SELECT 1 FROM users WHERE id = $1 AND status = \'approved\'', [friendId]);
      if (!exists.rowCount) return res.status(404).json({ error: 'User not found.' });
      await pool.query('INSERT INTO close_friends (user_id,friend_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [userId,friendId]);
      return res.json({ success: true });
    } catch { return res.status(503).json({ error: 'Close friend could not be added.' }); }
  });

  router.delete('/close-friends/:id', async (req: Request, res: Response) => {
    const userId = Number((req as any).authUser.id);
    const friendId = Number(req.params.id);
    try {
      await pool.query('DELETE FROM close_friends WHERE user_id = $1 AND friend_id = $2', [userId,friendId]);
      return res.json({ success: true });
    } catch { return res.status(503).json({ error: 'Close friend could not be removed.' }); }
  });


  async function handleMusicSearch(req: Request, res: Response) {
    const q = String(req.query.q || '').trim().toLowerCase();
    const musicApiKey = (process.env.MUSIC_API_KEY || '').trim();
    if (musicApiKey) {
      try {
        const response = await fetch(`https://api.jamendo.com/v3.0/tracks/?client_id=${encodeURIComponent(musicApiKey)}&format=json&limit=12&search=${encodeURIComponent(q || 'ambient')}`);
        if (response.ok) {
          const data: any = await response.json();
          const tracks = (data.results || []).map((track: any) => ({
            id: `jamendo-${track.id}`, title: track.name, artist: track.artist_name,
            coverUrl: track.album_image || track.image || '', durationSec: track.duration || 30,
            audioUrl: track.audio, source: 'licensed_api',
          }));
          return res.json({ tracks, licensedApiConfigured: true, sourceNote: 'Connected to external licensed music catalog.' });
        }
      } catch { /* Use built-in tracks if the catalog is unavailable. */ }
    }
    const tracks = q ? BUILTIN_AMBIENT_TRACKS.filter(track => track.title.toLowerCase().includes(q) || track.artist.toLowerCase().includes(q)) : BUILTIN_AMBIENT_TRACKS;
    return res.json({
      tracks, licensedApiConfigured: Boolean(musicApiKey),
      sourceNote: musicApiKey ? 'Connected to external licensed music catalog.' : 'Using built-in NEX Studio Audio tracks or upload your own audio. Configure MUSIC_API_KEY for licensed catalog search.',
    });
  }
  router.get('/stories/music/search', handleMusicSearch);
  router.get('/music/search', handleMusicSearch);

  return router;
}
