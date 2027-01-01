import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Crown,
  Play,
  Save,
  Search,
  Shield,
  Skull,
  Swords,
  Trash2,
  X,
} from 'lucide-react';

import { cardPool, canonicalClassId } from '../engine/cardParser.js';
import {
  buildClassRoster,
  isCardAllowedForClass,
  CLASS_ORIENTATION_LABELS,
  type ClassOrientation,
} from '../engine/classes.js';
import type {
  Card,
  CardElement,
  CardRarity,
  CardType,
  CardEffect,
} from '../engine/types.js';
import {
  MAX_COPIES_PER_CARD,
  MIN_DECK_SIZE,
  cardsFromIds,
  deleteSavedDeck,
  loadSavedDecks,
  saveDeck,
  type SavedDeck,
} from '../lib/decks.js';
import { capsForLevel } from '../meta/progression.js';
import { loadMetaState } from '../meta/store.js';

export interface DeckBuilderScreenProps {
  onBattle: (deck: Card[], classId?: string) => void;
  onBossMode: () => void;
  onMeta?: () => void;
}

const TYPE_FILTERS: Array<CardType | 'All'> = [
  'All',
  'Melee',
  'Ranged',
  'Magic',
  'Potion',
  'Talisman',
  'Item',
  'Reaction',
  'Companion',
];

const ELEMENT_FILTERS: Array<CardElement | 'All'> = [
  'All',
  'Physical',
  'Fire',
  'Water',
  'Earth',
  'Air',
  'Lightning',
  'Ice',
  'Light',
  'Dark',
  'Neutral',
  'Unknown',
];

const RARITY_FILTERS: Array<CardRarity | 'All'> = [
  'All',
  'Common',
  'Uncommon',
  'Rare',
  'Epic',
  'Legendary',
  'Mythic',
  'Unknown',
];

const RARITY_ORDER: Record<CardRarity, number> = {
  Common: 0,
  Uncommon: 1,
  Rare: 2,
  Epic: 3,
  Legendary: 4,
  Mythic: 5,
  Unknown: 6,
};

type SortKey =
  | 'name-asc'
  | 'name-desc'
  | 'attack-desc'
  | 'defense-desc'
  | 'cost-asc'
  | 'rarity'
  | 'type';

const SORT_OPTIONS: Array<{ value: SortKey; label: string }> = [
  { value: 'name-asc', label: 'Name A–Z' },
  { value: 'name-desc', label: 'Name Z–A' },
  { value: 'attack-desc', label: 'Attack ↓' },
  { value: 'defense-desc', label: 'Defense ↓' },
  { value: 'cost-asc', label: 'Cost ↑' },
  { value: 'rarity', label: 'Rarity' },
  { value: 'type', label: 'Type' },
];

const STRIP_KINDS = new Set<CardEffect['kind']>([
  'depleteOpponent',
  'displaceOpponent',
  'banishOpponent',
]);

/** Keyword/mechanic filters matched against a card's effect kinds + flags. */
const KEYWORD_FILTERS: Array<{ id: string; label: string; match: (card: Card) => boolean }> = [
  { id: 'all', label: 'Any keyword', match: () => true },
  {
    id: 'heal',
    label: 'Heal',
    match: (card) => card.effects.some((e) => e.kind === 'heal'),
  },
  {
    id: 'damage',
    label: 'Bonus damage',
    match: (card) =>
      card.effects.some((e) => e.kind === 'bonusDamage' || e.kind === 'damagePerCounter'),
  },
  {
    id: 'buff',
    label: 'Stat buffs',
    match: (card) =>
      card.effects.some(
        (e) =>
          e.kind === 'statBuff' ||
          e.kind === 'attackBonus' ||
          e.kind === 'defenseBonus',
      ),
  },
  {
    id: 'strip',
    label: 'Strip cards',
    match: (card) => card.effects.some((e) => STRIP_KINDS.has(e.kind)),
  },
  {
    id: 'draw',
    label: 'Draw cards',
    match: (card) => card.effects.some((e) => e.kind === 'drawCards'),
  },
  {
    id: 'prevent',
    label: 'Prevent depletion',
    match: (card) => card.effects.some((e) => e.kind === 'preventDepletion'),
  },
  {
    id: 'discard',
    label: 'Discard',
    match: (card) => card.effects.some((e) => e.kind === 'discardCards'),
  },
  {
    id: 'create',
    label: 'Create cards',
    match: (card) => card.effects.some((e) => e.kind === 'createCard'),
  },
  {
    id: 'counters',
    label: 'Damage counters',
    match: (card) =>
      card.effects.some(
        (e) => e.kind === 'addDamageCounters' || e.kind === 'damagePerCounter',
      ),
  },
  {
    id: 'flags',
    label: 'Combat flags',
    match: (card) =>
      (card.flags?.length ?? 0) > 0 ||
      card.effects.some((e) => e.kind === 'combatFlag'),
  },
  {
    id: 'triggered',
    label: 'Triggered effects',
    match: (card) => card.effects.some((e) => e.trigger !== undefined),
  },
];

