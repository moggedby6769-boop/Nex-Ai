import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatNexDate, formatNexDateTime, formatNexTime } from './lib/dateFormat';
import {
  Users,
  MessageSquare,
  Settings,
  Shield,
  Search,
  Plus,
  Pin,
  VolumeX,
  Check,
  CheckCheck,
  X,
  ChevronDown,
  WifiOff,
  Archive,
  MailOpen,
  Trash2,
  Palette,
  Image as ImageIcon,
  SquarePen,
  Shapes,
  Gamepad2,
  Globe2,
  UserCircle2,
} from 'lucide-react';
import { apiFetch, getInMemoryToken, setInMemoryToken } from './lib/api';
import { nexAudio } from './lib/audioSynth';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { t } from './i18n/translations';
import { AuthScreen } from './components/AuthScreen';
import { Avatar } from './components/Avatar';
import { StoriesBar } from './components/StoriesBar';
import { StoryCreatorModal, StoryViewerModal } from './components/StoryModals';
import { ChatView } from './components/ChatView';
import { ContactsView } from './components/ContactsView';
import { DEPView } from './components/DEPView';
import { NEXQuizView } from './components/NEXQuizView';
import { SettingsView } from './components/SettingsView';
import { AdminPanel } from './components/AdminPanel';
import { CallOverlay, type ActiveCallSession } from './components/CallOverlay';
import { ProfileModal } from './components/ProfileModal';
import { CreateCommunityModal } from './components/CreateCommunityModal';
import { StoreModal } from './components/StoreModal';
import type {
  ChatMessage,
  ChatSummary,
  NotificationItem,
  PublicUser,
  SelfUser,
  StoryFeed,
  VaultAccount,
} from './types';

type MainTab = 'contacts' | 'chats' | 'dep' | 'profile' | 'admin';

const isUnavailablePrivateChat = (chat: ChatSummary) =>
  chat.type === 'private' &&
  (!chat.peer ||
    chat.peer.status !== 'approved' ||
    String(chat.title || chat.peer.full_name || '').trim().toLowerCase() === 'deleted account');

