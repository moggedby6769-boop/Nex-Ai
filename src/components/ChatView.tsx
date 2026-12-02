import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Phone,
  Video,
  Search,
  MoreVertical,
  Pin,
  Smile,
  Paperclip,
  Mic,
  CircleDot,
  Send,
  X,
  Check,
  CheckCheck,
  Play,
  Pause,
  FileText,
  MapPin,
  BarChart2,
  Gift,
  Reply,
  Forward,
  Copy,
  Edit3,
  Trash2,
  Bookmark,
  Flag,
  Users,
  Clock,
  VolumeX,
  Archive,
  BadgeCheck,
  Sparkles,
  Palette,
  RotateCcw,
  Upload,
  Box,
  AlertCircle,
  Image as ImageIcon,
} from 'lucide-react';
import { apiFetch, uploadFileWithProgress } from '../lib/api';
import { Avatar } from './Avatar';
import { Gift3DCanvas } from './Gift3DCanvas';
import { GiftCardVisual } from './GiftCardVisual';
import { WallpaperEditorModal } from './WallpaperEditorModal';
import { t } from '../i18n/translations';
import type {
  ChatMessage,
  ChatSummary,
  ChatThemeConfig,
  GiftInventoryItem,
  GiftItem,
  SelfUser,
} from '../types';

const QUICK_EMOJIS = ['❤️', '👍', '🔥', '😂', '👏', '😮', '😢', '⚡', '🙏', '🎉'];
const STICKERS = ['🚀', '💜', '🔥', '⚡', '🫶', '✨', '🎯', '🛡️', '👑', '🪷', '😎', '🤝'];

const CHAT_PRESETS: { name: string; config: ChatThemeConfig }[] = [
  {
    name: 'Graphite Violet',
    config: {
      presetName: 'Graphite Violet',
      wallpaperPreset: 'graphite_waves',
      outgoingColor: '#7C3AED',
      incomingColor: '#171B26',
      accentColor: '#A855F7',
      bubbleStyle: 'rounded',
      textSize: 14,
    },
  },
  {
    name: 'Arctic Cyan',
    config: {
      presetName: 'Arctic Cyan',
      wallpaperPreset: 'aurora_mesh',
      outgoingColor: '#0891B2',
      incomingColor: '#132230',
      accentColor: '#22D3EE',
      bubbleStyle: 'glass',
      textSize: 14,
    },
  },
  {
    name: 'Emerald Glass',
    config: {
      presetName: 'Emerald Glass',
      wallpaperPreset: 'emerald_mist',
      outgoingColor: '#059669',
      incomingColor: '#112620',
      accentColor: '#34D399',
      bubbleStyle: 'glass',
      textSize: 14,
    },
  },
  {
    name: 'Rose Quartz',
    config: {
      presetName: 'Rose Quartz',
      wallpaperPreset: 'velvet_dusk',
      outgoingColor: '#E11D48',
      incomingColor: '#261420',
      accentColor: '#FB7185',
      bubbleStyle: 'rounded',
      textSize: 14,
    },
  },
  {
    name: 'Clean Matte',
    config: {
      presetName: 'Clean Matte',
      wallpaperPreset: 'solid',
      outgoingColor: '#4F46E5',
      incomingColor: '#181B24',
      accentColor: '#818CF8',
      bubbleStyle: 'minimal',
      textSize: 14,
    },
  },
];

const WALLPAPER_STYLES: Record<string, React.CSSProperties> = {
  graphite_waves: {
    backgroundImage:
      'linear-gradient(rgba(11,13,18,0.82), rgba(11,13,18,0.88)), url(/src/assets/images/wallpaper_graphite_waves_1796191768317.jpg)',
    backgroundSize: 'cover',
    backgroundPosition: 'center',
  },
  aurora_mesh: {
    backgroundImage:
      'radial-gradient(circle at 18% 20%, rgba(34,211,238,0.22), transparent 45%), radial-gradient(circle at 82% 75%, rgba(139,92,246,0.24), transparent 50%), linear-gradient(160deg, #070B14 0%, #0E1729 100%)',
  },
  emerald_mist: {
    backgroundImage:
      'radial-gradient(circle at 25% 25%, rgba(52,211,153,0.20), transparent 46%), radial-gradient(circle at 80% 80%, rgba(6,182,212,0.16), transparent 50%), linear-gradient(160deg, #07120F 0%, #0C211B 100%)',
  },
  velvet_dusk: {
    backgroundImage:
      'radial-gradient(circle at 20% 25%, rgba(251,113,133,0.22), transparent 45%), radial-gradient(circle at 80% 75%, rgba(168,85,247,0.22), transparent 48%), linear-gradient(160deg, #120810 0%, #241020 100%)',
  },
  solid: {},
};

interface ChatViewProps {
  chat: ChatSummary;
  messages: ChatMessage[];
  allChats: ChatSummary[];
  currentUser: SelfUser;
  typingUserIds: number[];
  onBack: () => void;
  onRefreshChats: () => void;
  onRefreshMessages: (chatId: number, q?: string) => void;
  onRefreshUser?: () => void;
  onSendMessage?: (chatId: number, payload: Record<string, any>) => Promise<any>;
  onRetryMessage?: (chatId: number, clientMsgId: string) => Promise<void>;
  initialCustomizePanel?: 'theme' | 'wallpaper' | 'colors' | 'bubbles' | null;
  onClearCustomizePanel?: () => void;
  onStartCall: (peerId: number, callType: 'audio' | 'video', chatId: number) => void;
  onOpenUserProfile: (userId: number) => void;
  onOpenSendGift: (userId: number) => void;
  onInspectGift?: (inventoryId: number) => void;
  wsSend: (event: string, payload: any) => void;
}

