import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Hammer,
  Map as MapIcon,
  ShoppingBag,
  Sparkles,
  Swords,
  Users,
  Vault,
} from 'lucide-react';

import { cardPool } from '../engine/cardParser.js';
import { ACHIEVEMENTS, achievementProgress } from '../meta/achievements.js';
import { availableMaps, CAMPAIGN_MAPS, clearNode, getNode, unlockedNodeIds } from '../meta/campaign.js';
import { CRAFT_RECIPES, canCraft, craft } from '../meta/crafting.js';
import { draftPick, startDraft, startRoguelikeRun, advanceRoguelikeStage, loseRoguelikeRun } from '../meta/modes.js';
import { buyPack, CARD_PACKS, distinctCardsOwned } from '../meta/shop.js';
import { capsForLevel, levelProgress, xpForNextLevel } from '../meta/progression.js';
import { awardProgress, loadMetaState, persistMetaState, recordStats } from '../meta/store.js';
import { createLobby, joinLobby, setPlayerReady, startMatch, sortLobbies } from '../meta/arena.js';
import type { MetaState, RoguelikeRun } from '../meta/types.js';
import type { Card } from '../engine/types.js';

type Tab = 'profile' | 'campaign' | 'collection' | 'achievements' | 'shop' | 'craft' | 'modes' | 'arena';

const TABS: { id: Tab; label: string; icon: typeof Swords }[] = [
  { id: 'profile', label: 'Profile', icon: Vault },
  { id: 'campaign', label: 'Campaign', icon: MapIcon },
  { id: 'collection', label: 'Collection', icon: Sparkles },
  { id: 'achievements', label: 'Achievements', icon: Award },
  { id: 'shop', label: 'Shop', icon: ShoppingBag },
  { id: 'craft', label: 'Craft', icon: Hammer },
  { id: 'modes', label: 'Modes', icon: Swords },
  { id: 'arena', label: 'Arena', icon: Users },
];

function cardName(id: string): string {
  return cardPool.find((card) => card.id === id)?.name ?? id;
}

function MiniCard({ card }: { card: Card }) {
  return (
    <div className="flex flex-col overflow-hidden rounded border border-zinc-700 bg-zinc-900">
      <div className="bg-zinc-950 px-1 py-0.5 text-[9px] font-bold text-zinc-200">{card.name}</div>
      <div className="px-1 py-0.5 text-[8px] text-zinc-500">
        {card.type} · {card.attack}/{card.defense} · {card.rarity}
      </div>
    </div>
  );
}

