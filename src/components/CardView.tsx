import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Droplets,
  Flame,
  Moon,
  Mountain,
  Shield,
  Snowflake,
  Sparkles,
  Sun,
  Sword,
  Swords,
  Wind,
  Zap,
  type LucideIcon,
} from 'lucide-react';

import type { Card, CardElement, CardRarity } from '../engine/types.js';

export interface CardViewProps {
  card: Card;
  index?: number;
  playable?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'active';
  delayRemaining?: number;
  onPlay?: (card: Card, index?: number) => void;
  onClick?: () => void;
}

const ELEMENT_THEMES: Record<
  CardElement,
  { border: string; bg: string; glow: string; icon: LucideIcon }
> = {
  Fire: {
    border: 'border-red-500',
    bg: 'bg-red-950/90',
    glow: 'shadow-red-500/40',
    icon: Flame,
  },
  Water: {
    border: 'border-blue-500',
    bg: 'bg-blue-950/90',
    glow: 'shadow-blue-500/40',
    icon: Droplets,
  },
  Earth: {
    border: 'border-emerald-500',
    bg: 'bg-emerald-950/90',
    glow: 'shadow-emerald-500/40',
    icon: Mountain,
  },
  Air: {
    border: 'border-cyan-400',
    bg: 'bg-cyan-950/90',
    glow: 'shadow-cyan-400/40',
    icon: Wind,
  },
  Lightning: {
    border: 'border-yellow-300',
    bg: 'bg-yellow-950/90',
    glow: 'shadow-yellow-300/40',
    icon: Zap,
  },
  Ice: {
    border: 'border-sky-300',
    bg: 'bg-sky-950/90',
    glow: 'shadow-sky-300/40',
    icon: Snowflake,
  },
  Light: {
    border: 'border-amber-300',
    bg: 'bg-amber-950/90',
    glow: 'shadow-amber-300/40',
    icon: Sun,
  },
  Dark: {
    border: 'border-purple-500',
    bg: 'bg-purple-950/90',
    glow: 'shadow-purple-500/40',
    icon: Moon,
  },
  Physical: {
    border: 'border-stone-400',
    bg: 'bg-stone-900/90',
    glow: 'shadow-stone-400/30',
    icon: Sword,
  },
  Neutral: {
    border: 'border-slate-400',
    bg: 'bg-slate-900/90',
    glow: 'shadow-slate-400/30',
    icon: Sparkles,
  },
  Unknown: {
    border: 'border-zinc-500',
    bg: 'bg-zinc-900/90',
    glow: 'shadow-zinc-500/30',
    icon: Sparkles,
  },
};

const RARITY_THEMES: Record<
  CardRarity,
  { border: string; bg: string; glow: string }
> = {
  Common: {
    border: 'border-zinc-500',
    bg: 'bg-zinc-900/95',
    glow: 'shadow-zinc-500/20',
  },
  Uncommon: {
    border: 'border-green-500',
    bg: 'bg-green-950/95',
    glow: 'shadow-green-500/30',
  },
  Rare: {
    border: 'border-blue-500',
    bg: 'bg-blue-950/95',
    glow: 'shadow-blue-500/35',
  },
  Epic: {
    border: 'border-purple-500',
    bg: 'bg-purple-950/95',
    glow: 'shadow-purple-500/40',
  },
  Legendary: {
    border: 'border-amber-400',
    bg: 'bg-amber-950/95',
    glow: 'shadow-amber-400/50',
  },
  Mythic: {
    border: 'border-red-400',
    bg: 'bg-red-950/95',
    glow: 'shadow-red-400/60',
  },
  Unknown: {
    border: 'border-zinc-500',
    bg: 'bg-zinc-900/95',
    glow: 'shadow-zinc-500/20',
  },
};

const SIZE_CLASS: Record<NonNullable<CardViewProps['size']>, string> = {
  sm: 'w-20 text-[8px]',
  md: 'w-24 text-[9px]',
  lg: 'w-28 text-[10px]',
  active: 'w-28 text-[9px] sm:w-32',
};

const RARITY_BORDER_WIDTH: Record<CardRarity, string> = {
  Common: 'border-2',
  Uncommon: 'border-2',
  Rare: 'border-2',
  Epic: 'border-3',
  Legendary: 'border-3',
  Mythic: 'border-4',
  Unknown: 'border-2',
};

function effectSummary(card: Card): string {
  if (card.description !== undefined && card.description.length > 0) {
    return card.description;
  }
  if (card.effects.length === 0) {
    return 'Standard combat action.';
  }
  return card.effects
    .map((effect) => {
      const amount = 'amount' in effect && effect.amount !== undefined ? ` ${effect.amount}` : '';
      return `${effect.kind}${amount}`;
    })
    .join(', ');
}

export function CardBack({ className = '' }: { className?: string }) {
  return (
    <div
      className={`aspect-[5/7] rounded-lg border-2 border-zinc-700 bg-gradient-to-br from-zinc-900 via-zinc-950 to-slate-950 shadow-lg ${className}`}
      aria-hidden="true"
    >
      <div className="m-1 flex h-[calc(100%-0.5rem)] items-center justify-center rounded border border-zinc-600/30 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.08),transparent_62%)]">
        <Swords className="h-5 w-5 text-zinc-400/80" />
      </div>
    </div>
  );
}

