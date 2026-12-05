import { Router } from 'express';
import { db, getPlatformSettings } from '../db.ts';
import { requireAuth, sanitizeUserPublic, createNotification, type AuthenticatedRequest } from '../security.ts';
import { sendToUser } from '../realtime.ts';

export const storiesRouter = Router();

storiesRouter.use(requireAuth);

const BUILTIN_AMBIENT_TRACKS = [
  { id: 'ambient-obsidian', title: 'Obsidian Drift', artist: 'NEX Studio Audio', durationSec: 45, preset: 'obsidian', source: 'builtin' },
  { id: 'ambient-violet', title: 'Violet Horizon', artist: 'NEX Studio Audio', durationSec: 45, preset: 'violet', source: 'builtin' },
  { id: 'ambient-cyan', title: 'Cyan Pulse', artist: 'NEX Studio Audio', durationSec: 45, preset: 'cyan', source: 'builtin' },
  { id: 'ambient-velvet', title: 'Velvet Night', artist: 'NEX Studio Audio', durationSec: 45, preset: 'velvet', source: 'builtin' },
  { id: 'ambient-tashkent', title: 'Samarkand Dawn', artist: 'NEX Studio Audio', durationSec: 45, preset: 'dawn', source: 'builtin' },
];

function canViewStory(story: any, viewerId: number): boolean {
  if (story.user_id === viewerId) return true;
  if (story.is_archived) return false;

  const isBlocked = db
    .prepare(`SELECT 1 FROM blocked_users WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)`)
    .get(story.user_id, viewerId, viewerId, story.user_id);
  if (isBlocked) return false;

  const privacy = story.privacy;
  let userIds: number[] = [];
  try {
    userIds = JSON.parse(story.privacy_user_ids_json || '[]');
  } catch {
    userIds = [];
  }

  if (privacy === 'everyone') return true;
  if (privacy === 'contacts') {
    return Boolean(db.prepare(`SELECT 1 FROM contacts WHERE user_id = ? AND contact_id = ?`).get(story.user_id, viewerId));
  }
  if (privacy === 'close_friends') {
    return Boolean(db.prepare(`SELECT 1 FROM close_friends WHERE user_id = ? AND friend_id = ?`).get(story.user_id, viewerId));
  }
  if (privacy === 'selected') {
    return userIds.includes(viewerId);
  }
  if (privacy === 'except') {
    return !userIds.includes(viewerId);
  }
  return false;
}

