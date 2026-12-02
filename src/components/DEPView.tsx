import React from 'react';
import { Gamepad2, Package, Gem, ShoppingBag, TrendingUp, Sparkles, Coins, History, Lock } from 'lucide-react';
import type { SelfUser } from '../types';

type StoreSection = 'gifts' | 'stars' | 'premium' | 'items' | 'inventory';

interface DEPViewProps {
  currentUser: SelfUser;
  onOpenStore: (section: StoreSection) => void;
}

const modules = [
  { title: 'CS2 Market', description: 'Каталог скинов, справочные цены и история рынка', icon: TrendingUp, status: 'Подготовка интеграции' },
  { title: 'NFT & Gifts', description: 'Коллекционные предметы и подарки NEX', icon: Gem, status: 'Открыть коллекцию' },
  { title: 'Marketplace', description: 'Листинги и история цифровых предметов', icon: ShoppingBag, status: 'Требует серверной реализации' },
  { title: 'Games', description: 'Мини-игры без денежных ставок и азартных механик', icon: Gamepad2, status: 'Подготовка' },
  { title: 'Upgrade', description: 'Безопасные косметические улучшения предметов', icon: Sparkles, status: 'Подготовка' },
  { title: 'History', description: 'История операций и изменений баланса', icon: History, status: 'Подготовка' },
];

export function DEPView({ currentUser, onOpenStore }: DEPViewProps) {
  const stars = Number(currentUser.stars_balance || 0);
  return (
    <section className="flex-1 min-h-0 overflow-y-auto bg-[#F2F2F7] dark:bg-[#08090D] text-slate-900 dark:text-white">
      <div className="max-w-5xl mx-auto p-4 md:p-7 space-y-5">
        <header className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.22em] text-slate-500 dark:text-zinc-500">NEX ecosystem</p>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight mt-1">DEP</h1>
            <p className="text-sm text-slate-500 dark:text-zinc-400 mt-1">Игровая и торговая экосистема NEX</p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-cyan-400/20 to-violet-500/20 border border-cyan-400/20 flex items-center justify-center">
            <Gamepad2 className="w-6 h-6 text-cyan-400" />
          </div>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-3xl p-5 bg-gradient-to-br from-violet-600/25 to-blue-600/10 border border-violet-400/20 backdrop-blur-xl">
            <div className="flex items-center gap-2 text-sm text-violet-300"><Coins className="w-4 h-4" /> NEX Stars</div>
            <div className="text-3xl font-bold mt-3 tabular-nums">{stars.toLocaleString()} <span className="text-sm font-medium text-violet-200">Stars</span></div>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-2">Единый баланс Stars также доступен в профиле</p>
            <button onClick={() => onOpenStore('stars')} className="mt-4 px-4 py-2 rounded-xl bg-violet-500/20 text-violet-200 text-sm font-semibold">Пополнить Stars</button>
          </div>
          <div className="rounded-3xl p-5 bg-white/70 dark:bg-white/[0.04] border border-black/5 dark:border-white/10 backdrop-blur-xl">
            <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-zinc-400"><Lock className="w-4 h-4" /> DEP Wallet</div>
            <div className="text-2xl font-bold mt-3">UZS · USD · RUB</div>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-2">Отдельные валютные балансы появятся после подключения проверенной серверной и правовой инфраструктуры.</p>
            <span className="inline-flex mt-4 px-3 py-1.5 rounded-xl bg-slate-500/10 text-xs text-slate-500">Пока недоступно</span>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Разделы DEP</h2>
          <span className="text-xs text-slate-500">NEX</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {modules.map((item) => {
            const Icon = item.icon;
            return (
              <article key={item.title} className="rounded-2xl p-4 bg-white/75 dark:bg-white/[0.035] border border-black/5 dark:border-white/10 backdrop-blur-xl">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400/15 to-violet-500/15 flex items-center justify-center">
                  <Icon className="w-5 h-5 text-cyan-400" />
                </div>
                <h3 className="font-semibold mt-3">{item.title}</h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 min-h-8">{item.description}</p>
                <p className="text-[11px] text-slate-500 mt-3">{item.status}</p>
              </article>
            );
          })}
        </div>
        <button onClick={() => onOpenStore('gifts')} className="w-full rounded-2xl p-4 flex items-center justify-center gap-2 bg-gradient-to-r from-violet-600 to-blue-600 text-white font-semibold shadow-lg shadow-blue-900/20">
          <Package className="w-5 h-5" /> Открыть магазин NEX
        </button>
      </div>
    </section>
  );
}
