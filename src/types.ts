export type UserRole = 'user' | 'moderator' | 'admin' | 'super_admin';
export type AccountStatus = 'pending' | 'approved' | 'rejected' | 'suspended' | 'banned';
export type PrivacyLevel = 'everyone' | 'contacts' | 'nobody';
export type AppLanguage = 'en' | 'ru' | 'uz';
export type ProfileColorId = 'bronze' | 'blue' | 'violet' | 'green' | 'rose' | 'graphite';

export interface ProfileMusic {
  id: string;
  title: string;
  artist: string;
  coverUrl?: string;
  audioUrl?: string;
  preset?: string;
  durationSec?: number;
  source?: 'builtin' | 'licensed_api' | 'uploaded';
}

export interface SelfUser {
  id: number;
  phone: string;
  username: string;
  full_name: string;
  bio: string;
  avatar_url: string;
  role: UserRole;
  status: AccountStatus;
  is_verified: boolean;
  is_premium: boolean;
  premium_expires_at: string | null;
  avatar_decoration: string;
  profile_theme: string;
  emoji_status?: string;
  profile_color?: ProfileColorId;
  profile_music?: ProfileMusic | null;
  privacy_online: PrivacyLevel;
  privacy_last_seen: PrivacyLevel;
  privacy_phone: PrivacyLevel;
  privacy_photo: PrivacyLevel;
  language: AppLanguage;
  theme_mode: 'dark' | 'light';
  accent_color: string;
  chat_wallpaper: string;
  bubble_style: string;
  animations_enabled: boolean;
  notif_private: boolean;
  notif_group: boolean;
  notif_channel: boolean;
  notif_story: boolean;
  notif_sound: boolean;
  notif_vibrate: boolean;
  send_sound?: boolean;
  send_by_enter?: boolean;
  stars_balance: number;
  last_login_at?: string | null;
  created_at: string;
}

export interface VaultAccount {
  id: number;
  full_name: string;
  username: string;
  avatar_url: string;
  role: UserRole;
  is_premium: boolean;
  is_verified: boolean;
  is_active: boolean;
  unread_notifications: number;
}

export interface PublicUser {
  id: number;
  username: string;
  full_name: string;
  bio: string;
  avatar_url: string;
  phone: string | null;
  role: UserRole;
  status: AccountStatus;
  is_verified: boolean;
  is_premium: boolean;
  avatar_decoration: string;
  profile_theme: string;
  emoji_status?: string;
  profile_color?: ProfileColorId;
  profile_music?: ProfileMusic | null;
  last_seen_at: string | null;
  can_see_online: boolean;
  online?: boolean;
  is_contact?: boolean;
  is_favorite?: boolean;
  pending_outgoing?: boolean;
  mutual_contacts_count?: number;
}

export interface ChatThemeConfig {
  presetName?: string;
  wallpaperPreset?: string;
  customWallpaperUrl?: string;
  wallpaperBlur?: number;
  wallpaperBrightness?: number;
  wallpaperParallax?: boolean;
  wallpaperScale?: number;
  wallpaperOffsetX?: number;
  wallpaperOffsetY?: number;
  outgoingColor?: string;
  incomingColor?: string;
  accentColor?: string;
  bubbleStyle?: 'rounded' | 'sharp' | 'minimal' | 'glass';
  textSize?: number;
}

export interface ChatSummary {
  id: number;
  type: 'saved' | 'private' | 'group' | 'channel';
  title: string;
  description: string;
  avatar_url: string;
  username: string | null;
  is_public: boolean;
  invite_code: string | null;
  my_role: string;
  can_post: boolean;
  can_delete: boolean;
  can_ban: boolean;
  can_invite: boolean;
  is_pinned: boolean;
  is_archived: boolean;
  is_muted: boolean;
  marked_unread: boolean;
  draft_text: string;
  chat_theme?: ChatThemeConfig | null;
  last_read_message_id: number;
  unread_count: number;
  member_count: number;
  comments_enabled: boolean;
  peer: PublicUser | null;
  pinned_message: { id: number; content: string; type: string } | null;
  last_message: {
    id: number;
    type: string;
    content: string;
    sender_id: number;
    sender_name: string;
    created_at: string;
    is_read: boolean;
  } | null;
  updated_at: string;
}

export interface MessageReaction {
  emoji: string;
  count: number;
  reacted_by_me: boolean;
}

export interface ChatMessage {
  id: number;
  chat_id: number;
  sender_id: number;
  sender_name: string;
  sender_username: string;
  sender_avatar: string;
  sender_verified: boolean;
  sender_premium: boolean;
  sender_decoration: string;
  type:
    | 'text'
    | 'image'
    | 'video'
    | 'document'
    | 'audio'
    | 'voice'
    | 'video_note'
    | 'sticker'
    | 'gif'
    | 'location'
    | 'gift'
    | 'poll'
    | 'system'
    | 'call';
  content: string;
  media_url: string;
  media_name: string;
  media_mime: string;
  media_size: number;
  media_duration: number;
  reply_to_id: number | null;
  reply_preview: { id: number; content: string; type: string; sender_name: string } | null;
  forwarded_from_id: number | null;
  forwarded_from_name: string;
  metadata: Record<string, any>;
  poll: {
    question: string;
    options: { text: string; votes: number }[];
    my_vote: number | null;
  } | null;
  is_pinned: boolean;
  is_edited: boolean;
  deleted_for_all: boolean;
  scheduled_for: string | null;
  views_count: number;
  reactions: MessageReaction[];
  is_read: boolean;
  client_msg_id?: string | null;
  local_status?: 'sending' | 'sent' | 'failed';
  created_at: string;
  updated_at: string;
}

