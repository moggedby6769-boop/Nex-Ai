import React from 'react';
import { Gamepad2, Package, Gem, ShoppingBag, TrendingUp, Sparkles, Coins, History, Lock, Wallet, ArrowUpRight, Star, Zap } from 'lucide-react';
import type { SelfUser } from '../types';

type StoreSection = 'gifts' | 'stars' | 'premium' | 'items' | 'inventory';

interface DEPViewProps {
  currentUser: SelfUser;
  onOpenStore: (section: StoreSection) => void;
}

const modules = [
  { title: 'CS2 Market', description: 'Каталог скинов, справочные цены и динамика рынка', icon: TrendingUp, status: 'Скоро', tone: 'cyan' },
  { title: 'NFT & Gifts', description: 'Коллекционные предметы и подарки NEX', icon: Gem, status: 'Коллекции', tone: 'violet', action: 'gifts' as const },
  { title: 'Marketplace', description: 'Объявления и коллекции пользователей', icon: ShoppingBag, status: 'Скоро', tone: 'blue' },
  { title: 'Games', description: 'Бесплатные мини-игры без денежных ставок', icon: Gamepad2, status: 'Скоро', tone: 'pink' },
  { title: 'Upgrade', description: 'Косметические улучшения без денежных множителей', icon: Sparkles, status: 'Скоро', tone: 'amber' },
  { title: 'History', description: 'История операций со Stars и предметами', icon: History, status: 'Скоро', tone: 'cyan' },
];

export function DEPView({ currentUser, onOpenStore }: DEPViewProps) {
  const stars = Number(currentUser.stars_balance || 0);
  return (
    <section className="nex-dep min-h-0 flex-1 overflow-y-auto text-white">
      <div className="nex-dep-stars" aria-hidden="true" />
      <div className="relative z-10 mx-auto max-w-6xl space-y-5 p-4 pb-8 md:p-7">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-[0.3em] text-violet-300/70">NEX universe</p>
            <h1 className="mt-1 text-3xl font-black tracking-tight">DEP<span className="text-violet-400">.</span></h1>
            <p className="mt-1 text-sm text-slate-400">Твоя цифровая экосистема</p>
          </div>
          <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.045] p-1.5 backdrop-blur-xl">
            {['UZS', 'USD', 'RUB'].map((currency) => (
              <span key={currency} className="rounded-xl px-3 py-2 text-xs font-bold text-slate-300">{currency}</span>
            ))}
          </div>
        </header>

        <div className="grid gap-3 md:grid-cols-[1.35fr_1fr]">
          <article className="nex-dep-stars-card relative overflow-hidden rounded-[28px] border border-violet-300/20 p-5 md:p-7">
            <div className="absolute -right-7 -top-8 h-40 w-40 rounded-full bg-violet-500/25 blur-3xl" />
            <div className="relative flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-violet-200"><Star className="h-4 w-4 fill-violet-300" /> NEX Stars</div>
                <p className="mt-4 text-4xl font-black tracking-tight tabular-nums">{stars.toLocaleString()} <span className="text-base font-semibold text-violet-200">★</span></p>
                <p className="mt-2 text-xs text-slate-300/75">Единый баланс для магазина и коллекций</p>
              </div>
              <div className="grid h-14 w-14 place-items-center rounded-2xl border border-violet-200/20 bg-violet-300/10 shadow-[0_0_45px_rgba(139,92,246,.25)]"><Star className="h-8 w-8 fill-violet-300 text-violet-200" /></div>
            </div>
            <button onClick={() => onOpenStore('stars')} className="relative mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-500 px-5 text-sm font-bold shadow-lg shadow-violet-950/50 transition hover:brightness-110 active:scale-[.98]">
              <Zap className="h-4 w-4" /> Пополнить Stars <ArrowUpRight className="h-4 w-4" />
            </button>
          </article>

          <article className="rounded-[28px] border border-cyan-300/15 bg-gradient-to-br from-cyan-500/[.10] via-slate-950/80 to-blue-950/40 p-5 backdrop-blur-xl md:p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-cyan-200"><Wallet className="h-4 w-4" /> DEP Wallet</div>
            <p className="mt-4 text-2xl font-black tracking-tight">UZS <span className="text-cyan-300/60">·</span> USD <span className="text-cyan-300/60">·</span> RUB</p>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">Валюты отображаются отдельно от Stars. Денежные операции пока отключены — реальные балансы не подменяются демо-значениями.</p>
            <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-amber-300/15 bg-amber-300/[.07] px-3 py-1.5 text-[11px] font-semibold text-amber-200"><Lock className="h-3.5 w-3.5" /> Не подключено</div>
          </article>
        </div>

        <div className="flex items-end justify-between gap-3 pt-1">
          <div><p className="text-[10px] uppercase tracking-[.25em] text-slate-500">Explore</p><h2 className="mt-1 text-xl font-bold">Экосистема NEX</h2></div>
          <span className="text-xs text-slate-500">01 / 06</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {modules.map((item, index) => {
            const Icon = item.icon;
            return (
              <button key={item.title} type="button" onClick={() => item.action && onOpenStore(item.action)} disabled={!item.action} className="nex-dep-module group relative overflow-hidden rounded-[24px] border border-white/[.09] bg-white/[.035] p-4 text-left backdrop-blur-xl transition duration-300 hover:-translate-y-1 hover:border-violet-300/30 hover:bg-white/[.07] disabled:cursor-default">
                <div className="flex items-start justify-between gap-3">
                  <div className="grid h-11 w-11 place-items-center rounded-2xl border border-violet-300/15 bg-gradient-to-br from-violet-400/20 to-cyan-400/10 text-violet-200"><Icon className="h-5 w-5" /></div>
                  <span className="rounded-full border border-white/10 bg-black/20 px-2.5 py-1 text-[10px] font-semibold text-slate-400">{item.status}</span>
                </div>
                <h3 className="mt-4 font-bold">{item.title}</h3>
                <p className="mt-1 min-h-9 text-xs leading-relaxed text-slate-400">{item.description}</p>
                <div className="mt-4 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500"><span>Module 0{index + 1}</span><span className="text-violet-300">{item.action ? 'Открыть →' : 'В разработке'}</span></div>
              </button>
            );
          })}
        </div>
        <button onClick={() => onOpenStore('gifts')} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-violet-300/20 bg-gradient-to-r from-violet-700/70 via-indigo-700/70 to-blue-700/70 text-sm font-bold shadow-[0_12px_40px_rgba(76,29,149,.25)] transition hover:brightness-110 active:scale-[.99]"><Package className="h-5 w-5" /> Открыть NEX Store</button>
      </div>
    </section>
  );
}
