import React, { useId, useState } from 'react';
import { Heart, Lock, Sparkles, Star } from 'lucide-react';

interface GiftCardVisualProps {
  name: string;
  collectionName?: string;
  modelType?: string;
  accentColor?: string;
  secondaryColor?: string;
  materialFinish?: string;
  backdropStyle?: string;
  imageUrl?: string;
  rarity?: string;
  serialNumber?: string;
  priceStars?: number;
  upgradeLevel?: number;
  isOpened?: boolean;
  isResale?: boolean;
  isFavorite?: boolean;
  onToggleFavorite?: (e: React.MouseEvent) => void;
  compact?: boolean;
  onClick?: () => void;
  className?: string;
}

const RARITY_STYLES: Record<string, { border: string; glow: string; text: string }> = {
  common: {
    border: 'border-white/12',
    glow: 'from-slate-400/12 via-slate-600/5 to-transparent',
    text: 'text-slate-300',
  },
  rare: {
    border: 'border-cyan-400/35',
    glow: 'from-cyan-500/20 via-sky-500/8 to-transparent',
    text: 'text-cyan-300',
  },
  epic: {
    border: 'border-violet-400/45',
    glow: 'from-violet-500/24 via-fuchsia-500/8 to-transparent',
    text: 'text-violet-300',
  },
  legendary: {
    border: 'border-amber-400/50',
    glow: 'from-amber-500/26 via-orange-500/8 to-transparent',
    text: 'text-amber-300',
  },
  limited: {
    border: 'border-rose-400/50',
    glow: 'from-rose-500/26 via-amber-500/8 to-transparent',
    text: 'text-rose-300',
  },
};

