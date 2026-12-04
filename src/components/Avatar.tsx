import React from 'react';
import { Bookmark } from 'lucide-react';

interface AvatarProps {
  name: string;
  src?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  decoration?: string;
  isSaved?: boolean;
  className?: string;
}

const sizeMap = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
};

const ringMap: Record<string, string> = {
  'violet-orbit': 'ring-2 ring-violet-500 ring-offset-2 ring-offset-[#13161E]',
  'cyan-pulse': 'ring-2 ring-cyan-400 ring-offset-2 ring-offset-[#13161E]',
  'titanium-halo': 'ring-2 ring-indigo-400 ring-offset-2 ring-offset-[#13161E]',
};

export const Avatar: React.FC<AvatarProps> = ({
  name,
  src,
  size = 'md',
  online,
  decoration = 'none',
  isSaved,
  className = '',
}) => {
  const [imageFailed, setImageFailed] = React.useState(false);
  React.useEffect(() => setImageFailed(false), [src]);
  React.useEffect(() => setImageFailed(false), [src]);
  const initials = (name || 'N')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  const ringClass = decoration && decoration !== 'none' ? ringMap[decoration] || '' : '';

  if (isSaved) {
    return (
      <div
        className={`relative shrink-0 rounded-full flex items-center justify-center bg-gradient-to-br from-violet-600 to-cyan-500 text-white font-semibold ${sizeMap[size]} ${className}`}
      >
        <Bookmark className={size === 'sm' ? 'w-4 h-4' : 'w-5 h-5'} />
      </div>
    );
  }

  return (
    <div className={`relative shrink-0 inline-flex ${className}`}>
      {src && !imageFailed ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImageFailed(true)}
          className={`${sizeMap[size]} rounded-full object-cover bg-slate-800 ${ringClass}`}
        />
      ) : (
        <div
          className={`${sizeMap[size]} rounded-full flex items-center justify-center font-display font-semibold bg-gradient-to-br from-indigo-600 via-violet-600 to-cyan-600 text-white border border-white/20 shadow-[0_2px_12px_rgba(99,102,241,.28)] ${ringClass}`}
        >
          {initials}
        </div>
      )}
      {online && (
        <span
          title="Online"
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-white dark:border-[#13161E]"
        />
      )}
    </div>
  );
};
