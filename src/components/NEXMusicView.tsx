import React, { useEffect, useMemo, useState } from 'react';
import {
  Music2, Search, Heart, Play, ListMusic, Palette, X,
  Headphones, ChevronDown, ExternalLink, Disc3, Sparkles, Loader2
} from 'lucide-react';

type Track = {
  id: string;
  title: string;
  artist: string;
  album: string;
  cover: string;
  url: string;
  duration?: string;
};

type AppleTrack = {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  trackViewUrl?: string;
  trackTimeMillis?: number;
};

const palettes = [
  { name: 'Violet', value: '#9b7cff' },
  { name: 'Ocean', value: '#36b8d8' },
  { name: 'Rose', value: '#f17ca7' },
  { name: 'Lime', value: '#a3cf62' },
  { name: 'Amber', value: '#e9ad57' },
];

const artistSeeds = ['The Neighbourhood', 'The Weeknd', 'Lana Del Rey', 'Arctic Monkeys'];

const toTrack = (item: AppleTrack): Track | null => {
  if (!item.trackId || !item.trackName || !item.artistName || !item.trackViewUrl) return null;
  return {
    id: String(item.trackId),
    title: item.trackName,
    artist: item.artistName,
    album: item.collectionName || 'Single',
    cover: (item.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
    url: item.trackViewUrl,
    duration: item.trackTimeMillis ? `${Math.floor(item.trackTimeMillis / 60000)}:${String(Math.floor((item.trackTimeMillis % 60000) / 1000)).padStart(2, '0')}` : undefined,
  };
};

async function searchCatalog(term: string): Promise<Track[]> {
  const endpoint = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=18&country=UZ`;
  const response = await fetch(endpoint);
  if (!response.ok) throw new Error('Music catalog is unavailable');
  const data = await response.json() as { results?: AppleTrack[] };
  return (data.results || []).map(toTrack).filter((track): track is Track => Boolean(track));
}

export function NEXMusicView() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [query, setQuery] = useState('');
  const [section, setSection] = useState<'home' | 'search' | 'favorites' | 'library'>('home');
  const [favorites, setFavorites] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('nex-music-favorites') || '[]') as string[]; }
    catch { return []; }
  });
  const [palette, setPalette] = useState(palettes[0]);
  const [showPalette, setShowPalette] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all(artistSeeds.map((artist) => searchCatalog(artist)))
      .then((collections) => {
        if (!cancelled) {
          const unique = new Map<string, Track>();
          collections.flat().forEach((track) => unique.set(track.id, track));
          setTracks(Array.from(unique.values()));
          setError('');
        }
      })
      .catch(() => { if (!cancelled) setError('Не удалось загрузить каталог. Проверь интернет и обнови экран.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    try { localStorage.setItem('nex-music-favorites', JSON.stringify(favorites)); } catch {}
  }, [favorites]);

  useEffect(() => {
    if (section !== 'search') return;
    const term = query.trim();
    if (!term) { setSearchResults([]); setSearching(false); return; }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearching(true);
      searchCatalog(term)
        .then((results) => { if (!cancelled) { setSearchResults(results); setError(''); } })
        .catch(() => { if (!cancelled) setError('Поиск временно недоступен. Попробуй ещё раз.'); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 350);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [query, section]);

  const visibleTracks = useMemo(() => {
    if (section === 'favorites') return tracks.filter((track) => favorites.includes(track.id));
    if (section === 'library') return tracks.filter((track) => favorites.includes(track.id));
    if (section === 'search') return searchResults;
    return tracks;
  }, [tracks, favorites, section, searchResults]);

  const toggleFavorite = (id: string) => {
    setFavorites((prev) => prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]);
  };

  const openTrack = (track: Track) => {
    setSelectedTrack(track);
    window.open(track.url, '_blank', 'noopener,noreferrer');
  };

  const artists = useMemo(() => {
    const map = new Map<string, Track>();
    tracks.forEach((track) => { if (!map.has(track.artist)) map.set(track.artist, track); });
    return Array.from(map.entries()).slice(0, 8);
  }, [tracks]);

  return (
    <section className="relative flex min-h-0 w-full min-w-0 max-w-full flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-x-none bg-[#090a10] text-white" style={{ '--music-accent': palette.value } as React.CSSProperties}>
      <div className="pointer-events-none absolute -top-32 left-1/3 h-80 w-80 rounded-full opacity-20 blur-[120px]" style={{ background: palette.value }} />
      <div className="relative mx-auto w-full min-w-0 max-w-6xl px-4 pb-36 pt-5 md:px-8 md:pt-8">
        <header className="flex min-w-0 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl" style={{ background: palette.value }}><Music2 className="h-6 w-6 text-black" /></div>
            <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-[.3em]" style={{ color: palette.value }}>NEX AUDIO</p><h1 className="text-2xl font-black tracking-tight">Music</h1></div>
          </div>
          <div className="relative shrink-0">
            <button onClick={() => setShowPalette((v) => !v)} className="flex h-10 items-center gap-2 rounded-full border border-white/10 bg-white/[.06] px-3 text-xs font-semibold"><Palette className="h-4 w-4" style={{ color: palette.value }} /> Цвет <ChevronDown className="h-3 w-3" /></button>
            {showPalette && <div className="absolute right-0 z-30 mt-2 w-48 rounded-2xl border border-white/10 bg-[#171923] p-3 shadow-2xl"><p className="mb-2 text-[10px] uppercase tracking-widest text-slate-400">Цвет NEX Music</p>{palettes.map((item) => <button key={item.name} onClick={() => { setPalette(item); setShowPalette(false); }} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-sm hover:bg-white/5"><span className="h-4 w-4 rounded-full" style={{ background: item.value }} />{item.name}{palette.name === item.name && <span className="ml-auto text-xs text-slate-400">✓</span>}</button>)}</div>}
          </div>
        </header>

        <nav className="mt-6 flex max-w-full gap-2 overflow-x-auto pb-2">
          {([{ id: 'home', label: 'Главная', icon: Headphones }, { id: 'search', label: 'Поиск', icon: Search }, { id: 'favorites', label: 'Любимое', icon: Heart }, { id: 'library', label: 'Моя музыка', icon: ListMusic }] as const).map((item) => {
            const Icon = item.icon;
            return <button key={item.id} onClick={() => setSection(item.id)} className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-xs font-bold transition ${section === item.id ? 'text-black' : 'bg-white/[.06] text-slate-300 hover:bg-white/10'}`} style={section === item.id ? { background: palette.value } : undefined}><Icon className="h-4 w-4" />{item.label}</button>;
          })}
        </nav>

        {section === 'search' && <div className="mt-5 flex min-w-0 items-center gap-3 rounded-2xl border border-white/10 bg-white/[.06] px-4 py-3"><Search className="h-5 w-5 shrink-0 text-slate-400" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Песни, артисты, альбомы..." className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-slate-500" autoFocus /></div>}

        {section === 'home' && <>
          <div className="relative mt-6 min-w-0 overflow-hidden rounded-[28px] border border-white/10 p-5 md:p-8" style={{ background: `linear-gradient(115deg, ${palette.value}55, #171827 55%, #10111a)` }}>
            <div className="relative z-10 max-w-lg"><p className="text-[10px] font-bold uppercase tracking-[.3em] text-white/65">YOUR SOUND. YOUR WORLD.</p><h2 className="mt-2 text-3xl font-black leading-tight md:text-4xl">Твоя музыка.<br />Твой NEX.</h2><p className="mt-2 text-sm text-white/70">Ищи песни, открывай артистов и собирай любимое.</p><button onClick={() => setSection('search')} className="mt-5 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-xs font-black text-black"><Search className="h-4 w-4" /> Найти музыку</button></div>
            <Disc3 className="absolute -bottom-8 -right-5 h-52 w-52 opacity-20 md:h-64 md:w-64" />
          </div>
          <div className="mt-8 flex items-end justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.25em]" style={{ color: palette.value }}>CURATED FOR YOU</p><h2 className="mt-1 text-xl font-black">Треки для тебя</h2></div><span className="shrink-0 text-[10px] text-slate-500">Apple Music catalog</span></div>
          <div className="mt-7 flex items-center gap-2"><Sparkles className="h-4 w-4" style={{ color: palette.value }} /><h2 className="text-base font-bold">Артисты</h2></div>
          <div className="mt-3 flex max-w-full gap-4 overflow-x-auto pb-3">
            {artists.map(([artist, track]) => <button key={artist} onClick={() => { setQuery(artist); setSection('search'); }} className="w-24 shrink-0 text-left"><img src={track.cover} alt="" className="h-20 w-20 rounded-full object-cover ring-1 ring-white/10" /><span className="mt-2 block truncate text-xs font-semibold">{artist}</span><span className="text-[10px] text-slate-500">Артист</span></button>)}
          </div>
        </>}

        {section !== 'home' && <div className="mt-7"><p className="text-[10px] font-bold uppercase tracking-[.25em]" style={{ color: palette.value }}>{section === 'search' ? 'DISCOVER' : 'YOUR COLLECTION'}</p><h2 className="mt-1 text-xl font-black">{section === 'search' ? 'Результаты поиска' : section === 'favorites' ? 'Любимые треки' : 'Сохранённая музыка'}</h2></div>}

        {loading && section === 'home' && <div className="mt-8 flex items-center gap-3 text-sm text-slate-400"><Loader2 className="h-5 w-5 animate-spin" /> Загружаем музыку и обложки...</div>}
        {searching && <div className="mt-6 flex items-center gap-2 text-xs text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Ищем в каталоге...</div>}
        {error && <p className="mt-5 rounded-xl bg-rose-500/10 p-3 text-xs text-rose-300">{error}</p>}

        <div className="mt-5 grid w-full min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {visibleTracks.map((track) => <article key={track.id} className="group min-w-0 overflow-hidden rounded-2xl border border-white/[.07] bg-white/[.035] p-2.5 transition hover:-translate-y-1 hover:bg-white/[.07]">
            <button onClick={() => openTrack(track)} className="relative block aspect-square w-full overflow-hidden rounded-xl bg-slate-800 text-left">
              <img src={track.cover} alt={`Обложка альбома ${track.album}`} loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
              <span className="absolute bottom-2 right-2 grid h-10 w-10 place-items-center rounded-full text-black shadow-xl transition group-hover:scale-105" style={{ background: palette.value }}><Play className="ml-0.5 h-5 w-5 fill-current" /></span>
            </button>
            <div className="mt-3 flex min-w-0 items-start justify-between gap-2"><div className="min-w-0"><h3 className="truncate text-sm font-bold">{track.title}</h3><p className="mt-1 truncate text-xs text-slate-400">{track.artist}</p><p className="mt-1 truncate text-[10px] text-slate-600">{track.album}</p></div><button onClick={() => toggleFavorite(track.id)} aria-label="Добавить в любимое" className="shrink-0 p-1"><Heart className={`h-4 w-4 ${favorites.includes(track.id) ? 'fill-current' : ''}`} style={{ color: favorites.includes(track.id) ? palette.value : '#788091' }} /></button></div>
            <button onClick={() => openTrack(track)} className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-full border border-white/10 py-2 text-[10px] font-bold text-slate-300 hover:bg-white/10"><ExternalLink className="h-3 w-3" /> Открыть трек</button>
          </article>)}
        </div>

        {!loading && !searching && visibleTracks.length === 0 && <div className="mt-10 rounded-3xl border border-dashed border-white/10 p-8 text-center"><Music2 className="mx-auto h-8 w-8 text-slate-500" /><p className="mt-3 text-sm font-semibold">{section === 'favorites' || section === 'library' ? 'Здесь пока пусто' : query ? 'Ничего не найдено' : 'Введи название песни или артиста'}</p><p className="mt-1 text-xs text-slate-500">Добавляй треки в любимое или попробуй другой запрос.</p></div>}
      </div>

      {selectedTrack && <div className="fixed bottom-[76px] left-3 right-3 z-40 mx-auto flex max-w-4xl min-w-0 items-center gap-3 rounded-2xl border border-white/10 bg-[#191b25]/95 p-3 shadow-2xl backdrop-blur-xl md:bottom-4">
        <img src={selectedTrack.cover} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover" />
        <div className="min-w-0 flex-1"><p className="truncate text-xs font-bold">{selectedTrack.title}</p><p className="truncate text-[10px] text-slate-400">{selectedTrack.artist} · открывается в Apple Music</p></div>
        <button onClick={() => window.open(selectedTrack.url, '_blank', 'noopener,noreferrer')} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-black" style={{ background: palette.value }} aria-label="Открыть"><ExternalLink className="h-4 w-4" /></button>
        <button onClick={() => setSelectedTrack(null)} aria-label="Закрыть"><X className="h-4 w-4 text-slate-400" /></button>
      </div>}
    </section>
  );
}