export default function MetaScreen({ onExit }: { onExit: () => void }) {
  const [meta, setMeta] = useState<MetaState>(() => loadMetaState());
  const [tab, setTab] = useState<Tab>('profile');
  const [notice, setNotice] = useState('');

  const update = (updater: (state: MetaState) => MetaState) => {
    const next = updater(meta);
    setMeta(next);
    persistMetaState(next);
  };

  const caps = capsForLevel(meta.profile.level);
  const progress = levelProgress(meta.profile);
  const owned = distinctCardsOwned(meta.collection);

  const unlockedNodes = useMemo(() => unlockedNodeIds(meta.campaign), [meta.campaign]);

  const collectionEntries = useMemo(
    () =>
      Object.entries(meta.collection)
        .filter(([, count]) => count > 0)
        .sort(([a], [b]) => cardName(a).localeCompare(cardName(b))),
    [meta.collection],
  );

  const flash = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 3000);
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="flex items-center justify-between border-b border-zinc-700 bg-zinc-900/95 px-4 py-2">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onExit}
            className="flex items-center gap-1 rounded border border-zinc-600 bg-zinc-800 px-2 py-1 text-xs font-bold text-zinc-300 hover:bg-zinc-700"
          >
            <ArrowLeft className="h-3 w-3" /> Back
          </button>
          <h1 className="text-sm font-black">Meta</h1>
        </div>
        <div className="flex items-center gap-3 text-xs font-bold">
          <span className="text-amber-300">Lv {meta.profile.level}</span>
          <span className="text-yellow-400">{meta.profile.gold}g</span>
          {notice.length > 0 && <span className="text-emerald-400">{notice}</span>}
        </div>
      </header>

      <nav className="flex flex-wrap gap-1 border-b border-zinc-800 bg-zinc-900/60 px-3 py-1.5">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-bold transition ${
              tab === id ? 'bg-violet-700 text-white' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            }`}
          >
            <Icon className="h-3 w-3" /> {label}
          </button>
        ))}
      </nav>

      <main className="mx-auto max-w-6xl p-4">
        {tab === 'profile' && <ProfileTab meta={meta} caps={caps} progress={progress} owned={owned} />}
        {tab === 'campaign' && (
          <CampaignTab
            meta={meta}
            unlockedNodes={unlockedNodes}
            onClear={(nodeId) => {
              const node = getNode(nodeId);
              if (node === undefined) return;
              update((state) => {
                const cleared = clearNode(state.campaign, nodeId);
                const afterClear = { ...state, campaign: cleared };
                const withStats = recordStats(afterClear, {
                  campaignNodesCleared: 1,
                  campaignMapsCleared: cleared.clearedMaps.length - state.campaign.clearedMaps.length,
                });
                return awardProgress(withStats, node.rewardXp, node.rewardGold);
              });
              flash(`${node.label} cleared!`);
            }}
          />
        )}
        {tab === 'collection' && <CollectionTab meta={meta} entries={collectionEntries} />}
        {tab === 'achievements' && <AchievementsTab meta={meta} />}
        {tab === 'shop' && (
          <ShopTab
            meta={meta}
            onBuy={(packId) => {
              const result = buyPack(meta, packId);
              if (result === null) {
                flash('Not enough gold or unknown pack.');
                return;
              }
              setMeta(result.state);
              persistMetaState(result.state);
              flash(`Opened ${result.cardIds.length} cards: ${result.cardIds.map(cardName).join(', ')}`);
            }}
          />
        )}
        {tab === 'craft' && (
          <CraftTab
            meta={meta}
            onCraft={(recipeId) => {
              const next = craft(meta, recipeId);
              if (next === null) {
                flash('Missing ingredients or gold.');
                return;
              }
              setMeta(next);
              persistMetaState(next);
              flash('Craft complete!');
            }}
          />
        )}
        {tab === 'modes' && <ModesTab update={update} flash={flash} />}
        {tab === 'arena' && <ArenaTab meta={meta} update={update} flash={flash} />}
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function ProfileTab({
  meta,
  caps,
  progress,
  owned,
}: {
  meta: MetaState;
  caps: ReturnType<typeof capsForLevel>;
  progress: number;
  owned: number;
}) {
  const stats = meta.lifetimeStats;
  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-black">Level {meta.profile.level}</h2>
          <span className="text-[10px] text-zinc-500">
            {meta.profile.xp}/{xpForNextLevel(meta.profile.level)} XP
          </span>
        </div>
        <div className="mt-2 h-2 w-full overflow-hidden rounded bg-zinc-800">
          <div className="h-full bg-violet-500" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        <p className="mt-2 text-[10px] text-zinc-500">
          Gold: <span className="font-bold text-yellow-400">{meta.profile.gold}</span> · Cards owned:{' '}
          <span className="font-bold text-amber-300">{owned}</span>
        </p>
      </section>

      <section className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <h3 className="mb-2 text-xs font-black uppercase tracking-wide text-zinc-400">Deck caps (level {meta.profile.level})</h3>
        <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
          {[
            ['Deck size', `${caps.maxDeckSize} max`],
            ['Talismans', `${caps.maxTalismans} max`],
            ['Companions', `${caps.maxCompanions} max`],
            ['Potions', `${caps.maxPotions} max`],
            ['Legendary+', `${caps.maxLegendary} max`],
          ].map(([label, value]) => (
            <div key={label} className="rounded border border-zinc-800 bg-zinc-950/60 p-2 text-center">
              <div className="text-[9px] uppercase text-zinc-500">{label}</div>
              <div className="font-black text-zinc-100">{value}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <h3 className="mb-2 text-xs font-black uppercase tracking-wide text-zinc-400">Lifetime stats</h3>
        <div className="grid grid-cols-2 gap-1 text-[11px] text-zinc-400 sm:grid-cols-4">
          <span>Battles played: <b className="text-zinc-200">{stats.battlesPlayed}</b></span>
          <span>Won: <b className="text-emerald-400">{stats.battlesWon}</b></span>
          <span>Cards opened: <b className="text-zinc-200">{stats.cardsOpened}</b></span>
          <span>Crafts: <b className="text-zinc-200">{stats.craftsCompleted}</b></span>
          <span>Drafts: <b className="text-zinc-200">{stats.draftsCompleted}</b></span>
          <span>Roguelike best: <b className="text-zinc-200">{stats.roguelikeBestStage}</b></span>
          <span>PvP wins: <b className="text-zinc-200">{stats.pvpWins}</b></span>
          <span>Campaign nodes: <b className="text-zinc-200">{stats.campaignNodesCleared}</b></span>
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function CampaignTab({
  meta,
  unlockedNodes,
  onClear,
}: {
  meta: MetaState;
  unlockedNodes: Set<string>;
  onClear: (nodeId: string) => void;
}) {
  const [selectedMap, setSelectedMap] = useState<string>(availableMaps(meta.campaign)[0]?.id ?? CAMPAIGN_MAPS[0]!.id);
  const map = CAMPAIGN_MAPS.find((entry) => entry.id === selectedMap) ?? CAMPAIGN_MAPS[0]!;
  const cleared = new Set(meta.campaign.clearedNodes);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1">
        {CAMPAIGN_MAPS.map((entry) => {
          const available = availableMaps(meta.campaign).some((m) => m.id === entry.id);
          const isCleared = meta.campaign.clearedMaps.includes(entry.id);
          return (
            <button
              key={entry.id}
              type="button"
              disabled={!available && !isCleared}
              onClick={() => setSelectedMap(entry.id)}
              className={`rounded px-2.5 py-1 text-[11px] font-bold transition ${
                selectedMap === entry.id
                  ? 'bg-amber-700 text-white'
                  : available || isCleared
                    ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                    : 'bg-zinc-900 text-zinc-600'
              }`}
            >
              {entry.name}
              {isCleared ? ' ✓' : ''}
            </button>
          );
        })}
      </div>
      <p className="text-[11px] italic text-zinc-500">{map.description}</p>
      <div className="relative h-80 rounded-lg border border-zinc-800 bg-zinc-900/60">
        {map.nodes.map((node) => {
          const isCleared = cleared.has(node.id);
          const isUnlocked = unlockedNodes.has(node.id);
          return (
            <button
              key={node.id}
              type="button"
              disabled={!isUnlocked || isCleared}
              onClick={() => onClear(node.id)}
              title={`${node.label} — ${node.enemy.displayName}`}
              className={`absolute flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full border-2 text-[8px] font-black transition ${
                isCleared
                  ? 'border-emerald-600 bg-emerald-950 text-emerald-300'
                  : isUnlocked
                    ? 'border-amber-500 bg-amber-950/80 text-amber-200 hover:scale-110'
                    : 'border-zinc-700 bg-zinc-900 text-zinc-600'
              }`}
              style={{ left: `${node.x * 100}%`, top: `${node.y * 100}%` }}
            >
              <Swords className="h-3 w-3" />
              <span className="max-w-16 truncate">{node.label}</span>
            </button>
          );
        })}
      </div>
      <p className="text-[10px] text-zinc-500">
        Click an unlocked node to fight {map.nodes.find((n) => unlockedNodes.has(n.id) && !cleared.has(n.id))?.enemy.displayName ?? 'the enemy'}.
        Rewards: XP + gold. (Battle launch is stubbed — nodes mark cleared on click for now.)
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function CollectionTab({ meta, entries }: { meta: MetaState; entries: [string, number][] }) {
  const [filter, setFilter] = useState('');
  const shown = entries.filter(([id]) =>
    cardName(id).toLowerCase().includes(filter.toLowerCase()),
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Search collection…"
          className="w-56 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100 outline-none focus:border-amber-500"
        />
        <span className="text-[10px] text-zinc-500">
          {shown.length} distinct cards · {Object.values(meta.collection).reduce((a, b) => a + b, 0)} total
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 md:grid-cols-8">
        {shown.slice(0, 200).map(([id, count]) => {
          const card = cardPool.find((entry) => entry.id === id);
          if (card === undefined) return null;
          return (
            <div key={id} className="relative">
              <MiniCard card={card} />
              <span className="absolute right-0.5 top-0.5 rounded-full bg-amber-500 px-1 text-[8px] font-black text-zinc-950">
                ×{count}
              </span>
            </div>
          );
        })}
      </div>
      {shown.length > 200 && (
        <p className="text-[10px] text-zinc-500">Showing first 200 — refine search to see more.</p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function AchievementsTab({ meta }: { meta: MetaState }) {
  const unlocked = new Set(meta.unlockedAchievements);
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {ACHIEVEMENTS.map((def) => {
        const progress = achievementProgress(def, meta.lifetimeStats);
        const isUnlocked = unlocked.has(def.id);
        return (
          <div
            key={def.id}
            className={`rounded-lg border p-3 ${
              isUnlocked ? 'border-amber-600/60 bg-amber-950/30' : 'border-zinc-800 bg-zinc-900/60'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className={`text-xs font-black ${isUnlocked ? 'text-amber-300' : 'text-zinc-300'}`}>
                {def.name}
              </span>
              {isUnlocked && <Award className="h-3.5 w-3.5 text-amber-400" />}
            </div>
            <p className="mt-0.5 text-[10px] text-zinc-500">{def.description}</p>
            {!isUnlocked && progress.threshold > 0 && (
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-zinc-800">
                <div
                  className="h-full bg-zinc-500"
                  style={{ width: `${Math.min(100, (progress.current / progress.threshold) * 100)}%` }}
                />
              </div>
            )}
            {!isUnlocked && progress.threshold > 0 && (
              <p className="mt-1 text-[9px] text-zinc-600">
                {progress.current}/{progress.threshold}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function ShopTab({ meta, onBuy }: { meta: MetaState; onBuy: (packId: string) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {CARD_PACKS.map((pack) => {
        const affordable = meta.profile.gold >= pack.cost;
        return (
          <div key={pack.id} className="flex flex-col rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
            <h3 className="text-sm font-black text-zinc-100">{pack.name}</h3>
            <p className="mt-1 flex-1 text-[11px] text-zinc-500">{pack.description}</p>
            <p className="mt-2 text-[10px] text-zinc-500">
              Contains {pack.cardCount} cards
            </p>
            <button
              type="button"
              disabled={!affordable}
              onClick={() => onBuy(pack.id)}
              className="mt-3 rounded border border-amber-600 bg-amber-900/40 px-3 py-1.5 text-xs font-black text-amber-200 hover:bg-amber-900/60 disabled:opacity-40"
            >
              Buy — {pack.cost}g
            </button>
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function CraftTab({ meta, onCraft }: { meta: MetaState; onCraft: (recipeId: string) => void }) {
  return (
    <div className="flex flex-col gap-2">
      {CRAFT_RECIPES.map((recipe) => {
        const check = canCraft(meta, recipe);
        return (
          <div key={recipe.id} className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-black text-zinc-100">{recipe.name}</div>
              <div className="text-[10px] text-zinc-500">{recipe.description}</div>
              <div className="mt-0.5 text-[9px] text-zinc-600">
                + {cardName(recipe.resultCardId)} · {recipe.goldCost}g
              </div>
            </div>
            <button
              type="button"
              disabled={!check.ok}
              onClick={() => onCraft(recipe.id)}
              className="rounded border border-violet-600 bg-violet-900/40 px-3 py-1 text-[11px] font-black text-violet-200 hover:bg-violet-900/60 disabled:opacity-40"
            >
              Craft
            </button>
          </div>
        );
      })}
      {CRAFT_RECIPES.length === 0 && (
        <p className="text-xs text-zinc-500">No recipes could be resolved from the card pool.</p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function ModesTab({
  update,
  flash,
}: {
  update: (updater: (state: MetaState) => MetaState) => void;
  flash: (message: string) => void;
}) {
  const [draft, setDraft] = useState<ReturnType<typeof startDraft> | null>(null);
  const [run, setRun] = useState<RoguelikeRun | null>(null);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <h3 className="text-sm font-black">Draft</h3>
        <p className="mt-1 text-[11px] text-zinc-500">
          Pick 1 of 3 offered cards per round for {draft?.totalRounds ?? 30} rounds — the picks become your deck.
        </p>
        {draft === null || draft.finished ? (
          <button
            type="button"
            onClick={() => {
              const next = startDraft();
              setDraft(next);
            }}
            className="mt-3 rounded border border-sky-600 bg-sky-900/40 px-3 py-1.5 text-xs font-black text-sky-200 hover:bg-sky-900/60"
          >
            {draft?.finished ? 'Draft again' : 'Start draft'}
          </button>
        ) : (
          <div className="mt-3 flex flex-col gap-2">
            <p className="text-[10px] text-zinc-500">Round {draft.round + 1}/{draft.totalRounds} — pick one:</p>
            <div className="grid grid-cols-3 gap-2">
              {(draft.offers[draft.offers.length - 1] ?? []).map((id, index) => {
                const card = cardPool.find((entry) => entry.id === id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      const next = draftPick(draft, index);
                      setDraft(next);
                      if (next.finished) {
                        update((state) => recordStats(state, { draftsCompleted: state.lifetimeStats.draftsCompleted + 1 }));
                        flash('Draft complete — deck collected!');
                      }
                    }}
                    className="rounded border border-zinc-700 bg-zinc-950 p-2 text-left hover:border-sky-500"
                  >
                    <div className="text-[10px] font-bold text-zinc-200">{card?.name ?? id}</div>
                    <div className="text-[8px] text-zinc-500">
                      {card?.type} · {card?.attack}/{card?.defense} · {card?.rarity}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {draft?.finished && (
          <p className="mt-2 text-[11px] font-bold text-emerald-400">
            Draft complete — {draft.picks.length} cards collected.
          </p>
        )}
      </section>

      <section className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <h3 className="text-sm font-black">Roguelike</h3>
        <p className="mt-1 text-[11px] text-zinc-500">
          A {15}-stage run with a class-seeded deck. Win all stages to clear the run.
        </p>
        {run === null ? (
          <button
            type="button"
            onClick={() => {
              const next = startRoguelikeRun('assassin');
              setRun(next);
              update((state) => recordStats(state, { roguelikeRuns: state.lifetimeStats.roguelikeRuns + 1 }));
              flash(`Run started with ${next.deckCardIds.length}-card deck.`);
            }}
            className="mt-3 rounded border border-red-700 bg-red-950/50 px-3 py-1.5 text-xs font-black text-red-300 hover:bg-red-900/60"
          >
            Start run (Assassin)
          </button>
        ) : (
          <div className="mt-3 flex flex-col gap-2 text-[11px]">
            <p className="text-zinc-400">
              Stage <b className="text-zinc-100">{run.stageIndex + 1}</b>/{15} · status:{' '}
              <b className={run.status === 'active' ? 'text-emerald-400' : 'text-red-400'}>{run.status}</b>
            </p>
            {run.status === 'active' && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next = advanceRoguelikeStage(run);
                    setRun(next);
                    if (next.status === 'won') {
                      update((state) => recordStats(state, { roguelikeBestStage: Math.max(state.lifetimeStats.roguelikeBestStage, next.stageIndex) }));
                      flash('Run complete — victory!');
                    }
                  }}
                  className="rounded border border-emerald-700 bg-emerald-950/50 px-2 py-1 text-[10px] font-black text-emerald-300"
                >
                  Win stage
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = loseRoguelikeRun(run);
                    setRun(next);
                  }}
                  className="rounded border border-red-800 bg-red-950/50 px-2 py-1 text-[10px] font-black text-red-300"
                >
                  Lose stage
                </button>
              </div>
            )}
            {run.status !== 'active' && (
              <button
                type="button"
                onClick={() => setRun(null)}
                className="w-fit rounded border border-zinc-600 bg-zinc-800 px-2 py-1 text-[10px] font-bold text-zinc-300"
              >
                New run
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function ArenaTab({
  meta,
  update,
  flash,
}: {
  meta: MetaState;
  update: (updater: (state: MetaState) => MetaState) => void;
  flash: (message: string) => void;
}) {
  const [lobbyName, setLobbyName] = useState('');
  const lobbies = sortLobbies(meta.lobbies.filter((l) => l.status !== 'cancelled' && l.status !== 'finished'));

  const persist = (lobbiesNext: MetaState['lobbies']) =>
    update((state) => ({ ...state, lobbies: lobbiesNext }));

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[11px] text-zinc-500">
        Arena skeleton — lobbies persist locally. Real matchmaking needs a server (follow-up).
      </p>
      <div className="flex gap-2">
        <input
          value={lobbyName}
          onChange={(event) => setLobbyName(event.target.value)}
          placeholder="Lobby name"
          className="w-48 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100 outline-none focus:border-amber-500"
        />
        <button
          type="button"
          onClick={() => {
            const lobby = createLobby(lobbyName.trim() || 'Arena', 'custom', 'You');
            persist([...meta.lobbies, lobby]);
            flash('Lobby created.');
          }}
          className="rounded border border-violet-600 bg-violet-900/40 px-3 py-1 text-xs font-black text-violet-200 hover:bg-violet-900/60"
        >
          Create custom lobby
        </button>
        <button
          type="button"
          onClick={() => {
            const lobby = createLobby(lobbyName.trim() || 'Ranked', 'ranked', 'You');
            persist([...meta.lobbies, lobby]);
            flash('Ranked lobby created.');
          }}
          className="rounded border border-red-700 bg-red-950/50 px-3 py-1 text-xs font-black text-red-300 hover:bg-red-900/60"
        >
          Create ranked lobby
        </button>
      </div>
      <div className="flex flex-col gap-1.5">
        {lobbies.map((lobby) => (
          <div key={lobby.id} className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-[11px]">
            <span className={`rounded px-1.5 py-0.5 text-[9px] font-black ${lobby.mode === 'ranked' ? 'bg-red-900/60 text-red-300' : 'bg-zinc-800 text-zinc-400'}`}>
              {lobby.mode}
            </span>
            <span className="font-bold text-zinc-200">{lobby.name}</span>
            <span className="text-zinc-500">
              {lobby.players.map((p) => `${p.name}${p.ready ? ' ✓' : ''}`).join(' vs ')} ({lobby.players.length}/{lobby.maxPlayers})
            </span>
            <span className="ml-auto flex gap-1">
              <button
                type="button"
                onClick={() => {
                  const withBot = joinLobby(lobby, { name: 'Rival-7', rating: 1000 + Math.floor(Math.random() * 400), ready: true });
                  if (withBot === null) return;
                  persist(meta.lobbies.map((entry) => (entry.id === lobby.id ? withBot : entry)));
                }}
                className="rounded border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[10px] font-bold text-zinc-300 hover:bg-zinc-700"
              >
                Add bot
              </button>
              <button
                type="button"
                onClick={() => {
                  const ready = setPlayerReady(lobby, 'You', true);
                  const started = startMatch(ready);
                  persist(meta.lobbies.map((entry) => (entry.id === lobby.id ? started : entry)));
                  if (started.status === 'active') flash('Match started (stub — no netcode yet).');
                }}
                disabled={lobby.players.length < 2}
                className="rounded border border-emerald-700 bg-emerald-950/50 px-2 py-0.5 text-[10px] font-black text-emerald-300 disabled:opacity-40"
              >
                Ready / Start
              </button>
            </span>
          </div>
        ))}
        {lobbies.length === 0 && <p className="text-[11px] text-zinc-600">No active lobbies.</p>}
      </div>
    </div>
  );
}
