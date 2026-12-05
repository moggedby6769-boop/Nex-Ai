import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { SUPER_ADMIN_PHONE } from './auth-constants.ts';
import { hashPassword, verifyPassword } from './password.ts';
export { SUPER_ADMIN_PHONE } from './auth-constants.ts';

// Set these to mounted persistent-volume paths in production so account data and uploads survive redeploys.
const RAILWAY_VOLUME_DIR = process.env.RAILWAY_VOLUME_MOUNT_PATH?.trim();
const DATA_DIR = path.resolve(
  process.env.NEX_DATA_DIR || RAILWAY_VOLUME_DIR || path.resolve(process.cwd(), 'data')
);
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const UPLOADS_DIR = path.resolve(
  process.env.NEX_UPLOADS_DIR ||
    (RAILWAY_VOLUME_DIR ? path.join(RAILWAY_VOLUME_DIR, 'uploads') : path.resolve(process.cwd(), 'uploads'))
);
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'nex.db');

// When a Railway Volume is first attached, preserve the existing ephemeral SQLite
// database and uploaded files by copying them into the mounted persistent directory.
if (RAILWAY_VOLUME_DIR) {
  const legacyDbPath = path.resolve(process.cwd(), 'data', 'nex.db');
  if (path.resolve(legacyDbPath) !== path.resolve(DB_PATH) && !fs.existsSync(DB_PATH) && fs.existsSync(legacyDbPath)) {
    fs.copyFileSync(legacyDbPath, DB_PATH);
    for (const suffix of ['-wal', '-shm']) {
      const source = legacyDbPath + suffix;
      if (fs.existsSync(source)) fs.copyFileSync(source, DB_PATH + suffix);
    }
  }

  const legacyUploadsDir = path.resolve(process.cwd(), 'uploads');
  if (path.resolve(legacyUploadsDir) !== path.resolve(UPLOADS_DIR) && fs.existsSync(legacyUploadsDir)) {
    fs.cpSync(legacyUploadsDir, UPLOADS_DIR, { recursive: true, force: false, errorOnExist: false });
  }
}

export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export { hashPassword, verifyPassword } from './password.ts';

