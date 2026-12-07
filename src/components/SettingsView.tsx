import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatNexDate, formatNexDateTime } from '../lib/dateFormat';
import {
  User,
  KeyRound,
  UserPlus,
  Users,
  Smartphone,
  LogOut,
  Shield,
  Palette,
  Bell,
  Globe,
  HardDrive,
  HelpCircle,
  Sparkles,
  Star,
  ChevronRight,
  Upload,
  Trash2,
  Check,
  X,
  Moon,
  Sun,
  BadgeCheck,
  QrCode,
  Search,
  Bookmark,
  Phone,
  Folder,
  MessageSquare,
  Smile,
  Camera,
  Paintbrush,
  Music2,
  Volume2,
  Copy,
} from 'lucide-react';
import { apiFetch, uploadFileWithProgress } from '../lib/api';
import { nexAudio } from '../lib/audioSynth';
import { Avatar } from './Avatar';
import { PWAInstallButton } from './PWAInstallButton';
import { t } from '../i18n/translations';
import type { AppLanguage, PrivacyLevel, ProfileColorId, ProfileMusic, SelfUser, StoryTrack, VaultAccount } from '../types';

interface SettingsViewProps {
  currentUser: SelfUser;
  accounts: VaultAccount[];
  onRefreshMe: () => void | Promise<void>;
  onAddAccount: () => void;
  onSwitchAccount: (userId: number) => void;
  onRemoveAccount: (userId: number) => void;
  onLogout: () => void;
  onOpenStore: (section: 'stars' | 'premium') => void;
  onOpenMyProfile: () => void;
  onOpenSavedMessages: () => void;
  onOpenChatFolders: () => void;
}

const PROFILE_COLORS: { id: ProfileColorId; label: string; swatch: string; gradient: string }[] = [
  { id: 'bronze', label: 'Champagne', swatch: 'linear-gradient(135deg,#F6C98B,#B77942,#3B2418)', gradient: 'from-[#F6C98B] via-[#9A603A] to-[#21130F]' },
  { id: 'blue', label: 'Ocean', swatch: 'linear-gradient(135deg,#72E5FF,#2875E8,#152A70)', gradient: 'from-[#72E5FF] via-[#2875E8] to-[#101B4B]' },
  { id: 'violet', label: 'Aurora', swatch: 'linear-gradient(135deg,#E0A8FF,#8B5CF6,#30206E)', gradient: 'from-[#E0A8FF] via-[#8B5CF6] to-[#211044]' },
  { id: 'green', label: 'Emerald', swatch: 'linear-gradient(135deg,#8BF3C6,#0FAD86,#064B49)', gradient: 'from-[#8BF3C6] via-[#0FAD86] to-[#052E35]' },
  { id: 'rose', label: 'Sunset', swatch: 'linear-gradient(135deg,#FFD0A8,#FB7185,#8B3B9C)', gradient: 'from-[#FFD0A8] via-[#FB7185] to-[#52205D]' },
  { id: 'graphite', label: 'Midnight', swatch: 'linear-gradient(135deg,#A7B4CC,#475569,#111827)', gradient: 'from-[#A7B4CC] via-[#475569] to-[#090D18]' },
];

