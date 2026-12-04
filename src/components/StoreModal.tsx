import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  ArrowLeft,
  Gift,
  Star,
  Sparkles,
  Palette,
  MessageCircle,
  Check,
  Send,
  Search,
  Heart,
  Layers,
  Tag,
  ArrowUpDown,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { Gift3DCanvas } from './Gift3DCanvas';
import { GiftCardVisual } from './GiftCardVisual';
import type { GiftInventoryItem, GiftItem, GiftMarketplaceListing, PublicUser, SelfUser } from '../types';

interface StoreModalProps {
  currentUser: SelfUser;
  initialSection?: 'gifts' | 'collections' | 'marketplace' | 'favorites' | 'stars' | 'premium' | 'items' | 'inventory' | 'topups';
  preselectedRecipientId?: number | null;
  onClose: () => void;
  onRefreshUser: () => void;
  onInspectGift?: (inventoryId: number) => void;
}

const COLLECTION_META: Record<string, { color: string; model: string; tagline: string }> = {
  Flowers: { color: '#EC4899', model: 'lotus', tagline: 'Crystal blooms & botanical glass' },
  Jewelry: { color: '#06B6D4', model: 'ring', tagline: 'Solitaire cuts & cathedral bands' },
  Luxury: { color: '#F59E0B', model: 'trophy', tagline: 'Champagne gold & obsidian awards' },
  Animals: { color: '#F97316', model: 'phoenix', tagline: 'Mythic crests & spirit guardians' },
  Space: { color: '#38BDF8', model: 'rocket', tagline: 'Orbital craft & starlight helmets' },
  Technology: { color: '#22D3EE', model: 'orb', tagline: 'Quantum cores & holographic relays' },
  Fantasy: { color: '#8B5CF6', model: 'crystal_heart', tagline: 'Arcane relics & enchanted prisms' },
  Seasonal: { color: '#10B981', model: 'lantern', tagline: 'Solstice lanterns & frost crowns' },
  Celebration: { color: '#FB7185', model: 'trophy', tagline: 'Jubilee chalices & radiant roses' },
  Exclusive: { color: '#A855F7', model: 'prism', tagline: 'Curated NEX founder studio cuts' },
  Legendary: { color: '#FBBF24', model: 'crown', tagline: 'Sovereign regalia & celestial gold' },
  'Limited Edition': { color: '#F43F5E', model: 'crown', tagline: 'Numbered serialized drops' },
};

