import { describe, expect, it } from 'vitest';

import { loadCards, normalizeCard, parseCards } from '../cardLoader.js';

describe('cardLoader', () => {
  it('loads and strictly normalizes the bundled clash_cards_clean.json data', () => {
    const cards = loadCards();

    expect(cards.length).toBeGreaterThan(0);
    expect(
      cards.every(
        (card) =>
          typeof card.id === 'string' &&
          typeof card.attack === 'number' &&
          typeof card.defense === 'number' &&
          typeof card.cost === 'number' &&
          typeof card.delay === 'number' &&
          Array.isArray(card.effects),
      ),
    ).toBe(true);

    const dragonTalisman = cards.find((card) => card.id === 'dragon-talisman');
    expect(dragonTalisman).toMatchObject({
      name: 'Dragon Talisman',
      type: 'Talisman',
      rarity: 'Rare',
      element: 'Fire',
    });
    expect(dragonTalisman?.effects).toContainEqual({
      kind: 'attackBonus',
      amount: 2,
      trigger: 'passive',
    });

    // This bundled record intentionally demonstrates string-to-number cleanup.
    const piercingShot = cards.find((card) => card.id === 'piercing-shot');
    expect(piercingShot?.attack).toBe(4);
  });

  it('sanitizes messy values, aliases, missing fields, and textual effects', () => {
    const cards = parseCards([
      {
        name: 'Messy Blow',
        type: 'melee',
        attack: '4',
        def: '1',
        cost: '2',
        delay: null,
        rarity: 'rare',
        element: 'flame',
        effects: ['Passive: +2 attack', 'Draw 1 card'],
      },
      {
        name: 'Bare Minimum',
      },
      {
        cardName: 'Wrapper Card',
        atk: 2,
        effects: { kind: 'defenseBonus', value: '3', trigger: 'passive' },
      },
    ]);

    expect(cards[0]).toMatchObject({
      id: 'messy-blow-1',
      name: 'Messy Blow',
      type: 'Melee',
      attack: 4,
      defense: 1,
      cost: 2,
      delay: 0,
      rarity: 'Rare',
      element: 'Fire',
    });
    expect(cards[0]?.effects).toContainEqual({
      kind: 'attackBonus',
      amount: 2,
      trigger: 'passive',
    });
    expect(cards[0]?.effects).toContainEqual({
      kind: 'drawCards',
      amount: 1,
    });
    expect(cards[1]).toMatchObject({
      id: 'bare-minimum-2',
      type: 'Item',
      attack: 0,
      defense: 0,
      cost: 0,
      delay: 0,
      rarity: 'Unknown',
      element: 'Unknown',
      effects: [],
    });
    expect(cards[2]?.effects).toContainEqual({
      kind: 'defenseBonus',
      amount: 3,
      trigger: 'passive',
    });
  });

  it('accepts a wrapped cards array and rejects non-card payloads', () => {
    const wrapped = parseCards({
      cards: [{ name: 'Wrapped Strike', attack: 3 }],
    });
    expect(wrapped).toHaveLength(1);
    expect(wrapped[0]).toMatchObject({ name: 'Wrapped Strike', attack: 3 });

    expect(() => parseCards(42)).toThrow(TypeError);
    expect(() => normalizeCard('not a card')).toThrow(TypeError);
  });
});