/** Cards rendered per batch before the "show more" button appears. */
const RENDER_BATCH = 240;

function rarityBorder(rarity: Card['rarity']): string {
  switch (rarity) {
    case 'Common':
      return 'border-zinc-500';
    case 'Uncommon':
      return 'border-green-500';
    case 'Rare':
      return 'border-blue-500';
    case 'Epic':
      return 'border-purple-500';
    case 'Legendary':
      return 'border-amber-400';
    case 'Mythic':
      return 'border-red-400';
    default:
      return 'border-zinc-500';
  }
}

function PoolTile({
  card,
  count,
  disabled,
  onAdd,
}: {
  card: Card;
  count: number;
  disabled: boolean;
  onAdd: (card: Card) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onAdd(card)}
      disabled={disabled}
      title={card.description ?? card.name}
      className={`group relative flex aspect-[5/7] w-full flex-col overflow-hidden rounded-md border-2 bg-zinc-900 text-left transition hover:-translate-y-0.5 hover:brightness-125 disabled:opacity-40 disabled:hover:translate-y-0 ${rarityBorder(card.rarity)}`}
    >
      {count > 0 ? (
        <span className="absolute right-1 top-1 z-10 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-black text-zinc-950 shadow">
          {count}
        </span>
      ) : null}
      <div className="flex items-center justify-between border-b border-white/10 bg-zinc-950/80 px-1 py-0.5">
        <span className="truncate text-[9px] font-bold text-zinc-100">{card.name}</span>
      </div>
      {card.image_url !== undefined && card.image_url.length > 0 ? (
        <div className="relative h-16 w-full shrink-0 overflow-hidden bg-zinc-950">
          <img
            src={card.image_url}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
          />
        </div>
      ) : null}
      <div className="flex flex-1 flex-col gap-0.5 bg-zinc-800/50 px-1 py-1">
        <span className="text-[8px] font-semibold uppercase text-zinc-400">
          {card.type} · {card.element}
        </span>
        <p className="line-clamp-3 text-[8px] leading-tight text-zinc-300">
          {card.description ?? 'Standard combat action.'}
        </p>
      </div>
      <div className="flex items-center justify-between border-t border-white/10 bg-zinc-950/90 px-1 py-0.5">
        <span className="inline-flex items-center gap-0.5 text-[9px] font-black text-red-300">
          <Swords className="h-2 w-2" />
          {card.attack}
        </span>
        <span className="inline-flex items-center gap-0.5 text-[9px] font-black text-blue-300">
          <Shield className="h-2 w-2" />
          {card.defense}
        </span>
      </div>
    </button>
  );
}

