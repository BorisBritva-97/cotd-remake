import { describe, it, expect } from 'vitest';
import { cardPool, normalizeCard } from '../cardParser.js';
import { CombatEngine, initBattle } from '../CombatEngine.js';
import {
  buildClassRoster,
  discoverClasses,
  isCardAllowedForClass,
  MIN_CLASS_COUNT,
} from '../classes.js';
import type { Card, GameState } from '../types.js';

function fakeCard(classes?: string[]): Card {
  return {
    id: `fake-${Math.random().toString(36).slice(2)}`,
    name: 'Fake',
    type: 'Melee',
    attack: 1,
    defense: 1,
    cost: 1,
    delay: 0,
    rarity: 'Common',
    element: 'Neutral',
    effects: [],
    ...(classes === undefined || classes.length === 0 ? {} : { classes }),
  };
}

describe('class extraction', () => {
  it('assigns classes from "Class:" text prefixes', () => {
    const card = cardPool.find((c) => (c.classes ?? []).includes('assassin'));
    expect(card).toBeDefined();
    expect(card!.classes).toContain('assassin');
  });

  it('assigns classes from class words in the card name', () => {
    const warrior = cardPool.find((c) => c.name === 'Stonebound Warrior');
    expect(warrior?.classes).toContain('warrior');
  });

  it('supports multi-class cards', () => {
    const multi = cardPool.find(
      (c) => (c.classes ?? []).length > 1,
    );
    expect(multi).toBeDefined();
    expect(multi!.classes!.length).toBeGreaterThan(1);
  });

  it('leaves universal cards classless', () => {
    const universal = cardPool.find((c) => (c.classes ?? []).length === 0);
    expect(universal).toBeDefined();
  });
});

describe('buildClassRoster', () => {
  it('includes every class present in the pool', () => {
    const roster = buildClassRoster(cardPool);
    for (const cls of discoverClasses(cardPool)) {
      expect(roster.some((entry) => entry.id === cls)).toBe(true);
    }
  });

  it('has at least MIN_CLASS_COUNT entries', () => {
    expect(buildClassRoster(cardPool).length).toBeGreaterThanOrEqual(
      MIN_CLASS_COUNT,
    );
  });

  it('pads with placeholders when fewer than 6 real classes exist', () => {
    const smallPool = [
      fakeCard(['assassin']),
      fakeCard(['trickster']),
      fakeCard(),
      fakeCard(),
    ];
    const roster = buildClassRoster(smallPool);
    expect(roster.length).toBe(MIN_CLASS_COUNT);
    expect(roster.filter((entry) => entry.placeholder).length).toBe(4);
    expect(roster.some((entry) => entry.id === 'assassin')).toBe(true);
    expect(roster.some((entry) => entry.id === 'trickster')).toBe(true);
  });

  it('uses no placeholders when enough real classes exist', () => {
    const pool = [
      fakeCard(['assassin']),
      fakeCard(['trickster']),
      fakeCard(['pyrelord']),
      fakeCard(['warrior']),
      fakeCard(['sentinel']),
      fakeCard(['ranger']),
      fakeCard(),
    ];
    const roster = buildClassRoster(pool);
    expect(roster.length).toBe(6);
    expect(roster.every((entry) => !entry.placeholder)).toBe(true);
  });
});

describe('isCardAllowedForClass', () => {
  it('allows universal cards in every class', () => {
    expect(isCardAllowedForClass(fakeCard(), 'assassin')).toBe(true);
    expect(isCardAllowedForClass(fakeCard([]), 'pyrelord')).toBe(true);
  });

  it('allows classed cards only in matching classes', () => {
    const card = fakeCard(['assassin', 'ranger']);
    expect(isCardAllowedForClass(card, 'assassin')).toBe(true);
    expect(isCardAllowedForClass(card, 'ranger')).toBe(true);
    expect(isCardAllowedForClass(card, 'trickster')).toBe(false);
  });

  it('canonicalizes legacy class ids', () => {
    // Saved decks may still carry 'druid'/'hunter' from before the rename.
    expect(isCardAllowedForClass(fakeCard(['trickster']), 'druid')).toBe(true);
    expect(isCardAllowedForClass(fakeCard(['ranger']), 'hunter')).toBe(true);
  });

  it('is case-insensitive', () => {
    expect(isCardAllowedForClass(fakeCard(['Assassin']), 'ASSASSIN')).toBe(
      true,
    );
  });
});

describe('normalizeCard classes', () => {
  it('populates classes on parsed cards', () => {
    const card = normalizeCard({
      name: 'Test Blade',
      attack: 2,
      defense: 1,
      type: 'Melee',
      effect: 'Assassin: +2 damage.\nDruid: gain 1 shield.\nHunter: +1 attack.',
    });
    expect(card.classes).toContain('assassin');
    expect(card.classes).toContain('trickster');
    expect(card.classes).toContain('ranger');
    // Legacy names map to canonical ids in conditions too.
    const conditions = card.effects.map((e) => e.condition);
    expect(conditions).toContainEqual({ kind: 'playerClassIs', className: 'trickster' });
    expect(conditions).toContainEqual({ kind: 'playerClassIs', className: 'ranger' });
  });

  it('omits classes field for universal cards', () => {
    const card = normalizeCard({
      name: 'Plain Rock',
      attack: 0,
      defense: 1,
      type: 'Item',
      effect: 'Heal 1.',
    });
    expect(card.classes).toBeUndefined();
  });
});

describe('playerClassIs runtime gating', () => {
  const engine = new CombatEngine();

  function fillers(prefix: string, count: number): Card[] {
    return Array.from({ length: count }, (_, index) =>
      normalizeCard({
        name: `${prefix} ${index}`,
        attack: 0,
        defense: 0,
        type: 'Item',
        effect: 'Heal 1.',
      }),
    );
  }

  function battleWithClassCard(classId?: string): {
    state: GameState;
    classCard: Card;
  } {
    const classCard = normalizeCard({
      name: 'Class Blade',
      attack: 1,
      defense: 1,
      type: 'Melee',
      effect: 'Assassin: gain 1 shield.',
    });
    const state = initBattle(
      [classCard, ...fillers('A', 20)],
      fillers('B', 21),
      classId,
    );
    const p1 = state.players[0]!;
    p1.deck.hand = [{ ...classCard }];
    p1.deck.drawPile = fillers('A2', 20);
    p1.deck.discardPile = [];
    state.players[1]!.deck.hand = fillers('C', 5);
    return { state, classCard };
  }

  it('fires the class bonus when the deck class matches', () => {
    const { state } = battleWithClassCard('assassin');
    const next = engine.playCard(state, state.players[0]!.id, 0);
    expect(next.players[0]!.shield ?? 0).toBe(1);
  });

  it('does not fire for a different class', () => {
    const { state } = battleWithClassCard('trickster');
    const next = engine.playCard(state, state.players[0]!.id, 0);
    expect(next.players[0]!.shield ?? 0).toBe(0);
  });

  it('does not fire when no class was chosen', () => {
    const { state } = battleWithClassCard(undefined);
    const next = engine.playCard(state, state.players[0]!.id, 0);
    expect(next.players[0]!.shield ?? 0).toBe(0);
  });
});