function ensureColumn(table: string, column: string, definition: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export const DEFAULT_PLATFORM_SETTINGS: Record<string, any> = {
  stories_enabled: true,
  stories_max_duration_hours: 72,
  stories_max_video_sec: 60,
  stories_max_file_mb: 50,
  registration_approval_required: true,
  registration_auto_approve_seconds: 30,
  gifts_enabled: true,
  calls_enabled: true,
  discovery_enabled: true,
  maintenance_mode: false,
};

export function getPlatformSettings(): Record<string, any> {
  const rows = db.prepare(`SELECT key, value_json FROM platform_settings`).all() as { key: string; value_json: string }[];
  const merged: Record<string, any> = { ...DEFAULT_PLATFORM_SETTINGS };
  for (const r of rows) {
    try {
      merged[r.key] = JSON.parse(r.value_json);
    } catch {
      merged[r.key] = r.value_json;
    }
  }
  return merged;
}

export function setPlatformSetting(key: string, value: any) {
  db.prepare(
    `INSERT INTO platform_settings (key, value_json, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`
  ).run(key, JSON.stringify(value));
}

export function generateGiftSerial(giftId: number, totalSupply: number | null): { serial: string; editionNumber: number } {
  const count = (db.prepare(`SELECT COUNT(*) as c FROM gift_inventory WHERE gift_id = ?`).get(giftId) as { c: number }).c;
  const editionNumber = count + 1;
  const padded = String(editionNumber).padStart(3, '0');
  const serial = totalSupply ? `#${padded}/${totalSupply}` : `#NX-${giftId}${padded}`;
  return { serial, editionNumber };
}

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS quiz_progress (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      xp INTEGER NOT NULL DEFAULT 0,
      completed INTEGER NOT NULL DEFAULT 0,
      streak INTEGER NOT NULL DEFAULT 0,
      unlocked_level INTEGER NOT NULL DEFAULT 0,
      correct INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL DEFAULT 0,
      words_json TEXT NOT NULL DEFAULT '[]',
      missed_json TEXT NOT NULL DEFAULT '[]',
      done_json TEXT NOT NULL DEFAULT '[]',
      activity_json TEXT NOT NULL DEFAULT '{}',
      last_activity_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS quiz_sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      ended_at TEXT,
      seconds_active INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS quiz_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_id TEXT,
      event_type TEXT NOT NULL,
      level_name TEXT,
      topic TEXT,
      question TEXT,
      selected_answer TEXT,
      correct_answer TEXT,
      is_correct INTEGER,
      detail TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_quiz_events_user_created ON quiz_events(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_quiz_sessions_user_started ON quiz_sessions(user_id, started_at DESC);

    CREATE TABLE IF NOT EXISTS quiz_speaking_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      language TEXT NOT NULL DEFAULT 'en',
      level_name TEXT NOT NULL DEFAULT 'Beginner',
      question TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      audio_blob BLOB NOT NULL,
      duration_seconds INTEGER NOT NULL DEFAULT 0,
      analysis_json TEXT NOT NULL DEFAULT '{}',
      teacher_review_consent INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_quiz_speaking_user_created ON quiz_speaking_submissions(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS quiz_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      admin_id INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL DEFAULT 'Message from your teacher',
      body TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS email_verifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'code_sent', 'verified')),
      code_hash TEXT NOT NULL DEFAULT '',
      code_expires_at TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      bio TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'moderator', 'admin', 'super_admin')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'suspended', 'banned')),
      is_verified INTEGER NOT NULL DEFAULT 0,
      is_premium INTEGER NOT NULL DEFAULT 0,
      premium_expires_at TEXT,
      premium_plan_id INTEGER,
      avatar_decoration TEXT NOT NULL DEFAULT 'none',
      profile_theme TEXT NOT NULL DEFAULT 'graphite',
      privacy_online TEXT NOT NULL DEFAULT 'everyone' CHECK (privacy_online IN ('everyone', 'contacts', 'nobody')),
      privacy_last_seen TEXT NOT NULL DEFAULT 'everyone' CHECK (privacy_last_seen IN ('everyone', 'contacts', 'nobody')),
      privacy_phone TEXT NOT NULL DEFAULT 'contacts' CHECK (privacy_phone IN ('everyone', 'contacts', 'nobody')),
      privacy_photo TEXT NOT NULL DEFAULT 'everyone' CHECK (privacy_photo IN ('everyone', 'contacts', 'nobody')),
      language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ru', 'uz')),
      theme_mode TEXT NOT NULL DEFAULT 'dark' CHECK (theme_mode IN ('dark', 'light')),
      accent_color TEXT NOT NULL DEFAULT 'violet',
      chat_wallpaper TEXT NOT NULL DEFAULT 'graphite_waves',
      bubble_style TEXT NOT NULL DEFAULT 'rounded',
      animations_enabled INTEGER NOT NULL DEFAULT 1,
      notif_private INTEGER NOT NULL DEFAULT 1,
      notif_group INTEGER NOT NULL DEFAULT 1,
      notif_channel INTEGER NOT NULL DEFAULT 1,
      notif_story INTEGER NOT NULL DEFAULT 1,
      notif_sound INTEGER NOT NULL DEFAULT 1,
      notif_vibrate INTEGER NOT NULL DEFAULT 1,
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      device_name TEXT NOT NULL DEFAULT 'Web Browser',
      user_agent TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      revoked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS device_vaults (
      vault_id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS device_accounts (
      vault_id TEXT NOT NULL REFERENCES device_vaults(vault_id) ON DELETE CASCADE,
      session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      is_active INTEGER NOT NULL DEFAULT 0,
      added_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (vault_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'completed')),
      reason TEXT NOT NULL DEFAULT '',
      new_password_hash TEXT NOT NULL DEFAULT '',
      reviewed_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contacts (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      contact_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      nickname TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, contact_id)
    );

    CREATE TABLE IF NOT EXISTS friend_locations (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      accuracy REAL NOT NULL DEFAULT 0,
      sharing_enabled INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contact_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (from_user_id, to_user_id)
    );

    CREATE TABLE IF NOT EXISTS blocked_users (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, blocked_id)
    );

    CREATE TABLE IF NOT EXISTS close_friends (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      friend_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, friend_id)
    );

    CREATE TABLE IF NOT EXISTS chats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK (type IN ('saved', 'private', 'group', 'channel')),
      title TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      username TEXT UNIQUE,
      is_public INTEGER NOT NULL DEFAULT 0,
      invite_code TEXT UNIQUE,
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      slow_mode_sec INTEGER NOT NULL DEFAULT 0,
      comments_enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS chat_members (
      chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member', 'subscriber')),
      can_post INTEGER NOT NULL DEFAULT 1,
      can_delete INTEGER NOT NULL DEFAULT 0,
      can_ban INTEGER NOT NULL DEFAULT 0,
      can_invite INTEGER NOT NULL DEFAULT 1,
      is_banned INTEGER NOT NULL DEFAULT 0,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      is_archived INTEGER NOT NULL DEFAULT 0,
      is_muted INTEGER NOT NULL DEFAULT 0,
      marked_unread INTEGER NOT NULL DEFAULT 0,
      draft_text TEXT NOT NULL DEFAULT '',
      chat_theme_json TEXT NOT NULL DEFAULT '{}',
      last_read_message_id INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (chat_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL DEFAULT 'text' CHECK (type IN ('text', 'image', 'video', 'document', 'audio', 'voice', 'video_note', 'sticker', 'gif', 'location', 'gift', 'poll', 'system', 'call')),
      content TEXT NOT NULL DEFAULT '',
      media_url TEXT NOT NULL DEFAULT '',
      media_name TEXT NOT NULL DEFAULT '',
      media_mime TEXT NOT NULL DEFAULT '',
      media_size INTEGER NOT NULL DEFAULT 0,
      media_duration INTEGER NOT NULL DEFAULT 0,
      reply_to_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
      forwarded_from_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
      forwarded_from_name TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      is_pinned INTEGER NOT NULL DEFAULT 0,
      is_edited INTEGER NOT NULL DEFAULT 0,
      deleted_for_all INTEGER NOT NULL DEFAULT 0,
      scheduled_for TEXT,
      views_count INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS message_deletions (
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (message_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS message_reactions (
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (message_id, user_id, emoji)
    );

    CREATE TABLE IF NOT EXISTS message_reads (
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      read_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (message_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS poll_votes (
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      option_index INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (message_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS stories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      media_type TEXT NOT NULL DEFAULT 'text' CHECK (media_type IN ('image', 'video', 'text')),
      media_url TEXT NOT NULL DEFAULT '',
      text_content TEXT NOT NULL DEFAULT '',
      caption TEXT NOT NULL DEFAULT '',
      overlays_json TEXT NOT NULL DEFAULT '[]',
      settings_json TEXT NOT NULL DEFAULT '{}',
      bg_style TEXT NOT NULL DEFAULT 'obsidian-violet',
      music_json TEXT NOT NULL DEFAULT 'null',
      privacy TEXT NOT NULL DEFAULT 'everyone' CHECK (privacy IN ('everyone', 'contacts', 'close_friends', 'selected', 'except')),
      privacy_user_ids_json TEXT NOT NULL DEFAULT '[]',
      duration_hours INTEGER NOT NULL DEFAULT 24,
      is_archived INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS story_views (
      story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
      viewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      viewed_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (story_id, viewer_id)
    );

    CREATE TABLE IF NOT EXISTS story_reactions (
      story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (story_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id INTEGER REFERENCES chats(id) ON DELETE SET NULL,
      caller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      callee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      call_type TEXT NOT NULL DEFAULT 'audio' CHECK (call_type IN ('audio', 'video')),
      status TEXT NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing', 'active', 'ended', 'rejected', 'missed')),
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      answered_at TEXT,
      ended_at TEXT,
      duration_sec INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS gifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      emoji_fallback TEXT NOT NULL DEFAULT '🎁',
      collection_name TEXT NOT NULL DEFAULT 'Genesis Vault',
      model_type TEXT NOT NULL DEFAULT 'prism',
      accent_color TEXT NOT NULL DEFAULT '#A855F7',
      price_stars INTEGER NOT NULL CHECK (price_stars >= 0),
      rarity TEXT NOT NULL DEFAULT 'common' CHECK (rarity IN ('common', 'rare', 'epic', 'legendary', 'limited')),
      total_supply INTEGER,
      remaining_supply INTEGER,
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_new INTEGER NOT NULL DEFAULT 1,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      is_admin_only INTEGER NOT NULL DEFAULT 0,
      item_code TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Collectible',
      material_finish TEXT NOT NULL DEFAULT 'Sapphire Crystal',
      backdrop_style TEXT NOT NULL DEFAULT 'violet-nebula',
      animation_type TEXT NOT NULL DEFAULT 'spin',
      pattern_type TEXT NOT NULL DEFAULT 'faceted',
      secondary_color TEXT NOT NULL DEFAULT '#22D3EE',
      model_url TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS gift_inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gift_id INTEGER NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sender_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      message TEXT NOT NULL DEFAULT '',
      serial_number TEXT NOT NULL DEFAULT '',
      is_opened INTEGER NOT NULL DEFAULT 0,
      opened_at TEXT,
      attributes_json TEXT NOT NULL DEFAULT '{}',
      is_displayed_on_profile INTEGER NOT NULL DEFAULT 1,
      is_anonymous INTEGER NOT NULL DEFAULT 0,
      upgrade_level INTEGER NOT NULL DEFAULT 0,
      display_order INTEGER NOT NULL DEFAULT 0,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      custom_backdrop TEXT NOT NULL DEFAULT '',
      custom_finish TEXT NOT NULL DEFAULT '',
      purchased_at TEXT NOT NULL DEFAULT (datetime('now')),
      sent_at TEXT
    );

    CREATE TABLE IF NOT EXISTS gift_favorites (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      gift_id INTEGER NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, gift_id)
    );

    CREATE TABLE IF NOT EXISTS gift_ownership_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inventory_id INTEGER NOT NULL REFERENCES gift_inventory(id) ON DELETE CASCADE,
      from_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      to_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      event_type TEXT NOT NULL CHECK (event_type IN ('mint', 'gift', 'admin_grant', 'upgrade', 'resale')),
      price_stars INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS gift_marketplace_listings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inventory_id INTEGER NOT NULL UNIQUE REFERENCES gift_inventory(id) ON DELETE CASCADE,
      seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      price_stars INTEGER NOT NULL CHECK (price_stars > 0),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sold', 'cancelled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      sold_at TEXT
    );

    CREATE TABLE IF NOT EXISTS stars_wallets (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
      total_earned INTEGER NOT NULL DEFAULT 0,
      total_spent INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stars_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount INTEGER NOT NULL,
      balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
      tx_type TEXT NOT NULL CHECK (tx_type IN ('purchase', 'gift_buy', 'gift_send', 'admin_grant', 'admin_revoke', 'refund', 'reward', 'store_buy')),
      reference_id TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      actor_id INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stars_packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      stars_amount INTEGER NOT NULL CHECK (stars_amount > 0),
      price_uzs INTEGER NOT NULL CHECK (price_uzs > 0),
      bonus_stars INTEGER NOT NULL DEFAULT 0,
      is_popular INTEGER NOT NULL DEFAULT 0,
      is_enabled INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS premium_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      duration_days INTEGER NOT NULL CHECK (duration_days > 0),
      price_uzs INTEGER NOT NULL CHECK (price_uzs > 0),
      price_stars INTEGER NOT NULL DEFAULT 0,
      benefits_json TEXT NOT NULL DEFAULT '[]',
      is_enabled INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS store_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL CHECK (category IN ('sticker_pack', 'theme', 'avatar_decoration', 'profile_effect')),
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      price_stars INTEGER NOT NULL CHECK (price_stars >= 0),
      preview_json TEXT NOT NULL DEFAULT '{}',
      is_premium_only INTEGER NOT NULL DEFAULT 0,
      is_enabled INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS user_purchases (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES store_items(id) ON DELETE CASCADE,
      purchased_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, item_id)
    );

    CREATE TABLE IF NOT EXISTS payment_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL CHECK (provider IN ('click', 'payme', 'paynet', 'stars_internal')),
      item_type TEXT NOT NULL CHECK (item_type IN ('stars_package', 'premium_plan')),
      item_id INTEGER NOT NULL,
      amount_uzs INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'awaiting_provider_credentials', 'verified', 'failed', 'refunded')),
      provider_tx_id TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT NOT NULL UNIQUE,
      error_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      data_json TEXT NOT NULL DEFAULT '{}',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('user', 'message', 'group', 'channel')),
      target_id INTEGER NOT NULL,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
      resolution_note TEXT NOT NULL DEFAULT '',
      resolved_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      target_scope TEXT NOT NULL DEFAULT 'all' CHECK (target_scope IN ('all', 'premium', 'selected')),
      target_user_ids_json TEXT NOT NULL DEFAULT '[]',
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT '',
      target_id TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '{}',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS moderation_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      duration_hours INTEGER,
      expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS giveaways (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      prize_type TEXT NOT NULL CHECK (prize_type IN ('stars', 'gift', 'both')),
      stars_amount INTEGER NOT NULL DEFAULT 0,
      gift_id INTEGER REFERENCES gifts(id) ON DELETE SET NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      eligibility TEXT NOT NULL DEFAULT 'all' CHECK (eligibility IN ('all', 'premium', 'selected')),
      selected_user_ids_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'completed',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS giveaway_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      giveaway_id INTEGER NOT NULL REFERENCES giveaways(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      prize_description TEXT NOT NULL DEFAULT '',
      stars_awarded INTEGER NOT NULL DEFAULT 0,
      gift_inventory_id INTEGER REFERENCES gift_inventory(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_messages_chat_created ON messages(chat_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_chat_members_user ON chat_members(user_id);
    CREATE INDEX IF NOT EXISTS idx_stories_expires ON stories(expires_at, is_archived);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at);
    CREATE INDEX IF NOT EXISTS idx_stars_ledger_user ON stars_ledger(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
  `);

  // Safe idempotent column migrations for pre-existing databases
  ensureColumn('users', 'emoji_status', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('users', 'profile_color', `TEXT NOT NULL DEFAULT 'bronze'`);
  ensureColumn('users', 'profile_music_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn('users', 'send_sound', `INTEGER NOT NULL DEFAULT 1`);
  ensureColumn('users', 'send_by_enter', `INTEGER NOT NULL DEFAULT 1`);
  ensureColumn('users', 'last_login_at', `TEXT`);
  ensureColumn('users', 'suspended_until', `TEXT`);
  ensureColumn('users', 'suspension_reason', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('users', 'learning_language', `TEXT NOT NULL DEFAULT 'en'`);
  ensureColumn('users', 'quiz_onboarding_version', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('messages', 'client_msg_id', `TEXT`);
  ensureColumn('chat_members', 'chat_theme_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn('stories', 'settings_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn('gifts', 'collection_name', `TEXT NOT NULL DEFAULT 'Genesis Vault'`);
  ensureColumn('gifts', 'model_type', `TEXT NOT NULL DEFAULT 'prism'`);
  ensureColumn('gifts', 'accent_color', `TEXT NOT NULL DEFAULT '#A855F7'`);
  ensureColumn('gifts', 'is_admin_only', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('gifts', 'item_code', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('gifts', 'category', `TEXT NOT NULL DEFAULT 'Collectible'`);
  ensureColumn('gifts', 'material_finish', `TEXT NOT NULL DEFAULT 'Sapphire Crystal'`);
  ensureColumn('gifts', 'backdrop_style', `TEXT NOT NULL DEFAULT 'violet-nebula'`);
  ensureColumn('gifts', 'animation_type', `TEXT NOT NULL DEFAULT 'spin'`);
  ensureColumn('gifts', 'pattern_type', `TEXT NOT NULL DEFAULT 'faceted'`);
  ensureColumn('gifts', 'secondary_color', `TEXT NOT NULL DEFAULT '#22D3EE'`);
  ensureColumn('gifts', 'model_url', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('gift_inventory', 'serial_number', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('gift_inventory', 'is_opened', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('gift_inventory', 'opened_at', `TEXT`);
  ensureColumn('gift_inventory', 'attributes_json', `TEXT NOT NULL DEFAULT '{}'`);
  ensureColumn('gift_inventory', 'upgrade_level', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('gift_inventory', 'display_order', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('gift_inventory', 'is_pinned', `INTEGER NOT NULL DEFAULT 0`);
  ensureColumn('gift_inventory', 'custom_backdrop', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('gift_inventory', 'custom_finish', `TEXT NOT NULL DEFAULT ''`);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_messages_client_id ON messages(chat_id, sender_id, client_msg_id);
    CREATE INDEX IF NOT EXISTS idx_moderation_history_user ON moderation_history(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_giveaway_entries_gid ON giveaway_entries(giveaway_id);
    CREATE INDEX IF NOT EXISTS idx_gifts_catalog ON gifts(is_enabled, is_admin_only, collection_name, rarity, price_stars);
    CREATE INDEX IF NOT EXISTS idx_gift_inventory_owner ON gift_inventory(owner_id, is_pinned, display_order);
    CREATE INDEX IF NOT EXISTS idx_gift_market_status ON gift_marketplace_listings(status, price_stars);
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS telegram_purchase_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_type TEXT NOT NULL CHECK (item_type IN ('stars_package', 'premium_plan')),
      item_id INTEGER NOT NULL,
      item_name TEXT NOT NULL,
      amount_uzs INTEGER NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled')),
      idempotency_key TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS idx_telegram_orders_status ON telegram_purchase_orders(status, created_at);
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS marketplace_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      service TEXT NOT NULL CHECK (service IN ('telegram_stars', 'telegram_premium', 'steam_topup')),
      quantity INTEGER NOT NULL DEFAULT 0,
      months INTEGER NOT NULL DEFAULT 0,
      steam_amount_usd INTEGER NOT NULL DEFAULT 0,
      telegram_username TEXT NOT NULL,
      steam_login TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL,
      amount_uzs INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'awaiting_payment'
        CHECK (status IN ('awaiting_payment', 'awaiting_verification', 'payment_confirmed', 'completed', 'rejected', 'expired')),
      expires_at TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      admin_note TEXT NOT NULL DEFAULT '',
      email_sent INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS idx_marketplace_orders_status ON marketplace_orders(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_marketplace_orders_user ON marketplace_orders(user_id, created_at DESC);
  `);
  try { db.exec("ALTER TABLE telegram_purchase_orders ADD COLUMN reason TEXT NOT NULL DEFAULT ''"); } catch {}
  db.prepare('UPDATE premium_plans SET price_uzs = 29000 WHERE duration_days = 30 AND price_uzs = 45000').run();
  db.prepare('UPDATE premium_plans SET price_uzs = 249000 WHERE duration_days = 365 AND price_uzs = 420000').run();
  seedPlatformDefaults();
}

function seedPlatformDefaults() {
  // Seed default platform settings if missing
  for (const [k, v] of Object.entries(DEFAULT_PLATFORM_SETTINGS)) {
    db.prepare(`INSERT OR IGNORE INTO platform_settings (key, value_json) VALUES (?, ?)`).run(k, JSON.stringify(v));
  }

  // 1. Ensure Super Admin account exists
  const envAdminPass = (process.env.NEX_ADMIN_PASSWORD || '').trim();
  const existingAdmin = db.prepare('SELECT id, password_hash FROM users WHERE phone = ?').get(SUPER_ADMIN_PHONE) as
    | { id: number; password_hash: string }
    | undefined;

  if (!existingAdmin) {
    const initialHash = envAdminPass ? hashPassword(envAdminPass) : '';
    const info = db
      .prepare(
        `INSERT INTO users (phone, username, full_name, bio, password_hash, role, status, is_verified, is_premium)
         VALUES (?, ?, ?, ?, ?, 'super_admin', 'approved', 1, 1)`
      )
      .run(
        SUPER_ADMIN_PHONE,
        'nex_admin',
        'NEX Administrator',
        'Platform Super Administrator',
        initialHash
      );
    const adminId = Number(info.lastInsertRowid);
    ensureUserBootstrap(adminId);
  } else {
    if (envAdminPass) {
      if (!verifyPassword(envAdminPass, existingAdmin.password_hash)) {
        db.prepare(`UPDATE users SET password_hash = ?, role = 'super_admin', status = 'approved', is_verified = 1 WHERE id = ?`).run(
          hashPassword(envAdminPass),
          existingAdmin.id
        );
      }
    }
    ensureUserBootstrap(existingAdmin.id);
  }

  // 2. Seed catalog Gifts if empty & upgrade metadata for existing seeded gifts
  const giftCount = (db.prepare('SELECT COUNT(*) as c FROM gifts').get() as { c: number }).c;
  if (giftCount === 0) {
    const insertGift = db.prepare(`
      INSERT INTO gifts (slug, name, description, image_url, emoji_fallback, collection_name, model_type, accent_color, price_stars, rarity, total_supply, remaining_supply, is_featured, is_new, is_enabled)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    insertGift.run(
      'crystal-lotus',
      'Crystal Lotus',
      'Hand-faceted violet crystal bloom symbolizing clarity and calm presence.',
      '/src/assets/images/gift_crystal_lotus_1796191768204.jpg',
      '🪷',
      'Ethereal Flora',
      'lotus',
      '#A855F7',
      150,
      'epic',
      null,
      null,
      1,
      1
    );
    insertGift.run(
      'nebula-crown',
      'Nebula Crown',
      'Machined dark titanium crown inlaid with deep violet sapphire facets.',
      '/src/assets/images/gift_nebula_crown_1796191768221.jpg',
      '👑',
      'Astral Royalty',
      'crown',
      '#F59E0B',
      400,
      'legendary',
      250,
      250,
      1,
      1
    );
    insertGift.run(
      'stargazer-helmet',
      'Stargazer Helmet',
      'Limited edition matte graphite explorer helmet with iridescent cyan visor.',
      '/src/assets/images/gift_astronaut_helmet_1796191768941.jpg',
      '🪐',
      'Cosmos Limited',
      'helmet',
      '#06B6D4',
      300,
      'limited',
      100,
      100,
      1,
      1
    );
    insertGift.run(
      'velvet-rose',
      'Velvet Rose',
      'Classic sculpted ruby crystal rose encased in an optical glass pedestal.',
      '',
      '🌹',
      'Classic Tokens',
      'rose',
      '#F43F5E',
      25,
      'common',
      null,
      null,
      0,
      0
    );
    insertGift.run(
      'aurora-prism',
      'Aurora Prism',
      'Refracted cyan-violet prism collectible for milestone celebrations.',
      '',
      '💎',
      'Chroma Vault',
      'prism',
      '#22D3EE',
      90,
      'rare',
      null,
      null,
      0,
      1
    );
    insertGift.run(
      'obsidian-trophy',
      'Obsidian Trophy',
      'Limited obsidian & brushed gold monolith honoring extraordinary milestones.',
      '',
      '🏆',
      'Founder Series',
      'trophy',
      '#FBBF24',
      650,
      'limited',
      50,
      50,
      1,
      1
    );
  }
  db.prepare(`UPDATE gifts SET collection_name = 'Flowers', category = 'Botanical', model_type = 'lotus', accent_color = '#A855F7', secondary_color = '#22D3EE', material_finish = 'Sapphire Crystal', backdrop_style = 'violet-nebula', animation_type = 'float', pattern_type = 'filigree', item_code = 'NX-FLW-0001' WHERE slug = 'crystal-lotus'`).run();
  db.prepare(`UPDATE gifts SET collection_name = 'Legendary', category = 'Royalty', model_type = 'crown', accent_color = '#F59E0B', secondary_color = '#A855F7', material_finish = 'Brushed Gold', backdrop_style = 'golden-vault', animation_type = 'spin', pattern_type = 'damask', item_code = 'NX-LEG-0001' WHERE slug = 'nebula-crown'`).run();
  db.prepare(`UPDATE gifts SET collection_name = 'Space', category = 'Exploration', model_type = 'helmet', accent_color = '#06B6D4', secondary_color = '#8B5CF6', material_finish = 'Iridescent Chrome', backdrop_style = 'midnight-cosmos', animation_type = 'orbit', pattern_type = 'constellation', item_code = 'NX-SPC-0001' WHERE slug = 'stargazer-helmet'`).run();
  db.prepare(`UPDATE gifts SET collection_name = 'Flowers', category = 'Botanical', model_type = 'rose', accent_color = '#F43F5E', secondary_color = '#FBBF24', material_finish = 'Rose Quartz', backdrop_style = 'crimson-velvet', animation_type = 'shimmer', pattern_type = 'faceted', item_code = 'NX-FLW-0002' WHERE slug = 'velvet-rose'`).run();
  db.prepare(`UPDATE gifts SET collection_name = 'Exclusive', category = 'Chroma', model_type = 'prism', accent_color = '#22D3EE', secondary_color = '#A855F7', material_finish = 'Holographic Foil', backdrop_style = 'cyan-aurora', animation_type = 'spin', pattern_type = 'geometric', item_code = 'NX-EXC-0001' WHERE slug = 'aurora-prism'`).run();
  db.prepare(`UPDATE gifts SET collection_name = 'Luxury', category = 'Prestige', model_type = 'trophy', accent_color = '#FBBF24', secondary_color = '#06B6D4', material_finish = 'Obsidian Matte', backdrop_style = 'obsidian-grid', animation_type = 'pulse', pattern_type = 'faceted', item_code = 'NX-LUX-0001' WHERE slug = 'obsidian-trophy'`).run();

  seedMassiveGiftCatalog();

  // Backfill serial numbers & ownership history on existing inventory rows if missing
  const missingSerials = db.prepare(`SELECT id, gift_id FROM gift_inventory WHERE serial_number = ''`).all() as { id: number; gift_id: number }[];
  for (const row of missingSerials) {
    db.prepare(`UPDATE gift_inventory SET serial_number = ? WHERE id = ?`).run(`#NX-${row.gift_id}${String(row.id).padStart(3, '0')}`, row.id);
  }
  const missingHistory = db
    .prepare(
      `SELECT gi.id, gi.owner_id, gi.sender_id, g.price_stars
       FROM gift_inventory gi
       JOIN gifts g ON g.id = gi.gift_id
       WHERE NOT EXISTS (SELECT 1 FROM gift_ownership_history h WHERE h.inventory_id = gi.id)`
    )
    .all() as { id: number; owner_id: number; sender_id: number | null; price_stars: number }[];
  for (const row of missingHistory) {
    db.prepare(
      `INSERT INTO gift_ownership_history (inventory_id, from_user_id, to_user_id, event_type, price_stars, note)
       VALUES (?, ?, ?, 'mint', ?, 'Initial collectible registration')`
    ).run(row.id, row.sender_id, row.owner_id, row.price_stars);
  }

  // 3. Seed Stars Packages if empty
  const pkgCount = (db.prepare('SELECT COUNT(*) as c FROM stars_packages').get() as { c: number }).c;
  if (pkgCount === 0) {
    const insertPkg = db.prepare(
      `INSERT INTO stars_packages (name, stars_amount, price_uzs, bonus_stars, is_popular, is_enabled) VALUES (?, ?, ?, ?, ?, 1)`
    );
    insertPkg.run('Starter Pack', 100, 18000, 0, 0);
    insertPkg.run('Plus Pack', 350, 58000, 25, 1);
    insertPkg.run('Pro Pack', 1000, 155000, 100, 0);
    insertPkg.run('Collector Vault', 2500, 360000, 350, 0);
  }

  // 4. Seed Premium Plans if empty
  const planCount = (db.prepare('SELECT COUNT(*) as c FROM premium_plans').get() as { c: number }).c;
  if (planCount === 0) {
    const insertPlan = db.prepare(
      `INSERT INTO premium_plans (name, duration_days, price_uzs, price_stars, benefits_json, is_enabled) VALUES (?, ?, ?, ?, ?, 1)`
    );
    insertPlan.run(
      'NEX Premium Monthly',
      30,
      29000,
      300,
      JSON.stringify([
        'Verified Premium profile badge',
        'Exclusive avatar rings & profile themes',
        '50 MB media & document upload limit',
        '48-hour & 72-hour story lifetimes',
        'Exclusive animated stickers & reactions',
      ])
    );
    insertPlan.run(
      'NEX Premium Annual',
      365,
      249000,
      2800,
      JSON.stringify([
        'Everything in Monthly Premium',
        '2 months free vs monthly billing',
        'Priority support & early feature access',
        'Exclusive Titanium Halo avatar decoration',
      ])
    );
  }

  // Keep the public Stars and Premium catalog aligned with the approved NEX offers.
  const syncStars = db.prepare(`UPDATE stars_packages SET name = ?, price_uzs = ?, bonus_stars = ?, is_popular = ?, is_enabled = 1 WHERE id = ?`);
  const starsOffers = [
    ['100 Stars', 18000, 0, 0, 100],
    ['250 Stars', 42000, 0, 0, 250],
    ['1,000 Stars · Best Offer', 155000, 100, 1, 1000],
  ] as const;
  for (const [name, price, bonus, popular, amount] of starsOffers) {
    const existing = db.prepare('SELECT id FROM stars_packages WHERE stars_amount = ? ORDER BY id LIMIT 1').get(amount) as { id: number } | undefined;
    let canonicalId: number;
    if (existing) {
      canonicalId = existing.id;
      syncStars.run(name, price, bonus, popular, canonicalId);
    } else {
      const inserted = db.prepare('INSERT INTO stars_packages (name, stars_amount, price_uzs, bonus_stars, is_popular, is_enabled) VALUES (?, ?, ?, ?, ?, 1)').run(name, amount, price, bonus, popular);
      canonicalId = Number(inserted.lastInsertRowid);
    }
    db.prepare('UPDATE stars_packages SET is_enabled = 0 WHERE stars_amount = ? AND id <> ?').run(amount, canonicalId);
  }
  db.prepare('UPDATE stars_packages SET is_enabled = 0 WHERE stars_amount NOT IN (100, 250, 1000)').run();

  const premiumBenefits = JSON.stringify([
    'Verified Premium profile badge',
    'Exclusive avatar rings & profile themes',
    '50 MB media & document upload limit',
    '48-hour & 72-hour story lifetimes',
    'Exclusive animated stickers & reactions',
  ]);
  const premiumOffers = [
    ['NEX Premium · 1 Month', 30, 29000, 300],
    ['NEX Premium · 3 Months', 90, 79000, 0],
    ['NEX Premium · 6 Months', 180, 139000, 0],
    ['NEX Premium · 1 Year', 365, 249000, 2800],
  ] as const;
  for (const [name, days, price, starsPrice] of premiumOffers) {
    const existing = db.prepare('SELECT id FROM premium_plans WHERE duration_days = ? ORDER BY id LIMIT 1').get(days) as { id: number } | undefined;
    let canonicalId: number;
    if (existing) {
      canonicalId = existing.id;
      db.prepare('UPDATE premium_plans SET name = ?, price_uzs = ?, price_stars = ?, benefits_json = ?, is_enabled = 1 WHERE id = ?').run(name, price, starsPrice, premiumBenefits, canonicalId);
    } else {
      const inserted = db.prepare('INSERT INTO premium_plans (name, duration_days, price_uzs, price_stars, benefits_json, is_enabled) VALUES (?, ?, ?, ?, ?, 1)').run(name, days, price, starsPrice, premiumBenefits);
      canonicalId = Number(inserted.lastInsertRowid);
    }
    db.prepare('UPDATE premium_plans SET is_enabled = 0 WHERE duration_days = ? AND id <> ?').run(days, canonicalId);
  }
  db.prepare('UPDATE premium_plans SET is_enabled = 0 WHERE duration_days NOT IN (30, 90, 180, 365)').run();

  // 5. Seed Store Items if empty
  const storeCount = (db.prepare('SELECT COUNT(*) as c FROM store_items').get() as { c: number }).c;
  if (storeCount === 0) {
    const insertItem = db.prepare(
      `INSERT INTO store_items (category, slug, name, description, price_stars, preview_json, is_premium_only, is_enabled) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    );
    insertItem.run('avatar_decoration', 'violet-orbit', 'Violet Orbit Ring', 'Precision luminous violet halo around your avatar.', 60, JSON.stringify({ ring: 'violet-orbit' }), 0);
    insertItem.run('avatar_decoration', 'cyan-pulse', 'Cyan Horizon Ring', 'Crisp cool cyan metallic frame for your profile photo.', 80, JSON.stringify({ ring: 'cyan-pulse' }), 0);
    insertItem.run('avatar_decoration', 'titanium-halo', 'Titanium Halo', 'Dual-tone graphite and iridescent prism border.', 150, JSON.stringify({ ring: 'titanium-halo' }), 1);
    insertItem.run('theme', 'obsidian-silk', 'Obsidian Silk Theme', 'Architectural silk topographic wallpaper with violet sheen.', 50, JSON.stringify({ wallpaper: 'graphite_waves' }), 0);
    insertItem.run('theme', 'midnight-aurora', 'Midnight Aurora Theme', 'Deep slate gradient canvas with soft cyan glow.', 75, JSON.stringify({ wallpaper: 'midnight_aurora' }), 0);
    insertItem.run('sticker_pack', 'nex-essentials', 'NEX Expressive Pack', 'Curated set of crisp high-contrast reaction stickers.', 40, JSON.stringify({ stickers: ['🚀', '🔥', '💜', '⚡', '🫶', '✨', '🎯', '🛡️'] }), 0);
    insertItem.run('profile_effect', 'prism-shimmer', 'Prism Shimmer Effect', 'Subtle iridescent light sweep across your profile card.', 120, JSON.stringify({ effect: 'prism-shimmer' }), 0);
  }
}

export const GIFT_COLLECTIONS = [
  'Flowers',
  'Jewelry',
  'Luxury',
  'Animals',
  'Space',
  'Technology',
  'Fantasy',
  'Seasonal',
  'Celebration',
  'Exclusive',
  'Legendary',
  'Limited Edition',
] as const;

function seedMassiveGiftCatalog() {
  const currentCount = (db.prepare('SELECT COUNT(*) as c FROM gifts').get() as { c: number }).c;
  if (currentCount >= 1000) return;

  const finishes = [
    'Obsidian Matte',
    'Brushed Gold',
    'Iridescent Chrome',
    'Sapphire Crystal',
    'Rose Quartz',
    'Emerald Enamel',
    'Holographic Foil',
    'Titanium Satin',
    'Frosted Ice',
    'Solar Bronze',
  ];
  const backdrops = [
    'midnight-cosmos',
    'violet-nebula',
    'cyan-aurora',
    'golden-vault',
    'crimson-velvet',
    'emerald-mist',
    'obsidian-grid',
    'prismatic-halo',
  ];
  const animations = ['spin', 'float', 'pulse', 'orbit', 'shimmer'];
  const patterns = ['faceted', 'filigree', 'constellation', 'geometric', 'damask', 'circuit'];
  const palettes: [string, string][] = [
    ['#A855F7', '#22D3EE'],
    ['#06B6D4', '#8B5CF6'],
    ['#F59E0B', '#F43F5E'],
    ['#EC4899', '#A855F7'],
    ['#10B981', '#06B6D4'],
    ['#3B82F6', '#22D3EE'],
    ['#F43F5E', '#FBBF24'],
    ['#6366F1', '#34D399'],
    ['#D946EF', '#38BDF8'],
    ['#FBBF24', '#8B5CF6'],
  ];

  const collectionSpecs: Record<
    string,
    {
      code: string;
      category: string;
      models: string[];
      prefixes: string[];
      nouns: string[];
      basePrice: number;
    }
  > = {
    Flowers: {
      code: 'FLW',
      category: 'Botanical',
      models: ['lotus', 'rose', 'crystal_heart'],
      prefixes: ['Velvet', 'Luminous', 'Prism', 'Celestial', 'Dewdrop', 'Imperial', 'Nocturne', 'Solar', 'Silk'],
      nouns: ['Lotus', 'Orchid', 'Rose', 'Camellia', 'Peony', 'Blossom', 'Iris', 'Magnolia', 'Tulip', 'Dahlia'],
      basePrice: 15,
    },
    Jewelry: {
      code: 'JWL',
      category: 'Fine Gemcraft',
      models: ['ring', 'prism', 'crown'],
      prefixes: ['Solitaire', 'Marquise', 'Royal', 'Radiant', 'Pavé', 'Faceted', 'Sovereign', 'Vesper', 'Aurora'],
      nouns: ['Signet', 'Ring', 'Tiara', 'Diadem', 'Pendant', 'Brooch', 'Cut', 'Halo', 'Baguette', 'Carat'],
      basePrice: 45,
    },
    Luxury: {
      code: 'LUX',
      category: 'Atelier Prestige',
      models: ['trophy', 'crown', 'ring'],
      prefixes: ['Gilded', 'Obsidian', 'Grand', 'Monolith', 'Monte', 'Prestige', 'Couture', 'Maison', 'Bespoke'],
      nouns: ['Chalice', 'Trophy', 'Vault', 'Crest', 'Decanter', 'Casket', 'Scepter', 'Medallion', 'Relic', 'Seal'],
      basePrice: 120,
    },
    Animals: {
      code: 'ANM',
      category: 'Spirit Fauna',
      models: ['phoenix', 'orb', 'lantern'],
      prefixes: ['Astral', 'Jade', 'Silver', 'Golden', 'Arctic', 'Shadow', 'Crimson', 'Cobalt', 'Mystic'],
      nouns: ['Phoenix', 'Falcon', 'Panther', 'Kitsune', 'Stag', 'Lynx', 'Owl', 'Dragonfly', 'Crane', 'Wolf'],
      basePrice: 35,
    },
    Space: {
      code: 'SPC',
      category: 'Deep Cosmos',
      models: ['helmet', 'rocket', 'orb'],
      prefixes: ['Orbital', 'Voyager', 'Nebula', 'Pulsar', 'Quasar', 'Zenith', 'Eclipse', 'Supernova', 'Helios'],
      nouns: ['Helmet', 'Capsule', 'Astrolabe', 'Starship', 'Comet', 'Satellite', 'Probe', 'Horizon', 'Beacon', 'Moon'],
      basePrice: 55,
    },
    Technology: {
      code: 'TCH',
      category: 'Cybernetic',
      models: ['prism', 'rocket', 'orb'],
      prefixes: ['Quantum', 'Neural', 'Photon', 'Hyper', 'Cyber', 'Vector', 'Matrix', 'Cryo', 'Ion'],
      nouns: ['Core', 'Matrix', 'Processor', 'Reactor', 'Capacitor', 'Relay', 'Beacon', 'Node', 'Circuit', 'Engine'],
      basePrice: 40,
    },
    Fantasy: {
      code: 'FNT',
      category: 'Arcane Lore',
      models: ['phoenix', 'lantern', 'crown'],
      prefixes: ['Arcane', 'Mythic', 'Eldritch', 'Runic', 'Fey', 'Enchanted', 'Aether', 'Starlight', 'Moonlit'],
      nouns: ['Grimoire', 'Phial', 'Lantern', 'Sigil', 'Talisman', 'Reliquary', 'Familiar', 'Spire', 'Ward', 'Charm'],
      basePrice: 60,
    },
    Seasonal: {
      code: 'SSN',
      category: 'Solstice',
      models: ['lantern', 'rose', 'lotus'],
      prefixes: ['Frost', 'Solstice', 'Vernal', 'Autumn', 'Equinox', 'Winter', 'Bloom', 'Harvest', 'Twilight'],
      nouns: ['Lantern', 'Snowflake', 'Wreath', 'Garland', 'Bouquet', 'Bell', 'Starlight', 'Casket', 'Chime', 'Ember'],
      basePrice: 20,
    },
    Celebration: {
      code: 'CLB',
      category: 'Milestone',
      models: ['crystal_heart', 'trophy', 'rocket'],
      prefixes: ['Jubilee', 'Fiesta', 'Confetti', 'Sparkling', 'Festive', 'Euphoric', 'Bravo', 'Golden', 'Toast'],
      nouns: ['Heart', 'Firework', 'Goblet', 'Bouquet', 'Ribbon', 'Starburst', 'Cup', 'Serenade', 'Crown', 'Medal'],
      basePrice: 25,
    },
    Exclusive: {
      code: 'EXC',
      category: 'Private Reserve',
      models: ['prism', 'ring', 'crown'],
      prefixes: ['Platinum', 'Vanguard', 'Prismatic', 'Velvet', 'Signature', 'Curated', 'Atelier', 'Rarefied', 'Apex'],
      nouns: ['Edition', 'Sculpt', 'Monolith', 'Gem', 'emblem', 'Artifact', 'Facet', 'Ring', 'Object', 'Token'],
      basePrice: 180,
    },
    Legendary: {
      code: 'LEG',
      category: 'Mythos Vault',
      models: ['crown', 'phoenix', 'trophy'],
      prefixes: ['Eternal', 'Immortal', 'Celestial', 'Archon', 'Mythic', 'Titan', 'Omega', 'Aetherial', 'Divine'],
      nouns: ['Regalia', 'Phoenix', 'Diadem', 'Throne', 'Sovereign', 'Aegis', 'Pinnacle', 'Halcyon', 'Dominion', 'Crown'],
      basePrice: 380,
    },
    'Limited Edition': {
      code: 'LTD',
      category: 'Numbered Drop',
      models: ['helmet', 'ring', 'crystal_heart'],
      prefixes: ['Genesis', 'Founder', 'Vaulted', 'Zero-G', 'Chrono', 'Numbered', 'Archive', 'First-Run', 'Collector'],
      nouns: ['Capsule', 'Series', 'Solitaire', 'Visor', 'Heart', 'Chronometer', 'Badge', 'Relic', 'Seal', 'Key'],
      basePrice: 260,
    },
  };

  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO gifts (
      slug, name, description, image_url, emoji_fallback, collection_name, model_type,
      accent_color, secondary_color, price_stars, rarity, total_supply, remaining_supply,
      is_featured, is_new, is_enabled, is_admin_only, item_code, category,
      material_finish, backdrop_style, animation_type, pattern_type
    ) VALUES (?, ?, ?, '', '💎', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
  `);

  const runSeed = db.transaction(() => {
    const rarityTiers: Array<'common' | 'rare' | 'epic' | 'legendary' | 'limited'> = [
      'common',
      'common',
      'rare',
      'rare',
      'epic',
      'epic',
      'legendary',
      'limited',
    ];

    for (let cIdx = 0; cIdx < GIFT_COLLECTIONS.length; cIdx++) {
      const collectionName = GIFT_COLLECTIONS[cIdx];
      const spec = collectionSpecs[collectionName];

      // 85 unique deterministic variants per collection = 1,020 gifts total
      for (let i = 0; i < 85; i++) {
        const prefix = spec.prefixes[i % spec.prefixes.length];
        const noun = spec.nouns[Math.floor(i / spec.prefixes.length) % spec.nouns.length];
        const finish = finishes[(i * 3 + cIdx) % finishes.length];
        const backdrop = backdrops[(i * 5 + cIdx) % backdrops.length];
        const animation = animations[(i + cIdx) % animations.length];
        const pattern = patterns[(i * 2 + cIdx) % patterns.length];
        const [accent, secondary] = palettes[(i + cIdx * 2) % palettes.length];
        const modelType = spec.models[(i + cIdx) % spec.models.length];

        let rarity = rarityTiers[(i + cIdx) % rarityTiers.length];
        if (collectionName === 'Legendary' && (rarity === 'common' || rarity === 'rare')) {
          rarity = i % 3 === 0 ? 'legendary' : 'epic';
        }
        if (collectionName === 'Limited Edition') {
          rarity = i % 4 === 0 ? 'legendary' : 'limited';
        }
        if (collectionName === 'Exclusive' && rarity === 'common') {
          rarity = 'epic';
        }

        const editionTag = `No.${String(i + 1).padStart(2, '0')}`;
        const rawNoun = noun.charAt(0).toUpperCase() + noun.slice(1);
        const variantSuffix = i >= spec.prefixes.length * spec.nouns.length ? ` ${editionTag}` : i > 8 ? ` ${['II', 'III', 'IV', 'V', 'IX', 'X', 'Prime', 'Apex'][i % 8]}` : '';
        const name = `${prefix} ${rawNoun}${variantSuffix}`.trim() + (i >= 18 ? ` #${i + 1}` : '');
        const itemCode = `NX-${spec.code}-${String(i + 1).padStart(4, '0')}`;
        const slug = `${spec.code.toLowerCase()}-${prefix.toLowerCase()}-${rawNoun.toLowerCase()}-${i + 1}`;

        const rarityMult =
          rarity === 'common' ? 1 : rarity === 'rare' ? 1.8 : rarity === 'epic' ? 3.2 : rarity === 'legendary' ? 6.5 : 5.2;
        const priceStars = Math.max(10, Math.round((spec.basePrice * rarityMult + (i % 7) * 15) / 5) * 5);

        const totalSupply =
          rarity === 'limited'
            ? [25, 50, 100, 150, 250][i % 5]
            : rarity === 'legendary'
            ? [100, 250, 500][i % 3]
            : null;
        const isFeatured = i < 2 ? 1 : 0;
        const isNew = i % 5 === 0 ? 1 : 0;

        const desc = `${collectionName} series collectible finished in ${finish} with ${pattern} optical geometry over a ${backdrop.replace('-', ' ')} display backdrop.`;

        insertStmt.run(
          slug,
          name,
          desc,
          collectionName,
          modelType,
          accent,
          secondary,
          priceStars,
          rarity,
          totalSupply,
          totalSupply,
          isFeatured,
          isNew,
          0,
          itemCode,
          spec.category,
          finish,
          backdrop,
          animation,
          pattern
        );
      }
    }

    // Two admin-only exclusive collectibles for direct Admin grants
    insertStmt.run(
      'admin-imperial-genesis-crown',
      'Imperial Genesis Crown',
      'Ultra-rare administration vault edition granted solely by NEX leadership.',
      'Legendary',
      'crown',
      '#F59E0B',
      '#22D3EE',
      0,
      'legendary',
      25,
      25,
      0,
      1,
      1,
      'NX-ADM-0001',
      'Admin Reserve',
      'Brushed Gold',
      'golden-vault',
      'orbit',
      'damask'
    );
    insertStmt.run(
      'admin-architect-quantum-seal',
      'Architect Quantum Seal',
      'Numbered platform distinction trophy awarded directly by NEX Super Administration.',
      'Exclusive',
      'prism',
      '#8B5CF6',
      '#06B6D4',
      0,
      'limited',
      50,
      50,
      0,
      1,
      1,
      'NX-ADM-0002',
      'Admin Reserve',
      'Holographic Foil',
      'prismatic-halo',
      'shimmer',
      'constellation'
    );
  });

  runSeed();
}

export function ensureUserBootstrap(userId: number) {
  db.prepare(`INSERT OR IGNORE INTO stars_wallets (user_id, balance, total_earned, total_spent) VALUES (?, 0, 0, 0)`).run(userId);

  const savedChat = db
    .prepare(`SELECT id FROM chats WHERE type = 'saved' AND created_by = ?`)
    .get(userId) as { id: number } | undefined;
  if (!savedChat) {
    const info = db
      .prepare(`INSERT INTO chats (type, title, description, created_by) VALUES ('saved', 'Saved Messages', 'Personal cloud notes and saved media', ?)`)
      .run(userId);
    db.prepare(`INSERT OR IGNORE INTO chat_members (chat_id, user_id, role, can_post, can_delete, can_ban, can_invite) VALUES (?, ?, 'owner', 1, 1, 0, 0)`).run(
      Number(info.lastInsertRowid),
      userId
    );
  }
}