const CollectibleSilhouetteSVG: React.FC<{
  modelType?: string;
  accentColor: string;
  secondaryColor: string;
  isOpened?: boolean;
}> = ({ modelType = 'prism', accentColor, secondaryColor, isOpened = true }) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `gem-${uid}`;
  const secId = `sec-${uid}`;

  if (!isOpened) {
    return (
      <svg viewBox="0 0 80 80" className="w-14 h-14 drop-shadow-[0_10px_14px_rgba(0,0,0,0.45)]" aria-hidden="true">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={accentColor} />
            <stop offset="100%" stopColor="#1E1B4B" />
          </linearGradient>
        </defs>
        <rect x="16" y="28" width="48" height="38" rx="6" fill={`url(#${gradId})`} stroke="rgba(255,255,255,0.28)" />
        <rect x="13" y="22" width="54" height="11" rx="4" fill={accentColor} stroke="rgba(255,255,255,0.35)" />
        <rect x="36" y="22" width="8" height="44" fill="#FDE047" opacity="0.92" />
        <path d="M40 22 C30 12, 24 20, 34 22 Z" fill="#FDE047" />
        <path d="M40 22 C50 12, 56 20, 46 22 Z" fill="#FDE047" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 80 80" className="w-16 h-16 drop-shadow-[0_12px_18px_rgba(0,0,0,0.55)]" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="38%" stopColor={accentColor} />
          <stop offset="100%" stopColor="#0F172A" />
        </linearGradient>
        <linearGradient id={secId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.85" />
          <stop offset="55%" stopColor={secondaryColor} />
          <stop offset="100%" stopColor="#1E293B" />
        </linearGradient>
      </defs>

      {/* Glass display dome silhouette */}
      <path d="M18 64 V34 C18 18 62 18 62 34 V64" fill="rgba(255,255,255,0.035)" stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" />
      {/* Metallic Pedestal */}
      <ellipse cx="40" cy="65" rx="22" ry="4.2" fill="#181C26" stroke="#D4AF37" strokeWidth="1.2" />

      {modelType === 'crown' ? (
        <g>
          <path d="M24 52 L22 33 L32 42 L40 27 L48 42 L58 33 L56 52 Z" fill={`url(#${gradId})`} stroke="#FDE047" strokeWidth="1.2" />
          <circle cx="40" cy="24" r="3" fill={secondaryColor} />
        </g>
      ) : modelType === 'lotus' ? (
        <g>
          <path d="M40 24 C47 35 47 48 40 56 C33 48 33 35 40 24 Z" fill={`url(#${gradId})`} />
          <path d="M40 56 C28 50 23 39 27 31 C33 36 37 44 40 56 Z" fill={`url(#${secId})`} opacity="0.85" />
          <path d="M40 56 C52 50 57 39 53 31 C47 36 43 44 40 56 Z" fill={`url(#${secId})`} opacity="0.85" />
        </g>
      ) : modelType === 'helmet' ? (
        <g>
          <circle cx="40" cy="43" r="15" fill="#273142" stroke="#D4AF37" strokeWidth="1.3" />
          <path d="M27 42 C32 37 48 37 53 42 C52 49 46 52 40 52 C34 52 28 49 27 42 Z" fill={`url(#${gradId})`} />
        </g>
      ) : modelType === 'rose' ? (
        <g>
          <path d="M40 46 V60" stroke="#D4AF37" strokeWidth="2.4" />
          <circle cx="40" cy="37" r="11" fill={`url(#${gradId})`} />
          <path d="M32 35 C36 28 44 28 48 35" stroke="rgba(255,255,255,0.65)" fill="none" strokeWidth="1.4" />
        </g>
      ) : modelType === 'trophy' ? (
        <g>
          <path d="M29 29 H51 L47 47 C46 51 34 51 33 47 Z" fill="#D4AF37" />
          <rect x="37" y="48" width="6" height="10" fill="#94A3B8" />
          <polygon points="40,21 44,27 40,33 36,27" fill={`url(#${gradId})`} />
        </g>
      ) : modelType === 'lantern' ? (
        <g>
          <polygon points="40,24 52,32 28,32" fill="#D4AF37" />
          <rect x="31" y="32" width="18" height="23" rx="2" fill={`url(#${gradId})`} stroke="#D4AF37" strokeWidth="1.2" />
          <circle cx="40" cy="43" r="4" fill="#FEF08A" />
        </g>
      ) : modelType === 'orb' ? (
        <g>
          <ellipse cx="40" cy="43" rx="18" ry="6" fill="none" stroke={secondaryColor} strokeWidth="1.5" transform="rotate(-24 40 43)" />
          <circle cx="40" cy="43" r="11" fill={`url(#${gradId})`} />
        </g>
      ) : modelType === 'ring' ? (
        <g>
          <circle cx="40" cy="47" r="11" fill="none" stroke="#D4AF37" strokeWidth="4" />
          <polygon points="40,22 48,30 40,38 32,30" fill={`url(#${secId})`} stroke="rgba(255,255,255,0.7)" strokeWidth="1" />
        </g>
      ) : modelType === 'rocket' ? (
        <g>
          <path d="M40 20 C48 28 49 42 45 52 H35 C31 42 32 28 40 20 Z" fill={`url(#${gradId})`} stroke="rgba(255,255,255,0.45)" />
          <circle cx="40" cy="36" r="4" fill={secondaryColor} stroke="#FFFFFF" strokeWidth="1" />
          <path d="M35 46 L27 54 L35 52 Z" fill={secondaryColor} />
          <path d="M45 46 L53 54 L45 52 Z" fill={secondaryColor} />
          <polygon points="37,52 43,52 40,60" fill="#F59E0B" />
        </g>
      ) : modelType === 'crystal_heart' ? (
        <g>
          <path
            d="M40 55 C28 46 22 39 22 32 C22 26 27 23 32 23 C36 23 39 26 40 28 C41 26 44 23 48 23 C53 23 58 26 58 32 C58 39 52 46 40 55 Z"
            fill={`url(#${gradId})`}
            stroke="rgba(255,255,255,0.5)"
            strokeWidth="1.1"
          />
          <polygon points="40,30 45,38 40,46 35,38" fill={secondaryColor} opacity="0.65" />
        </g>
      ) : modelType === 'phoenix' ? (
        <g>
          <path d="M40 55 C35 45 36 33 40 23 C44 33 45 45 40 55 Z" fill="#F59E0B" />
          <path d="M38 44 C26 40 21 31 23 23 C30 28 35 35 38 44 Z" fill={`url(#${gradId})`} />
          <path d="M42 44 C54 40 59 31 57 23 C50 28 45 35 42 44 Z" fill={`url(#${secId})`} />
          <circle cx="40" cy="24" r="2.5" fill="#FEF08A" />
        </g>
      ) : (
        <g>
          <polygon points="40,21 54,42 40,60 26,42" fill={`url(#${gradId})`} stroke="rgba(255,255,255,0.45)" strokeWidth="1.1" />
          <line x1="40" y1="21" x2="40" y2="60" stroke="rgba(255,255,255,0.35)" strokeWidth="1" />
          <line x1="26" y1="42" x2="54" y2="42" stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
        </g>
      )}
    </svg>
  );
};

export const GiftCardVisual: React.FC<GiftCardVisualProps> = ({
  name,
  collectionName,
  modelType = 'prism',
  accentColor = '#8B5CF6',
  secondaryColor = '#22D3EE',
  imageUrl,
  rarity = 'rare',
  serialNumber,
  priceStars,
  upgradeLevel = 0,
  isOpened = true,
  isResale = false,
  isFavorite = false,
  onToggleFavorite,
  compact = false,
  onClick,
  className = '',
}) => {
  const style = RARITY_STYLES[rarity] || RARITY_STYLES.rare;
  const [imgError, setImgError] = useState(false);

  return (
    <div
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={`nex-pedestal-card relative overflow-hidden rounded-2xl bg-gradient-to-b from-[#171923]/95 to-[#0D0F16]/95 border ${style.border} ${
        compact ? 'p-2.5' : 'p-3.5'
      } ${onClick ? 'cursor-pointer active:scale-[0.98] transition-transform' : ''} ${className}`}
    >
      {/* Cosmic subtle stardust mesh */}
      <div className={`absolute inset-0 bg-gradient-to-br ${style.glow} pointer-events-none`} />

      {/* Corner resale ribbon inspired by collectible marketplace cards */}
      {isResale && (
        <div className="absolute -right-7 top-2.5 rotate-45 bg-emerald-500 text-slate-950 font-semibold text-[9px] tracking-wide px-7 py-0.5 shadow-md pointer-events-none">
          resale
        </div>
      )}

      <div className="relative flex flex-col items-center text-center">
        <div className="w-full flex items-center justify-between text-[10px] font-medium mb-1 gap-1">
          <span className={`uppercase tracking-wider font-semibold truncate ${style.text}`}>
            {upgradeLevel > 0 ? `${rarity} · T${upgradeLevel}` : rarity}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {onToggleFavorite && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFavorite(e);
                }}
                aria-label="Toggle favorite"
                className="p-1 rounded-full hover:bg-white/10 transition-colors"
              >
                <Heart className={`w-3.5 h-3.5 ${isFavorite ? 'fill-rose-400 text-rose-400' : 'text-slate-400'}`} />
              </button>
            )}
            {serialNumber && !isResale ? (
              <span className="font-mono-nums text-slate-400 truncate max-w-[78px]">{serialNumber}</span>
            ) : !onToggleFavorite ? (
              <Sparkles className={`w-3 h-3 ${style.text}`} />
            ) : null}
          </div>
        </div>

        <div className={`${compact ? 'my-1' : 'my-1.5'} relative flex items-center justify-center`}>
          {imageUrl && !imgError && isOpened ? (
            <img
              src={imageUrl}
              alt={name}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-16 h-16 object-contain rounded-xl drop-shadow-[0_10px_18px_rgba(0,0,0,0.6)]"
            />
          ) : (
            <CollectibleSilhouetteSVG
              modelType={modelType}
              accentColor={accentColor}
              secondaryColor={secondaryColor}
              isOpened={isOpened}
            />
          )}
          {!isOpened && (
            <span className="absolute -bottom-1 right-0 bg-amber-500 text-slate-950 rounded-full p-1 shadow">
              <Lock className="w-2.5 h-2.5" />
            </span>
          )}
        </div>

        <div className="font-display font-semibold text-xs text-white truncate max-w-full">{name}</div>
        {collectionName && <div className="text-[10px] text-slate-400 truncate max-w-full mb-1.5">{collectionName}</div>}

        {typeof priceStars === 'number' && (
          <div className="mt-0.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/25 text-amber-300 text-[11px] font-semibold font-mono-nums">
            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
            <span>{priceStars}</span>
          </div>
        )}
      </div>
    </div>
  );
};
