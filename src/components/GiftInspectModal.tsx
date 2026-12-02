import React, { useEffect, useState } from 'react';
import {
  X,
  Sparkles,
  Box,
  Eye,
  EyeOff,
  Award,
  Hash,
  Layers,
  Pin,
  Tag,
  ArrowUpCircle,
  Clock,
  ShoppingBag,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { nexAudio } from '../lib/audioSynth';
import { Gift3DCanvas } from './Gift3DCanvas';
import type { GiftInventoryItem, GiftItem, GiftOwnershipEvent } from '../types';

interface GiftInspectModalProps {
  inventoryId?: number | null;
  catalogGift?: GiftItem | null;
  currentUserId: number;
  onClose: () => void;
  onMutated?: () => void;
}

type DetailedInventoryItem = GiftInventoryItem & {
  ownershipHistory?: GiftOwnershipEvent[];
};

const UPGRADE_COSTS = [50, 120, 250];
const UPGRADE_LABELS = ['Tier I · Prismatic Polish', 'Tier II · Astral Holo', 'Tier III · Sovereign Mythic'];

export const GiftInspectModal: React.FC<GiftInspectModalProps> = ({
  inventoryId,
  catalogGift,
  currentUserId,
  onClose,
  onMutated,
}) => {
  const [item, setItem] = useState<DetailedInventoryItem | null>(null);
  const [loading, setLoading] = useState(Boolean(inventoryId));
  const [opening, setOpening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Marketplace list price prompt
  const [showListForm, setShowListForm] = useState(false);
  const [resalePrice, setResalePrice] = useState('');

  const loadItem = async () => {
    if (!inventoryId) return;
    setLoading(true);
    try {
      const res = await apiFetch(`/api/gifts/inventory/${inventoryId}`);
      setItem(res.gift || null);
      if (res.gift?.price_stars && !resalePrice) {
        setResalePrice(String(Math.max(10, Math.round(res.gift.price_stars * 1.2))));
      }
    } catch (err: any) {
      setError(err.message || 'Could not load collectible');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadItem();
  }, [inventoryId]);

  const handleOpenGift = async () => {
    if (!item || item.is_opened) return;
    setOpening(true);
    setError('');
    try {
      nexAudio.playChime('gift');
      await apiFetch(`/api/gifts/inventory/${item.id}/open`, { method: 'POST' });
      await loadItem();
      onMutated?.();
    } catch (err: any) {
      setError(err.message || 'Could not open gift');
    } finally {
      setTimeout(() => setOpening(false), 900);
    }
  };

  const handlePatchShowcase = async (patch: { is_displayed_on_profile?: boolean; is_pinned?: boolean }) => {
    if (!item) return;
    setError('');
    try {
      await apiFetch(`/api/gifts/inventory/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await loadItem();
      onMutated?.();
    } catch (err: any) {
      setError(err.message || 'Update failed');
    }
  };

  const handleUpgrade = async () => {
    if (!item) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      nexAudio.playChime('gift');
      const res = await apiFetch(`/api/gifts/inventory/${item.id}/upgrade`, {
        method: 'POST',
        body: JSON.stringify({ idempotencyKey: crypto.randomUUID() }),
      });
      setNotice(`Upgraded to Tier ${res.upgradeLevel}!`);
      await loadItem();
      onMutated?.();
    } catch (err: any) {
      setError(err.message || 'Upgrade failed');
    } finally {
      setBusy(false);
    }
  };

  const handleListMarketplace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item) return;
    setBusy(true);
    setError('');
    try {
      await apiFetch('/api/gifts/marketplace/list', {
        method: 'POST',
        body: JSON.stringify({ inventoryId: item.id, priceStars: Number(resalePrice) }),
      });
      setShowListForm(false);
      setNotice(`Listed on Marketplace for ${resalePrice} ★`);
      await loadItem();
      onMutated?.();
    } catch (err: any) {
      setError(err.message || 'Failed to list collectible');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelListing = async () => {
    if (!item?.listing_id) return;
    setBusy(true);
    setError('');
    try {
      await apiFetch(`/api/gifts/marketplace/${item.listing_id}`, { method: 'DELETE' });
      setNotice('Marketplace listing removed.');
      await loadItem();
      onMutated?.();
    } catch (err: any) {
      setError(err.message || 'Could not cancel listing');
    } finally {
      setBusy(false);
    }
  };

  const handleBuyMarketplace = async () => {
    if (!item?.listing_id) return;
    setBusy(true);
    setError('');
    try {
      nexAudio.playChime('gift');
      await apiFetch(`/api/gifts/marketplace/${item.listing_id}/buy`, {
        method: 'POST',
        body: JSON.stringify({ idempotencyKey: crypto.randomUUID() }),
      });
      setNotice('Collectible purchased and transferred to your collection!');
      await loadItem();
      onMutated?.();
    } catch (err: any) {
      setError(err.message || 'Marketplace purchase failed');
    } finally {
      setBusy(false);
    }
  };

  const activeName = item?.name || catalogGift?.name || 'Collectible Gift';
  const activeDesc = item?.description || catalogGift?.description || '';
  const activeRarity = item?.rarity || catalogGift?.rarity || 'rare';
  const activeCollection = item?.collection_name || catalogGift?.collection_name || 'Exclusive';
  const activeModel = item?.model_type || catalogGift?.model_type || 'prism';
  const activeAccent = item?.accent_color || catalogGift?.accent_color || '#8B5CF6';
  const activeSecondary = item?.secondary_color || catalogGift?.secondary_color || '#22D3EE';
  const activeFinish = item?.custom_finish || item?.attributes?.finish || item?.material_finish || catalogGift?.material_finish || 'Sapphire Crystal';
  const activeBackdrop = item?.custom_backdrop || item?.attributes?.backdrop || item?.backdrop_style || catalogGift?.backdrop_style || 'violet-nebula';
  const activeAnim = item?.animation_type || item?.attributes?.animation || catalogGift?.animation_type || 'spin';
  const upgradeLevel = Number(item?.upgrade_level || 0);
  const isOpened = item ? Boolean(item.is_opened) : true;
  const isOwner = item ? item.owner_id === currentUserId : false;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-3xl bg-[#10131C] border border-white/12 text-white overflow-hidden shadow-2xl"
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className="uppercase tracking-wider font-semibold text-violet-400">{activeRarity}</span>
              <span>·</span>
              <span className="truncate">{activeCollection}</span>
              {upgradeLevel > 0 && (
                <>
                  <span>·</span>
                  <span className="text-amber-300 font-semibold">Tier {upgradeLevel}</span>
                </>
              )}
            </div>
            <h3 className="font-display font-bold text-lg truncate">{activeName}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-white/10 flex items-center justify-center"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82dvh] overflow-y-auto pb-safe">
          {loading ? (
            <div className="h-72 rounded-2xl bg-slate-900/50 flex items-center justify-center text-xs text-slate-400">
              Loading 3D collectible...
            </div>
          ) : (
            <>
              <Gift3DCanvas
                modelType={activeModel}
                rarity={activeRarity}
                accentColor={activeAccent}
                secondaryColor={activeSecondary}
                materialFinish={activeFinish}
                backdropStyle={activeBackdrop}
                animationType={activeAnim}
                upgradeLevel={upgradeLevel}
                isOpened={isOpened}
                isOpening={opening}
                size="lg"
                interactive
                showGlassCase
              />

              <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
                <span>Drag or touch to inspect 360°</span>
                <div className="flex items-center gap-3">
                  {item?.item_code && <span className="font-mono-nums text-slate-400">{item.item_code}</span>}
                  {item?.serial_number && (
                    <span className="font-mono-nums font-semibold text-cyan-400 flex items-center gap-1">
                      <Hash className="w-3 h-3" /> {item.serial_number}
                    </span>
                  )}
                </div>
              </div>

              {activeDesc && <p className="text-xs text-slate-300 leading-relaxed">{activeDesc}</p>}

              {item?.message && (
                <div className="rounded-2xl p-3.5 bg-violet-500/10 border border-violet-500/20 text-xs">
                  <div className="text-[11px] text-violet-300 font-semibold mb-0.5">
                    {item.is_anonymous ? 'Anonymous Gift Note' : `From ${item.sender_name || 'NEX'}`}
                  </div>
                  <p className="text-slate-200">{item.message}</p>
                </div>
              )}

              {item && (
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-xl p-2.5 bg-white/5 border border-white/10">
                    <div className="text-[10px] text-slate-400 flex items-center gap-1">
                      <Layers className="w-3 h-3" /> Edition
                    </div>
                    <div className="font-mono-nums font-semibold mt-0.5 truncate">
                      {item.attributes?.edition || (item.total_supply ? `Limited (${item.total_supply})` : 'Open Series')}
                    </div>
                  </div>
                  <div className="rounded-xl p-2.5 bg-white/5 border border-white/10">
                    <div className="text-[10px] text-slate-400 flex items-center gap-1">
                      <Box className="w-3 h-3" /> Model
                    </div>
                    <div className="font-semibold capitalize mt-0.5 truncate">{activeModel.replace('_', ' ')}</div>
                  </div>
                  <div className="rounded-xl p-2.5 bg-white/5 border border-white/10">
                    <div className="text-[10px] text-slate-400 flex items-center gap-1">
                      <Award className="w-3 h-3" /> Finish
                    </div>
                    <div className="font-semibold truncate mt-0.5">{activeFinish}</div>
                  </div>
                </div>
              )}

              {notice && (
                <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/25 px-3.5 py-2.5 text-xs text-emerald-300">
                  {notice}
                </div>
              )}
              {error && <p className="text-xs text-rose-400">{error}</p>}

              {/* Action Controls */}
              <div className="space-y-2.5 pt-1">
                {item && isOwner && !isOpened && (
                  <button
                    type="button"
                    onClick={handleOpenGift}
                    disabled={opening}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-lg active:scale-[0.98] transition-transform"
                  >
                    <Sparkles className="w-4 h-4" /> {opening ? 'Opening...' : 'Open Collectible Gift'}
                  </button>
                )}

                {item && isOwner && isOpened && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handlePatchShowcase({ is_displayed_on_profile: !item.is_displayed_on_profile })}
                      className="min-h-[42px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      {item.is_displayed_on_profile ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" /> Hide Showcase
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" /> Show on Profile
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePatchShowcase({ is_pinned: !item.is_pinned, is_displayed_on_profile: true })}
                      className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                        item.is_pinned ? 'bg-amber-500/20 text-amber-300 border border-amber-400/35' : 'bg-white/10 hover:bg-white/15'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" /> {item.is_pinned ? 'Pinned Top' : 'Pin Favorite'}
                    </button>

                    {upgradeLevel < 3 && (
                      <button
                        type="button"
                        onClick={handleUpgrade}
                        disabled={busy}
                        className="min-h-[42px] px-3 rounded-xl bg-violet-600/80 hover:bg-violet-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <ArrowUpCircle className="w-3.5 h-3.5" />
                        <span>Upgrade ({UPGRADE_COSTS[upgradeLevel]} ★)</span>
                      </button>
                    )}

                    {item.listing_id ? (
                      <button
                        type="button"
                        onClick={handleCancelListing}
                        disabled={busy}
                        className="min-h-[42px] px-3 rounded-xl bg-rose-500/20 text-rose-200 border border-rose-500/30 text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Tag className="w-3.5 h-3.5" /> Delist ({item.listing_price_stars} ★)
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowListForm((v) => !v)}
                        className="min-h-[42px] px-3 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Tag className="w-3.5 h-3.5" /> List for Resale
                      </button>
                    )}
                  </div>
                )}

                {item && !isOwner && item.listing_id && (
                  <button
                    type="button"
                    onClick={handleBuyMarketplace}
                    disabled={busy}
                    className="w-full min-h-[46px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-2 shadow-lg"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span>Buy on Marketplace · {item.listing_price_stars} ★</span>
                  </button>
                )}

                {showListForm && isOwner && (
                  <form onSubmit={handleListMarketplace} className="rounded-2xl bg-white/5 border border-white/10 p-3 flex items-center gap-2">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={5}
                      max={250000}
                      value={resalePrice}
                      onChange={(e) => setResalePrice(e.target.value)}
                      placeholder="Price in Stars"
                      className="flex-1 h-10 px-3 rounded-xl bg-[#0B0D12] border border-white/12 text-xs text-white font-mono-nums"
                      required
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="h-10 px-4 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold shrink-0"
                    >
                      List Now
                    </button>
                  </form>
                )}
              </div>

              {/* Ownership History Timeline */}
              {item?.ownershipHistory && item.ownershipHistory.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-white/10">
                  <div className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Ownership & Upgrade Registry</span>
                  </div>
                  <div className="space-y-1.5">
                    {item.ownershipHistory.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-xl bg-white/[0.03] border border-white/8 px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold capitalize text-violet-300">{ev.event_type.replace('_', ' ')}</span>
                          <span className="text-slate-400">
                            {' '}
                            · {ev.from_username ? `@${ev.from_username} → ` : ''}@{ev.to_username || 'NEX'}
                          </span>
                          {ev.note && <div className="text-slate-400 truncate">{ev.note}</div>}
                        </div>
                        <div className="text-right shrink-0 font-mono-nums text-slate-400">
                          {ev.price_stars > 0 && <div className="text-amber-300 font-semibold">{ev.price_stars} ★</div>}
                          <div>{new Date(ev.created_at + 'Z').toLocaleDateString()}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-2 flex items-center gap-2 text-[10px] text-slate-500 border-t border-white/5">
                <ShieldCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>
                  {upgradeLevel > 0 ? `${UPGRADE_LABELS[upgradeLevel - 1]} · ` : ''}
                  NEX Platform Collectible · Off-chain serial & ownership registry (not a blockchain NFT).
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
