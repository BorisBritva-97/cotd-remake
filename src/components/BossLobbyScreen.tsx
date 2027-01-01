import { useMemo, useState } from 'react';
import {
  Bot,
  Play,
  Skull,
  Swords,
  User,
} from 'lucide-react';

import {
  BOSS_DIFFICULTIES,
  DIFFICULTY_INFO,
  bosses,
  getCardById,
  type BossDefinition,
  type BossDifficulty,
} from '../engine/bossData.js';
import { buildDeck } from '../hooks/useBattle.js';
import { cardsFromIds, loadSavedDecks, type SavedDeck } from '../lib/decks.js';
import type { Card } from '../engine/types.js';

export interface BossLobbyScreenProps {
  onStart: (
    heroDecks: Card[][],
    heroClassIds: (string | undefined)[],
    boss: BossDefinition,
    difficulty: BossDifficulty,
  ) => void;
  onExit: () => void;
}

const COLOR_STYLES: Record<string, string> = {
  amber: 'border-amber-500/60 hover:border-amber-400',
  sky: 'border-sky-500/60 hover:border-sky-400',
  purple: 'border-purple-500/60 hover:border-purple-400',
  emerald: 'border-emerald-500/60 hover:border-emerald-400',
};

function BossCard({
  boss,
  selected,
  onSelect,
}: {
  boss: BossDefinition;
  selected: boolean;
  onSelect: () => void;
}) {
  const awakenAttack = getCardById(boss.awakeningAttackCardId);
  const awakenDefense = getCardById(boss.awakeningDefenseCardId);
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex flex-col gap-1.5 rounded-lg border-2 bg-zinc-900/90 p-3 text-left transition ${
        COLOR_STYLES[boss.color] ?? 'border-zinc-600'
      } ${selected ? 'ring-2 ring-white/60' : 'opacity-80 hover:opacity-100'}`}
    >
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-sm font-black text-zinc-100">
          <Skull className="h-4 w-4 text-red-400" />
          {boss.name}
        </span>
        {selected ? (
          <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-black text-white">
            SELECTED
          </span>
        ) : null}
      </div>
      <span className="text-[10px] font-bold uppercase tracking-wide text-zinc-400">
        {boss.title}
      </span>
      <p className="line-clamp-2 text-[10px] leading-snug text-zinc-400">
        {boss.description}
      </p>
      <div className="mt-1 flex flex-wrap gap-1">
        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[9px] font-bold text-zinc-300">
          {boss.deck.size} cards
        </span>
        <span className="rounded bg-red-900/40 px-1.5 py-0.5 text-[9px] font-bold text-red-300">
          Awakens every {boss.awakeningEvery} turns
        </span>
        {awakenAttack !== undefined ? (
          <span className="rounded bg-red-900/40 px-1.5 py-0.5 text-[9px] font-bold text-red-300">
            ATK: {awakenAttack.name}
          </span>
        ) : null}
        {awakenDefense !== undefined ? (
          <span className="rounded bg-blue-900/40 px-1.5 py-0.5 text-[9px] font-bold text-blue-300">
            DEF: {awakenDefense.name}
          </span>
        ) : null}
      </div>
    </button>
  );
}

export default function BossLobbyScreen({
  onStart,
  onExit,
}: BossLobbyScreenProps) {
  const [savedDecks] = useState<SavedDeck[]>(() => loadSavedDecks());
  const [deckChoice, setDeckChoice] = useState<string>('random');
  const [bossId, setBossId] = useState<string>(bosses[0]?.id ?? '');
  const [difficulty, setDifficulty] = useState<BossDifficulty>('normal');

  const boss = useMemo(
    () => bosses.find((entry) => entry.id === bossId) ?? bosses[0],
    [bossId],
  );

  const handleStart = () => {
    if (boss === undefined) return;
    const chosenDeck =
      deckChoice === 'random'
        ? undefined
        : savedDecks.find((d) => d.id === deckChoice);
    const playerDeck =
      chosenDeck === undefined
        ? buildDeck(30)
        : cardsFromIds(chosenDeck.cardIds);
    if (playerDeck.length === 0) return;
    const heroDecks: Card[][] = [
      playerDeck,
      buildDeck(30),
      buildDeck(30),
      buildDeck(30),
    ];
    const heroClassIds: (string | undefined)[] = [
      chosenDeck?.classId,
      undefined,
      undefined,
      undefined,
    ];
    onStart(heroDecks, heroClassIds, boss, difficulty);
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="flex items-center justify-between border-b border-zinc-700 bg-zinc-900/95 px-4 py-2">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded bg-red-950 border border-red-800">
            <Skull className="h-4 w-4 text-red-400" />
          </div>
          <div>
            <h1 className="text-sm font-black">Boss Raid Lobby</h1>
            <p className="text-[10px] text-zinc-500">
              4 heroes vs 1 boss — you + 3 bot allies
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onExit}
          className="rounded border border-zinc-600 bg-zinc-800 px-3 py-1 text-xs font-bold text-zinc-300 hover:bg-zinc-700"
        >
          Back to Decks
        </button>
      </header>

      <div className="mx-auto flex max-w-5xl flex-col gap-4 p-4">
        {/* Hero slots */}
        <section>
          <h2 className="mb-2 text-xs font-black uppercase tracking-wide text-zinc-400">
            Hero Party
          </h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {/* Player slot */}
            <div className="flex flex-col gap-1 rounded-lg border-2 border-amber-500/60 bg-zinc-900/90 p-2">
              <span className="flex items-center gap-1 text-[11px] font-black text-amber-300">
                <User className="h-3 w-3" /> You
              </span>
              <select
                value={deckChoice}
                onChange={(event) => setDeckChoice(event.target.value)}
                className="rounded border border-zinc-600 bg-zinc-800 px-1.5 py-1 text-[10px] font-bold text-zinc-200 outline-none"
              >
                <option value="random">Random deck</option>
                {savedDecks.map((deck) => (
                  <option key={deck.id} value={deck.id}>
                    {deck.name} ({deck.cardIds.length})
                  </option>
                ))}
              </select>
            </div>
            {/* Bot slots */}
            {[1, 2, 3].map((index) => (
              <div
                key={index}
                className="flex flex-col gap-1 rounded-lg border border-zinc-700 bg-zinc-900/70 p-2"
              >
                <span className="flex items-center gap-1 text-[11px] font-black text-zinc-300">
                  <Bot className="h-3 w-3 text-sky-400" /> Bot {index}
                </span>
                <span className="rounded bg-zinc-800 px-1.5 py-1 text-[9px] font-bold text-zinc-500">
                  Random deck
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Boss select */}
        <section>
          <h2 className="mb-2 text-xs font-black uppercase tracking-wide text-zinc-400">
            Choose Your Boss
          </h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {bosses.map((entry) => (
              <BossCard
                key={entry.id}
                boss={entry}
                selected={entry.id === boss?.id}
                onSelect={() => setBossId(entry.id)}
              />
            ))}
          </div>
        </section>

        {/* Difficulty */}
        <section>
          <h2 className="mb-2 text-xs font-black uppercase tracking-wide text-zinc-400">
            Difficulty
          </h2>
          <div className="flex gap-2">
            {BOSS_DIFFICULTIES.map((entry) => {
              const info = DIFFICULTY_INFO[entry];
              const active = difficulty === entry;
              return (
                <button
                  key={entry}
                  type="button"
                  onClick={() => setDifficulty(entry)}
                  className={`flex-1 rounded-lg border-2 px-3 py-2 text-left transition ${
                    active
                      ? entry === 'nightmare'
                        ? 'border-red-500 bg-red-950/50'
                        : entry === 'hard'
                          ? 'border-orange-500 bg-orange-950/40'
                          : 'border-emerald-500 bg-emerald-950/40'
                      : 'border-zinc-700 bg-zinc-900/70 hover:border-zinc-500'
                  }`}
                >
                  <span className="block text-xs font-black text-zinc-100">
                    {info.label}
                  </span>
                  <span className="block text-[9px] text-zinc-500">
                    {boss !== undefined
                      ? `${boss.deck.size + info.deckBonus} cards · +${info.attackBonus}/+${info.defenseBonus} boss stats`
                      : ''}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Start */}
        <button
          type="button"
          onClick={handleStart}
          className="mx-auto flex items-center gap-2 rounded-lg border-2 border-red-600 bg-red-950/60 px-8 py-3 text-sm font-black text-red-200 transition hover:bg-red-900/60"
        >
          <Play className="h-4 w-4" />
          Enter the Arena
          <Swords className="h-4 w-4" />
        </button>

        {/* How it works */}
        <section className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 text-[10px] leading-relaxed text-zinc-500">
          <p className="mb-1 font-black text-zinc-400">How boss mode works</p>
          <ul className="list-disc pl-4">
            <li>
              All 4 heroes play cards simultaneously each turn; roles
              alternate between heroes attacking and the boss attacking.
            </li>
            <li>
              On hero-attack turns each hero hits the boss's single card
              separately — the boss can take up to 4 hits per turn.
            </li>
            <li>
              Every {boss?.awakeningEvery ?? 5}th turn the boss{' '}
              <span className="font-bold text-purple-300">AWAKENS</span>:
              it reveals a huge exclusive card, all heroes' stats + cards are
              summed and clashed against it, and any damage that gets
              through hits <em>every</em> hero.
            </li>
            <li>
              Deplete the boss's deck to win. If all 4 heroes fall, the boss
              wins.
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}
