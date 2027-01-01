import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Crown,
  Flag,
  Gem,
  Heart,
  Layers,
  Loader2,
  RotateCcw,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Trophy,
  User,
  Wind,
  MessageSquare,
  Users,
  Volume2,
  HelpCircle,
} from 'lucide-react';

import CardView, { CardBack } from './CardView.js';
import type { UseBattleResult } from '../hooks/useBattle.js';
import type {
  ActiveCard,
  Card,
  CardRarity,
  CombatLogType,
  PlayerState,
  StatName,
} from '../engine/types.js';

export interface BattleScreenProps {
  battle: UseBattleResult;
  onExit?: () => void;
}

const LOG_STYLES: Record<CombatLogType, string> = {
  battle: 'border-amber-500/30 bg-amber-900/20 text-amber-100',
  draw: 'border-blue-500/30 bg-blue-900/20 text-blue-100',
  play: 'border-green-500/30 bg-green-900/20 text-green-100',
  talisman: 'border-purple-500/30 bg-purple-900/20 text-purple-100',
  combat: 'border-red-500/30 bg-red-900/20 text-red-100',
  depletion: 'border-orange-500/30 bg-orange-900/20 text-orange-100',
  heal: 'border-emerald-500/30 bg-emerald-900/20 text-emerald-100',
  system: 'border-zinc-500/30 bg-zinc-800/30 text-zinc-200',
  victory: 'border-yellow-500/40 bg-yellow-900/30 text-yellow-100',
};

// Medieval/spiral SVG decorations for the sides
const SpiralDecoration = ({ flip = false }: { flip?: boolean }) => (
  <svg
    className={`absolute top-0 h-full w-full opacity-20 ${flip ? 'scale-x-[-1]' : ''}`}
    viewBox="0 0 100 800"
    preserveAspectRatio="none"
  >
    <defs>
      <linearGradient id="spiralGradient" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#92400e" stopOpacity="0" />
        <stop offset="50%" stopColor="#92400e" stopOpacity="0.6" />
        <stop offset="100%" stopColor="#92400e" stopOpacity="0" />
      </linearGradient>
    </defs>
    {[...Array(8)].map((_, i) => (
      <path
        key={i}
        d={`M${20 + i * 10} 0 Q${15 + i * 10} ${200 + i * 50} ${20 + i * 10} ${400 + i * 50} T${20 + i * 10} ${800}`}
        stroke="url(#spiralGradient)"
        strokeWidth="2"
        fill="none"
        opacity={0.6 - i * 0.05}
      />
    ))}
    {/* Decorative spirals */}
    {[...Array(3)].map((_, i) => (
      <g key={`spiral-${i}`} transform={`translate(${30 + i * 20}, ${200 + i * 150})`}>
        <path
          d="M0 0 Q10 -10 20 0 Q30 10 40 0 Q50 -10 60 0"
          stroke="#92400e"
          strokeWidth="2"
          fill="none"
          opacity="0.5"
        />
        <circle cx="30" cy="0" r="4" fill="#92400e" opacity="0.5" />
      </g>
    ))}
  </svg>
);

const STAT_META: Record<
  StatName,
  { label: string; icon: typeof Swords; color: string }
> = {
  strength: { label: 'Strength', icon: Swords, color: 'text-red-400' },
  agility: { label: 'Agility', icon: Wind, color: 'text-cyan-400' },
  intelligence: { label: 'Intelligence', icon: Sparkles, color: 'text-purple-400' },
  resistance: { label: 'Resistance', icon: Shield, color: 'text-blue-400' },
};

function statTotal(player: PlayerState, stat: StatName): number {
  const talismanBonus = (player.talisman?.effects ?? []).reduce(
    (total, effect) =>
      effect.kind === 'statBuff' && effect.stat === stat
        ? total + effect.amount
        : total,
    0,
  );
  return (
    player.stats[stat] +
    talismanBonus +
    player.buffs.reduce(
      (total, buff) => total + (buff.stat === stat ? buff.amount : 0),
      0,
    )
  );
}

const FLAG_LABELS: Record<string, string> = {
  critical: 'CRIT',
  unpreventable: 'UNSTOPPABLE',
};

