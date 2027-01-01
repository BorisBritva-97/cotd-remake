import { cardPool } from '../engine/cardParser.js';
import type { Card, CardRarity } from '../engine/types.js';
import type { CardCollection, CardPackDef, MetaState } from './types.js';

/**
 * Shop skeleton: buy card packs with gold, contents roll by rarity weights.
 * No real currency — gold is earned from battles/campaign for now.
 */

export const CARD_PACKS: CardPackDef[] = [
  {
    id: 'pack-iron',
    name: 'Iron Pack',
    description: 'Five cards — mostly commons with an occasional uncommon.',
    cost: 15,
    cardCount: 5,
    rarityWeights: { Common: 70, Uncommon: 25, Rare: 5 },
  },
  {
    id: 'pack-arcane',
    name: 'Arcane Pack',
    description: 'Four cards — rares and better, guaranteed rare+.',
    cost: 60,
    cardCount: 4,
    rarityWeights: { Uncommon: 40, Rare: 40, Epic: 18, Legendary: 2 },
  },
  {
    id: 'pack-mythic',
    name: 'Mythic Pack',
    description: 'Three cards — epic or higher, chance at Mythic.',
    cost: 200,
    cardCount: 3,
    rarityWeights: { Rare: 30, Epic: 45, Legendary: 20, Mythic: 5 },
  },
];

export function getPack(packId: string): CardPackDef | undefined {
  return CARD_PACKS.find((pack) => pack.id === packId);
}

const RARITY_ORDER: CardRarity[] = [
  'Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic', 'Unknown',
];

/** Roll `count` card ids from the pool honoring rarity weights. */
export function rollPackContents(
  pack: CardPackDef,
  rng: () => number = Math.random,
): string[] {
  const entries = RARITY_ORDER.filter(
    (rarity) => (pack.rarityWeights[rarity] ?? 0) > 0,
  ).map((rarity) => ({ rarity, weight: pack.rarityWeights[rarity] ?? 0 }));
  const totalWeight = entries.reduce((sum, e) => sum + e.weight, 0);
  const byRarity = new Map<CardRarity, Card[]>();
  for (const card of cardPool) {
    const list = byRarity.get(card.rarity) ?? [];
    list.push(card);
    byRarity.set(card.rarity, list);
  }
  const result: string[] = [];
  for (let i = 0; i < pack.cardCount; i += 1) {
    let roll = rng() * totalWeight;
    let rarity = entries[entries.length - 1]!.rarity;
    for (const entry of entries) {
      roll -= entry.weight;
      if (roll <= 0) {
        rarity = entry.rarity;
        break;
      }
    }
    const pool = byRarity.get(rarity) ?? [];
    if (pool.length === 0) continue;
    result.push(pool[Math.floor(rng() * pool.length)]!.id);
  }
  return result;
}

/** Add rolled cards to the collection; returns ids added. */
export function addCardsToCollection(
  collection: CardCollection,
  cardIds: readonly string[],
): CardCollection {
  const next = { ...collection };
  for (const id of cardIds) {
    next[id] = (next[id] ?? 0) + 1;
  }
  return next;
}

export function distinctCardsOwned(collection: CardCollection): number {
  return Object.values(collection).filter((count) => count > 0).length;
}

/**
 * Purchase + open a pack: deducts gold, rolls contents, adds to collection,
 * and bumps lifetime stats. Returns null if unaffordable.
 */
export function buyPack(
  state: MetaState,
  packId: string,
  rng: () => number = Math.random,
): { state: MetaState; cardIds: string[] } | null {
  const pack = getPack(packId);
  if (pack === undefined) return null;
  if (state.profile.gold < pack.cost) return null;
  const cardIds = rollPackContents(pack, rng);
  const collection = addCardsToCollection(state.collection, cardIds);
  const lifetimeStats = {
    ...state.lifetimeStats,
    cardsOpened: state.lifetimeStats.cardsOpened + cardIds.length,
    cardsCollected: distinctCardsOwned(collection),
  };
  return {
    state: {
      ...state,
      profile: { ...state.profile, gold: state.profile.gold - pack.cost },
      collection,
      lifetimeStats,
    },
    cardIds,
  };
}
