import React, { useMemo, useRef, useState } from 'react';
import {
  Music2, Search, Heart, Play, Pause, SkipBack, SkipForward, Upload,
  ListMusic, Palette, X, Volume2, Disc3, Headphones, ChevronDown
} from 'lucide-react';

type Track = {
  id: string;
  title: string;
  artist: string;
  album: string;
  cover: string;
  src?: string;
  duration?: string;
  local?: boolean;
};

const starterTracks: Track[] = [
  {
    id: 'reflections-nbhd',
    title: 'Reflections',
    artist: 'The Neighbourhood',
    album: 'Hard To Imagine The Neighbourhood Ever Changing',
    cover: 'https://images.unsplash.com/photo-1519608487953-e999c86e7455?w=700&q=85',
  },
  {
    id: 'midnight-drive',
    title: 'Midnight Drive',
    artist: 'NEX Selection',
    album: 'Night collection',
    cover: 'https://images.unsplash.com/photo-1519608487953-e999c86e7455?w=700&q=85',
  },
  {
    id: 'blue-hour',
    title: 'Blue Hour',
    artist: 'NEX Selection',
    album: 'After hours',
    cover: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=700&q=85',
  },
];

const palettes = [
  { name: 'Violet', value: '#9b7cff' },
  { name: 'Ocean', value: '#36b8d8' },
  { name: 'Rose', value: '#f17ca7' },
  { name: 'Lime', value: '#a3cf62' },
  { name: 'Amber', value: '#e9ad57' },
];