const EMOJI_STATUS_PRESETS = ['', '🐱', '🔥', '⚡', '💎', '🎧', '🚀', '🌙', '💻', '☕️', '🏆', '✨', '🛡️', '🎯'];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentUser,
  accounts,
  onRefreshMe,
  onAddAccount,
  onSwitchAccount,
  onRemoveAccount,
  onLogout,
  onOpenStore,
  onOpenMyProfile,
  onOpenSavedMessages,
  onOpenChatFolders,
}) => {
  const [subModal, setSubModal] = useState<
    | null
    | 'editProfile'
    | 'emojiStatus'
    | 'profileColor'
    | 'profileMusic'
    | 'qr'
    | 'calls'
    | 'changePassword'
    | 'accounts'
    | 'sessions'
    | 'privacy'
    | 'blocked'
    | 'appearance'
    | 'chatSettings'
    | 'notifications'
    | 'storage'
    | 'help'
  >(null);

  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Edit Profile form
  const [fullName, setFullName] = useState(currentUser.full_name);
  const [username, setUsername] = useState(currentUser.username);
  const [bio, setBio] = useState(currentUser.bio || '');
  const [avatarUrl, setAvatarUrl] = useState(currentUser.avatar_url || '');
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const quickPhotoInputRef = useRef<HTMLInputElement>(null);

  // Music Search & Upload state
  const [musicSearchQ, setMusicSearchQ] = useState('');
  const [musicResults, setMusicResults] = useState<StoryTrack[]>([]);
  const [musicSourceNote, setMusicSourceNote] = useState('');
  const [musicLoading, setMusicLoading] = useState(false);
  const audioInputRef = useRef<HTMLInputElement>(null);

  // Change Password form
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');

  // Dynamic fetched data
  const [sessions, setSessions] = useState<any[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<any[]>([]);
  const [recentCalls, setRecentCalls] = useState<any[]>([]);
  const [storageUsage, setStorageUsage] = useState<any>(null);
  const [copiedQr, setCopiedQr] = useState(false);

  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [emailAddress, setEmailAddress] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [emailStatus, setEmailStatus] = useState<'none' | 'pending' | 'code_sent' | 'verified'>('none');
  const [emailBusy, setEmailBusy] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch('/api/auth/email-verification/status').then((data) => {
      if (!active) return;
      setEmailAddress(data.email || '');
      setEmailStatus(data.status || 'none');
      setEmailCode('');
    }).catch(() => {});
    return () => { active = false; };
  }, [currentUser.id]);

  useEffect(() => {
    setFullName(currentUser.full_name);
    setUsername(currentUser.username);
    setBio(currentUser.bio || '');
    setAvatarUrl(currentUser.avatar_url || '');
  }, [currentUser]);

  useEffect(() => {
    if (subModal !== 'profileMusic') return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setMusicLoading(true);
      try {
        const res = await apiFetch(`/api/music/search?q=${encodeURIComponent(musicSearchQ.trim())}`);
        if (!cancelled) {
          setMusicResults(res.tracks || []);
          setMusicSourceNote(res.sourceNote || '');
        }
      } catch {
        if (!cancelled) setMusicResults([]);
      } finally {
        if (!cancelled) setMusicLoading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [subModal, musicSearchQ]);

  const requestEmailVerification = async () => {
    setEmailBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const data = await apiFetch('/api/auth/email-verification/request', { method: 'POST', body: JSON.stringify({ email: emailAddress }) });
      setEmailStatus(data.status || 'pending');
      setStatusMsg('Запрос отправлен администратору.');
    } catch (err: any) {
      setErrorMsg(err.message || 'Не удалось отправить запрос.');
    } finally {
      setEmailBusy(false);
    }
  };

  const confirmEmailVerification = async () => {
    setEmailBusy(true);
    setErrorMsg('');
    try {
      await apiFetch('/api/auth/email-verification/confirm', { method: 'POST', body: JSON.stringify({ code: emailCode }) });
      setEmailStatus('verified');
      setEmailCode('');
      setStatusMsg('Почта подтверждена.');
    } catch (err: any) {
      setErrorMsg(err.message || 'Неверный код.');
    } finally {
      setEmailBusy(false);
    }
  };

  const patchSettings = async (patch: Record<string, any>) => {
    setErrorMsg('');
    try {
      await apiFetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await onRefreshMe();
      setStatusMsg('Saved');
      setTimeout(() => setStatusMsg(''), 1500);
      return true;
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not update settings');
      return false;
    }
  };

  const openSessions = async () => {
    setSubModal('sessions');
    try {
      const data = await apiFetch('/api/auth/sessions');
      setSessions(data.sessions || []);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load sessions.');
    }
  };

  const openBlocked = async () => {
    setSubModal('blocked');
    try {
      const data = await apiFetch('/api/blocked-users');
      setBlockedUsers(data.blockedUsers || []);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load blocked users.');
    }
  };

  const openCalls = async () => {
    setSubModal('calls');
    try {
      const data = await apiFetch('/api/calls');
      setRecentCalls(data.calls || []);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load recent calls.');
    }
  };

  const openStorage = async () => {
    setSubModal('storage');
    try {
      const data = await apiFetch('/api/storage-usage');
      setStorageUsage(data.storage || null);
    } catch {
      setStorageUsage(null);
    }
  };

  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>, autoSave = false) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadPct(0);
    try {
      const res = await uploadFileWithProgress('/api/upload', file, file.name, (p) => setUploadPct(p));
      setAvatarUrl(res.url);
      if (autoSave) {
        const saved = await patchSettings({ avatar_url: res.url });
        if (!saved) setAvatarUrl(currentUser.avatar_url || '');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Avatar upload failed');
    } finally {
      setUploadPct(null);
      e.target.value = '';
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const saved = await patchSettings({ full_name: fullName, username, bio, avatar_url: avatarUrl });
    if (saved) setSubModal(null);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPass, newPassword: newPass }),
      });
      setCurPass('');
      setNewPass('');
      setSubModal(null);
      setStatusMsg('Password updated');
      setTimeout(() => setStatusMsg(''), 2000);
    } catch (err: any) {
      setErrorMsg(err.message || 'Password update failed');
    }
  };

  const handleUploadProfileAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadPct(0);
    try {
      const res = await uploadFileWithProgress('/api/upload', file, file.name, (p) => setUploadPct(p));
      const cleanName = file.name.replace(/\.[^.]+$/, '');
      const pm: ProfileMusic = {
        id: `upload-${Date.now()}`,
        title: cleanName || 'Uploaded Track',
        artist: currentUser.full_name,
        audioUrl: res.url,
        durationSec: 180,
        source: 'uploaded',
      };
      await patchSettings({ profile_music: pm });
      setSubModal(null);
    } catch (err: any) {
      setErrorMsg(err.message || 'Audio upload failed');
    } finally {
      setUploadPct(null);
      e.target.value = '';
    }
  };

  const heroColorObj = useMemo(
    () => PROFILE_COLORS.find((c) => c.id === (currentUser.profile_color || 'bronze')) || PROFILE_COLORS[0],
    [currentUser.profile_color]
  );

  const sq = searchQuery.trim().toLowerCase();
  const matchesFilter = (label: string) => !sq || label.toLowerCase().includes(sq);

  return (
    <div className="nex-settings-screen flex-1 h-full overflow-y-auto bg-[#F2F2F7] dark:bg-[#000000]">
      {/* Hidden input for instant "Change Profile Photo" row */}
      <input
        ref={quickPhotoInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => handleAvatarFile(e, true)}
        className="hidden"
      />

      {/* Telegram iOS Profile Hero Banner (IMG_5920) */}
      <div className="nex-profile-hero relative pt-4 pb-6 px-4 text-[#17181a]">
        <div className="max-w-2xl mx-auto">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setSubModal('qr')}
              className="w-9 h-9 rounded-full bg-black/25 backdrop-blur-md flex items-center justify-center hover:bg-black/35 transition"
              aria-label="Profile QR Code"
            >
              <QrCode className="w-[18px] h-[18px]" />
            </button>

            <div className="flex items-center gap-2">
              <PWAInstallButton />
              <button
                type="button"
                onClick={() => {
                  setShowSearch((s) => !s);
                  setSearchQuery('');
                }}
                className="w-9 h-9 rounded-full bg-black/25 backdrop-blur-md flex items-center justify-center hover:bg-black/35 transition"
                aria-label="Search settings"
              >
                <Search className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                onClick={() => setSubModal('editProfile')}
                className="h-9 px-4 rounded-full bg-black/25 backdrop-blur-md text-[13px] font-semibold hover:bg-black/35 transition"
              >
                {t(currentUser.language, 'edit')}
              </button>
            </div>
          </div>

          <div className="mt-2 flex flex-col items-center text-center">
            <button type="button" onClick={onOpenMyProfile} className="group relative">
              <div className="nex-profile-avatar-ring" style={{ background: heroColorObj.swatch }}>
                <Avatar
                  name={currentUser.full_name}
                  src={currentUser.avatar_url}
                  size="xl"
                  decoration={currentUser.avatar_decoration}
                />
              </div>
            </button>

            <div className="mt-2.5 flex items-center justify-center gap-1.5">
              <h1 className="text-[22px] font-bold tracking-tight">{currentUser.full_name}</h1>
              {currentUser.emoji_status && <span className="text-lg">{currentUser.emoji_status}</span>}
              {currentUser.is_verified && <BadgeCheck className="w-5 h-5 text-sky-300" />}
              {currentUser.is_premium && <Sparkles className="w-4 h-4 text-amber-300" />}
            </div>
            <p className="text-[13px] text-white/80 font-mono-nums mt-0.5">
              {currentUser.phone} · @{currentUser.username}
            </p>
            {currentUser.bio && (
              <p className="text-xs text-white/75 mt-1 max-w-sm line-clamp-2">{currentUser.bio}</p>
            )}
          </div>
        </div>
      </div>

      {/* Grouped iOS Settings Lists */}
      <div className="max-w-2xl mx-auto px-4 py-4 space-y-5 pb-28">
        {showSearch && (
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search settings..."
              autoFocus
              className="w-full h-10 pl-10 pr-9 rounded-2xl bg-white dark:bg-[#1C1C1E] text-sm focus:outline-none shadow-sm"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-2.5 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {(statusMsg || errorMsg || uploadPct !== null) && (
          <div
            className={`px-4 py-2.5 rounded-2xl text-xs font-medium bg-white dark:bg-[#1C1C1E] shadow-sm ${
              errorMsg ? 'text-[#FF3B30]' : 'text-[#34C759]'
            }`}
          >
            {uploadPct !== null ? `Uploading... ${uploadPct}%` : errorMsg || statusMsg}
          </div>
        )}

        {/* Quick Profile Customization Group */}
        {(matchesFilter('Change Emoji Status') ||
          matchesFilter('Change Profile Color') ||
          matchesFilter('Change Profile Photo') ||
          matchesFilter('Profile Music')) && (
          <SettingsGroup>
            {matchesFilter('Change Emoji Status') && (
              <SettingsRow
                icon={Smile}
                iconBg="bg-[#FF9500]"
                label={t(currentUser.language, 'changeEmojiStatus')}
                value={currentUser.emoji_status || 'None'}
                accentLabel
                onClick={() => setSubModal('emojiStatus')}
              />
            )}
            {matchesFilter('Change Profile Color') && (
              <SettingsRow
                icon={Paintbrush}
                iconBg="bg-[#AF52DE]"
                label={t(currentUser.language, 'changeProfileColor')}
                value={heroColorObj.label}
                accentLabel
                onClick={() => setSubModal('profileColor')}
              />
            )}
            {matchesFilter('Change Profile Photo') && (
              <SettingsRow
                icon={Camera}
                iconBg="bg-[#007AFF]"
                label={t(currentUser.language, 'changeProfilePhoto')}
                accentLabel
                onClick={() => quickPhotoInputRef.current?.click()}
              />
            )}
            {matchesFilter('Profile Music') && (
              <SettingsRow
                icon={Music2}
                iconBg="bg-[#FF2D55]"
                label={t(currentUser.language, 'profileMusic')}
                value={currentUser.profile_music ? currentUser.profile_music.title : 'Add song'}
                accentLabel
                onClick={() => setSubModal('profileMusic')}
              />
            )}
          </SettingsGroup>
        )}

        {/* Accounts Switcher Group (matches IMG_5920) */}
        {(matchesFilter('Switch Account') || matchesFilter('Add Account')) && (
          <SettingsGroup>
            {accounts.map((acc) => (
              <button
                key={acc.id}
                type="button"
                onClick={() => {
                  if (!acc.is_active) onSwitchAccount(acc.id);
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar name={acc.full_name} src={acc.avatar_url} size="xs" />
                  <div className="min-w-0">
                    <div className="text-[15px] font-medium truncate">{acc.full_name}</div>
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400">@{acc.username}</div>
                  </div>
                </div>
                {acc.is_active && <Check className="w-4 h-4 text-[#007AFF] shrink-0" />}
              </button>
            ))}
            <button
              type="button"
              onClick={onAddAccount}
              className="w-full px-4 py-3 flex items-center gap-3 text-left text-[#007AFF] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
            >
              <div className="w-7 h-7 rounded-[7px] bg-[#007AFF]/12 flex items-center justify-center shrink-0">
                <UserPlus className="w-4 h-4 text-[#007AFF]" />
              </div>
              <span className="text-[15px] font-medium">{t(currentUser.language, 'addAccount')}</span>
            </button>
            {accounts.length > 1 && (
              <SettingsRow
                icon={Users}
                iconBg="bg-[#5856D6]"
                label="Manage Device Accounts"
                value={`${accounts.length}`}
                onClick={() => setSubModal('accounts')}
              />
            )}
          </SettingsGroup>
        )}

        {/* Core Profile / Saved / Calls / Devices / Folders Group */}
        {(matchesFilter('My Profile') ||
          matchesFilter('Saved Messages') ||
          matchesFilter('Recent Calls') ||
          matchesFilter('Devices') ||
          matchesFilter('Chat Folders')) && (
          <SettingsGroup>
            {matchesFilter('My Profile') && (
              <SettingsRow
                icon={User}
                iconBg="bg-[#FF3B30]"
                label={t(currentUser.language, 'myProfile')}
                onClick={onOpenMyProfile}
              />
            )}
            {matchesFilter('Saved Messages') && (
              <SettingsRow
                icon={Bookmark}
                iconBg="bg-[#007AFF]"
                label={t(currentUser.language, 'savedMessages')}
                onClick={onOpenSavedMessages}
              />
            )}
            {matchesFilter('Recent Calls') && (
              <SettingsRow
                icon={Phone}
                iconBg="bg-[#34C759]"
                label={t(currentUser.language, 'recentCalls')}
                onClick={openCalls}
              />
            )}
            {matchesFilter('Devices') && (
              <SettingsRow
                icon={Smartphone}
                iconBg="bg-[#FF9500]"
                label={t(currentUser.language, 'devices')}
                onClick={openSessions}
              />
            )}
            {matchesFilter('Chat Folders') && (
              <SettingsRow
                icon={Folder}
                iconBg="bg-[#32ADE6]"
                label={t(currentUser.language, 'chatFolders')}
                onClick={onOpenChatFolders}
              />
            )}
          </SettingsGroup>
        )}

        {/* Preferences & Customization Group */}
        {(matchesFilter('Notifications') ||
          matchesFilter('Privacy') ||
          matchesFilter('Appearance') ||
          matchesFilter('Chat Settings') ||
          matchesFilter('Storage') ||
          matchesFilter('Language')) && (
          <SettingsGroup>
            {matchesFilter('Notifications') && (
              <SettingsRow
                icon={Bell}
                iconBg="bg-[#FF3B30]"
                label={t(currentUser.language, 'notificationsAndSounds')}
                onClick={() => setSubModal('notifications')}
              />
            )}
            {matchesFilter('Privacy') && (
              <SettingsRow
                icon={Shield}
                iconBg="bg-[#8E8E93]"
                label={t(currentUser.language, 'privacySecurity')}
                onClick={() => setSubModal('privacy')}
              />
            )}
            {matchesFilter('Appearance') && (
              <SettingsRow
                icon={Palette}
                iconBg="bg-[#32ADE6]"
                label={t(currentUser.language, 'appearance')}
                value={currentUser.theme_mode === 'dark' ? 'Dark' : 'Light'}
                onClick={() => setSubModal('appearance')}
              />
            )}
            {matchesFilter('Chat Settings') && (
              <SettingsRow
                icon={MessageSquare}
                iconBg="bg-[#5856D6]"
                label={t(currentUser.language, 'chatSettings')}
                value={currentUser.bubble_style}
                onClick={() => setSubModal('chatSettings')}
              />
            )}
            {matchesFilter('Storage') && (
              <SettingsRow
                icon={HardDrive}
                iconBg="bg-[#34C759]"
                label={t(currentUser.language, 'dataAndStorage')}
                onClick={openStorage}
              />
            )}
            {matchesFilter('Language') && (
              <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-7 h-7 rounded-[7px] bg-[#AF52DE] flex items-center justify-center shrink-0">
                    <Globe className="w-4 h-4 text-white" />
                  </div>
                  <span className="text-[15px] font-normal">{t(currentUser.language, 'language')}</span>
                </div>
                <select
                  value={currentUser.language}
                  onChange={(e) => patchSettings({ language: e.target.value as AppLanguage })}
                  className="h-8 px-2.5 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-semibold text-slate-700 dark:text-zinc-200 focus:outline-none"
                >
                  <option value="en">English</option>
                  <option value="ru">Русский</option>
                  <option value="uz">O‘zbekcha</option>
                </select>
              </div>
            )}
          </SettingsGroup>
        )}

        {/* Economy, Support & Logout Group */}
        <SettingsGroup>
          {matchesFilter('NEX Premium') && (
            <SettingsRow
              icon={Sparkles}
              iconBg="bg-gradient-to-br from-[#AF52DE] to-[#007AFF]"
              label={t(currentUser.language, 'nexPremium')}
              value={currentUser.is_premium ? 'Active' : 'Upgrade'}
              onClick={() => onOpenStore('premium')}
            />
          )}
          {matchesFilter('NEX Stars') && (
            <SettingsRow
              icon={Star}
              iconBg="bg-[#FF9500]"
              label={t(currentUser.language, 'nexStars')}
              value={`${currentUser.stars_balance} ★`}
              onClick={() => onOpenStore('stars')}
            />
          )}
          {matchesFilter('Help') && (
            <SettingsRow
              icon={HelpCircle}
              iconBg="bg-[#007AFF]"
              label={t(currentUser.language, 'helpAndSupport')}
              onClick={() => setSubModal('help')}
            />
          )}
        </SettingsGroup>

        <SettingsGroup>
          <SettingsRow icon={LogOut} iconBg="bg-[#FF3B30]" label={t(currentUser.language, 'logOut')} danger onClick={onLogout} />
        </SettingsGroup>
      </div>

      {/* Email verification settings */}
      <div className="max-w-2xl mx-auto px-4 pt-3">
        <details className="group overflow-hidden rounded-2xl border border-black/[0.06] bg-white dark:border-white/[0.08] dark:bg-[#1C1C1E]">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.04]">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/10 text-violet-500"><Shield className="h-4 w-4" /></span>
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Подтверждение почты</span><span className="block text-[11px] text-slate-500 dark:text-zinc-400">Одноразовый код для проверки email, не двухэтапный вход</span></span>
            <span className="rounded-full bg-violet-500/10 px-2 py-1 text-[10px] font-semibold text-violet-500">Настроить</span>
            <ChevronRight className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-90" />
          </summary>
          <div className="px-4 pb-4 pt-3">

        <section className="rounded-[24px] border border-violet-400/15 bg-white dark:bg-[#15151b] p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div><h2 className="text-sm font-bold">Email</h2><p className="text-[11px] text-slate-500 dark:text-zinc-400">Подтверждение почты через администратора</p></div>
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${emailStatus === 'verified' ? 'bg-emerald-500/15 text-emerald-500' : 'bg-amber-500/15 text-amber-500'}`}>{emailStatus === 'verified' ? 'Подтверждена' : emailStatus === 'code_sent' ? 'Код отправлен' : emailStatus === 'pending' ? 'Ожидает' : 'Не добавлена'}</span>
          </div>
          <input type="email" value={emailAddress} onChange={(e) => setEmailAddress(e.target.value)} placeholder="name@example.com" disabled={emailStatus === 'verified'} className="h-11 w-full rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3.5 text-sm outline-none focus:ring-2 focus:ring-violet-500/40" />
          {emailStatus === 'none' || emailStatus === 'pending' ? (
            <button type="button" disabled={emailBusy || !emailAddress.trim()} onClick={requestEmailVerification} className="h-11 w-full rounded-xl bg-violet-600 text-white text-sm font-semibold transition hover:bg-violet-500 active:scale-[.99] disabled:opacity-50">{emailBusy ? 'Отправка…' : emailStatus === 'pending' ? 'Обновить запрос' : 'Запросить подтверждение'}</button>
          ) : emailStatus === 'code_sent' ? (
            <div className="flex gap-2"><input inputMode="numeric" maxLength={6} value={emailCode} onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-значный код" className="h-11 min-w-0 flex-1 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3 text-center font-mono text-lg tracking-[.25em]" /><button type="button" disabled={emailBusy || emailCode.length !== 6} onClick={confirmEmailVerification} className="rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-50">Проверить</button></div>
          ) : <p className="text-xs text-emerald-500">Адрес успешно подтверждён.</p>}
        </section>
          </div>
        </details>
      </div>

      {/* Sub-Modals */}
      {subModal === 'editProfile' && (
        <ModalShell title="Edit Profile" onClose={() => setSubModal(null)}>
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="flex items-center gap-4">
              <Avatar name={fullName} src={avatarUrl} size="lg" />
              <label className="cursor-pointer px-3.5 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-semibold flex items-center gap-2 text-[#007AFF]">
                <Upload className="w-4 h-4" />
                <span>{uploadPct !== null ? `Uploading ${uploadPct}%` : 'Change Photo'}</span>
                <input type="file" accept="image/*" onChange={(e) => handleAvatarFile(e, false)} className="hidden" />
              </label>
            </div>
            <div className="space-y-2">
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full Name"
                className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-sm"
                required
              />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Username"
                className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-sm"
                required
              />
              <textarea
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Bio (a few words about yourself)"
                className="w-full p-3.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs resize-none"
                rows={3}
              />
            </div>
            <button
              type="button"
              onClick={() => setSubModal('profileMusic')}
              className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-between text-xs font-semibold"
            >
              <span className="flex items-center gap-2">
                <Music2 className="w-4 h-4 text-[#FF2D55]" />
                {currentUser.profile_music ? currentUser.profile_music.title : 'Add Profile Music'}
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </button>
            <button type="submit" className="w-full h-11 rounded-xl bg-[#007AFF] text-white text-sm font-semibold">
              Save Changes
            </button>
          </form>
        </ModalShell>
      )}

      {subModal === 'emojiStatus' && (
        <ModalShell title="Choose Emoji Status" onClose={() => setSubModal(null)}>
          <div className="grid grid-cols-7 gap-2">
            {EMOJI_STATUS_PRESETS.map((em) => (
              <button
                key={em || 'none'}
                type="button"
                onClick={async () => {
                  await patchSettings({ emoji_status: em });
                  setSubModal(null);
                }}
                className={`h-11 rounded-xl flex items-center justify-center text-lg border ${
                  (currentUser.emoji_status || '') === em
                    ? 'border-[#007AFF] bg-[#007AFF]/15'
                    : 'border-black/10 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#2C2C2E]'
                }`}
              >
                {em || <X className="w-4 h-4 text-slate-400" />}
              </button>
            ))}
          </div>
        </ModalShell>
      )}

      {subModal === 'profileColor' && (
        <ModalShell title="Choose your profile atmosphere" onClose={() => setSubModal(null)}>
          <div className="space-y-3">
            <div className={`h-24 rounded-2xl bg-gradient-to-r ${heroColorObj.gradient} p-4 flex items-end shadow-xl`}>
              <span className="text-sm font-bold text-white drop-shadow">NEX · {heroColorObj.label}</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {PROFILE_COLORS.map((pc) => {
                const selected = (currentUser.profile_color || 'bronze') === pc.id;
                return (
                  <button key={pc.id} type="button" onClick={async () => {
                    await patchSettings({ profile_color: pc.id });
                    setSubModal(null);
                  }} className={`group overflow-hidden rounded-2xl border text-left transition-all duration-300 active:scale-[.97] ${selected ? 'border-violet-400 ring-2 ring-violet-400/35 shadow-lg shadow-violet-500/10' : 'border-black/10 dark:border-white/10 hover:border-violet-300/60'}`}>
                    <span className={`block h-16 bg-gradient-to-br ${pc.gradient} relative`}>
                      {selected && <span className="absolute right-2 top-2 rounded-full bg-black/35 px-2 py-1 text-[10px] font-bold text-white">✓ Selected</span>}
                    </span>
                    <span className="flex items-center justify-between px-3 py-2.5 text-xs font-semibold">
                      {pc.label}
                      <span className="h-3 w-3 rounded-full ring-2 ring-white/30" style={{ background: pc.swatch }} />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </ModalShell>
      )}

      {subModal === 'profileMusic' && (
        <ModalShell title="Profile Music" onClose={() => setSubModal(null)}>
          <div className="space-y-3 text-xs">
            {currentUser.profile_music && (
              <div className="p-3 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold truncate">{currentUser.profile_music.title}</div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">{currentUser.profile_music.artist}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await patchSettings({ profile_music: null });
                    setSubModal(null);
                  }}
                  className="px-3 h-8 rounded-xl bg-rose-500/15 text-[#FF3B30] font-semibold shrink-0"
                >
                  Remove
                </button>
              </div>
            )}

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={musicSearchQ}
                onChange={(e) => setMusicSearchQ(e.target.value)}
                placeholder="Search artist or song..."
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
              />
            </div>

            {musicSourceNote && <p className="text-[11px] text-slate-500 dark:text-zinc-400">{musicSourceNote}</p>}

            <div className="max-h-52 overflow-y-auto divide-y divide-black/[0.06] dark:divide-white/[0.06]">
              {musicLoading ? (
                <p className="py-4 text-center text-slate-400">Searching...</p>
              ) : (
                musicResults.map((tr) => (
                  <div key={tr.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{tr.title}</div>
                      <div className="text-[11px] text-slate-400 truncate">{tr.artist}</div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await patchSettings({
                          profile_music: {
                            id: tr.id,
                            title: tr.title,
                            artist: tr.artist,
                            coverUrl: tr.coverUrl,
                            audioUrl: tr.audioUrl,
                            preset: tr.preset,
                            durationSec: tr.durationSec || 45,
                            source: tr.source,
                          },
                        });
                        setSubModal(null);
                      }}
                      className="px-3 h-7 rounded-full bg-[#007AFF] text-white font-semibold shrink-0"
                    >
                      Select
                    </button>
                  </div>
                ))
              )}
            </div>

            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              className="w-full h-10 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-[#007AFF] font-semibold flex items-center justify-center gap-2"
            >
              <Upload className="w-4 h-4" />
              {uploadPct !== null ? `Uploading ${uploadPct}%` : 'Upload Audio (MP3 / M4A)'}
            </button>
            <input ref={audioInputRef} type="file" accept="audio/*" onChange={handleUploadProfileAudio} className="hidden" />
          </div>
        </ModalShell>
      )}

      {subModal === 'qr' && (
        <ModalShell title="Share Profile" onClose={() => setSubModal(null)}>
          <div className="flex flex-col items-center text-center space-y-4">
            <div className={`w-48 h-48 rounded-3xl bg-gradient-to-br ${heroColorObj.gradient} p-5 flex flex-col items-center justify-center text-white shadow-lg`}>
              <QrCode className="w-24 h-24 opacity-95" />
              <div className="mt-2 text-xs font-bold tracking-wide">@{currentUser.username}</div>
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Share your NEX username so friends can find and message you directly.
            </p>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(`@${currentUser.username}`).catch(() => {});
                setCopiedQr(true);
                setTimeout(() => setCopiedQr(false), 1500);
              }}
              className="w-full h-10 rounded-xl bg-[#007AFF] text-white text-xs font-semibold flex items-center justify-center gap-2"
            >
              {copiedQr ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copiedQr ? 'Copied @' + currentUser.username : 'Copy @' + currentUser.username}
            </button>
          </div>
        </ModalShell>
      )}

      {subModal === 'calls' && (
        <ModalShell title="Recent Calls" onClose={() => setSubModal(null)}>
          {recentCalls.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-zinc-400 text-center py-6">No recent audio or video calls yet.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {recentCalls.map((c) => {
                const outgoing = c.caller_id === currentUser.id;
                const peerName = outgoing ? c.callee_name : c.caller_name;
                const peerAvatar = outgoing ? c.callee_avatar : c.caller_avatar;
                return (
                  <div key={c.id} className="p-3 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={peerName} src={peerAvatar} size="sm" />
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{peerName}</div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                          {outgoing ? 'Outgoing' : 'Incoming'} {c.call_type} · {c.status}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-400 font-mono-nums shrink-0">
                      {formatNexDate(c.started_at)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </ModalShell>
      )}

      {subModal === 'changePassword' && (
        <ModalShell title="Change Password" onClose={() => setSubModal(null)}>
          <form onSubmit={handleChangePassword} className="space-y-3">
            <input
              type="password"
              value={curPass}
              onChange={(e) => setCurPass(e.target.value)}
              placeholder="Current password"
              className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-sm"
              required
            />
            <input
              type="password"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="New password (6+ chars)"
              className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-sm"
              required
            />
            <button type="submit" className="w-full h-11 rounded-xl bg-[#007AFF] text-white text-sm font-semibold">
              Update Password
            </button>
          </form>
        </ModalShell>
      )}

      {subModal === 'accounts' && (
        <ModalShell title="Accounts on this Device" onClose={() => setSubModal(null)}>
          <div className="space-y-2.5">
            {accounts.map((acc) => (
              <div
                key={acc.id}
                className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
              >
                <button
                  onClick={() => {
                    if (!acc.is_active) onSwitchAccount(acc.id);
                    setSubModal(null);
                  }}
                  className="flex items-center gap-3 text-left flex-1 min-w-0"
                >
                  <Avatar name={acc.full_name} src={acc.avatar_url} size="sm" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{acc.full_name}</div>
                    <div className="text-xs text-slate-400">@{acc.username}</div>
                  </div>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  {acc.is_active && <Check className="w-4 h-4 text-[#34C759]" />}
                  <button
                    onClick={() => onRemoveAccount(acc.id)}
                    className="p-2 rounded-lg text-[#FF3B30] hover:bg-rose-500/10"
                    title="Remove from device"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
            <button
              onClick={() => {
                setSubModal(null);
                onAddAccount();
              }}
              className="w-full h-11 rounded-xl bg-[#007AFF] text-white text-xs font-semibold flex items-center justify-center gap-2"
            >
              <UserPlus className="w-4 h-4" /> Add Another Account
            </button>
          </div>
        </ModalShell>
      )}

      {subModal === 'sessions' && (
        <ModalShell title="Active Devices" onClose={() => setSubModal(null)}>
          <div className="space-y-2.5">
            {sessions.map((s) => (
              <div key={s.id} className="p-3 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold flex items-center gap-2">
                    <span>{s.device_name}</span>
                    {s.is_current && <span className="text-[11px] text-[#007AFF]">This Device</span>}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono-nums truncate">
                    {s.ip_address || 'Local'} · Active {formatNexDateTime(s.last_active_at)}
                  </div>
                </div>
                {!s.is_current && (
                  <button
                    onClick={async () => {
                      await apiFetch(`/api/auth/sessions/${s.id}`, { method: 'DELETE' });
                      openSessions();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-rose-500/15 text-[#FF3B30] text-xs font-semibold shrink-0"
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        </ModalShell>
      )}

      {subModal === 'privacy' && (
        <ModalShell title="Privacy and Security" onClose={() => setSubModal(null)}>
          <div className="space-y-3 text-xs">
            {(
              [
                ['privacy_online', 'Who can see when I am online'],
                ['privacy_last_seen', 'Last seen timestamp'],
                ['privacy_photo', 'Profile photo visibility'],
                ['privacy_phone', 'Phone number visibility'],
              ] as const
            ).map(([field, label]) => (
              <div key={field} className="flex items-center justify-between gap-3 py-1">
                <span>{label}</span>
                <select
                  value={(currentUser as any)[field]}
                  onChange={(e) => patchSettings({ [field]: e.target.value as PrivacyLevel })}
                  className="h-9 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                >
                  <option value="everyone">Everyone</option>
                  <option value="contacts">Contacts</option>
                  <option value="nobody">Nobody</option>
                </select>
              </div>
            ))}
            <div className="pt-2 border-t border-black/10 dark:border-white/10 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSubModal('changePassword')}
                className="h-10 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] font-semibold text-[#007AFF]"
              >
                Change Password
              </button>
              <button
                type="button"
                onClick={openBlocked}
                className="h-10 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] font-semibold text-[#FF3B30]"
              >
                Blocked Users
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {subModal === 'blocked' && (
        <ModalShell title="Blocked Users" onClose={() => setSubModal(null)}>
          {blockedUsers.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-6">No blocked users.</p>
          ) : (
            <div className="space-y-2">
              {blockedUsers.map((b) => (
                <div key={b.id} className="flex items-center justify-between p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                  <span className="text-xs font-medium">{b.full_name} (@{b.username})</span>
                  <button
                    onClick={async () => {
                      await apiFetch(`/api/users/${b.id}/block`, { method: 'DELETE' });
                      openBlocked();
                    }}
                    className="px-3 py-1 rounded-lg bg-[#007AFF] text-white text-xs font-semibold"
                  >
                    Unblock
                  </button>
                </div>
              ))}
            </div>
          )}
        </ModalShell>
      )}

      {subModal === 'appearance' && (
        <ModalShell title="Appearance" onClose={() => setSubModal(null)}>
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold flex items-center gap-2">
                {currentUser.theme_mode === 'dark' ? <Moon className="w-4 h-4 text-[#007AFF]" /> : <Sun className="w-4 h-4 text-[#FF9500]" />}
                Theme Mode
              </span>
              <div className="flex gap-1 p-1 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                {(['dark', 'light'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => patchSettings({ theme_mode: m })}
                    className={`px-3 py-1.5 rounded-lg capitalize font-semibold ${
                      currentUser.theme_mode === m ? 'bg-[#007AFF] text-white' : 'text-slate-500 dark:text-zinc-400'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="font-semibold text-slate-500 dark:text-zinc-400">Accent Color</label>
              <div className="grid grid-cols-3 gap-2">
                {['blue', 'violet', 'cyan', 'emerald', 'amber', 'rose'].map((c) => (
                  <button
                    key={c}
                    onClick={() => patchSettings({ accent_color: c })}
                    className={`py-2 rounded-xl capitalize font-semibold border transition-all ${
                      currentUser.accent_color === c
                        ? 'border-[#007AFF] bg-[#007AFF] text-white'
                        : 'border-black/10 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#2C2C2E]'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="font-semibold text-slate-500 dark:text-zinc-400">Avatar Decoration</label>
              <select
                value={currentUser.avatar_decoration}
                onChange={(e) => patchSettings({ avatar_decoration: e.target.value })}
                className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
              >
                <option value="none">None</option>
                <option value="violet-orbit">Violet Orbit Ring</option>
                <option value="cyan-pulse">Cyan Horizon Ring</option>
                <option value="titanium-halo">Titanium Halo</option>
              </select>
            </div>

            <label className="flex items-center justify-between pt-1">
              <span>Smooth Animations</span>
              <input
                type="checkbox"
                checked={currentUser.animations_enabled}
                onChange={(e) => patchSettings({ animations_enabled: e.target.checked })}
                className="accent-[#007AFF]"
              />
            </label>
          </div>
        </ModalShell>
      )}

      {subModal === 'chatSettings' && (
        <ModalShell title="Chat Settings" onClose={() => setSubModal(null)}>
          <div className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <label className="font-semibold text-slate-500 dark:text-zinc-400">Default Chat Wallpaper</label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'graphite_waves', label: 'Telegram Dark' },
                  { id: 'solid', label: 'Clean Matte' },
                ].map((w) => (
                  <button
                    key={w.id}
                    onClick={() => patchSettings({ chat_wallpaper: w.id })}
                    className={`py-2.5 rounded-xl border font-semibold ${
                      currentUser.chat_wallpaper === w.id
                        ? 'border-[#007AFF] bg-[#007AFF]/15 text-[#007AFF]'
                        : 'border-black/10 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#2C2C2E]'
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="font-semibold text-slate-500 dark:text-zinc-400">Message Bubble Style</label>
              <div className="grid grid-cols-4 gap-2">
                {['rounded', 'sharp', 'minimal', 'glass'].map((b) => (
                  <button
                    key={b}
                    onClick={() => patchSettings({ bubble_style: b })}
                    className={`py-2 rounded-xl capitalize border font-semibold ${
                      currentUser.bubble_style === b
                        ? 'border-[#007AFF] bg-[#007AFF]/15 text-[#007AFF]'
                        : 'border-black/10 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#2C2C2E]'
                    }`}
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center justify-between pt-1">
              <span>{t(currentUser.language, 'sendByEnter')}</span>
              <input
                type="checkbox"
                checked={currentUser.send_by_enter !== false}
                onChange={(e) => patchSettings({ send_by_enter: e.target.checked })}
                className="accent-[#007AFF]"
              />
            </label>
          </div>
        </ModalShell>
      )}

      {subModal === 'notifications' && (
        <ModalShell title="Notifications and Sounds" onClose={() => setSubModal(null)}>
          <div className="space-y-3 text-xs">
            {(
              [
                ['notif_private', 'Private Messages'],
                ['notif_group', 'Group Messages'],
                ['notif_channel', 'Channel Posts'],
                ['notif_story', 'Story Reactions & Replies'],
                ['notif_sound', 'In-App Notification Sounds'],
                ['send_sound', t(currentUser.language, 'sendSound')],
                ['notif_vibrate', 'Haptic Vibration'],
              ] as const
            ).map(([field, label]) => (
              <label key={field} className="flex items-center justify-between py-1">
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={field === 'send_sound' ? currentUser.send_sound !== false : Boolean((currentUser as any)[field])}
                  onChange={(e) => patchSettings({ [field]: e.target.checked })}
                  className="accent-[#007AFF]"
                />
              </label>
            ))}

            <button
              type="button"
              onClick={() => nexAudio.playSendSound()}
              className="w-full h-10 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-[#007AFF] font-semibold flex items-center justify-center gap-2"
            >
              <Volume2 className="w-4 h-4" /> Test Outgoing Message Sound
            </button>
          </div>
        </ModalShell>
      )}

      {subModal === 'storage' && (
        <ModalShell title="Data and Storage" onClose={() => setSubModal(null)}>
          <div className="space-y-3 text-xs">
            {storageUsage ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                  <div className="text-slate-500 dark:text-zinc-400">Your Media</div>
                  <div className="font-mono-nums font-bold text-sm mt-0.5">{formatBytes(storageUsage.myMediaBytes)}</div>
                </div>
                <div className="p-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                  <div className="text-slate-500 dark:text-zinc-400">Messages Sent</div>
                  <div className="font-mono-nums font-bold text-sm mt-0.5">{storageUsage.myTotalMessages}</div>
                </div>
                <div className="p-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                  <div className="text-slate-500 dark:text-zinc-400">Server Media Vault</div>
                  <div className="font-mono-nums font-bold text-sm mt-0.5">
                    {storageUsage.uploadsCount} files · {formatBytes(storageUsage.uploadsBytes)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                  <div className="text-slate-500 dark:text-zinc-400">Upload Limit</div>
                  <div className="font-mono-nums font-bold text-sm mt-0.5">{storageUsage.maxUploadMb} MB</div>
                </div>
              </div>
            ) : (
              <p className="text-slate-500 dark:text-zinc-400">
                Upload limit: {currentUser.is_premium ? '50 MB (NEX Premium)' : '25 MB (Standard)'}
              </p>
            )}
          </div>
        </ModalShell>
      )}

      {subModal === 'help' && (
        <ModalShell title="Help and Support" onClose={() => setSubModal(null)}>
          <div className="space-y-2.5 text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
            <p className="font-semibold text-sm text-slate-900 dark:text-white">NEX Messenger</p>
            <p>
              Real-time private chats, groups, channels, stories, audio/video calls, and custom chat themes.
            </p>
            <p>
              External integrations: licensed music catalog search uses <code className="font-mono">MUSIC_API_KEY</code> when configured (otherwise built-in NEX Studio Audio &amp; uploaded MP3/M4A files are used). Live card payments require configured Click/Payme credentials.
            </p>
          </div>
        </ModalShell>
      )}
    </div>
  );
};

const SettingsGroup: React.FC<{ title?: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="nex-settings-group space-y-1.5">
    {title && <h3 className="px-4 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">{title}</h3>}
    <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden shadow-xs">
      {children}
    </div>
  </div>
);

const SettingsRow: React.FC<{
  icon: React.FC<{ className?: string }>;
  iconBg: string;
  label: string;
  value?: string;
  danger?: boolean;
  accentLabel?: boolean;
  onClick?: () => void;
}> = ({ icon: Icon, iconBg, label, value, danger, accentLabel, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={!onClick}
    className={`nex-settings-row w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
      onClick ? 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04] cursor-pointer' : 'cursor-default'
    }`}
  >
    <div className="flex items-center gap-3 min-w-0">
      <div className={`w-7 h-7 rounded-[7px] ${iconBg} flex items-center justify-center shrink-0`}>
        <Icon className="w-4 h-4 text-white" />
      </div>
      <span
        className={`text-[15px] font-normal truncate ${
          danger ? 'text-[#FF3B30] font-medium' : accentLabel ? 'text-[#007AFF]' : ''
        }`}
      >
        {label}
      </span>
    </div>
    <div className="flex items-center gap-1.5 shrink-0">
      {value && <span className="text-[14px] text-slate-500 dark:text-zinc-400 truncate max-w-[140px]">{value}</span>}
      {onClick && !danger && <ChevronRight className="w-4 h-4 text-slate-400/70 dark:text-zinc-500" />}
    </div>
  </button>
);

const ModalShell: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({
  title,
  onClose,
  children,
}) => createPortal(
  <div
    className="nex-settings-modal fixed inset-0 z-[1000002] bg-[#20201f]/35 backdrop-blur-md flex items-center justify-center p-4"
    onClick={onClose}
  >
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => e.stopPropagation()}
      className="nex-settings-modal-card w-full max-w-md max-h-[calc(100dvh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px)-32px)] overflow-y-auto overscroll-contain rounded-[24px] bg-white text-[#20201f] border border-[#e9e6e0] p-5 space-y-4 shadow-2xl nex-pop-animate"
      style={{ WebkitOverflowScrolling: 'touch' }}
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[17px] font-semibold">{title}</h3>
        <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 shrink-0 rounded-full bg-white/10 flex items-center justify-center">
          <X className="w-4 h-4" />
        </button>
      </div>
      {children}
    </div>
  </div>,
  document.body
);