storiesRouter.get('/stories', (req: AuthenticatedRequest, res) => {
  const viewerId = req.authUser!.id;
  const platform = getPlatformSettings();
  const rows = db
    .prepare(
      `SELECT s.*, u.full_name, u.username, u.avatar_url, u.is_verified, u.is_premium, u.avatar_decoration, u.privacy_photo,
              u.privacy_online, u.privacy_last_seen, u.privacy_phone,
              EXISTS(SELECT 1 FROM story_views sv WHERE sv.story_id = s.id AND sv.viewer_id = ?) as viewed_by_me,
              (SELECT COUNT(*) FROM story_views sv WHERE sv.story_id = s.id) as views_count,
              (SELECT emoji FROM story_reactions sr WHERE sr.story_id = s.id AND sr.user_id = ?) as my_reaction
       FROM stories s
       JOIN users u ON u.id = s.user_id
       WHERE u.status = 'approved' AND s.is_archived = 0 AND datetime(s.expires_at) > datetime('now')
       ORDER BY s.created_at ASC`
    )
    .all(viewerId, viewerId) as any[];

  const visible = rows.filter((r) => canViewStory(r, viewerId));

  const byUser = new Map<number, { user: any; stories: any[]; hasUnseen: boolean }>();
  for (const r of visible) {
    const isContact = Boolean(db.prepare(`SELECT 1 FROM contacts WHERE user_id = ? AND contact_id = ?`).get(viewerId, r.user_id));
    if (!byUser.has(r.user_id)) {
      byUser.set(r.user_id, {
        user: sanitizeUserPublic(
          {
            id: r.user_id,
            full_name: r.full_name,
            username: r.username,
            avatar_url: r.avatar_url,
            is_verified: r.is_verified,
            is_premium: r.is_premium,
            avatar_decoration: r.avatar_decoration,
            privacy_photo: r.privacy_photo,
            privacy_online: r.privacy_online,
            privacy_last_seen: r.privacy_last_seen,
            privacy_phone: r.privacy_phone,
          },
          viewerId,
          isContact
        ),
        stories: [],
        hasUnseen: false,
      });
    }
    const entry = byUser.get(r.user_id)!;
    let overlays = [];
    let music = null;
    let settings = {};
    try {
      overlays = JSON.parse(r.overlays_json || '[]');
    } catch {
      overlays = [];
    }
    try {
      music = JSON.parse(r.music_json || 'null');
    } catch {
      music = null;
    }
    try {
      settings = JSON.parse(r.settings_json || '{}');
    } catch {
      settings = {};
    }

    const viewed = Boolean(r.viewed_by_me);
    if (!viewed) entry.hasUnseen = true;

    entry.stories.push({
      id: r.id,
      user_id: r.user_id,
      media_type: r.media_type,
      media_url: r.media_url,
      text_content: r.text_content,
      caption: r.caption,
      overlays,
      settings,
      bg_style: r.bg_style,
      music,
      privacy: r.privacy,
      duration_hours: r.duration_hours,
      viewed_by_me: viewed,
      views_count: r.user_id === viewerId ? r.views_count : undefined,
      my_reaction: r.my_reaction || null,
      expires_at: r.expires_at,
      created_at: r.created_at,
    });
  }

  const archived = db
    .prepare(`SELECT * FROM stories WHERE user_id = ? AND (is_archived = 1 OR datetime(expires_at) <= datetime('now')) ORDER BY created_at DESC LIMIT 30`)
    .all(viewerId) as any[];

  res.json({
    feeds: Array.from(byUser.values()),
    archived: archived.map((a) => ({
      ...a,
      overlays: JSON.parse(a.overlays_json || '[]'),
      music: JSON.parse(a.music_json || 'null'),
      settings: JSON.parse(a.settings_json || '{}'),
    })),
    storySettings: {
      storiesEnabled: Boolean(platform.stories_enabled),
      maxDurationHours: Number(platform.stories_max_duration_hours) || 72,
      maxVideoSec: Number(platform.stories_max_video_sec) || 60,
      maxFileMb: Number(platform.stories_max_file_mb) || 50,
    },
  });
});

