import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatNexDate, formatNexDateTime } from '../lib/dateFormat';
import {
  X,
  MessageCircle,
  Phone,
  Video,
  Gift,
  UserPlus,
  UserMinus,
  ShieldBan,
  Flag,
  BadgeCheck,
  Sparkles,
  Heart,
  Users,
  Box,
  Pin,
  EyeOff,
  ArrowLeft,
  ArrowRight,
  Music2,
  Play,
  Pause,
  Search,
  Upload,
  Trash2,
  Plus,
  Copy,
  Check,
} from 'lucide-react';
import { apiFetch, uploadFileWithProgress } from '../lib/api';
import { nexAudio } from '../lib/audioSynth';
import { Avatar } from './Avatar';
import { Gift3DCanvas } from './Gift3DCanvas';
import { GiftCardVisual } from './GiftCardVisual';
import type { ProfileColorId, ProfileMusic, StoryTrack } from '../types';

interface ProfileModalProps {
  userId: number;
  currentUserId: number;
  onClose: () => void;
  onStartChat: (userId: number) => void;
  onStartCall: (userId: number, callType: 'audio' | 'video') => void;
  onSendGift: (userId: number) => void;
  onInspectGift?: (inventoryId: number) => void;
  onProfileUpdated?: () => void;
}

const PROFILE_COLOR_STYLES: Record<ProfileColorId, string> = {
  bronze: 'from-[#F6C98B] via-[#9A603A] to-[#21130F]',
  blue: 'from-[#72E5FF] via-[#2875E8] to-[#101B4B]',
  violet: 'from-[#E0A8FF] via-[#8B5CF6] to-[#211044]',
  green: 'from-[#8BF3C6] via-[#0FAD86] to-[#052E35]',
  rose: 'from-[#FFD0A8] via-[#FB7185] to-[#52205D]',
  graphite: 'from-[#A7B4CC] via-[#475569] to-[#090D18]',
};

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  userId,
  currentUserId,
  onClose,
  onStartChat,
  onStartCall,
  onSendGift,
  onInspectGift,
  onProfileUpdated,
}) => {
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState('');
  const [spotlightGiftId, setSpotlightGiftId] = useState<number | null>(null);
  const [updatingShowcase, setUpdatingShowcase] = useState(false);
  const [copiedHandle, setCopiedHandle] = useState(false);

  // Profile Music Player state
  const [isPlayingMusic, setIsPlayingMusic] = useState(false);
  const [musicProgress, setMusicProgress] = useState<{ cur: number; dur: number }>({ cur: 0, dur: 45 });

  // Music Picker state (only for own profile)
  const [showMusicPicker, setShowMusicPicker] = useState(false);
  const [musicQuery, setMusicQuery] = useState('');
  const [musicTracks, setMusicTracks] = useState<StoryTrack[]>([]);
  const [musicSourceNote, setMusicSourceNote] = useState('');
  const [loadingTracks, setLoadingTracks] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customArtist, setCustomArtist] = useState('');
  const [uploadingAudio, setUploadingAudio] = useState<number | null>(null);
  const audioUploadRef = useRef<HTMLInputElement>(null);

  const isSelf = userId === currentUserId;

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch(`/api/users/${userId}`);
      setProfile(data.profile);
      if (data.profile?.gifts?.length > 0) {
        setSpotlightGiftId((prev) =>
          prev && data.profile.gifts.some((g: any) => g.id === prev) ? prev : data.profile.gifts[0].id
        );
      } else {
        setSpotlightGiftId(null);
      }
      if (data.profile?.profile_music?.durationSec) {
        setMusicProgress({ cur: 0, dur: data.profile.profile_music.durationSec });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    nexAudio.stop();
    setIsPlayingMusic(false);
    load();
    return () => {
      nexAudio.stop();
    };
  }, [userId]);

  useEffect(() => {
    if (!showMusicPicker) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoadingTracks(true);
      try {
        const res = await apiFetch(`/api/music/search?q=${encodeURIComponent(musicQuery.trim())}`);
        if (!cancelled) {
          setMusicTracks(res.tracks || []);
          setMusicSourceNote(res.sourceNote || '');
        }
      } catch {
        if (!cancelled) setMusicTracks([]);
      } finally {
        if (!cancelled) setLoadingTracks(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showMusicPicker, musicQuery]);

  const toggleProfileMusic = async () => {
    const profileColorGradient = ({ bronze: 'linear-gradient(135deg,#F6C98B,#9A603A,#21130F)', blue: 'linear-gradient(135deg,#72E5FF,#2875E8,#101B4B)', violet: 'linear-gradient(135deg,#E0A8FF,#8B5CF6,#211044)', green: 'linear-gradient(135deg,#8BF3C6,#0FAD86,#052E35)', rose: 'linear-gradient(135deg,#FFD0A8,#FB7185,#52205D)', graphite: 'linear-gradient(135deg,#A7B4CC,#475569,#090D18)' } as Record<string, string>)[profile?.profile_color || 'bronze'] || 'linear-gradient(135deg,#F6C98B,#9A603A,#21130F)';
  const pm: ProfileMusic | null = profile?.profile_music || null;
    if (!pm) return;
    if (isPlayingMusic) {
      nexAudio.stop();
      setIsPlayingMusic(false);
      return;
    }
    const ok = await nexAudio.playStoryTrack(
      {
        preset: pm.preset || 'obsidian',
        audioUrl: pm.audioUrl || undefined,
        durationSec: pm.durationSec || 45,
        volume: 0.65,
      },
      (cur, dur) => setMusicProgress({ cur, dur })
    );
    setIsPlayingMusic(ok);
  };

  const saveProfileMusic = async (track: ProfileMusic | null) => {
    try {
      nexAudio.stop();
      setIsPlayingMusic(false);
      await apiFetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ profile_music: track }),
      });
      setShowMusicPicker(false);
      setStatusMsg(track ? `Profile song set: ${track.title}` : 'Profile song removed');
      await load();
      onProfileUpdated?.();
    } catch (err: any) {
      setStatusMsg(err.message || 'Could not update profile music');
    }
  };

  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAudio(0);
    try {
      const res = await uploadFileWithProgress('/api/upload', file, file.name, (pct) => setUploadingAudio(pct));
      const cleanName = file.name.replace(/\.[^.]+$/, '');
      await saveProfileMusic({
        id: `upload-${Date.now()}`,
        title: customTitle.trim() || cleanName || 'Uploaded Track',
        artist: customArtist.trim() || profile?.full_name || 'Local Audio',
        audioUrl: res.url,
        durationSec: 180,
        source: 'uploaded',
      });
      setCustomTitle('');
      setCustomArtist('');
    } catch (err: any) {
      setStatusMsg(err.message || 'Audio upload failed');
    } finally {
      setUploadingAudio(null);
      e.target.value = '';
    }
  };

  const toggleContact = async () => {
    if (!profile) return;
    if (profile.is_contact) {
      await apiFetch(`/api/contacts/${userId}`, { method: 'DELETE' });
      setStatusMsg('Removed from contacts');
    } else {
      const r = await apiFetch('/api/contacts/request', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      setStatusMsg(r.status === 'accepted' ? 'Added to contacts' : 'Contact request sent');
    }
    load();
  };

  const toggleBlock = async () => {
    if (!profile) return;
    await apiFetch(`/api/users/${userId}/block`, { method: profile.is_blocked ? 'DELETE' : 'POST' });
    setStatusMsg(profile.is_blocked ? 'User unblocked' : 'User blocked');
    load();
  };

  const toggleCloseFriend = async () => {
    if (!profile) return;
    if (profile.is_close_friend) {
      await apiFetch(`/api/close-friends/${userId}`, { method: 'DELETE' });
    } else {
      await apiFetch('/api/close-friends', { method: 'POST', body: JSON.stringify({ userId }) });
    }
    load();
  };

  const reportUser = async () => {
    await apiFetch('/api/reports', {
      method: 'POST',
      body: JSON.stringify({ targetType: 'user', targetId: userId, reason: 'User profile reported' }),
    });
    setStatusMsg('Report submitted to moderators.');
  };

  const handleTogglePin = async (gift: any) => {
    if (!isSelf || updatingShowcase) return;
    setUpdatingShowcase(true);
    try {
      await apiFetch(`/api/gifts/inventory/${gift.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_pinned: !gift.is_pinned }),
      });
      setStatusMsg(gift.is_pinned ? 'Unpinned from showcase' : 'Pinned to top of showcase');
      await load();
    } catch (err: any) {
      setStatusMsg(err.message || 'Could not update pin state');
    } finally {
      setUpdatingShowcase(false);
    }
  };

  const handleHideFromShowcase = async (gift: any) => {
    if (!isSelf || updatingShowcase) return;
    setUpdatingShowcase(true);
    try {
      await apiFetch(`/api/gifts/inventory/${gift.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_displayed_on_profile: false }),
      });
      setStatusMsg('Hidden from public showcase');
      await load();
    } catch (err: any) {
      setStatusMsg(err.message || 'Could not update visibility');
    } finally {
      setUpdatingShowcase(false);
    }
  };

  const handleMoveGift = async (index: number, direction: -1 | 1) => {
    if (!isSelf || !profile?.gifts || updatingShowcase) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= profile.gifts.length) return;
    const reordered = [...profile.gifts];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    setProfile({ ...profile, gifts: reordered });
    setUpdatingShowcase(true);
    try {
      await apiFetch('/api/gifts/inventory/reorder', {
        method: 'POST',
        body: JSON.stringify({ orderedIds: reordered.map((g: any) => g.id) }),
      });
      setStatusMsg('Showcase order saved');
    } catch (err: any) {
      setStatusMsg(err.message || 'Could not save order');
      await load();
    } finally {
      setUpdatingShowcase(false);
    }
  };

  const spotlightGift =
    profile?.gifts?.find((g: any) => g.id === spotlightGiftId) || profile?.gifts?.[0] || null;

  const heroGradient = useMemo(() => {
    const c = (profile?.profile_color || 'bronze') as ProfileColorId;
    return PROFILE_COLOR_STYLES[c] || PROFILE_COLOR_STYLES.bronze;
  }, [profile?.profile_color]);

  const lastSeenLabel = useMemo(() => {
    if (!profile) return '';
    if (profile.online) return 'online';
    if (!profile.last_seen_at) return 'last seen recently';
    const lastSeen = formatNexDateTime(profile.last_seen_at);
    return lastSeen ? `last seen ${lastSeen}` : 'last seen recently';
  }, [profile]);

  const pm: ProfileMusic | null = profile?.profile_music || null;
  const pct = musicProgress.dur > 0 ? Math.min(100, (musicProgress.cur / musicProgress.dur) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="nex-profile-panel w-full h-full sm:h-auto sm:max-w-[500px] sm:max-h-[92vh] overflow-y-auto sm:rounded-[28px] bg-[#F2F2F7] dark:bg-[#000000] text-slate-900 dark:text-white shadow-2xl border-0 sm:border sm:border-black/10 sm:dark:border-white/10 nex-pop-animate"
      >
        {loading || !profile ? (
          <div className="p-12 text-center space-y-3">
            <div className="flex justify-end">
              <button onClick={onClose} className="p-2 rounded-full bg-black/10 dark:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">Loading profile...</p>
          </div>
        ) : (
          <div className="pb-10">
            {/* Telegram-Style Patterned Profile Hero */}
            <div className={`nex-profile-hero relative pt-[max(1rem,env(safe-area-inset-top))] pb-6 px-4 bg-gradient-to-b ${heroGradient} text-white`}>
              {/* Top Controls */}
              <div className="flex items-center justify-between mb-4">
                <button
                  onClick={onClose}
                  className="h-9 px-3 rounded-full bg-black/25 backdrop-blur-md text-xs font-semibold flex items-center gap-1.5 hover:bg-black/35 transition"
                >
                  <ArrowLeft className="w-4 h-4" /> Back
                </button>
                <div className="flex items-center gap-2">
                  {isSelf && (
                    <button
                      onClick={() => setShowMusicPicker((v) => !v)}
                      className="h-9 px-3.5 rounded-full bg-black/25 backdrop-blur-md text-xs font-semibold flex items-center gap-1.5 hover:bg-black/35 transition"
                    >
                      <Music2 className="w-3.5 h-3.5" />
                      {pm ? 'Change Song' : 'Add Song'}
                    </button>
                  )}
                  <button
                    onClick={onClose}
                    className="w-9 h-9 rounded-full bg-black/25 backdrop-blur-md flex items-center justify-center hover:bg-black/35 transition"
                    aria-label="Close profile"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Large Circular Avatar + Name + Status */}
              <div className="flex flex-col items-center text-center">
                <div className="nex-profile-avatar-ring" style={{ background: profileColorGradient }}>
                  <Avatar
                    name={profile.full_name}
                    src={profile.avatar_url}
                    size="xl"
                    online={profile.online}
                    decoration={profile.avatar_decoration}
                  />
                </div>
                <div className="mt-3 flex items-center justify-center gap-1.5 flex-wrap">
                  <h2 className="text-[22px] font-bold tracking-tight">{profile.full_name}</h2>
                  {profile.emoji_status && <span className="text-lg">{profile.emoji_status}</span>}
                  {profile.is_verified && <BadgeCheck className="w-5 h-5 text-sky-300" />}
                  {profile.is_premium && <Sparkles className="w-4 h-4 text-amber-300" />}
                </div>
                <p className={`text-[13px] mt-0.5 font-medium ${profile.online ? 'text-sky-200' : 'text-white/75'}`}>
                  {lastSeenLabel}
                </p>

                {/* Telegram Profile Music Player directly underneath the avatar */}
                {pm ? (
                  <div className="mt-4 w-full max-w-sm rounded-2xl bg-black/30 backdrop-blur-xl border border-white/15 p-3 text-left shadow-lg">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={toggleProfileMusic}
                        className="relative w-11 h-11 rounded-xl overflow-hidden bg-white/15 flex items-center justify-center shrink-0 hover:scale-105 transition"
                        aria-label={isPlayingMusic ? 'Pause profile song' : 'Play profile song'}
                      >
                        {pm.coverUrl ? (
                          <img src={pm.coverUrl} alt={pm.title} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-[#007AFF] to-indigo-700 flex items-center justify-center">
                            <Music2 className="w-5 h-5 text-white" />
                          </div>
                        )}
                        <span className="absolute inset-0 bg-black/35 flex items-center justify-center">
                          {isPlayingMusic ? (
                            <Pause className="w-4 h-4 text-white fill-white" />
                          ) : (
                            <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                          )}
                        </span>
                      </button>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold text-white truncate">{pm.title}</span>
                          <span className="text-[10px] font-mono-nums text-white/70 shrink-0">
                            {formatTime(musicProgress.cur)} / {formatTime(musicProgress.dur)}
                          </span>
                        </div>
                        <div className="text-[11px] text-white/75 truncate">{pm.artist}</div>
                        <div
                          className="mt-1.5 h-1.5 w-full rounded-full bg-white/20 overflow-hidden cursor-pointer"
                          onClick={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                            const sec = ratio * (musicProgress.dur || 45);
                            nexAudio.seek(sec);
                            setMusicProgress((prev) => ({ ...prev, cur: sec }));
                          }}
                        >
                          <div className="h-full bg-white rounded-full transition-all" style={{ width: `${pct}%` }} />
                        </div>
                      </div>

                      {isSelf && (
                        <button
                          type="button"
                          onClick={() => saveProfileMusic(null)}
                          className="p-2 rounded-xl text-white/70 hover:text-rose-300 hover:bg-white/10 shrink-0"
                          title="Remove song"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  isSelf && (
                    <button
                      type="button"
                      onClick={() => setShowMusicPicker(true)}
                      className="mt-3.5 px-4 py-2 rounded-full bg-black/25 hover:bg-black/35 border border-white/15 text-xs font-semibold flex items-center gap-1.5 transition"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add a Song to Your Profile
                    </button>
                  )
                )}

                {/* Action Pills Row for Other Users */}
                {!isSelf && (
                  <div className="mt-4 w-full max-w-sm grid grid-cols-4 gap-2 text-[11px] font-semibold">
                    <button
                      onClick={() => {
                        onClose();
                        onStartChat(userId);
                      }}
                      className="flex flex-col items-center gap-1 py-2.5 rounded-2xl bg-black/25 hover:bg-black/35 backdrop-blur-md transition"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>Message</span>
                    </button>
                    <button
                      onClick={() => {
                        onClose();
                        onStartCall(userId, 'audio');
                      }}
                      className="flex flex-col items-center gap-1 py-2.5 rounded-2xl bg-black/25 hover:bg-black/35 backdrop-blur-md transition"
                    >
                      <Phone className="w-4 h-4" />
                      <span>Call</span>
                    </button>
                    <button
                      onClick={() => {
                        onClose();
                        onStartCall(userId, 'video');
                      }}
                      className="flex flex-col items-center gap-1 py-2.5 rounded-2xl bg-black/25 hover:bg-black/35 backdrop-blur-md transition"
                    >
                      <Video className="w-4 h-4" />
                      <span>Video</span>
                    </button>
                    <button
                      onClick={() => {
                        onClose();
                        onSendGift(userId);
                      }}
                      className="flex flex-col items-center gap-1 py-2.5 rounded-2xl bg-black/25 hover:bg-black/35 backdrop-blur-md transition"
                    >
                      <Gift className="w-4 h-4" />
                      <span>Gift</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="px-4 pt-4 space-y-5">
              {statusMsg && (
                <div className="text-center text-xs font-medium text-[#007AFF] bg-[#007AFF]/10 rounded-2xl py-2.5 px-3">
                  {statusMsg}
                </div>
              )}

              {/* Own Profile Music Picker Drawer */}
              {isSelf && showMusicPicker && (
                <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/10 dark:border-white/10 p-4 space-y-3 shadow-sm">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold flex items-center gap-1.5">
                      <Music2 className="w-4 h-4 text-[#007AFF]" /> Add or Change Profile Music
                    </h3>
                    <button onClick={() => setShowMusicPicker(false)} className="text-xs text-[#007AFF] font-semibold">
                      Done
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={musicQuery}
                      onChange={(e) => setMusicQuery(e.target.value)}
                      placeholder="Search by artist or song title..."
                      className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs focus:outline-none"
                    />
                  </div>

                  {musicSourceNote && (
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">{musicSourceNote}</p>
                  )}

                  <div className="max-h-48 overflow-y-auto divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                    {loadingTracks ? (
                      <div className="py-4 text-center text-xs text-slate-400">Searching tracks...</div>
                    ) : musicTracks.length === 0 ? (
                      <div className="py-4 text-center text-xs text-slate-400">No matching tracks found.</div>
                    ) : (
                      musicTracks.map((tr) => (
                        <div key={tr.id} className="py-2 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-lg overflow-hidden bg-[#007AFF]/15 flex items-center justify-center shrink-0">
                              {tr.coverUrl ? (
                                <img src={tr.coverUrl} alt={tr.title} className="w-full h-full object-cover" />
                              ) : (
                                <Music2 className="w-4 h-4 text-[#007AFF]" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold truncate">{tr.title}</div>
                              <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                                {tr.artist} · {formatTime(tr.durationSec || 45)}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              saveProfileMusic({
                                id: tr.id,
                                title: tr.title,
                                artist: tr.artist,
                                coverUrl: tr.coverUrl,
                                audioUrl: tr.audioUrl,
                                preset: tr.preset,
                                durationSec: tr.durationSec || 45,
                                source: tr.source,
                              })
                            }
                            className="px-3 h-7 rounded-full bg-[#007AFF] text-white text-[11px] font-semibold shrink-0"
                          >
                            Use
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Upload Own Audio File */}
                  <div className="pt-2 border-t border-black/10 dark:border-white/10 space-y-2">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 uppercase">
                      Or Upload Audio File (MP3 / M4A / WAV)
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={customTitle}
                        onChange={(e) => setCustomTitle(e.target.value)}
                        placeholder="Song title (optional)"
                        className="h-9 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs"
                      />
                      <input
                        type="text"
                        value={customArtist}
                        onChange={(e) => setCustomArtist(e.target.value)}
                        placeholder="Artist (optional)"
                        className="h-9 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => audioUploadRef.current?.click()}
                      className="w-full h-9 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:opacity-90 text-xs font-semibold flex items-center justify-center gap-2 text-[#007AFF]"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingAudio !== null ? `Uploading ${uploadingAudio}%...` : 'Upload Audio File'}
                    </button>
                    <input
                      ref={audioUploadRef}
                      type="file"
                      accept="audio/*"
                      onChange={handleAudioFileUpload}
                      className="hidden"
                    />
                  </div>
                </div>
              )}

              {/* Telegram iOS Grouped Info Section */}
              <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
                {profile.phone && (
                  <div className="px-4 py-3">
                    <div className="text-[15px] font-medium font-mono-nums">{profile.phone}</div>
                    <div className="text-[12px] text-slate-500 dark:text-zinc-400">Mobile</div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(`@${profile.username}`).catch(() => {});
                    setCopiedHandle(true);
                    setTimeout(() => setCopiedHandle(false), 1500);
                  }}
                  className="w-full px-4 py-3 text-left flex items-center justify-between hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
                >
                  <div>
                    <div className="text-[15px] font-medium text-[#007AFF]">@{profile.username}</div>
                    <div className="text-[12px] text-slate-500 dark:text-zinc-400">Username</div>
                  </div>
                  {copiedHandle ? (
                    <Check className="w-4 h-4 text-[#34C759]" />
                  ) : (
                    <Copy className="w-4 h-4 text-slate-400" />
                  )}
                </button>
                {profile.bio && (
                  <div className="px-4 py-3">
                    <div className="text-[14px] leading-relaxed">{profile.bio}</div>
                    <div className="text-[12px] text-slate-500 dark:text-zinc-400 mt-0.5">Bio</div>
                  </div>
                )}
                {profile.mutual_contacts_count > 0 && (
                  <div className="px-4 py-3">
                    <div className="text-[14px] font-medium">{profile.mutual_contacts_count} mutual contacts</div>
                    <div className="text-[12px] text-slate-500 dark:text-zinc-400">Network</div>
                  </div>
                )}
              </div>

              {/* 3D Collectible Gift Showcase */}
              <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400 flex items-center gap-1.5 uppercase tracking-wider">
                    <Box className="w-3.5 h-3.5 text-[#007AFF]" />
                    <span>Gifts · {profile.gifts?.length || 0}</span>
                  </div>
                  {spotlightGift && onInspectGift && (
                    <button
                      onClick={() => onInspectGift(spotlightGift.id)}
                      className="text-xs text-[#007AFF] font-semibold hover:underline"
                    >
                      Inspect 3D
                    </button>
                  )}
                </div>

                {profile.gifts?.length > 0 ? (
                  <div className="space-y-3">
                    {spotlightGift && (
                      <div className="space-y-1.5">
                        <Gift3DCanvas
                          modelType={spotlightGift.model_type || 'prism'}
                          rarity={spotlightGift.rarity || 'rare'}
                          accentColor={spotlightGift.accent_color || '#8B5CF6'}
                          secondaryColor={spotlightGift.secondary_color || '#22D3EE'}
                          materialFinish={spotlightGift.custom_finish || spotlightGift.material_finish}
                          backdropStyle={spotlightGift.custom_backdrop || spotlightGift.backdrop_style}
                          animationType={spotlightGift.animation_type || 'spin'}
                          upgradeLevel={spotlightGift.upgrade_level || 0}
                          isOpened={spotlightGift.is_opened !== false}
                          size="md"
                          interactive
                          showGlassCase
                        />
                        <div className="flex items-center justify-between px-1 text-[11px] text-slate-500 dark:text-zinc-400">
                          <span className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                            {spotlightGift.is_pinned && <Pin className="w-3 h-3 text-amber-400" />}
                            {spotlightGift.name}
                          </span>
                          <span className="font-mono-nums text-[#007AFF]">
                            {spotlightGift.serial_number || spotlightGift.collection_name}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {profile.gifts.map((g: any, idx: number) => (
                        <div key={g.id} className="space-y-1">
                          <GiftCardVisual
                            name={g.name}
                            modelType={g.model_type || 'prism'}
                            rarity={g.rarity || 'rare'}
                            accentColor={g.accent_color || '#8B5CF6'}
                            secondaryColor={g.secondary_color || '#22D3EE'}
                            materialFinish={g.custom_finish || g.material_finish}
                            backdropStyle={g.custom_backdrop || g.backdrop_style}
                            imageUrl={g.image_url}
                            collectionName={g.collection_name}
                            serialNumber={g.serial_number}
                            upgradeLevel={g.upgrade_level || 0}
                            isResale={Boolean(g.listing_id)}
                            isOpened={g.is_opened !== false}
                            compact
                            onClick={() => {
                              setSpotlightGiftId(g.id);
                              if (onInspectGift && spotlightGift?.id === g.id) {
                                onInspectGift(g.id);
                              }
                            }}
                          />
                          {isSelf && (
                            <div className="flex items-center justify-between gap-1 px-0.5">
                              <button
                                type="button"
                                onClick={() => handleMoveGift(idx, -1)}
                                disabled={idx === 0 || updatingShowcase}
                                className="h-7 flex-1 rounded-lg bg-[#F2F2F7] dark:bg-white/5 disabled:opacity-30 flex items-center justify-center text-slate-400"
                              >
                                <ArrowLeft className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTogglePin(g)}
                                disabled={updatingShowcase}
                                className={`h-7 flex-1 rounded-lg flex items-center justify-center ${
                                  g.is_pinned
                                    ? 'bg-amber-500/20 text-amber-400'
                                    : 'bg-[#F2F2F7] dark:bg-white/5 text-slate-400'
                                }`}
                              >
                                <Pin className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleHideFromShowcase(g)}
                                disabled={updatingShowcase}
                                className="h-7 flex-1 rounded-lg bg-[#F2F2F7] dark:bg-white/5 hover:text-rose-400 text-slate-400 flex items-center justify-center"
                              >
                                <EyeOff className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMoveGift(idx, 1)}
                                disabled={idx === profile.gifts.length - 1 || updatingShowcase}
                                className="h-7 flex-1 rounded-lg bg-[#F2F2F7] dark:bg-white/5 disabled:opacity-30 flex items-center justify-center text-slate-400"
                              >
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-zinc-400 py-3 text-center">
                    No 3D collectibles displayed yet.
                  </p>
                )}
              </div>

              {/* Shared Media */}
              {profile.shared_media?.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-4 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                    Shared Media · {profile.shared_media.length}
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {profile.shared_media.slice(0, 8).map((m: any) => (
                      <div
                        key={m.id}
                        className="aspect-square rounded-xl overflow-hidden bg-slate-200 dark:bg-zinc-800 flex items-center justify-center text-[10px]"
                      >
                        {m.type === 'image' ? (
                          <img src={m.media_url} alt={m.media_name} className="w-full h-full object-cover" />
                        ) : (
                          <span className="px-1 truncate text-slate-500 dark:text-zinc-300">{m.type}</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Mutual Groups */}
              {profile.mutual_groups?.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-4 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" /> Groups in Common · {profile.mutual_groups.length}
                  </div>
                  {profile.mutual_groups.map((grp: any) => (
                    <div key={grp.id} className="flex items-center gap-2.5 text-sm py-1">
                      <Avatar name={grp.title} src={grp.avatar_url} size="xs" />
                      <span className="font-medium">{grp.title}</span>
                      <span className="text-xs text-slate-400">· {grp.member_count} members</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Contact / Moderation Actions */}
              {!isSelf && (
                <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden text-[14px]">
                  <button
                    onClick={toggleContact}
                    className="w-full py-3 px-4 hover:bg-black/[0.03] dark:hover:bg-white/[0.04] flex items-center gap-3 text-[#007AFF]"
                  >
                    {profile.is_contact ? <UserMinus className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                    <span>{profile.is_contact ? 'Remove from Contacts' : 'Add to Contacts'}</span>
                  </button>
                  <button
                    onClick={toggleCloseFriend}
                    className="w-full py-3 px-4 hover:bg-black/[0.03] dark:hover:bg-white/[0.04] flex items-center gap-3"
                  >
                    <Heart
                      className={`w-4 h-4 ${
                        profile.is_close_friend ? 'text-[#34C759] fill-[#34C759]' : 'text-slate-400'
                      }`}
                    />
                    <span>{profile.is_close_friend ? 'Remove from Close Friends' : 'Add to Close Friends'}</span>
                  </button>
                  <button
                    onClick={toggleBlock}
                    className="w-full py-3 px-4 hover:bg-rose-500/10 text-[#FF3B30] flex items-center gap-3"
                  >
                    <ShieldBan className="w-4 h-4" />
                    <span>{profile.is_blocked ? 'Unblock User' : 'Block User'}</span>
                  </button>
                  <button
                    onClick={reportUser}
                    className="w-full py-3 px-4 hover:bg-amber-500/10 text-[#FF9500] flex items-center gap-3"
                  >
                    <Flag className="w-4 h-4" />
                    <span>Report User</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
