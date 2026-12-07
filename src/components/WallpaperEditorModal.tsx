import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Image as ImageIcon,
  Loader2,
  Move,
  Sliders,
  Sparkles,
  Sun,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import type { ChatThemeConfig } from '../types';
import { uploadFileWithProgress } from '../lib/api';

interface WallpaperEditorModalProps {
  open: boolean;
  initialTheme?: ChatThemeConfig | null;
  onClose: () => void;
  onApply: (themePatch: Partial<ChatThemeConfig>) => Promise<void> | void;
}

const PRESET_GRADIENTS = [
  { id: 'obsidian_mesh', label: 'Obsidian', preview: 'radial-gradient(circle at 20% 20%, #1C2541, #0A0D14 70%)' },
  { id: 'telegram_arctic', label: 'Arctic Blue', preview: 'linear-gradient(135deg, #0E1B2E 0%, #163252 50%, #0C1420 100%)' },
  { id: 'violet_aurora', label: 'Aurora Violet', preview: 'linear-gradient(135deg, #1E1338 0%, #3B1E70 50%, #110B1F 100%)' },
  { id: 'emerald_mist', label: 'Emerald Night', preview: 'linear-gradient(135deg, #0A2018 0%, #134232 50%, #07120E 100%)' },
  { id: 'graphite_clean', label: 'Pure Dark', preview: 'linear-gradient(180deg, #0D0D0F 0%, #16161A 100%)' },
  { id: 'daylight_sky', label: 'Daylight Sky', preview: 'linear-gradient(145deg, #DCEBFF 0%, #EBF3FF 50%, #D9E8FF 100%)' },
];