storiesRouter.post('/stories', (req: AuthenticatedRequest, res) => {
  const platform = getPlatformSettings();
  if (!platform.stories_enabled) {
    return res.status(403).json({ error: 'Stories publishing is currently disabled by platform administrators.' });
  }

  const userId = req.authUser!.id;
  const body = req.body || {};
  const mediaType = ['image', 'video', 'text'].includes(body.media_type) ? body.media_type : 'text';
  const mediaUrl = String(body.media_url || '').trim();
  const textContent = String(body.text_content || '').trim().slice(0, 600);
  const caption = String(body.caption || '').trim().slice(0, 300);
  const bgStyle = String(body.bg_style || 'obsidian-violet').slice(0, 60);
  const privacy = ['everyone', 'contacts', 'close_friends', 'selected', 'except'].includes(body.privacy)
    ? body.privacy
    : 'everyone';
  const privacyUserIds = Array.isArray(body.privacy_user_ids) ? body.privacy_user_ids.map(Number).filter(Number.isInteger) : [];
  const requestedHours = Number(body.duration_hours) || 24;
  const maxAllowedByAdmin = Number(platform.stories_max_duration_hours) || 72;
  const allowedHours = (req.authUser!.is_premium ? [6, 12, 24, 48, 72] : [6, 12, 24]).filter((h) => h <= maxAllowedByAdmin);
  const durationHours = allowedHours.includes(requestedHours) ? requestedHours : allowedHours[allowedHours.length - 1] || 24;

  if (mediaType === 'text' && !textContent) {
    return res.status(400).json({ error: 'Text story cannot be empty.' });
  }
  if ((mediaType === 'image' || mediaType === 'video') && !mediaUrl) {
    return res.status(400).json({ error: 'Media URL is required for photo/video stories.' });
  }

  const rawSettings = body.settings || {};
  const cleanSettings = {
    textAlign: ['left', 'center', 'right'].includes(rawSettings.textAlign) ? rawSettings.textAlign : 'center',
    textEffect: ['none', 'glow', 'float', 'neon', 'outline'].includes(rawSettings.textEffect) ? rawSettings.textEffect : 'none',
    fontId: ['display', 'sans', 'mono'].includes(rawSettings.fontId) ? rawSettings.fontId : 'display',
    textColor: typeof rawSettings.textColor === 'string' ? rawSettings.textColor.slice(0, 20) : '#FFFFFF',
    trimStart: Number.isFinite(Number(rawSettings.trimStart)) ? Math.max(0, Number(rawSettings.trimStart)) : 0,
    trimEnd: Number.isFinite(Number(rawSettings.trimEnd)) ? Math.max(0, Number(rawSettings.trimEnd)) : 0,
    videoVolume: Number.isFinite(Number(rawSettings.videoVolume)) ? Math.max(0, Math.min(1, Number(rawSettings.videoVolume))) : 1,
    musicVolume: Number.isFinite(Number(rawSettings.musicVolume)) ? Math.max(0, Math.min(1, Number(rawSettings.musicVolume))) : 0.65,
  };

  const overlaysJson = JSON.stringify(Array.isArray(body.overlays) ? body.overlays.slice(0, 30) : []);
  const musicJson = JSON.stringify(body.music || null);

  const info = db
    .prepare(
      `INSERT INTO stories (user_id, media_type, media_url, text_content, caption, overlays_json, settings_json, bg_style, music_json, privacy, privacy_user_ids_json, duration_hours, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+' || ? || ' hours'))`
    )
    .run(
      userId,
      mediaType,
      mediaUrl,
      textContent,
      caption,
      overlaysJson,
      JSON.stringify(cleanSettings),
      bgStyle,
      musicJson,
      privacy,
      JSON.stringify(privacyUserIds),
      durationHours,
      durationHours
    );

  const created = db.prepare(`SELECT * FROM stories WHERE id = ?`).get(Number(info.lastInsertRowid)) as any;

  const contacts = db.prepare(`SELECT contact_id FROM contacts WHERE user_id = ?`).all(userId) as { contact_id: number }[];
  for (const c of contacts) {
    sendToUser(c.contact_id, 'story:new', { userId, storyId: created.id });
  }

  res.status(201).json({
    story: {
      ...created,
      overlays: JSON.parse(created.overlays_json || '[]'),
      settings: cleanSettings,
      music: JSON.parse(created.music_json || 'null'),
    },
  });
});

storiesRouter.post('/stories/:id/view', (req: AuthenticatedRequest, res) => {
  const viewerId = req.authUser!.id;
  const storyId = Number(req.params.id);
  const story = db.prepare(`SELECT * FROM stories WHERE id = ?`).get(storyId) as any;
  if (!story || !canViewStory(story, viewerId)) {
    return res.status(404).json({ error: 'Story not found.' });
  }
  if (story.user_id !== viewerId) {
    db.prepare(`INSERT OR IGNORE INTO story_views (story_id, viewer_id) VALUES (?, ?)`).run(storyId, viewerId);
  }
  res.json({ success: true });
});