export default function App() {
  const isOnline = useOnlineStatus();
  // Use the CSS dynamic viewport as the single height source. visualViewport
  // changes when the iOS keyboard opens and was causing the entire app to jump.
  const [bootLoading, setBootLoading] = useState(true);
  const [showBootSplash, setShowBootSplash] = useState(true);
  const [currentUser, setCurrentUser] = useState<SelfUser | null>(null);
  const [accounts, setAccounts] = useState<VaultAccount[]>([]);
  const [addAccountMode, setAddAccountMode] = useState(false);
  const [accountDeleted, setAccountDeleted] = useState(() => {
    try { return localStorage.getItem('nex-account-deleted') === '1'; } catch { return false; }
  });

  const [activeTab, setActiveTab] = useState<MainTab>('chats');
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<number | null>(null);
  const [messagesByChat, setMessagesByChat] = useState<Record<number, ChatMessage[]>>({});
  const [typingByChat, setTypingByChat] = useState<Record<number, number[]>>({});

  // Chat list filters, edit mode & global search
  const [chatFilter, setChatFilter] = useState<'all' | 'unread' | 'groups' | 'channels' | 'archived'>('all');
  const [searchText, setSearchText] = useState('');
  const [globalResults, setGlobalResults] = useState<any>(null);
  const [chatContextMenu, setChatContextMenu] = useState<ChatSummary | null>(null);
  const [chatOpenCustomizePanel, setChatOpenCustomizePanel] = useState<'theme' | 'wallpaper' | 'colors' | 'bubbles' | null>(null);
  const [editChatsMode, setEditChatsMode] = useState(false);
  const [selectedChatIdsForEdit, setSelectedChatIdsForEdit] = useState<number[]>([]);

  // Optimistic retry queue for offline/failed messages
  const failedPayloadsRef = useRef<Map<string, { chatId: number; payload: Record<string, any> }>>(new Map());
  const chatLongPressTimerRef = useRef<number | null>(null);

  // Stories
  const [storyFeeds, setStoryFeeds] = useState<StoryFeed[]>([]);
  const [archivedStories, setArchivedStories] = useState<any[]>([]);
  const [showStoryCreator, setShowStoryCreator] = useState(false);
  const [viewerFeedIdx, setViewerFeedIdx] = useState<number | null>(null);
  const [showArchivedModal, setShowArchivedModal] = useState(false);

  // Contacts cache for story privacy
  const [contactsList, setContactsList] = useState<PublicUser[]>([]);

  // Notifications & Account Switcher popover
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notificationFilter, setNotificationFilter] = useState<'all' | 'unread'>('all');
  const [showNotifDrawer, setShowNotifDrawer] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);

  // Modals
  const [profileModalUserId, setProfileModalUserId] = useState<number | null>(null);
  const [showCommunityModal, setShowCommunityModal] = useState(false);
  const [storeModalConfig, setStoreModalConfig] = useState<{
    open: boolean;
    section: 'stars' | 'premium';
    recipientId?: number | null;
  }>({ open: false, section: 'stars', recipientId: null });

  // WebRTC Active Call
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [callErrorToast, setCallErrorToast] = useState('');
  const wsRef = useRef<WebSocket | null>(null);
  const callWsListenerRef = useRef<((event: string, payload: any) => void) | null>(null);
  const pendingIncomingOfferRef = useRef<Map<number, RTCSessionDescriptionInit>>(new Map());

  const isAuthorizedAdmin =
    currentUser?.role === 'moderator' || currentUser?.role === 'admin' || currentUser?.role === 'super_admin';

  // Sync theme & accent attributes on <html>
  useEffect(() => {
    const root = document.documentElement;
    // NEX Claude prototype uses one consistent warm-light visual system.
    // Keep the user's language, but do not let legacy dark-mode classes
    // reintroduce the retired black/starfield interface on individual screens.
    root.classList.remove('dark');
    root.setAttribute('data-accent', 'neutral');
    root.lang = currentUser?.language || 'en';
  }, [currentUser?.language]);

  // Safety guard: reset tab if non-admin
  useEffect(() => {
    if (activeTab === 'admin' && !isAuthorizedAdmin) {
      setActiveTab('chats');
    }
  }, [activeTab, isAuthorizedAdmin]);

  const loadMe = useCallback(async () => {
    try {
      const data = await apiFetch('/api/auth/me');
      if (data.token !== undefined) setInMemoryToken(data.token || null);
      if (data.accountDeleted) {
        setInMemoryToken(null);
        setAccountDeleted(true);
        try { localStorage.setItem('nex-account-deleted', '1'); } catch {}
        setCurrentUser(null);
        setAccounts([]);
        setSelectedChatId(null);
        setChats([]);
        setMessagesByChat({});
        setTypingByChat({});
        setNotifications([]);
        setContactsList([]);
        setStoryFeeds([]);
        setArchivedStories([]);
        setGlobalResults(null);
        failedPayloadsRef.current.clear();
        setActiveCall(null);
        setShowAccountMenu(false);
      } else {
        if (data.user) {
          setAccountDeleted(false);
          try { localStorage.removeItem('nex-account-deleted'); } catch {}
        } else {
          setInMemoryToken(null);
        }
        setCurrentUser(data.user || null);
        setAccounts(data.accounts || []);
        if (!data.user) {
          setSelectedChatId(null);
          setChats([]);
          setMessagesByChat({});
          setTypingByChat({});
        }
      }
    } catch {
      // A temporary network/API failure must not erase a valid local session.
    } finally {
      setBootLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  useEffect(() => {
    if (bootLoading) return;
    const timer = window.setTimeout(() => setShowBootSplash(false), 780);
    return () => window.clearTimeout(timer);
  }, [bootLoading]);

  // Revalidate on foreground and periodically so a deleted account is cleared
  // even if the realtime socket was offline when the administrator removed it.
  useEffect(() => {
    if (!currentUser) return;
    const verifyCurrentAccount = async () => {
      try {
        const data = await apiFetch('/api/auth/me');
        if (data.accountDeleted || data.user?.id !== currentUser.id) loadMe();
      } catch {}
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') verifyCurrentAccount();
    };
    document.addEventListener('visibilitychange', onVisible);
    const interval = window.setInterval(verifyCurrentAccount, 30000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(interval);
    };
  }, [currentUser?.id, loadMe]);

  const loadChats = useCallback(async () => {
    if (!currentUser) return;
    try {
      const data = await apiFetch('/api/chats');
      setChats(data.chats || []);
    } catch {}
  }, [currentUser?.id]);

  const loadStories = useCallback(async () => {
    if (!currentUser) return;
    try {
      const data = await apiFetch('/api/stories');
      setStoryFeeds(data.feeds || []);
      setArchivedStories(data.archived || []);
    } catch {}
  }, [currentUser?.id]);

  const loadNotifications = useCallback(async () => {
    if (!currentUser) return;
    try {
      const data = await apiFetch('/api/notifications');
      setNotifications(data.notifications || []);
    } catch {}
  }, [currentUser?.id]);

  const loadContacts = useCallback(async () => {
    if (!currentUser) return;
    try {
      const data = await apiFetch('/api/contacts');
      setContactsList(data.contacts || []);
    } catch {}
  }, [currentUser?.id]);

  const loadMessages = useCallback(
    async (chatId: number, q = '') => {
      if (!currentUser) return;
      try {
        const data = await apiFetch(`/api/chats/${chatId}/messages?q=${encodeURIComponent(q)}`);
        setMessagesByChat((prev) => ({ ...prev, [chatId]: data.messages || [] }));
      } catch {}
    },
    [currentUser?.id]
  );

  useEffect(() => {
    if (!currentUser) return;
    loadChats();
    loadStories();
    loadNotifications();
    loadContacts();
  }, [currentUser?.id]);

  useEffect(() => {
    if (selectedChatId) {
      loadMessages(selectedChatId);
    }
  }, [selectedChatId, loadMessages]);

  // WebSocket Real-Time Connection
  const wsSend = useCallback((event: string, payload: any) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ event, payload }));
    }
  }, []);

  useEffect(() => {
    if (!currentUser) {
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }

    let closed = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = getInMemoryToken();
      const wsUrl = `${proto}//${window.location.host}/ws${token ? `?token=${encodeURIComponent(token)}` : ''}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onmessage = (evt) => {
        try {
          const { event, payload } = JSON.parse(evt.data);

          if (event === 'account:deleted') {
            // Stop reconnects, then let /me inspect the still-present session
            // before it clears the deleted account token and vault cookie.
            closed = true;
            if (reconnectTimer) clearTimeout(reconnectTimer);
            ws.close();
            loadMe();
          } else if (event === 'message:new') {
            const { chatId, message } = payload;
            setMessagesByChat((prev) => {
              const existing = prev[chatId] || [];
              const clientId = message.client_msg_id || message.metadata?.clientMsgId;
              const matchIdx = existing.findIndex(
                (m) => m.id === message.id || (clientId && m.client_msg_id === clientId)
              );
              if (matchIdx !== -1) {
                const updated = [...existing];
                updated[matchIdx] = { ...message, local_status: 'sent' };
                return { ...prev, [chatId]: updated };
              }
              return { ...prev, [chatId]: [...existing, message] };
            });
            loadChats();
            if (message.sender_id !== currentUser.id && currentUser.notif_sound) {
              nexAudio.playReceiveSound();
            }
          } else if (event === 'message:updated') {
            const { chatId, message } = payload;
            setMessagesByChat((prev) => ({
              ...prev,
              [chatId]: (prev[chatId] || []).map((m) => (m.id === message.id ? message : m)),
            }));
            loadChats();
          } else if (event === 'message:deleted') {
            const { chatId, messageId } = payload;
            setMessagesByChat((prev) => ({
              ...prev,
              [chatId]: (prev[chatId] || []).map((m) =>
                m.id === messageId ? { ...m, deleted_for_all: true, content: '', media_url: '' } : m
              ),
            }));
            loadChats();
          } else if (event === 'message:reaction') {
            loadMessages(payload.chatId);
          } else if (event === 'chat:read') {
            loadMessages(payload.chatId);
            loadChats();
          } else if (event === 'typing:update') {
            const { chatId, userId, isTyping } = payload;
            setTypingByChat((prev) => {
              const cur = new Set(prev[chatId] || []);
              if (isTyping) cur.add(userId);
              else cur.delete(userId);
              return { ...prev, [chatId]: Array.from(cur) };
            });
          } else if (event === 'presence:update') {
            loadChats();
          } else if (event === 'chat:customization') {
            loadChats();
          } else if (event === 'story:new') {
            loadStories();
          } else if (event === 'notification:new') {
            setNotifications((prev) => [payload, ...prev.filter((item) => item.id !== payload.id)]);
            if (currentUser.notif_sound) nexAudio.playChime('message');
          } else if (event === 'call:incoming') {
            setActiveCall({
              callId: payload.callId,
              direction: 'incoming',
              callType: payload.callType,
              peer: payload.caller,
              incomingOffer: pendingIncomingOfferRef.current.get(payload.callId),
            });
          } else if (event === 'call:offer') {
            pendingIncomingOfferRef.current.set(payload.callId, payload.offer);
            setActiveCall((prev) => (prev && prev.callId === payload.callId ? { ...prev, incomingOffer: payload.offer } : prev));
          }

          if (callWsListenerRef.current) {
            callWsListenerRef.current(event, payload);
          }
        } catch {}
      };

      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [currentUser?.id]);

  // Global search debounced
  useEffect(() => {
    const q = searchText.trim();
    if (!q || !currentUser) {
      setGlobalResults(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch(`/api/search?q=${encodeURIComponent(q)}`);
        setGlobalResults(res);
      } catch {}
    }, 240);
    return () => clearTimeout(timer);
  }, [searchText, currentUser?.id]);

  const showToastError = useCallback((err: any) => {
    setCallErrorToast(err?.message || 'Action failed. Please try again.');
    setTimeout(() => setCallErrorToast(''), 4000);
  }, []);

  const dispatchOptimisticMessage = useCallback(
    async (chatId: number, clientMsgId: string, tempId: number, payload: Record<string, any>) => {
      try {
        const res = await apiFetch(`/api/chats/${chatId}/messages`, {
          method: 'POST',
          body: JSON.stringify({ ...payload, client_msg_id: clientMsgId }),
        });
        failedPayloadsRef.current.delete(clientMsgId);
        const serverMsg: ChatMessage = { ...res.message, local_status: 'sent' };
        setMessagesByChat((prev) => {
          const list = prev[chatId] || [];
          const hasTemp = list.some((m) => m.id === tempId || m.client_msg_id === clientMsgId);
          const hasReal = list.some((m) => m.id === serverMsg.id);
          if (hasReal && hasTemp) {
            return { ...prev, [chatId]: list.filter((m) => m.id !== tempId) };
          }
          if (hasTemp) {
            return {
              ...prev,
              [chatId]: list.map((m) => (m.id === tempId || m.client_msg_id === clientMsgId ? serverMsg : m)),
            };
          }
          if (hasReal) return prev;
          return { ...prev, [chatId]: [...list, serverMsg] };
        });
        loadChats();
        return serverMsg;
      } catch (err) {
        failedPayloadsRef.current.set(clientMsgId, { chatId, payload });
        setMessagesByChat((prev) => ({
          ...prev,
          [chatId]: (prev[chatId] || []).map((m) =>
            m.id === tempId || m.client_msg_id === clientMsgId ? { ...m, local_status: 'failed' } : m
          ),
        }));
        throw err;
      }
    },
    [loadChats]
  );

  const sendMessageOptimistic = useCallback(
    async (chatId: number, payload: Record<string, any>) => {
      if (!currentUser) return;
      const clientMsgId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `cmsg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const tempId = -Date.now() - Math.floor(Math.random() * 1000);
      const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);

      const optimistic: ChatMessage = {
        id: tempId,
        chat_id: chatId,
        sender_id: currentUser.id,
        sender_name: currentUser.full_name,
        sender_username: currentUser.username,
        sender_avatar: currentUser.avatar_url || '',
        sender_verified: currentUser.is_verified,
        sender_premium: currentUser.is_premium,
        sender_decoration: currentUser.avatar_decoration || 'none',
        type: (payload.type || 'text') as ChatMessage['type'],
        content: String(payload.content || ''),
        media_url: String(payload.media_url || ''),
        media_name: String(payload.media_name || ''),
        media_mime: String(payload.media_mime || ''),
        media_size: Number(payload.media_size) || 0,
        media_duration: Number(payload.media_duration) || 0,
        reply_to_id: payload.reply_to_id || null,
        reply_preview: payload._replyPreview || null,
        forwarded_from_id: payload.forwarded_from_id || null,
        forwarded_from_name: String(payload.forwarded_from_name || ''),
        metadata: { ...(payload.metadata || {}), clientMsgId },
        poll: null,
        is_pinned: false,
        is_edited: false,
        deleted_for_all: false,
        scheduled_for: payload.scheduled_for || null,
        views_count: 0,
        reactions: [],
        is_read: false,
        client_msg_id: clientMsgId,
        local_status: 'sending',
        created_at: nowIso,
        updated_at: nowIso,
      };

      setMessagesByChat((prev) => ({
        ...prev,
        [chatId]: [...(prev[chatId] || []), optimistic],
      }));

      setChats((prev) =>
        prev.map((c) =>
          c.id === chatId
            ? {
                ...c,
                draft_text: '',
                last_message: {
                  id: tempId,
                  type: optimistic.type,
                  content: optimistic.content || `[${optimistic.type}]`,
                  sender_id: currentUser.id,
                  sender_name: currentUser.full_name,
                  created_at: nowIso,
                  is_read: false,
                },
                updated_at: nowIso,
              }
            : c
        )
      );

      if (currentUser.send_sound !== false && currentUser.notif_sound !== false) {
        nexAudio.playSendSound();
      }

      const cleanPayload = { ...payload };
      delete cleanPayload._replyPreview;
      return dispatchOptimisticMessage(chatId, clientMsgId, tempId, cleanPayload);
    },
    [currentUser, dispatchOptimisticMessage]
  );

  const retryOptimisticMessage = useCallback(
    async (chatId: number, clientMsgId: string) => {
      const queued = failedPayloadsRef.current.get(clientMsgId);
      if (!queued) return;
      const existing = (messagesByChat[chatId] || []).find((m) => m.client_msg_id === clientMsgId);
      const tempId = existing?.id ?? -Date.now();
      setMessagesByChat((prev) => ({
        ...prev,
        [chatId]: (prev[chatId] || []).map((m) =>
          m.client_msg_id === clientMsgId ? { ...m, local_status: 'sending' } : m
        ),
      }));
      try {
        await dispatchOptimisticMessage(chatId, clientMsgId, tempId, queued.payload);
      } catch (err) {
        showToastError(err);
      }
    },
    [dispatchOptimisticMessage, messagesByChat, showToastError]
  );

  // Auto-flush failed/offline queued messages when network returns
  useEffect(() => {
    if (!isOnline || !currentUser || failedPayloadsRef.current.size === 0) return;
    const entries = Array.from(failedPayloadsRef.current.entries());
    for (const [cid] of entries) {
      const q = failedPayloadsRef.current.get(cid);
      if (q) retryOptimisticMessage(q.chatId, cid).catch(() => {});
    }
  }, [isOnline, currentUser?.id]);

  const openPrivateChatWith = async (userId: number) => {
    try {
      const res = await apiFetch('/api/chats/private', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      await loadChats();
      setSelectedChatId(res.chat.id);
      setActiveTab('chats');
    } catch (err) {
      showToastError(err);
    }
  };

  const openSavedMessages = async () => {
    try {
      const res = await apiFetch('/api/chats/saved');
      if (res?.chat?.id) {
        await loadChats();
        setSelectedChatId(res.chat.id);
        setActiveTab('chats');
      }
    } catch (err) {
      showToastError(err);
    }
  };

  const startCall = async (calleeId: number, callType: 'audio' | 'video', chatId?: number) => {
    setCallErrorToast('');
    try {
      const res = await apiFetch('/api/calls', {
        method: 'POST',
        body: JSON.stringify({ calleeId, callType, chatId }),
      });
      const prof = await apiFetch(`/api/users/${calleeId}`);
      setActiveCall({
        callId: res.callId,
        direction: 'outgoing',
        callType,
        peer: prof.profile,
      });
    } catch (err: any) {
      showToastError(err);
    }
  };

  const handleSwitchAccount = async (userId: number) => {
    setShowAccountMenu(false);
    try {
      const data = await apiFetch('/api/auth/switch', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      if (data.token !== undefined) {
        setInMemoryToken(data.token || null);
      }
      setSelectedChatId(null);
      setMessagesByChat({});
      setCurrentUser(data.user);
      setAccounts(data.accounts || []);
      setAccountDeleted(false);
      try { localStorage.removeItem('nex-account-deleted'); } catch {}
    } catch (err) {
      showToastError(err);
      setAccounts((prev) => prev.filter((account) => account.id !== userId));
      await loadMe();
    }
  };

  const handleRemoveAccount = async (userId: number) => {
    try {
      const data = await apiFetch('/api/auth/remove-account', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      if ('token' in data) {
        setInMemoryToken(data.token || null);
      }
      setSelectedChatId(null);
      setMessagesByChat({});
      setCurrentUser(data.user || null);
      setAccounts(data.accounts || []);
    } catch (err) {
      showToastError(err);
      loadMe();
    }
  };

  const handleLogout = async () => {
    try {
      const data = await apiFetch('/api/auth/logout', { method: 'POST' });
      setInMemoryToken(data.token || null);
      setSelectedChatId(null);
      setMessagesByChat({});
      setCurrentUser(data.user || null);
      setAccounts(data.accounts || []);
    } catch (err) {
      showToastError(err);
      setInMemoryToken(null);
      setCurrentUser(null);
    }
  };

  const filteredChats = useMemo(() => {
    return chats.filter((c) => {
      if (isUnavailablePrivateChat(c)) return false;
      if (chatFilter === 'archived') return c.is_archived;
      if (c.is_archived) return false;
      if (chatFilter === 'unread') return c.unread_count > 0;
      if (chatFilter === 'groups') return c.type === 'group';
      if (chatFilter === 'channels') return c.type === 'channel';
      return true;
    });
  }, [chats, chatFilter]);

  const selectedChat = useMemo(
    () => chats.find((c) => c.id === selectedChatId && !isUnavailablePrivateChat(c)) || null,
    [chats, selectedChatId]
  );

  useEffect(() => {
    if (selectedChatId === null) return;
    const selected = chats.find((c) => c.id === selectedChatId);
    if (selected && isUnavailablePrivateChat(selected)) setSelectedChatId(null);
  }, [chats, selectedChatId]);
  const totalUnreadChats = chats.filter((c) => !c.is_archived && c.unread_count > 0).length;
  const unreadNotificationCount = notifications.filter((item) => !Boolean(item.is_read)).length;
  const visibleNotifications = notifications
    .filter((item) => notificationFilter === 'all' || !Boolean(item.is_read))
    .slice()
    .sort((a, b) => {
      const aTime = Date.parse(String(a.created_at || '')) || 0;
      const bTime = Date.parse(String(b.created_at || '')) || 0;
      return bTime - aTime || Number(b.id) - Number(a.id);
    });

  if (bootLoading || showBootSplash) {
    return (
      <div className={"nex-claude-loading-screen min-h-screen flex items-center justify-center " + (bootLoading ? "is-loading" : "is-exiting")} aria-label="NEX loading">
        <div className="nex-boot-brand flex flex-col items-center gap-4">
          <img src="/src/assets/images/nex_brand_icon_1796191767035.jpg" alt="NEX" className="nex-boot-logo w-20 h-20 rounded-[26px]" />
          <span className="nex-boot-wordmark font-display text-lg font-black tracking-[.34em]">NEX</span>
          <span className="nex-boot-caption text-xs font-medium tracking-[.16em]">YOUR SPACE. YOUR FLOW.</span>
        </div>
      </div>
    );
  }

  if (accountDeleted && !addAccountMode) {
    return (
      <div className="nex-deleted-account-screen relative flex min-h-[100dvh] w-full flex-col items-center justify-between overflow-hidden px-6 py-8 text-white">
        <div className="nex-deleted-account-stars pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative z-10 flex flex-1 flex-col items-center justify-center text-center">
          <div className="mb-6 grid h-20 w-20 place-items-center rounded-[28px] border border-white/15 bg-white/[0.06] text-3xl">✦</div>
          <p className="text-[10px] font-bold tracking-[.28em] text-white/40">NEX ACCOUNT</p>
          <h1 className="mt-4 text-2xl font-black">Ваш аккаунт был удалён</h1>
          <p className="mt-3 max-w-xs text-sm leading-relaxed text-white/55">Этот аккаунт был удалён администратором. Вы можете создать новый аккаунт и снова пользоваться NEX.</p>
        </div>
        <button type="button" onClick={() => setAddAccountMode(true)} className="relative z-10 min-h-14 w-full max-w-md rounded-2xl bg-white px-5 py-4 text-sm font-black text-black transition active:scale-[.98]">Создать новый аккаунт</button>
      </div>
    );
  }

  if (!currentUser || addAccountMode) {
    return (
      <AuthScreen
        isAddAccountMode={addAccountMode}
        initialMode={accountDeleted ? 'register' : 'login'}
        onCancelAddAccount={() => setAddAccountMode(false)}
        initialLang={currentUser?.language || 'en'}
        onAuthenticated={(user, accs) => {
          setAddAccountMode(false);
          setSelectedChatId(null);
          setMessagesByChat({});
          setCurrentUser(user);
          setAccounts(accs);
          setAccountDeleted(false);
          try { localStorage.removeItem('nex-account-deleted'); } catch {}
          setActiveTab('chats');
        }}
      />
    );
  }

  // The chat detail view owns the full bottom edge; render no app dock while a conversation is open.
  const hideMobileBottomNav = activeTab === 'dep' || (activeTab === 'chats' && selectedChatId !== null);

  // Contacts are a Chats sub-screen, matching the supplied prototype's compact dock.
  const navItems: { id: MainTab; label: string; icon: React.FC<{ className?: string }>; badge?: number }[] = [
    { id: 'chats', label: t(currentUser.language, 'chats'), icon: MessageSquare, badge: totalUnreadChats },
    { id: 'dep', label: 'Quiz', icon: Gamepad2 },
    { id: 'profile', label: t(currentUser.language, 'profile'), icon: UserCircle2 },
  ];
  if (isAuthorizedAdmin) {
    navItems.push({ id: 'admin', label: t(currentUser.language, 'adminPanel'), icon: Shield });
  }

  return (
    <div className={`nex-app-shell nex-claude-workspace relative h-[100dvh] min-h-[100dvh] w-full flex flex-col overflow-hidden ${activeTab === 'chats' && selectedChat ? 'has-active-chat' : ''}`}>

      {!isOnline && (
        <div className="relative z-20 bg-amber-500 text-slate-950 text-xs font-semibold px-4 py-1.5 flex items-center justify-center gap-2 shrink-0">
          <WifiOff className="w-3.5 h-3.5" />
          Offline Mode — Queued messages will retry when reconnected
        </div>
      )}

      {callErrorToast && (
        <div className="fixed top-4 right-4 z-50 rounded-2xl bg-rose-600/95 backdrop-blur-md text-white px-4 py-2.5 text-xs font-medium shadow-xl border border-rose-400/30">
          {callErrorToast}
        </div>
      )}

      {/* Main Workspace */}
      <div className="relative z-10 flex-1 flex min-h-0 overflow-hidden">
        {/* Desktop Rail + Mobile Main List (Telegram iOS IMG_5919 Style) */}
        {activeTab === 'chats' && (
          <aside
            className={`${
              selectedChat ? 'hidden md:flex' : 'flex'
            } nex-chat-list-pane w-full md:w-[360px] lg:w-[390px] flex-col border-r border-black/10 dark:border-white/10 bg-[#FFFFFF] dark:bg-[#000000] shrink-0 h-full min-h-0`}
          >
            {/* Top iOS Header */}
            <div className="nex-chats-list-header nex-claude-chats-header px-4 pt-3 pb-2 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setEditChatsMode((prev) => !prev);
                    setSelectedChatIdsForEdit([]);
                  }}
                  className="px-3.5 h-8 rounded-full bg-[#E5E5EA] dark:bg-[#1C1C1E] text-[13px] font-medium text-slate-900 dark:text-white hover:opacity-85 transition"
                >
                  {editChatsMode ? t(currentUser.language, 'done') : t(currentUser.language, 'edit')}
                </button>
              </div>

              <div className="relative flex items-center justify-center">
                <button
                  onClick={() => setShowAccountMenu(!showAccountMenu)}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-full hover:bg-black/5 dark:hover:bg-white/10 transition"
                >
                  <span className="font-display font-semibold text-[17px] tracking-tight">
                    {t(currentUser.language, 'chats')}
                  </span>
                  {currentUser.emoji_status && <span className="text-base leading-none">{currentUser.emoji_status}</span>}
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                </button>

                {showAccountMenu && (
                  <div className="nex-claude-account-menu absolute top-full mt-1.5 w-64 rounded-2xl nex-glass-floating p-2 z-40 space-y-1">
                    <div className="px-2 pt-1 pb-2 border-b border-white/10">
                      <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Emoji status</div>
                      <div className="grid grid-cols-8 gap-1">
                        {['😀','🔥','🚀','✨','💙','🎯','🌙','👑','💻','🎧','⚡','🌟','🫶','📚','🎮','☕'].map((emoji) => (
                          <button key={emoji} type="button" aria-label={`Set status ${emoji}`} onClick={async () => {
                            try {
                              await apiFetch('/api/me', { method: 'PATCH', body: JSON.stringify({ emoji_status: emoji }) });
                              await loadMe();
                              setShowAccountMenu(false);
                            } catch (err) { showToastError(err); }
                          }} className={`h-8 rounded-lg text-lg hover:bg-white/10 ${currentUser.emoji_status === emoji ? 'bg-white/15' : ''}`}>{emoji}</button>
                        ))}
                      </div>
                      <button type="button" onClick={async () => {
                        try {
                          await apiFetch('/api/me', { method: 'PATCH', body: JSON.stringify({ emoji_status: '' }) });
                          await loadMe();
                          setShowAccountMenu(false);
                        } catch (err) { showToastError(err); }
                      }} className="mt-1 w-full rounded-lg px-2 py-1.5 text-left text-[11px] text-slate-400 hover:bg-white/10">Remove emoji status</button>
                    </div>
                    {accounts.map((acc) => (
                      <button
                        key={acc.id}
                        onClick={() => (acc.is_active ? setShowAccountMenu(false) : handleSwitchAccount(acc.id))}
                        className="w-full flex items-center justify-between gap-2 p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-left"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar name={acc.full_name} src={acc.avatar_url} size="xs" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">{acc.full_name}</div>
                            <div className="text-[10px] text-slate-500 dark:text-zinc-400">@{acc.username}</div>
                          </div>
                        </div>
                        {acc.is_active && <Check className="w-4 h-4 text-[#007AFF] shrink-0" />}
                      </button>
                    ))}
                    <button
                      onClick={() => {
                        setShowAccountMenu(false);
                        setAddAccountMode(true);
                      }}
                      className="w-full p-2 rounded-xl text-xs font-semibold text-[#007AFF] hover:bg-[#007AFF]/10 flex items-center gap-2"
                    >
                      <Plus className="w-4 h-4" /> {t(currentUser.language, 'addAccount')}
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setActiveTab('contacts')}
                  className="w-8 h-8 rounded-full bg-[#E5E5EA] dark:bg-[#1C1C1E] flex items-center justify-center text-slate-800 dark:text-white hover:opacity-85 transition"
                  title="Contacts"
                  aria-label="Open contacts"
                >
                  <Users className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setShowCommunityModal(true)}
                  className="w-8 h-8 rounded-full bg-[#E5E5EA] dark:bg-[#1C1C1E] flex items-center justify-center text-slate-800 dark:text-white hover:opacity-85 transition"
                  title="New Group or Channel"
                  aria-label="Create group or channel"
                >
                  <SquarePen className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Stories Tray */}
            <StoriesBar
              currentUser={currentUser}
              feeds={storyFeeds}
              archivedCount={archivedStories.length}
              onCreateStory={() => setShowStoryCreator(true)}
              onOpenFeed={(idx) => setViewerFeedIdx(idx)}
              onOpenArchived={() => setShowArchivedModal(true)}
            />

            {/* iOS Pill Search & Folder Tabs */}
            <div className="nex-claude-inbox-filters px-3.5 pt-2 pb-2 space-y-2 border-b border-black/10 dark:border-white/10 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 dark:text-zinc-500 absolute left-3.5 top-2.5" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder={t(currentUser.language, 'searchSettings')}
                  className="w-full h-9 pl-9 pr-8 rounded-full bg-[#E5E5EA]/85 dark:bg-[#1C1C1E] text-[14px] placeholder:text-slate-500 dark:placeholder:text-zinc-500 focus:outline-none"
                />
                {searchText && (
                  <button onClick={() => setSearchText('')} className="absolute right-2.5 top-2 text-slate-400">
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {!searchText && (
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5 text-[13px] font-medium">
                  {(
                    [
                      ['all', t(currentUser.language, 'allChats')],
                      ['unread', t(currentUser.language, 'unread')],
                      ['groups', t(currentUser.language, 'groups')],
                      ['channels', t(currentUser.language, 'channels')],
                      ['archived', t(currentUser.language, 'archived')],
                    ] as const
                  ).map(([id, label]) => {
                    const unreadInFolder =
                      id === 'unread' ? totalUnreadChats : id === 'archived' ? chats.filter((c) => c.is_archived).length : 0;
                    return (
                      <button
                        key={id}
                        onClick={() => setChatFilter(id)}
                        className={`px-3 py-1 rounded-full whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors ${
                          chatFilter === id
                            ? 'bg-[#E5E5EA] dark:bg-[#2C2C2E] text-slate-950 dark:text-white font-semibold'
                            : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
                        }`}
                      >
                        <span>{label}</span>
                        {unreadInFolder > 0 && (
                          <span className="px-1.5 min-w-[18px] h-[18px] rounded-full bg-[#8E8E93]/35 text-[11px] font-mono-nums flex items-center justify-center">
                            {unreadInFolder}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bulk Edit Bar */}
            {editChatsMode && selectedChatIdsForEdit.length > 0 && (
              <div className="px-3 py-2 bg-[#F2F2F7] dark:bg-[#1C1C1E] border-b border-black/10 dark:border-white/10 flex items-center justify-between text-xs shrink-0">
                <span className="font-semibold">{selectedChatIdsForEdit.length} selected</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      await Promise.all(
                        selectedChatIdsForEdit.map((cid) =>
                          apiFetch(`/api/chats/${cid}/preferences`, {
                            method: 'PATCH',
                            body: JSON.stringify({ is_archived: true }),
                          })
                        )
                      );
                      setSelectedChatIdsForEdit([]);
                      setEditChatsMode(false);
                      loadChats();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#007AFF] text-white font-medium"
                  >
                    Archive
                  </button>
                  <button
                    onClick={async () => {
                      await Promise.all(
                        selectedChatIdsForEdit.map((cid) =>
                          apiFetch(`/api/chats/${cid}/preferences`, {
                            method: 'PATCH',
                            body: JSON.stringify({ is_muted: true }),
                          })
                        )
                      );
                      setSelectedChatIdsForEdit([]);
                      setEditChatsMode(false);
                      loadChats();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#2C2C2E] text-white font-medium"
                  >
                    Mute
                  </button>
                  <button
                    onClick={async () => {
                      await Promise.all(
                        selectedChatIdsForEdit.map((cid) =>
                          apiFetch(`/api/chats/${cid}`, { method: 'DELETE' }).catch(() => {})
                        )
                      );
                      setSelectedChatIdsForEdit([]);
                      setEditChatsMode(false);
                      loadChats();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-rose-500 text-white font-medium"
                  >
                    Delete
                  </button>
                </div>
              </div>
            )}

            {/* Chat List or Global Search Results */}
            <div className="flex-1 overflow-y-auto divide-y divide-black/[0.06] dark:divide-white/[0.07]">
              {searchText.trim() && globalResults ? (
                <div className="space-y-4 p-3">
                  {globalResults.users?.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-400 px-2 uppercase">Users</div>
                      {globalResults.users.map((u: PublicUser) => (
                        <button
                          key={u.id}
                          onClick={() => openPrivateChatWith(u.id)}
                          className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 text-left"
                        >
                          <Avatar name={u.full_name} src={u.avatar_url} size="sm" online={u.online} />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold truncate">{u.full_name}</div>
                            <div className="text-xs text-slate-500 dark:text-zinc-400">@{u.username}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {globalResults.channels?.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-400 px-2 uppercase">Public Channels & Groups</div>
                      {globalResults.channels.map((ch: any) => (
                        <button
                          key={ch.id}
                          onClick={async () => {
                            try {
                              await apiFetch(`/api/chats/${ch.id}/subscribe`, { method: 'POST' });
                              await loadChats();
                              setSelectedChatId(ch.id);
                              setSearchText('');
                            } catch (err) {
                              showToastError(err);
                            }
                          }}
                          className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 text-left text-sm"
                        >
                          <span className="font-semibold truncate">{ch.title}</span>
                          <span className="text-[#007AFF] text-xs font-semibold shrink-0">{ch.is_member ? 'Open' : 'Join'}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {globalResults.messages?.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-400 px-2 uppercase">Messages</div>
                      {globalResults.messages.map((m: any) => (
                        <button
                          key={m.id}
                          onClick={() => {
                            setSelectedChatId(m.chat_id);
                            setSearchText('');
                          }}
                          className="w-full p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 text-left"
                        >
                          <div className="text-xs font-semibold text-[#007AFF]">{m.chat_title || m.sender_name}</div>
                          <div className="text-xs text-slate-600 dark:text-zinc-300 truncate">{m.content}</div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : filteredChats.length === 0 ? (
                <div className="text-center py-12 px-4 space-y-2 border-none">
                  <p className="text-sm font-semibold text-slate-400">No conversations in this view</p>
                  <button
                    onClick={() => setActiveTab('contacts')}
                    className="text-xs text-[#007AFF] font-semibold hover:underline"
                  >
                    Find people in Contacts
                  </button>
                </div>
              ) : (
                filteredChats.map((chat) => {
                  const isSelected = chat.id === selectedChatId;
                  const isChecked = selectedChatIdsForEdit.includes(chat.id);
                  const typing = (typingByChat[chat.id] || []).length > 0;
                  return (
                    <div
                      key={chat.id}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setChatContextMenu(chat);
                      }}
                      onTouchStart={() => {
                        chatLongPressTimerRef.current = window.setTimeout(() => {
                          setChatContextMenu(chat);
                        }, 460);
                      }}
                      onTouchMove={() => {
                        if (chatLongPressTimerRef.current) clearTimeout(chatLongPressTimerRef.current);
                      }}
                      onTouchEnd={() => {
                        if (chatLongPressTimerRef.current) clearTimeout(chatLongPressTimerRef.current);
                      }}
                      className={`nex-chat-list-row nex-claude-chat-list-row group flex items-center gap-3 px-3.5 py-2.5 cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#007AFF]/12 dark:bg-[#1C1C1E]'
                          : 'hover:bg-black/[0.03] dark:hover:bg-[#1C1C1E]/60'
                      }`}
                      onClick={() => {
                        if (editChatsMode) {
                          setSelectedChatIdsForEdit((prev) =>
                            prev.includes(chat.id) ? prev.filter((id) => id !== chat.id) : [...prev, chat.id]
                          );
                          return;
                        }
                        setSelectedChatId(chat.id);
                      }}
                    >
                      {editChatsMode && (
                        <div
                          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                            isChecked ? 'bg-[#007AFF] border-[#007AFF] text-white' : 'border-slate-400/60'
                          }`}
                        >
                          {isChecked && <Check className="w-3.5 h-3.5" />}
                        </div>
                      )}
                      <Avatar
                        name={chat.title}
                        src={chat.avatar_url}
                        size="md"
                        online={chat.peer?.online}
                        decoration={chat.peer?.avatar_decoration}
                        isSaved={chat.type === 'saved'}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="font-semibold text-[15px] tracking-tight truncate">{chat.title}</span>
                            {chat.peer?.emoji_status && <span className="text-xs shrink-0">{chat.peer.emoji_status}</span>}
                            {chat.is_muted && <VolumeX className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 shrink-0" />}
                          </div>
                          <div className="flex items-center gap-1 text-[12px] font-mono-nums text-slate-400 dark:text-zinc-500 shrink-0">
                            {chat.last_message?.sender_id === currentUser.id &&
                              (chat.last_message.is_read ? (
                                <CheckCheck className="w-3.5 h-3.5 text-[#34C759]" />
                              ) : (
                                <Check className="w-3.5 h-3.5 text-[#34C759]" />
                              ))}
                            <span>
                              {chat.last_message ? formatNexTime(chat.last_message.created_at) : ''}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <p className="text-[13px] text-slate-500 dark:text-zinc-400 truncate">
                            {typing ? (
                              <span className="text-[#007AFF]">typing...</span>
                            ) : chat.draft_text ? (
                              <span>
                                <span className="text-[#FF3B30] font-medium">Draft: </span>
                                {chat.draft_text}
                              </span>
                            ) : chat.last_message ? (
                              chat.last_message.content || `[${chat.last_message.type}]`
                            ) : (
                              chat.description || 'No messages yet'
                            )}
                          </p>
                          <div className="flex items-center gap-1 shrink-0">
                            {chat.is_pinned && chat.unread_count === 0 && (
                              <Pin className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 rotate-45" />
                            )}
                            {chat.unread_count > 0 && (
                              <span
                                className={`px-1.5 min-w-[20px] h-5 rounded-full text-white text-[11px] font-mono-nums font-semibold flex items-center justify-center ${
                                  chat.is_muted ? 'bg-[#8E8E93]' : 'bg-[#007AFF]'
                                }`}
                              >
                                {chat.unread_count}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {/* Right / Main Stage */}
        <main className={`nex-screen-transition flex-1 flex flex-col min-w-0 min-h-0 overflow-x-hidden ${activeTab === 'chats' && !selectedChat ? 'hidden md:flex' : 'flex'}`}>
          {activeTab === 'chats' && selectedChat ? (
            <ChatView
              chat={selectedChat}
              messages={messagesByChat[selectedChat.id] || []}
              allChats={chats}
              currentUser={currentUser}
              typingUserIds={typingByChat[selectedChat.id] || []}
              onBack={() => setSelectedChatId(null)}
              onRefreshChats={loadChats}
              onRefreshMessages={loadMessages}
              onRefreshUser={loadMe}
              onSendMessage={sendMessageOptimistic}
              onRetryMessage={retryOptimisticMessage}
              initialCustomizePanel={chatOpenCustomizePanel}
              onClearCustomizePanel={() => setChatOpenCustomizePanel(null)}
              onStartCall={(peerId, type, cid) => startCall(peerId, type, cid)}
              onOpenUserProfile={(uid) => setProfileModalUserId(uid)}
              wsSend={wsSend}
            />
          ) : activeTab === 'chats' ? (
            <div className="nex-claude-inbox-empty flex-1 flex flex-col items-center justify-center text-center p-8 bg-[#F2F2F7] dark:bg-[#000000]">
              <div className="nex-claude-inbox-empty-card tg-surface rounded-3xl p-8 max-w-sm flex flex-col items-center shadow-sm">
                <img
                  src="/src/assets/images/nex_brand_icon_1796191767035.jpg"
                  alt="NEX"
                  className="w-16 h-16 rounded-2xl mb-4"
                />
                <h2 className="font-display text-lg font-bold">Select a chat to start messaging</h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1.5">
                  Send real-time messages, voice & circular video notes, share stories, or start a live call.
                </p>
              </div>
            </div>
          ) : activeTab === 'contacts' ? (
            <ContactsView
              currentUser={currentUser}
              onStartChat={openPrivateChatWith}
              onOpenChat={(cid) => {
                loadChats();
                setSelectedChatId(cid);
                setActiveTab('chats');
              }}
              onStartCall={(uid, type) => startCall(uid, type)}
              onOpenProfile={(uid) => setProfileModalUserId(uid)}
            />
          ) : activeTab === 'dep' ? (
            <NEXQuizView key={currentUser.id} userId={currentUser.id} onExit={() => setActiveTab('chats')} />
          ) : activeTab === 'profile' ? (
            <SettingsView
              currentUser={currentUser}
              accounts={accounts}
              onRefreshMe={loadMe}
              onAddAccount={() => setAddAccountMode(true)}
              onSwitchAccount={handleSwitchAccount}
              onRemoveAccount={handleRemoveAccount}
              onLogout={handleLogout}
              onOpenStore={(sec) => setStoreModalConfig({ open: true, section: sec, recipientId: null })}
              onOpenMyProfile={() => setProfileModalUserId(currentUser.id)}
              onOpenSavedMessages={openSavedMessages}
              onOpenChatFolders={() => {
                setSelectedChatId(null);
                setActiveTab('chats');
              }}
            />
          ) : activeTab === 'admin' && isAuthorizedAdmin ? (
            <AdminPanel currentUser={currentUser} />
          ) : null}
        </main>
      </div>

      {/* Shared full-width NEX bottom navigation */}
      {!hideMobileBottomNav && createPortal(
        <nav
          aria-label="Primary Navigation"
          className="nex-bottom-nav-dock"
          style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id || (activeTab === 'contacts' && item.id === 'chats');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id !== 'chats') setSelectedChatId(null);
                }}
                aria-current={active ? 'page' : undefined}
                className={`nex-bottom-nav-item ${active ? 'is-active' : ''}`}
              >
                <span className="nex-bottom-nav-icon">
                  {item.id === 'profile' ? (
                    <Avatar name={currentUser.full_name} src={currentUser.avatar_url} size="xs" className="nex-bottom-nav-avatar" />
                  ) : (
                    <Icon className="w-[21px] h-[21px]" />
                  )}
                  {item.badge && item.badge > 0 ? (
                    <span className="nex-bottom-nav-badge">{item.badge > 99 ? '99+' : item.badge}</span>
                  ) : null}
                </span>
                <span className="nex-bottom-nav-label">{item.label}</span>
              </button>
            );
          })}
        </nav>,
        document.body
      )}

      {/* Telegram-Style Centered Blurred Contextual Chat Menu (Long-Press or Right-Click) */}
      {chatContextMenu && (
        <div
          className="nex-claude-chat-context-overlay fixed inset-0 z-50 bg-black/65 backdrop-blur-xl flex items-center justify-center p-4"
          onClick={() => setChatContextMenu(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="nex-claude-chat-context-panel w-full max-w-[340px] flex flex-col gap-3 nex-pop-animate"
          >
            {/* Chat Preview Card */}
            <div className="rounded-[22px] overflow-hidden bg-white dark:bg-[#1C1C1E] border border-black/10 dark:border-white/15 shadow-2xl">
              <div className="px-3.5 py-2.5 border-b border-black/10 dark:border-white/10 flex items-center gap-2.5">
                <Avatar
                  name={chatContextMenu.title}
                  src={chatContextMenu.avatar_url}
                  size="sm"
                  isSaved={chatContextMenu.type === 'saved'}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold truncate">{chatContextMenu.title}</div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                    {chatContextMenu.type === 'saved'
                      ? 'Personal Cloud Storage'
                      : chatContextMenu.type === 'private'
                      ? chatContextMenu.peer?.online
                        ? 'online'
                        : 'private chat'
                      : `${chatContextMenu.member_count} members`}
                  </div>
                </div>
              </div>
              <div className="p-3 bg-[#E5E5EA]/50 dark:bg-[#0D0D10] space-y-2">
                <div className="max-w-[85%] px-3 py-2 rounded-2xl rounded-bl-sm bg-white dark:bg-[#2C2C2E] text-[12px] shadow-sm">
                  {chatContextMenu.last_message?.content || chatContextMenu.description || 'Tap below to customize or manage this chat'}
                </div>
                <div className="ml-auto max-w-[75%] px-3 py-1.5 rounded-2xl rounded-br-sm bg-[var(--nex-accent)] text-white text-[11px]">
                  Preview · Ready to edit appearance
                </div>
              </div>
            </div>

            {/* Action Sheet List */}
            <div className="rounded-[20px] bg-white/95 dark:bg-[#1C1C1E]/95 border border-black/10 dark:border-white/15 shadow-2xl divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden text-[14px]">
              <button
                onClick={() => {
                  const targetId = chatContextMenu.id;
                  setChatContextMenu(null);
                  setSelectedChatId(targetId);
                  setActiveTab('chats');
                  setChatOpenCustomizePanel('theme');
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5"
              >
                <span>{t(currentUser.language, 'customizeChat')}</span>
                <Palette className="w-4 h-4 text-[var(--nex-accent)]" />
              </button>
              <button
                onClick={() => {
                  const targetId = chatContextMenu.id;
                  setChatContextMenu(null);
                  setSelectedChatId(targetId);
                  setActiveTab('chats');
                  setChatOpenCustomizePanel('wallpaper');
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5"
              >
                <span>{t(currentUser.language, 'changeWallpaper')}</span>
                <ImageIcon className="w-4 h-4 text-sky-400" />
              </button>
              <button
                onClick={() => {
                  const targetId = chatContextMenu.id;
                  setChatContextMenu(null);
                  setSelectedChatId(targetId);
                  setActiveTab('chats');
                  setChatOpenCustomizePanel('colors');
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5"
              >
                <span>{t(currentUser.language, 'changeChatColors')}</span>
                <Palette className="w-4 h-4 text-emerald-400" />
              </button>
              <button
                onClick={() => {
                  const targetId = chatContextMenu.id;
                  setChatContextMenu(null);
                  setSelectedChatId(targetId);
                  setActiveTab('chats');
                  setChatOpenCustomizePanel('bubbles');
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5"
              >
                <span>{t(currentUser.language, 'changeBubbleStyle')}</span>
                <Shapes className="w-4 h-4 text-amber-400" />
              </button>
              <button
                onClick={async () => {
                  try {
                    await apiFetch(`/api/chats/${chatContextMenu.id}/preferences`, {
                      method: 'PATCH',
                      body: JSON.stringify({ is_muted: !chatContextMenu.is_muted }),
                    });
                    setChatContextMenu(null);
                    loadChats();
                  } catch (err) {
                    showToastError(err);
                  }
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5"
              >
                <span>{chatContextMenu.is_muted ? 'Unmute' : 'Mute'}</span>
                <VolumeX className="w-4 h-4 text-slate-400" />
              </button>
              <button
                onClick={async () => {
                  try {
                    await apiFetch(`/api/chats/${chatContextMenu.id}/preferences`, {
                      method: 'PATCH',
                      body: JSON.stringify({ is_pinned: !chatContextMenu.is_pinned }),
                    });
                    setChatContextMenu(null);
                    loadChats();
                  } catch (err) {
                    showToastError(err);
                  }
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5"
              >
                <span>{chatContextMenu.is_pinned ? 'Unpin' : 'Pin'}</span>
                <Pin className="w-4 h-4 text-slate-400" />
              </button>
              <button
                onClick={async () => {
                  try {
                    await apiFetch(`/api/chats/${chatContextMenu.id}/preferences`, {
                      method: 'PATCH',
                      body: JSON.stringify({ is_archived: !chatContextMenu.is_archived }),
                    });
                    setChatContextMenu(null);
                    loadChats();
                  } catch (err) {
                    showToastError(err);
                  }
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5"
              >
                <span>{chatContextMenu.is_archived ? 'Unarchive' : 'Archive'}</span>
                <Archive className="w-4 h-4 text-slate-400" />
              </button>
              <button
                onClick={async () => {
                  try {
                    await apiFetch(`/api/chats/${chatContextMenu.id}/preferences`, {
                      method: 'PATCH',
                      body: JSON.stringify({ marked_unread: !chatContextMenu.marked_unread }),
                    });
                    setChatContextMenu(null);
                    loadChats();
                  } catch (err) {
                    showToastError(err);
                  }
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5"
              >
                <span>{chatContextMenu.marked_unread ? 'Mark Read' : 'Mark Unread'}</span>
                <MailOpen className="w-4 h-4 text-slate-400" />
              </button>
              {chatContextMenu.type !== 'saved' && (
                <button
                  onClick={async () => {
                    try {
                      await apiFetch(`/api/chats/${chatContextMenu.id}`, { method: 'DELETE' });
                      if (selectedChatId === chatContextMenu.id) setSelectedChatId(null);
                      setChatContextMenu(null);
                      loadChats();
                    } catch (err) {
                      showToastError(err);
                    }
                  }}
                  className="w-full px-4 py-2.5 flex items-center justify-between text-[#FF3B30] hover:bg-rose-500/10"
                >
                  <span>Delete</span>
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Notifications Drawer */}
      {showNotifDrawer && (
        <div className="nex-claude-notif-overlay fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex justify-end" onClick={() => setShowNotifDrawer(false)}>
          <div onClick={(e) => e.stopPropagation()} className="nex-claude-notif-panel w-full max-w-sm h-full nex-glass-floating border-l border-slate-200 dark:border-white/10 p-5 flex flex-col min-h-0">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-white/10">
              <h3 className="font-display font-bold">Notifications</h3>
              <div className="flex items-center gap-2">
                <button type="button" disabled={unreadNotificationCount === 0} onClick={async () => {
                  try {
                    await apiFetch('/api/notifications/read', { method: 'POST', body: JSON.stringify({}) });
                    setNotifications((prev) => prev.map((item) => ({ ...item, is_read: 1 })));
                  } catch (err) { showToastError(err); }
                }} className="text-xs text-cyan-400 disabled:opacity-40">Mark all read</button>
                <button type="button" aria-label="Close notifications" onClick={() => setShowNotifDrawer(false)}><X className="w-4 h-4" /></button>
              </div>
            </div>
            <div className="flex items-center gap-2 py-3">
              <button type="button" onClick={() => setNotificationFilter('all')} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${notificationFilter === 'all' ? 'bg-white/15 text-white' : 'text-slate-400'}`}>All</button>
              <button type="button" onClick={() => setNotificationFilter('unread')} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${notificationFilter === 'unread' ? 'bg-white/15 text-white' : 'text-slate-400'}`}>Unread {unreadNotificationCount > 0 ? `· ${unreadNotificationCount}` : ''}</button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-slate-200 dark:divide-white/5">
              {visibleNotifications.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-12">{notificationFilter === 'unread' ? 'No unread notifications.' : 'No notifications yet.'}</p>
              ) : (
                visibleNotifications.map((n) => (
                  <button type="button" key={n.id} onClick={async () => {
                    if (Boolean(n.is_read)) return;
                    try {
                      await apiFetch('/api/notifications/read', { method: 'POST', body: JSON.stringify({ id: n.id }) });
                      setNotifications((prev) => prev.map((item) => item.id === n.id ? { ...item, is_read: 1 } : item));
                    } catch (err) { showToastError(err); }
                  }} className={`block w-full py-3 space-y-1 text-left ${Boolean(n.is_read) ? 'opacity-65' : 'bg-cyan-400/[0.04]'}`}>
                    <div className="flex items-center gap-2"><span className="text-xs font-semibold">{n.title}</span>{!Boolean(n.is_read) && <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />}</div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{n.body}</p>
                    <div className="text-[10px] text-slate-400 font-mono-nums">{formatNexDateTime(n.created_at)}</div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Story Modals */}
      {showStoryCreator && (
        <StoryCreatorModal
          currentUser={currentUser}
          contacts={contactsList}
          onClose={() => setShowStoryCreator(false)}
          onPublished={loadStories}
        />
      )}

      {viewerFeedIdx !== null && storyFeeds[viewerFeedIdx] && (
        <StoryViewerModal
          feeds={storyFeeds}
          initialFeedIndex={viewerFeedIdx}
          currentUser={currentUser}
          onClose={() => setViewerFeedIdx(null)}
          onMutated={loadStories}
        />
      )}

      {showArchivedModal && (
        <div className="nex-claude-archive-overlay fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => setShowArchivedModal(false)}>
          <div onClick={(e) => e.stopPropagation()} className="nex-claude-archive-panel w-full max-w-md max-h-[80vh] overflow-y-auto rounded-2xl bg-[#13161E] border border-white/10 p-5 space-y-3 text-white">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold">Archived & Expired Stories</h3>
              <button onClick={() => setShowArchivedModal(false)}><X className="w-4 h-4" /></button>
            </div>
            {archivedStories.map((st) => (
              <div key={st.id} className="p-3 rounded-xl bg-[#0B0D12] border border-white/10 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold truncate">{st.text_content || st.caption || st.media_type}</div>
                  <div className="text-slate-400">{formatNexDate(st.created_at)}</div>
                </div>
                <button
                  onClick={async () => {
                    await apiFetch(`/api/stories/${st.id}`, { method: 'DELETE' });
                    loadStories();
                  }}
                  className="text-rose-400 shrink-0"
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Profile Modal */}
      {profileModalUserId !== null && (
        <ProfileModal
          userId={profileModalUserId}
          currentUserId={currentUser.id}
          onClose={() => setProfileModalUserId(null)}
          onStartChat={openPrivateChatWith}
          onStartCall={(uid, type) => startCall(uid, type)}
          onProfileUpdated={loadMe}
        />
      )}

      {/* Community Modal */}
      {showCommunityModal && (
        <CreateCommunityModal
          onClose={() => setShowCommunityModal(false)}
          onCreatedOrJoined={async (cid) => {
            await loadChats();
            setSelectedChatId(cid);
            setActiveTab('chats');
          }}
        />
      )}

      {/* Store Modal */}
      {storeModalConfig.open && createPortal(
        <StoreModal
          currentUser={currentUser}
          initialSection={storeModalConfig.section}
          preselectedRecipientId={storeModalConfig.recipientId}
          onClose={() => setStoreModalConfig({ open: false, section: 'stars', recipientId: null })}
          onRefreshUser={loadMe}
        />,
        document.body
      )}

      {/* WebRTC Call Overlay */}
      {activeCall && (
        <CallOverlay
          call={activeCall}
          wsSend={wsSend}
          wsListenerRef={callWsListenerRef}
          onClose={() => setActiveCall(null)}
        />
      )}
    </div>
  );
}