const VoiceMessagePlayer: React.FC<{ url: string; durationSec: number; isOwn: boolean }> = ({
  url,
  durationSec,
  isOwn,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentSec, setCurrentSec] = useState(0);
  const [totalSec, setTotalSec] = useState(durationSec || 0);

  const toggle = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) el.pause();
    else el.play().catch(() => {});
  };

  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  return (
    <div className="flex items-center gap-3 min-w-[210px] py-1">
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
          setCurrentSec(0);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setTotalSec(Math.round(d));
        }}
        onTimeUpdate={(e) => {
          const cur = e.currentTarget.currentTime;
          const dur = e.currentTarget.duration || totalSec || 1;
          setCurrentSec(cur);
          setProgress(Math.min(100, (cur / dur) * 100));
        }}
      />
      <button
        onClick={toggle}
        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
          isOwn ? 'bg-white text-violet-700' : 'bg-violet-600 text-white'
        }`}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
      >
        {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>
      <div className="flex-1 space-y-1.5">
        <div
          className="h-1.5 rounded-full bg-black/20 dark:bg-white/15 overflow-hidden cursor-pointer"
          onClick={(e) => {
            const el = audioRef.current;
            if (!el || !Number.isFinite(el.duration)) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            el.currentTime = ratio * el.duration;
          }}
        >
          <div className={`h-full rounded-full ${isOwn ? 'bg-white' : 'bg-cyan-400'}`} style={{ width: `${progress}%` }} />
        </div>
        <div className="flex justify-between text-[11px] font-mono-nums opacity-80">
          <span>{fmt(playing ? currentSec : totalSec)}</span>
          <span>Voice</span>
        </div>
      </div>
    </div>
  );
};

export const ChatView: React.FC<ChatViewProps> = ({
  chat,
  messages,
  allChats,
  currentUser,
  typingUserIds,
  onBack,
  onRefreshChats,
  onRefreshMessages,
  onRefreshUser,
  onSendMessage,
  onRetryMessage,
  initialCustomizePanel,
  onClearCustomizePanel,
  onStartCall,
  onOpenUserProfile,
  onOpenSendGift,
  onInspectGift,
  wsSend,
}) => {
  const [text, setText] = useState(chat.draft_text || '');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [forwardingMsg, setForwardingMsg] = useState<ChatMessage | null>(null);
  const [activeMsgMenu, setActiveMsgMenu] = useState<ChatMessage | null>(null);

  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showChatMenu, setShowChatMenu] = useState(false);
  const [showGroupDetails, setShowGroupDetails] = useState(false);
  const [groupDetails, setGroupDetails] = useState<{ chat: any; members: any[]; media: any[] } | null>(null);

  // Customization & Wallpaper Editor
  const [showCustomizeDrawer, setShowCustomizeDrawer] = useState(false);
  const [showWallpaperEditor, setShowWallpaperEditor] = useState(false);
  const [draftTheme, setDraftTheme] = useState<ChatThemeConfig>(chat.chat_theme || {});
  const [savingTheme, setSavingTheme] = useState(false);
  const [parallaxOffset, setParallaxOffset] = useState({ x: 0, y: 0 });

  // In-Chat Gift Selector Drawer
  const [showGiftDrawer, setShowGiftDrawer] = useState(false);
  const [giftTab, setGiftTab] = useState<'catalog' | 'inventory'>('catalog');
  const [catalogGifts, setCatalogGifts] = useState<GiftItem[]>([]);
  const [giftCollections, setGiftCollections] = useState<{ name: string; count: number }[]>([]);
  const [giftSearch, setGiftSearch] = useState('');
  const [giftCollection, setGiftCollection] = useState('all');
  const [giftPage, setGiftPage] = useState(1);
  const [giftTotal, setGiftTotal] = useState(0);
  const [giftTotalPages, setGiftTotalPages] = useState(1);
  const [loadingMoreGifts, setLoadingMoreGifts] = useState(false);
  const [myInventory, setMyInventory] = useState<GiftInventoryItem[]>([]);
  const [walletStars, setWalletStars] = useState(currentUser.stars_balance);
  const [giftsEnabled, setGiftsEnabled] = useState(true);
  const [selectedCatalogGift, setSelectedCatalogGift] = useState<GiftItem | null>(null);
  const [selectedInvGift, setSelectedInvGift] = useState<GiftInventoryItem | null>(null);
  const [giftNote, setGiftNote] = useState('');
  const [giftAnon, setGiftAnon] = useState(false);
  const [sendingGift, setSendingGift] = useState(false);

  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showPollModal, setShowPollModal] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [scheduleDate, setScheduleDate] = useState('');

  // Upload & recording
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [recordingMode, setRecordingMode] = useState<'none' | 'voice' | 'video_note'>('none');
  const [recordSec, setRecordSec] = useState(0);
  const [recordedVideoPreview, setRecordedVideoPreview] = useState<{ blob: Blob; url: string; duration: number } | null>(null);
  const [actionError, setActionError] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<BlobPart[]>([]);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setText(chat.draft_text || '');
    setReplyTo(null);
    setEditingMsg(null);
    setShowSearch(false);
    setSearchQuery('');
    setDraftTheme(chat.chat_theme || {});
    apiFetch(`/api/chats/${chat.id}/read`, { method: 'POST', body: JSON.stringify({}) }).catch(() => {});
  }, [chat.id]);

  useEffect(() => {
    setDraftTheme(chat.chat_theme || {});
  }, [chat.chat_theme]);

  useEffect(() => {
    if (!initialCustomizePanel) return;
    if (initialCustomizePanel === 'wallpaper') {
      setShowWallpaperEditor(true);
    } else {
      setShowCustomizeDrawer(true);
    }
    onClearCustomizePanel?.();
  }, [initialCustomizePanel, onClearCustomizePanel]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: currentUser.animations_enabled !== false ? 'smooth' : 'auto' });
  }, [messages.length, chat.id]);

  // Save draft lazily
  useEffect(() => {
    const timer = setTimeout(() => {
      if (text !== (chat.draft_text || '')) {
        apiFetch(`/api/chats/${chat.id}/preferences`, {
          method: 'PATCH',
          body: JSON.stringify({ draft_text: text }),
        }).catch(() => {});
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [text, chat.id]);

  const loadGiftCatalogPage = async (opts?: { page?: number; search?: string; collection?: string; append?: boolean }) => {
    const targetPage = opts?.page ?? 1;
    const q = opts?.search ?? giftSearch;
    const col = opts?.collection ?? giftCollection;
    const qs = new URLSearchParams({
      page: String(targetPage),
      limit: '24',
      search: q,
      collection: col,
      sort: 'featured',
    });
    const cat = await apiFetch(`/api/gifts/catalog?${qs.toString()}`);
    setGiftCollections(cat.collections || []);
    setGiftPage(cat.page || targetPage);
    setGiftTotal(cat.total || 0);
    setGiftTotalPages(cat.totalPages || 1);
    setCatalogGifts((prev) => (opts?.append ? [...prev, ...(cat.gifts || [])] : cat.gifts || []));
    if (!opts?.append && cat.gifts?.length > 0) {
      setSelectedCatalogGift((prev) => (prev && cat.gifts.some((g: GiftItem) => g.id === prev.id) ? prev : cat.gifts[0]));
    }
  };

  const openGiftSelector = async () => {
    setShowChatMenu(false);
    setShowAttachMenu(false);
    setShowEmojiPicker(false);
    setShowGiftDrawer(true);
    try {
      const [storeData] = await Promise.all([
        apiFetch('/api/store'),
        loadGiftCatalogPage({ page: 1, search: giftSearch, collection: giftCollection, append: false }),
      ]);
      setMyInventory(storeData.inventory || []);
      setWalletStars(storeData.wallet?.balance ?? currentUser.stars_balance);
      setGiftsEnabled(storeData.giftsEnabled !== false);
      if (storeData.inventory?.length > 0 && !selectedInvGift) {
        setSelectedInvGift(storeData.inventory[0]);
      }
    } catch (err: any) {
      setActionError(err.message || 'Could not load collectible gifts.');
    }
  };

  useEffect(() => {
    if (!showGiftDrawer || giftTab !== 'catalog') return;
    const timer = window.setTimeout(() => {
      loadGiftCatalogPage({ page: 1, search: giftSearch, collection: giftCollection, append: false }).catch(() => {});
    }, 220);
    return () => window.clearTimeout(timer);
  }, [giftSearch, giftCollection, showGiftDrawer, giftTab]);

  const handleSendInChatGift = async () => {
    if (!chat.peer) return;
    setSendingGift(true);
    setActionError('');
    try {
      if (giftTab === 'catalog' && selectedCatalogGift) {
        await apiFetch('/api/gifts/purchase', {
          method: 'POST',
          body: JSON.stringify({
            giftId: selectedCatalogGift.id,
            recipientId: chat.peer.id,
            chatId: chat.id,
            message: giftNote,
            isAnonymous: giftAnon,
            idempotencyKey: crypto.randomUUID(),
          }),
        });
      } else if (giftTab === 'inventory' && selectedInvGift) {
        await apiFetch('/api/gifts/send', {
          method: 'POST',
          body: JSON.stringify({
            inventoryId: selectedInvGift.id,
            recipientId: chat.peer.id,
            message: giftNote,
            isAnonymous: giftAnon,
          }),
        });
      }
      setGiftNote('');
      setShowGiftDrawer(false);
      onRefreshMessages(chat.id, searchQuery);
      onRefreshChats();
      onRefreshUser?.();
    } catch (err: any) {
      setActionError(err.message || 'Could not send gift');
    } finally {
      setSendingGift(false);
    }
  };

  const handleSaveTheme = async (reset = false) => {
    setSavingTheme(true);
    try {
      await apiFetch(`/api/chats/${chat.id}/customization`, {
        method: 'PATCH',
        body: JSON.stringify(reset ? { reset: true } : draftTheme),
      });
      if (reset) setDraftTheme({});
      onRefreshChats();
      setShowCustomizeDrawer(false);
    } catch (err: any) {
      setActionError(err.message || 'Could not save chat customization');
    } finally {
      setSavingTheme(false);
    }
  };

  const handleUploadCustomWallpaper = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const up = await uploadFileWithProgress('/api/upload', file, file.name);
      setDraftTheme((prev) => ({ ...prev, customWallpaperUrl: up.url, wallpaperPreset: 'custom' }));
    } catch (err: any) {
      setActionError(err.message);
    }
  };

  const handleTypingChange = (val: string) => {
    setText(val);
    wsSend('typing', { chatId: chat.id, isTyping: val.trim().length > 0 });
  };

  const handleSendText = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    setActionError('');

    if (editingMsg) {
      const targetEditId = editingMsg.id;
      setEditingMsg(null);
      setText('');
      try {
        await apiFetch(`/api/messages/${targetEditId}`, {
          method: 'PATCH',
          body: JSON.stringify({ content: trimmed }),
        });
        wsSend('typing', { chatId: chat.id, isTyping: false });
        onRefreshMessages(chat.id, searchQuery);
        onRefreshChats();
      } catch (err: any) {
        setActionError(err.message);
      }
      return;
    }

    const replySnapshot = replyTo;
    const sched = scheduleDate;
    setText('');
    setReplyTo(null);
    setScheduleDate('');
    wsSend('typing', { chatId: chat.id, isTyping: false });

    try {
      if (onSendMessage && !sched) {
        await onSendMessage(chat.id, {
          type: 'text',
          content: trimmed,
          reply_to_id: replySnapshot?.id || null,
          _replyPreview: replySnapshot
            ? {
                id: replySnapshot.id,
                content: replySnapshot.content,
                type: replySnapshot.type,
                sender_name: replySnapshot.sender_name,
              }
            : null,
        });
      } else {
        await apiFetch(`/api/chats/${chat.id}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            type: 'text',
            content: trimmed,
            reply_to_id: replySnapshot?.id || null,
            scheduled_for: sched || null,
          }),
        });
        onRefreshMessages(chat.id, searchQuery);
        onRefreshChats();
      }
    } catch (err: any) {
      setActionError(err.message || 'Message queued — tap retry when online.');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, explicitType?: 'image' | 'video' | 'document' | 'audio') => {
    const file = e.target.files?.[0];
    if (!file) return;
    setShowAttachMenu(false);
    setActionError('');
    setUploadPct(0);

    try {
      const uploaded = await uploadFileWithProgress('/api/upload', file, file.name, (p) => setUploadPct(p));
      let msgType: string = explicitType || 'document';
      if (!explicitType) {
        if (file.type.startsWith('image/')) msgType = 'image';
        else if (file.type.startsWith('video/')) msgType = 'video';
        else if (file.type.startsWith('audio/')) msgType = 'audio';
      }
      const payload = {
        type: msgType,
        content: '',
        media_url: uploaded.url,
        media_name: uploaded.name,
        media_mime: uploaded.mime,
        media_size: uploaded.size,
        reply_to_id: replyTo?.id || null,
      };
      setReplyTo(null);
      if (onSendMessage) {
        await onSendMessage(chat.id, payload);
      } else {
        await apiFetch(`/api/chats/${chat.id}/messages`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onRefreshMessages(chat.id);
        onRefreshChats();
      }
    } catch (err: any) {
      setActionError(err.message);
    } finally {
      setUploadPct(null);
      e.target.value = '';
    }
  };

  const handleSendSticker = async (emoji: string) => {
    setShowEmojiPicker(false);
    try {
      if (onSendMessage) {
        await onSendMessage(chat.id, { type: 'sticker', content: emoji });
      } else {
        await apiFetch(`/api/chats/${chat.id}/messages`, {
          method: 'POST',
          body: JSON.stringify({ type: 'sticker', content: emoji }),
        });
        onRefreshMessages(chat.id);
        onRefreshChats();
      }
    } catch (err: any) {
      setActionError(err.message);
    }
  };

  const handleSendLocation = () => {
    setShowAttachMenu(false);
    if (!navigator.geolocation) {
      setActionError('Geolocation is not supported on this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const payload = {
          type: 'location',
          content: `Location (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`,
          metadata: { lat: pos.coords.latitude, lng: pos.coords.longitude },
        };
        if (onSendMessage) {
          await onSendMessage(chat.id, payload);
        } else {
          await apiFetch(`/api/chats/${chat.id}/messages`, {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          onRefreshMessages(chat.id);
          onRefreshChats();
        }
      },
      () => setActionError('Location permission denied.')
    );
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!pollQuestion.trim() || cleanOpts.length < 2) {
      setActionError('Poll requires a question and at least 2 options.');
      return;
    }
    const payload = {
      type: 'poll',
      content: pollQuestion.trim(),
      metadata: { question: pollQuestion.trim(), options: cleanOpts },
    };
    setShowPollModal(false);
    setPollQuestion('');
    setPollOptions(['', '']);
    await apiFetch(`/api/chats/${chat.id}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    onRefreshMessages(chat.id);
    onRefreshChats();
  };

  // Voice or Video Note Recording
  const startRecording = async (mode: 'voice' | 'video_note') => {
    setActionError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: mode === 'video_note' ? { width: 360, height: 360, facingMode: 'user' } : false,
      });
      recordStreamRef.current = stream;
      if (mode === 'video_note' && videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream;
      }
      const mimeType =
        mode === 'video_note'
          ? MediaRecorder.isTypeSupported('video/webm')
            ? 'video/webm'
            : 'video/mp4'
          : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : 'audio/ogg';
      const mr = new MediaRecorder(stream, { mimeType });
      recordChunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      mr.start(200);
      mediaRecorderRef.current = mr;
      setRecordingMode(mode);
      setRecordSec(0);
      recordTimerRef.current = window.setInterval(() => setRecordSec((s) => s + 1), 1000);
    } catch {
      setActionError(mode === 'video_note' ? 'Camera/Microphone access denied.' : 'Microphone access denied.');
    }
  };

  const stopRecording = (sendImmediately: boolean) => {
    const mr = mediaRecorderRef.current;
    const mode = recordingMode;
    const duration = recordSec;
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);

    if (!mr) {
      setRecordingMode('none');
      return;
    }

    mr.onstop = async () => {
      recordStreamRef.current?.getTracks().forEach((t) => t.stop());
      recordStreamRef.current = null;

      if (!sendImmediately) {
        setRecordingMode('none');
        return;
      }

      const blob = new Blob(recordChunksRef.current, { type: mr.mimeType || (mode === 'video_note' ? 'video/webm' : 'audio/webm') });
      if (mode === 'video_note') {
        const previewUrl = URL.createObjectURL(blob);
        setRecordedVideoPreview({ blob, url: previewUrl, duration });
        setRecordingMode('none');
      } else {
        setRecordingMode('none');
        setUploadPct(0);
        try {
          const uploaded = await uploadFileWithProgress('/api/upload', blob, `voice-${Date.now()}.webm`, (p) => setUploadPct(p));
          await apiFetch(`/api/chats/${chat.id}/messages`, {
            method: 'POST',
            body: JSON.stringify({
              type: 'voice',
              content: '',
              media_url: uploaded.url,
              media_name: uploaded.name,
              media_mime: uploaded.mime,
              media_size: uploaded.size,
              media_duration: Math.max(1, duration),
            }),
          });
          onRefreshMessages(chat.id);
          onRefreshChats();
        } catch (err: any) {
          setActionError(err.message);
        } finally {
          setUploadPct(null);
        }
      }
    };

    mr.stop();
  };

  const sendRecordedVideoNote = async () => {
    if (!recordedVideoPreview) return;
    setUploadPct(0);
    try {
      const uploaded = await uploadFileWithProgress(
        '/api/upload',
        recordedVideoPreview.blob,
        `video-note-${Date.now()}.webm`,
        (p) => setUploadPct(p)
      );
      await apiFetch(`/api/chats/${chat.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          type: 'video_note',
          content: '',
          media_url: uploaded.url,
          media_name: uploaded.name,
          media_mime: uploaded.mime,
          media_size: uploaded.size,
          media_duration: Math.max(1, recordedVideoPreview.duration),
        }),
      });
      URL.revokeObjectURL(recordedVideoPreview.url);
      setRecordedVideoPreview(null);
      onRefreshMessages(chat.id);
      onRefreshChats();
    } catch (err: any) {
      setActionError(err.message);
    } finally {
      setUploadPct(null);
    }
  };

  const handleReact = async (msgId: number, emoji: string) => {
    setActiveMsgMenu(null);
    await apiFetch(`/api/messages/${msgId}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
    onRefreshMessages(chat.id, searchQuery);
  };

  const handleDeleteMsg = async (msgId: number, scope: 'me' | 'everyone') => {
    setActiveMsgMenu(null);
    await apiFetch(`/api/messages/${msgId}?scope=${scope}`, { method: 'DELETE' });
    onRefreshMessages(chat.id, searchQuery);
    onRefreshChats();
  };

  const handleForwardToChat = async (targetChatId: number) => {
    if (!forwardingMsg) return;
    await apiFetch(`/api/chats/${targetChatId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        type: forwardingMsg.type === 'gift' || forwardingMsg.type === 'poll' ? 'text' : forwardingMsg.type,
        content: forwardingMsg.content,
        media_url: forwardingMsg.media_url,
        media_name: forwardingMsg.media_name,
        media_mime: forwardingMsg.media_mime,
        media_size: forwardingMsg.media_size,
        forwarded_from_id: forwardingMsg.id,
        forwarded_from_name: forwardingMsg.sender_name,
      }),
    });
    setForwardingMsg(null);
    onRefreshChats();
  };

  const handleSaveToSaved = async (msg: ChatMessage) => {
    setActiveMsgMenu(null);
    const saved = await apiFetch('/api/chats/saved');
    if (saved?.chat?.id) {
      await apiFetch(`/api/chats/${saved.chat.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          type: msg.type === 'gift' || msg.type === 'poll' ? 'text' : msg.type,
          content: msg.content,
          media_url: msg.media_url,
          media_name: msg.media_name,
          forwarded_from_id: msg.id,
          forwarded_from_name: msg.sender_name,
        }),
      });
      onRefreshChats();
    }
  };

  const openGroupDetails = async () => {
    setShowChatMenu(false);
    const d = await apiFetch(`/api/chats/${chat.id}/details`);
    setGroupDetails(d);
    setShowGroupDetails(true);
  };

  const activeTheme = showCustomizeDrawer ? draftTheme : chat.chat_theme || {};

  const computeWallpaperStyle = (theme: ChatThemeConfig): React.CSSProperties => {
    const blurPx = theme.wallpaperBlur ?? 0;
    const brightPct = theme.wallpaperBrightness ?? 100;
    const baseFilter = blurPx > 0 || brightPct !== 100 ? `blur(${blurPx}px) brightness(${brightPct}%)` : undefined;
    if (theme.customWallpaperUrl) {
      return {
        backgroundImage: `url(${theme.customWallpaperUrl})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        filter: baseFilter,
      };
    }
    const preset = theme.wallpaperPreset || (currentUser.theme_mode === 'dark' ? currentUser.chat_wallpaper : 'solid');
    if (preset && WALLPAPER_STYLES[preset]) {
      return { ...WALLPAPER_STYLES[preset], filter: baseFilter };
    }
    return { filter: baseFilter };
  };

  const wallpaperStyle = useMemo(
    () => computeWallpaperStyle(activeTheme),
    [activeTheme, currentUser.chat_wallpaper, currentUser.theme_mode]
  );

  const resolvedBubbleStyle = activeTheme.bubbleStyle || (currentUser.bubble_style as any) || 'rounded';
  const bubbleRadius =
    resolvedBubbleStyle === 'sharp'
      ? 'rounded-lg'
      : resolvedBubbleStyle === 'minimal'
      ? 'rounded-xl'
      : resolvedBubbleStyle === 'glass'
      ? 'rounded-2xl backdrop-blur-md border border-white/20 shadow-lg'
      : 'rounded-2xl';
  const textSizePx = activeTheme.textSize || 14;

  const statusText = useMemo(() => {
    if (typingUserIds.length > 0) return t(currentUser.language, 'typing');
    if (chat.type === 'saved') return 'Personal Cloud Storage';
    if (chat.type === 'group') return `${chat.member_count} members`;
    if (chat.type === 'channel') return `${chat.member_count} subscribers`;
    if (chat.peer?.online) return t(currentUser.language, 'online');
    if (chat.peer?.last_seen_at) {
      return `last seen ${new Date(chat.peer.last_seen_at + 'Z').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    }
    return t(currentUser.language, 'offline');
  }, [typingUserIds.length, chat]);

  return (
    <div
      className="flex-1 flex flex-col h-full min-h-0 bg-[#E5E5EA] dark:bg-[#000000] relative overflow-hidden"
      onPointerMove={(e) => {
        if (!activeTheme.wallpaperParallax) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 14;
        const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 14;
        setParallaxOffset({ x: -nx, y: -ny });
      }}
    >
      {/* Dynamic Wallpaper Layer with Blur / Brightness / Parallax */}
      <div
        className="pointer-events-none absolute -inset-4 z-0 transition-transform duration-200 ease-out"
        style={{
          ...wallpaperStyle,
          transform: activeTheme.wallpaperParallax
            ? `translate3d(${parallaxOffset.x}px, ${parallaxOffset.y}px, 0) scale(1.04)`
            : undefined,
        }}
      />

      {/* Telegram iOS Frosted Header */}
      <header className="relative h-14 px-3 sm:px-4 bg-white/85 dark:bg-[#1C1C1E]/85 backdrop-blur-xl border-b border-black/10 dark:border-white/10 flex items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={onBack}
            className="md:hidden min-h-[44px] min-w-[44px] -ml-1 rounded-xl flex items-center justify-center hover:bg-slate-200/50 dark:hover:bg-white/10"
            aria-label="Back to chats"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            onClick={() => {
              if (chat.type === 'private' && chat.peer) onOpenUserProfile(chat.peer.id);
              else if (chat.type === 'group' || chat.type === 'channel') openGroupDetails();
            }}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            <Avatar
              name={chat.title}
              src={chat.avatar_url}
              size="sm"
              online={chat.peer?.online}
              decoration={chat.peer?.avatar_decoration}
              isSaved={chat.type === 'saved'}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <span className="font-display font-semibold text-sm truncate">{chat.title}</span>
                {chat.peer?.is_verified && <BadgeCheck className="w-4 h-4 text-cyan-400 shrink-0" />}
                {chat.peer?.is_premium && <Sparkles className="w-3.5 h-3.5 text-violet-400 shrink-0" />}
              </div>
              <div
                className={`text-[11px] truncate ${
                  typingUserIds.length > 0 || chat.peer?.online ? 'text-cyan-500 dark:text-cyan-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {statusText}
              </div>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {chat.type === 'private' && chat.peer && (
            <>
              <button
                onClick={openGiftSelector}
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-pink-500/15 text-pink-500 dark:text-pink-400"
                title={t(currentUser.language, 'sendGift')}
              >
                <Gift className="w-4 h-4" />
              </button>
              <button
                onClick={() => onStartCall(chat.peer!.id, 'audio', chat.id)}
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-slate-200/50 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300"
                title="Voice Call"
              >
                <Phone className="w-4 h-4" />
              </button>
              <button
                onClick={() => onStartCall(chat.peer!.id, 'video', chat.id)}
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-slate-200/50 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300"
                title="Video Call"
              >
                <Video className="w-4 h-4" />
              </button>
            </>
          )}
          <button
            onClick={() => setShowCustomizeDrawer(true)}
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-violet-500/15 text-violet-500 dark:text-violet-400"
            title={t(currentUser.language, 'customizeChat')}
          >
            <Palette className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setShowSearch(!showSearch);
              if (showSearch) {
                setSearchQuery('');
                onRefreshMessages(chat.id);
              }
            }}
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-slate-200/50 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300"
            title="Search conversation"
          >
            <Search className="w-4 h-4" />
          </button>
          <div className="relative">
            <button
              onClick={() => setShowChatMenu(!showChatMenu)}
              className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-slate-200/50 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300"
              aria-label="Chat options"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            {showChatMenu && (
              <div className="absolute right-0 mt-1 w-56 rounded-2xl nex-glass-floating py-1.5 z-40 text-xs">
                <button
                  onClick={() => {
                    setShowChatMenu(false);
                    setShowCustomizeDrawer(true);
                  }}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-slate-200/50 dark:hover:bg-white/5 flex items-center gap-2.5"
                >
                  <Palette className="w-4 h-4 text-violet-400" /> {t(currentUser.language, 'customizeChat')}
                </button>
                {(chat.type === 'group' || chat.type === 'channel') && (
                  <button
                    onClick={openGroupDetails}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-slate-200/50 dark:hover:bg-white/5 flex items-center gap-2.5"
                  >
                    <Users className="w-4 h-4" /> Info & Members
                  </button>
                )}
                {chat.type === 'private' && chat.peer && (
                  <button
                    onClick={openGiftSelector}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-slate-200/50 dark:hover:bg-white/5 flex items-center gap-2.5"
                  >
                    <Gift className="w-4 h-4 text-pink-400" /> Send 3D Gift
                  </button>
                )}
                <button
                  onClick={async () => {
                    setShowChatMenu(false);
                    await apiFetch(`/api/chats/${chat.id}/preferences`, {
                      method: 'PATCH',
                      body: JSON.stringify({ is_pinned: !chat.is_pinned }),
                    });
                    onRefreshChats();
                  }}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-slate-200/50 dark:hover:bg-white/5 flex items-center gap-2.5"
                >
                  <Pin className="w-4 h-4" /> {chat.is_pinned ? 'Unpin Chat' : 'Pin Chat'}
                </button>
                <button
                  onClick={async () => {
                    setShowChatMenu(false);
                    await apiFetch(`/api/chats/${chat.id}/preferences`, {
                      method: 'PATCH',
                      body: JSON.stringify({ is_muted: !chat.is_muted }),
                    });
                    onRefreshChats();
                  }}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-slate-200/50 dark:hover:bg-white/5 flex items-center gap-2.5"
                >
                  <VolumeX className="w-4 h-4" /> {chat.is_muted ? 'Unmute Notifications' : 'Mute Notifications'}
                </button>
                <button
                  onClick={async () => {
                    setShowChatMenu(false);
                    await apiFetch(`/api/chats/${chat.id}/preferences`, {
                      method: 'PATCH',
                      body: JSON.stringify({ is_archived: !chat.is_archived }),
                    });
                    onRefreshChats();
                  }}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-slate-200/50 dark:hover:bg-white/5 flex items-center gap-2.5"
                >
                  <Archive className="w-4 h-4" /> {chat.is_archived ? 'Unarchive Chat' : 'Archive Chat'}
                </button>
                {chat.type !== 'saved' && (
                  <button
                    onClick={async () => {
                      setShowChatMenu(false);
                      await apiFetch(`/api/chats/${chat.id}`, { method: 'DELETE' });
                      onRefreshChats();
                      onBack();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-rose-500 hover:bg-rose-500/10 flex items-center gap-2.5"
                  >
                    <Trash2 className="w-4 h-4" /> Delete / Leave
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Search bar */}
      {showSearch && (
        <div className="px-4 py-2 nex-glass border-b border-slate-200 dark:border-white/10 flex items-center gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              onRefreshMessages(chat.id, e.target.value);
            }}
            placeholder="Search messages in this chat..."
            className="flex-1 h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#0B0D12] text-xs focus:outline-none"
            autoFocus
          />
          <button
            onClick={() => {
              setShowSearch(false);
              setSearchQuery('');
              onRefreshMessages(chat.id);
            }}
            className="text-xs text-slate-400 hover:text-white px-2"
          >
            Close
          </button>
        </div>
      )}

      {/* Pinned Message Banner */}
      {chat.pinned_message && (
        <div className="px-4 py-2 nex-glass border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Pin className="w-3.5 h-3.5 text-violet-400 shrink-0" />
            <span className="font-semibold text-violet-400 shrink-0">Pinned:</span>
            <span className="truncate text-slate-600 dark:text-slate-300">
              {chat.pinned_message.content || `[${chat.pinned_message.type}]`}
            </span>
          </div>
          <button
            onClick={async () => {
              await apiFetch(`/api/messages/${chat.pinned_message!.id}/pin`, { method: 'POST' });
              onRefreshChats();
              onRefreshMessages(chat.id);
            }}
            className="text-slate-400 hover:text-white shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Message List */}
      <div className="relative z-10 flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-2.5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-12">
            <div className="w-14 h-14 rounded-2xl bg-violet-500/15 text-violet-400 flex items-center justify-center mb-3 backdrop-blur-md">
              <Sparkles className="w-6 h-6" />
            </div>
            <p className="font-display font-semibold text-sm">No messages yet</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Start the conversation with text, voice, media, or a 3D collectible gift.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.type === 'system') {
              return (
                <div key={msg.id} className="flex justify-center my-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-300 px-3 py-1 rounded-lg bg-black/10 dark:bg-white/10 backdrop-blur-md">
                    {msg.content}
                  </span>
                </div>
              );
            }

            const isOwn = msg.sender_id === currentUser.id;
            const urlMatch = msg.content?.match(/https?:\/\/[^\s]+/);

            const bubbleInlineStyle: React.CSSProperties =
              msg.type === 'sticker' || msg.type === 'gift'
                ? {}
                : isOwn
                ? {
                    backgroundColor: activeTheme.outgoingColor
                      ? resolvedBubbleStyle === 'glass'
                        ? `${activeTheme.outgoingColor}CC`
                        : activeTheme.outgoingColor
                      : undefined,
                  }
                : {
                    backgroundColor: activeTheme.incomingColor
                      ? resolvedBubbleStyle === 'glass'
                        ? `${activeTheme.incomingColor}C8`
                        : activeTheme.incomingColor
                      : undefined,
                  };

            return (
              <div
                key={msg.id}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setActiveMsgMenu(msg);
                }}
                onTouchStart={() => {
                  longPressTimerRef.current = window.setTimeout(() => setActiveMsgMenu(msg), 480);
                }}
                onTouchEnd={() => {
                  if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                }}
                className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'} group ${
                  currentUser.animations_enabled !== false ? 'nex-msg-animate' : ''
                }`}
              >
                <div className={`flex items-end gap-2 max-w-[85%] sm:max-w-[70%] ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}>
                  {!isOwn && chat.type === 'group' && (
                    <button onClick={() => onOpenUserProfile(msg.sender_id)} className="shrink-0 mb-1">
                      <Avatar name={msg.sender_name} src={msg.sender_avatar} size="xs" />
                    </button>
                  )}

                  <div
                    style={bubbleInlineStyle}
                    className={`relative px-3.5 py-2 ${bubbleRadius} ${
                      msg.type === 'sticker'
                        ? 'bg-transparent px-1 py-0'
                        : msg.type === 'gift'
                        ? 'tg-surface text-slate-900 dark:text-white p-3 w-64 shadow-md'
                        : isOwn
                        ? 'bg-[var(--nex-accent)] text-white shadow-sm'
                        : 'bg-white dark:bg-[#1C1C1E] text-slate-900 dark:text-white border border-black/5 dark:border-white/10 shadow-sm'
                    }`}
                  >
                    {!isOwn && (chat.type === 'group' || chat.type === 'channel') && msg.type !== 'sticker' && (
                      <div className="text-[11px] font-semibold text-cyan-500 dark:text-cyan-400 mb-0.5">
                        {msg.sender_name}
                      </div>
                    )}

                    {msg.forwarded_from_name && (
                      <div className="text-[11px] opacity-75 italic mb-1">Forwarded from {msg.forwarded_from_name}</div>
                    )}

                    {msg.metadata?.storyReply && (
                      <div className="mb-1.5 px-2.5 py-1 rounded-lg bg-black/15 text-[11px] opacity-90">
                        Replied to story: {msg.metadata.storyReply.caption || 'Story'}
                      </div>
                    )}

                    {msg.reply_preview && (
                      <div className="mb-1.5 px-2.5 py-1 rounded-lg bg-black/15 text-[11px]">
                        <div className="font-semibold">{msg.reply_preview.sender_name}</div>
                        <div className="truncate opacity-80">{msg.reply_preview.content || `[${msg.reply_preview.type}]`}</div>
                      </div>
                    )}

                    {msg.deleted_for_all ? (
                      <p className="text-xs italic opacity-70">This message was deleted</p>
                    ) : msg.type === 'sticker' ? (
                      <div className="text-5xl leading-none select-none">{msg.content}</div>
                    ) : msg.type === 'gift' ? (
                      <div className="space-y-2.5">
                        <GiftCardVisual
                          name={msg.metadata?.giftName || '3D Collectible'}
                          modelType={msg.metadata?.modelType || 'prism'}
                          rarity={msg.metadata?.rarity || 'rare'}
                          accentColor={msg.metadata?.accentColor || '#8B5CF6'}
                          secondaryColor={msg.metadata?.secondaryColor || '#22D3EE'}
                          materialFinish={msg.metadata?.materialFinish}
                          backdropStyle={msg.metadata?.backdropStyle}
                          imageUrl={msg.metadata?.imageUrl}
                          collectionName={msg.metadata?.collectionName}
                          serialNumber={msg.metadata?.serialNumber}
                          priceStars={msg.metadata?.priceStars}
                          upgradeLevel={msg.metadata?.upgradeLevel || 0}
                          isOpened={msg.metadata?.isOpened !== false}
                          compact
                          onClick={() => {
                            if (msg.metadata?.inventoryId && onInspectGift) {
                              onInspectGift(msg.metadata.inventoryId);
                            }
                          }}
                        />
                        {msg.content && <p className="text-xs leading-relaxed opacity-90 px-0.5">{msg.content}</p>}
                        {msg.metadata?.inventoryId && onInspectGift && (
                          <button
                            onClick={() => onInspectGift(msg.metadata.inventoryId)}
                            className="w-full min-h-[38px] rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow"
                          >
                            <Box className="w-3.5 h-3.5" />
                            <span>
                              {msg.metadata?.ownerId === currentUser.id && msg.metadata?.isOpened === false
                                ? t(currentUser.language, 'openGift')
                                : t(currentUser.language, 'inspect3d')}
                            </span>
                          </button>
                        )}
                      </div>
                    ) : msg.type === 'image' ? (
                      <div className="space-y-1.5">
                        <img src={msg.media_url} alt={msg.media_name || 'Photo'} className="max-h-72 rounded-xl object-cover" />
                        {msg.content && (
                          <p style={{ fontSize: `${textSizePx}px` }} className="whitespace-pre-wrap">
                            {msg.content}
                          </p>
                        )}
                      </div>
                    ) : msg.type === 'video' ? (
                      <div className="space-y-1.5">
                        <video src={msg.media_url} controls playsInline className="max-h-72 rounded-xl bg-black" />
                        {msg.content && (
                          <p style={{ fontSize: `${textSizePx}px` }} className="whitespace-pre-wrap">
                            {msg.content}
                          </p>
                        )}
                      </div>
                    ) : msg.type === 'video_note' ? (
                      <div className="flex flex-col items-center gap-1">
                        <video
                          src={msg.media_url}
                          controls
                          playsInline
                          className="w-44 h-44 rounded-full object-cover border-2 border-white/20 bg-black"
                        />
                        <span className="text-[10px] font-mono-nums opacity-75">{msg.media_duration}s video note</span>
                      </div>
                    ) : msg.type === 'voice' || msg.type === 'audio' ? (
                      <VoiceMessagePlayer url={msg.media_url} durationSec={msg.media_duration} isOwn={isOwn} />
                    ) : msg.type === 'document' ? (
                      <a
                        href={msg.media_url}
                        download={msg.media_name || 'file'}
                        className="flex items-center gap-2.5 py-1 hover:underline"
                      >
                        <div className="w-9 h-9 rounded-xl bg-black/15 flex items-center justify-center shrink-0">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate max-w-[180px]">{msg.media_name || 'Document'}</div>
                          <div className="text-[10px] opacity-75 font-mono-nums">
                            {Math.max(1, Math.round((msg.media_size || 0) / 1024))} KB
                          </div>
                        </div>
                      </a>
                    ) : msg.type === 'location' ? (
                      <div className="flex items-center gap-2 text-xs">
                        <MapPin className="w-4 h-4 text-cyan-300 shrink-0" />
                        <span>{msg.content}</span>
                      </div>
                    ) : msg.type === 'poll' && msg.poll ? (
                      <div className="w-60 space-y-2 py-0.5">
                        <div className="text-xs font-semibold">{msg.poll.question}</div>
                        <div className="space-y-1.5">
                          {msg.poll.options.map((opt, idx) => {
                            const totalVotes = msg.poll!.options.reduce((acc, o) => acc + o.votes, 0) || 1;
                            const pct = Math.round((opt.votes / totalVotes) * 100);
                            const voted = msg.poll!.my_vote === idx;
                            return (
                              <button
                                key={idx}
                                onClick={async () => {
                                  await apiFetch(`/api/messages/${msg.id}/vote`, {
                                    method: 'POST',
                                    body: JSON.stringify({ optionIndex: idx }),
                                  });
                                  onRefreshMessages(chat.id);
                                }}
                                className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs border transition-colors ${
                                  voted ? 'border-cyan-300 bg-black/25 font-semibold' : 'border-white/15 bg-black/10 hover:bg-black/20'
                                }`}
                              >
                                <div className="flex justify-between">
                                  <span>{opt.text}</span>
                                  <span className="font-mono-nums">
                                    {opt.votes} ({pct}%)
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <p style={{ fontSize: `${textSizePx}px` }} className="whitespace-pre-wrap break-words leading-relaxed">
                          {msg.content}
                        </p>
                        {urlMatch && (
                          <a
                            href={urlMatch[0]}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block mt-1 px-2.5 py-1.5 rounded-lg bg-black/15 text-[11px] truncate underline opacity-90"
                          >
                            {urlMatch[0]}
                          </a>
                        )}
                      </div>
                    )}

                    {/* Timestamp & Read Status */}
                    <div
                      className={`flex items-center justify-end gap-1.5 mt-1 text-[10px] font-mono-nums ${
                        isOwn && msg.type !== 'gift' ? 'text-white/80' : 'text-slate-400 dark:text-zinc-400'
                      }`}
                    >
                      {msg.scheduled_for && <Clock className="w-3 h-3" />}
                      {chat.type === 'channel' && <span>{msg.views_count} views ·</span>}
                      {msg.is_edited && <span>edited</span>}
                      <span>
                        {new Date(msg.created_at.endsWith('Z') ? msg.created_at : msg.created_at + 'Z').toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {isOwn &&
                        (msg.local_status === 'sending' ? (
                          <Clock className="w-3 h-3 opacity-80 animate-pulse" />
                        ) : msg.local_status === 'failed' ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (msg.client_msg_id && onRetryMessage) {
                                onRetryMessage(chat.id, msg.client_msg_id);
                              }
                            }}
                            className="inline-flex items-center gap-0.5 text-rose-200 underline font-semibold"
                          >
                            <AlertCircle className="w-3 h-3" /> Retry
                          </button>
                        ) : msg.is_read ? (
                          <CheckCheck className="w-3.5 h-3.5 text-sky-200" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        ))}
                    </div>
                  </div>

                  <button
                    onClick={() => setActiveMsgMenu(msg)}
                    className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded-lg text-slate-400 hover:text-slate-200"
                    aria-label="Message actions"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                </div>

                {/* Reactions Row */}
                {msg.reactions && msg.reactions.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1 px-1">
                    {msg.reactions.map((r) => (
                      <button
                        key={r.emoji}
                        onClick={() => handleReact(msg.id, r.emoji)}
                        className={`px-2 py-0.5 rounded-lg text-xs flex items-center gap-1 border transition-colors ${
                          r.reacted_by_me
                            ? 'bg-violet-600/25 border-violet-500/50 text-violet-200'
                            : 'bg-white/10 border-white/10 text-slate-300'
                        }`}
                      >
                        <span>{r.emoji}</span>
                        <span className="font-mono-nums text-[11px]">{r.count}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Upload / Error Banner */}
      {(uploadPct !== null || actionError) && (
        <div className="px-4 py-2 nex-glass border-t border-white/10 text-xs flex items-center justify-between">
          {uploadPct !== null ? (
            <span className="text-cyan-400 font-mono-nums">Uploading media... {uploadPct}%</span>
          ) : (
            <span className="text-rose-400">{actionError}</span>
          )}
          <button onClick={() => setActionError('')} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Video Note Recording Live Preview */}
      {recordingMode === 'video_note' && (
        <div className="px-4 py-3 nex-glass border-t border-white/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <video ref={videoPreviewRef} autoPlay muted playsInline className="w-16 h-16 rounded-full object-cover border-2 border-cyan-400 bg-black" />
            <div>
              <div className="text-xs font-semibold">Recording Video Message</div>
              <div className="text-xs font-mono-nums text-cyan-400">{recordSec}s</div>
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={() => stopRecording(false)} className="px-3 py-2 rounded-xl bg-white/10 text-xs">
              Cancel
            </button>
            <button onClick={() => stopRecording(true)} className="px-3.5 py-2 rounded-xl bg-violet-600 text-xs font-semibold text-white">
              Finish
            </button>
          </div>
        </div>
      )}

      {/* Recorded Video Note Review Preview */}
      {recordedVideoPreview && (
        <div className="px-4 py-3 nex-glass border-t border-white/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <video src={recordedVideoPreview.url} controls playsInline className="w-16 h-16 rounded-full object-cover border-2 border-violet-400 bg-black" />
            <div className="text-xs">Preview Video Note ({recordedVideoPreview.duration}s)</div>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => {
                URL.revokeObjectURL(recordedVideoPreview.url);
                setRecordedVideoPreview(null);
              }}
              className="px-3 py-2 rounded-xl bg-white/10 text-xs"
            >
              Discard
            </button>
            <button onClick={sendRecordedVideoNote} className="px-3.5 py-2 rounded-xl bg-violet-600 text-xs font-semibold text-white">
              Send Video Note
            </button>
          </div>
        </div>
      )}

      {/* Reply / Edit Banner */}
      {(replyTo || editingMsg) && (
        <div className="px-4 py-2 nex-glass border-t border-slate-200 dark:border-white/10 flex items-center justify-between gap-3 text-xs">
          <div className="min-w-0">
            <span className="font-semibold text-violet-500">
              {editingMsg ? 'Editing message' : `Replying to ${replyTo?.sender_name}`}
            </span>
            <p className="truncate text-slate-500 dark:text-slate-400">{(editingMsg || replyTo)?.content || '[Media]'}</p>
          </div>
          <button
            onClick={() => {
              setReplyTo(null);
              setEditingMsg(null);
              setText('');
            }}
            className="text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Emoji / Sticker Drawer */}
      {showEmojiPicker && (
        <div className="px-4 py-3 nex-glass border-t border-slate-200 dark:border-white/10 space-y-2.5">
          <div className="flex flex-wrap gap-2">
            {QUICK_EMOJIS.map((em) => (
              <button
                key={em}
                onClick={() => setText((prev) => prev + em)}
                className="w-9 h-9 rounded-lg hover:bg-slate-200/50 dark:hover:bg-white/10 text-lg"
              >
                {em}
              </button>
            ))}
          </div>
          <div className="border-t border-slate-200 dark:border-white/10 pt-2">
            <div className="text-[11px] text-slate-400 mb-1.5">Stickers (tap to send)</div>
            <div className="flex flex-wrap gap-2">
              {STICKERS.map((s) => (
                <button
                  key={s}
                  onClick={() => handleSendSticker(s)}
                  className="w-10 h-10 rounded-xl bg-slate-200/60 dark:bg-white/5 hover:bg-violet-500/20 text-2xl flex items-center justify-center"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Attachment Menu */}
      {showAttachMenu && (
        <div className="px-4 py-3 nex-glass border-t border-slate-200 dark:border-white/10 grid grid-cols-3 sm:grid-cols-6 gap-2 text-xs">
          <label className="cursor-pointer flex flex-col items-center gap-1.5 p-2.5 rounded-xl bg-slate-200/50 dark:bg-white/5 hover:bg-violet-500/15">
            <Paperclip className="w-4 h-4 text-violet-400" />
            <span>Photo/Video</span>
            <input type="file" accept="image/*,video/*" onChange={(e) => handleFileUpload(e)} className="hidden" />
          </label>
          <label className="cursor-pointer flex flex-col items-center gap-1.5 p-2.5 rounded-xl bg-slate-200/50 dark:bg-white/5 hover:bg-cyan-500/15">
            <FileText className="w-4 h-4 text-cyan-400" />
            <span>Document</span>
            <input type="file" onChange={(e) => handleFileUpload(e, 'document')} className="hidden" />
          </label>
          <button
            onClick={handleSendLocation}
            className="flex flex-col items-center gap-1.5 p-2.5 rounded-xl bg-slate-200/50 dark:bg-white/5 hover:bg-emerald-500/15"
          >
            <MapPin className="w-4 h-4 text-emerald-400" />
            <span>Location</span>
          </button>
          <button
            onClick={() => {
              setShowAttachMenu(false);
              setShowPollModal(true);
            }}
            className="flex flex-col items-center gap-1.5 p-2.5 rounded-xl bg-slate-200/50 dark:bg-white/5 hover:bg-amber-500/15"
          >
            <BarChart2 className="w-4 h-4 text-amber-400" />
            <span>Poll</span>
          </button>
          {chat.type === 'private' && chat.peer && (
            <button
              onClick={openGiftSelector}
              className="flex flex-col items-center gap-1.5 p-2.5 rounded-xl bg-slate-200/50 dark:bg-white/5 hover:bg-pink-500/15"
            >
              <Gift className="w-4 h-4 text-pink-400" />
              <span>3D Gift</span>
            </button>
          )}
          <div className="flex flex-col items-center gap-1 p-2 rounded-xl bg-slate-200/50 dark:bg-white/5">
            <Clock className="w-4 h-4 text-slate-400" />
            <input
              type="datetime-local"
              value={scheduleDate}
              onChange={(e) => setScheduleDate(e.target.value)}
              className="w-full text-[10px] bg-transparent text-center"
              title="Schedule post"
            />
          </div>
        </div>
      )}

      {/* Composer */}
      {chat.can_post || chat.my_role === 'owner' || chat.my_role === 'admin' ? (
        <footer className="relative z-20 p-2.5 sm:p-3 bg-white/85 dark:bg-[#1C1C1E]/88 backdrop-blur-xl border-t border-black/10 dark:border-white/10 pb-safe shrink-0">
          {recordingMode === 'voice' ? (
            <div className="flex items-center justify-between gap-3 h-11 px-3 rounded-full bg-rose-500/10 border border-rose-500/30">
              <span className="text-xs font-medium text-rose-400 font-mono-nums">Recording Voice · {recordSec}s</span>
              <div className="flex gap-2">
                <button onClick={() => stopRecording(false)} className="px-3 py-1.5 rounded-full bg-white/10 text-xs">
                  Cancel
                </button>
                <button onClick={() => stopRecording(true)} className="px-3.5 py-1.5 rounded-full bg-[var(--nex-accent)] text-white text-xs font-semibold">
                  Send
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSendText} className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setShowEmojiPicker(!showEmojiPicker);
                  setShowAttachMenu(false);
                }}
                className="min-h-[42px] min-w-[38px] rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white"
                aria-label="Emoji and Stickers"
              >
                <Smile className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAttachMenu(!showAttachMenu);
                  setShowEmojiPicker(false);
                }}
                className="min-h-[42px] min-w-[38px] rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white"
                aria-label="Attachments"
              >
                <Paperclip className="w-5 h-5" />
              </button>
              {chat.type === 'private' && chat.peer && (
                <button
                  type="button"
                  onClick={openGiftSelector}
                  className="min-h-[42px] min-w-[38px] rounded-full flex items-center justify-center text-pink-500 dark:text-pink-400 hover:bg-pink-500/10"
                  aria-label="Send 3D Gift"
                  title="Send 3D Gift"
                >
                  <Gift className="w-5 h-5" />
                </button>
              )}

              <input
                type="text"
                value={text}
                onChange={(e) => handleTypingChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && currentUser.send_by_enter === false) {
                    e.preventDefault();
                  }
                }}
                placeholder={t(currentUser.language, 'typeMessage')}
                className="flex-1 h-10 px-4 rounded-full bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] border border-transparent focus:border-[var(--nex-accent)]/50 text-[14px] focus:outline-none"
              />

              {text.trim() ? (
                <button
                  type="submit"
                  className="w-10 h-10 rounded-full bg-[var(--nex-accent)] hover:bg-[var(--nex-accent-hover)] text-white flex items-center justify-center shrink-0 shadow-sm active:scale-90 transition-transform"
                  aria-label="Send message"
                >
                  <Send className="w-4 h-4 -ml-0.5 rotate-12" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => startRecording('voice')}
                    className="min-h-[42px] min-w-[38px] rounded-full flex items-center justify-center text-slate-500 hover:text-[var(--nex-accent)] dark:text-zinc-400"
                    title="Record Voice Message"
                  >
                    <Mic className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => startRecording('video_note')}
                    className="min-h-[42px] min-w-[38px] rounded-full flex items-center justify-center text-slate-500 hover:text-[var(--nex-accent)] dark:text-zinc-400"
                    title="Record Video Note"
                  >
                    <CircleDot className="w-5 h-5" />
                  </button>
                </>
              )}
            </form>
          )}
        </footer>
      ) : (
        <footer className="relative z-20 p-3 bg-white/85 dark:bg-[#1C1C1E]/85 border-t border-black/10 dark:border-white/10 text-center text-xs text-slate-500 pb-safe">
          Broadcast channel · Only administrators can publish posts
        </footer>
      )}

      {/* IN-CHAT GLASS GIFT SELECTOR MODAL */}
      {showGiftDrawer && chat.peer && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-2 sm:p-4"
          onClick={() => setShowGiftDrawer(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] rounded-3xl nex-glass-floating text-slate-900 dark:text-white flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-base">Send 3D Gift to {chat.peer.full_name}</h3>
                <div className="text-xs text-amber-500 dark:text-amber-400 font-mono-nums">
                  Your Balance: {walletStars} ★ Stars
                </div>
              </div>
              <button
                onClick={() => setShowGiftDrawer(false)}
                className="min-h-[38px] min-w-[38px] rounded-xl hover:bg-white/10 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 py-2.5 border-b border-slate-200 dark:border-white/10 flex flex-wrap items-center gap-2">
              <button
                onClick={() => setGiftTab('catalog')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold ${
                  giftTab === 'catalog' ? 'bg-violet-600 text-white' : 'bg-white/5 text-slate-400'
                }`}
              >
                Store Catalog ({giftTotal || catalogGifts.length})
              </button>
              <button
                onClick={() => setGiftTab('inventory')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold ${
                  giftTab === 'inventory' ? 'bg-violet-600 text-white' : 'bg-white/5 text-slate-400'
                }`}
              >
                My Inventory ({myInventory.length})
              </button>
              {giftTab === 'catalog' && (
                <div className="flex-1 flex items-center gap-2 min-w-[200px]">
                  <input
                    type="search"
                    value={giftSearch}
                    onChange={(e) => setGiftSearch(e.target.value)}
                    placeholder="Search 1,000+ gifts..."
                    className="flex-1 h-8 px-3 rounded-xl bg-slate-100 dark:bg-[#0B0D12] border border-white/10 text-xs"
                  />
                  <select
                    value={giftCollection}
                    onChange={(e) => setGiftCollection(e.target.value)}
                    className="h-8 px-2.5 rounded-xl bg-slate-100 dark:bg-[#0B0D12] border border-white/10 text-xs"
                  >
                    <option value="all">All Collections</option>
                    {giftCollections.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name} ({c.count})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {!giftsEnabled && giftTab === 'catalog' ? (
                <div className="p-4 rounded-2xl bg-amber-500/10 text-amber-400 text-xs">
                  Collectible gift purchasing is currently disabled by administrators.
                </div>
              ) : null}

              {/* Live 3D Preview of Active Gift */}
              {((giftTab === 'catalog' && selectedCatalogGift) || (giftTab === 'inventory' && selectedInvGift)) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center rounded-2xl nex-glass-card p-3.5">
                  <Gift3DCanvas
                    modelType={
                      (giftTab === 'catalog' ? selectedCatalogGift?.model_type : selectedInvGift?.model_type) || 'prism'
                    }
                    rarity={(giftTab === 'catalog' ? selectedCatalogGift?.rarity : selectedInvGift?.rarity) || 'rare'}
                    accentColor={
                      (giftTab === 'catalog' ? selectedCatalogGift?.accent_color : selectedInvGift?.accent_color) || '#8B5CF6'
                    }
                    secondaryColor={
                      (giftTab === 'catalog' ? selectedCatalogGift?.secondary_color : selectedInvGift?.secondary_color) || '#22D3EE'
                    }
                    materialFinish={
                      giftTab === 'catalog'
                        ? selectedCatalogGift?.material_finish
                        : selectedInvGift?.custom_finish || selectedInvGift?.material_finish
                    }
                    backdropStyle={
                      giftTab === 'catalog'
                        ? selectedCatalogGift?.backdrop_style
                        : selectedInvGift?.custom_backdrop || selectedInvGift?.backdrop_style
                    }
                    animationType={
                      (giftTab === 'catalog' ? selectedCatalogGift?.animation_type : selectedInvGift?.animation_type) || 'spin'
                    }
                    upgradeLevel={giftTab === 'inventory' ? selectedInvGift?.upgrade_level || 0 : 0}
                    isOpened
                    size="sm"
                    interactive
                    showGlassCase
                  />
                  <div className="space-y-2.5 text-xs">
                    <div className="font-display font-bold text-base">
                      {giftTab === 'catalog' ? selectedCatalogGift?.name : selectedInvGift?.name}
                    </div>
                    <div className="text-slate-400 capitalize">
                      {giftTab === 'catalog' ? selectedCatalogGift?.rarity : selectedInvGift?.rarity} ·{' '}
                      {giftTab === 'catalog'
                        ? selectedCatalogGift?.collection_name || 'Exclusive'
                        : selectedInvGift?.serial_number}
                    </div>
                    <input
                      type="text"
                      value={giftNote}
                      onChange={(e) => setGiftNote(e.target.value)}
                      placeholder="Add a gift note..."
                      className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#0B0D12] border border-white/10 text-xs"
                    />
                    <label className="flex items-center gap-2 text-xs text-slate-400">
                      <input type="checkbox" checked={giftAnon} onChange={(e) => setGiftAnon(e.target.checked)} />
                      Send anonymously
                    </label>
                    <button
                      onClick={handleSendInChatGift}
                      disabled={sendingGift || (giftTab === 'catalog' && !giftsEnabled)}
                      className="w-full min-h-[42px] rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 text-white text-xs font-semibold disabled:opacity-40"
                    >
                      {sendingGift
                        ? 'Sending...'
                        : giftTab === 'catalog' && selectedCatalogGift
                        ? `Buy & Send (${selectedCatalogGift.price_stars} ★)`
                        : 'Send Owned Collectible'}
                    </button>
                  </div>
                </div>
              )}

              {giftTab === 'catalog' ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {catalogGifts.map((g) => (
                      <GiftCardVisual
                        key={g.id}
                        name={g.name}
                        modelType={g.model_type || 'prism'}
                        rarity={g.rarity}
                        accentColor={g.accent_color || '#8B5CF6'}
                        secondaryColor={g.secondary_color || '#22D3EE'}
                        materialFinish={g.material_finish}
                        backdropStyle={g.backdrop_style}
                        imageUrl={g.image_url}
                        collectionName={g.collection_name}
                        priceStars={g.price_stars}
                        compact
                        isOpened
                        onClick={() => setSelectedCatalogGift(g)}
                      />
                    ))}
                  </div>
                  {giftPage < giftTotalPages && (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        disabled={loadingMoreGifts}
                        onClick={async () => {
                          setLoadingMoreGifts(true);
                          try {
                            await loadGiftCatalogPage({
                              page: giftPage + 1,
                              search: giftSearch,
                              collection: giftCollection,
                              append: true,
                            });
                          } finally {
                            setLoadingMoreGifts(false);
                          }
                        }}
                        className="px-5 min-h-[40px] rounded-xl nex-glass-card text-xs font-semibold hover:border-cyan-400/50"
                      >
                        {loadingMoreGifts ? 'Loading...' : `Load More (${catalogGifts.length} / ${giftTotal})`}
                      </button>
                    </div>
                  )}
                </div>
              ) : myInventory.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">No collectibles in your inventory yet.</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {myInventory.map((inv) => (
                    <GiftCardVisual
                      key={inv.id}
                      name={inv.name}
                      modelType={inv.model_type || 'prism'}
                      rarity={inv.rarity}
                      accentColor={inv.accent_color || '#8B5CF6'}
                      secondaryColor={inv.secondary_color || '#22D3EE'}
                      materialFinish={inv.custom_finish || inv.material_finish}
                      backdropStyle={inv.custom_backdrop || inv.backdrop_style}
                      imageUrl={inv.image_url}
                      serialNumber={inv.serial_number}
                      upgradeLevel={inv.upgrade_level || 0}
                      isResale={Boolean(inv.listing_id)}
                      compact
                      isOpened={Boolean(inv.is_opened)}
                      onClick={() => setSelectedInvGift(inv)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CHAT CUSTOMIZATION DRAWER */}
      {showCustomizeDrawer && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end"
          onClick={() => setShowCustomizeDrawer(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-full nex-glass-floating text-slate-900 dark:text-white flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Palette className="w-4 h-4 text-violet-400" />
                <h3 className="font-display font-bold text-base">Customize Chat</h3>
              </div>
              <button
                onClick={() => setShowCustomizeDrawer(false)}
                className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {/* Live Mini Preview */}
              <div className="space-y-1.5">
                <label className="font-semibold text-slate-400">Live Preview</label>
                <div
                  style={computeWallpaperStyle(draftTheme)}
                  className="rounded-2xl p-4 space-y-2 border border-white/15 bg-[#0B0D12]"
                >
                  <div className="flex justify-start">
                    <div
                      style={{
                        backgroundColor: draftTheme.incomingColor || '#171B26',
                        fontSize: `${draftTheme.textSize || 14}px`,
                      }}
                      className={`px-3 py-2 text-white max-w-[75%] ${
                        draftTheme.bubbleStyle === 'sharp'
                          ? 'rounded-lg'
                          : draftTheme.bubbleStyle === 'minimal'
                          ? 'rounded-xl'
                          : 'rounded-2xl'
                      }`}
                    >
                      Hey! Love this chat look ✨
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <div
                      style={{
                        backgroundColor: draftTheme.outgoingColor || '#7C3AED',
                        fontSize: `${draftTheme.textSize || 14}px`,
                      }}
                      className={`px-3 py-2 text-white max-w-[75%] ${
                        draftTheme.bubbleStyle === 'sharp'
                          ? 'rounded-lg'
                          : draftTheme.bubbleStyle === 'minimal'
                          ? 'rounded-xl'
                          : 'rounded-2xl'
                      }`}
                    >
                      Custom frosted glass bubbles!
                    </div>
                  </div>
                </div>
              </div>

              {/* Theme Presets */}
              <div className="space-y-2">
                <label className="font-semibold text-slate-400">Theme Presets</label>
                <div className="grid grid-cols-2 gap-2">
                  {CHAT_PRESETS.map((p) => (
                    <button
                      key={p.name}
                      onClick={() => setDraftTheme({ ...p.config, customWallpaperUrl: '' })}
                      className={`p-2.5 rounded-xl border text-left transition-all ${
                        draftTheme.presetName === p.name
                          ? 'border-cyan-400 bg-cyan-500/10 font-semibold'
                          : 'border-slate-200 dark:border-white/10 bg-white/5'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span>{p.name}</span>
                        <span
                          className="w-3.5 h-3.5 rounded-full"
                          style={{ backgroundColor: p.config.outgoingColor }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Wallpaper Presets & Interactive Canvas Photo Editor */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-slate-400">Wallpaper</label>
                  <button
                    type="button"
                    onClick={() => setShowWallpaperEditor(true)}
                    className="text-xs font-semibold text-[#007AFF] hover:underline flex items-center gap-1"
                  >
                    <ImageIcon className="w-3.5 h-3.5" /> Open Photo & Blur Editor
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'graphite_waves', label: 'Graphite Waves' },
                    { id: 'aurora_mesh', label: 'Aurora' },
                    { id: 'emerald_mist', label: 'Emerald' },
                    { id: 'velvet_dusk', label: 'Velvet' },
                    { id: 'solid', label: 'Matte' },
                  ].map((w) => (
                    <button
                      key={w.id}
                      onClick={() => setDraftTheme((prev) => ({ ...prev, wallpaperPreset: w.id, customWallpaperUrl: '' }))}
                      className={`py-2 px-2 rounded-xl border font-medium ${
                        draftTheme.wallpaperPreset === w.id && !draftTheme.customWallpaperUrl
                          ? 'border-[var(--nex-accent)] bg-[var(--nex-accent)]/15'
                          : 'border-white/10 bg-white/5'
                      }`}
                    >
                      {w.label}
                    </button>
                  ))}
                  <label className="cursor-pointer py-2 px-2 rounded-xl border border-dashed border-[#007AFF]/50 bg-[#007AFF]/10 text-[#007AFF] font-semibold flex items-center justify-center gap-1">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                    <input type="file" accept="image/*" onChange={handleUploadCustomWallpaper} className="hidden" />
                  </label>
                </div>
              </div>

              {/* Colors */}
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">Outgoing</label>
                  <input
                    type="color"
                    value={draftTheme.outgoingColor || '#7C3AED'}
                    onChange={(e) => setDraftTheme((prev) => ({ ...prev, outgoingColor: e.target.value }))}
                    className="w-full h-10 rounded-xl bg-transparent cursor-pointer"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">Incoming</label>
                  <input
                    type="color"
                    value={draftTheme.incomingColor || '#171B26'}
                    onChange={(e) => setDraftTheme((prev) => ({ ...prev, incomingColor: e.target.value }))}
                    className="w-full h-10 rounded-xl bg-transparent cursor-pointer"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">Accent</label>
                  <input
                    type="color"
                    value={draftTheme.accentColor || '#22D3EE'}
                    onChange={(e) => setDraftTheme((prev) => ({ ...prev, accentColor: e.target.value }))}
                    className="w-full h-10 rounded-xl bg-transparent cursor-pointer"
                  />
                </div>
              </div>

              {/* Bubble Shape */}
              <div className="space-y-2">
                <label className="font-semibold text-slate-400">Bubble Shape</label>
                <div className="grid grid-cols-4 gap-2">
                  {(['rounded', 'glass', 'minimal', 'sharp'] as const).map((shape) => (
                    <button
                      key={shape}
                      onClick={() => setDraftTheme((prev) => ({ ...prev, bubbleStyle: shape }))}
                      className={`py-2 rounded-xl capitalize border font-semibold ${
                        (draftTheme.bubbleStyle || 'rounded') === shape
                          ? 'border-violet-500 bg-violet-500/20'
                          : 'border-white/10 bg-white/5'
                      }`}
                    >
                      {shape}
                    </button>
                  ))}
                </div>
              </div>

              {/* Message Text Size */}
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-400">Message Text Size</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() =>
                      setDraftTheme((prev) => ({ ...prev, textSize: Math.max(12, (prev.textSize || 14) - 1) }))
                    }
                    className="w-8 h-8 rounded-lg bg-white/10 font-bold"
                  >
                    -
                  </button>
                  <span className="font-mono-nums w-10 text-center">{draftTheme.textSize || 14}px</span>
                  <button
                    onClick={() =>
                      setDraftTheme((prev) => ({ ...prev, textSize: Math.min(20, (prev.textSize || 14) + 1) }))
                    }
                    className="w-8 h-8 rounded-lg bg-white/10 font-bold"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 dark:border-white/10 flex gap-2">
              <button
                onClick={() => handleSaveTheme(true)}
                disabled={savingTheme}
                className="px-4 h-11 rounded-xl bg-slate-200/70 dark:bg-white/10 text-xs font-semibold flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </button>
              <button
                onClick={() => handleSaveTheme(false)}
                disabled={savingTheme}
                className="flex-1 h-11 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 text-white text-xs font-semibold"
              >
                {savingTheme ? 'Saving...' : 'Apply Theme'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Message Context / Long-Press Menu Modal */}
      {activeMsgMenu && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
          onClick={() => setActiveMsgMenu(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl nex-glass-floating p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between gap-1 pb-2 border-b border-slate-200 dark:border-white/10 overflow-x-auto">
              {QUICK_EMOJIS.slice(0, 7).map((em) => (
                <button
                  key={em}
                  onClick={() => handleReact(activeMsgMenu.id, em)}
                  className="w-9 h-9 rounded-full hover:bg-slate-200/60 dark:hover:bg-white/10 text-lg shrink-0"
                >
                  {em}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <button
                onClick={() => {
                  setReplyTo(activeMsgMenu);
                  setActiveMsgMenu(null);
                }}
                className="p-2.5 rounded-xl hover:bg-slate-200/50 dark:hover:bg-white/5 flex items-center gap-2"
              >
                <Reply className="w-4 h-4" /> Reply
              </button>
              <button
                onClick={() => {
                  setForwardingMsg(activeMsgMenu);
                  setActiveMsgMenu(null);
                }}
                className="p-2.5 rounded-xl hover:bg-slate-200/50 dark:hover:bg-white/5 flex items-center gap-2"
              >
                <Forward className="w-4 h-4" /> Forward
              </button>
              {activeMsgMenu.content && (
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(activeMsgMenu.content);
                    setActiveMsgMenu(null);
                  }}
                  className="p-2.5 rounded-xl hover:bg-slate-200/50 dark:hover:bg-white/5 flex items-center gap-2"
                >
                  <Copy className="w-4 h-4" /> Copy Text
                </button>
              )}
              <button
                onClick={() => handleSaveToSaved(activeMsgMenu)}
                className="p-2.5 rounded-xl hover:bg-slate-200/50 dark:hover:bg-white/5 flex items-center gap-2"
              >
                <Bookmark className="w-4 h-4" /> Save
              </button>
              <button
                onClick={async () => {
                  await apiFetch(`/api/messages/${activeMsgMenu.id}/pin`, { method: 'POST' });
                  setActiveMsgMenu(null);
                  onRefreshChats();
                  onRefreshMessages(chat.id);
                }}
                className="p-2.5 rounded-xl hover:bg-slate-200/50 dark:hover:bg-white/5 flex items-center gap-2"
              >
                <Pin className="w-4 h-4" /> {activeMsgMenu.is_pinned ? 'Unpin' : 'Pin'}
              </button>
              {activeMsgMenu.sender_id === currentUser.id && !activeMsgMenu.deleted_for_all && activeMsgMenu.type === 'text' && (
                <button
                  onClick={() => {
                    setEditingMsg(activeMsgMenu);
                    setText(activeMsgMenu.content);
                    setActiveMsgMenu(null);
                  }}
                  className="p-2.5 rounded-xl hover:bg-slate-200/50 dark:hover:bg-white/5 flex items-center gap-2"
                >
                  <Edit3 className="w-4 h-4" /> Edit
                </button>
              )}
              <button
                onClick={() => handleDeleteMsg(activeMsgMenu.id, 'me')}
                className="p-2.5 rounded-xl hover:bg-rose-500/10 text-rose-500 flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4" /> Delete for Me
              </button>
              {(activeMsgMenu.sender_id === currentUser.id || chat.can_delete) && (
                <button
                  onClick={() => handleDeleteMsg(activeMsgMenu.id, 'everyone')}
                  className="p-2.5 rounded-xl hover:bg-rose-500/10 text-rose-500 flex items-center gap-2"
                >
                  <Trash2 className="w-4 h-4" /> Delete for All
                </button>
              )}
              {activeMsgMenu.sender_id !== currentUser.id && (
                <button
                  onClick={async () => {
                    await apiFetch('/api/reports', {
                      method: 'POST',
                      body: JSON.stringify({ targetType: 'message', targetId: activeMsgMenu.id, reason: 'Inappropriate message' }),
                    });
                    setActiveMsgMenu(null);
                  }}
                  className="p-2.5 rounded-xl hover:bg-amber-500/10 text-amber-500 flex items-center gap-2"
                >
                  <Flag className="w-4 h-4" /> Report
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Forward Message Modal */}
      {forwardingMsg && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setForwardingMsg(null)}
        >
          <div className="w-full max-w-sm rounded-3xl nex-glass-floating p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center">
              <h4 className="font-display font-semibold text-sm">Forward message to</h4>
              <button onClick={() => setForwardingMsg(null)}><X className="w-4 h-4" /></button>
            </div>
            <div className="max-h-72 overflow-y-auto space-y-1.5">
              {allChats.map((c) => (
                <button
                  key={c.id}
                  onClick={() => handleForwardToChat(c.id)}
                  className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-slate-200/50 dark:hover:bg-white/5 text-left"
                >
                  <Avatar name={c.title} src={c.avatar_url} size="sm" isSaved={c.type === 'saved'} />
                  <span className="text-sm font-medium truncate">{c.title}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Create Poll Modal */}
      {showPollModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowPollModal(false)}
        >
          <form
            onSubmit={handleCreatePoll}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl nex-glass-floating p-5 space-y-3"
          >
            <h4 className="font-display font-semibold">Create Poll</h4>
            <input
              type="text"
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
              placeholder="Ask a question..."
              className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#0B0D12] text-sm"
              required
            />
            {pollOptions.map((opt, idx) => (
              <input
                key={idx}
                type="text"
                value={opt}
                onChange={(e) => setPollOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))}
                placeholder={`Option ${idx + 1}`}
                className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#0B0D12] text-xs"
              />
            ))}
            {pollOptions.length < 5 && (
              <button
                type="button"
                onClick={() => setPollOptions((p) => [...p, ''])}
                className="text-xs text-cyan-400 hover:underline"
              >
                + Add option
              </button>
            )}
            <div className="flex gap-2 pt-2">
              <button type="button" onClick={() => setShowPollModal(false)} className="flex-1 h-10 rounded-xl bg-white/10 text-xs">
                Cancel
              </button>
              <button type="submit" className="flex-1 h-10 rounded-xl bg-violet-600 text-white text-xs font-semibold">
                Create Poll
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Group / Channel Details Modal */}
      {showGroupDetails && groupDetails && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowGroupDetails(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-3xl nex-glass-floating p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="font-display text-lg font-semibold">{groupDetails.chat.title}</h4>
              <button onClick={() => setShowGroupDetails(false)}><X className="w-5 h-5" /></button>
            </div>
            {groupDetails.chat.description && (
              <p className="text-xs text-slate-500 dark:text-slate-400">{groupDetails.chat.description}</p>
            )}
            {groupDetails.chat.invite_code && (
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-[#0B0D12] flex items-center justify-between text-xs">
                <span>
                  Invite code: <strong className="font-mono-nums text-cyan-400">{groupDetails.chat.invite_code}</strong>
                </span>
                <button
                  onClick={() => navigator.clipboard.writeText(groupDetails.chat.invite_code)}
                  className="text-violet-400 font-semibold"
                >
                  Copy
                </button>
              </div>
            )}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-400">Members ({groupDetails.members.length})</div>
              {groupDetails.members.map((m) => (
                <div key={m.user_id} className="flex items-center justify-between py-1.5">
                  <button
                    onClick={() => {
                      setShowGroupDetails(false);
                      onOpenUserProfile(m.user_id);
                    }}
                    className="flex items-center gap-2.5 text-left"
                  >
                    <Avatar name={m.full_name} src={m.avatar_url} size="sm" online={m.online} />
                    <div>
                      <div className="text-xs font-semibold">{m.full_name}</div>
                      <div className="text-[11px] text-slate-400">
                        @{m.username} · {m.role}
                      </div>
                    </div>
                  </button>
                  {(chat.my_role === 'owner' || chat.my_role === 'admin') && m.role !== 'owner' && (
                    <div className="flex gap-1.5">
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/chats/${chat.id}/members/${m.user_id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ is_banned: !m.is_banned }),
                          });
                          openGroupDetails();
                        }}
                        className="px-2 py-1 rounded-lg bg-rose-500/15 text-rose-400 text-[11px]"
                      >
                        {m.is_banned ? 'Unban' : 'Ban'}
                      </button>
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/chats/${chat.id}/members/${m.user_id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ remove: true }),
                          });
                          openGroupDetails();
                        }}
                        className="px-2 py-1 rounded-lg bg-white/5 text-slate-300 text-[11px]"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* Dynamic Canvas Wallpaper Editor Modal */}
      <WallpaperEditorModal
        open={showWallpaperEditor}
        initialTheme={activeTheme}
        onClose={() => setShowWallpaperEditor(false)}
        onApply={async (patch) => {
          const merged = { ...draftTheme, ...patch };
          setDraftTheme(merged);
          await apiFetch(`/api/chats/${chat.id}/customization`, {
            method: 'PATCH',
            body: JSON.stringify(merged),
          });
          onRefreshChats();
        }}
      />
    </div>
  );
};