export interface StoryTrack {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  coverUrl?: string;
  preset?: string;
  audioUrl?: string;
  clipStartSec?: number;
  clipDurationSec?: number;
  source: 'builtin' | 'licensed_api' | 'uploaded';
}

export interface StoryOverlay {
  id: string;
  kind: 'text' | 'sticker' | 'draw';
  text?: string;
  color?: string;
  font?: string;
  effect?: 'none' | 'glow' | 'float' | 'neon' | 'outline';
  x?: number;
  y?: number;
  points?: { x: number; y: number }[];
  strokeWidth?: number;
}

export interface StorySettings {
  textAlign?: 'left' | 'center' | 'right';
  textEffect?: 'none' | 'glow' | 'float' | 'neon' | 'outline';
  fontId?: 'display' | 'sans' | 'mono';
  textColor?: string;
  trimStart?: number;
  trimEnd?: number;
  videoVolume?: number;
  musicVolume?: number;
}

export interface StoryItem {
  id: number;
  user_id: number;
  media_type: 'image' | 'video' | 'text';
  media_url: string;
  text_content: string;
  caption: string;
  overlays: StoryOverlay[];
  settings?: StorySettings;
  bg_style: string;
  music: StoryTrack | null;
  privacy: 'everyone' | 'contacts' | 'close_friends' | 'selected' | 'except';
  duration_hours: number;
  viewed_by_me: boolean;
  views_count?: number;
  my_reaction?: string | null;
  expires_at: string;
  created_at: string;
}

export interface StoryFeed {
  user: PublicUser;
  stories: StoryItem[];
  hasUnseen: boolean;
}

export type GiftModelType =
  | 'lotus'
  | 'crown'
  | 'helmet'
  | 'rose'
  | 'prism'
  | 'trophy'
  | 'lantern'
  | 'orb'
  | 'ring'
  | 'rocket'
  | 'crystal_heart'
  | 'phoenix';

export interface GiftItem {
  id: number;
  slug: string;
  item_code?: string;
  name: string;
  description: string;
  image_url: string;
  model_url?: string;
  emoji_fallback: string;
  collection_name?: string;
  model_type?: GiftModelType;
  accent_color?: string;
  secondary_color?: string;
  material_finish?: string;
  backdrop_style?: string;
  animation_type?: 'spin' | 'float' | 'pulse' | 'orbit' | 'shimmer';
  pattern_type?: string;
  price_stars: number;
  rarity: 'common' | 'rare' | 'epic' | 'legendary' | 'limited';
  total_supply: number | null;
  remaining_supply: number | null;
  is_featured: number;
  is_new: number;
  is_enabled: number;
  is_admin_only?: number;
  is_favorite?: boolean;
}

export interface GiftInventoryItem {
  id: number;
  gift_id: number;
  owner_id: number;
  sender_id: number | null;
  message: string;
  serial_number?: string;
  item_code?: string;
  is_opened?: boolean;
  opened_at?: string | null;
  attributes?: Record<string, any>;
  upgrade_level?: number;
  is_pinned?: boolean;
  display_order?: number;
  custom_finish?: string;
  custom_backdrop?: string;
  is_displayed_on_profile: number | boolean;
  is_anonymous: number;
  purchased_at: string;
  sent_at: string | null;
  name: string;
  description: string;
  image_url: string;
  emoji_fallback: string;
  collection_name?: string;
  model_type?: GiftModelType;
  accent_color?: string;
  secondary_color?: string;
  material_finish?: string;
  backdrop_style?: string;
  animation_type?: string;
  pattern_type?: string;
  price_stars: number;
  rarity: string;
  total_supply?: number | null;
  listing_id?: number | null;
  listing_price_stars?: number | null;
  sender_name: string | null;
  sender_username: string | null;
  owner_name?: string;
  owner_username?: string;
}

export interface GiftMarketplaceListing {
  listing_id: number;
  inventory_id: number;
  seller_id: number;
  listing_price_stars: number;
  listed_at: string;
  serial_number: string;
  upgrade_level?: number;
  custom_finish?: string;
  custom_backdrop?: string;
  attributes?: Record<string, any>;
  gift_id: number;
  name: string;
  description: string;
  collection_name: string;
  model_type: GiftModelType;
  accent_color: string;
  secondary_color?: string;
  material_finish?: string;
  backdrop_style?: string;
  animation_type?: string;
  pattern_type?: string;
  rarity: string;
  total_supply?: number | null;
  item_code?: string;
  seller_name: string;
  seller_username: string;
}

export interface GiftOwnershipEvent {
  id: number;
  inventory_id: number;
  from_user_id: number | null;
  to_user_id: number;
  event_type: 'mint' | 'gift' | 'resale' | 'admin_grant' | 'upgrade';
  price_stars: number;
  note: string;
  created_at: string;
  from_username?: string | null;
  from_name?: string | null;
  to_username?: string | null;
  to_name?: string | null;
}

export interface NotificationItem {
  id: number;
  user_id: number;
  type: string;
  title: string;
  body: string;
  data_json: string;
  is_read: number;
  created_at: string;
}