export default function DeckBuilderScreen({ onBattle, onBossMode, onMeta }: DeckBuilderScreenProps) {
  // Account level gates deck size and per-type caps (meta progression).
  const [profileLevel] = useState(() => loadMetaState().profile.level);
  const deckCaps = useMemo(() => capsForLevel(profileLevel), [profileLevel]);
  const classRoster = useMemo(() => buildClassRoster(cardPool), []);
  const [selectedClass, setSelectedClass] = useState<string>(
    () => classRoster[0]?.id ?? '',
  );
  const [deckIds, setDeckIds] = useState<string[]>([]);
  const [deckName, setDeckName] = useState('My Deck');
  const [savedDecks, setSavedDecks] = useState<SavedDeck[]>(() => loadSavedDecks());
  const [typeFilter, setTypeFilter] = useState<CardType | 'All'>('All');
  const [elementFilter, setElementFilter] = useState<CardElement | 'All'>('All');
  const [rarityFilter, setRarityFilter] = useState<CardRarity | 'All'>('All');
  const [keywordFilter, setKeywordFilter] = useState('all');
  const [sortKey, setSortKey] = useState<SortKey>('name-asc');
  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(RENDER_BATCH);
  const [missingArtOnly, setMissingArtOnly] = useState(false);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const id of deckIds) {
      map.set(id, (map.get(id) ?? 0) + 1);
    }
    return map;
  }, [deckIds]);

  const deckGroups = useMemo(() => {
    const groups = new Map<string, { card: Card; count: number }>();
    for (const id of deckIds) {
      const card = cardPool.find((entry) => entry.id === id);
      if (card === undefined) continue;
      const group = groups.get(id);
      if (group === undefined) {
        groups.set(id, { card, count: 1 });
      } else {
        group.count += 1;
      }
    }
    return [...groups.values()];
  }, [deckIds]);

  // Searchable text per card: name, type/element/rarity, description,
  // effect names/descriptions, and flag keywords.
  const searchText = useMemo(() => {
    const map = new Map<string, string>();
    for (const card of cardPool) {
      const parts = [
        card.name,
        card.type,
        card.element,
        card.rarity,
        card.description ?? '',
        ...(card.flags ?? []),
      ];
      for (const effect of card.effects) {
        parts.push(effect.kind);
        if ('name' in effect && typeof effect.name === 'string') parts.push(effect.name);
        if ('description' in effect && typeof effect.description === 'string') {
          parts.push(effect.description);
        }
      }
      map.set(card.id, parts.join(' ').toLowerCase());
    }
    return map;
  }, []);

  const selectedClassDef = classRoster.find((entry) => entry.id === selectedClass);

  const missingArtCount = useMemo(
    () => cardPool.filter((card) => card.image_url === undefined || card.image_url.length === 0).length,
    [],
  );

  const filteredPool = useMemo(() => {
    const needle = query.trim().toLowerCase();
    // Missing-art audit view: every pool card without artwork, searchable.
    if (missingArtOnly) {
      return cardPool
        .filter(
          (card) =>
            (card.image_url === undefined || card.image_url.length === 0) &&
            (needle.length === 0 || (searchText.get(card.id) ?? '').includes(needle)),
        )
        .sort((a, b) => a.name.localeCompare(b.name));
    }
    const keyword = KEYWORD_FILTERS.find((entry) => entry.id === keywordFilter);
    const filtered = cardPool.filter((card) => {
      // Class rule: universal cards + cards of the selected class only.
      if (selectedClass.length > 0 && !isCardAllowedForClass(card, selectedClass)) {
        return false;
      }
      if (typeFilter !== 'All' && card.type !== typeFilter) return false;
      if (elementFilter !== 'All' && card.element !== elementFilter) return false;
      if (rarityFilter !== 'All' && card.rarity !== rarityFilter) return false;
      if (keyword !== undefined && !keyword.match(card)) return false;
      if (needle.length > 0 && !(searchText.get(card.id) ?? '').includes(needle)) {
        return false;
      }
      return true;
    });
    const sorted = [...filtered];
    switch (sortKey) {
      case 'name-desc':
        sorted.sort((a, b) => b.name.localeCompare(a.name));
        break;
      case 'attack-desc':
        sorted.sort((a, b) => b.attack - a.attack || a.name.localeCompare(b.name));
        break;
      case 'defense-desc':
        sorted.sort((a, b) => b.defense - a.defense || a.name.localeCompare(b.name));
        break;
      case 'cost-asc':
        sorted.sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name));
        break;
      case 'rarity':
        sorted.sort(
          (a, b) =>
            RARITY_ORDER[a.rarity] - RARITY_ORDER[b.rarity] ||
            a.name.localeCompare(b.name),
        );
        break;
      case 'type':
        sorted.sort(
          (a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name),
        );
        break;
      default:
        sorted.sort((a, b) => a.name.localeCompare(b.name));
    }
    return sorted;
  }, [missingArtOnly, selectedClass, typeFilter, elementFilter, rarityFilter, keywordFilter, sortKey, query, searchText]);

  const visiblePool = filteredPool.slice(0, visibleCount);

  // Reset the render window whenever the result set changes.
  useEffect(() => {
    setVisibleCount(RENDER_BATCH);
  }, [missingArtOnly, selectedClass, typeFilter, elementFilter, rarityFilter, keywordFilter, sortKey, query]);

  // Per-type deck caps from account level (talismans/companions/potions/
  // legendary+). Counted over the ids currently in the deck.
  const deckTypeCounts = useMemo(() => {
    const counts = { Talisman: 0, Companion: 0, Potion: 0, legendary: 0 };
    for (const id of deckIds) {
      const card = cardPool.find((entry) => entry.id === id);
      if (card === undefined) continue;
      if (card.type === 'Talisman') counts.Talisman += 1;
      else if (card.type === 'Companion') counts.Companion += 1;
      else if (card.type === 'Potion') counts.Potion += 1;
      if (card.rarity === 'Legendary' || card.rarity === 'Mythic') counts.legendary += 1;
    }
    return counts;
  }, [deckIds]);

  const capAllows = (card: Card): boolean => {
    if (card.type === 'Talisman') return deckTypeCounts.Talisman < deckCaps.maxTalismans;
    if (card.type === 'Companion') return deckTypeCounts.Companion < deckCaps.maxCompanions;
    if (card.type === 'Potion') return deckTypeCounts.Potion < deckCaps.maxPotions;
    if (card.rarity === 'Legendary' || card.rarity === 'Mythic') {
      return deckTypeCounts.legendary < deckCaps.maxLegendary;
    }
    return true;
  };

  const addCard = (card: Card) => {
    setDeckIds((current) => {
      if (current.length >= deckCaps.maxDeckSize) return current;
      const copies = current.filter((id) => id === card.id).length;
      if (copies >= MAX_COPIES_PER_CARD) return current;
      if (!capAllows(card)) return current;
      return [...current, card.id];
    });
  };

  const removeCard = (id: string) => {
    setDeckIds((current) => {
      const index = current.lastIndexOf(id);
      if (index === -1) return current;
      return [...current.slice(0, index), ...current.slice(index + 1)];
    });
  };

  const handleClassChange = (classId: string) => {
    setSelectedClass(classId);
    // Drop deck cards that are illegal for the new class.
    setDeckIds((current) =>
      current.filter((id) => {
        const card = cardPool.find((entry) => entry.id === id);
        return card === undefined || isCardAllowedForClass(card, classId);
      }),
    );
  };

  const handleSave = () => {
    if (!deckValid) return;
    const existing = savedDecks.find((deck) => deck.name === deckName);
    const deck: SavedDeck = {
      id: existing?.id ?? `deck-${Date.now().toString(36)}`,
      name: deckName.trim() || 'My Deck',
      cardIds: [...deckIds],
      classId: selectedClass,
      createdAt: existing?.createdAt ?? Date.now(),
    };
    setSavedDecks(saveDeck(deck));
  };

  const handleLoad = (deck: SavedDeck) => {
    const validIds = new Set(cardPool.map((card) => card.id));
    // Decks saved before classes existed (or under renamed classes) have a
    // missing/legacy classId — canonicalize, then keep the current selection
    // if it isn't on the roster, and prune anything that isn't legal.
    const savedClass =
      deck.classId === undefined ? undefined : canonicalClassId(deck.classId);
    const deckClass =
      savedClass !== undefined &&
      classRoster.some((entry) => entry.id === savedClass)
        ? savedClass
        : selectedClass;
    setSelectedClass(deckClass);
    setDeckIds(
      deck.cardIds.filter((id) => {
        const card = cardPool.find((entry) => entry.id === id);
        return card !== undefined && validIds.has(id) && isCardAllowedForClass(card, deckClass);
      }),
    );
    setDeckName(deck.name);
  };

  const handleBattle = () => {
    if (!deckValid) return;
    onBattle(cardsFromIds(deckIds), selectedClass);
  };

  const deckSize = deckIds.length;
  const deckFull = deckSize >= deckCaps.maxDeckSize;
  const deckValid = deckSize >= MIN_DECK_SIZE && deckSize <= deckCaps.maxDeckSize;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="flex items-center justify-between border-b border-zinc-700 bg-zinc-900/95 px-4 py-2">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded bg-zinc-800 border border-zinc-600">
            <BookOpen className="h-4 w-4 text-amber-400" />
          </div>
          <div>
            <h1 className="text-sm font-black">Deck Builder</h1>
            <p
              className={`text-[10px] ${
                deckValid ? 'text-zinc-500' : 'font-bold text-amber-400'
              }`}
            >
              {deckSize} cards (max {deckCaps.maxDeckSize})
              {deckSize < MIN_DECK_SIZE
                ? ` — need at least ${MIN_DECK_SIZE}`
                : deckSize > deckCaps.maxDeckSize
                  ? ` — max ${deckCaps.maxDeckSize}`
                  : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={deckName}
            onChange={(event) => setDeckName(event.target.value)}
            className="w-40 rounded border border-zinc-600 bg-zinc-800 px-2 py-1 text-xs font-bold text-zinc-100 outline-none focus:border-amber-500"
            placeholder="Deck name"
          />
          <button
            type="button"
            onClick={handleSave}
            disabled={!deckValid}
            className="flex items-center gap-1 rounded border border-zinc-600 bg-zinc-800 px-3 py-1 text-xs font-bold text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
          >
            <Save className="h-3 w-3" /> Save
          </button>
          {onMeta !== undefined && (
            <button
              type="button"
              onClick={onMeta}
              className="flex items-center gap-1 rounded border border-violet-700 bg-violet-950/50 px-3 py-1 text-xs font-black text-violet-300 hover:bg-violet-900/60"
            >
              <Award className="h-3 w-3" /> Meta
            </button>
          )}
          <button
            type="button"
            onClick={onBossMode}
            className="flex items-center gap-1 rounded border border-red-700 bg-red-950/50 px-3 py-1 text-xs font-black text-red-300 hover:bg-red-900/60"
          >
            <Skull className="h-3 w-3" /> Boss Mode
          </button>
          <button
            type="button"
            onClick={handleBattle}
            disabled={!deckValid}
            className="flex items-center gap-1 rounded border border-amber-600 bg-amber-900/40 px-3 py-1 text-xs font-black text-amber-200 hover:bg-amber-900/60 disabled:opacity-40"
          >
            <Play className="h-3 w-3" /> To Battle
          </button>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1400px] gap-3 p-3">
        {/* Card pool */}
        <section className="flex min-w-0 flex-1 flex-col gap-2">
          {/* Class picker — determines which class cards are legal */}
          <div className="flex flex-wrap items-center gap-1.5 rounded border border-zinc-800 bg-zinc-900/60 px-2 py-1.5">
            <span className="text-[10px] font-black uppercase tracking-wide text-zinc-400">
              Class
            </span>
            {(['attack', 'magic', 'ranged'] as ClassOrientation[]).map(
              (orientation) => {
                const group = classRoster.filter(
                  (cls) => cls.orientation === orientation,
                );
                if (group.length === 0) return null;
                return (
                  <span key={orientation} className="flex items-center gap-1">
                    <span className="text-[8px] font-black uppercase tracking-wider text-zinc-600">
                      {CLASS_ORIENTATION_LABELS[orientation]}
                    </span>
                    {group.map((cls) => (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => handleClassChange(cls.id)}
                        title={cls.description}
                        className={`rounded px-2.5 py-1 text-[10px] font-black transition ${
                          selectedClass === cls.id
                            ? 'bg-violet-600 text-white shadow'
                            : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                        } ${cls.placeholder ? 'border border-dashed border-zinc-600' : ''}`}
                      >
                        {cls.name}
                        {cls.placeholder ? ' *' : ''}
                      </button>
                    ))}
                  </span>
                );
              },
            )}
            {selectedClassDef !== undefined && (
              <span className="ml-1 text-[9px] italic text-zinc-500">
                {selectedClassDef.description}
                {selectedClassDef.placeholder ? ' (placeholder class)' : ''}
              </span>
            )}
            <button
              type="button"
              onClick={() => setMissingArtOnly((value) => !value)}
              title="Show only cards that have no artwork"
              className={`ml-auto rounded px-2.5 py-1 text-[10px] font-black transition ${
                missingArtOnly
                  ? 'bg-rose-700 text-white shadow'
                  : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
              }`}
            >
              Missing art ({missingArtCount})
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-500" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search cards…"
                className="w-44 rounded border border-zinc-700 bg-zinc-900 py-1 pl-7 pr-2 text-xs text-zinc-100 outline-none focus:border-amber-500"
              />
            </div>
            <div className="flex gap-1">
              {TYPE_FILTERS.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setTypeFilter(type)}
                  className={`rounded px-2 py-1 text-[10px] font-bold ${
                    typeFilter === type
                      ? 'bg-amber-600 text-zinc-950'
                      : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                  }`}
                >
                  {type}
                </button>
              ))}
            </div>
            <select
              value={elementFilter}
              onChange={(event) =>
                setElementFilter(event.target.value as CardElement | 'All')
              }
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] font-bold text-zinc-300 outline-none"
            >
              {ELEMENT_FILTERS.map((element) => (
                <option key={element} value={element}>
                  {element === 'All' ? 'All elements' : element}
                </option>
              ))}
            </select>
            <select
              value={rarityFilter}
              onChange={(event) =>
                setRarityFilter(event.target.value as CardRarity | 'All')
              }
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] font-bold text-zinc-300 outline-none"
            >
              {RARITY_FILTERS.map((rarity) => (
                <option key={rarity} value={rarity}>
                  {rarity === 'All' ? 'All rarities' : rarity}
                </option>
              ))}
            </select>
            <select
              value={keywordFilter}
              onChange={(event) => setKeywordFilter(event.target.value)}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] font-bold text-zinc-300 outline-none"
            >
              {KEYWORD_FILTERS.map((keyword) => (
                <option key={keyword.id} value={keyword.id}>
                  {keyword.label}
                </option>
              ))}
            </select>
            <select
              value={sortKey}
              onChange={(event) => setSortKey(event.target.value as SortKey)}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] font-bold text-zinc-300 outline-none"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <span className="ml-auto text-[10px] font-bold text-zinc-500">
              {filteredPool.length} cards
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {visiblePool.map((card) => (
              <PoolTile
                key={card.id}
                card={card}
                count={counts.get(card.id) ?? 0}
                disabled={
                  deckFull ||
                  (counts.get(card.id) ?? 0) >= MAX_COPIES_PER_CARD ||
                  !capAllows(card)
                }
                onAdd={addCard}
              />
            ))}
            {filteredPool.length === 0 ? (
              <p className="col-span-full py-8 text-center text-xs text-zinc-500">
                No cards match the filters.
              </p>
            ) : null}
          </div>
          {visiblePool.length < filteredPool.length ? (
            <button
              type="button"
              onClick={() => setVisibleCount((count) => count + RENDER_BATCH)}
              className="mx-auto rounded border border-zinc-700 bg-zinc-900 px-4 py-1.5 text-[11px] font-bold text-zinc-300 hover:bg-zinc-800"
            >
              Show more ({visiblePool.length} of {filteredPool.length})
            </button>
          ) : null}
        </section>

        {/* Deck + saved decks */}
        <aside className="flex w-72 shrink-0 flex-col gap-2">
          <div className="rounded-lg border border-zinc-700 bg-zinc-900/90 p-2">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="flex items-center gap-1 text-xs font-black text-amber-300">
                <Crown className="h-3 w-3" /> Current Deck
              </h2>
              <span
                className={`text-[10px] font-black ${
                  deckValid ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {deckSize} cards
              </span>
              <button
                type="button"
                onClick={() => setDeckIds([])}
                className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                title="Clear deck"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
            <ul className="flex max-h-[460px] flex-col gap-1 overflow-y-auto">
              {deckGroups.length === 0 ? (
                <li className="py-6 text-center text-[10px] text-zinc-500">
                  Click cards on the left to add them.
                </li>
              ) : (
                deckGroups.map(({ card, count }) => (
                  <li key={card.id}>
                    <button
                      type="button"
                      onClick={() => removeCard(card.id)}
                      title="Remove one copy"
                      className="flex w-full items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800/70 px-1.5 py-1 text-left hover:border-red-500/60 hover:bg-zinc-800"
                    >
                      <span className="min-w-0 flex-1 truncate text-[10px] font-bold text-zinc-200">
                        {card.name}
                      </span>
                      <span className="shrink-0 text-[9px] font-black text-zinc-400">
                        ×{count}
                      </span>
                      <span className="shrink-0 text-[9px] font-black text-red-300">
                        {card.attack}/{card.defense}
                      </span>
                      <X className="h-3 w-3 shrink-0 text-zinc-500" />
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>

          <div className="rounded-lg border border-zinc-700 bg-zinc-900/90 p-2">
            <h2 className="mb-2 text-xs font-black text-zinc-300">Saved Decks</h2>
            {savedDecks.length === 0 ? (
              <p className="py-3 text-center text-[10px] text-zinc-500">
                No saved decks yet.
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {savedDecks.map((deck) => (
                  <li
                    key={deck.id}
                    className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/60 px-2 py-1"
                  >
                    <button
                      type="button"
                      onClick={() => handleLoad(deck)}
                      className="min-w-0 flex-1 truncate text-left text-[11px] font-bold text-zinc-200 hover:text-amber-300"
                      title={`Load ${deck.name} (${deck.cardIds.length} cards)`}
                    >
                      {deck.name}
                      <span className="ml-1 text-[9px] font-normal text-zinc-500">
                        {deck.cardIds.length} cards
                        {deck.classId !== undefined &&
                          ` · ${classRoster.find((c) => c.id === deck.classId)?.name ?? deck.classId}`}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSavedDecks(deleteSavedDeck(deck.id))}
                      className="rounded p-0.5 text-zinc-500 hover:bg-zinc-700 hover:text-red-400"
                      title="Delete deck"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