export function NEXMusicView() {
  const [tracks, setTracks] = useState<Track[]>(starterTracks);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [query, setQuery] = useState('');
  const [section, setSection] = useState<'home' | 'search' | 'favorites' | 'library'>('home');
  const [favorites, setFavorites] = useState<string[]>([]);
  const [palette, setPalette] = useState(palettes[0]);
  const [showPalette, setShowPalette] = useState(false);
  const [duration, setDuration] = useState(0);
  const [progress, setProgress] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const current = tracks.find((track) => track.id === currentId) || null;

  const visibleTracks = useMemo(() => {
    let list = section === 'favorites' ? tracks.filter((track) => favorites.includes(track.id)) : tracks;
    if (section === 'search' || query.trim()) {
      const q = query.trim().toLowerCase();
      if (q) list = list.filter((track) => `${track.title} ${track.artist} ${track.album}`.toLowerCase().includes(q));
    }
    if (section === 'library') list = tracks.filter((track) => track.local);
    return list;
  }, [tracks, favorites, section, query]);

  const playTrack = (track: Track) => {
    if (!track.src) {
      setCurrentId(track.id);
      setPlaying(false);
      return;
    }
    if (currentId === track.id && audioRef.current) {
      if (audioRef.current.paused) {
        void audioRef.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
      } else {
        audioRef.current.pause();
        setPlaying(false);
      }
      return;
    }
    setCurrentId(track.id);
    window.setTimeout(() => {
      if (audioRef.current) void audioRef.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }, 0);
  };

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const added: Track[] = Array.from(files).filter((file) => file.type.startsWith('audio/')).map((file) => ({
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      title: file.name.replace(/\.[^.]+$/, ''),
      artist: 'Моя музыка',
      album: 'Загружено с устройства',
      cover: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=700&q=85',
      src: URL.createObjectURL(file),
      local: true,
    }));
    setTracks((prev) => [...added, ...prev]);
    setSection('library');
    if (added.length) {
      setCurrentId(added[0].id);
      setPlaying(false);
    }
  };

  const toggleFavorite = (id: string) => setFavorites((prev) => prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]);
  const seek = (value: number) => {
    if (audioRef.current) audioRef.current.currentTime = value;
    setProgress(value);
  };
  const formatTime = (value: number) => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;

  return (
    <section className="relative min-h-0 flex-1 overflow-y-auto bg-[#090a10] text-white" style={{ '--music-accent': palette.value } as React.CSSProperties}>
      <div className="pointer-events-none absolute -top-32 left-1/3 h-80 w-80 rounded-full opacity-20 blur-[120px]" style={{ background: palette.value }} />
      <div className="relative mx-auto max-w-6xl px-4 pb-36 pt-5 md:px-8 md:pt-8">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-2xl" style={{ background: palette.value }}><Music2 className="h-6 w-6 text-black" /></div>
            <div><p className="text-[10px] font-bold uppercase tracking-[.3em]" style={{ color: palette.value }}>NEX AUDIO</p><h1 className="text-2xl font-black tracking-tight">Music</h1></div>
          </div>
          <div className="relative">
            <button onClick={() => setShowPalette((v) => !v)} className="flex h-10 items-center gap-2 rounded-full border border-white/10 bg-white/[.06] px-3 text-xs font-semibold"><Palette className="h-4 w-4" style={{ color: palette.value }} /> Палитра <ChevronDown className="h-3 w-3" /></button>
            {showPalette && <div className="absolute right-0 z-30 mt-2 w-48 rounded-2xl border border-white/10 bg-[#171923] p-3 shadow-2xl"><p className="mb-2 text-[10px] uppercase tracking-widest text-slate-400">Цвет NEX Music</p>{palettes.map((item) => <button key={item.name} onClick={() => { setPalette(item); setShowPalette(false); }} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-sm hover:bg-white/5"><span className="h-4 w-4 rounded-full" style={{ background: item.value }} />{item.name}{palette.name === item.name && <span className="ml-auto text-xs text-slate-400">✓</span>}</button>)}</div>}
          </div>
        </header>

        <nav className="mt-6 flex gap-2 overflow-x-auto pb-1">
          {([{ id: 'home', label: 'Главная', icon: Headphones }, { id: 'search', label: 'Поиск', icon: Search }, { id: 'favorites', label: 'Любимое', icon: Heart }, { id: 'library', label: 'Моя музыка', icon: ListMusic }] as const).map((item) => {
            const Icon = item.icon;
            return <button key={item.id} onClick={() => setSection(item.id)} className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-xs font-bold transition ${section === item.id ? 'text-black' : 'bg-white/[.06] text-slate-300 hover:bg-white/10'}`} style={section === item.id ? { background: palette.value } : undefined}><Icon className="h-4 w-4" />{item.label}</button>;
          })}
        </nav>

        {section === 'search' && <div className="mt-5 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[.06] px-4 py-3"><Search className="h-5 w-5 text-slate-400" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Песни, артисты, альбомы..." className="w-full bg-transparent text-sm outline-none placeholder:text-slate-500" autoFocus /></div>}

        {section === 'home' && <>
          <div className="relative mt-6 overflow-hidden rounded-[28px] border border-white/10 p-5 md:p-8" style={{ background: `linear-gradient(115deg, ${palette.value}55, #171827 55%, #10111a)` }}>
            <div className="relative z-10 max-w-lg"><p className="text-[10px] font-bold uppercase tracking-[.3em] text-white/65">YOUR SOUND. YOUR WORLD.</p><h2 className="mt-2 text-3xl font-black leading-tight md:text-4xl">Твоя музыка.<br />Твой NEX.</h2><p className="mt-2 text-sm text-white/70">Собирай любимые треки и создавай собственное настроение.</p><button onClick={() => uploadRef.current?.click()} className="mt-5 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-xs font-black text-black"><Upload className="h-4 w-4" /> Загрузить музыку</button></div>
            <Disc3 className="absolute -bottom-8 -right-5 h-52 w-52 opacity-20 md:h-64 md:w-64" />
          </div>
          <div className="mt-8 flex items-end justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.25em]" style={{ color: palette.value }}>CURATED FOR YOU</p><h2 className="mt-1 text-xl font-black">Треки для настроения</h2></div><span className="text-[10px] text-slate-500">NEX selection</span></div>
        </>}

        {(section !== 'home' || visibleTracks.length > 0) && <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {visibleTracks.map((track) => <article key={track.id} className="group min-w-0 rounded-2xl border border-white/[.07] bg-white/[.035] p-2.5 transition hover:-translate-y-1 hover:bg-white/[.07]">
            <div className="relative aspect-square overflow-hidden rounded-xl bg-slate-800"><img src={track.cover} alt="" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" /><button onClick={() => playTrack(track)} className="absolute bottom-2 right-2 grid h-10 w-10 place-items-center rounded-full text-black shadow-xl transition hover:scale-105" style={{ background: palette.value }} aria-label="Воспроизвести"><Play className="ml-0.5 h-5 w-5 fill-current" /></button></div>
            <div className="mt-3 flex items-start justify-between gap-2"><div className="min-w-0"><h3 className="truncate text-sm font-bold">{track.title}</h3><p className="mt-1 truncate text-xs text-slate-400">{track.artist}</p><p className="mt-1 truncate text-[10px] text-slate-600">{track.local ? 'Локальный файл' : track.album}</p></div><button onClick={() => toggleFavorite(track.id)} aria-label="Добавить в любимое" className="shrink-0 p-1"><Heart className={`h-4 w-4 ${favorites.includes(track.id) ? 'fill-current' : ''}`} style={{ color: favorites.includes(track.id) ? palette.value : '#788091' }} /></button></div>
            {!track.src && <p className="mt-2 text-[10px] text-amber-300/80">Нужен аудиофайл</p>}
          </article>)}
        </div>}

        {visibleTracks.length === 0 && <div className="mt-10 rounded-3xl border border-dashed border-white/10 p-8 text-center"><Music2 className="mx-auto h-8 w-8 text-slate-500" /><p className="mt-3 text-sm font-semibold">{section === 'favorites' ? 'Пока нет любимых песен' : section === 'library' ? 'Загрузи свои аудиофайлы' : 'Ничего не найдено'}</p><p className="mt-1 text-xs text-slate-500">Добавляй музыку с устройства, чтобы слушать её в NEX.</p><button onClick={() => uploadRef.current?.click()} className="mt-4 rounded-full px-4 py-2 text-xs font-bold text-black" style={{ background: palette.value }}>Выбрать аудиофайл</button></div>}

        <input ref={uploadRef} type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg" multiple className="hidden" onChange={(e) => { addFiles(e.target.files); e.currentTarget.value = ''; }} />
        {current?.src && <audio ref={audioRef} src={current.src} onTimeUpdate={(e) => setProgress(e.currentTarget.currentTime)} onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)} onEnded={() => setPlaying(false)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />}
      </div>

      {current && <div className="fixed bottom-[76px] left-3 right-3 z-40 mx-auto max-w-4xl rounded-2xl border border-white/10 bg-[#191b25]/95 p-3 shadow-2xl backdrop-blur-xl md:bottom-4">
        <div className="flex items-center gap-3"><img src={current.cover} alt="" className="h-11 w-11 rounded-xl object-cover" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-bold">{current.title}</p><p className="truncate text-[10px] text-slate-400">{current.artist}{!current.src ? ' · добавь аудиофайл для воспроизведения' : ''}</p></div>
          <button onClick={() => toggleFavorite(current.id)} aria-label="Любимое"><Heart className={`h-4 w-4 ${favorites.includes(current.id) ? 'fill-current' : ''}`} style={{ color: favorites.includes(current.id) ? palette.value : '#a1a1aa' }} /></button>
          <button onClick={() => { if (current.src && audioRef.current) { if (playing) audioRef.current.pause(); else void audioRef.current.play().catch(() => {}); } }} disabled={!current.src} className="grid h-10 w-10 place-items-center rounded-full text-black disabled:opacity-40" style={{ background: palette.value }} aria-label={playing ? 'Пауза' : 'Играть'}>{playing ? <Pause className="h-5 w-5 fill-current" /> : <Play className="ml-0.5 h-5 w-5 fill-current" />}</button>
          <button onClick={() => setCurrentId(null)} aria-label="Закрыть плеер"><X className="h-4 w-4 text-slate-400" /></button>
        </div>
        {current.src && <div className="mt-2 flex items-center gap-2"><span className="w-8 text-right text-[9px] tabular-nums text-slate-500">{formatTime(progress)}</span><input type="range" min="0" max={duration || 0} value={Math.min(progress, duration || 0)} onChange={(e) => seek(Number(e.target.value))} className="h-1 min-w-0 flex-1 accent-white" /><span className="w-8 text-[9px] tabular-nums text-slate-500">{formatTime(duration)}</span></div>}
      </div>}
    </section>
  );
}
