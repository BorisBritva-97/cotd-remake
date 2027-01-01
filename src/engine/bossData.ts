import bossCardsRaw from '../data/boss_cards.json';
import bossesRaw from '../data/bosses.json';
import { parseCards } from './cardParser.js';
import { cardPool } from './cardParser.js';
import type { Card } from './types.js';

export interface BossDeckSpec {
  size: number;
  fixed: Record<string, number>;
  randomFromPool: { pool: 'boss' | 'player'; count: number };
  playerCards: number;
}

export interface BossDefinition {
  id: string;
  name: string;
  title: string;
  description: string;
  /** Every Nth turn is an Awakening turn (turnNumber % N === 0). */
  awakeningEvery: number;
  /** Awakening move used when the boss attacks on an awakening turn. */
  awakeningAttackCardId: string;
  /** Awakening move used when heroes attack on an awakening turn. */
  awakeningDefenseCardId: string;
  deck: BossDeckSpec;
  color: string;
}

export const bossCardPool: Card[] = parseCards(bossCardsRaw);
export const bosses: BossDefinition[] = bossesRaw as unknown as BossDefinition[];

export type BossDifficulty = 'normal' | 'hard' | 'nightmare';

export const DIFFICULTY_INFO: Record<
  BossDifficulty,
  { label: string; deckBonus: number; attackBonus: number; defenseBonus: number }
> = {
  normal: { label: 'Normal', deckBonus: 0, attackBonus: 0, defenseBonus: 0 },
  hard: { label: 'Hard', deckBonus: 5, attackBonus: 1, defenseBonus: 1 },
  nightmare: { label: 'Nightmare', deckBonus: 10, attackBonus: 2, defenseBonus: 2 },
};

export const BOSS_DIFFICULTIES: BossDifficulty[] = [
  'normal',
  'hard',
  'nightmare',
];

/** Apply a difficulty stat bonus to a boss-pool card. */
export function scaleBossCard(card: Card, difficulty: BossDifficulty): Card {
  const info = DIFFICULTY_INFO[difficulty];
  if (info.attackBonus === 0 && info.defenseBonus === 0) return card;
  return {
    ...card,
    attack: card.attack + info.attackBonus,
    defense: card.defense + info.defenseBonus,
  };
}

export function getBoss(id: string): BossDefinition | undefined {
  return bosses.find((boss) => boss.id === id);
}

export function getCardById(id: string): Card | undefined {
  return [...bossCardPool, ...cardPool].find((card) => card.id === id);
}

function shuffled<T>(cards: T[]): T[] {
  const copy = [...cards];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    const current = copy[index];
    copy[index] = copy[swap];
    copy[swap] = current;
  }
  return copy;
}

/**
 * Build a boss deck from its definition: fixed card counts, plus random
 * boss-pool and/or player-pool cards. On higher difficulties the deck is
 * larger and boss-pool cards are stat-boosted.
 */
export function buildBossDeck(
  boss: BossDefinition,
  difficulty: BossDifficulty = 'normal',
): Card[] {
  const byId = new Map(bossCardPool.map((card) => [card.id, card]));
  const info = DIFFICULTY_INFO[difficulty];
  const deck: Card[] = [];

  const pushClone = (source: Card, slot: number, isBossCard: boolean): Card => {
    const scaled = isBossCard ? scaleBossCard(source, difficulty) : source;
    const clone: Card = {
      ...scaled,
      effects: scaled.effects.map((effect) => ({ ...effect })),
      id: `${scaled.id}-boss-${slot}-${Math.random().toString(36).slice(2, 8)}`,
    };
    deck.push(clone);
    return clone;
  };

  for (const [cardId, count] of Object.entries(boss.deck.fixed)) {
    const source = byId.get(cardId);
    if (source === undefined) {
      throw new Error(`Boss ${boss.id} references unknown card: ${cardId}`);
    }
    for (let index = 0; index < count; index += 1) {
      pushClone(source, deck.length, true);
    }
  }

  const baseSize = boss.deck.size;
  const remaining =
    baseSize - deck.length - boss.deck.randomFromPool.count - boss.deck.playerCards;
  if (remaining !== 0) {
    throw new Error(
      `Boss ${boss.id} deck spec mismatch: ${deck.length} fixed + ` +
        `${boss.deck.randomFromPool.count} random + ${boss.deck.playerCards} player ` +
        `!= size ${baseSize}`,
    );
  }

  // Awakening cards are hidden: excluded from random pools so they can
  // only ever appear as the boss's revealed awakening move.
  const isAwakeningSource = (card: Card) => card.id.startsWith('awaken-');
  const randomPool =
    boss.deck.randomFromPool.pool === 'player'
      ? cardPool
      : bossCardPool.filter((card) => !isAwakeningSource(card));
  const randomPicks = shuffled(randomPool);
  for (let index = 0; index < boss.deck.randomFromPool.count; index += 1) {
    const source = randomPicks[index % randomPicks.length];
    if (source !== undefined) {
      pushClone(source, deck.length, boss.deck.randomFromPool.pool === 'boss');
    }
  }

  const playerPicks = shuffled(
    cardPool.filter((card) => card.type !== 'Potion' && card.effects.length > 0),
  );
  for (let index = 0; index < boss.deck.playerCards; index += 1) {
    const source = playerPicks[index % playerPicks.length];
    if (source !== undefined) pushClone(source, deck.length, false);
  }

  // Difficulty: top up with extra random boss-pool cards (also scaled).
  const targetSize = baseSize + info.deckBonus;
  const extraPool = shuffled(bossCardPool.filter((card) => !isAwakeningSource(card)));
  for (
    let index = 0;
    deck.length < targetSize && extraPool.length > 0;
    index = (index + 1) % extraPool.length
  ) {
    const source = extraPool[index];
    if (source !== undefined) pushClone(source, deck.length, true);
  }

  // Hidden awakening cards: they sit in the deck but are never drawn and
  // are protected from depletion until they are the boss's last cards.
  // One attack and one defense move; the boss reveals the one matching
  // the clash role on each awakening turn.
  const awakenSpecs: { id: string; role: 'attack' | 'defense' }[] = [
    { id: boss.awakeningAttackCardId, role: 'attack' },
    { id: boss.awakeningDefenseCardId, role: 'defense' },
  ];
  for (const spec of awakenSpecs) {
    const awakenSource = byId.get(spec.id);
    if (awakenSource === undefined) {
      throw new Error(
        `Boss ${boss.id} references unknown awakening card: ${spec.id}`,
      );
    }
    const awakenClone = pushClone(awakenSource, deck.length, true);
    awakenClone.awakening = true;
    awakenClone.awakeningRole = spec.role;
  }

  return shuffled(deck);
}