storiesRouter.get('/stories/:id/viewers', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const storyId = Number(req.params.id);
  const story = db.prepare(`SELECT user_id FROM stories WHERE id = ?`).get(storyId) as any;
  if (!story || story.user_id !== userId) {
    return res.status(403).json({ error: 'Only the story author can view the viewers list.' });
  }
  const viewers = db
    .prepare(
      `SELECT sv.viewed_at, u.id, u.full_name, u.username, u.avatar_url, sr.emoji as reaction
       FROM story_views sv
       JOIN users u ON u.id = sv.viewer_id
       LEFT JOIN story_reactions sr ON sr.story_id = sv.story_id AND sr.user_id = sv.viewer_id
       WHERE sv.story_id = ?
       ORDER BY sv.viewed_at DESC`
    )
    .all(storyId);
  res.json({ viewers });
});

storiesRouter.post('/stories/:id/react', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const storyId = Number(req.params.id);
  const emoji = String(req.body?.emoji || '').trim().slice(0, 16);
  const story = db.prepare(`SELECT * FROM stories WHERE id = ?`).get(storyId) as any;
  if (!story || !canViewStory(story, userId)) {
    return res.status(404).json({ error: 'Story not found.' });
  }

  db.prepare(
    `INSERT INTO story_reactions (story_id, user_id, emoji) VALUES (?, ?, ?)
     ON CONFLICT(story_id, user_id) DO UPDATE SET emoji = excluded.emoji`
  ).run(storyId, userId, emoji);

  if (story.user_id !== userId) {
    const notif = createNotification(
      story.user_id,
      'story_reaction',
      'Story Reaction',
      `${req.authUser!.full_name} reacted ${emoji} to your story.`,
      { storyId, fromUserId: userId, emoji }
    );
    sendToUser(story.user_id, 'notification:new', notif);
  }
  res.json({ success: true, emoji });
});

storiesRouter.post('/stories/:id/reply', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const storyId = Number(req.params.id);
  const text = String(req.body?.text || '').trim().slice(0, 1000);
  if (!text) return res.status(400).json({ error: 'Reply text is required.' });

  const story = db.prepare(`SELECT * FROM stories WHERE id = ?`).get(storyId) as any;
  if (!story || !canViewStory(story, userId) || story.user_id === userId) {
    return res.status(404).json({ error: 'Story not available for reply.' });
  }

  let chat = db
    .prepare(
      `SELECT c.id FROM chats c
       JOIN chat_members cm1 ON cm1.chat_id = c.id AND cm1.user_id = ?
       JOIN chat_members cm2 ON cm2.chat_id = c.id AND cm2.user_id = ?
       WHERE c.type = 'private'`
    )
    .get(userId, story.user_id) as { id: number } | undefined;

  let chatId = chat?.id;
  if (!chatId) {
    chatId = db.transaction(() => {
      const info = db.prepare(`INSERT INTO chats (type, title, created_by) VALUES ('private', '', ?)`).run(userId);
      const id = Number(info.lastInsertRowid);
      db.prepare(`INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete) VALUES (?, ?, 'member', 1, 1)`).run(id, userId);
      db.prepare(`INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete) VALUES (?, ?, 'member', 1, 1)`).run(
        id,
        story.user_id
      );
      return id;
    })();
  }

  const info = db
    .prepare(`INSERT INTO messages (chat_id, sender_id, type, content, metadata_json) VALUES (?, ?, 'text', ?, ?)`)
    .run(chatId, userId, text, JSON.stringify({ storyReply: { storyId, caption: story.caption || story.text_content } }));

  db.prepare(`UPDATE chats SET updated_at = datetime('now') WHERE id = ?`).run(chatId);
  sendToUser(story.user_id, 'message:new', {
    chatId,
    message: {
      id: Number(info.lastInsertRowid),
      chat_id: chatId,
      sender_id: userId,
      sender_name: req.authUser!.full_name,
      sender_username: req.authUser!.username,
      type: 'text',
      content: text,
      metadata: { storyReply: { storyId, caption: story.caption || story.text_content } },
      reactions: [],
      created_at: new Date().toISOString(),
    },
  });

  res.status(201).json({ success: true, chatId });
});

