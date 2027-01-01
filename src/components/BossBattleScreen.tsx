import { useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Bot,
  Crown,
  Play,
  Shield,
  Skull,
  Sparkles,
  Swords,
  User,
} from 'lucide-react';

import CardView from './CardView.js';
import type { BossPopup, UseBossBattleResult } from '../hooks/useBossBattle.js';
import { talismanBuffs } from '../engine/BossEngine.js';
import type { BossDifficulty } from '../engine/bossData.js';
import type { BossGameState } from '../engine/BossEngine.js';
import type { PlayerState, StatName } from '../engine/types.js';

export interface BossBattleScreenProps {
  battle: UseBossBattleResult;
  difficulty?: BossDifficulty;
  onExit: () => void;
}

const STAT_LABELS: Record<StatName, string> = {
  strength: 'STR',
  agility: 'AGI',
  intelligence: 'INT',
  resistance: 'RES',
};

function remaining(player: PlayerState): number {
  return player.deck.drawPile.length + player.deck.hand.length;
}

function statTotal(player: PlayerState): Record<StatName, number> {
  const totals: Record<StatName, number> = {
    strength: player.stats.strength,
    agility: player.stats.agility,
    intelligence: player.stats.intelligence,
    resistance: player.stats.resistance,
  };
  for (const buff of player.buffs.concat(talismanBuffs(player))) {
    totals[buff.stat] += buff.amount;
  }
  return totals;
}

function StatLine({ player }: { player: PlayerState }) {
  const totals = statTotal(player);
  return (
    <div className="flex gap-1">
      {(Object.keys(STAT_LABELS) as StatName[]).map((stat) => (
        <span
          key={stat}
          className={`rounded px-1 py-0.5 text-[8px] font-black ${
            totals[stat] > player.stats[stat]
              ? 'bg-amber-500/20 text-amber-300'
              : 'bg-zinc-800 text-zinc-400'
          }`}
          title={`${stat}: ${totals[stat]}`}
        >
          {STAT_LABELS[stat]} {totals[stat]}
        </span>
      ))}
    </div>
  );
}

function PopupLayer({ popups }: { popups: BossPopup[] }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-30">
      {popups.map((popup, index) => (
        <motion.div
          key={popup.id}
          initial={{ opacity: 0, y: 10, scale: 0.8 }}
          animate={{ opacity: 1, y: -18, scale: 1.05 }}
          transition={{ duration: 0.35, delay: index * 0.4 }}
          className={`absolute left-1/2 flex -translate-x-1/2 flex-col items-center ${
            popup.kind === 'heal' ? 'text-emerald-300' : 'text-red-300'
          }`}
          style={{ top: `${6 + (index % 4) * 24}px` }}
        >
          <span className="text-lg font-black drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
            {popup.kind === 'heal' ? '+' : '-'}
            {popup.amount}
          </span>
          <span className="max-w-[90px] truncate text-[8px] font-bold text-zinc-300 drop-shadow">
            {popup.source}
          </span>
        </motion.div>
      ))}
    </div>
  );
}

function RoleBadge({ role }: { role: 'attack' | 'defense' | 'none' }) {
  if (role === 'attack') {
    return (
      <span className="flex items-center gap-0.5 rounded bg-red-600/80 px-1 py-0.5 text-[8px] font-black text-white">
        <Swords className="h-2 w-2" /> ATK
      </span>
    );
  }
  if (role === 'defense') {
    return (
      <span className="flex items-center gap-0.5 rounded bg-blue-600/80 px-1 py-0.5 text-[8px] font-black text-white">
        <Shield className="h-2 w-2" /> DEF
      </span>
    );
  }
  return null;
}