export const StoreModal: React.FC<StoreModalProps> = ({
  currentUser,
  initialSection = 'gifts',
  preselectedRecipientId = null,
  onClose,
  onRefreshUser,
  onInspectGift,
}) => {
  const premiumSwipeStartX = useRef<number | null>(null);
  const premiumSwipeStartY = useRef<number | null>(null);
  const [section, setSection] = useState<
    'gifts' | 'collections' | 'marketplace' | 'favorites' | 'stars' | 'premium' | 'items' | 'inventory' | 'topups'
  >(initialSection || 'stars');

  const [store, setStore] = useState<any>(null);
  const [ledger, setLedger] = useState<any[]>([]);
  const [contacts, setContacts] = useState<PublicUser[]>([]);

  // Paginated 1,000+ Catalog State
  const [catalogGifts, setCatalogGifts] = useState<GiftItem[]>([]);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogTotalPages, setCatalogTotalPages] = useState(1);
  const [catalogLoading, setCatalogLoading] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [collectionFilter, setCollectionFilter] = useState<string>('all');
  const [rarityFilter, setRarityFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<string>('featured');
  const [limitedOnly, setLimitedOnly] = useState(false);

  // Marketplace State
  const [marketplaceListings, setMarketplaceListings] = useState<GiftMarketplaceListing[]>([]);
  const [marketLoading, setMarketLoading] = useState(false);

  const [spotlightGift, setSpotlightGift] = useState<GiftItem | null>(null);

  // Gift purchase/send modal state
  const [activeGift, setActiveGift] = useState<GiftItem | null>(null);
  const [recipientId, setRecipientId] = useState<number | ''>(preselectedRecipientId || '');
  const [giftMessage, setGiftMessage] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);

  // Payment checkout state
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err' | 'info'; text: string; url?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [marketConfig, setMarketConfig] = useState<any>(null);
  const [marketOrders, setMarketOrders] = useState<any[]>([]);
  const [marketService, setMarketService] = useState<'telegram_stars' | 'telegram_premium' | 'steam_topup'>('telegram_stars');
  const [marketStarsQty, setMarketStarsQty] = useState(100);
  const [marketPremiumMonths, setMarketPremiumMonths] = useState(3);
  const [marketSteamUsd, setMarketSteamUsd] = useState(10);
  const [marketTelegramUsername, setMarketTelegramUsername] = useState(currentUser.username ? '@' + currentUser.username.replace(/^@/, '') : '');
  const [marketSteamLogin, setMarketSteamLogin] = useState('');
  const [marketEmail, setMarketEmail] = useState('');
  const [activeMarketOrder, setActiveMarketOrder] = useState<any>(null);
  const [marketError, setMarketError] = useState('');
  const [marketNow, setMarketNow] = useState(Date.now());

  const loadStoreMeta = async () => {
    const [sData, wData, cData, marketplaceData] = await Promise.all([
      apiFetch('/api/store'),
      apiFetch('/api/wallet/transactions'),
      apiFetch('/api/contacts'),
      apiFetch('/api/marketplace/config').catch(() => ({ enabled: false })),
    ]);
    setStore(sData);
    setLedger(wData.ledger || []);
    setContacts(cData.contacts || []);
    setMarketConfig(marketplaceData);
    if (sData.gifts?.length > 0 && !spotlightGift) {
      setSpotlightGift(sData.gifts.find((g: GiftItem) => g.is_featured) || sData.gifts[0]);
    }
  };

  const loadCatalog = async (pageToLoad = 1, append = false) => {
    setCatalogLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(pageToLoad),
        limit: '24',
        collection: collectionFilter,
        rarity: rarityFilter,
        sort: sortBy,
      });
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      if (section === 'favorites') params.set('favoritesOnly', 'true');
      if (limitedOnly) params.set('limitedOnly', 'true');

      const data = await apiFetch(`/api/gifts/catalog?${params.toString()}`);
      const nextGifts: GiftItem[] = data.gifts || [];
      setCatalogGifts((prev) => (append ? [...prev, ...nextGifts] : nextGifts));
      setCatalogTotal(data.total || 0);
      setCatalogPage(data.page || 1);
      setCatalogTotalPages(data.totalPages || 1);
      if (!append && nextGifts.length > 0 && !spotlightGift) {
        setSpotlightGift(nextGifts[0]);
      }
    } catch {}
    finally {
      setCatalogLoading(false);
    }
  };

  const loadMarketplace = async () => {
    setMarketLoading(true);
    try {
      const params = new URLSearchParams({
        collection: collectionFilter,
        rarity: rarityFilter,
        sort: sortBy === 'price_asc' || sortBy === 'price_desc' ? sortBy : 'newest',
      });
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      const data = await apiFetch(`/api/gifts/marketplace?${params.toString()}`);
      setMarketplaceListings(data.listings || []);
    } catch {}
    finally {
      setMarketLoading(false);
    }
  };

  useEffect(() => {
    loadStoreMeta().catch(() => {});
  }, []);
  useEffect(() => {
    if (section !== 'topups') return;
    let active = true;
    const refresh = async () => {
      try {
        const [config, history] = await Promise.all([
          apiFetch('/api/marketplace/config'),
          apiFetch('/api/marketplace/orders/mine'),
        ]);
        if (!active) return;
        setMarketConfig(config);
        setMarketOrders(history.orders || []);
        if (activeMarketOrder?.order?.id) {
          const latest = (history.orders || []).find((item: any) => item.id === activeMarketOrder.order.id);
          if (latest) setActiveMarketOrder((prev: any) => ({ ...prev, order: { ...prev.order, ...latest } }));
        } else {
          const resumable = (history.orders || []).find((item: any) =>
            ['awaiting_payment', 'awaiting_verification', 'payment_confirmed'].includes(item.status)
          );
          if (resumable) setActiveMarketOrder({
            order: { ...resumable, amountUzs: resumable.amount_uzs, expiresAt: resumable.expires_at },
            payment: config.payment,
          });
        }
      } catch (error: any) {
        if (active) setMarketError(error?.message || 'Не удалось загрузить Marketplace.');
      }
    };
    refresh();
    const timer = window.setInterval(refresh, 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, [section, activeMarketOrder?.order?.id]);
  useEffect(() => {
    if (!activeMarketOrder?.order?.expiresAt && !activeMarketOrder?.order?.expires_at) return;
    const timer = window.setInterval(() => setMarketNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeMarketOrder?.order?.expiresAt, activeMarketOrder?.order?.expires_at]);

  useEffect(() => {
    if (section === 'gifts' || section === 'favorites') {
      const timer = setTimeout(() => {
        loadCatalog(1, false);
      }, 160);
      return () => clearTimeout(timer);
    }
    if (section === 'marketplace') {
      const timer = setTimeout(() => {
        loadMarketplace();
      }, 160);
      return () => clearTimeout(timer);
    }
  }, [section, collectionFilter, rarityFilter, sortBy, searchQuery, limitedOnly]);

  const handleToggleFavorite = async (giftId: number) => {
    try {
      const res = await apiFetch(`/api/gifts/${giftId}/favorite`, { method: 'POST' });
      const nextFav = Boolean(res.is_favorite);
      setCatalogGifts((prev) =>
        section === 'favorites' && !nextFav
          ? prev.filter((g) => g.id !== giftId)
          : prev.map((g) => (g.id === giftId ? { ...g, is_favorite: nextFav } : g))
      );
      if (spotlightGift?.id === giftId) {
        setSpotlightGift((prev) => (prev ? { ...prev, is_favorite: nextFav } : null));
      }
    } catch {}
  };

  const handleBuyOrSendGift = async () => {
    if (!activeGift) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/api/gifts/purchase', {
        method: 'POST',
        body: JSON.stringify({
          giftId: activeGift.id,
          recipientId: recipientId ? Number(recipientId) : null,
          message: giftMessage,
          isAnonymous,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      setFeedback({
        type: 'ok',
        text: recipientId ? `3D Collectible "${activeGift.name}" sent!` : `"${activeGift.name}" minted to your Gift Inventory.`,
      });
      setActiveGift(null);
      setGiftMessage('');
      await Promise.all([loadStoreMeta(), loadCatalog(1, false)]);
      onRefreshUser();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleBuyMarketplace = async (listing: GiftMarketplaceListing) => {
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/gifts/marketplace/${listing.listing_id}/buy`, {
        method: 'POST',
        body: JSON.stringify({ idempotencyKey: crypto.randomUUID() }),
      });
      setFeedback({ type: 'ok', text: `Acquired ${listing.name} (${listing.serial_number}) from Marketplace!` });
      await Promise.all([loadStoreMeta(), loadMarketplace()]);
      onRefreshUser();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleCancelListing = async (listingId: number) => {
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/gifts/marketplace/${listingId}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: 'Marketplace listing removed.' });
      await Promise.all([loadStoreMeta(), loadMarketplace()]);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleBuyStoreItem = async (itemId: number) => {
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/api/store/buy-item', {
        method: 'POST',
        body: JSON.stringify({ itemId, idempotencyKey: crypto.randomUUID() }),
      });
      setFeedback({ type: 'ok', text: 'Item unlocked!' });
      await loadStoreMeta();
      onRefreshUser();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleActivatePremiumStars = async (planId: number) => {
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/api/premium/activate-with-stars', {
        method: 'POST',
        body: JSON.stringify({ planId, idempotencyKey: crypto.randomUUID() }),
      });
      setFeedback({ type: 'ok', text: 'NEX Premium activated!' });
      await loadStoreMeta();
      onRefreshUser();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleInitiateUzsPayment = async (itemType: 'stars_package' | 'premium_plan', itemId: number) => {
    const telegramWindow = window.open('about:blank', '_blank');
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/telegram-orders', {
        method: 'POST',
        body: JSON.stringify({ itemType, itemId, idempotencyKey: crypto.randomUUID() }),
      });
      if (telegramWindow) telegramWindow.location.href = res.telegramUrl;
      else setFeedback({ type: 'info', text: 'Заявка #' + res.orderId + ' создана. Откройте Telegram по ссылке.', url: res.telegramUrl });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Не удалось создать заявку.' });
    } finally {
      setBusy(false);
    }
  };

  const createMarketplaceOrder = async () => {
    setMarketError('');
    setBusy(true);
    try {
      const result = await apiFetch('/api/marketplace/orders', {
        method: 'POST',
        body: JSON.stringify({
          service: marketService,
          quantity: marketStarsQty,
          months: marketPremiumMonths,
          steamAmountUsd: marketSteamUsd,
          telegramUsername: marketTelegramUsername,
          steamLogin: marketSteamLogin,
          email: marketEmail,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      setActiveMarketOrder(result);
      setMarketOrders((prev) => [result.order, ...prev.filter((item) => item.id !== result.order.id)]);
    } catch (error: any) {
      setMarketError(error?.message || 'Не удалось создать заказ.');
    } finally {
      setBusy(false);
    }
  };

  const markMarketplacePaid = async () => {
    if (!activeMarketOrder?.order?.id) return;
    setMarketError('');
    try {
      await apiFetch('/api/marketplace/orders/' + activeMarketOrder.order.id + '/paid', { method: 'POST', body: JSON.stringify({}) });
      setActiveMarketOrder((prev: any) => ({ ...prev, order: { ...prev.order, status: 'awaiting_verification' } }));
      setMarketOrders((prev) => prev.map((item) => item.id === activeMarketOrder.order.id ? { ...item, status: 'awaiting_verification' } : item));
    } catch (error: any) {
      setMarketError(error?.message || 'Не удалось отправить оплату на проверку.');
    }
  };

  const marketplacePrice = (() => {
    const p = marketConfig?.pricing || {};
    if (marketService === 'telegram_stars') return Math.ceil(marketStarsQty / 100 * Number(p.starsPer100Uzs || 0));
    if (marketService === 'telegram_premium') return Number(p['premium' + marketPremiumMonths + 'MonthsUzs'] || 0);
    return marketSteamUsd * Number(p.steamUsdRateUzs || 0);
  })();
  const expiryValue = activeMarketOrder?.payment?.expiresAt || activeMarketOrder?.order?.expiresAt || activeMarketOrder?.order?.expires_at;
  const expiryText = expiryValue ? String(expiryValue).trim().replace(' ', 'T') : '';
  const expiryMs = expiryText ? Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(expiryText) ? expiryText : expiryText + 'Z') : 0;
  const secondsLeft = expiryMs ? Math.max(0, Math.floor((expiryMs - marketNow) / 1000)) : 0;
  const marketplaceStatusLabel = (status: string) => ({
    awaiting_payment: 'Ожидает оплаты',
    awaiting_verification: 'Оплата на проверке',
    payment_confirmed: 'Оплата подтверждена',
    completed: 'Выполнен',
    rejected: 'Отклонён',
    expired: 'Время оплаты истекло',
  } as Record<string, string>)[status] || status;
  const collectionsList: { name: string; count: number }[] = store?.collections || [];
  const starsPackages: any[] = [...(store?.starsPackages || [])].sort((a, b) => a.stars_amount - b.stars_amount);
  const bestStarsPackageId = starsPackages.reduce((best, item) => {
    const value = item.stars_amount > 0 ? Number(item.bonus_stars || 0) / item.stars_amount : 0;
    return !best || value > best.value ? { id: item.id, value } : best;
  }, null as { id: number; value: number } | null)?.id;
  const bestPremiumPlanId = (store?.premiumPlans || []).reduce((best: any, plan: any) => {
    const duration = Number(plan.duration_days) || 0;
    const value = duration > 0 ? Number(plan.price_uzs || 0) / duration : Infinity;
    return !best || value < best.value ? { id: plan.id, value } : best;
  }, null as { id: number; value: number } | null)?.id;

  if (section === 'topups') return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3 backdrop-blur-md" onClick={onClose}>
      <section onClick={(e) => e.stopPropagation()} className="nex-store-shell nex-modal-enter w-full max-w-[460px] max-h-[92dvh] overflow-y-auto rounded-[28px] border border-white/12 bg-[#101321]/95 p-4 text-white shadow-2xl">
        <header className="flex items-center justify-between gap-3">
          <div><h2 className="text-lg font-black">Marketplace Beta</h2><p className="text-[11px] text-slate-400">Telegram Stars · Premium · Steam</p></div>
          <div className="flex gap-2"><button onClick={() => setSection('stars')} className="rounded-xl bg-white/10 px-3 py-2 text-[10px] font-bold">NEX Stars</button><button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-white/10"><X size={16}/></button></div>
        </header>
        {!marketConfig ? <p className="py-8 text-center text-xs text-slate-400">Загружаем Marketplace…</p> : !marketConfig.enabled ? (
          <div className="mt-4 rounded-2xl border border-amber-300/20 bg-amber-300/5 p-4 text-sm text-amber-100">Marketplace Beta пока не настроен. Администратор должен включить функцию и указать цены и платёжные реквизиты.</div>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {[
                {id:'telegram_stars',label:'Stars'},
                {id:'telegram_premium',label:'Premium'},
                {id:'steam_topup',label:'Steam'},
              ].map((item) => <button key={item.id} onClick={() => {setMarketService(item.id as any);setActiveMarketOrder(null);setMarketError('');}} className={`rounded-xl border px-2 py-3 text-xs font-bold ${marketService===item.id?'border-cyan-300/40 bg-cyan-300/10 text-cyan-100':'border-white/10 bg-white/5 text-slate-400'}`}>{item.label}</button>)}
            </div>
            {marketService === 'telegram_stars' ? <div className="mt-4 space-y-2"><label className="text-xs text-slate-300">Количество Stars</label><div className="grid grid-cols-5 gap-1.5">{[100,250,500,1000,2500].map((q)=><button key={q} onClick={()=>setMarketStarsQty(q)} className={`rounded-lg border py-2 text-[10px] font-bold ${marketStarsQty===q?'border-amber-300/40 bg-amber-300/10 text-amber-100':'border-white/10 bg-white/5 text-slate-400'}`}>{q}</button>)}</div><input type="number" min="50" max="10000" step="50" value={marketStarsQty} onChange={(e)=>setMarketStarsQty(Math.max(50,Math.min(10000,Math.floor(Number(e.target.value))||50)))} className="w-full rounded-xl border border-white/10 bg-black/25 p-3 text-sm text-white"/></div> : null}
            {marketService === 'telegram_premium' ? <div className="mt-4 space-y-2"><label className="text-xs text-slate-300">Срок Premium</label><div className="grid grid-cols-3 gap-2">{[3,6,12].map((m)=><button key={m} onClick={()=>setMarketPremiumMonths(m)} className={`rounded-xl border py-3 text-xs font-bold ${marketPremiumMonths===m?'border-violet-300/40 bg-violet-300/10 text-violet-100':'border-white/10 bg-white/5 text-slate-400'}`}>{m} мес.</button>)}</div></div> : null}
            {marketService === 'steam_topup' ? <div className="mt-4 space-y-2"><label className="text-xs text-slate-300">Сумма пополнения (USD)</label><input type="number" min="5" max="500" step="1" value={marketSteamUsd} onChange={(e)=>setMarketSteamUsd(Math.max(5,Math.min(500,Math.floor(Number(e.target.value))||5)))} className="w-full rounded-xl border border-white/10 bg-black/25 p-3 text-sm text-white"/></div> : null}
            <div className="mt-4 grid gap-3">
              <label className="text-xs text-slate-300">Telegram username<input value={marketTelegramUsername} onChange={(e)=>setMarketTelegramUsername(e.target.value)} placeholder="@username" className="mt-1 w-full rounded-xl border border-white/10 bg-black/25 p-3 text-sm text-white"/></label>
              {marketService === 'steam_topup' ? <label className="text-xs text-slate-300">Steam login<input value={marketSteamLogin} onChange={(e)=>setMarketSteamLogin(e.target.value)} placeholder="Steam login" className="mt-1 w-full rounded-xl border border-white/10 bg-black/25 p-3 text-sm text-white"/></label> : null}
              <label className="text-xs text-slate-300">Email для чека<input type="email" value={marketEmail} onChange={(e)=>setMarketEmail(e.target.value)} placeholder="name@example.com" className="mt-1 w-full rounded-xl border border-white/10 bg-black/25 p-3 text-sm text-white"/></label>
            </div>
            <div className="mt-4 flex items-center justify-between rounded-xl border border-white/10 bg-white/5 p-3"><span className="text-xs text-slate-400">Итого</span><strong className="text-base tabular-nums">{marketplacePrice > 0 ? marketplacePrice.toLocaleString() + ' UZS' : 'Цена не настроена'}</strong></div>
            {!activeMarketOrder ? <button onClick={createMarketplaceOrder} disabled={busy || marketplacePrice < 1000 || !marketTelegramUsername.trim() || !marketEmail.trim() || (marketService==='steam_topup'&&!marketSteamLogin.trim())} className="mt-3 w-full rounded-xl bg-gradient-to-r from-cyan-500 to-violet-500 py-3.5 text-sm font-black disabled:opacity-40">Создать заказ</button> : (
              <div className="mt-4 rounded-2xl border border-cyan-300/20 bg-cyan-300/5 p-4">
                <div className="flex items-center justify-between"><strong className="text-sm">Заказ #{activeMarketOrder.order.id}</strong><span className="text-[10px] text-cyan-100">{marketplaceStatusLabel(activeMarketOrder.order.status)}</span></div>
                <div className="mt-2 text-2xl font-black tabular-nums">{Number(activeMarketOrder.order.amountUzs ?? activeMarketOrder.order.amount_uzs).toLocaleString()} UZS</div>
                <div className="mt-3 rounded-xl bg-black/25 p-3"><div className="text-[10px] text-slate-400">Карта для перевода</div><div className="mt-1 flex items-center justify-between gap-2"><b className="text-sm tracking-wider">{activeMarketOrder.payment?.cardNumber || marketConfig.payment?.cardNumber}</b><button onClick={()=>navigator.clipboard.writeText(activeMarketOrder.payment?.cardNumber || marketConfig.payment?.cardNumber || '')} className="rounded-lg bg-white/10 px-2 py-1 text-[10px]">Копировать</button></div><div className="mt-1 text-[10px] text-slate-400">{activeMarketOrder.payment?.cardHolder || marketConfig.payment?.cardHolder}</div></div>
                <div className="mt-3 text-xs text-slate-300">Время на оплату: <b>{Math.floor(secondsLeft/60)}:{String(secondsLeft%60).padStart(2,'0')}</b></div>
                {activeMarketOrder.order.status === 'awaiting_payment' ? <><button onClick={markMarketplacePaid} disabled={secondsLeft<=0} className="mt-3 w-full rounded-xl bg-emerald-600 py-3 text-xs font-black disabled:opacity-40">Я оплатил</button>{secondsLeft<=0 ? <p className="mt-2 text-[10px] text-rose-200">Время оплаты истекло. Создай новый заказ.</p> : null}</> : <p className="mt-3 rounded-xl bg-white/5 p-3 text-xs text-emerald-100">{activeMarketOrder.order.status === 'completed' ? 'Заказ выполнен. Если почта настроена, чек отправлен на указанный email.' : activeMarketOrder.order.status === 'rejected' ? 'Заказ отклонён. Проверь уведомление NEX.' : activeMarketOrder.order.status === 'payment_confirmed' ? 'Оплата подтверждена. Заказ ожидает выполнения.' : 'Оплата отправлена на проверку. Статус заказа обновится здесь автоматически.'}</p>}
              </div>
            )}
            {marketError && <p className="mt-3 rounded-xl bg-rose-400/10 p-3 text-xs text-rose-200">{marketError}</p>}
            <div className="mt-4 space-y-2"><h3 className="text-xs font-bold text-slate-300">Мои заказы</h3>{marketOrders.length ? marketOrders.slice(0,8).map((o:any)=><div key={o.id} className="flex items-center justify-between gap-2 rounded-xl bg-white/5 p-3 text-[11px]"><span>#{o.id} · {o.service.replaceAll('_',' ')} · {Number(o.amount_uzs ?? o.amountUzs).toLocaleString()} UZS</span><b className="text-cyan-100">{marketplaceStatusLabel(o.status)}</b></div>) : <p className="text-[11px] text-slate-500">Заказов пока нет.</p>}</div>
            {activeMarketOrder.order.status !== 'awaiting_payment' || secondsLeft <= 0 ? <button onClick={()=>setActiveMarketOrder(null)} className="mt-3 w-full rounded-xl border border-white/10 bg-white/5 py-2.5 text-xs font-bold text-slate-200">Создать новый заказ</button> : null}
            <p className="mt-4 text-[10px] leading-relaxed text-slate-500">Переводи только точную сумму по указанным реквизитам. Не отправляй пароль Steam или данные своей банковской карты. После оплаты нажми «Я оплатил» — администратор проверит перевод вручную.</p>
          </>
        )}
      </section>
    </div>
  );

  // NEX Stars is intentionally a focused, compact purchase sheet. Collectibles are paused for a later release.
  if ((section as string) === 'stars') return (
    <div
      className="nex-store-fullscreen fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-0 sm:p-4 backdrop-blur-md"
      onClick={onClose}
      onTouchStart={(event) => {
        const touch = event.touches[0];
        premiumSwipeStartX.current = touch.clientX;
        premiumSwipeStartY.current = touch.clientY;
      }}
      onTouchEnd={(event) => {
        if (premiumSwipeStartX.current === null || premiumSwipeStartY.current === null) return;
        const touch = event.changedTouches[0];
        const dx = touch.clientX - premiumSwipeStartX.current;
        const dy = touch.clientY - premiumSwipeStartY.current;
        premiumSwipeStartX.current = null;
        premiumSwipeStartY.current = null;
        if (dx > 90 && Math.abs(dx) > Math.abs(dy) * 1.35) onClose();
      }}
    >
      <section onClick={(e) => e.stopPropagation()} className="nex-store-shell nex-store-sheet nex-modal-enter w-full max-w-[420px] h-[100dvh] max-h-[100dvh] overflow-y-auto rounded-none sm:h-auto sm:max-h-[90dvh] sm:rounded-[28px] border border-white/12 bg-[#101321]/95 p-5 text-white shadow-[0_28px_90px_rgba(0,0,0,.6)]">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-amber-300/25 to-violet-500/25 text-amber-200 ring-1 ring-amber-200/20"><Star className="h-5 w-5 fill-amber-300" /></span>
            <div><h2 className="text-lg font-black tracking-tight">NEX Stars</h2><p className="text-[11px] text-slate-400">Выбери пакет звёзд</p></div>
          </div>
          <div className="flex items-center gap-2"><button type="button" onClick={onClose} aria-label="Вернуться в профиль" className="grid h-9 w-9 place-items-center rounded-full bg-white/8 text-slate-300 hover:bg-white/15"><ArrowLeft className="h-4 w-4" /></button></div>
        </header>

        <div className="mt-4 flex items-center justify-between rounded-2xl border border-amber-200/15 bg-gradient-to-r from-amber-400/10 to-violet-500/10 px-4 py-3">
          <span className="text-xs text-slate-300">Текущий баланс</span>
          <span className="flex items-center gap-1.5 text-sm font-bold tabular-nums text-amber-200"><Star className="h-4 w-4 fill-amber-300" />{(store?.wallet?.balance ?? currentUser.stars_balance ?? 0).toLocaleString()}</span>
        </div>

        <div className="mt-4 space-y-2.5">
          {!store ? (
            <div className="py-10 text-center text-xs text-slate-400">Загружаем пакеты…</div>
          ) : starsPackages.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-white/[.04] p-5 text-center text-xs text-slate-400">Пакеты звёзд пока недоступны.</div>
          ) : starsPackages.map((pkg) => {
            const recommended = pkg.id === bestStarsPackageId && Number(pkg.bonus_stars || 0) > 0;
            return (
              <article key={pkg.id} className={`relative flex items-center justify-between gap-3 overflow-hidden rounded-2xl border p-3.5 transition-all duration-300 ${recommended ? 'border-amber-300/45 bg-gradient-to-r from-amber-300/12 via-violet-500/10 to-cyan-400/10 shadow-lg shadow-amber-950/15' : 'border-white/10 bg-white/[.045] hover:border-white/20'}`}>
                <div className="min-w-0">
                  {recommended && <span className="mb-1.5 inline-flex rounded-full bg-gradient-to-r from-amber-300 to-orange-400 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#241508]">Выгодное предложение</span>}
                  <div className="flex items-baseline gap-1.5"><span className="text-xl font-black tabular-nums">{Number(pkg.stars_amount).toLocaleString()}</span><span className="text-xs font-bold text-amber-200">★</span></div>
                  {Number(pkg.bonus_stars || 0) > 0 && <p className="mt-0.5 text-[11px] font-semibold text-emerald-300">+ {Number(pkg.bonus_stars).toLocaleString()} бонусных звёзд</p>}
                  <p className="mt-1 text-xs text-slate-400 tabular-nums">{Number(pkg.price_uzs).toLocaleString()} UZS</p>
                </div>
                <button type="button" onClick={() => handleInitiateUzsPayment('stars_package', pkg.id)} disabled={busy} className="nex-pay-button min-h-10 shrink-0 rounded-xl px-4 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">
                  {busy ? '…' : 'Купить'}
                </button>
              </article>
            );
          })}
        </div>

        {feedback ? <div className={`mt-3 rounded-xl border px-3 py-2.5 text-[11px] ${feedback.type === 'err' ? 'border-rose-400/20 bg-rose-500/10 text-rose-200' : 'border-cyan-400/20 bg-cyan-500/10 text-cyan-100'}`}>
          <div>{feedback.text}</div>
          {feedback.url && <a href={feedback.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex rounded-lg bg-white/10 px-3 py-2 font-semibold underline underline-offset-2">Открыть Telegram</a>}
        </div> : null}
        <p className="mt-3 text-center text-[10px] leading-relaxed text-slate-500">Покупка оформляется как заявка через Telegram. Баланс пополнится после проверки и подтверждения заказа администратором.</p>
      </section>
    </div>
  );
  if ((section as string) === 'premium') return (
    <div className="nex-store-fullscreen fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-0 sm:p-4 backdrop-blur-md" onClick={onClose}>
      <section onClick={(e) => e.stopPropagation()} className="nex-store-shell nex-store-sheet nex-modal-enter w-full max-w-[440px] h-[100dvh] max-h-[100dvh] overflow-y-auto rounded-none sm:h-auto sm:max-h-[90dvh] sm:rounded-[28px] border border-white/12 p-5 text-white shadow-[0_28px_90px_rgba(0,0,0,.6)]">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-violet-300/25 to-cyan-400/20 text-violet-100 ring-1 ring-violet-200/20"><Sparkles className="h-5 w-5" /></span>
            <div className="min-w-0"><h2 className="text-lg font-black tracking-tight">NEX Premium</h2><p className="text-[11px] text-slate-400">Membership & benefits</p></div>
          </div>
          <button type="button" onClick={onClose} aria-label="Вернуться в профиль" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/10 bg-white/8 text-slate-300 hover:bg-white/15"><ArrowLeft className="h-4 w-4" /></button>
        </header>
        <div className="mt-4 rounded-2xl border border-violet-200/15 bg-gradient-to-r from-violet-400/10 to-cyan-400/10 px-4 py-3">
          <div className="text-sm font-bold">{currentUser.is_premium ? 'Premium активен' : 'Открой больше возможностей NEX'}</div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{currentUser.is_premium ? (currentUser.premium_expires_at ? 'Действует до ' + new Date(currentUser.premium_expires_at + 'Z').toLocaleDateString() : 'Ваш Premium активен') : 'Эксклюзивные значки, темы профиля, увеличенный лимит загрузок и расширенные Stories.'}</p>
        </div>
        <div className="mt-4 space-y-3">
          {!store ? <div className="py-10 text-center text-xs text-slate-400">Загружаем тарифы…</div> : (store.premiumPlans || []).map((plan: any) => (
            <article key={plan.id} className={plan.id === bestPremiumPlanId ? "relative overflow-hidden rounded-2xl border border-amber-200/40 bg-gradient-to-r from-amber-300/10 via-violet-400/10 to-cyan-300/10 p-4 shadow-lg shadow-violet-950/20" : "relative overflow-hidden rounded-2xl border border-white/10 bg-white/[.045] p-4"}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold">{plan.name}</h3>
                  <p className="mt-1 text-xl font-black tabular-nums">{Number(plan.price_uzs).toLocaleString()} <span className="text-xs font-semibold text-slate-400">UZS</span></p>
                  <p className="mt-1 text-[11px] text-slate-400">{Number(plan.price_stars || 0).toLocaleString()} ★ Stars</p>
                </div>
                {plan.id === bestPremiumPlanId ? <span className="shrink-0 rounded-full border border-amber-200/25 bg-amber-300/10 px-2 py-1 text-[9px] font-black uppercase tracking-wide text-amber-100">Лучшая выгода</span> : null}
              </div>
              {Array.isArray(plan.benefits) && plan.benefits.length ? <ul className="mt-3 space-y-1.5">{plan.benefits.slice(0,4).map((benefit: string, i: number) => <li key={i} className="flex items-start gap-2 text-[11px] text-slate-300"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-300" /><span>{benefit}</span></li>)}</ul> : null}
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => handleActivatePremiumStars(plan.id)} disabled={busy} className="min-h-11 rounded-xl border border-violet-200/20 bg-violet-500/15 px-3 text-xs font-bold text-violet-100 disabled:opacity-40">Оплатить Stars</button>
                <button type="button" onClick={() => handleInitiateUzsPayment('premium_plan', plan.id)} disabled={busy} className="nex-pay-button min-h-11 rounded-xl px-3 text-xs font-bold text-white disabled:opacity-40">{busy ? '…' : 'Оформить'}</button>
              </div>
            </article>
          ))}
          {store && (!store.premiumPlans || store.premiumPlans.length === 0) ? <div className="rounded-2xl border border-white/10 bg-white/[.04] p-5 text-center text-xs text-slate-400">Тарифы Premium пока недоступны.</div> : null}
        </div>
        {feedback ? <div className={feedback.type === "err" ? "mt-3 rounded-xl border border-rose-400/20 bg-rose-500/10 px-3 py-2.5 text-[11px] text-rose-200" : "mt-3 rounded-xl border border-cyan-400/20 bg-cyan-500/10 px-3 py-2.5 text-[11px] text-cyan-100"}><div>{feedback.text}</div>{feedback.url && <a href={feedback.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex rounded-lg bg-white/10 px-3 py-2 font-semibold underline underline-offset-2">Открыть Telegram</a>}</div> : null}
        <p className="mt-3 text-center text-[10px] leading-relaxed text-slate-500">Заказ создаётся через существующий поток NEX и подтверждается администратором.</p>
      </section>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      onTouchStart={(event) => {
        if (section !== 'premium') return;
        const touch = event.touches[0];
        premiumSwipeStartX.current = touch.clientX;
        premiumSwipeStartY.current = touch.clientY;
      }}
      onTouchEnd={(event) => {
        if (section !== 'premium' || premiumSwipeStartX.current === null || premiumSwipeStartY.current === null) return;
        const touch = event.changedTouches[0];
        const dx = touch.clientX - premiumSwipeStartX.current;
        const dy = touch.clientY - premiumSwipeStartY.current;
        premiumSwipeStartX.current = null;
        premiumSwipeStartY.current = null;
        if (dx > 90 && Math.abs(dx) > Math.abs(dy) * 1.35) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`nex-store-shell nex-store-section-${section} w-full max-w-5xl h-[100dvh] sm:h-[92vh] sm:rounded-3xl border border-white/12 text-white flex flex-col overflow-hidden shadow-2xl pb-safe`}
      >
        {/* Cosmic Starlight Header matching IMG_5916 aesthetic */}
        <header
          className="nex-store-header px-4 sm:px-6 pt-4 pb-3.5 border-b border-white/10 shrink-0 relative overflow-hidden"
          style={{
            background:
              'radial-gradient(ellipse at 50% 0%, rgba(245,158,11,0.18), rgba(124,58,237,0.12) 45%, rgba(13,15,22,0.98) 85%)',
          }}
        >
          <div className="relative z-10 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              aria-label={(section as string) === 'premium' ? 'Back to profile' : 'Close Store'}
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 flex items-center justify-center transition-colors shrink-0"
            >
              {(section as string) === 'premium' ? <ArrowLeft className="w-5 h-5" /> : <X className="w-5 h-5" />}
            </button>

            <div className="text-center min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold tracking-tight truncate">
                {preselectedRecipientId ? 'Send a 3D Collectible' : (section as string) === 'premium' ? 'NEX Premium' : (section as string) === 'stars' ? 'NEX Stars' : 'NEX Collectibles Studio'}
              </h2>
              <p className="text-[11px] text-slate-400 font-mono-nums truncate">
                {(section as string) === 'premium' ? 'Membership & benefits' : (section as string) === 'stars' ? 'Stars balance & packages' : `${(store?.totalCatalogGifts || catalogTotal || 1020).toLocaleString()} Collectibles · 12 Collections`}
              </p>
            </div>

            <div className="text-right shrink-0">
              <div className="text-[10px] text-slate-400">Balance</div>
              <div className="text-xs sm:text-sm font-mono-nums font-bold text-amber-300 flex items-center justify-end gap-1">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                <span>{(store?.wallet?.balance ?? currentUser.stars_balance).toLocaleString()}</span>
              </div>
            </div>
          </div>

          {/* Primary Store Navigation */}
          <nav className="relative z-10 mt-3 flex gap-1.5 overflow-x-auto pb-0.5">
            {[
              { id: 'gifts', label: 'All Gifts', icon: Gift },
              { id: 'collections', label: 'Collections', icon: Layers },
              { id: 'marketplace', label: 'Marketplace', icon: Tag },
              { id: 'favorites', label: 'Favorites', icon: Heart },
              { id: 'inventory', label: 'My Inventory', icon: Send },
              { id: 'stars', label: 'NEX Stars', icon: Star },
              { id: 'premium', label: 'Premium', icon: Sparkles },
              { id: 'items', label: 'Themes', icon: Palette },
            ].map((tabItem) => {
              const Icon = tabItem.icon;
              return (
                <button
                  key={tabItem.id}
                  type="button"
                  onClick={() => setSection(tabItem.id as any)}
                  className={`min-h-[38px] px-3.5 rounded-full text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
                    section === tabItem.id
                      ? 'bg-white/16 text-white border border-white/20 shadow'
                      : 'text-slate-400 hover:text-white hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tabItem.label}</span>
                </button>
              );
            })}
          </nav>
        </header>

        {/* Feedback Banner */}
        {feedback && (
          <div
            className={`mx-4 sm:mx-6 mt-3 px-4 py-2.5 rounded-xl text-xs flex items-center justify-between shrink-0 ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                : feedback.type === 'err'
                ? 'bg-rose-500/15 text-rose-300 border border-rose-500/25'
                : 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/25'
            }`}
          >
            <div className="min-w-0 flex-1"><span>{feedback.text}</span>{feedback.url && <a href={feedback.url} target="_blank" rel="noopener noreferrer" className="ml-2 inline-flex items-center rounded-lg bg-cyan-400/15 px-3 py-1.5 font-semibold text-cyan-200 underline underline-offset-2">Открыть Telegram</a>}</div>
            <button type="button" onClick={() => setFeedback(null)} className="p-1">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {!store ? (
            <p className="text-xs text-slate-400 text-center py-12">Loading 3D collectible vault...</p>
          ) : section === 'collections' ? (
            /* 12 Collections Showcase */
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-base font-bold">12 Collectible Collections</h3>
                  <p className="text-xs text-slate-400">Select any collection to browse its numbered 3D editions</p>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                {collectionsList.map((col) => {
                  const meta = COLLECTION_META[col.name] || {
                    color: '#8B5CF6',
                    model: 'prism',
                    tagline: 'Curated 3D collectibles',
                  };
                  return (
                    <button
                      key={col.name}
                      type="button"
                      onClick={() => {
                        setCollectionFilter(col.name);
                        setSection('gifts');
                      }}
                      className="text-left rounded-2xl bg-[#161923]/95 border border-white/10 hover:border-white/25 p-3.5 space-y-2.5 transition-all active:scale-[0.98]"
                    >
                      <GiftCardVisual
                        name={col.name}
                        collectionName={`${col.count} Collectibles`}
                        modelType={meta.model}
                        accentColor={meta.color}
                        secondaryColor="#22D3EE"
                        rarity="epic"
                        isOpened
                        compact
                      />
                      <p className="text-[11px] text-slate-400 line-clamp-2 px-0.5">{meta.tagline}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : section === 'marketplace' ? (
            /* Secondary Resale Marketplace */
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search marketplace listings, serial # or seller..."
                    className="w-full h-10 pl-9 pr-9 rounded-xl bg-white/5 border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <select
                  value={collectionFilter}
                  onChange={(e) => setCollectionFilter(e.target.value)}
                  className="h-10 px-3 rounded-xl bg-[#161923] border border-white/10 text-xs text-white"
                >
                  <option value="all">All Collections</option>
                  {collectionsList.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {marketLoading ? (
                <p className="text-xs text-slate-400 text-center py-12">Loading marketplace resale listings...</p>
              ) : marketplaceListings.length === 0 ? (
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-8 text-center space-y-2">
                  <Tag className="w-8 h-8 text-slate-500 mx-auto" />
                  <div className="text-sm font-semibold">No active resale listings right now</div>
                  <p className="text-xs text-slate-400">
                    Open any collectible in your Inventory and tap “List for Sale” to trade on the NEX Marketplace.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                  {marketplaceListings.map((item) => {
                    const isMine = item.seller_id === currentUser.id;
                    return (
                      <div key={item.listing_id} className="rounded-2xl bg-[#161923]/95 border border-white/10 p-2.5 flex flex-col justify-between gap-2.5">
                        <GiftCardVisual
                          name={item.name}
                          collectionName={`@${item.seller_username} · ${item.serial_number}`}
                          modelType={item.model_type}
                          accentColor={item.accent_color}
                          secondaryColor={item.secondary_color}
                          rarity={item.rarity}
                          upgradeLevel={item.upgrade_level}
                          priceStars={item.listing_price_stars}
                          isOpened
                          isResale
                          compact
                          onClick={() => onInspectGift?.(item.inventory_id)}
                        />
                        {isMine ? (
                          <button
                            type="button"
                            onClick={() => handleCancelListing(item.listing_id)}
                            disabled={busy}
                            className="w-full min-h-[38px] rounded-xl bg-white/10 hover:bg-rose-500/20 text-xs font-semibold text-slate-200 transition-colors"
                          >
                            Cancel Listing
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleBuyMarketplace(item)}
                            disabled={busy}
                            className="w-full min-h-[38px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition-colors"
                          >
                            Buy Now · {item.listing_price_stars} ★
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : section === 'gifts' || section === 'favorites' ? (
            /* Main 1,020+ Collectibles Catalog */
            <div className="space-y-5">
              {!store.giftsEnabled && (
                <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-300">
                  Gift purchasing is currently paused by platform administrators.
                </div>
              )}

              {/* Live 3D Spotlight Display Stage */}
              {spotlightGift && (
                <div className="rounded-3xl bg-[#141722]/90 border border-white/12 p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                  <Gift3DCanvas
                    modelType={spotlightGift.model_type || 'prism'}
                    rarity={spotlightGift.rarity}
                    accentColor={spotlightGift.accent_color || '#8B5CF6'}
                    secondaryColor={spotlightGift.secondary_color || '#22D3EE'}
                    materialFinish={spotlightGift.material_finish}
                    backdropStyle={spotlightGift.backdrop_style}
                    animationType={spotlightGift.animation_type}
                    isOpened
                    size="md"
                    interactive
                    showGlassCase
                  />
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 text-[11px] uppercase tracking-wider font-semibold">
                      <span className="text-violet-400">
                        {spotlightGift.rarity} · {spotlightGift.collection_name || 'Exclusive'}
                      </span>
                      {spotlightGift.item_code && (
                        <span className="font-mono-nums text-slate-400">{spotlightGift.item_code}</span>
                      )}
                    </div>
                    <h3 className="font-display text-xl font-bold text-white">{spotlightGift.name}</h3>
                    <p className="text-xs text-slate-300 leading-relaxed">{spotlightGift.description}</p>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                      <span>Finish: <strong className="text-slate-200">{spotlightGift.material_finish || 'Sapphire Crystal'}</strong></span>
                      <span>·</span>
                      <span>Motion: <strong className="text-cyan-300 capitalize">{spotlightGift.animation_type || 'spin'}</strong></span>
                    </div>
                    <div className="flex items-center gap-3 text-xs font-mono-nums">
                      <span className="text-amber-300 font-bold text-base flex items-center gap-1">
                        <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                        {spotlightGift.price_stars}
                      </span>
                      {spotlightGift.total_supply && (
                        <span className="text-slate-400">
                          {spotlightGift.remaining_supply}/{spotlightGift.total_supply} remaining
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setActiveGift(spotlightGift)}
                        disabled={!store.giftsEnabled || (spotlightGift.remaining_supply !== null && spotlightGift.remaining_supply <= 0)}
                        className="flex-1 min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 text-white text-xs font-semibold disabled:opacity-40 shadow-lg"
                      >
                        {spotlightGift.remaining_supply === 0
                          ? 'Sold Out'
                          : preselectedRecipientId
                          ? 'Send This 3D Gift'
                          : 'Mint or Send Gift'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleFavorite(spotlightGift.id)}
                        aria-label="Favorite gift"
                        className="min-h-[44px] min-w-[44px] rounded-xl bg-white/8 hover:bg-white/15 border border-white/10 flex items-center justify-center"
                      >
                        <Heart
                          className={`w-4 h-4 ${spotlightGift.is_favorite ? 'fill-rose-400 text-rose-400' : 'text-slate-300'}`}
                        />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Search, Collection, Rarity & Sort Controls */}
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search 1,000+ collectibles by name, code, finish..."
                      className="w-full h-10 pl-9 pr-9 rounded-xl bg-white/5 border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <select
                    value={collectionFilter}
                    onChange={(e) => setCollectionFilter(e.target.value)}
                    className="h-10 px-3 rounded-xl bg-[#161923] border border-white/10 text-xs text-white"
                  >
                    <option value="all">All 12 Collections</option>
                    {collectionsList.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name} ({c.count})
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center gap-1.5 h-10 px-3 rounded-xl bg-[#161923] border border-white/10 text-xs">
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                      className="bg-transparent text-xs text-white focus:outline-none"
                    >
                      <option value="featured" className="bg-[#161923]">Featured</option>
                      <option value="price_asc" className="bg-[#161923]">Lowest Price</option>
                      <option value="price_desc" className="bg-[#161923]">Highest Price</option>
                      <option value="rarity" className="bg-[#161923]">Highest Rarity</option>
                      <option value="limited" className="bg-[#161923]">Limited Editions</option>
                      <option value="newest" className="bg-[#161923]">Newest</option>
                    </select>
                  </div>
                </div>

                {/* Rarity Filter Bar */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs font-semibold">
                  {['all', 'common', 'rare', 'epic', 'legendary', 'limited'].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRarityFilter(r)}
                      className={`px-3 py-1.5 rounded-full capitalize whitespace-nowrap transition-colors ${
                        rarityFilter === r ? 'bg-violet-600 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setLimitedOnly((v) => !v)}
                    className={`px-3 py-1.5 rounded-full whitespace-nowrap transition-colors ${
                      limitedOnly ? 'bg-rose-500/25 text-rose-300 border border-rose-400/40' : 'bg-white/5 text-slate-300'
                    }`}
                  >
                    Numbered Drops Only
                  </button>
                  <span className="ml-auto text-[11px] font-mono-nums text-slate-400 whitespace-nowrap pl-2">
                    {catalogTotal.toLocaleString()} results
                  </span>
                </div>
              </div>

              {catalogLoading && catalogGifts.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-12">Loading collectibles...</p>
              ) : catalogGifts.length === 0 ? (
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-8 text-center text-xs text-slate-400">
                  {section === 'favorites'
                    ? 'You have no favorite gifts yet. Tap the heart icon on any collectible to save it here.'
                    : 'No collectibles matched your active search or filters.'}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                    {catalogGifts.map((g: GiftItem) => (
                      <div key={g.id} className="flex flex-col gap-2">
                        <GiftCardVisual
                          name={g.name}
                          modelType={g.model_type || 'prism'}
                          rarity={g.rarity}
                          accentColor={g.accent_color || '#8B5CF6'}
                          secondaryColor={g.secondary_color || '#22D3EE'}
                          imageUrl={g.image_url}
                          collectionName={g.collection_name}
                          priceStars={g.price_stars}
                          isFavorite={Boolean(g.is_favorite)}
                          onToggleFavorite={() => handleToggleFavorite(g.id)}
                          isOpened
                          compact
                          onClick={() => setSpotlightGift(g)}
                        />
                        <button
                          type="button"
                          onClick={() => setActiveGift(g)}
                          disabled={!store.giftsEnabled || (g.remaining_supply !== null && g.remaining_supply <= 0)}
                          className="min-h-[36px] rounded-xl bg-white/8 hover:bg-violet-600 text-white text-xs font-semibold transition-colors disabled:opacity-40"
                        >
                          {g.remaining_supply === 0 ? 'Sold Out' : preselectedRecipientId ? 'Send' : 'Buy / Send'}
                        </button>
                      </div>
                    ))}
                  </div>

                  {catalogPage < catalogTotalPages && (
                    <div className="flex justify-center pt-2">
                      <button
                        type="button"
                        onClick={() => loadCatalog(catalogPage + 1, true)}
                        disabled={catalogLoading}
                        className="min-h-[44px] px-6 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold transition-colors"
                      >
                        {catalogLoading ? 'Loading...' : `Load More (${catalogGifts.length} of ${catalogTotal})`}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : false ? (
            <div className="space-y-6">
              <div className="nex-payment-panel rounded-3xl p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <span className="text-sm font-semibold tracking-tight">Покупка через Telegram</span>
                    <p className="text-[11px] text-slate-400 mt-1">Заявка создаётся в NEX, затем вы переходите к менеджеру</p>
                  </div>
                  <span className="nex-secure-pill"><span className="nex-secure-dot" /> Заявка NEX</span>
                </div>
                <div className="nex-payment-notice rounded-2xl px-3.5 py-3 text-[11px] leading-relaxed">
                  После нажатия «Оформить» появится номер заказа и откроется чат @SkinPorts. Не отправляйте пароли или данные банковской карты.
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {store.starsPackages.map((pkg: any) => (
                  <div key={pkg.id} className="rounded-2xl bg-[#161923]/90 border border-white/10 p-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2"><div className="font-display font-semibold text-sm">{pkg.name}</div>{pkg.id === bestStarsPackageId && <span className="rounded-full border border-amber-200/25 bg-amber-300/10 px-2 py-1 text-[9px] font-black tracking-wide text-amber-100">BEST VALUE</span>}</div>
                      <div className="text-xs text-amber-400 font-mono-nums mt-0.5">
                        {pkg.stars_amount} ★ {pkg.bonus_stars > 0 ? `+ ${pkg.bonus_stars} bonus` : ''}
                      </div>
                      <div className="text-xs text-slate-400 font-mono-nums mt-1">{pkg.price_uzs.toLocaleString()} UZS</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleInitiateUzsPayment('stars_package', pkg.id)}
                      disabled={busy}
                      className="nex-pay-button px-4 h-11 rounded-2xl text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <MessageCircle className="w-3.5 h-3.5" /> Оформить
                    </button>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-400">Stars Ledger History</h4>
                {ledger.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">No Stars transactions yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {ledger.slice(0, 20).map((tx) => (
                      <div key={tx.id} className="flex items-center justify-between p-3 rounded-xl bg-[#161923]/90 border border-white/10 text-xs">
                        <div>
                          <div className="font-medium">{tx.description}</div>
                          <div className="text-[11px] text-slate-400">{new Date(tx.created_at + 'Z').toLocaleString()}</div>
                        </div>
                        <div className={`font-mono-nums font-semibold ${tx.amount >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {tx.amount >= 0 ? `+${tx.amount}` : tx.amount} ★
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (section as string) === 'premium' ? (
            <div className="space-y-4">
              <div className="rounded-2xl bg-gradient-to-br from-violet-600/20 to-cyan-500/15 border border-violet-500/30 p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-display text-lg font-bold">NEX Premium</h3>
                    <p className="text-xs text-slate-300 mt-1">
                      {currentUser.is_premium
                        ? `Active until ${currentUser.premium_expires_at ? new Date(currentUser.premium_expires_at + 'Z').toLocaleDateString() : 'Active'}`
                        : 'Unlock exclusive profile badges, themes, 50 MB uploads, and 72h stories.'}
                    </p>
                  </div>
                  <Sparkles className="w-7 h-7 text-violet-400" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {store.premiumPlans.map((plan: any) => (
                  <div key={plan.id} className="rounded-2xl bg-[#161923]/90 border border-white/10 p-5 space-y-4 flex flex-col justify-between">
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2"><h4 className="font-display font-bold text-base">{plan.name}</h4>{plan.id === bestPremiumPlanId && <span className="rounded-full border border-amber-200/25 bg-amber-300/10 px-2 py-1 text-[9px] font-black tracking-wide text-amber-100">BEST VALUE</span>}</div>
                      <div className="text-xs font-mono-nums text-slate-400">
                        {plan.price_uzs.toLocaleString()} UZS · or {plan.price_stars} ★ Stars
                      </div>
                      <ul className="space-y-1.5 text-xs text-slate-300 pt-1">
                        {plan.benefits.map((b: string, i: number) => (
                          <li key={i} className="flex items-start gap-2">
                            <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleActivatePremiumStars(plan.id)}
                        disabled={busy}
                        className="flex-1 h-10 rounded-xl bg-violet-600 text-white text-xs font-semibold"
                      >
                        Use {plan.price_stars} ★
                      </button>
                      <button
                        type="button"
                        onClick={() => handleInitiateUzsPayment('premium_plan', plan.id)}
                        disabled={busy}
                        className="flex-1 h-10 rounded-xl bg-white/10 text-xs font-semibold"
                      >
                        Pay UZS
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : section === 'items' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {store.storeItems.map((item: any) => (
                <div key={item.id} className="rounded-2xl bg-[#161923]/90 border border-white/10 p-4 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold">{item.name}</div>
                    <div className="text-[11px] text-slate-400 capitalize">{item.category.replace('_', ' ')}</div>
                    <div className="text-xs text-slate-400 mt-1">{item.description}</div>
                  </div>
                  {item.owned ? (
                    <span className="text-xs font-semibold text-emerald-400 shrink-0">Owned</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleBuyStoreItem(item.id)}
                      disabled={busy}
                      className="px-3.5 h-10 rounded-xl bg-violet-600 text-white text-xs font-semibold shrink-0"
                    >
                      {item.price_stars} ★
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            /* My Collectible Inventory */
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {store.inventory.length === 0 ? (
                <p className="col-span-full text-xs text-slate-500 text-center py-10">
                  Your 3D collectible inventory is empty. Explore the 1,020+ collectibles catalog to mint your first piece!
                </p>
              ) : (
                store.inventory.map((inv: GiftInventoryItem) => (
                  <div key={inv.id} className="rounded-2xl bg-[#161923]/95 border border-white/10 p-3 space-y-2.5">
                    <GiftCardVisual
                      name={inv.name}
                      modelType={inv.model_type || 'prism'}
                      rarity={inv.rarity}
                      accentColor={inv.accent_color || '#8B5CF6'}
                      secondaryColor={inv.secondary_color || '#22D3EE'}
                      imageUrl={inv.image_url}
                      collectionName={inv.collection_name}
                      serialNumber={inv.serial_number}
                      upgradeLevel={inv.upgrade_level}
                      isResale={Boolean(inv.listing_id)}
                      priceStars={inv.listing_price_stars || undefined}
                      isOpened={Boolean(inv.is_opened)}
                      compact
                      onClick={() => onInspectGift?.(inv.id)}
                    />
                    <div className="flex items-center justify-between gap-2 text-xs px-1">
                      <span className="text-slate-400 truncate">
                        {inv.sender_name ? `From ${inv.sender_name}` : inv.listing_id ? 'Listed on Market' : 'Owned collectible'}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onInspectGift && (
                          <button
                            type="button"
                            onClick={() => onInspectGift(inv.id)}
                            className="px-2.5 py-1.5 rounded-xl bg-violet-600 text-white text-xs font-semibold"
                          >
                            {inv.is_opened ? 'Inspect / Upgrade' : 'Open'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Gift Purchase / Send Confirmation Sub-Modal */}
        {activeGift && (
          <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" onClick={() => setActiveGift(null)}>
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl nex-glass-floating text-white p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h4 className="font-display font-bold truncate pr-2">
                  {activeGift.name} · <span className="text-amber-400 font-mono-nums">{activeGift.price_stars} ★</span>
                </h4>
                <button type="button" onClick={() => setActiveGift(null)}>
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-2">
                <label className="text-xs text-slate-300 block">Recipient (leave blank to store in your inventory)</label>
                <select
                  value={recipientId}
                  onChange={(e) => setRecipientId(e.target.value ? Number(e.target.value) : '')}
                  className="w-full h-11 px-3 rounded-xl bg-[#0B0D12] border border-white/10 text-xs text-white"
                >
                  <option value="">Keep in my Gift Inventory</option>
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name} (@{c.username})
                    </option>
                  ))}
                </select>
              </div>
              {recipientId && (
                <>
                  <input
                    type="text"
                    value={giftMessage}
                    onChange={(e) => setGiftMessage(e.target.value)}
                    placeholder="Personal gift note..."
                    className="w-full h-11 px-3 rounded-xl bg-[#0B0D12] border border-white/10 text-xs text-white"
                  />
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    <input type="checkbox" checked={isAnonymous} onChange={(e) => setIsAnonymous(e.target.checked)} />
                    Send anonymously
                  </label>
                </>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setActiveGift(null)}
                  className="flex-1 h-11 rounded-xl bg-white/10 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleBuyOrSendGift}
                  disabled={busy}
                  className="flex-1 h-11 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 text-white text-xs font-semibold"
                >
                  {busy ? 'Minting...' : `Confirm (${activeGift.price_stars} ★)`}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