export const WallpaperEditorModal: React.FC<WallpaperEditorModalProps> = ({
  open,
  initialTheme,
  onClose,
  onApply,
}) => {
  const [selectedPreset, setSelectedPreset] = useState(initialTheme?.wallpaperPreset || 'obsidian_mesh');
  const [imageSrc, setImageSrc] = useState<string>(initialTheme?.customWallpaperUrl || '');
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [scale, setScale] = useState<number>(initialTheme?.wallpaperScale ?? 100);
  const [offsetX, setOffsetX] = useState<number>(initialTheme?.wallpaperOffsetX ?? 0);
  const [offsetY, setOffsetY] = useState<number>(initialTheme?.wallpaperOffsetY ?? 0);
  const [blur, setBlur] = useState<number>(initialTheme?.wallpaperBlur ?? 0);
  const [brightness, setBrightness] = useState<number>(initialTheme?.wallpaperBrightness ?? 90);
  const [parallax, setParallax] = useState<boolean>(initialTheme?.wallpaperParallax ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const hasNewLocalImageRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    setSelectedPreset(initialTheme?.wallpaperPreset || 'obsidian_mesh');
    setImageSrc(initialTheme?.customWallpaperUrl || '');
    setScale(initialTheme?.wallpaperScale ?? 100);
    setOffsetX(initialTheme?.wallpaperOffsetX ?? 0);
    setOffsetY(initialTheme?.wallpaperOffsetY ?? 0);
    setBlur(initialTheme?.wallpaperBlur ?? 0);
    setBrightness(initialTheme?.wallpaperBrightness ?? 90);
    setParallax(initialTheme?.wallpaperParallax ?? true);
    setError('');
    hasNewLocalImageRef.current = false;
  }, [open, initialTheme]);

  useEffect(() => {
    if (!imageSrc) {
      setLoadedImg(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setLoadedImg(img);
    img.onerror = () => setLoadedImg(null);
    img.src = imageSrc;
  }, [imageSrc]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !loadedImg) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    ctx.save();
    ctx.filter = `blur(${Math.max(0, blur * 0.7)}px) brightness(${brightness}%)`;

    const imgRatio = loadedImg.width / loadedImg.height;
    const canvasRatio = cw / ch;
    let baseW = cw;
    let baseH = ch;
    if (imgRatio > canvasRatio) {
      baseH = ch;
      baseW = ch * imgRatio;
    } else {
      baseW = cw;
      baseH = cw / imgRatio;
    }

    const factor = scale / 100;
    const drawW = baseW * factor;
    const drawH = baseH * factor;
    const maxShiftX = Math.max(40, (drawW - cw) / 2 + 60);
    const maxShiftY = Math.max(40, (drawH - ch) / 2 + 60);
    const dx = (cw - drawW) / 2 + (offsetX / 100) * maxShiftX;
    const dy = (ch - drawH) / 2 + (offsetY / 100) * maxShiftY;

    ctx.drawImage(loadedImg, dx, dy, drawW, drawH);
    ctx.restore();
  }, [loadedImg, scale, offsetX, offsetY, blur, brightness]);

  if (!open) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file.');
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    hasNewLocalImageRef.current = true;
    setImageSrc(objectUrl);
    setSelectedPreset('custom');
    setScale(105);
    setOffsetX(0);
    setOffsetY(0);
    setError('');
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!loadedImg) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, ox: offsetX, oy: offsetY };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setOffsetX(Math.max(-100, Math.min(100, Math.round(dragStartRef.current.ox + dx * 0.45))));
    setOffsetY(Math.max(-100, Math.min(100, Math.round(dragStartRef.current.oy + dy * 0.45))));
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      let finalCustomUrl = selectedPreset === 'custom' ? imageSrc : '';
      // If user picked a new local image or adjusted crop on an existing image, export cropped canvas image cleanly
      if (selectedPreset === 'custom' && loadedImg && canvasRef.current && (hasNewLocalImageRef.current || imageSrc.startsWith('blob:'))) {
        const exportCanvas = document.createElement('canvas');
        exportCanvas.width = 900;
        exportCanvas.height = 1440;
        const ectx = exportCanvas.getContext('2d');
        if (ectx) {
          const cw = exportCanvas.width;
          const ch = exportCanvas.height;
          const imgRatio = loadedImg.width / loadedImg.height;
          const canvasRatio = cw / ch;
          let baseW = cw;
          let baseH = ch;
          if (imgRatio > canvasRatio) {
            baseH = ch;
            baseW = ch * imgRatio;
          } else {
            baseW = cw;
            baseH = cw / imgRatio;
          }
          const factor = scale / 100;
          const drawW = baseW * factor;
          const drawH = baseH * factor;
          const maxShiftX = Math.max(40, (drawW - cw) / 2 + 120);
          const maxShiftY = Math.max(40, (drawH - ch) / 2 + 120);
          const dx = (cw - drawW) / 2 + (offsetX / 100) * maxShiftX;
          const dy = (ch - drawH) / 2 + (offsetY / 100) * maxShiftY;
          ectx.drawImage(loadedImg, dx, dy, drawW, drawH);

          const blob = await new Promise<Blob | null>((resolve) => exportCanvas.toBlob(resolve, 'image/jpeg', 0.9));
          if (blob) {
            const croppedFile = new File([blob], `nex-wallpaper-${Date.now()}.jpg`, { type: 'image/jpeg' });
            const uploaded = await uploadFileWithProgress('/api/upload', croppedFile, croppedFile.name);
            finalCustomUrl = uploaded.url;
          }
        }
      }

      await onApply({
        wallpaperPreset: selectedPreset === 'custom' ? 'custom' : selectedPreset,
        customWallpaperUrl: selectedPreset === 'custom' ? finalCustomUrl : '',
        wallpaperBlur: blur,
        wallpaperBrightness: brightness,
        wallpaperParallax: parallax,
        wallpaperScale: scale,
        wallpaperOffsetX: offsetX,
        wallpaperOffsetY: offsetY,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save chat wallpaper.');
    } finally {
      setSaving(false);
    }
  };

  const activeGradient = PRESET_GRADIENTS.find((p) => p.id === selectedPreset)?.preview || PRESET_GRADIENTS[0].preview;

  return (
    <div className="nex-claude-wallpaper-editor fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-3 sm:p-5">
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-[28px] bg-white dark:bg-[#1C1C1E] text-slate-900 dark:text-white border border-black/10 dark:border-white/10 shadow-2xl overflow-hidden nex-pop-animate">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-black/10 dark:border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="text-[15px] font-medium text-[#007AFF] hover:opacity-80 flex items-center gap-1"
          >
            <X className="w-4 h-4" /> Cancel
          </button>
          <h3 className="text-[16px] font-semibold">Chat Wallpaper Editor</h3>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="text-[15px] font-semibold text-[#007AFF] hover:opacity-80 disabled:opacity-40 flex items-center gap-1"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Set
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/25 text-rose-500 text-xs font-medium">
              {error}
            </div>
          )}

          {/* Interactive Preview Canvas + Sample Telegram Bubbles */}
          <div className="grid grid-cols-1 sm:grid-cols-[240px_1fr] gap-4 items-start">
            <div
              className="relative mx-auto w-[220px] sm:w-[240px] h-[340px] rounded-[24px] overflow-hidden border border-black/10 dark:border-white/15 shadow-lg select-none touch-none"
              style={{
                background: selectedPreset === 'custom' && loadedImg ? '#0A0D14' : activeGradient,
                cursor: loadedImg ? (isDragging ? 'grabbing' : 'grab') : 'default',
              }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
            >
              {selectedPreset === 'custom' && loadedImg ? (
                <canvas ref={canvasRef} width={300} height={460} className="w-full h-full object-cover" />
              ) : (
                <div
                  className="w-full h-full transition-all"
                  style={{
                    background: activeGradient,
                    filter: `blur(${blur * 0.5}px) brightness(${brightness}%)`,
                  }}
                />
              )}

              {/* Sample Telegram Bubbles Preview */}
              <div className="absolute inset-0 pointer-events-none flex flex-col justify-between p-3.5">
                <div className="self-center px-2.5 py-0.5 rounded-full bg-black/35 backdrop-blur-md text-[10px] text-white/90 font-medium">
                  Today
                </div>
                <div className="space-y-2">
                  <div className="max-w-[82%] px-3 py-2 rounded-2xl rounded-bl-sm bg-[#1C1C1E]/90 text-white text-[12px] shadow-sm">
                    Hey! How does this wallpaper look?
                  </div>
                  <div className="ml-auto max-w-[82%] px-3 py-2 rounded-2xl rounded-br-sm bg-[#007AFF] text-white text-[12px] shadow-sm">
                    Looks super crisp and clean! ✨
                  </div>
                </div>
              </div>

              {loadedImg && selectedPreset === 'custom' && (
                <div className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-black/45 backdrop-blur-md text-[10px] text-white/85 flex items-center gap-1 pointer-events-none">
                  <Move className="w-3 h-3" /> Drag
                </div>
              )}
            </div>

            {/* Editor Controls */}
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5" /> Photo or Gradient
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#007AFF] text-white text-xs font-semibold hover:bg-[#0066D6] transition"
                  >
                    <Upload className="w-3.5 h-3.5" /> Choose Photo
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {PRESET_GRADIENTS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedPreset(p.id);
                        hasNewLocalImageRef.current = false;
                      }}
                      className={`relative h-14 rounded-xl overflow-hidden border transition ${
                        selectedPreset === p.id
                          ? 'border-[#007AFF] ring-2 ring-[#007AFF]/40'
                          : 'border-black/10 dark:border-white/10'
                      }`}
                      style={{ background: p.preview }}
                    >
                      <span className="absolute bottom-1 inset-x-1 text-[10px] font-medium text-white drop-shadow text-center truncate">
                        {p.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-3.5 space-y-3">
                {selectedPreset === 'custom' && loadedImg && (
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium flex items-center gap-1.5">
                        <ZoomIn className="w-3.5 h-3.5 text-[#007AFF]" /> Zoom / Crop
                      </span>
                      <span className="font-mono-nums text-slate-500 dark:text-zinc-400">{scale}%</span>
                    </div>
                    <input
                      type="range"
                      min={100}
                      max={220}
                      value={scale}
                      onChange={(e) => setScale(Number(e.target.value))}
                      className="w-full accent-[#007AFF]"
                    />
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-[#007AFF]" /> Blur
                    </span>
                    <span className="font-mono-nums text-slate-500 dark:text-zinc-400">{blur}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    value={blur}
                    onChange={(e) => setBlur(Number(e.target.value))}
                    className="w-full accent-[#007AFF]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium flex items-center gap-1.5">
                      <Sun className="w-3.5 h-3.5 text-[#FF9500]" /> Brightness
                    </span>
                    <span className="font-mono-nums text-slate-500 dark:text-zinc-400">{brightness}%</span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={140}
                    value={brightness}
                    onChange={(e) => setBrightness(Number(e.target.value))}
                    className="w-full accent-[#007AFF]"
                  />
                </div>

                <label className="flex items-center justify-between pt-1 cursor-pointer">
                  <span className="text-xs font-medium flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#34C759]" /> Motion / Parallax Effect
                  </span>
                  <input
                    type="checkbox"
                    checked={parallax}
                    onChange={(e) => setParallax(e.target.checked)}
                    className="w-4 h-4 accent-[#007AFF] rounded"
                  />
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