function ActiveSlot({
  player,
  shaking = false,
  shakeKey = 0,
}: {
  player: PlayerState;
  shaking?: boolean;
  shakeKey?: number;
}) {
  const active = player.activeCard;
  return (
    <div className="flex flex-col items-center gap-0.5">
      {active === null ? (
        <div className="flex aspect-[5/7] w-16 items-center justify-center rounded border border-dashed border-zinc-700 text-[8px] text-zinc-600">
          empty
        </div>
      ) : (
        <div className="w-16">
          <motion.div
            key={shakeKey}
            animate={
              shaking
                ? {
                    x: [0, -6, 6, -5, 5, -3, 3, 0],
                    rotate: [0, -3, 3, -2, 2, -1, 1, 0],
                  }
                : { x: 0, rotate: 0 }
            }
            transition={{ duration: 0.45 }}
          >
            <CardView card={active.card} size="sm" delayRemaining={active.delayRemaining} />
          </motion.div>
        </div>
      )}
    </div>
  );
}

function HeroPanel({
  player,
  index,
  heroesAttack,
  isAwakening,
  isActiveClash,
  popups,
  onPlayCard,
}: {
  player: PlayerState;
  index: number;
  heroesAttack: boolean;
  isAwakening: boolean;
  isActiveClash: boolean;
  popups: BossPopup[];
  onPlayCard: (handIndex: number) => void;
}) {
  const isBot = index > 0;
  const alive = remaining(player) > 0;
  const role: 'attack' | 'defense' | 'none' = isAwakening
    ? 'none'
    : heroesAttack
      ? 'attack'
      : 'defense';

  return (
    <div
      className={`relative flex flex-col gap-1 rounded-lg border-2 p-1.5 transition ${
        !alive
          ? 'border-red-900/60 bg-red-950/30 opacity-60'
          : isActiveClash
            ? 'border-amber-400 bg-amber-950/20 ring-2 ring-amber-400/60'
            : 'border-zinc-700 bg-zinc-900/80'
      }`}
    >
      <PopupLayer popups={popups} />
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1 text-[10px] font-black text-zinc-200">
          {isBot ? (
            <Bot className="h-3 w-3 text-sky-400" />
          ) : (
            <User className="h-3 w-3 text-amber-400" />
          )}
          {player.displayName}
          <RoleBadge role={role} />
        </span>
        <span className="text-[9px] font-black text-zinc-400">
          {remaining(player)}
        </span>
      </div>
      <StatLine player={player} />
      <div className="flex justify-center">
        <ActiveSlot player={player} shaking={isActiveClash} shakeKey={index} />
      </div>

      <div className="flex gap-1 overflow-x-auto pb-1">
        {player.deck.hand.map((card, handIndex) => (
          <div key={card.id} className="relative shrink-0">
            {isBot ? (
              <div className="flex aspect-[5/7] w-9 items-center justify-center rounded border border-zinc-700 bg-zinc-800/80">
                <Swords className="h-3 w-3 text-zinc-500" />
              </div>
            ) : (
              <CardView
                card={card}
                size="sm"
                playable={alive}
                onPlay={(_c, idx) => onPlayCard(idx ?? handIndex)}
              />
            )}
          </div>
        ))}
        {player.deck.hand.length === 0 ? (
          <span className="py-2 text-[9px] text-zinc-600">no cards</span>
        ) : null}
      </div>
    </div>
  );
}