storiesRouter.patch('/stories/:id/archive', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const storyId = Number(req.params.id);
  const isArchived = req.body?.is_archived ? 1 : 0;
  const info = db.prepare(`UPDATE stories SET is_archived = ? WHERE id = ? AND user_id = ?`).run(isArchived, storyId, userId);
  if (info.changes === 0) return res.status(404).json({ error: 'Story not found.' });
  res.json({ success: true, is_archived: Boolean(isArchived) });
});

storiesRouter.delete('/stories/:id', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const storyId = Number(req.params.id);
  const info = db.prepare(`DELETE FROM stories WHERE id = ? AND user_id = ?`).run(storyId, userId);
  if (info.changes === 0) return res.status(404).json({ error: 'Story not found.' });
  res.json({ success: true });
});

async function handleMusicSearch(req: AuthenticatedRequest, res: any) {
  const q = String(req.query.q || '').trim().toLowerCase();
  const musicApiKey = (process.env.MUSIC_API_KEY || '').trim();

  if (musicApiKey) {
    try {
      const resp = await fetch(
        `https://api.jamendo.com/v3.0/tracks/?client_id=${encodeURIComponent(musicApiKey)}&format=json&limit=12&search=${encodeURIComponent(q || 'ambient')}`
      );
      if (resp.ok) {
        const data = (await resp.json()) as any;
        const tracks = (data.results || []).map((t: any) => ({
          id: `jamendo-${t.id}`,
          title: t.name,
          artist: t.artist_name,
          coverUrl: t.album_image || t.image || '',
          durationSec: t.duration || 30,
          audioUrl: t.audio,
          source: 'licensed_api',
        }));
        return res.json({ tracks, licensedApiConfigured: true, sourceNote: 'Connected to external licensed music catalog.' });
      }
    } catch {
      // Fallback to built-in synthesized tracks
    }
  }

  const filtered = q
    ? BUILTIN_AMBIENT_TRACKS.filter((t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q))
    : BUILTIN_AMBIENT_TRACKS;

  res.json({
    tracks: filtered,
    licensedApiConfigured: Boolean(musicApiKey),
    sourceNote: musicApiKey
      ? 'Connected to external licensed music catalog.'
      : 'Using built-in procedural NEX Studio Audio tracks or upload your own MP3/M4A file. Configure MUSIC_API_KEY for licensed commercial catalog search.',
  });
}

storiesRouter.get('/stories/music/search', handleMusicSearch);
storiesRouter.get('/music/search', handleMusicSearch);

storiesRouter.get('/close-friends', (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT u.id, u.full_name, u.username, u.avatar_url
       FROM close_friends cf JOIN users u ON u.id = cf.friend_id
       WHERE cf.user_id = ?`
    )
    .all(req.authUser!.id);
  res.json({ closeFriends: rows });
});

storiesRouter.post('/close-friends', (req: AuthenticatedRequest, res) => {
  const friendId = Number(req.body?.userId);
  if (!Number.isInteger(friendId) || friendId === req.authUser!.id) {
    return res.status(400).json({ error: 'Invalid user.' });
  }
  db.prepare(`INSERT OR IGNORE INTO close_friends (user_id, friend_id) VALUES (?, ?)`).run(req.authUser!.id, friendId);
  res.json({ success: true });
});

storiesRouter.delete('/close-friends/:id', (req: AuthenticatedRequest, res) => {
  db.prepare(`DELETE FROM close_friends WHERE user_id = ? AND friend_id = ?`).run(req.authUser!.id, Number(req.params.id));
  res.json({ success: true });
});