export default function CardView({
  card,
  index,
  playable = false,
  disabled = false,
  size = 'md',
  delayRemaining,
  onPlay,
  onClick,
}: CardViewProps) {
  const rarityTheme = RARITY_THEMES[card.rarity] ?? RARITY_THEMES.Unknown;
  const elementTheme = ELEMENT_THEMES[card.element] ?? ELEMENT_THEMES.Unknown;
  const ElementIcon = elementTheme.icon;
  const canPlay = playable && !disabled;
  const draggedRef = useRef(false);
  const [artworkFailed, setArtworkFailed] = useState(false);

  useEffect(() => {
    setArtworkFailed(false);
  }, [card.image_url, card.id]);

  const showArtwork = card.image_url !== undefined && card.image_url.length > 0 && !artworkFailed;

  const activate = () => {
    if (!canPlay) return;
    onPlay?.(card, index);
    onClick?.();
  };

  const borderWidth = RARITY_BORDER_WIDTH[card.rarity] ?? 'border-2';

  return (
    <motion.button
      type="button"
      disabled={!canPlay}
      drag={canPlay ? 'y' : false}
      dragConstraints={{ top: 0, bottom: 0 }}
      dragElastic={0.35}
      dragSnapToOrigin
      onDragEnd={(_, info) => {
        if (info.offset.y < -48) {
          // Mark the drag as consumed so the trailing click event cannot
          // play a second card from the re-rendered hand.
          draggedRef.current = true;
          activate();
          window.setTimeout(() => {
            draggedRef.current = false;
          }, 120);
        }
      }}
      onClick={() => {
        if (draggedRef.current) return;
        activate();
      }}
      whileHover={canPlay ? { y: -10, scale: 1.03 } : undefined}
      whileTap={canPlay ? { scale: 0.97 } : undefined}
      className={`relative flex aspect-[5/7] flex-col overflow-hidden rounded-lg ${borderWidth} ${rarityTheme.border} ${rarityTheme.bg} ${SIZE_CLASS[size]} text-left shadow-2xl backdrop-blur ${
        canPlay
          ? `cursor-grab ${rarityTheme.glow} ring-1 ring-white/20 hover:border-white/40`
          : 'cursor-default opacity-90'
      }`}
    >
      {/* Cost badge - top left */}
      <div className="absolute left-0 top-0 z-10 rounded-br bg-gradient-to-br from-amber-500 to-amber-700 px-1.5 py-0.5 text-[9px] font-black text-white shadow-md">
        {card.cost}
      </div>

      {/* Element icon - top right */}
      <div className="absolute right-0.5 top-0.5 z-10 rounded-full bg-black/50 p-0.5">
        <ElementIcon className="h-2.5 w-2.5 text-white/80" />
      </div>

      {/* Artwork area - takes most of the card */}
      <div className="relative flex h-20 w-full items-center justify-center overflow-hidden bg-gradient-to-b from-zinc-800/50 to-zinc-900/80">
        {showArtwork ? (
          <img
            src={card.image_url}
            alt=""
            className="h-full w-full object-cover"
            onError={() => setArtworkFailed(true)}
          />
        ) : (
          <ElementIcon className="h-10 w-10 text-zinc-500/50" />
        )}
        {delayRemaining !== undefined && delayRemaining > 0 ? (
          <span className="absolute bottom-1 left-1 rounded-full bg-black/80 px-2 py-0.5 text-[9px] font-black uppercase tracking-wide text-amber-300 shadow">
            {delayRemaining}
          </span>
        ) : null}
      </div>

      {/* Card title */}
      <div className="flex w-full items-center justify-between border-t border-white/10 bg-zinc-950/80 px-1.5 py-0.5">
        <span className="truncate font-black text-[10px] text-zinc-100">{card.name}</span>
        <span className="text-[8px] font-semibold uppercase text-zinc-400">{card.rarity}</span>
      </div>

      {/* Card text */}
      <div className="flex-1 bg-zinc-900/60 px-1.5 py-1">
        <p className="line-clamp-2 text-[8px] leading-tight text-zinc-300">
          {effectSummary(card)}
        </p>
        {(card.tags?.length ?? 0) > 0 && (
          <p className="mt-0.5 truncate text-[7px] font-semibold uppercase tracking-wide text-amber-300/80">
            {card.tags!.slice(0, 3).join(' · ')}
            {(card.tags!.length ?? 0) > 3 ? '…' : ''}
          </p>
        )}
      </div>

      {/* Attack/Defense badges - bottom */}
      <div className="flex items-center justify-between border-t border-white/10 bg-zinc-950/90 px-1.5 py-0.5">
        <span className="inline-flex items-center gap-0.5 rounded bg-red-900/60 px-1 py-0.5 text-[9px] font-black text-red-200">
          <Swords className="h-2 w-2" />
          {card.attack}
        </span>
        <span className="inline-flex items-center gap-0.5 rounded bg-blue-900/60 px-1 py-0.5 text-[9px] font-black text-blue-200">
          <Shield className="h-2 w-2" />
          {card.defense}
        </span>
      </div>
    </motion.button>
  );
}