function BossPanel({
  state,
  isActiveClash,
  shaking,
  shakeKey,
  popups,
}: {
  state: BossGameState;
  isActiveClash: boolean;
  shaking: boolean;
  shakeKey: number;
  popups: BossPopup[];
}) {
  const boss = state.boss;
  const heroesAttack = state.attackingSide === 'heroes';
  const bossRole: 'attack' | 'defense' | 'none' = state.isAwakeningTurn
    ? 'none'
    : heroesAttack
      ? 'defense'
      : 'attack';
  const lastAwakening = [...state.combatLog]
    .reverse()
    .find((entry) => entry.message.includes('AWAKENS'));

  return (
    <div
      className={`relative flex items-center gap-3 rounded-lg border-2 p-2 transition ${
        state.isAwakeningTurn
          ? 'border-purple-500/70 bg-purple-950/30'
          : isActiveClash
            ? 'border-amber-400 ring-2 ring-amber-400/60'
            : 'border-red-800/70 bg-red-950/20'
      }`}
    >
      <PopupLayer popups={popups} />
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-red-900/40">
        <Skull className="h-6 w-6 text-red-300" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-black text-red-200">
            {state.bossDef.name}
          </span>
          <RoleBadge role={bossRole} />
          {state.isAwakeningTurn ? (
            <span className="animate-pulse rounded bg-purple-600 px-1.5 py-0.5 text-[9px] font-black text-white">
              AWAKENING
              {boss.activeCard?.card.awakeningRole === 'attack'
                ? ' · ATK'
                : boss.activeCard?.card.awakeningRole === 'defense'
                  ? ' · DEF'
                  : ''}
            </span>
          ) : null}
        </div>
        <div className="mt-0.5 flex items-center gap-2">
          <StatLine player={boss} />
          <span className="text-[9px] font-bold text-zinc-500">
            deck {remaining(boss)} · hand {boss.deck.hand.length}
          </span>
        </div>
        {lastAwakening !== undefined ? (
          <p className="mt-0.5 truncate text-[9px] font-bold text-purple-300">
            Last awakening: {lastAwakening.source ?? lastAwakening.message}
          </p>
        ) : null}
      </div>
      <ActiveSlot player={boss} shaking={shaking} shakeKey={shakeKey} />
    </div>
  );
}

const CLASH_STEP_MS = 2400;

