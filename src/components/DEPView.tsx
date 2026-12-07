import React, { useState } from 'react';
import { Gamepad2, Sparkles, Star, ArrowUpRight, ShieldCheck, X, Wallet } from 'lucide-react';
import type { SelfUser } from '../types';
import { Avatar } from './Avatar';

type StoreSection = 'gifts' | 'stars' | 'premium' | 'items' | 'inventory';
interface DEPViewProps {
  currentUser: SelfUser;
  onOpenStore: (section: StoreSection) => void;
  onOpenProfile: () => void;
}

export function DEPView({ currentUser, onOpenStore, onOpenProfile }: DEPViewProps) {
  const [activeModule, setActiveModule] = useState<'upgrader' | 'games' | null>(null);
  const [currency, setCurrency] = useState<'UZS' | 'USD' | 'RUB'>('UZS');
  const stars = Number(currentUser.stars_balance || 0);
  return (
    <section className="nex-dep nex-claude-dep nex-dep-screen nex-claude-dep-light min-h-0 flex-1 overflow-y-auto">
      <div className="nex-dep-stars" aria-hidden="true" />
      <div className="relative z-10 mx-auto max-w-5xl space-y-6 p-4 pb-8 md:p-7">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0 pt-1">
            <p className="text-[10px] uppercase tracking-[.3em] text-violet-300/70">NEX universe</p>
            <h1 className="mt-1 text-3xl font-black tracking-tight">DEP<span className="text-violet-400">.</span></h1>
            <p className="mt-1 text-sm text-slate-400">Игры и цифровые возможности</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button onClick={() => onOpenStore('stars')} className="flex h-10 items-center gap-1.5 rounded-full border border-violet-300/25 bg-violet-500/15 px-3 text-sm font-bold text-violet-100 shadow-lg shadow-violet-950/20 active:scale-95" aria-label="Открыть NEX Stars">
              <Star className="h-4 w-4 fill-violet-300 text-violet-200" />{stars.toLocaleString()}
            </button>
            <div className="relative">
              <select aria-label="Валюта отображения" value={currency} onChange={(e) => setCurrency(e.target.value as 'UZS' | 'USD' | 'RUB')} className="h-10 max-w-[82px] appearance-none rounded-full border border-cyan-300/20 bg-cyan-400/10 pl-3 pr-6 text-xs font-bold text-cyan-100 outline-none">
                {(['UZS','USD','RUB'] as const).map((item) => <option key={item} value={item} className="bg-slate-900">{item}</option>)}
              </select>
              <Wallet className="pointer-events-none absolute right-2 top-3 h-4 w-4 text-cyan-200" />
            </div>
            <button onClick={onOpenProfile} className="rounded-full ring-2 ring-white/10 transition hover:ring-violet-300/60 active:scale-95" aria-label="Открыть профиль">
              <Avatar name={currentUser.full_name} src={currentUser.avatar_url} size="sm" decoration={currentUser.avatar_decoration} />
            </button>
          </div>
        </header>
        <p className="text-[10px] text-slate-500">Валюта выбирает отображение цен. Денежный кошелёк и пополнение пока не подключены.</p>

        <div className="grid gap-4 sm:grid-cols-2">
          <button type="button" onClick={() => setActiveModule('upgrader')} className="nex-dep-feature nex-dep-upgrader group relative min-h-[245px] overflow-hidden rounded-[30px] border border-violet-300/20 p-5 text-left transition duration-300 hover:-translate-y-1 hover:border-violet-200/50 active:scale-[.99]">
            <div className="absolute -right-8 -top-8 h-44 w-44 rounded-full bg-violet-500/30 blur-3xl transition group-hover:bg-violet-400/40" />
            <div className="relative flex h-full flex-col justify-between">
              <div className="flex items-start justify-between">
                <span className="grid h-14 w-14 place-items-center rounded-2xl border border-violet-200/20 bg-violet-300/10 text-violet-100"><Sparkles className="h-7 w-7" /></span>
                <ArrowUpRight className="h-5 w-5 text-violet-200/70 transition group-hover:-translate-y-1 group-hover:translate-x-1" />
              </div>
              <div><p className="text-[10px] font-bold uppercase tracking-[.25em] text-violet-200/70">NEX LAB</p><h2 className="mt-2 text-2xl font-black">Upgrader</h2><p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-300">Пробуй бесплатные визуальные улучшения и собирай коллекцию эффектов</p></div>
            </div>
          </button>

          <button type="button" onClick={() => setActiveModule('games')} className="nex-dep-feature nex-dep-games group relative min-h-[245px] overflow-hidden rounded-[30px] border border-cyan-300/20 p-5 text-left transition duration-300 hover:-translate-y-1 hover:border-cyan-200/50 active:scale-[.99]">
            <div className="absolute -right-8 -top-8 h-44 w-44 rounded-full bg-cyan-500/25 blur-3xl transition group-hover:bg-cyan-400/35" />
            <div className="relative flex h-full flex-col justify-between">
              <div className="flex items-start justify-between">
                <span className="grid h-14 w-14 place-items-center rounded-2xl border border-cyan-200/20 bg-cyan-300/10 text-cyan-100"><Gamepad2 className="h-7 w-7" /></span>
                <ArrowUpRight className="h-5 w-5 text-cyan-200/70 transition group-hover:-translate-y-1 group-hover:translate-x-1" />
              </div>
              <div><p className="text-[10px] font-bold uppercase tracking-[.25em] text-cyan-200/70">PLAY ZONE</p><h2 className="mt-2 text-2xl font-black">Mini Games</h2><p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-300">Бесплатные мини-игры, задания и рекорды без денежных ставок</p></div>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[.035] px-4 py-3 text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-300" />
          Игры работают без денежных ставок и без покупки попыток.
        </div>
      </div>

      {activeModule && (
        <div className="nex-dep-module-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md" onClick={() => setActiveModule(null)}>
          <div className="nex-dep-module-panel nex-pop-animate w-full max-w-sm rounded-[28px] border border-white/10 bg-[#111426] p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between"><div className="flex items-center gap-2 text-lg font-black">{activeModule === 'upgrader' ? <Sparkles className="h-5 w-5 text-violet-300" /> : <Gamepad2 className="h-5 w-5 text-cyan-300" />}{activeModule === 'upgrader' ? 'Upgrader' : 'Mini Games'}</div><button onClick={() => setActiveModule(null)} aria-label="Закрыть"><X className="h-5 w-5 text-slate-400" /></button></div>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">{activeModule === 'upgrader' ? 'Раздел готовится. Здесь будут бесплатные визуальные улучшения предметов без ставок и денежных множителей.' : 'Раздел готовится. Здесь появятся бесплатные мини-игры на реакцию, память и ловкость.'}</p>
            <button onClick={() => setActiveModule(null)} className="mt-5 min-h-11 w-full rounded-xl bg-white/10 text-sm font-bold transition hover:bg-white/15 active:scale-[.98]">Понятно</button>
          </div>
        </div>
      )}
    </section>
  );
}
