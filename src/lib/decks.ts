import { cardPool } from '../engine/cardParser.js';
import type { Card } from '../engine/types.js';

export const MIN_DECK_SIZE = 20;
export const MAX_DECK_SIZE = 60;
export const MAX_COPIES_PER_CARD = 3;
const STORAGE_KEY = 'cotd-saved-decks';

export interface SavedDeck {
  id: string;
  name: string;
  /** Card ids from cardPool; length must be within MIN/MAX_DECK_SIZE. */
  cardIds: string[];
  /** Class the deck was built for (cards must be legal for it). */
  classId?: string;
  createdAt: number;
}

export function loadSavedDecks(): SavedDeck[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is SavedDeck =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as SavedDeck).id === 'string' &&
        typeof (entry as SavedDeck).name === 'string' &&
        Array.isArray((entry as SavedDeck).cardIds),
    );
  } catch {
    return [];
  }
}

export function persistSavedDecks(decks: SavedDeck[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(decks));
  } catch {
    // Storage may be unavailable (private mode); saving is best-effort.
  }
}

export function saveDeck(deck: SavedDeck): SavedDeck[] {
  const decks = loadSavedDecks().filter((entry) => entry.id !== deck.id);
  const next = [...decks, deck];
  persistSavedDecks(next);
  return next;
}

export function deleteSavedDeck(id: string): SavedDeck[] {
  const next = loadSavedDecks().filter((entry) => entry.id !== id);
  persistSavedDecks(next);
  return next;
}

/** Expand stored card ids into fresh Card objects for battle. */
export function cardsFromIds(cardIds: string[]): Card[] {
  const byId = new Map(cardPool.map((card) => [card.id, card]));
  return cardIds.map((id, index) => {
    const source = byId.get(id);
    if (source === undefined) {
      throw new Error(`Unknown card id in saved deck: ${id}`);
    }
    return {
      ...source,
      effects: source.effects.map((effect) => ({ ...effect })),
      id: `${source.id}-saved-${index}-${Math.random().toString(36).slice(2, 8)}`,
    };
  });
}