export default function BossBattleScreen({ battle, difficulty = 'normal', onExit }: BossBattleScreenProps) {
  const {
    state,
    isEnded,
    result,
    clashStage,
    activeClashIndex,
    popups,
    playCard,
    commitClash,
    resolveNextClash,
  } = battle;
  const heroesAttack = state.attackingSide === 'heroes';

  // Drive the staged resolution: after cards are shown, resolve one
  // clash every CLASH_STEP_MS until the turn finishes.
  useEffect(() => {
    if (clashStage === 'idle') return;
    const timer = window.setTimeout(resolveNextClash, CLASH_STEP_MS);
    return () => window.clearTimeout(timer);
  }, [clashStage, state, resolveNextClash]);

  const busy = clashStage !== 'idle';

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="flex items-center justify-between border-b border-zinc-700 bg-zinc-900/95 px-4 py-1.5">
        <div className="flex items-center gap-3">
          <div className="flex h-7 w-7 items-center justify-center rounded bg-red-950 border border-red-800">
            <Skull className="h-3.5 w-3.5 text-red-400" />
          </div>
          <div>
            <h1 className="flex items-center gap-1.5 text-xs font-black">
              {state.bossDef.name}
              {difficulty !== 'normal' ? (
                <span
                  className={`rounded px-1 py-0.5 text-[8px] font-black uppercase ${
                    difficulty === 'nightmare'
                      ? 'bg-red-700 text-red-100'
                      : 'bg-orange-600 text-orange-100'
                  }`}
                >
                  {difficulty}
                </span>
              ) : null}
            </h1>
            <p className="text-[9px] text-zinc-500">
              Turn {state.turnNumber} ·{' '}
              {state.isAwakeningTurn
                ? 'AWAKENING TURN'
                : heroesAttack
                  ? 'Heroes attacking'
                  : 'Boss attacking'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] font-black text-amber-300">
            {state.heroes.filter((h) => remaining(h) > 0).length}/4 heroes
          </span>
          <button
            type="button"
            onClick={onExit}
            className="rounded border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[9px] font-bold text-zinc-300 hover:bg-zinc-700"
          >
            Lobby
          </button>
        </div>
      </header>

      <div className="mx-auto flex max-w-6xl flex-col gap-2 p-3">
        <BossPanel
          state={state}
          isActiveClash={activeClashIndex === -2}
          shaking={clashStage === 'resolving'}
          shakeKey={activeClashIndex}
          popups={popups.filter((popup) => popup.targetId === state.boss.id)}
        />

        {/* Who is attacking — big center banner */}
        <div
          className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-1.5 ${
            state.isAwakeningTurn
              ? 'border-purple-500/50 bg-purple-950/40'
              : heroesAttack
                ? 'border-red-500/40 bg-red-950/30'
                : 'border-blue-500/40 bg-blue-950/30'
          }`}
        >
          {state.isAwakeningTurn ? (
            <>
              <Sparkles className="h-4 w-4 text-purple-300" />
              <p className="text-xs font-black text-purple-200">
                AWAKENING — all hero stats + cards are summed against the
                boss's revealed move
              </p>
            </>
          ) : heroesAttack ? (
            <>
              <Swords className="h-4 w-4 text-red-300" />
              <p className="text-xs font-black text-red-200">
                HEROES ATTACK — each hero clashes the boss's card separately
              </p>
            </>
          ) : (
            <>
              <Shield className="h-4 w-4 text-blue-300" />
              <p className="text-xs font-black text-blue-200">
                BOSS ATTACKS — its card strikes each hero in turn
              </p>
            </>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {state.heroes.map((hero, index) => (
            <HeroPanel
              key={hero.id}
              player={hero}
              index={index}
              heroesAttack={heroesAttack}
              isAwakening={state.isAwakeningTurn}
              isActiveClash={activeClashIndex === index || activeClashIndex === -2}
              popups={popups.filter((popup) => popup.targetId === hero.id)}
              onPlayCard={(handIndex) => playCard(index, handIndex)}
            />
          ))}
        </div>

        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={commitClash}
            disabled={isEnded || busy}
            className="flex items-center gap-2 rounded-lg border-2 border-amber-600 bg-amber-900/50 px-6 py-2 text-sm font-black text-amber-200 transition hover:bg-amber-900/70 disabled:opacity-40"
          >
            <Play className="h-4 w-4" />
            {clashStage === 'shown' || clashStage === 'resolving'
              ? 'Clashing…'
              : `Clash! (Turn ${state.turnNumber})`}
          </button>
          {!busy && !isEnded ? (
            <span className="text-[10px] text-zinc-500">
              Play your card, then Clash — bots commit automatically.
            </span>
          ) : null}
        </div>

        {/* Combat log */}
        <section className="max-h-56 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-900/60 p-2">
          {[...state.combatLog].reverse().map((entry) => (
            <p
              key={entry.id}
              className={`mb-0.5 text-[10px] leading-snug ${
                entry.type === 'depletion'
                  ? 'text-orange-300'
                  : entry.type === 'heal'
                    ? 'text-emerald-300'
                    : entry.type === 'victory'
                      ? 'font-black text-yellow-300'
                      : entry.type === 'battle' || entry.message.includes('AWAKENS')
                        ? 'font-bold text-purple-300'
                        : 'text-zinc-400'
              }`}
            >
              {entry.message}
            </p>
          ))}
        </section>

        {isEnded ? (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70">
            <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-amber-500/50 bg-zinc-900 p-8 text-center">
              {result === 'heroes' ? (
                <Crown className="h-10 w-10 text-amber-400" />
              ) : (
                <Shield className="h-10 w-10 text-red-400" />
              )}
              <h2 className="text-xl font-black">
                {result === 'heroes'
                  ? 'VICTORY!'
                  : result === 'boss'
                    ? 'DEFEAT'
                    : 'DRAW'}
              </h2>
              <p className="text-xs text-zinc-400">
                {result === 'heroes'
                  ? `${state.bossDef.name} has been depleted.`
                  : result === 'boss'
                    ? 'All heroes have fallen.'
                    : 'The battle ended in a stalemate.'}
              </p>
              <button
                type="button"
                onClick={onExit}
                className="rounded border border-zinc-600 bg-zinc-800 px-4 py-1.5 text-xs font-bold text-zinc-200 hover:bg-zinc-700"
              >
                Back to Lobby
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
