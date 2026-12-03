import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Clock,
  Users,
  Ban,
  Trophy,
  Star,
  Gift,
  Coins,
  ShieldAlert,
  Megaphone,
  FileClock,
  Check,
  X,
  Sparkles,
  BadgeCheck,
  Search,
  Plus,
  Sliders,
  Hash,
  Box,
  Calendar,
  ShieldCheck,
  Trash2,
  KeyRound,
  AlertTriangle,
  Mail,
} from 'lucide-react';
import { apiFetch, uploadFileWithProgress } from '../lib/api';
import { Avatar } from './Avatar';
import { GiftCardVisual } from './GiftCardVisual';
import type { GiftModelType, SelfUser } from '../types';

interface AdminPanelProps {
  currentUser: SelfUser;
}

const GIFT_MODELS: GiftModelType[] = [
  'lotus',
  'crown',
  'helmet',
  'rose',
  'prism',
  'trophy',
  'lantern',
  'orb',
  'ring',
  'rocket',
  'crystal_heart',
  'phoenix',
];

const GIFT_COLLECTIONS = [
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
];

const MATERIAL_FINISHES = [
  'Sapphire Crystal',
  '24K Brushed Gold',
  'Matte Obsidian',
  'Holographic Prism',
  'Diamond Iridescent',
  'Platinum Sovereign',
  'Emerald Glass',
  'Neon Plasma',
];

const BACKDROP_STYLES = [
  'violet-nebula',
  'cyan-aurora',
  'golden-vault',
  'obsidian-starfield',
  'crimson-velvet',
  'emerald-prism',
  'prismatic-halo',
];

const ANIMATION_TYPES = ['spin', 'float', 'pulse', 'orbit', 'shimmer'] as const;

type AdminTab =
  | 'analytics'
  | 'pending'
  | 'users'
  | 'ban'
  | 'giveaways'
  | 'stars'
  | 'gifts'
  | 'economy'
  | 'communities'
  | 'moderation'
  | 'announcements'
  | 'settings'
  | 'audit'
  | 'emails'
  | 'quiz';