function BuffTrack({ player }: { player: PlayerState }) {
  const flagBuffs = player.flagBuffs ?? [];
  if (player.buffs.length === 0 && flagBuffs.length === 0) {
    return <span className="text-[7px] italic text-zinc-600">no buffs</span>;
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      {flagBuffs.map((buff) => (
        <div key={buff.id} className="group relative">
          <div className="flex items-center gap-0.5 rounded border border-red-500/50 bg-red-900/30 px-1 py-0.5">
            <span className="text-[8px] font-black text-red-300">
              {FLAG_LABELS[buff.flag] ?? buff.flag}
            </span>
            {buff.turnsRemaining !== undefined && (
              <span className="rounded-full bg-zinc-950/80 px-1 text-[7px] font-bold text-zinc-300">
                {buff.turnsRemaining}
              </span>
            )}
            {buff.usesLeft !== undefined && (
              <span className="rounded-full bg-zinc-950/80 px-1 text-[7px] font-bold text-zinc-300">
                ×{buff.usesLeft}
              </span>
            )}
          </div>
          <div className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded border border-zinc-600 bg-zinc-950 px-1.5 py-0.5 text-[8px] font-bold text-zinc-200 shadow-xl group-hover:block">
            {buff.flag} — {buff.source}
          </div>
        </div>
      ))}
      {player.buffs.map((buff) => {
        const meta = STAT_META[buff.stat];
        const Icon = meta.icon;
        return (
          <div key={buff.id} className="group relative">
            <div className="flex items-center gap-0.5 rounded border border-amber-500/40 bg-amber-900/30 px-1 py-0.5">
              <Icon className={`h-2.5 w-2.5 ${meta.color}`} />
              <span className="text-[8px] font-black text-amber-200">
                +{buff.amount}
              </span>
              <span className="rounded-full bg-zinc-950/80 px-1 text-[7px] font-bold text-zinc-300">
                {buff.turnsRemaining}
              </span>
            </div>
            <div className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded border border-zinc-600 bg-zinc-950 px-1.5 py-0.5 text-[8px] font-bold text-zinc-200 shadow-xl group-hover:block">
              +{buff.amount} {meta.label} — {buff.source}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CharacterFrame({
  player,
  isEnemy = false,
}: {
  player: PlayerState;
  isEnemy?: boolean;
}) {
  return (
    <div className="relative flex flex-col items-center gap-1">
      {/* Character frame */}
      <div className={`relative flex h-14 w-14 items-center justify-center rounded-full border-2 ${
        isEnemy ? 'border-red-700 bg-red-950' : 'border-green-700 bg-green-950'
      } shadow-lg`}>
        <User className={`h-7 w-7 ${isEnemy ? 'text-red-400' : 'text-green-400'}`} />
        {/* Talisman indicator */}
        {player.talisman !== null && (
          <div className="absolute -top-1 -right-1 rounded-full bg-purple-700 p-0.5">
            <Gem className="h-2.5 w-2.5 text-purple-200" />
          </div>
        )}
        {/* Damage counters */}
        {player.damageCounters > 0 && (
          <div className="absolute -bottom-1 -right-1 rounded-full bg-orange-700 px-1 py-0.5 text-[8px] font-black text-white">
            {player.damageCounters}
          </div>
        )}
        {/* Shield absorb pool */}
        {(player.shield ?? 0) > 0 && (
          <div className="absolute -top-1 -left-1 flex items-center gap-0.5 rounded-full bg-sky-700 px-1 py-0.5 text-[8px] font-black text-white">
            <Shield className="h-2 w-2" />
            {player.shield}
          </div>
        )}
      </div>
      <div className="text-center">
        <p className="text-[9px] font-black text-zinc-200">{player.displayName}</p>
        <p className="text-[7px] text-zinc-500">{isEnemy ? 'Enemy' : 'You'}</p>
        <div className="mt-0.5 flex items-center justify-center gap-1.5">
          {(Object.keys(STAT_META) as StatName[]).map((stat) => {
            const meta = STAT_META[stat];
            const Icon = meta.icon;
            const total = statTotal(player, stat);
            const buffed = player.buffs.some((buff) => buff.stat === stat);
            return (
              <span
                key={stat}
                title={`${meta.label}: ${total}`}
                className={`flex items-center gap-0.5 text-[7px] font-black ${buffed ? 'text-amber-300' : 'text-zinc-500'}`}
              >
                <Icon className={`h-2 w-2 ${meta.color}`} />
                {total}
              </span>
            );
          })}
        </div>
        {/* Typed counters (Magic, Shard, ...) */}
        {player.counters !== undefined &&
          Object.entries(player.counters).some(([, value]) => value > 0) && (
            <div className="mt-0.5 flex flex-wrap items-center justify-center gap-1">
              {Object.entries(player.counters)
                .filter(([, value]) => value > 0)
                .map(([type, value]) => (
                  <span
                    key={type}
                    className="rounded-full border border-violet-500/50 bg-violet-900/40 px-1 text-[7px] font-black text-violet-200"
                  >
                    {value} {type}
                  </span>
                ))}
            </div>
          )}
        {/* Negation windows readied by the opponent */}
        {(player.negateBuffs?.length ?? 0) > 0 && (
          <p className="mt-0.5 text-[7px] font-black text-fuchsia-300">
            Negate ready ×{player.negateBuffs!.length}
          </p>
        )}
      </div>
    </div>
  );
}

const PILE_RARITY_BORDER: Record<CardRarity, string> = {
  Common: 'border-zinc-600',
  Uncommon: 'border-green-600',
  Rare: 'border-blue-600',
  Epic: 'border-purple-600',
  Legendary: 'border-amber-500',
  Mythic: 'border-red-500',
  Unknown: 'border-zinc-600',
};

function PileCard({ card }: { card: Card }) {
  return (
    <div
      className={`flex aspect-[5/7] w-7 flex-col overflow-hidden rounded border ${PILE_RARITY_BORDER[card.rarity] ?? 'border-zinc-600'} bg-zinc-900 shadow`}
    >
      <div className="truncate bg-zinc-950/80 px-0.5 text-[5px] font-bold leading-[7px] text-zinc-200">
        {card.name}
      </div>
      <div className="mt-auto flex items-center justify-between bg-zinc-950/80 px-0.5 pb-px text-[6px] font-black leading-[7px]">
        <span className="text-red-300">{card.attack}</span>
        <span className="text-blue-300">{card.defense}</span>
      </div>
    </div>
  );
}

const SLIVER_OFFSET = 3;
const CARD_HEIGHT = 40;

function CardStackPile({
  label,
  cards,
  faceDown = false,
  labelSide = 'right',
}: {
  label: string;
  cards: Card[];
  faceDown?: boolean;
  labelSide?: 'left' | 'right';
}) {
  const count = cards.length;
  const topCard = cards[count - 1];
  // Older cards peek out above the top card; more cards = taller stack.
  const sliverCount =
    count <= 1 ? 0 : Math.min(3, count - 1, Math.ceil(count / 6));
  const stackHeight = CARD_HEIGHT + sliverCount * SLIVER_OFFSET;
  const scale = 0.88 + Math.min(count, 20) * 0.006;

  const labelEl = (
    <p
      className={`w-12 text-center text-[6px] font-bold uppercase leading-tight tracking-wide text-zinc-500 ${
        labelSide === 'right' ? 'ml-4' : ''
      }`}
    >
      {label}
    </p>
  );

  return (
    <div className="flex items-center gap-2">
      {labelSide === 'left' ? labelEl : null}
      <motion.div
        className="relative transition-[height] duration-300"
        style={{ height: stackHeight }}
        animate={{ scale }}
        transition={{ type: 'spring', stiffness: 200, damping: 20 }}
      >
        {Array.from({ length: sliverCount }).map((_, i) => {
          const sliverCard = cards[count - 2 - i];
          return (
            <div
              key={`sliver-${count - 2 - i}-${sliverCard?.id ?? i}`}
              className="absolute left-0"
              style={{ bottom: (i + 1) * SLIVER_OFFSET, zIndex: sliverCount - i }}
            >
              {faceDown || sliverCard === undefined ? (
                <CardBack className="w-7 opacity-80" />
              ) : (
                <PileCard card={sliverCard} />
              )}
            </div>
          );
        })}

        <div className="absolute bottom-0 left-0 z-10">
          {count === 0 ? (
            <div className="flex h-10 w-7 items-center justify-center rounded border border-dashed border-zinc-700 text-[8px] font-black text-zinc-600">
              0
            </div>
          ) : (
            <motion.div
              key={faceDown ? `back-${count}` : topCard?.id}
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 260, damping: 20 }}
            >
              {faceDown ? (
                <CardBack className="w-7 shadow-md" />
              ) : topCard !== undefined ? (
                <PileCard card={topCard} />
              ) : null}
            </motion.div>
          )}
        </div>

        <div className="absolute -right-1.5 -top-1.5 z-20 rounded-full border border-zinc-600 bg-zinc-950 px-1 text-[7px] font-black text-zinc-200">
          {count}
        </div>
      </motion.div>
      {labelSide === 'right' ? labelEl : null}
    </div>
  );
}

function ActiveSlot({
  title,
  activeCard,
  role,
}: {
  title: string;
  activeCard: ActiveCard | null;
  role: 'attacker' | 'defender' | null;
}) {
  return (
    <div className="flex flex-col items-center gap-1">
      <div
        className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[8px] font-black uppercase tracking-wider ${
          role === 'attacker'
            ? 'border-amber-500/50 bg-amber-900/30 text-amber-200'
            : role === 'defender'
              ? 'border-sky-500/40 bg-sky-900/30 text-sky-200'
              : 'border-zinc-600 bg-zinc-800/50 text-zinc-400'
        }`}
      >
        <Swords className="h-2 w-2" />
        {title}
        {role !== null ? <span>{role === 'attacker' ? '· attacker' : '· defender'}</span> : null}
      </div>

      <AnimatePresence mode="wait">
        {activeCard !== null ? (
          <motion.div
            key={`${activeCard.card.id}-${activeCard.card.name}`}
            initial={{ opacity: 0, y: activeCard.delayRemaining > 0 ? 8 : -8, rotateX: 10 }}
            animate={{ opacity: 1, y: 0, rotateX: 0 }}
            exit={{ opacity: 0, scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 180, damping: 22 }}
          >
            <CardView
              card={activeCard.card}
              size="active"
              delayRemaining={activeCard.delayRemaining}
            />
          </motion.div>
        ) : (
          <motion.div
            key="empty"
            className="flex aspect-[5/7] w-24 items-center justify-center rounded-lg border-2 border-dashed border-zinc-600 bg-zinc-900/50 p-2 text-center sm:w-28"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <div className="flex flex-col items-center gap-1 text-zinc-600">
              <Sparkles className="h-4 w-4" />
              <p className="text-[7px] font-bold leading-snug">Empty</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ClashPreview({
  playerActiveCard,
  opponentActiveCard,
  attackerIsPlayer,
}: {
  playerActiveCard: ActiveCard | null;
  opponentActiveCard: ActiveCard | null;
  attackerIsPlayer: boolean;
}) {
  if (playerActiveCard === null && opponentActiveCard === null) {
    return (
      <p className="text-center text-[8px] font-semibold text-zinc-500">
        Select cards to clash
      </p>
    );
  }

  // Only the designated attacker's attack meets the defender's defense.
  const playerNet =
    attackerIsPlayer && playerActiveCard !== null
      ? Math.max(
          0,
          playerActiveCard.card.attack - (opponentActiveCard?.card.defense ?? 0),
        )
      : 0;
  const opponentNet =
    !attackerIsPlayer && opponentActiveCard !== null
      ? Math.max(
          0,
          opponentActiveCard.card.attack - (playerActiveCard?.card.defense ?? 0),
        )
      : 0;

  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5 text-[8px] font-black">
      <span className="rounded border border-red-500/40 bg-red-900/30 px-1.5 py-0.5 text-red-200">
        {opponentNet}
      </span>
      <span className="text-zinc-600">vs</span>
      <span className="rounded border border-green-500/40 bg-green-900/30 px-1.5 py-0.5 text-green-200">
        {playerNet}
      </span>
    </div>
  );
}

function EnemyHand({ count }: { count: number }) {
  if (count === 0) {
    return (
      <div className="flex h-8 w-10 items-center justify-center rounded border border-dashed border-zinc-600 text-[7px] font-bold text-zinc-600">
        Empty
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center" aria-label={`${count} face-down opponent cards`}>
      <div className="relative">
        <CardBack className="w-8 shadow-md sm:w-10" />
        <div className="absolute -bottom-1 -right-1 rounded-full bg-red-900 border border-red-700 px-1 py-0.5 text-[7px] font-black text-white">
          {count}
        </div>
      </div>
    </div>
  );
}

function PlayerHand({
  hand,
  isPlayerTurn,
  isEnded,
  onPlay,
}: {
  hand: Card[];
  isPlayerTurn: boolean;
  isEnded: boolean;
  onPlay: (card: Card, index?: number) => void;
}) {
  if (hand.length === 0) {
    return (
      <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-zinc-600 text-xs font-bold text-zinc-600">
        Your hand is empty
      </div>
    );
  }

  return (
    <div className="flex items-end justify-center gap-1.5 px-4 py-1">
      <AnimatePresence mode="popLayout">
        {hand.map((card, index) => (
          <motion.div
            key={`${card.id}-${index}`}
            layout
            className="shrink-0"
            initial={{ opacity: 0, y: 12, rotate: -1 }}
            animate={{ opacity: 1, y: 0, rotate: 0 }}
            exit={{ opacity: 0, y: -12, scale: 0.9 }}
          >
            <CardView
              card={card}
              index={index}
              playable={isPlayerTurn}
              disabled={!isPlayerTurn || isEnded}
              onPlay={onPlay}
            />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

function GameOverModal({ battle }: { battle: UseBattleResult }) {
  const [showModal, setShowModal] = useState(false);

  useEffect(() => {
    if (!battle.isEnded) {
      setShowModal(false);
      return undefined;
    }
    const timeoutId = window.setTimeout(() => setShowModal(true), 950);
    return () => window.clearTimeout(timeoutId);
  }, [battle.isEnded]);

  const isVictory = battle.result === 'victory';
  const isDraw = battle.result === 'draw';

  return (
    <AnimatePresence>
      {showModal ? (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          role="dialog"
          aria-modal="true"
          aria-label={isDraw ? 'Battle draw' : isVictory ? 'Victory' : 'Defeat'}
        >
          <motion.div
            className="w-full max-w-md rounded-lg border border-zinc-600 bg-zinc-900 p-6 text-center shadow-2xl"
            initial={{ opacity: 0, y: 24, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 180, damping: 22 }}
          >
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-zinc-800 border border-zinc-600">
              {isDraw ? (
                <Flag className="h-7 w-7 text-zinc-300" />
              ) : isVictory ? (
                <Trophy className="h-7 w-7 text-amber-300" />
              ) : (
                <Skull className="h-7 w-7 text-red-400" />
              )}
            </div>
            <h2 className="text-2xl font-black text-zinc-100">
              {isDraw ? 'Draw' : isVictory ? 'Victory!' : 'Defeat'}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">
              {isDraw
                ? 'Both decks reached zero at the same time. The dragons withdraw, undefeated.'
                : isVictory
                  ? 'The opponent\u2019s deck has been depleted. The arena is yours.'
                  : 'Your deck has been depleted. Regroup and challenge the dragon again.'}
            </p>
            <div className="mt-5 grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded border border-zinc-600 bg-zinc-800 px-2 py-2">
                <div className="font-black text-zinc-100">{battle.playerDeckCount}</div>
                <div className="text-zinc-500">Your cards</div>
              </div>
              <div className="rounded border border-zinc-600 bg-zinc-800 px-2 py-2">
                <div className="font-black text-zinc-100">{battle.opponentDeckCount}</div>
                <div className="text-zinc-500">Enemy cards</div>
              </div>
              <div className="rounded border border-zinc-600 bg-zinc-800 px-2 py-2">
                <div className="font-black text-zinc-100">{battle.turnNumber}</div>
                <div className="text-zinc-500">Turns</div>
              </div>
            </div>
            <button
              type="button"
              onClick={battle.restartBattle}
              className="mt-6 inline-flex items-center gap-2 rounded bg-amber-600 px-5 py-2.5 font-black text-zinc-100 shadow-lg shadow-amber-900/50 transition hover:bg-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-400"
            >
              <RotateCcw className="h-4 w-4" />
              Play Again
            </button>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export default function BattleScreen({ battle, onExit }: BattleScreenProps) {
  const {
    player,
    opponent,
    playerActiveCard,
    opponentActiveCard,
    isPlayerTurn,
    isEnded,
    isBusy,
    isClashing,
    damagePopups,
    playCard,
    endTurn,
    restartBattle,
  } = battle;

  const handlePlayCard = (_card: Card, index?: number) => {
    if (index !== undefined) {
      playCard(index);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-zinc-950 text-zinc-100">
      {/* Medieval spiral decorations on left and right */}
      <div className="pointer-events-none fixed inset-y-0 left-0 z-0 w-24 md:w-32">
        <SpiralDecoration />
      </div>
      <div className="pointer-events-none fixed inset-y-0 right-0 z-0 w-24 md:w-32">
        <SpiralDecoration flip />
      </div>

      {/* Top Navigation Bar */}
      <header className="relative z-10 flex items-center justify-between border-b border-zinc-700 bg-zinc-900/95 px-4 py-1.5">
        <div className="flex items-center gap-3">
          <div className="flex h-7 w-7 items-center justify-center rounded bg-zinc-800 border border-zinc-600">
            <Crown className="h-3.5 w-3.5 text-amber-400" />
          </div>
          <div>
            <h1 className="text-xs font-black text-zinc-100">Clash: Awakening</h1>
            <p className="text-[9px] text-zinc-500">Level 12 Adventurer</p>
          </div>
        </div>

        <nav className="flex items-center gap-1.5">
          {onExit !== undefined ? (
            <button
              type="button"
              onClick={onExit}
              className="rounded border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[9px] font-bold text-zinc-300 hover:bg-zinc-700"
            >
              Decks
            </button>
          ) : null}
          <button className="rounded border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[9px] font-bold text-zinc-300 hover:bg-zinc-700">
            Play
          </button>
          <button className="rounded border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[9px] font-bold text-zinc-300 hover:bg-zinc-700">
            Gifts
          </button>
          <button className="rounded border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[9px] font-bold text-zinc-300 hover:bg-zinc-700">
            Coins
          </button>
          <button className="rounded border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[9px] font-bold text-zinc-300 hover:bg-zinc-700">
            Rules
          </button>
          <button className="rounded border border-amber-600 bg-amber-900/30 px-2 py-0.5 text-[9px] font-bold text-amber-300 hover:bg-amber-900/50">
            Invite
          </button>
          <div className="flex items-center gap-1 ml-2">
            <button className="rounded border border-zinc-600 bg-zinc-800 p-1 text-zinc-400 hover:bg-zinc-700">
              <Volume2 className="h-3 w-3" />
            </button>
            <button className="rounded border border-zinc-600 bg-zinc-800 p-1 text-zinc-400 hover:bg-zinc-700">
              <HelpCircle className="h-3 w-3" />
            </button>
          </div>
        </nav>
      </header>

      <div className="relative z-10 mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-2 px-4 py-2 sm:px-6 md:px-8">
        {/* Main battle area - compact, no scroll needed */}
        <div className="flex flex-1 gap-2">
          <main className="flex flex-1 flex-col gap-2">
          {/* Clash zone with side panels */}
          <section className="relative h-[300px] shrink-0 rounded-lg border border-zinc-700 bg-zinc-900/90 p-2 shadow-xl">
            <div className="pointer-events-none absolute inset-0 opacity-[0.08] [background-image:linear-gradient(rgba(255,255,255,0.3)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.3)_1px,transparent_1px)] [background-size:40px_40px]" />
            {isClashing ? (
              <div className="pointer-events-none absolute inset-0 z-20 animate-pulse bg-red-500/10" />
            ) : null}

            <div className="relative flex h-full items-center justify-center gap-2">
              {/* Player character frame (top left) */}
              <div className="absolute left-4 top-4">
                <CharacterFrame player={player} />
              </div>

              {/* Player piles (below player frame, left side) */}
              <div className="absolute left-2 top-[140px] flex flex-col gap-1">
                <CardStackPile
                  label="Deck"
                  cards={player.deck.drawPile}
                  faceDown
                />
                <CardStackPile
                  label="Discard"
                  cards={player.deck.discardPile}
                />
                <CardStackPile
                  label="Banished"
                  cards={player.deck.banishedPile}
                />
              </div>

              {/* Enemy piles (below enemy frame, right side) */}
              <div className="absolute right-6 top-[140px] flex flex-col gap-1">
                <CardStackPile
                  label="Deck"
                  cards={opponent.deck.drawPile}
                  faceDown
                  labelSide="left"
                />
                <CardStackPile
                  label="Discard"
                  cards={opponent.deck.discardPile}
                  labelSide="left"
                />
                <CardStackPile
                  label="Banished"
                  cards={opponent.deck.banishedPile}
                  labelSide="left"
                />
              </div>

              {/* Enemy character frame (top right) */}
              <div className="absolute right-4 top-4">
                <CharacterFrame player={opponent} isEnemy />
              </div>

              {/* Enemy hand indicator (top center) */}
              <div className="absolute left-1/2 top-4 -translate-x-1/2">
                <EnemyHand count={opponent.deck.hand.length} />
              </div>

              {/* Clash area - centered */}
              <div className="flex items-center gap-4">
                {/* Player active card */}
                <motion.div
                  animate={isClashing ? { x: 22, scale: 1.06 } : { x: 0, scale: 1 }}
                  transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                >
                  <ActiveSlot
                    title="You"
                    activeCard={playerActiveCard}
                    role={battle.currentPlayerId === player.id ? 'attacker' : 'defender'}
                  />
                </motion.div>

                {/* VS indicator */}
                <div className="flex flex-col items-center gap-1">
                  <motion.div
                    animate={
                      isClashing
                        ? { rotate: 180, scale: [1, 1.5, 1], backgroundColor: 'rgba(239,68,68,0.35)' }
                        : { rotate: 0, scale: 1, backgroundColor: 'rgba(9,9,11,1)' }
                    }
                    transition={{ duration: 0.7 }}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-600 bg-zinc-950"
                  >
                    <Swords className="h-3.5 w-3.5 text-zinc-400" />
                  </motion.div>
                  <ClashPreview
                    playerActiveCard={playerActiveCard}
                    opponentActiveCard={opponentActiveCard}
                    attackerIsPlayer={battle.currentPlayerId === player.id}
                  />
                </div>

                {/* Enemy active card */}
                <motion.div
                  animate={isClashing ? { x: -22, scale: 1.06 } : { x: 0, scale: 1 }}
                  transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                >
                  <ActiveSlot
                    title="Enemy"
                    activeCard={opponentActiveCard}
                    role={battle.currentPlayerId === opponent.id ? 'attacker' : 'defender'}
                  />
                </motion.div>
              </div>

              {/* Clash / Pass button - bottom center of clash zone */}
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2">
                <button
                  type="button"
                  onClick={endTurn}
                  disabled={
                    !isPlayerTurn ||
                    isBusy ||
                    isEnded ||
                    (playerActiveCard === null && player.deck.hand.length > 0)
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-4 py-1.5 font-black text-zinc-100 shadow-lg shadow-amber-900/50 transition hover:bg-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-400 disabled:cursor-not-allowed disabled:opacity-40 disabled:saturate-50"
                >
                  {isBusy ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : playerActiveCard !== null ? (
                    <Swords className="h-3 w-3" />
                  ) : (
                    <Flag className="h-3 w-3" />
                  )}
                  {isEnded
                    ? 'End'
                    : isBusy
                      ? '...'
                      : playerActiveCard !== null
                        ? 'Clash!'
                        : player.deck.hand.length > 0
                          ? 'Play a card!'
                          : 'Pass'}
                </button>
              </div>

              <AnimatePresence>
                {damagePopups.map((popup, popupIndex) => {
                  const targetIsOpponent = popup.targetId === opponent.id;
                  return (
                    <motion.div
                      key={popup.id}
                      className="pointer-events-none absolute z-30"
                      style={{
                        left: targetIsOpponent
                          ? `calc(65% + ${(popupIndex % 3) - 1} * 32px)`
                          : `calc(35% + ${(popupIndex % 3) - 1} * 32px)`,
                        top: targetIsOpponent ? '30%' : '60%',
                      }}
                      initial={{ opacity: 0, y: 18, scale: 0.75 }}
                      animate={{ opacity: 1, y: -46, scale: 1.08 }}
                      exit={{ opacity: 0, y: -72, scale: 0.9 }}
                      transition={{ type: 'spring', stiffness: 210, damping: 18 }}
                    >
                      <div
                        className={`flex -translate-x-1/2 items-center gap-1 rounded-full border px-2.5 py-1 text-base font-black shadow-2xl ${
                          popup.kind === 'heal'
                            ? 'border-emerald-400/60 bg-emerald-900/90 text-white'
                            : targetIsOpponent
                              ? 'border-red-400/60 bg-red-900/90 text-white'
                              : 'border-green-400/60 bg-green-900/90 text-white'
                        }`}
                      >
                        {popup.kind === 'heal' ? (
                          <>
                            <Heart className="h-3.5 w-3.5" />+{popup.amount}
                          </>
                        ) : (
                          <>
                            <Layers className="h-3.5 w-3.5" />-{popup.amount}
                          </>
                        )}
                      </div>
                      <p className="mt-1 -translate-x-1/2 whitespace-nowrap text-center text-[9px] font-bold text-zinc-300 [text-shadow:0_1px_8px_black]">
                        {popup.source}
                      </p>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          </section>

          {/* Buff track - player buffs left, enemy buffs right */}
          <section className="flex items-center justify-between rounded-lg border border-zinc-700 bg-zinc-900/60 px-3 py-1">
            <BuffTrack player={player} />
            <span className="mx-2 text-[7px] font-black uppercase tracking-widest text-zinc-600">
              Buffs
            </span>
            <BuffTrack player={opponent} />
          </section>

          {/* Player hand - bottom, no scroll */}
          <section className="rounded-lg border border-zinc-700 bg-zinc-900/80 px-3 py-2 shadow-lg">
            <PlayerHand
              hand={player.deck.hand}
              isPlayerTurn={isPlayerTurn}
              isEnded={isEnded}
              onPlay={handlePlayCard}
            />
          </section>
          </main>

          {/* Right sidebar - compact log */}
          <aside className="hidden lg:flex flex-col rounded-lg border border-zinc-700 bg-zinc-900/90 overflow-hidden h-32 w-64 shrink-0">
          <div className="flex border-b border-zinc-700">
            <button className="flex-1 border-b-2 border-amber-500 bg-zinc-800 px-2 py-1 text-[8px] font-black uppercase tracking-wider text-amber-300">
              Log
            </button>
            <button className="flex-1 border-b-2 border-transparent px-2 py-1 text-[8px] font-black uppercase tracking-wider text-zinc-500 hover:bg-zinc-800">
              Chat
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-1">
            {battle.combatLog.slice(-8).map((entry) => (
              <motion.div
                key={entry.id}
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                className={`mb-0.5 rounded border px-1 py-0.5 text-[7px] leading-relaxed ${LOG_STYLES[entry.type]}`}
              >
                <div className="mb-0.5 flex items-center justify-between gap-2 text-[6px] font-black uppercase tracking-wider opacity-75">
                  <span>{entry.type}</span>
                  <span>T{entry.turn}</span>
                </div>
                {entry.message}
              </motion.div>
            ))}
          </div>
        </aside>
        </div>
      </div>

      {/* Bottom status bar */}
      <footer className="relative z-10 border-t border-zinc-700 bg-zinc-900/95 px-4 py-1">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-full border border-zinc-600 bg-zinc-800">
              <User className="h-3.5 w-3.5 text-zinc-400" />
            </div>
            <div>
              <p className="text-[9px] font-black text-zinc-100">mmoplaymick Level 12</p>
              <div className="flex items-center gap-2">
                <div className="h-1 w-16 rounded-full bg-zinc-800">
                  <div className="h-full w-[22%] rounded-full bg-green-600" />
                </div>
                <span className="text-[7px] text-zinc-500">22/100</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-center">
              <p className="text-[7px] text-zinc-500">XP</p>
              <p className="text-[9px] font-black text-zinc-300">257</p>
            </div>
            <div className="text-center">
              <p className="text-[7px] text-zinc-500">Coins</p>
              <p className="text-[9px] font-black text-amber-400">5556</p>
            </div>
            <button className="rounded border border-amber-600 bg-amber-900/30 px-2 py-0.5 text-[7px] font-bold text-amber-300 hover:bg-amber-900/50">
              +Coins
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button className="rounded border border-zinc-600 bg-zinc-800 p-1 text-zinc-400 hover:bg-zinc-700">
              <MessageSquare className="h-2.5 w-2.5" />
            </button>
            <button className="rounded border border-zinc-600 bg-zinc-800 p-1 text-zinc-400 hover:bg-zinc-700">
              <Users className="h-2.5 w-2.5" />
            </button>
            <button
              onClick={restartBattle}
              className="rounded border border-zinc-600 bg-zinc-800 p-1 text-zinc-400 hover:bg-zinc-700"
            >
              <RotateCcw className="h-2.5 w-2.5" />
            </button>
          </div>
        </div>
      </footer>

      <GameOverModal battle={battle} />
    </div>
  );
}