export const AdminPanel: React.FC<AdminPanelProps> = ({ currentUser }) => {
  const [tab, setTab] = useState<AdminTab>('analytics');

  const [overview, setOverview] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [pendingUsers, setPendingUsers] = useState<any[]>([]);
  const [resets, setResets] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('');

  // User Details & Password Reset
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [userDetails, setUserDetails] = useState<any>(null);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetReason, setResetReason] = useState('Administrator security reset');

  // Ban / Suspend tab state
  const [banTargetId, setBanTargetId] = useState<number>(0);
  const [banMode, setBanMode] = useState<'banned' | 'suspended' | 'approved'>('suspended');
  const [banDurationHours, setBanDurationHours] = useState<string>('24');
  const [banReason, setBanReason] = useState('');
  const [moderationHistory, setModerationHistory] = useState<any[]>([]);

  // Giveaways tab state
  const [giveaways, setGiveaways] = useState<any[]>([]);
  const [gwTitle, setGwTitle] = useState('');
  const [gwPrizeType, setGwPrizeType] = useState<'stars' | 'gift' | 'both'>('stars');
  const [gwStarsAmount, setGwStarsAmount] = useState('250');
  const [gwGiftId, setGwGiftId] = useState('');
  const [gwEligibility, setGwEligibility] = useState<'all' | 'premium' | 'selected'>('all');
  const [gwSelectedUsers, setGwSelectedUsers] = useState<number[]>([]);
  const [gwQuantity, setGwQuantity] = useState('1');

  // Give Stars tab state (with explicit Confirmation Modal)
  const [starsTargetId, setStarsTargetId] = useState<number>(currentUser.id);
  const [starsDelta, setStarsDelta] = useState('100');
  const [starsReason, setStarsReason] = useState('Admin reward');
  const [confirmStarsPayload, setConfirmStarsPayload] = useState<{
    targetId: number;
    targetLabel: string;
    amount: number;
    reason: string;
  } | null>(null);

  // Gifts Grant & Catalog state
  const [allGiftsCatalog, setAllGiftsCatalog] = useState<any[]>([]);
  const [giftTargetId, setGiftTargetId] = useState<number>(currentUser.id);
  const [grantGiftId, setGrantGiftId] = useState<string>('');
  const [grantGiftMessage, setGrantGiftMessage] = useState('Granted by NEX Administration');
  const [premiumDays, setPremiumDays] = useState('30');

  const [giftsData, setGiftsData] = useState<{
    gifts: any[];
    total: number;
    page: number;
    totalPages: number;
    collections: { name: string; count: number }[];
    recentTransactions: any[];
    marketplaceListings: any[];
  }>({
    gifts: [],
    total: 0,
    page: 1,
    totalPages: 1,
    collections: [],
    recentTransactions: [],
    marketplaceListings: [],
  });
  const [giftSearch, setGiftSearch] = useState('');
  const [giftCollection, setGiftCollection] = useState('all');
  const [giftRarity, setGiftRarity] = useState('all');
  const [giftAdminOnly, setGiftAdminOnly] = useState(false);
  const [giftPage, setGiftPage] = useState(1);

  const [newGift, setNewGift] = useState({
    name: '',
    description: '',
    collection_name: 'Exclusive',
    model_type: 'prism' as GiftModelType,
    accent_color: '#007AFF',
    secondary_color: '#22D3EE',
    material_finish: 'Sapphire Crystal',
    backdrop_style: 'violet-nebula',
    animation_type: 'spin' as 'spin' | 'float' | 'pulse' | 'orbit' | 'shimmer',
    price_stars: 100,
    rarity: 'rare',
    total_supply: '',
    is_featured: false,
    is_admin_only: false,
    image_url: '',
    model_url: '',
  });
  const [editingGiftPrice, setEditingGiftPrice] = useState<Record<number, number>>({});

  // Economy, Communities, Moderation, Announcements, Platform, Audit
  const [economy, setEconomy] = useState<any>(null);
  const [marketplaceOrderFilter, setMarketplaceOrderFilter] = useState('all');
  const [editingPlan, setEditingPlan] = useState<Record<number, { price_stars: number; price_uzs: number }>>({});
  const [communities, setCommunities] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annScope, setAnnScope] = useState<'all' | 'premium' | 'selected'>('all');
  const [annSelectedUsers, setAnnSelectedUsers] = useState<number[]>([]);
  const [platformSettings, setPlatformSettings] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [activeSessions, setActiveSessions] = useState<any[]>([]);
  const [emailRequests, setEmailRequests] = useState<any[]>([]);
  const [quizStudents, setQuizStudents] = useState<any[]>([]);
  const [quizSelectedStudent, setQuizSelectedStudent] = useState<any>(null);
  const [quizActivity, setQuizActivity] = useState<any>(null);
  const [quizActivityLoading, setQuizActivityLoading] = useState(false);
  const [quizMessageTitle, setQuizMessageTitle] = useState('Домашнее задание');
  const [quizMessageBody, setQuizMessageBody] = useState('');
  const [quizSending, setQuizSending] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorBanner, setErrorBanner] = useState('');

  const isSenior = currentUser.role === 'admin' || currentUser.role === 'super_admin';

  const loadTab = async () => {
    setErrorBanner('');
    try {
      if (tab === 'analytics') {
        const [ov, ec] = await Promise.all([apiFetch('/api/admin/overview'), apiFetch('/api/admin/economy')]);
        setOverview(ov.overview);
        setEconomy(ec);
      } else if (tab === 'pending') {
        const [uPending, rData] = await Promise.all([
          apiFetch('/api/admin/users?status=pending'),
          apiFetch('/api/admin/password-resets'),
        ]);
        setPendingUsers(uPending.users || []);
        setResets(rData.resets || []);
      } else if (tab === 'users') {
        const [uData, gData] = await Promise.all([
          apiFetch(`/api/admin/users?q=${encodeURIComponent(userSearch)}&status=${encodeURIComponent(userStatusFilter)}`),
          apiFetch('/api/admin/gifts?limit=60'),
        ]);
        setUsers(uData.users || []);
        setAllGiftsCatalog(gData.gifts || []);
        if (gData.gifts?.length > 0 && !grantGiftId) setGrantGiftId(String(gData.gifts[0].id));
      } else if (tab === 'ban') {
        const [uData, hData] = await Promise.all([
          apiFetch('/api/admin/users'),
          apiFetch('/api/admin/moderation-history'),
        ]);
        const list = uData.users || [];
        setUsers(list);
        if (!banTargetId && list.length > 0) {
          const nonSuper = list.find((u: any) => u.role !== 'super_admin') || list[0];
          setBanTargetId(nonSuper.id);
        }
        setModerationHistory(hData.history || []);
      } else if (tab === 'giveaways') {
        const [gwData, uData, gData] = await Promise.all([
          apiFetch('/api/admin/giveaways'),
          apiFetch('/api/admin/users?status=approved'),
          apiFetch('/api/admin/gifts?limit=60'),
        ]);
        setGiveaways(gwData.giveaways || []);
        setUsers(uData.users || []);
        setAllGiftsCatalog(gData.gifts || []);
        if (gData.gifts?.length > 0 && !gwGiftId) setGwGiftId(String(gData.gifts[0].id));
      } else if (tab === 'stars') {
        const [uData, ec] = await Promise.all([apiFetch('/api/admin/users'), apiFetch('/api/admin/economy')]);
        setUsers(uData.users || []);
        setEconomy(ec);
      } else if (tab === 'gifts') {
        const qs = new URLSearchParams({
          q: giftSearch,
          collection: giftCollection,
          rarity: giftRarity,
          adminOnly: giftAdminOnly ? '1' : '0',
          page: String(giftPage),
          limit: '24',
        });
        const [gData, uData] = await Promise.all([
          apiFetch(`/api/admin/gifts?${qs.toString()}`),
          apiFetch('/api/admin/users'),
        ]);
        setUsers(uData.users || []);
        setAllGiftsCatalog(gData.gifts || []);
        if (gData.gifts?.length > 0 && !grantGiftId) setGrantGiftId(String(gData.gifts[0].id));
        setGiftsData({
          gifts: gData.gifts || [],
          total: gData.total || 0,
          page: gData.page || giftPage,
          totalPages: gData.totalPages || 1,
          collections: gData.collections || [],
          recentTransactions: gData.recentTransactions || [],
          marketplaceListings: gData.marketplaceListings || [],
        });
        const priceMap: Record<number, number> = {};
        for (const g of gData.gifts || []) priceMap[g.id] = g.price_stars;
        setEditingGiftPrice(priceMap);
      } else if (tab === 'economy') {
        const eData = await apiFetch('/api/admin/economy');
        const marketplaceData = isSenior ? await apiFetch('/api/admin/marketplace/orders') : { orders: [] };
        setEconomy({ ...eData, marketplaceOrders: marketplaceData.orders || [] });
        const planMap: Record<number, { price_stars: number; price_uzs: number }> = {};
        for (const pl of eData.plans || []) planMap[pl.id] = { price_stars: pl.price_stars, price_uzs: pl.price_uzs };
        setEditingPlan(planMap);
      } else if (tab === 'communities') {
        const cData = await apiFetch('/api/admin/communities');
        setCommunities(cData.communities || []);
      } else if (tab === 'moderation') {
        const mData = await apiFetch('/api/admin/reports');
        setReports(mData.reports || []);
      } else if (tab === 'announcements') {
        const [aData, uData] = await Promise.all([
          apiFetch('/api/admin/announcements'),
          apiFetch('/api/admin/users?status=approved'),
        ]);
        setAnnouncements(aData.announcements || []);
        setUsers(uData.users || []);
      } else if (tab === 'settings') {
        const sData = await apiFetch('/api/admin/settings');
        setPlatformSettings(sData.settings);
      } else if (tab === 'audit') {
        const [lData, sData] = await Promise.all([
          apiFetch('/api/admin/audit-logs'),
          apiFetch('/api/admin/sessions'),
        ]);
        setAuditLogs(lData.logs || []);
        setActiveSessions(sData.sessions || []);
      } else if (tab === 'emails') {
        const eData = await apiFetch('/api/admin/email-verifications');
        setEmailRequests(eData.requests || []);
      } else if (tab === 'quiz') {
        const qData = await apiFetch('/api/admin/quiz/students');
        setQuizStudents(qData.students || []);
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to load admin section');
    }
  };

  useEffect(() => {
    loadTab();
  }, [tab, userSearch, userStatusFilter, giftSearch, giftCollection, giftRarity, giftAdminOnly, giftPage]);

  useEffect(() => {
    if (tab !== 'quiz') return;
    const timer = window.setInterval(() => {
      apiFetch('/api/admin/quiz/students').then((d) => setQuizStudents(d.students || [])).catch(() => {});
    }, 8000);
    return () => window.clearInterval(timer);
  }, [tab]);

  useEffect(() => {
    if (tab !== 'quiz' || !quizSelectedStudent?.id) return;
    const refreshStudentActivity = () => {
      apiFetch('/api/admin/quiz/students/' + quizSelectedStudent.id + '/activity')
        .then((d) => setQuizActivity(d)).catch(() => {});
    };
    const timer = window.setInterval(refreshStudentActivity, 8000);
    return () => window.clearInterval(timer);
  }, [tab, quizSelectedStudent?.id]);

  // Keep pending purchase requests fresh while the admin console is open.
  useEffect(() => {
    let active = true;
    const refreshOrders = async () => {
      try {
        const data = await apiFetch('/api/admin/economy');
        const marketplaceData = isSenior ? await apiFetch('/api/admin/marketplace/orders') : { orders: [] };
        if (active) setEconomy({ ...data, marketplaceOrders: marketplaceData.orders || [] });
      } catch {}
    };
    refreshOrders();
    const timer = window.setInterval(refreshOrders, 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, [isSenior]);

  const openUserModal = async (u: any) => {
    setSelectedUser(u);
    setUserDetails(null);
    setResetNewPassword('');
    try {
      const [det, gData] = await Promise.all([
        apiFetch(`/api/admin/users/${u.id}/details`),
        allGiftsCatalog.length ? Promise.resolve({ gifts: allGiftsCatalog }) : apiFetch('/api/admin/gifts'),
      ]);
      setUserDetails(det);
      if (gData.gifts) {
        setAllGiftsCatalog(gData.gifts);
        if (!grantGiftId && gData.gifts[0]) setGrantGiftId(String(gData.gifts[0].id));
      }
    } catch (err: any) {
      setErrorBanner(err.message);
    }
  };

  const notifyAction = (msg: string) => {
    setFeedback(msg);
    setErrorBanner('');
    setTimeout(() => setFeedback(''), 3200);
    loadTab();
    if (selectedUser) {
      apiFetch(`/api/admin/users/${selectedUser.id}/details`)
        .then((d) => {
          setUserDetails(d);
          setSelectedUser(d.user);
        })
        .catch(() => {});
    }
  };

  const requestGrantStars = (targetId: number, amount: number, reason: string) => {
    if (!Number.isInteger(amount) || amount === 0) {
      setErrorBanner('Enter a valid non-zero integer Stars amount.');
      return;
    }
    const targetObj =
      targetId === currentUser.id
        ? { full_name: currentUser.full_name, username: currentUser.username }
        : users.find((u) => u.id === targetId) || selectedUser;
    const label = targetObj ? `${targetObj.full_name} (@${targetObj.username})` : `User #${targetId}`;
    setConfirmStarsPayload({
      targetId,
      targetLabel: targetId === currentUser.id ? `${label} · YOUR ADMIN ACCOUNT` : label,
      amount,
      reason: reason.trim() || 'Admin Stars grant',
    });
  };

  const executeConfirmedStars = async () => {
    if (!confirmStarsPayload) return;
    try {
      const res = await apiFetch(`/api/admin/users/${confirmStarsPayload.targetId}/stars`, {
        method: 'POST',
        body: JSON.stringify({
          amount: confirmStarsPayload.amount,
          reason: confirmStarsPayload.reason,
        }),
      });
      setConfirmStarsPayload(null);
      notifyAction(
        `${confirmStarsPayload.amount > 0 ? '+' : ''}${confirmStarsPayload.amount} ★ applied · New balance: ${res.balance} ★`
      );
    } catch (err: any) {
      setConfirmStarsPayload(null);
      setErrorBanner(err.message || 'Stars adjustment failed');
    }
  };

  const primaryNav: { id: AdminTab; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'quiz', label: 'Quiz Students', icon: Users },
    { id: 'pending', label: 'Pending', icon: Clock },
    { id: 'emails', label: '2FA / Email', icon: Mail },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'ban', label: 'Ban / Unban', icon: Ban },
    { id: 'giveaways', label: 'Giveaways', icon: Trophy },
    { id: 'stars', label: 'Give Stars', icon: Star },
    { id: 'gifts', label: 'Gifts', icon: Gift },
    { id: 'economy', label: 'Orders', icon: Coins },
  ];

  const secondaryNav: { id: AdminTab; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'communities', label: 'Communities', icon: Hash },
    { id: 'moderation', label: 'Reports', icon: ShieldAlert },
    { id: 'announcements', label: 'Broadcast', icon: Megaphone },
    { id: 'settings', label: 'Platform', icon: Sliders },
    { id: 'audit', label: 'Audit Logs', icon: FileClock },
  ];

  return (
    <div className="nex-admin-screen flex-1 h-full flex flex-col overflow-hidden bg-[#F2F2F7] dark:bg-[#000000]">
      <header className="px-4 sm:px-6 pt-[max(0.85rem,env(safe-area-inset-top))] pb-3 bg-white/90 dark:bg-[#000000]/90 backdrop-blur-xl border-b border-black/[0.08] dark:border-white/[0.1] space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2 max-w-6xl mx-auto">
          <div>
            <h1 className="text-[20px] font-bold tracking-tight">Admin Console</h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {currentUser.full_name} · <span className="capitalize">{currentUser.role.replace('_', ' ')}</span>
            </p>
          </div>
          {feedback && (
            <span className="px-3 py-1 rounded-full bg-[#34C759]/15 text-[#34C759] text-xs font-semibold">
              {feedback}
            </span>
          )}
        </div>

        {/* 7 Primary Required Admin Sections */}
        <nav aria-label="Admin sections" className="nex-admin-nav flex gap-1.5 overflow-x-auto pb-1 max-w-6xl mx-auto">
          {primaryNav.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
                  active
                    ? 'bg-[#007AFF] text-white shadow-xs'
                    : 'bg-[#E5E5EA]/75 dark:bg-[#1C1C1E] text-slate-700 dark:text-zinc-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
          {secondaryNav.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`px-3 py-2 rounded-full text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
                  active
                    ? 'bg-[#5856D6] text-white'
                    : 'bg-[#E5E5EA]/50 dark:bg-[#1C1C1E]/70 text-slate-500 dark:text-zinc-400'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
                {item.id === 'economy' && (economy?.telegramOrders || []).some((order: any) => order.status === 'pending') && (
                  <span className="ml-0.5 min-w-4 rounded-full bg-rose-600 px-1.5 py-0.5 text-[9px] font-black text-white">
                    {(economy.telegramOrders || []).filter((order: any) => order.status === 'pending').length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-28 space-y-5 max-w-6xl w-full mx-auto">
        {errorBanner && (
          <div className="px-4 py-2.5 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-[#FF3B30] text-xs font-medium flex items-center justify-between">
            <span>{errorBanner}</span>
            <button onClick={() => setErrorBanner('')}>
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* QUIZ TEACHER DASHBOARD */}
        {tab === 'quiz' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#007AFF]/15 bg-gradient-to-r from-[#007AFF]/10 to-violet-500/10 p-4">
              <div className="flex items-center justify-between gap-3">
                <div><h2 className="text-lg font-bold">Quiz · Student activity</h2><p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">Live presence refreshes every 8 seconds. Activity is shown when the learner opens Quiz.</p></div>
                <div className="rounded-xl bg-[#34C759]/15 px-3 py-2 text-sm font-bold text-[#34C759]">{quizStudents.filter((u) => u.online).length} online</div>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-white/70 p-3 dark:bg-black/20"><div className="text-xl font-black">{quizStudents.length}</div><div className="text-[10px] text-slate-500">Students</div></div>
                <div className="rounded-xl bg-white/70 p-3 dark:bg-black/20"><div className="text-xl font-black">{quizStudents.reduce((n, u) => n + (u.completed || 0), 0)}</div><div className="text-[10px] text-slate-500">Lessons done</div></div>
                <div className="rounded-xl bg-white/70 p-3 dark:bg-black/20"><div className="text-xl font-black">{quizStudents.reduce((n, u) => n + (u.xp || 0), 0)}</div><div className="text-[10px] text-slate-500">Total XP</div></div>
              </div>
            </div>
            <div className="grid gap-3 lg:grid-cols-[1.1fr_.9fr]">
              <div className="min-w-0 space-y-2">
                <div className="flex items-center justify-between"><h3 className="text-sm font-bold">Таблица учеников</h3><span className="text-[10px] text-slate-500">Нажми на строку для подробностей</span></div>
                <div className="overflow-x-auto rounded-2xl border border-black/5 bg-white dark:border-white/10 dark:bg-[#1C1C1E]">
                  <table className="w-full min-w-[760px] text-left text-xs">
                    <thead className="bg-slate-100 text-[10px] uppercase tracking-wide text-slate-500 dark:bg-white/5"><tr><th className="px-3 py-3">Ученик</th><th className="px-3 py-3">Статус</th><th className="px-3 py-3">Уровень</th><th className="px-3 py-3">XP</th><th className="px-3 py-3">Уроки</th><th className="px-3 py-3">Время</th><th className="px-3 py-3">Точность</th><th className="px-3 py-3">Последнее занятие</th></tr></thead>
                    <tbody className="divide-y divide-black/5 dark:divide-white/10">
                      {quizStudents.map((u:any)=>{const accuracy=Math.round((u.correct||0)/Math.max(1,u.total||0)*100);return <tr key={u.id} onClick={async()=>{setQuizSelectedStudent(u);setQuizActivityLoading(true);try{const d=await apiFetch('/api/admin/quiz/students/'+u.id+'/activity');setQuizActivity(d);}catch{setQuizActivity(null);}finally{setQuizActivityLoading(false);}}} className={`cursor-pointer transition hover:bg-[#007AFF]/5 ${quizSelectedStudent?.id===u.id?'bg-[#007AFF]/10':''}`}>
                        <td className="px-3 py-3"><div className="flex items-center gap-2"><Avatar name={u.full_name} src={u.avatar_url} size="sm"/><div><div className="font-semibold">{u.full_name}</div><div className="text-[10px] text-slate-500">@{u.username}</div></div></div></td>
                        <td className="px-3 py-3"><span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold ${u.online?'bg-emerald-500/10 text-emerald-600':'bg-slate-500/10 text-slate-500'}`}><span className={`h-1.5 w-1.5 rounded-full ${u.online?'bg-emerald-500':'bg-slate-400'}`}/>{u.online?'Онлайн':'Офлайн'}</span></td>
                        <td className="px-3 py-3">{['Beginner','Elementary','Pre-Intermediate','Intermediate','Upper-Intermediate','Pre-IELTS','IELTS'][(u.unlocked_level||0)]||'Beginner'}</td>
                        <td className="px-3 py-3 font-semibold tabular-nums">{u.xp||0}</td><td className="px-3 py-3 tabular-nums">{u.completed||0}</td><td className="px-3 py-3 tabular-nums">{Math.round((u.study_seconds||0)/60)} мин</td><td className="px-3 py-3"><span className="font-semibold">{accuracy}%</span><div className="mt-1 h-1 w-16 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10"><div className="h-full bg-emerald-500" style={{width:accuracy+'%'}}/></div></td><td className="max-w-[180px] px-3 py-3"><div className="font-semibold">{u.activity?.topic || u.activity?.status || '—'}</div><div className="mt-1 text-[10px] text-slate-400">{u.last_activity_at || 'Нет данных'}</div></td>
                      </tr>;})}
                      {quizStudents.length===0&&<tr><td colSpan={7} className="px-4 py-10 text-center text-slate-500">Пока нет учеников с подтверждёнными аккаунтами.</td></tr>}
                    </tbody>
                  </table>
                </div>
                <p className="text-[10px] text-slate-400">Время считается по активным сессиям Quiz. Статус онлайн обновляется каждые 8 секунд.</p>
              </div>
              <div className="rounded-2xl border border-black/5 bg-white p-4 dark:border-white/10 dark:bg-[#1C1C1E]">
                {quizSelectedStudent && <section className="mb-4 space-y-3">
                  <div className="flex items-center justify-between"><h3 className="font-bold">История занятий</h3><span className="text-[10px] text-slate-400">Подробно · по времени</span></div>
                  {quizActivityLoading ? <div className="rounded-xl bg-slate-100 p-4 text-xs dark:bg-white/5">Загружаем историю…</div> : quizActivity ? <>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-xl bg-slate-100 p-3 dark:bg-white/5"><div className="text-lg font-black">{quizActivity.totals?.minutes || 0}</div><div className="text-[9px] text-slate-500">минут</div></div>
                      <div className="rounded-xl bg-slate-100 p-3 dark:bg-white/5"><div className="text-lg font-black">{quizActivity.totals?.answers || 0}</div><div className="text-[9px] text-slate-500">ответов</div></div>
                      <div className="rounded-xl bg-slate-100 p-3 dark:bg-white/5"><div className="text-lg font-black">{quizActivity.totals?.wrong || 0}</div><div className="text-[9px] text-slate-500">ошибок</div></div>
                    </div>
                    <div className="overflow-hidden rounded-xl border border-black/5 dark:border-white/10">
                      <div className="bg-slate-100 px-3 py-2 text-xs font-bold dark:bg-white/10">Ответы ученика</div>
                      <div className="max-h-80 overflow-auto">
                        <table className="w-full min-w-[620px] text-left text-[10px]">
                          <thead className="sticky top-0 bg-slate-100 text-slate-500 dark:bg-[#252529]"><tr><th className="px-2 py-2">Время</th><th className="px-2 py-2">Тип</th><th className="px-2 py-2">Задание / вопрос</th><th className="px-2 py-2">Ответ ученика</th><th className="px-2 py-2">Результат</th></tr></thead>
                          <tbody className="divide-y divide-black/5 dark:divide-white/10">
                            {(quizActivity.events || []).filter((e:any)=>e.event_type!=='question_view' || !(quizActivity.events || []).some((a:any)=>a.event_type==='answer' && a.session_id===e.session_id && a.question===e.question)).slice(0,80).map((e:any)=><tr key={e.id}>
                              <td className="whitespace-nowrap px-2 py-2 text-slate-400">{e.created_at}</td>
                              <td className="px-2 py-2 font-semibold">{e.event_type==='question_view'?'Просмотр':e.event_type==='answer'?'Ответ':e.event_type==='lesson_start'?'Старт':e.event_type==='lesson_complete'?'Финиш':e.event_type==='word_pack'?'Слова':e.event_type==='homework_submit'?'Домашнее задание':e.event_type==='feedback'?'Feedback':e.event_type}</td>
                              <td className="max-w-[220px] px-2 py-2"><div className="font-medium">{e.topic || e.level_name || 'Упражнение'}</div><div className="mt-1 whitespace-normal text-slate-500">{e.question || e.detail || '—'}</div>{e.event_type==='homework_submit'&&e.detail?<div className="mt-2 whitespace-normal rounded-lg bg-violet-500/10 p-2 text-violet-700 dark:text-violet-200"><b>AI-разбор:</b> {e.detail}</div>:null}</td>
                              <td className="max-w-[160px] whitespace-normal px-2 py-2">{e.selected_answer || '—'}{e.is_correct===0&&e.correct_answer?<div className="mt-1 text-emerald-600">Верно: {e.correct_answer}</div>:null}</td>
                              <td className={`whitespace-nowrap px-2 py-2 font-bold ${e.is_correct===1?'text-emerald-500':e.is_correct===0?'text-rose-500':'text-slate-400'}`}>{e.event_type==='answer'?(e.is_correct===1?'Верно':'Ошибка'):e.event_type==='question_view'?'Без ответа':'—'}</td>
                            </tr>)}
                            {(quizActivity.events || []).length===0&&<tr><td colSpan={5} className="p-4 text-center text-slate-500">История пока пустая.</td></tr>}
                          </tbody>
                        </table>
                      </div>
                    </div>
                    <div className="rounded-xl border border-black/5 p-3 dark:border-white/10"><div className="mb-2 text-xs font-bold">Сеансы обучения</div>{(quizActivity.sessions||[]).slice(0,8).map((x:any)=><div key={x.id} className="flex items-center justify-between border-t border-black/5 py-2 text-[10px] dark:border-white/10"><span>{x.started_at}{x.active?' · Сейчас онлайн':''}</span><strong>{Math.round((x.seconds_active||0)/60)} мин</strong></div>)}</div>
                  </> : <div className="rounded-xl bg-slate-100 p-3 text-xs text-slate-500 dark:bg-white/5">История пока не загружена.</div>}
                </section>}
                <h3 className="font-bold">Домашнее задание / сообщение</h3>
                {quizSelectedStudent ? <><div className="mt-2 flex items-center gap-2 rounded-xl bg-slate-100 p-3 dark:bg-white/5"><Avatar name={quizSelectedStudent.full_name} src={quizSelectedStudent.avatar_url} size="sm"/><div><div className="text-sm font-semibold">{quizSelectedStudent.full_name}</div><div className="text-[10px] text-slate-500">@{quizSelectedStudent.username}</div></div></div><input value={quizMessageTitle} onChange={(e)=>setQuizMessageTitle(e.target.value)} maxLength={90} placeholder="Message title" className="mt-3 h-10 w-full rounded-xl bg-slate-100 px-3 text-xs dark:bg-white/5"/><textarea value={quizMessageBody} onChange={(e)=>setQuizMessageBody(e.target.value)} maxLength={1200} rows={5} placeholder="Напиши задание, тему для повторения, срок сдачи или комментарий…" className="mt-2 w-full resize-y rounded-xl bg-slate-100 p-3 text-xs dark:bg-white/5"/><button disabled={!quizMessageBody.trim() || quizSending} onClick={async()=>{setQuizSending(true);try{await apiFetch('/api/admin/quiz/students/'+quizSelectedStudent.id+'/message',{method:'POST',body:JSON.stringify({title:quizMessageTitle,body:quizMessageBody})});setQuizMessageBody('');setFeedback('Message sent to '+quizSelectedStudent.full_name);setTimeout(()=>setFeedback(''),3000);const d=await apiFetch('/api/admin/quiz/students');setQuizStudents(d.students||[]);}catch(err:any){setErrorBanner(err.message||'Message could not be sent');}finally{setQuizSending(false);}}} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[#007AFF] py-3 text-sm font-semibold text-white disabled:opacity-40"><Mail className="h-4 w-4"/>{quizSending?'Sending…':'Send message'}</button><p className="mt-2 text-[10px] text-slate-400">The message appears in the learner’s Quiz inbox and NEX notifications.</p></> : <div className="py-12 text-center text-xs text-slate-500">Select a student to view activity and send a message.</div>}
              </div>
            </div>
          </div>
        )}

        {/* 1. ANALYTICS */}
        {tab === 'analytics' && overview && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {[
                ['Total Users', overview.totalUsers],
                ['Pending Approvals', overview.pendingRegistrations],
                ['Active Users (7d)', overview.activeUsers],
                ['Banned Accounts', overview.bannedUsers ?? 0],
                ['Suspended Accounts', overview.suspendedUsers ?? 0],
                ['Stars Granted Vol.', `${(overview.starsVolumeGranted || 0).toLocaleString()} ★`],
                ['Stars Spent Vol.', `${(overview.starsVolumeSpent || 0).toLocaleString()} ★`],
                ['Stars Circulation', `${(overview.starsCirculation || 0).toLocaleString()} ★`],
                ['Gifts Issued', overview.giftsIssued ?? overview.giftPurchases],
                ['Catalog Gifts', overview.totalGiftsCatalog ?? 0],
                ['Premium Users', overview.premiumSubscribers],
                ['Total Messages', overview.totalMessages],
                ['Groups & Channels', `${overview.groupsCount} / ${overview.channelsCount}`],
                ['Giveaways Run', overview.giveawaysCount ?? 0],
                ['Verified Payments', overview.paymentStats?.verifiedPayments ?? 0],
                ['Revenue (UZS)', (overview.paymentStats?.totalRevenueUzs || 0).toLocaleString()],
              ].map(([label, val]) => (
                <div key={String(label)} className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-4 shadow-xs">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 uppercase tracking-wide">{label}</div>
                  <div className="text-2xl font-bold font-mono-nums mt-1">{val}</div>
                </div>
              ))}
            </div>

            {overview.paymentStats && (
              <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-4 space-y-2 text-xs">
                <h3 className="font-semibold text-sm">Payment Breakdown</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>Total Requests: <strong className="font-mono-nums">{overview.paymentStats.totalPayments}</strong></div>
                  <div>Verified: <strong className="font-mono-nums text-[#34C759]">{overview.paymentStats.verifiedPayments}</strong></div>
                  <div>Pending: <strong className="font-mono-nums text-[#FF9500]">{overview.paymentStats.pendingPayments}</strong></div>
                  <div>Refunded: <strong className="font-mono-nums text-[#FF3B30]">{overview.paymentStats.refundedPayments}</strong></div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 2. PENDING */}
        {tab === 'pending' && (
          <div className="space-y-5">
            {resets.filter((r) => r.status === 'pending').length > 0 && isSenior && (
              <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-4 space-y-2.5">
                <h3 className="text-xs font-semibold text-[#FF9500]">Pending Password Recovery Requests</h3>
                {resets
                  .filter((r) => r.status === 'pending')
                  .map((r) => (
                    <div key={r.id} className="flex items-center justify-between gap-3 text-xs">
                      <span>
                        {r.full_name} (@{r.username}, {r.phone}) — {r.reason}
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          onClick={async () => {
                            await apiFetch(`/api/admin/password-resets/${r.id}/resolve`, {
                              method: 'POST',
                              body: JSON.stringify({ action: 'approve' }),
                            });
                            notifyAction('Password reset approved');
                          }}
                          className="px-3 py-1 rounded-lg bg-[#34C759] text-white font-semibold"
                        >
                          Approve
                        </button>
                        <button
                          onClick={async () => {
                            await apiFetch(`/api/admin/password-resets/${r.id}/resolve`, {
                              method: 'POST',
                              body: JSON.stringify({ action: 'reject' }),
                            });
                            notifyAction('Password reset rejected');
                          }}
                          className="px-3 py-1 rounded-lg bg-[#FF3B30] text-white font-semibold"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}

            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
              {pendingUsers.length === 0 ? (
                <p className="p-10 text-center text-xs text-slate-500 dark:text-zinc-400">
                  No pending registrations waiting for approval.
                </p>
              ) : (
                pendingUsers.map((u) => (
                  <div key={u.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={u.full_name} src={u.avatar_url} size="md" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{u.full_name}</div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono-nums truncate">
                          @{u.username} · {u.phone}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono-nums">
                          Registered: {new Date(u.created_at + 'Z').toLocaleString()}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 text-xs">
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/users/${u.id}/approve`, { method: 'POST' });
                          notifyAction(`Approved @${u.username}`);
                        }}
                        className="px-4 h-9 rounded-xl bg-[#34C759] text-white font-semibold flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" /> Approve
                      </button>
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/users/${u.id}/reject`, { method: 'POST' });
                          notifyAction(`Rejected @${u.username}`);
                        }}
                        className="px-4 h-9 rounded-xl bg-[#FF3B30] text-white font-semibold flex items-center gap-1"
                      >
                        <X className="w-3.5 h-3.5" /> Reject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* 3. USERS */}
        {tab === 'users' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search users by name, @username, or +998..."
                  className="w-full h-10 pl-10 pr-4 rounded-2xl bg-white dark:bg-[#1C1C1E] text-xs"
                />
              </div>
              <select
                value={userStatusFilter}
                onChange={(e) => setUserStatusFilter(e.target.value)}
                className="h-10 px-3 rounded-2xl bg-white dark:bg-[#1C1C1E] text-xs"
              >
                <option value="">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="suspended">Suspended</option>
                <option value="banned">Banned</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
              {users.map((u) => (
                <div key={u.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar name={u.full_name} src={u.avatar_url} size="md" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold truncate">{u.full_name}</span>
                        {u.is_verified && <BadgeCheck className="w-4 h-4 text-[#007AFF] shrink-0" />}
                        {u.is_premium && <Sparkles className="w-3.5 h-3.5 text-[#AF52DE] shrink-0" />}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono-nums truncate">
                        @{u.username} · {u.phone} · {u.role} · {u.status} · {u.stars_balance} ★ · {u.gifts_count || 0} gifts
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-xs">
                    <button
                      onClick={() => openUserModal(u)}
                      className="px-3.5 h-9 rounded-xl bg-[#007AFF] text-white font-semibold"
                    >
                      Details & Actions
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 4. BAN / UNBAN & TEMPORARY SUSPENSION */}
        {tab === 'ban' && (
          <div className="space-y-5">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!banTargetId) return;
                try {
                  await apiFetch(`/api/admin/users/${banTargetId}/status`, {
                    method: 'POST',
                    body: JSON.stringify({
                      status: banMode,
                      durationHours: banMode === 'suspended' ? Number(banDurationHours) || 24 : undefined,
                      reason: banReason.trim() || undefined,
                    }),
                  });
                  setBanReason('');
                  notifyAction(`Account status updated to ${banMode}`);
                } catch (err: any) {
                  setErrorBanner(err.message);
                }
              }}
              className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-3 text-xs"
            >
              <h3 className="font-semibold text-sm flex items-center gap-2">
                <Ban className="w-4 h-4 text-[#FF3B30]" /> Ban, Temporary Suspend, or Unban Account
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={banTargetId}
                  onChange={(e) => setBanTargetId(Number(e.target.value))}
                  className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                >
                  {users
                    .filter((u) => u.role !== 'super_admin')
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name} (@{u.username}) · {u.status}
                      </option>
                    ))}
                </select>

                <select
                  value={banMode}
                  onChange={(e) => setBanMode(e.target.value as any)}
                  className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                >
                  <option value="suspended">Temporary Suspension (Hours)</option>
                  <option value="banned">Permanent Ban</option>
                  <option value="approved">Unban / Restore Account</option>
                </select>
              </div>

              {banMode === 'suspended' && (
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { h: '1', label: '1 Hour' },
                    { h: '24', label: '24 Hours' },
                    { h: '72', label: '3 Days' },
                    { h: '168', label: '7 Days' },
                  ].map((p) => (
                    <button
                      key={p.h}
                      type="button"
                      onClick={() => setBanDurationHours(p.h)}
                      className={`px-3 h-8 rounded-lg font-semibold ${
                        banDurationHours === p.h ? 'bg-[#FF9500] text-white' : 'bg-[#F2F2F7] dark:bg-[#2C2C2E]'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={8760}
                    value={banDurationHours}
                    onChange={(e) => setBanDurationHours(e.target.value)}
                    placeholder="Custom hours"
                    className="w-28 h-8 px-2.5 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] font-mono-nums"
                  />
                </div>
              )}

              <input
                type="text"
                value={banReason}
                onChange={(e) => setBanReason(e.target.value)}
                placeholder="Moderation reason (recorded in moderation history)..."
                className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
              />

              <button
                type="submit"
                className={`px-5 h-10 rounded-xl text-white font-semibold ${
                  banMode === 'approved' ? 'bg-[#34C759]' : banMode === 'suspended' ? 'bg-[#FF9500]' : 'bg-[#FF3B30]'
                }`}
              >
                {banMode === 'approved'
                  ? 'Unban / Restore Account'
                  : banMode === 'suspended'
                  ? `Suspend for ${banDurationHours}h`
                  : 'Permanently Ban Account'}
              </button>
            </form>

            {/* Moderation History Feed */}
            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-3">
              <h3 className="font-semibold text-sm">Moderation History ({moderationHistory.length})</h3>
              {moderationHistory.length === 0 ? (
                <p className="text-xs text-slate-500">No moderation actions logged yet.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {moderationHistory.map((mh) => (
                    <div
                      key={mh.id}
                      className="p-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <span className="uppercase text-[10px] px-2 py-0.5 rounded-md bg-[#007AFF]/15 text-[#007AFF] font-semibold mr-2">
                          {mh.action}
                        </span>
                        <span className="font-semibold">{mh.user_name}</span> (@{mh.user_username}) ·{' '}
                        <span className="text-slate-500 dark:text-zinc-400">{mh.reason}</span>
                        {mh.duration_hours ? ` · ${mh.duration_hours}h` : ''}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] text-slate-400 font-mono-nums">
                          by @{mh.actor_username || 'system'} · {new Date(mh.created_at + 'Z').toLocaleString()}
                        </span>
                        {['banned', 'suspended'].includes(mh.current_status) && (
                          <button
                            onClick={async () => {
                              await apiFetch(`/api/admin/users/${mh.user_id}/status`, {
                                method: 'POST',
                                body: JSON.stringify({ status: 'approved', reason: 'Restored from moderation list' }),
                              });
                              notifyAction(`Unbanned @${mh.user_username}`);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#34C759] text-white font-semibold"
                          >
                            Unban
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 5. GIVEAWAYS */}
        {tab === 'giveaways' && (
          <div className="space-y-5">
            {isSenior && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    const res = await apiFetch('/api/admin/giveaways', {
                      method: 'POST',
                      body: JSON.stringify({
                        title: gwTitle,
                        prizeType: gwPrizeType,
                        starsAmount: Number(gwStarsAmount) || 0,
                        giftId: gwGiftId ? Number(gwGiftId) : null,
                        eligibility: gwEligibility,
                        selectedUserIds: gwEligibility === 'selected' ? gwSelectedUsers : [],
                        quantity: Number(gwQuantity) || 1,
                      }),
                    });
                    setGwTitle('');
                    setGwSelectedUsers([]);
                    notifyAction(`Giveaway executed! ${res.giveaway?.winners?.length || 0} winner(s) awarded.`);
                  } catch (err: any) {
                    setErrorBanner(err.message);
                  }
                }}
                className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-3 text-xs"
              >
                <h3 className="font-semibold text-sm flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-[#FF9500]" /> Launch Real Prize Giveaway
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={gwTitle}
                    onChange={(e) => setGwTitle(e.target.value)}
                    placeholder="Giveaway title (e.g. Founders Friday Drop)"
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] sm:col-span-2"
                    required
                  />
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={gwQuantity}
                    onChange={(e) => setGwQuantity(e.target.value)}
                    placeholder="Winners count"
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] font-mono-nums"
                    required
                  />
                  <select
                    value={gwPrizeType}
                    onChange={(e) => setGwPrizeType(e.target.value as any)}
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                  >
                    <option value="stars">Stars Prize</option>
                    <option value="gift">3D Gift Prize</option>
                    <option value="both">Stars + 3D Gift</option>
                  </select>
                  {(gwPrizeType === 'stars' || gwPrizeType === 'both') && (
                    <input
                      type="number"
                      min={1}
                      value={gwStarsAmount}
                      onChange={(e) => setGwStarsAmount(e.target.value)}
                      placeholder="Stars per winner"
                      className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] font-mono-nums"
                    />
                  )}
                  {(gwPrizeType === 'gift' || gwPrizeType === 'both') && (
                    <select
                      value={gwGiftId}
                      onChange={(e) => setGwGiftId(e.target.value)}
                      className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                    >
                      {allGiftsCatalog.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({g.rarity})
                        </option>
                      ))}
                    </select>
                  )}
                  <select
                    value={gwEligibility}
                    onChange={(e) => setGwEligibility(e.target.value as any)}
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                  >
                    <option value="all">All Approved Users</option>
                    <option value="premium">Premium Subscribers Only</option>
                    <option value="selected">Selected Users Only</option>
                  </select>
                </div>

                {gwEligibility === 'selected' && (
                  <div className="max-h-36 overflow-y-auto rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-2.5 space-y-1">
                    {users.map((u) => {
                      const checked = gwSelectedUsers.includes(u.id);
                      return (
                        <label key={u.id} className="flex items-center justify-between px-2 py-1 rounded-lg cursor-pointer">
                          <span>
                            {u.full_name} (@{u.username})
                          </span>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setGwSelectedUsers((prev) =>
                                checked ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                              )
                            }
                          />
                        </label>
                      );
                    })}
                  </div>
                )}

                <button type="submit" className="px-5 h-10 rounded-xl bg-[#007AFF] text-white font-semibold">
                  Draw Winners & Distribute Prizes
                </button>
              </form>
            )}

            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-3">
              <h3 className="font-semibold text-sm">Completed Giveaways ({giveaways.length})</h3>
              {giveaways.length === 0 ? (
                <p className="text-xs text-slate-500">No giveaways executed yet.</p>
              ) : (
                <div className="space-y-3 text-xs">
                  {giveaways.map((gw) => (
                    <div key={gw.id} className="p-3.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm">{gw.title}</span>
                        <span className="text-slate-400 font-mono-nums">
                          {gw.prize_type} · {gw.eligibility} · {gw.quantity} winner(s)
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(gw.winners || []).map((w: any, idx: number) => (
                          <span
                            key={`${gw.id}-${w.user_id}-${idx}`}
                            className="px-2.5 py-1 rounded-full bg-white dark:bg-[#1C1C1E] font-medium"
                          >
                            @{w.username} — {w.prize_summary}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 6. GIVE STARS (Supports Any User OR Admin Self + Mandatory Confirmation Dialog) */}
        {tab === 'stars' && (
          <div className="space-y-5">
            {isSenior ? (
              <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-4 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-sm flex items-center gap-2">
                    <Star className="w-4 h-4 text-[#FF9500]" /> Grant or Adjust NEX Stars
                  </h3>
                  <button
                    type="button"
                    onClick={() => setStarsTargetId(currentUser.id)}
                    className={`px-3 h-8 rounded-full font-semibold ${
                      starsTargetId === currentUser.id
                        ? 'bg-[#007AFF] text-white'
                        : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-[#007AFF]'
                    }`}
                  >
                    Select Myself (Admin)
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    value={starsTargetId}
                    onChange={(e) => setStarsTargetId(Number(e.target.value))}
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                  >
                    <option value={currentUser.id}>
                      Myself — {currentUser.full_name} (@{currentUser.username}) · {currentUser.stars_balance} ★
                    </option>
                    {users
                      .filter((u) => u.id !== currentUser.id)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.full_name} (@{u.username}) · {u.stars_balance} ★
                        </option>
                      ))}
                  </select>
                  <input
                    type="number"
                    value={starsDelta}
                    onChange={(e) => setStarsDelta(e.target.value)}
                    placeholder="Amount (e.g. 500 or -50)"
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] font-mono-nums"
                  />
                  <input
                    type="text"
                    value={starsReason}
                    onChange={(e) => setStarsReason(e.target.value)}
                    placeholder="Audit reason (required)"
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {[50, 100, 500, 1000, 5000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setStarsDelta(String(amt))}
                      className="px-3 h-8 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] font-mono-nums font-semibold"
                    >
                      +{amt} ★
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => requestGrantStars(starsTargetId, Number(starsDelta), starsReason)}
                  className="px-5 h-10 rounded-xl bg-[#FF9500] text-white font-semibold"
                >
                  Review & Confirm Stars Grant
                </button>
              </div>
            ) : (
              <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 text-xs text-slate-500">
                Senior administrator privileges are required to modify Stars balances.
              </div>
            )}

            {economy?.ledger && (
              <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-2.5 text-xs">
                <h3 className="font-semibold text-sm">Recent Stars Ledger</h3>
                <div className="space-y-1.5">
                  {economy.ledger.slice(0, 25).map((entry: any) => (
                    <div
                      key={entry.id}
                      className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-between gap-2"
                    >
                      <div className="truncate">
                        <span className="font-semibold">@{entry.username}</span> · {entry.tx_type} · {entry.description}
                      </div>
                      <span
                        className={`font-mono-nums font-semibold shrink-0 ${
                          entry.amount >= 0 ? 'text-[#34C759]' : 'text-[#FF3B30]'
                        }`}
                      >
                        {entry.amount >= 0 ? '+' : ''}
                        {entry.amount} ★ (bal {entry.balance_after})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 7. GIFTS (Grant to Any User OR Self + Full Catalog Manager) */}
        {tab === 'gifts' && (
          <div className="space-y-6">
            {isSenior && (
              <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-sm flex items-center gap-2">
                    <Gift className="w-4 h-4 text-[#FF2D55]" /> Grant Collectible Gift (To User or Yourself)
                  </h3>
                  <button
                    type="button"
                    onClick={() => setGiftTargetId(currentUser.id)}
                    className={`px-3 h-8 rounded-full font-semibold ${
                      giftTargetId === currentUser.id
                        ? 'bg-[#007AFF] text-white'
                        : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-[#007AFF]'
                    }`}
                  >
                    Grant to Myself
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    value={giftTargetId}
                    onChange={(e) => setGiftTargetId(Number(e.target.value))}
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                  >
                    <option value={currentUser.id}>
                      Myself — {currentUser.full_name} (@{currentUser.username})
                    </option>
                    {users
                      .filter((u) => u.id !== currentUser.id)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.full_name} (@{u.username})
                        </option>
                      ))}
                  </select>

                  <select
                    value={grantGiftId}
                    onChange={(e) => setGrantGiftId(e.target.value)}
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                  >
                    {allGiftsCatalog.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g.rarity} · {g.price_stars} ★)
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    value={grantGiftMessage}
                    onChange={(e) => setGrantGiftMessage(e.target.value)}
                    placeholder="Gift note..."
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                  />
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const r = await apiFetch(`/api/admin/users/${giftTargetId}/gift`, {
                        method: 'POST',
                        body: JSON.stringify({ giftId: Number(grantGiftId), message: grantGiftMessage }),
                      });
                      notifyAction(`Gift granted (${r.serialNumber})`);
                    } catch (err: any) {
                      setErrorBanner(err.message);
                    }
                  }}
                  className="px-5 h-10 rounded-xl bg-[#007AFF] text-white font-semibold"
                >
                  Grant 3D Collectible
                </button>
              </div>
            )}

            {isSenior && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiFetch('/api/admin/gifts', {
                    method: 'POST',
                    body: JSON.stringify({
                      ...newGift,
                      price_stars: Number(newGift.price_stars),
                      total_supply: newGift.total_supply ? Number(newGift.total_supply) : null,
                    }),
                  });
                  setNewGift({
                    name: '',
                    description: '',
                    collection_name: 'Exclusive',
                    model_type: 'prism',
                    accent_color: '#007AFF',
                    secondary_color: '#22D3EE',
                    material_finish: 'Sapphire Crystal',
                    backdrop_style: 'violet-nebula',
                    animation_type: 'spin',
                    price_stars: 100,
                    rarity: 'rare',
                    total_supply: '',
                    is_featured: false,
                    is_admin_only: false,
                    image_url: '',
                    model_url: '',
                  });
                  notifyAction('3D Collectible Gift minted into catalog');
                }}
                className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-3"
              >
                <h3 className="font-semibold text-sm flex items-center gap-2">
                  <Plus className="w-4 h-4 text-[#007AFF]" /> Create 3D Collectible / Limited Drop
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <input
                    type="text"
                    value={newGift.name}
                    onChange={(e) => setNewGift({ ...newGift, name: e.target.value })}
                    placeholder="Gift Name"
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                    required
                  />
                  <div>
                    <input
                      list="nex-gift-collections"
                      type="text"
                      value={newGift.collection_name}
                      onChange={(e) => setNewGift({ ...newGift, collection_name: e.target.value })}
                      placeholder="Collection Name"
                      className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                    />
                    <datalist id="nex-gift-collections">
                      {GIFT_COLLECTIONS.map((col) => (
                        <option key={col} value={col} />
                      ))}
                    </datalist>
                  </div>
                  <select
                    value={newGift.model_type}
                    onChange={(e) => setNewGift({ ...newGift, model_type: e.target.value as GiftModelType })}
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] capitalize"
                  >
                    {GIFT_MODELS.map((m) => (
                      <option key={m} value={m}>
                        3D Model: {m.replace('_', ' ')}
                      </option>
                    ))}
                  </select>
                  <select
                    value={newGift.rarity}
                    onChange={(e) => setNewGift({ ...newGift, rarity: e.target.value })}
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                  >
                    <option value="common">Common</option>
                    <option value="rare">Rare</option>
                    <option value="epic">Epic</option>
                    <option value="legendary">Legendary</option>
                    <option value="limited">Limited Edition</option>
                  </select>
                  <select
                    value={newGift.material_finish}
                    onChange={(e) => setNewGift({ ...newGift, material_finish: e.target.value })}
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                  >
                    {MATERIAL_FINISHES.map((fin) => (
                      <option key={fin} value={fin}>
                        Finish: {fin}
                      </option>
                    ))}
                  </select>
                  <select
                    value={newGift.backdrop_style}
                    onChange={(e) => setNewGift({ ...newGift, backdrop_style: e.target.value })}
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                  >
                    {BACKDROP_STYLES.map((bg) => (
                      <option key={bg} value={bg}>
                        Backdrop: {bg}
                      </option>
                    ))}
                  </select>
                  <select
                    value={newGift.animation_type}
                    onChange={(e) => setNewGift({ ...newGift, animation_type: e.target.value as any })}
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] capitalize"
                  >
                    {ANIMATION_TYPES.map((anim) => (
                      <option key={anim} value={anim}>
                        Motion: {anim}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    value={newGift.price_stars}
                    onChange={(e) => setNewGift({ ...newGift, price_stars: Number(e.target.value) })}
                    placeholder="Price in Stars"
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                    required
                  />
                  <input
                    type="number"
                    value={newGift.total_supply}
                    onChange={(e) => setNewGift({ ...newGift, total_supply: e.target.value })}
                    placeholder="Limited Supply (optional)"
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                  />
                  <input
                    type="text"
                    value={newGift.description}
                    onChange={(e) => setNewGift({ ...newGift, description: e.target.value })}
                    placeholder="Description"
                    className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] sm:col-span-2"
                  />
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="color"
                      value={newGift.accent_color}
                      onChange={(e) => setNewGift({ ...newGift, accent_color: e.target.value })}
                      className="w-9 h-9 rounded-lg bg-transparent cursor-pointer"
                    />
                    <input
                      type="color"
                      value={newGift.secondary_color}
                      onChange={(e) => setNewGift({ ...newGift, secondary_color: e.target.value })}
                      className="w-9 h-9 rounded-lg bg-transparent cursor-pointer"
                    />
                    <label className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={newGift.is_featured}
                        onChange={(e) => setNewGift({ ...newGift, is_featured: e.target.checked })}
                      />
                      Featured
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-[#FF9500]">
                      <input
                        type="checkbox"
                        checked={newGift.is_admin_only}
                        onChange={(e) => setNewGift({ ...newGift, is_admin_only: e.target.checked })}
                      />
                      Admin Only
                    </label>
                  </div>
                  <label className="cursor-pointer h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-between sm:col-span-3">
                    <span>{newGift.image_url ? 'Thumbnail Ready' : 'Upload Thumbnail (Optional)'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const res = await uploadFileWithProgress('/api/upload', f, f.name);
                        setNewGift({ ...newGift, image_url: res.url });
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
                <button type="submit" className="px-5 h-10 rounded-xl bg-[#007AFF] text-white text-xs font-semibold">
                  Mint Gift into Catalog
                </button>
              </form>
            )}

            {/* Filter Controls */}
            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-4 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 text-xs">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="search"
                  value={giftSearch}
                  onChange={(e) => {
                    setGiftSearch(e.target.value);
                    setGiftPage(1);
                  }}
                  placeholder="Search 1,020+ gifts by name, code, or collection..."
                  className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                />
              </div>
              <select
                value={giftCollection}
                onChange={(e) => {
                  setGiftCollection(e.target.value);
                  setGiftPage(1);
                }}
                className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
              >
                <option value="all">All Collections ({giftsData.total})</option>
                {giftsData.collections.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.count})
                  </option>
                ))}
              </select>
              <select
                value={giftRarity}
                onChange={(e) => {
                  setGiftRarity(e.target.value);
                  setGiftPage(1);
                }}
                className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
              >
                <option value="all">All Rarities</option>
                <option value="common">Common</option>
                <option value="rare">Rare</option>
                <option value="epic">Epic</option>
                <option value="legendary">Legendary</option>
                <option value="limited">Limited</option>
              </select>
              <label className="flex items-center gap-1.5 px-3 h-10 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={giftAdminOnly}
                  onChange={(e) => {
                    setGiftAdminOnly(e.target.checked);
                    setGiftPage(1);
                  }}
                />
                <span>Admin-Only Drops</span>
              </label>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
              {giftsData.gifts.map((g) => (
                <div key={g.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3">
                    <div className="w-16 shrink-0">
                      <GiftCardVisual
                        name={g.name}
                        modelType={g.model_type || 'prism'}
                        rarity={g.rarity}
                        accentColor={g.accent_color || '#007AFF'}
                        secondaryColor={g.secondary_color || '#22D3EE'}
                        materialFinish={g.material_finish}
                        backdropStyle={g.backdrop_style}
                        imageUrl={g.image_url}
                        compact
                        isOpened
                      />
                    </div>
                    <div>
                      <div className="font-semibold text-sm flex items-center gap-2">
                        <span>{g.name}</span>
                        {g.item_code && <span className="text-[10px] font-mono-nums text-[#007AFF]">{g.item_code}</span>}
                        {Boolean(g.is_admin_only) && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-[#FF9500] text-[10px]">
                            Admin Only
                          </span>
                        )}
                      </div>
                      <div className="text-slate-500 dark:text-zinc-400 capitalize">
                        {g.collection_name || 'Exclusive'} · {g.model_type || 'prism'} · {g.rarity} · {g.purchased_count} minted
                        {g.total_supply ? ` · ${g.remaining_supply}/${g.total_supply} left` : ''}
                      </div>
                    </div>
                  </div>
                  {isSenior && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        value={editingGiftPrice[g.id] ?? g.price_stars}
                        onChange={(e) => setEditingGiftPrice({ ...editingGiftPrice, [g.id]: Number(e.target.value) })}
                        className="w-20 h-9 px-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] font-mono-nums"
                      />
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/gifts/${g.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ price_stars: Number(editingGiftPrice[g.id] ?? g.price_stars) }),
                          });
                          notifyAction(`Updated price for ${g.name}`);
                        }}
                        className="px-3 h-9 rounded-xl bg-[#007AFF] text-white font-semibold"
                      >
                        Save Price
                      </button>
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/gifts/${g.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ is_featured: !g.is_featured }),
                          });
                          notifyAction('Featured status updated');
                        }}
                        className={`px-3 h-9 rounded-xl font-semibold ${
                          g.is_featured ? 'bg-amber-500/20 text-[#FF9500]' : 'bg-[#F2F2F7] dark:bg-[#2C2C2E]'
                        }`}
                      >
                        {g.is_featured ? 'Featured' : 'Feature'}
                      </button>
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/gifts/${g.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ is_enabled: !g.is_enabled }),
                          });
                          notifyAction('Gift status updated');
                        }}
                        className={`px-3 h-9 rounded-xl font-semibold ${
                          g.is_enabled ? 'bg-rose-500/15 text-[#FF3B30]' : 'bg-emerald-500/15 text-[#34C759]'
                        }`}
                      >
                        {g.is_enabled ? 'Disable' : 'Enable'}
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {giftsData.totalPages > 1 && (
                <div className="p-3.5 flex items-center justify-between text-xs">
                  <span className="text-slate-400 font-mono-nums">
                    Page {giftsData.page} / {giftsData.totalPages} · {giftsData.total} total gifts
                  </span>
                  <div className="flex gap-2">
                    <button
                      disabled={giftPage <= 1}
                      onClick={() => setGiftPage((p) => Math.max(1, p - 1))}
                      className="px-3 h-8 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] disabled:opacity-35"
                    >
                      Previous
                    </button>
                    <button
                      disabled={giftPage >= giftsData.totalPages}
                      onClick={() => setGiftPage((p) => Math.min(giftsData.totalPages, p + 1))}
                      className="px-3 h-8 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] disabled:opacity-35"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>

            {giftsData.marketplaceListings.length > 0 && (
              <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-3">
                <h3 className="font-semibold text-sm">
                  Active Marketplace Resale Listings ({giftsData.marketplaceListings.length})
                </h3>
                <div className="space-y-2 text-xs">
                  {giftsData.marketplaceListings.map((ml: any) => (
                    <div
                      key={ml.listing_id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                    >
                      <div>
                        <span className="font-mono-nums text-[#007AFF] font-semibold">{ml.serial_number}</span> ·{' '}
                        <span className="font-semibold">{ml.gift_name}</span> ({ml.collection_name} · {ml.rarity}) · @
                        {ml.seller_username}
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono-nums text-[#FF9500] font-semibold">{ml.price_stars} ★</span>
                        {isSenior && (
                          <button
                            onClick={async () => {
                              await apiFetch(`/api/admin/marketplace/${ml.listing_id}`, { method: 'DELETE' });
                              notifyAction(`Cancelled resale listing #${ml.listing_id}`);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-[#FF3B30] font-semibold flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Secondary Sections */}
        {tab === 'economy' && economy && (
          <div className="space-y-6">
            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-3">
              <h3 className="font-semibold text-sm">NEX Premium Plans</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {(economy.plans || []).map((pl: any) => (
                  <div key={pl.id} className="p-3.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sm">{pl.name}</span>
                      <span className="text-slate-400">{pl.duration_days} days</span>
                    </div>
                    {isSenior && (
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          value={editingPlan[pl.id]?.price_stars ?? pl.price_stars}
                          onChange={(e) =>
                            setEditingPlan({
                              ...editingPlan,
                              [pl.id]: {
                                ...(editingPlan[pl.id] || { price_uzs: pl.price_uzs }),
                                price_stars: Number(e.target.value),
                              },
                            })
                          }
                          className="w-24 h-9 px-2.5 rounded-lg bg-white dark:bg-[#1C1C1E] font-mono-nums"
                        />
                        <input
                          type="number"
                          value={editingPlan[pl.id]?.price_uzs ?? pl.price_uzs}
                          onChange={(e) =>
                            setEditingPlan({
                              ...editingPlan,
                              [pl.id]: {
                                ...(editingPlan[pl.id] || { price_stars: pl.price_stars }),
                                price_uzs: Number(e.target.value),
                              },
                            })
                          }
                          className="flex-1 h-9 px-2.5 rounded-lg bg-white dark:bg-[#1C1C1E] font-mono-nums"
                        />
                        <button
                          onClick={async () => {
                            const vals = editingPlan[pl.id] || { price_stars: pl.price_stars, price_uzs: pl.price_uzs };
                            await apiFetch(`/api/admin/economy/plans/${pl.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify(vals),
                            });
                            notifyAction('Premium plan updated');
                          }}
                          className="px-3 h-9 rounded-lg bg-[#007AFF] text-white font-semibold"
                        >
                          Save
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-3">
              <h3 className="font-semibold text-sm">Заявки через Telegram ({economy.telegramOrders?.length || 0})</h3>
              {!economy.telegramOrders?.length ? (
                <p className="text-xs text-slate-500">Пока заявок нет.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {economy.telegramOrders.map((order: any) => (
                    <div key={order.id} className="rounded-xl bg-[#F2F2F7] p-3 dark:bg-[#2C2C2E]">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold">Заказ #{order.id} · @{order.username}</div>
                          <div className="mt-1 text-slate-600 dark:text-zinc-300">{order.full_name} · {order.phone}</div>
                          <div className="mt-1">{order.item_name} · {Number(order.amount_uzs).toLocaleString()} UZS</div>
                          <div className="mt-1 rounded-lg bg-white/70 px-2 py-1.5 text-slate-700 dark:bg-black/20 dark:text-zinc-200"><b>Зачем покупает:</b> {order.reason || 'Не указал причину'}</div>
                          <div className="mt-1 text-slate-400">{order.status} · {order.created_at}</div>
                        </div>
                        {order.status === 'pending' && (
                          isSenior ? (
                            <div className="flex shrink-0 gap-2">
                              <button type="button" onClick={async () => {
                                if (!window.confirm('Ты проверил оплату заказа #' + order.id + ' во внешнем Telegram-чате? Только после фактической проверки подтверждай.')) return;
                                try {
                                  const result = await apiFetch('/api/admin/economy/telegram-orders/' + order.id + '/resolve', { method: 'POST', body: JSON.stringify({ action: 'confirm' }) });
                                  setEconomy((prev: any) => ({ ...prev, telegramOrders: prev.telegramOrders.map((item: any) => item.id === order.id ? { ...item, status: 'confirmed' } : item) }));
                                  notifyAction(result.credited ? 'Заказ подтверждён · Stars зачислены' : 'Заказ подтверждён');
                                } catch (err: any) { setErrorBanner(err.message || 'Не удалось подтвердить заказ'); }
                              }} className="rounded-lg bg-emerald-600 px-3 py-2 text-[11px] font-semibold text-white transition hover:bg-emerald-500 active:scale-95">Подтвердить</button>
                              <button type="button" onClick={async () => {
                                if (!window.confirm('Отклонить заказ #' + order.id + '?')) return;
                                try {
                                  await apiFetch('/api/admin/economy/telegram-orders/' + order.id + '/resolve', { method: 'POST', body: JSON.stringify({ action: 'decline' }) });
                                  setEconomy((prev: any) => ({ ...prev, telegramOrders: prev.telegramOrders.map((item: any) => item.id === order.id ? { ...item, status: 'cancelled' } : item) }));
                                  notifyAction('Заказ отклонён');
                                } catch (err: any) { setErrorBanner(err.message || 'Не удалось отклонить заказ'); }
                              }} className="rounded-lg bg-rose-600 px-3 py-2 text-[11px] font-semibold text-white transition hover:bg-rose-500 active:scale-95">Отклонить</button>
                            </div>
                          ) : (
                            <span className="shrink-0 text-[10px] text-amber-500">Только Admin / Super Admin</span>
                          )
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white p-5 dark:bg-[#1C1C1E] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Marketplace Beta · Заказы ({(economy.marketplaceOrders || []).filter((o:any)=>marketplaceOrderFilter==='all'||o.status===marketplaceOrderFilter).length})</h3>
                <select value={marketplaceOrderFilter} onChange={(e)=>setMarketplaceOrderFilter(e.target.value)} className="rounded-lg border border-black/10 bg-transparent px-2 py-2 text-[11px] dark:border-white/10">
                  <option value="all">Все статусы</option>
                  <option value="awaiting_payment">Ожидают оплаты</option>
                  <option value="awaiting_verification">Проверка оплаты</option>
                  <option value="payment_confirmed">Оплачено</option>
                  <option value="completed">Выполнено</option>
                  <option value="rejected">Отклонено</option>
                  <option value="expired">Истекло</option>
                </select>
              </div>
              {!(economy.marketplaceOrders || []).filter((o:any)=>marketplaceOrderFilter==='all'||o.status===marketplaceOrderFilter).length ? <p className="text-xs text-slate-500">Заказов с таким статусом нет.</p> : (
                <div className="space-y-2 text-xs">
                  {(economy.marketplaceOrders || []).filter((o:any)=>marketplaceOrderFilter==='all'||o.status===marketplaceOrderFilter).map((order: any) => (
                    <div key={order.id} className="rounded-xl bg-[#F2F2F7] p-3 dark:bg-[#2C2C2E]">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="font-bold">Заказ #{order.id} · {order.service.replaceAll('_', ' ')}</div>
                          <div className="text-slate-600 dark:text-zinc-300">{order.full_name} · @{order.username} · {order.phone}</div>
                          <div>Telegram: {order.telegram_username} · Email: {order.email}</div>
                          {order.steam_login ? <div>Steam login: {order.steam_login} · сумма: {order.steam_amount_usd} USD</div> : null}
                          {order.quantity ? <div>Stars: {Number(order.quantity).toLocaleString()}</div> : null}
                          {order.months ? <div>Premium: {order.months} месяцев</div> : null}
                          <div className="font-bold">{Number(order.amount_uzs).toLocaleString()} UZS</div>
                          <div className="text-slate-400">{order.status} · {order.created_at}</div>
                          {order.admin_note ? <div className="text-amber-600">Заметка: {order.admin_note}</div> : null}
                          {order.email_sent ? <div className="text-emerald-600">Чек отправлен</div> : null}
                        </div>
                        {isSenior && order.status !== 'completed' && order.status !== 'rejected' && order.status !== 'expired' ? (
                          <div className="flex shrink-0 flex-wrap gap-2">
                            {order.status === 'awaiting_verification' ? <button onClick={async()=>{try{const r=await apiFetch('/api/admin/marketplace/orders/'+order.id,{method:'PATCH',body:JSON.stringify({action:'confirm'})});setEconomy((prev:any)=>({...prev,marketplaceOrders:prev.marketplaceOrders.map((x:any)=>x.id===order.id?{...x,status:r.status}:x)}));notifyAction('Оплата подтверждена');}catch(e:any){setErrorBanner(e.message||'Не удалось подтвердить оплату');}}} className="rounded-lg bg-emerald-600 px-3 py-2 text-[11px] font-semibold text-white">Подтвердить оплату</button> : null}
                            {order.status === 'payment_confirmed' ? <button onClick={async()=>{try{const r=await apiFetch('/api/admin/marketplace/orders/'+order.id,{method:'PATCH',body:JSON.stringify({action:'complete'})});setEconomy((prev:any)=>({...prev,marketplaceOrders:prev.marketplaceOrders.map((x:any)=>x.id===order.id?{...x,status:r.status,email_sent:r.emailSent?1:x.email_sent}:x)}));notifyAction(r.emailSent?'Заказ выполнен · чек отправлен':'Заказ выполнен');}catch(e:any){setErrorBanner(e.message||'Не удалось завершить заказ');}}} className="rounded-lg bg-blue-600 px-3 py-2 text-[11px] font-semibold text-white">Выполнено</button> : null}
                            <button onClick={async()=>{if(!window.confirm('Отклонить заказ #'+order.id+'?'))return;try{const r=await apiFetch('/api/admin/marketplace/orders/'+order.id,{method:'PATCH',body:JSON.stringify({action:'reject'})});setEconomy((prev:any)=>({...prev,marketplaceOrders:prev.marketplaceOrders.map((x:any)=>x.id===order.id?{...x,status:r.status}:x)}));notifyAction('Заказ отклонён');}catch(e:any){setErrorBanner(e.message||'Не удалось отклонить заказ');}}} className="rounded-lg bg-rose-600 px-3 py-2 text-[11px] font-semibold text-white">Отклонить</button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <section className="rounded-2xl border border-cyan-500/15 bg-white p-4 dark:bg-[#1C1C1E] sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold">Marketplace Beta · заказы ({economy.marketplaceOrders?.length || 0})</h3>
                  <p className="mt-1 text-[11px] text-slate-500">Telegram Stars, Telegram Premium и Steam. Список обновляется каждые 10 секунд.</p>
                </div>
                <span className="rounded-full bg-cyan-500/10 px-2.5 py-1 text-[10px] font-bold text-cyan-700 dark:text-cyan-200">ADMIN ONLY</span>
              </div>
              {!economy.marketplaceOrders?.length ? (
                <p className="rounded-xl bg-slate-100 p-4 text-center text-xs text-slate-500 dark:bg-white/5">Заказов Marketplace пока нет.</p>
              ) : (
                <div className="space-y-2">
                  {economy.marketplaceOrders.map((order: any) => {
                    const statusLabel: Record<string, string> = {
                      awaiting_payment: 'Ожидает оплаты',
                      awaiting_verification: 'Проверка оплаты',
                      payment_confirmed: 'Оплата подтверждена',
                      completed: 'Выполнен',
                      rejected: 'Отклонён',
                      expired: 'Истёк',
                    };
                    const serviceLabel = order.service === 'telegram_stars'
                      ? 'Telegram Stars · ' + Number(order.quantity).toLocaleString() + ' ★'
                      : order.service === 'telegram_premium'
                        ? 'Telegram Premium · ' + order.months + ' мес.'
                        : 'Steam · 
          <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
            {communities.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">No groups or channels created yet.</p>
            ) : (
              communities.map((c) => (
                <div key={c.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold text-sm">
                      {c.title} · <span className="uppercase text-[#007AFF] text-[11px]">{c.type}</span>
                    </div>
                    <div className="text-slate-400">
                      Creator: @{c.creator_username} · {c.member_count} members · {c.message_count} messages
                    </div>
                  </div>
                  {isSenior && (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/communities/${c.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ is_public: !c.is_public }),
                          });
                          notifyAction('Community visibility updated');
                        }}
                        className={`px-3 py-1.5 rounded-xl font-semibold ${
                          c.is_public ? 'bg-[#007AFF]/15 text-[#007AFF]' : 'bg-[#F2F2F7] dark:bg-[#2C2C2E]'
                        }`}
                      >
                        {c.is_public ? 'Public' : 'Private'}
                      </button>
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/communities/${c.id}`, { method: 'DELETE' });
                          notifyAction('Community deleted');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-rose-500/15 text-[#FF3B30] font-semibold"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'moderation' && (
          <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
            {reports.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">No moderation reports in queue.</p>
            ) : (
              reports.map((r) => (
                <div key={r.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      #{r.id} · {r.target_type} #{r.target_id} · {r.reason}
                    </span>
                    <span className="font-mono-nums text-slate-400">{r.status}</span>
                  </div>
                  <div className="text-slate-400">Reported by @{r.reporter_username}</div>
                  {r.status !== 'resolved' && r.status !== 'dismissed' && (
                    <div className="flex gap-2 pt-1">
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/reports/${r.id}/resolve`, {
                            method: 'POST',
                            body: JSON.stringify({ status: 'resolved', note: 'Action taken' }),
                          });
                          notifyAction('Report resolved');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-[#34C759] text-white font-semibold"
                      >
                        Resolve
                      </button>
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/reports/${r.id}/resolve`, {
                            method: 'POST',
                            body: JSON.stringify({ status: 'dismissed', note: 'Dismissed' }),
                          });
                          notifyAction('Report dismissed');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] font-semibold"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'announcements' && (
          <div className="space-y-5">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await apiFetch('/api/admin/announcements', {
                  method: 'POST',
                  body: JSON.stringify({
                    title: annTitle,
                    body: annBody,
                    targetScope: annScope,
                    selectedUserIds: annScope === 'selected' ? annSelectedUsers : [],
                  }),
                });
                setAnnTitle('');
                setAnnBody('');
                setAnnSelectedUsers([]);
                notifyAction(`Announcement sent to ${res.recipients} users`);
              }}
              className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-3"
            >
              <h3 className="font-semibold text-sm">Broadcast System Announcement</h3>
              <input
                type="text"
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="Announcement title"
                className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-sm"
                required
              />
              <textarea
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="Announcement message..."
                className="w-full p-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs resize-none"
                rows={3}
                required
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <select
                  value={annScope}
                  onChange={(e) => setAnnScope(e.target.value as any)}
                  className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs"
                >
                  <option value="all">All Approved Users</option>
                  <option value="premium">Premium Subscribers Only</option>
                  <option value="selected">Selected Users Only</option>
                </select>
                <button type="submit" className="px-4 h-10 rounded-xl bg-[#007AFF] text-white text-xs font-semibold">
                  Send Announcement
                </button>
              </div>
              {annScope === 'selected' && (
                <div className="max-h-36 overflow-y-auto rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-2.5 space-y-1 text-xs">
                  {users.map((u) => {
                    const checked = annSelectedUsers.includes(u.id);
                    return (
                      <label key={u.id} className="flex items-center justify-between px-2 py-1 rounded-lg cursor-pointer">
                        <span>
                          {u.full_name} (@{u.username})
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setAnnSelectedUsers((prev) =>
                              checked ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                            )
                          }
                        />
                      </label>
                    );
                  })}
                </div>
              )}
            </form>

            <div className="space-y-2">
              {announcements.map((a) => (
                <div key={a.id} className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-4 text-xs space-y-1">
                  <div className="font-semibold text-sm">{a.title}</div>
                  <p className="text-slate-500 dark:text-zinc-300">{a.body}</p>
                  <div className="text-[11px] text-slate-400">
                    By @{a.author_username} · Scope: {a.target_scope} · {new Date(a.created_at + 'Z').toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'settings' && platformSettings && (
          <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-5 text-xs">
            <h3 className="font-bold text-base">Platform Configuration</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  ['stories_enabled', 'Enable Stories Feature'],
                  ['gifts_enabled', 'Enable Collectible Gifts Store'],
                  ['calls_enabled', 'Enable WebRTC Audio/Video Calls'],
                  ['discovery_enabled', 'Enable Global People Discovery'],
                  ['registration_approval_required', 'Require Admin Approval for New Signups'],
                  ['maintenance_mode', 'Maintenance Mode (Non-Admins Locked)'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between p-3.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] cursor-pointer">
                  <span className="font-medium">{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(platformSettings[key])}
                    disabled={!isSenior}
                    onChange={(e) => setPlatformSettings({ ...platformSettings, [key]: e.target.checked })}
                  />
                </label>
              ))}
            </div>
            {isSenior && (
              <button
                onClick={async () => {
                  const res = await apiFetch('/api/admin/settings', {
                    method: 'PATCH',
                    body: JSON.stringify(platformSettings),
                  });
                  setPlatformSettings(res.settings);
                  notifyAction('Platform settings saved & audited');
                }}
                className="px-5 h-10 rounded-xl bg-[#007AFF] text-white font-semibold"
              >
                Save Platform Settings
              </button>
            )}
          </div>
        )}

        {tab === 'audit' && (
          <div className="space-y-6">
            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-3">
              <h3 className="font-semibold text-sm flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#007AFF]" /> Active Sessions ({activeSessions.length})
              </h3>
              <div className="space-y-2 text-xs">
                {activeSessions.map((s) => (
                  <div key={s.id} className="p-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold">
                        @{s.username} ({s.full_name}) · {s.role}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {s.ip_address || 'IP hidden'} · Expires {new Date(s.expires_at + 'Z').toLocaleDateString()}
                      </div>
                    </div>
                    {isSenior && (
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/sessions/${encodeURIComponent(s.id)}`, { method: 'DELETE' });
                          notifyAction(`Session revoked for @${s.username}`);
                        }}
                        className="px-3 h-8 rounded-lg bg-rose-500/15 text-[#FF3B30] font-semibold shrink-0"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
              {auditLogs.map((l) => (
                <div key={l.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold">{l.action}</span> ·{' '}
                    <span className="text-slate-400">
                      by @{l.admin_username || 'system'} on {l.target_type} #{l.target_id}
                    </span>
                    <div className="text-[11px] text-slate-500 font-mono-nums truncate max-w-xl">{l.details_json}</div>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono-nums shrink-0">
                    {new Date(l.created_at + 'Z').toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Explicit Confirmation Dialog Before Granting / Adjusting Stars */}
      {confirmStarsPayload && (
        <div
          className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setConfirmStarsPayload(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-[24px] bg-white dark:bg-[#1C1C1E] border border-black/10 dark:border-white/10 p-5 space-y-4 shadow-2xl nex-pop-animate"
          >
            <div className="flex items-center gap-2.5 text-[#FF9500]">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Confirm Stars Transaction</h3>
            </div>
            <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-3.5 space-y-1.5 text-xs">
              <div>
                <span className="text-slate-500 dark:text-zinc-400">Recipient:</span>{' '}
                <strong className="text-slate-900 dark:text-white">{confirmStarsPayload.targetLabel}</strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-zinc-400">Amount:</span>{' '}
                <strong className="font-mono-nums text-[#FF9500]">
                  {confirmStarsPayload.amount > 0 ? '+' : ''}
                  {confirmStarsPayload.amount} ★
                </strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-zinc-400">Audit Reason:</span>{' '}
                <span>{confirmStarsPayload.reason}</span>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmStarsPayload(null)}
                className="flex-1 h-10 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeConfirmedStars}
                className="flex-1 h-10 rounded-xl bg-[#007AFF] text-white text-xs font-semibold"
              >
                Confirm & Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {/* User Full Profile, Auth Status, Moderation History & Password Reset Modal */}
      {tab === 'emails' && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-violet-400/15 bg-white dark:bg-[#1C1C1E] p-4">
            <h2 className="text-sm font-bold">Email verification requests</h2>
            <p className="mt-1 text-xs text-slate-500">Нажми «Подготовить письмо»: создаётся одноразовый код на 10 минут и открывается Gmail. Письмо нужно отправить вручную.</p>
          </div>
          {emailRequests.length === 0 ? <p className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 text-sm text-slate-500">Новых запросов пока нет.</p> : emailRequests.map((request) => (
            <div key={request.id} className="flex flex-col gap-3 rounded-2xl bg-white dark:bg-[#1C1C1E] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0"><div className="truncate text-sm font-semibold">{request.full_name} · @{request.username}</div><div className="truncate text-xs text-slate-500">{request.email}</div><div className="mt-1 text-[10px] uppercase tracking-wide text-violet-400">{request.status}</div></div>
              {request.status !== 'verified' && <button type="button" onClick={async () => { const gmailWindow = window.open('about:blank', '_blank'); try { const result = await apiFetch(`/api/admin/email-verifications/${request.id}/prepare`, { method: 'POST' }); if (gmailWindow) { gmailWindow.location.href = result.gmailAppUrl || result.gmailUrl; window.setTimeout(() => { if (!document.hidden && !gmailWindow.closed) gmailWindow.location.href = result.gmailUrl; }, 1400); } else window.location.href = result.gmailAppUrl || result.gmailUrl; notifyAction('Gmail draft prepared · send it manually'); } catch (err: any) { gmailWindow?.close(); setErrorBanner(err.message || 'Could not prepare email'); } }} className="min-h-10 rounded-xl bg-violet-600 px-4 text-xs font-semibold text-white transition hover:bg-violet-500 active:scale-[.99]">Подготовить письмо в Gmail</button>}
            </div>
          ))}
        </div>
      )}

      {selectedUser && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setSelectedUser(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[24px] bg-white dark:bg-[#1C1C1E] border border-black/10 dark:border-white/10 p-5 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar name={selectedUser.full_name} src={selectedUser.avatar_url} size="md" />
                <div className="min-w-0">
                  <h3 className="text-base font-bold truncate">
                    {selectedUser.full_name} (@{selectedUser.username})
                  </h3>
                  <p className="text-slate-400 font-mono-nums truncate">
                    ID #{selectedUser.id} · {selectedUser.phone} · {selectedUser.status} · {selectedUser.stars_balance} ★
                  </p>
                </div>
              </div>
              <button onClick={() => setSelectedUser(null)} className="p-2 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                <X className="w-4 h-4" />
              </button>
            </div>

            {userDetails && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                    <div className="text-slate-400">Registered</div>
                    <div className="font-mono-nums font-semibold flex items-center gap-1 mt-0.5">
                      <Calendar className="w-3 h-3 text-[#007AFF]" />
                      {new Date(userDetails.user.created_at + 'Z').toLocaleDateString()}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                    <div className="text-slate-400">Last Login</div>
                    <div className="font-mono-nums font-semibold mt-0.5 truncate">
                      {userDetails.user.last_login_at
                        ? new Date(userDetails.user.last_login_at + 'Z').toLocaleString()
                        : 'Never'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                    <div className="text-slate-400">Auth Security</div>
                    <div className="font-semibold mt-0.5">
                      {userDetails.user.hasPassword ? 'Password Set' : 'No Password'} · {userDetails.user.activeSessionsCount} session(s)
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                    <div className="text-slate-400">Messages</div>
                    <div className="font-mono-nums font-bold text-sm">{userDetails.activity.messagesCount}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                    <div className="text-slate-400">Chats</div>
                    <div className="font-mono-nums font-bold text-sm">{userDetails.activity.chatsCount}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                    <div className="text-slate-400">Stories</div>
                    <div className="font-mono-nums font-bold text-sm">{userDetails.activity.storiesCount}</div>
                  </div>
                </div>

                {userDetails.user.status === 'suspended' && (
                  <div className="p-3 rounded-xl bg-amber-500/15 text-[#FF9500]">
                    Suspended {userDetails.user.suspended_until ? `until ${new Date(userDetails.user.suspended_until + 'Z').toLocaleString()}` : ''}{' '}
                    {userDetails.user.suspension_reason ? `— ${userDetails.user.suspension_reason}` : ''}
                  </div>
                )}
              </>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={async () => {
                  await apiFetch(`/api/admin/users/${selectedUser.id}/verify`, {
                    method: 'POST',
                    body: JSON.stringify({ verified: !selectedUser.is_verified }),
                  });
                  notifyAction('Verification badge updated');
                }}
                className="h-9 rounded-xl bg-[#007AFF]/15 text-[#007AFF] font-semibold"
              >
                {selectedUser.is_verified ? 'Remove Verification' : 'Verify Account'}
              </button>
              <button
                onClick={async () => {
                  const next = selectedUser.status === 'banned' ? 'approved' : 'banned';
                  await apiFetch(`/api/admin/users/${selectedUser.id}/status`, {
                    method: 'POST',
                    body: JSON.stringify({ status: next }),
                  });
                  notifyAction(`User status set to ${next}`);
                }}
                className="h-9 rounded-xl bg-rose-500/15 text-[#FF3B30] font-semibold"
              >
                {selectedUser.status === 'banned' ? 'Unban User' : 'Ban User'}
              </button>
            </div>

            {isSenior && (
              <>
                {/* Admin Secure Password Reset (Never displays password hashes/plaintext) */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiFetch(`/api/admin/users/${selectedUser.id}/reset-password`, {
                        method: 'POST',
                        body: JSON.stringify({ newPassword: resetNewPassword, reason: resetReason }),
                      });
                      setResetNewPassword('');
                      notifyAction(`Password reset for @${selectedUser.username} (active sessions revoked)`);
                    } catch (err: any) {
                      setErrorBanner(err.message);
                    }
                  }}
                  className="space-y-2 pt-3 border-t border-black/10 dark:border-white/10"
                >
                  <label className="font-semibold text-[#007AFF] flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5" /> Admin Secure Password Reset
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      minLength={6}
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      placeholder="New temporary password (6+ chars)"
                      className="flex-1 h-9 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                      required
                    />
                    <button type="submit" className="px-3.5 h-9 rounded-xl bg-[#007AFF] text-white font-semibold shrink-0">
                      Reset Password
                    </button>
                  </div>
                  <input
                    type="text"
                    value={resetReason}
                    onChange={(e) => setResetReason(e.target.value)}
                    placeholder="Reason for reset"
                    className="w-full h-9 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                  />
                </form>

                {/* Quick Stars Grant (with confirmation dialog) */}
                <div className="space-y-2 pt-3 border-t border-black/10 dark:border-white/10">
                  <label className="font-semibold text-[#FF9500] flex items-center gap-1.5">
                    <Star className="w-3.5 h-3.5" /> Grant / Revoke Stars (Requires Confirmation)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      value={starsDelta}
                      onChange={(e) => setStarsDelta(e.target.value)}
                      className="w-24 h-9 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                    />
                    <input
                      type="text"
                      value={starsReason}
                      onChange={(e) => setStarsReason(e.target.value)}
                      placeholder="Audit reason"
                      className="flex-1 h-9 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                    />
                    <button
                      type="button"
                      onClick={() => requestGrantStars(selectedUser.id, Number(starsDelta), starsReason)}
                      className="px-3.5 h-9 rounded-xl bg-[#FF9500] text-white font-semibold"
                    >
                      Give Stars
                    </button>
                  </div>
                </div>

                {/* Quick Grant Gift */}
                <div className="space-y-2 pt-3 border-t border-black/10 dark:border-white/10">
                  <label className="font-semibold text-[#FF2D55] flex items-center gap-1.5">
                    <Gift className="w-3.5 h-3.5" /> Grant Collectible Gift
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={grantGiftId}
                      onChange={(e) => setGrantGiftId(e.target.value)}
                      className="flex-1 h-9 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                    >
                      {allGiftsCatalog.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({g.rarity})
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={async () => {
                        try {
                          const r = await apiFetch(`/api/admin/users/${selectedUser.id}/gift`, {
                            method: 'POST',
                            body: JSON.stringify({ giftId: Number(grantGiftId), message: grantGiftMessage }),
                          });
                          notifyAction(`Gift granted (${r.serialNumber})`);
                        } catch (err: any) {
                          setErrorBanner(err.message);
                        }
                      }}
                      className="px-3.5 h-9 rounded-xl bg-[#FF2D55] text-white font-semibold shrink-0"
                    >
                      Give Gift
                    </button>
                  </div>
                </div>

                {/* Premium */}
                <div className="space-y-2 pt-3 border-t border-black/10 dark:border-white/10">
                  <label className="font-semibold text-[#AF52DE] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" /> NEX Premium
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={premiumDays}
                      onChange={(e) => setPremiumDays(e.target.value)}
                      className="h-9 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                    >
                      <option value="7">7 Days</option>
                      <option value="30">30 Days</option>
                      <option value="90">90 Days</option>
                      <option value="365">365 Days</option>
                    </select>
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/users/${selectedUser.id}/premium`, {
                          method: 'POST',
                          body: JSON.stringify({ grant: true, days: Number(premiumDays) }),
                        });
                        notifyAction(`Granted ${premiumDays}d Premium`);
                      }}
                      className="flex-1 h-9 rounded-xl bg-[#AF52DE] text-white font-semibold"
                    >
                      Give Premium
                    </button>
                    {selectedUser.is_premium && (
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/users/${selectedUser.id}/premium`, {
                            method: 'POST',
                            body: JSON.stringify({ grant: false }),
                          });
                          notifyAction('Premium revoked');
                        }}
                        className="px-3 h-9 rounded-xl bg-rose-500/15 text-[#FF3B30] font-semibold"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}

            {isSenior && selectedUser.role !== 'super_admin' && (
              <div className="space-y-1.5 pt-3 border-t border-black/10 dark:border-white/10">
                <label className="font-semibold text-slate-400">Role</label>
                <div className="flex gap-2">
                  {(['user', 'moderator', 'admin'] as const).map((r) => (
                    <button
                      key={r}
                      onClick={async () => {
                        await apiFetch(`/api/admin/users/${selectedUser.id}/role`, {
                          method: 'POST',
                          body: JSON.stringify({ role: r }),
                        });
                        notifyAction(`Role updated to ${r}`);
                      }}
                      className={`flex-1 h-8 rounded-xl capitalize font-semibold ${
                        selectedUser.role === r ? 'bg-[#007AFF] text-white' : 'bg-[#F2F2F7] dark:bg-[#2C2C2E]'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {userDetails?.moderationHistory?.length > 0 && (
              <div className="space-y-2 pt-3 border-t border-black/10 dark:border-white/10">
                <div className="font-semibold text-slate-400">Moderation History</div>
                <div className="space-y-1">
                  {userDetails.moderationHistory.slice(0, 6).map((mh: any) => (
                    <div key={mh.id} className="p-2 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] flex justify-between gap-2">
                      <span>
                        <strong className="uppercase">{mh.action}</strong> · {mh.reason}
                      </span>
                      <span className="text-slate-400 font-mono-nums shrink-0">
                        {new Date(mh.created_at + 'Z').toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {userDetails?.gifts?.length > 0 && (
              <div className="space-y-2 pt-3 border-t border-black/10 dark:border-white/10">
                <div className="font-semibold text-slate-400 flex items-center gap-1.5">
                  <Box className="w-3.5 h-3.5 text-[#007AFF]" /> Owned Collectibles ({userDetails.gifts.length})
                </div>
                <div className="space-y-1">
                  {userDetails.gifts.slice(0, 6).map((g: any) => (
                    <div key={g.id} className="flex justify-between p-2 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                      <span>{g.name}</span>
                      <span className="font-mono-nums text-[#007AFF]">{g.serial_number}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
 + order.steam_amount_usd;
                    const canConfirm = order.status === 'awaiting_verification';
                    const canComplete = order.status === 'payment_confirmed';
                    const canReject = ['awaiting_payment', 'awaiting_verification', 'payment_confirmed'].includes(order.status);
                    const resolveOrder = async (action: 'confirm' | 'complete' | 'reject') => {
                      let adminNote = '';
                      if (action === 'reject') {
                        const reason = window.prompt('Причина отклонения заказа #' + order.id + ' (можно оставить пустым).', order.admin_note || '');
                        if (reason === null) return;
                        adminNote = reason;
                      } else {
                        const promptText = action === 'confirm'
                          ? 'Подтверди, что перевод по заказу #' + order.id + ' действительно поступил.'
                          : 'Подтверди выполнение заказа #' + order.id + '.';
                        if (!window.confirm(promptText)) return;
                      }
                      try {
                        const result = await apiFetch('/api/admin/marketplace/orders/' + order.id, {
                          method: 'PATCH',
                          body: JSON.stringify({ action, adminNote }),
                        });
                        setEconomy((prev: any) => ({
                          ...prev,
                          marketplaceOrders: (prev.marketplaceOrders || []).map((item: any) =>
                            item.id === order.id ? { ...item, status: result.status, admin_note: adminNote } : item
                          ),
                        }));
                        notifyAction(action === 'confirm' ? 'Оплата подтверждена' : action === 'complete' ? 'Заказ отмечен выполненным' : 'Заказ отклонён');
                      } catch (err: any) {
                        setErrorBanner(err.message || 'Не удалось обновить заказ Marketplace');
                      }
                    };
                    return (
                      <article key={order.id} className="rounded-xl border border-black/5 bg-[#F2F2F7] p-3 dark:border-white/10 dark:bg-[#2C2C2E]">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold">Заказ #{order.id} · {serviceLabel}</div>
                            <div className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">{order.full_name} · @{order.username} · {order.phone || 'Телефон не указан'}</div>
                            <div className="mt-2 grid grid-cols-1 gap-1 text-[11px] sm:grid-cols-2">
                              <span>Telegram: <b>{order.telegram_username}</b></span>
                              {order.service === 'steam_topup' && <span>Steam login: <b>{order.steam_login}</b></span>}
                              <span>Email: <b className="break-all">{order.email}</b></span>
                              <span>Сумма: <b className="tabular-nums">{Number(order.amount_uzs).toLocaleString()} UZS</b></span>
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-slate-500 dark:text-zinc-400">
                              <span>{order.created_at}</span><span>·</span><span>Чек: {order.email_sent ? 'отправлен' : 'не отправлен / не настроен'}</span>
                            </div>
                            {order.admin_note && <p className="mt-2 rounded-lg bg-white/70 p-2 text-[11px] dark:bg-black/20">Комментарий: {order.admin_note}</p>}
                          </div>
                          <span className={'rounded-full px-2.5 py-1 text-[10px] font-bold ' + (order.status === 'completed' ? 'bg-emerald-500/10 text-emerald-600' : order.status === 'rejected' || order.status === 'expired' ? 'bg-rose-500/10 text-rose-600' : 'bg-amber-500/10 text-amber-700 dark:text-amber-200')}>
                            {statusLabel[order.status] || order.status}
                          </span>
                        </div>
                        {isSenior && (canConfirm || canComplete || canReject) && (
                          <div className="mt-3 flex flex-wrap gap-2 border-t border-black/5 pt-3 dark:border-white/10">
                            {canConfirm && <button type="button" onClick={() => resolveOrder('confirm')} className="rounded-lg bg-emerald-600 px-3 py-2 text-[11px] font-semibold text-white active:scale-95">Подтвердить оплату</button>}
                            {canComplete && <button type="button" onClick={() => resolveOrder('complete')} className="rounded-lg bg-[#007AFF] px-3 py-2 text-[11px] font-semibold text-white active:scale-95">Выполнено</button>}
                            {canReject && <button type="button" onClick={() => resolveOrder('reject')} className="rounded-lg bg-rose-600 px-3 py-2 text-[11px] font-semibold text-white active:scale-95">Отклонить</button>}
                          </div>
                        )}
                        {!isSenior && canConfirm && <p className="mt-2 text-[10px] text-amber-600">Подтверждение доступно только старшему администратору.</p>}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

          </div>
        )}

        {tab === 'communities' && (
          <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
            {communities.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">No groups or channels created yet.</p>
            ) : (
              communities.map((c) => (
                <div key={c.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold text-sm">
                      {c.title} · <span className="uppercase text-[#007AFF] text-[11px]">{c.type}</span>
                    </div>
                    <div className="text-slate-400">
                      Creator: @{c.creator_username} · {c.member_count} members · {c.message_count} messages
                    </div>
                  </div>
                  {isSenior && (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/communities/${c.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ is_public: !c.is_public }),
                          });
                          notifyAction('Community visibility updated');
                        }}
                        className={`px-3 py-1.5 rounded-xl font-semibold ${
                          c.is_public ? 'bg-[#007AFF]/15 text-[#007AFF]' : 'bg-[#F2F2F7] dark:bg-[#2C2C2E]'
                        }`}
                      >
                        {c.is_public ? 'Public' : 'Private'}
                      </button>
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/communities/${c.id}`, { method: 'DELETE' });
                          notifyAction('Community deleted');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-rose-500/15 text-[#FF3B30] font-semibold"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'moderation' && (
          <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
            {reports.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">No moderation reports in queue.</p>
            ) : (
              reports.map((r) => (
                <div key={r.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      #{r.id} · {r.target_type} #{r.target_id} · {r.reason}
                    </span>
                    <span className="font-mono-nums text-slate-400">{r.status}</span>
                  </div>
                  <div className="text-slate-400">Reported by @{r.reporter_username}</div>
                  {r.status !== 'resolved' && r.status !== 'dismissed' && (
                    <div className="flex gap-2 pt-1">
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/reports/${r.id}/resolve`, {
                            method: 'POST',
                            body: JSON.stringify({ status: 'resolved', note: 'Action taken' }),
                          });
                          notifyAction('Report resolved');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-[#34C759] text-white font-semibold"
                      >
                        Resolve
                      </button>
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/reports/${r.id}/resolve`, {
                            method: 'POST',
                            body: JSON.stringify({ status: 'dismissed', note: 'Dismissed' }),
                          });
                          notifyAction('Report dismissed');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] font-semibold"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'announcements' && (
          <div className="space-y-5">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await apiFetch('/api/admin/announcements', {
                  method: 'POST',
                  body: JSON.stringify({
                    title: annTitle,
                    body: annBody,
                    targetScope: annScope,
                    selectedUserIds: annScope === 'selected' ? annSelectedUsers : [],
                  }),
                });
                setAnnTitle('');
                setAnnBody('');
                setAnnSelectedUsers([]);
                notifyAction(`Announcement sent to ${res.recipients} users`);
              }}
              className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-3"
            >
              <h3 className="font-semibold text-sm">Broadcast System Announcement</h3>
              <input
                type="text"
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="Announcement title"
                className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-sm"
                required
              />
              <textarea
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="Announcement message..."
                className="w-full p-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs resize-none"
                rows={3}
                required
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <select
                  value={annScope}
                  onChange={(e) => setAnnScope(e.target.value as any)}
                  className="h-10 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs"
                >
                  <option value="all">All Approved Users</option>
                  <option value="premium">Premium Subscribers Only</option>
                  <option value="selected">Selected Users Only</option>
                </select>
                <button type="submit" className="px-4 h-10 rounded-xl bg-[#007AFF] text-white text-xs font-semibold">
                  Send Announcement
                </button>
              </div>
              {annScope === 'selected' && (
                <div className="max-h-36 overflow-y-auto rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-2.5 space-y-1 text-xs">
                  {users.map((u) => {
                    const checked = annSelectedUsers.includes(u.id);
                    return (
                      <label key={u.id} className="flex items-center justify-between px-2 py-1 rounded-lg cursor-pointer">
                        <span>
                          {u.full_name} (@{u.username})
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setAnnSelectedUsers((prev) =>
                              checked ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                            )
                          }
                        />
                      </label>
                    );
                  })}
                </div>
              )}
            </form>

            <div className="space-y-2">
              {announcements.map((a) => (
                <div key={a.id} className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-4 text-xs space-y-1">
                  <div className="font-semibold text-sm">{a.title}</div>
                  <p className="text-slate-500 dark:text-zinc-300">{a.body}</p>
                  <div className="text-[11px] text-slate-400">
                    By @{a.author_username} · Scope: {a.target_scope} · {new Date(a.created_at + 'Z').toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'settings' && platformSettings && (
          <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-5 text-xs">
            <h3 className="font-bold text-base">Platform Configuration</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  ['stories_enabled', 'Enable Stories Feature'],
                  ['gifts_enabled', 'Enable Collectible Gifts Store'],
                  ['calls_enabled', 'Enable WebRTC Audio/Video Calls'],
                  ['discovery_enabled', 'Enable Global People Discovery'],
                  ['registration_approval_required', 'Require Admin Approval for New Signups'],
                  ['maintenance_mode', 'Maintenance Mode (Non-Admins Locked)'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between p-3.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] cursor-pointer">
                  <span className="font-medium">{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(platformSettings[key])}
                    disabled={!isSenior}
                    onChange={(e) => setPlatformSettings({ ...platformSettings, [key]: e.target.checked })}
                  />
                </label>
              ))}
            </div>
            {isSenior && (
              <button
                onClick={async () => {
                  const res = await apiFetch('/api/admin/settings', {
                    method: 'PATCH',
                    body: JSON.stringify(platformSettings),
                  });
                  setPlatformSettings(res.settings);
                  notifyAction('Platform settings saved & audited');
                }}
                className="px-5 h-10 rounded-xl bg-[#007AFF] text-white font-semibold"
              >
                Save Platform Settings
              </button>
            )}
          </div>
        )}

        {tab === 'audit' && (
          <div className="space-y-6">
            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 space-y-3">
              <h3 className="font-semibold text-sm flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#007AFF]" /> Active Sessions ({activeSessions.length})
              </h3>
              <div className="space-y-2 text-xs">
                {activeSessions.map((s) => (
                  <div key={s.id} className="p-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold">
                        @{s.username} ({s.full_name}) · {s.role}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {s.ip_address || 'IP hidden'} · Expires {new Date(s.expires_at + 'Z').toLocaleDateString()}
                      </div>
                    </div>
                    {isSenior && (
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/sessions/${encodeURIComponent(s.id)}`, { method: 'DELETE' });
                          notifyAction(`Session revoked for @${s.username}`);
                        }}
                        className="px-3 h-8 rounded-lg bg-rose-500/15 text-[#FF3B30] font-semibold shrink-0"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
              {auditLogs.map((l) => (
                <div key={l.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold">{l.action}</span> ·{' '}
                    <span className="text-slate-400">
                      by @{l.admin_username || 'system'} on {l.target_type} #{l.target_id}
                    </span>
                    <div className="text-[11px] text-slate-500 font-mono-nums truncate max-w-xl">{l.details_json}</div>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono-nums shrink-0">
                    {new Date(l.created_at + 'Z').toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Explicit Confirmation Dialog Before Granting / Adjusting Stars */}
      {confirmStarsPayload && (
        <div
          className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setConfirmStarsPayload(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-[24px] bg-white dark:bg-[#1C1C1E] border border-black/10 dark:border-white/10 p-5 space-y-4 shadow-2xl nex-pop-animate"
          >
            <div className="flex items-center gap-2.5 text-[#FF9500]">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Confirm Stars Transaction</h3>
            </div>
            <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-3.5 space-y-1.5 text-xs">
              <div>
                <span className="text-slate-500 dark:text-zinc-400">Recipient:</span>{' '}
                <strong className="text-slate-900 dark:text-white">{confirmStarsPayload.targetLabel}</strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-zinc-400">Amount:</span>{' '}
                <strong className="font-mono-nums text-[#FF9500]">
                  {confirmStarsPayload.amount > 0 ? '+' : ''}
                  {confirmStarsPayload.amount} ★
                </strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-zinc-400">Audit Reason:</span>{' '}
                <span>{confirmStarsPayload.reason}</span>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmStarsPayload(null)}
                className="flex-1 h-10 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeConfirmedStars}
                className="flex-1 h-10 rounded-xl bg-[#007AFF] text-white text-xs font-semibold"
              >
                Confirm & Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {/* User Full Profile, Auth Status, Moderation History & Password Reset Modal */}
      {tab === 'emails' && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-violet-400/15 bg-white dark:bg-[#1C1C1E] p-4">
            <h2 className="text-sm font-bold">Email verification requests</h2>
            <p className="mt-1 text-xs text-slate-500">Нажми «Подготовить письмо»: создаётся одноразовый код на 10 минут и открывается Gmail. Письмо нужно отправить вручную.</p>
          </div>
          {emailRequests.length === 0 ? <p className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-5 text-sm text-slate-500">Новых запросов пока нет.</p> : emailRequests.map((request) => (
            <div key={request.id} className="flex flex-col gap-3 rounded-2xl bg-white dark:bg-[#1C1C1E] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0"><div className="truncate text-sm font-semibold">{request.full_name} · @{request.username}</div><div className="truncate text-xs text-slate-500">{request.email}</div><div className="mt-1 text-[10px] uppercase tracking-wide text-violet-400">{request.status}</div></div>
              {request.status !== 'verified' && <button type="button" onClick={async () => { const gmailWindow = window.open('about:blank', '_blank'); try { const result = await apiFetch(`/api/admin/email-verifications/${request.id}/prepare`, { method: 'POST' }); if (gmailWindow) { gmailWindow.location.href = result.gmailAppUrl || result.gmailUrl; window.setTimeout(() => { if (!document.hidden && !gmailWindow.closed) gmailWindow.location.href = result.gmailUrl; }, 1400); } else window.location.href = result.gmailAppUrl || result.gmailUrl; notifyAction('Gmail draft prepared · send it manually'); } catch (err: any) { gmailWindow?.close(); setErrorBanner(err.message || 'Could not prepare email'); } }} className="min-h-10 rounded-xl bg-violet-600 px-4 text-xs font-semibold text-white transition hover:bg-violet-500 active:scale-[.99]">Подготовить письмо в Gmail</button>}
            </div>
          ))}
        </div>
      )}

      {selectedUser && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setSelectedUser(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[24px] bg-white dark:bg-[#1C1C1E] border border-black/10 dark:border-white/10 p-5 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar name={selectedUser.full_name} src={selectedUser.avatar_url} size="md" />
                <div className="min-w-0">
                  <h3 className="text-base font-bold truncate">
                    {selectedUser.full_name} (@{selectedUser.username})
                  </h3>
                  <p className="text-slate-400 font-mono-nums truncate">
                    ID #{selectedUser.id} · {selectedUser.phone} · {selectedUser.status} · {selectedUser.stars_balance} ★
                  </p>
                </div>
              </div>
              <button onClick={() => setSelectedUser(null)} className="p-2 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                <X className="w-4 h-4" />
              </button>
            </div>

            {userDetails && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                    <div className="text-slate-400">Registered</div>
                    <div className="font-mono-nums font-semibold flex items-center gap-1 mt-0.5">
                      <Calendar className="w-3 h-3 text-[#007AFF]" />
                      {new Date(userDetails.user.created_at + 'Z').toLocaleDateString()}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                    <div className="text-slate-400">Last Login</div>
                    <div className="font-mono-nums font-semibold mt-0.5 truncate">
                      {userDetails.user.last_login_at
                        ? new Date(userDetails.user.last_login_at + 'Z').toLocaleString()
                        : 'Never'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                    <div className="text-slate-400">Auth Security</div>
                    <div className="font-semibold mt-0.5">
                      {userDetails.user.hasPassword ? 'Password Set' : 'No Password'} · {userDetails.user.activeSessionsCount} session(s)
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                    <div className="text-slate-400">Messages</div>
                    <div className="font-mono-nums font-bold text-sm">{userDetails.activity.messagesCount}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                    <div className="text-slate-400">Chats</div>
                    <div className="font-mono-nums font-bold text-sm">{userDetails.activity.chatsCount}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                    <div className="text-slate-400">Stories</div>
                    <div className="font-mono-nums font-bold text-sm">{userDetails.activity.storiesCount}</div>
                  </div>
                </div>

                {userDetails.user.status === 'suspended' && (
                  <div className="p-3 rounded-xl bg-amber-500/15 text-[#FF9500]">
                    Suspended {userDetails.user.suspended_until ? `until ${new Date(userDetails.user.suspended_until + 'Z').toLocaleString()}` : ''}{' '}
                    {userDetails.user.suspension_reason ? `— ${userDetails.user.suspension_reason}` : ''}
                  </div>
                )}
              </>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={async () => {
                  await apiFetch(`/api/admin/users/${selectedUser.id}/verify`, {
                    method: 'POST',
                    body: JSON.stringify({ verified: !selectedUser.is_verified }),
                  });
                  notifyAction('Verification badge updated');
                }}
                className="h-9 rounded-xl bg-[#007AFF]/15 text-[#007AFF] font-semibold"
              >
                {selectedUser.is_verified ? 'Remove Verification' : 'Verify Account'}
              </button>
              <button
                onClick={async () => {
                  const next = selectedUser.status === 'banned' ? 'approved' : 'banned';
                  await apiFetch(`/api/admin/users/${selectedUser.id}/status`, {
                    method: 'POST',
                    body: JSON.stringify({ status: next }),
                  });
                  notifyAction(`User status set to ${next}`);
                }}
                className="h-9 rounded-xl bg-rose-500/15 text-[#FF3B30] font-semibold"
              >
                {selectedUser.status === 'banned' ? 'Unban User' : 'Ban User'}
              </button>
            </div>

            {isSenior && (
              <>
                {/* Admin Secure Password Reset (Never displays password hashes/plaintext) */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiFetch(`/api/admin/users/${selectedUser.id}/reset-password`, {
                        method: 'POST',
                        body: JSON.stringify({ newPassword: resetNewPassword, reason: resetReason }),
                      });
                      setResetNewPassword('');
                      notifyAction(`Password reset for @${selectedUser.username} (active sessions revoked)`);
                    } catch (err: any) {
                      setErrorBanner(err.message);
                    }
                  }}
                  className="space-y-2 pt-3 border-t border-black/10 dark:border-white/10"
                >
                  <label className="font-semibold text-[#007AFF] flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5" /> Admin Secure Password Reset
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      minLength={6}
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      placeholder="New temporary password (6+ chars)"
                      className="flex-1 h-9 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                      required
                    />
                    <button type="submit" className="px-3.5 h-9 rounded-xl bg-[#007AFF] text-white font-semibold shrink-0">
                      Reset Password
                    </button>
                  </div>
                  <input
                    type="text"
                    value={resetReason}
                    onChange={(e) => setResetReason(e.target.value)}
                    placeholder="Reason for reset"
                    className="w-full h-9 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                  />
                </form>

                {/* Quick Stars Grant (with confirmation dialog) */}
                <div className="space-y-2 pt-3 border-t border-black/10 dark:border-white/10">
                  <label className="font-semibold text-[#FF9500] flex items-center gap-1.5">
                    <Star className="w-3.5 h-3.5" /> Grant / Revoke Stars (Requires Confirmation)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      value={starsDelta}
                      onChange={(e) => setStarsDelta(e.target.value)}
                      className="w-24 h-9 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                    />
                    <input
                      type="text"
                      value={starsReason}
                      onChange={(e) => setStarsReason(e.target.value)}
                      placeholder="Audit reason"
                      className="flex-1 h-9 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                    />
                    <button
                      type="button"
                      onClick={() => requestGrantStars(selectedUser.id, Number(starsDelta), starsReason)}
                      className="px-3.5 h-9 rounded-xl bg-[#FF9500] text-white font-semibold"
                    >
                      Give Stars
                    </button>
                  </div>
                </div>

                {/* Quick Grant Gift */}
                <div className="space-y-2 pt-3 border-t border-black/10 dark:border-white/10">
                  <label className="font-semibold text-[#FF2D55] flex items-center gap-1.5">
                    <Gift className="w-3.5 h-3.5" /> Grant Collectible Gift
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={grantGiftId}
                      onChange={(e) => setGrantGiftId(e.target.value)}
                      className="flex-1 h-9 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                    >
                      {allGiftsCatalog.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({g.rarity})
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={async () => {
                        try {
                          const r = await apiFetch(`/api/admin/users/${selectedUser.id}/gift`, {
                            method: 'POST',
                            body: JSON.stringify({ giftId: Number(grantGiftId), message: grantGiftMessage }),
                          });
                          notifyAction(`Gift granted (${r.serialNumber})`);
                        } catch (err: any) {
                          setErrorBanner(err.message);
                        }
                      }}
                      className="px-3.5 h-9 rounded-xl bg-[#FF2D55] text-white font-semibold shrink-0"
                    >
                      Give Gift
                    </button>
                  </div>
                </div>

                {/* Premium */}
                <div className="space-y-2 pt-3 border-t border-black/10 dark:border-white/10">
                  <label className="font-semibold text-[#AF52DE] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" /> NEX Premium
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={premiumDays}
                      onChange={(e) => setPremiumDays(e.target.value)}
                      className="h-9 px-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E]"
                    >
                      <option value="7">7 Days</option>
                      <option value="30">30 Days</option>
                      <option value="90">90 Days</option>
                      <option value="365">365 Days</option>
                    </select>
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/users/${selectedUser.id}/premium`, {
                          method: 'POST',
                          body: JSON.stringify({ grant: true, days: Number(premiumDays) }),
                        });
                        notifyAction(`Granted ${premiumDays}d Premium`);
                      }}
                      className="flex-1 h-9 rounded-xl bg-[#AF52DE] text-white font-semibold"
                    >
                      Give Premium
                    </button>
                    {selectedUser.is_premium && (
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/users/${selectedUser.id}/premium`, {
                            method: 'POST',
                            body: JSON.stringify({ grant: false }),
                          });
                          notifyAction('Premium revoked');
                        }}
                        className="px-3 h-9 rounded-xl bg-rose-500/15 text-[#FF3B30] font-semibold"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}

            {isSenior && selectedUser.role !== 'super_admin' && (
              <div className="space-y-1.5 pt-3 border-t border-black/10 dark:border-white/10">
                <label className="font-semibold text-slate-400">Role</label>
                <div className="flex gap-2">
                  {(['user', 'moderator', 'admin'] as const).map((r) => (
                    <button
                      key={r}
                      onClick={async () => {
                        await apiFetch(`/api/admin/users/${selectedUser.id}/role`, {
                          method: 'POST',
                          body: JSON.stringify({ role: r }),
                        });
                        notifyAction(`Role updated to ${r}`);
                      }}
                      className={`flex-1 h-8 rounded-xl capitalize font-semibold ${
                        selectedUser.role === r ? 'bg-[#007AFF] text-white' : 'bg-[#F2F2F7] dark:bg-[#2C2C2E]'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {userDetails?.moderationHistory?.length > 0 && (
              <div className="space-y-2 pt-3 border-t border-black/10 dark:border-white/10">
                <div className="font-semibold text-slate-400">Moderation History</div>
                <div className="space-y-1">
                  {userDetails.moderationHistory.slice(0, 6).map((mh: any) => (
                    <div key={mh.id} className="p-2 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] flex justify-between gap-2">
                      <span>
                        <strong className="uppercase">{mh.action}</strong> · {mh.reason}
                      </span>
                      <span className="text-slate-400 font-mono-nums shrink-0">
                        {new Date(mh.created_at + 'Z').toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {userDetails?.gifts?.length > 0 && (
              <div className="space-y-2 pt-3 border-t border-black/10 dark:border-white/10">
                <div className="font-semibold text-slate-400 flex items-center gap-1.5">
                  <Box className="w-3.5 h-3.5 text-[#007AFF]" /> Owned Collectibles ({userDetails.gifts.length})
                </div>
                <div className="space-y-1">
                  {userDetails.gifts.slice(0, 6).map((g: any) => (
                    <div key={g.id} className="flex justify-between p-2 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E]">
                      <span>{g.name}</span>
                      <span className="font-mono-nums text-[#007AFF]">{g.serial_number}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
