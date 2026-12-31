import { describe, expect, it } from 'vitest';

import {
  CombatEngine,
  getRemainingDeckCards,
  STARTING_HAND_SIZE,
} from '../CombatEngine.js';
import type { Card, GameState, PlayerState } from '../types.js';

const engine = new CombatEngine();
let nextCardNumber = 1;

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

function makeCard(name: string, overrides: Partial<Card> = {}): Card {
  const uniqueId = `${slug(name)}-${nextCardNumber}`;
  nextCardNumber += 1;

  return {
    id: uniqueId,
    name,
    type: 'Melee',
    attack: 0,
    defense: 0,
    cost: 1,
    delay: 0,
    rarity: 'Common',
    element: 'Physical',
    effects: [],
    ...overrides,
  };
}

function fillerCards(prefix: string, count: number): Card[] {
  return Array.from({ length: count }, (_, index) =>
    makeCard(`${prefix} Filler ${index + 1}`),
  );
}

function playerAt(state: GameState, index: 0 | 1): PlayerState {
  const player = state.players[index];
  if (player === undefined) {
    throw new Error(`Missing player at index ${index}`);
  }
  return player;
}

function combatMessages(state: GameState): string {
  return state.combatLog
    .filter((entry) => entry.type === 'combat')
    .map((entry) => entry.message)
    .join('\n');
}

describe('CombatEngine initialization', () => {
  it('creates a deterministic state and draws opening hands without mutating input decks', () => {
    const deckA = fillerCards('Alpha', 12);
    const deckB = fillerCards('Beta', 12);
    const deckALength = deckA.length;
    const deckBLength = deckB.length;

    const state = engine.initBattle(deckA, deckB);
    const repeated = engine.initBattle(deckA, deckB);

    expect(deckA).toHaveLength(deckALength);
    expect(deckB).toHaveLength(deckBLength);
    expect(state).toEqual(repeated);
    expect(playerAt(state, 0).deck.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(playerAt(state, 1).deck.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(playerAt(state, 0).deck.drawPile).toHaveLength(12 - STARTING_HAND_SIZE);
    expect(state.currentPlayerId).toBe(playerAt(state, 0).id);
    expect(state.combatLog[0]?.message).toContain('Battle started');
  });

  it('rejects an out-of-range hand index', () => {
    const state = engine.initBattle(fillerCards('Alpha', 8), fillerCards('Beta', 8));

    expect(() => engine.playCard(state, playerAt(state, 0).id, 99)).toThrow(RangeError);
    expect(() => engine.playCard(state, 'not-a-player', 0)).toThrow(/Unknown player/);
  });

  it('does not mutate the input state when playing or resolving a card', () => {
    const strike = makeCard('Strike', { attack: 4 });
    const state = engine.initBattle(
      [strike, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    const beforeHand = [...playerAt(state, 0).deck.hand];

    const played = engine.playCard(state, playerAt(state, 0).id, 0);
    const resolved = engine.resolveCombatStep(played);

    expect(playerAt(state, 0).activeCard).toBeNull();
    expect(playerAt(state, 0).deck.hand).toEqual(beforeHand);
    expect(playerAt(played, 0).activeCard?.card.name).toBe('Strike');
    expect(playerAt(resolved, 0).activeCard).toBeNull();
    expect(resolved).not.toBe(played);
  });
});

describe('combat resolution and depletion', () => {
  it('depletes exactly attack minus defense cards', () => {
    const strike = makeCard('Strike', { attack: 4, defense: 0 });
    const guard = makeCard('Guard', { attack: 1, defense: 2 });
    const initial = engine.initBattle(
      [strike, ...fillerCards('Alpha', 11)],
      [guard, ...fillerCards('Beta', 11)],
    );

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);

    const defenderBefore = playerAt(state, 1);
    const drawPileBefore = defenderBefore.deck.drawPile.length;
    const remainingBefore = getRemainingDeckCards(defenderBefore);

    state = engine.resolveCombatStep(state);

    const defenderAfter = playerAt(state, 1);
    // The second card leaving the draw pile is the defender's draw as the
    // next attacker; the two cards in the discard pile are the depletion.
    expect(defenderAfter.deck.drawPile).toHaveLength(drawPileBefore - 2 - 1);
    expect(defenderAfter.deck.discardPile).toHaveLength(2);
    expect(getRemainingDeckCards(defenderAfter)).toBe(remainingBefore - 2);
    expect(combatMessages(state)).toContain(
      'Player 1 attacks with Strike for 4 attack. Player 2 blocks 2, depletes 2 cards.',
    );
    expect(playerAt(state, 0).deck.discardPile.map((card) => card.name)).toContain(
      'Strike',
    );
  });

  it('deals full attack damage when the defender has no active card', () => {
    const strike = makeCard('Strike', { attack: 3 });
    const initial = engine.initBattle(
      [strike, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    const remainingBefore = getRemainingDeckCards(playerAt(state, 1));

    state = engine.resolveCombatStep(state);

    expect(playerAt(state, 1).deck.discardPile).toHaveLength(3);
    expect(getRemainingDeckCards(playerAt(state, 1))).toBe(remainingBefore - 3);
    expect(combatMessages(state)).toContain('blocks 0, depletes 3 cards');
  });

  it('passes and advances the attacker when no active card has been played', () => {
    const initial = engine.initBattle(fillerCards('Alpha', 8), fillerCards('Beta', 8));
    const playerTwo = playerAt(initial, 1);

    const state = engine.resolveCombatStep(initial);

    expect(combatMessages(state)).toContain('Player 1 has no active card and passes.');
    expect(state.currentPlayerId).toBe(playerTwo.id);
    expect(playerAt(state, 1).deck.hand).toHaveLength(STARTING_HAND_SIZE + 1);
    expect(playerAt(state, 1).deck.drawPile).toHaveLength(8 - STARTING_HAND_SIZE - 1);
  });

  it('ticks a delayed attack before it can resolve on a later step', () => {
    const slowBlow = makeCard('Slow Blow', { attack: 6, delay: 1 });
    const initial = engine.initBattle(
      [slowBlow, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    state = engine.resolveCombatStep(state);

    expect(playerAt(state, 0).activeCard?.delayRemaining).toBe(0);
    expect(playerAt(state, 1).deck.discardPile).toHaveLength(0);
    expect(combatMessages(state)).toContain('is charging (0 delay remaining)');

    // Player 2 passes, returning the attack to Player 1 with the now-ready card.
    state = engine.resolveCombatStep(state);
    state = engine.resolveCombatStep(state);

    expect(playerAt(state, 1).deck.discardPile.length).toBeGreaterThan(0);
    expect(combatMessages(state)).toContain('attacks with Slow Blow');
  });
});

describe('talisman passive effects', () => {
  it('applies an equipped talisman attack bonus during combat', () => {
    const dragonTalisman = makeCard('Dragon Talisman', {
      type: 'Talisman',
      effects: [{ kind: 'attackBonus', amount: 2, trigger: 'passive' }],
    });
    const strike = makeCard('Strike', { attack: 3 });
    const guard = makeCard('Guard', { attack: 1, defense: 1 });
    const initial = engine.initBattle(
      [dragonTalisman, strike, ...fillerCards('Alpha', 11)],
      [guard, ...fillerCards('Beta', 11)],
    );

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);

    expect(playerAt(state, 0).talisman?.name).toBe('Dragon Talisman');
    expect(state.combatLog.map((entry) => entry.message).join('\n')).toContain(
      'equips Dragon Talisman. Passive effects: +2 attack.',
    );

    state = engine.resolveCombatStep(state);

    // Strike 3 + talisman 2 - Guard defense 1 = 4 purely depleted cards.
    // The draw pile loses one additional card to the defender's next-attacker draw.
    expect(playerAt(state, 1).deck.drawPile).toHaveLength(7 - 4 - 1);
    expect(playerAt(state, 1).deck.discardPile).toHaveLength(4);
    expect(combatMessages(state)).toContain('talisman attack +2');
    expect(combatMessages(state)).toContain('depletes 4 cards');
    expect(playerAt(state, 0).talisman?.name).toBe('Dragon Talisman');
  });

  it('applies an equipped talisman defense bonus while blocking', () => {
    const strike = makeCard('Strike', { attack: 5 });
    const guard = makeCard('Guard', { attack: 1, defense: 1 });
    const aegisTalisman = makeCard('Aegis Talisman', {
      type: 'Talisman',
      effects: [{ kind: 'defenseBonus', amount: 2, trigger: 'passive' }],
    });
    const initial = engine.initBattle(
      [strike, ...fillerCards('Alpha', 11)],
      [guard, aegisTalisman, ...fillerCards('Beta', 10)],
    );

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0); // Guard
    state = engine.playCard(state, playerAt(state, 1).id, 0); // Aegis, now first in hand

    state = engine.resolveCombatStep(state);

    // Strike 5 - (Guard 1 + talisman 2) = 2 depleted cards.
    expect(playerAt(state, 1).deck.discardPile).toHaveLength(2);
    expect(combatMessages(state)).toContain('talisman defense +2');
    expect(combatMessages(state)).toContain('depletes 2 cards');
  });

  it('expends damage counters for talisman counter-damage', () => {
    const counterweight = makeCard('Counterweight Charm', {
      type: 'Talisman',
      effects: [
        { kind: 'addDamageCounters', amount: 2, trigger: 'onPlay' },
        { kind: 'damagePerCounter', amount: 1, trigger: 'onAttack' },
      ],
    });
    const strike = makeCard('Strike', { attack: 3 });
    const initial = engine.initBattle(
      [counterweight, strike, ...fillerCards('Alpha', 10)],
      fillerCards('Beta', 12),
    );

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    expect(playerAt(state, 0).damageCounters).toBe(2);

    state = engine.playCard(state, playerAt(state, 0).id, 0);
    state = engine.resolveCombatStep(state);

    // Strike 3 + 2 expended counters = 5 damage against no active defense.
    expect(playerAt(state, 1).deck.discardPile).toHaveLength(5);
    expect(playerAt(state, 0).damageCounters).toBe(0);
    expect(combatMessages(state)).toContain('damage counter');
  });
});

describe('victory conditions', () => {
  it('ends the battle when damage depletes the defender\u2019s last remaining deck cards', () => {
    const heavyBlow = makeCard('Heavy Blow', { attack: 10 });
    const blocker = makeCard('Blocker', { attack: 0, defense: 0 });
    const initial = engine.initBattle(
      [heavyBlow, ...fillerCards('Alpha', 5)],
      [blocker, ...fillerCards('Beta', 5)],
    );

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);

    expect(getRemainingDeckCards(playerAt(state, 1))).toBe(5);
    state = engine.resolveCombatStep(state);

    expect(playerAt(state, 1).deck.drawPile).toHaveLength(0);
    expect(playerAt(state, 1).deck.hand).toHaveLength(0);
    expect(playerAt(state, 1).deck.discardPile).toHaveLength(5);
    expect(state.phase).toBe('ended');
    expect(state.winnerId).toBe(playerAt(state, 0).id);
    expect(state.loserId).toBe(playerAt(state, 1).id);
    expect(state.combatLog.at(-1)?.message).toContain("Player 2's deck is depleted");
  });

  it('declares a winner from checkGameOver when a remaining deck reaches zero', () => {
    const initial = engine.initBattle(fillerCards('Alpha', 10), fillerCards('Beta', 10));
    const manualState = structuredClone(initial);
    playerAt(manualState, 1).deck.drawPile = [];
    playerAt(manualState, 1).deck.hand = [];

    const ended = engine.checkGameOver(manualState);

    expect(ended.phase).toBe('ended');
    expect(ended.winnerId).toBe(playerAt(ended, 0).id);
    expect(ended.loserId).toBe(playerAt(ended, 1).id);
  });
});

describe('instant cards', () => {
  it('resolves an item draw effect and discards the item', () => {
    const ration = makeCard('Field Ration', {
      type: 'Item',
      effects: [{ kind: 'drawCards', amount: 1, trigger: 'onPlay' }],
    });
    const initial = engine.initBattle(
      [ration, ...fillerCards('Alpha', 7)],
      fillerCards('Beta', 8),
    );

    const state = engine.playCard(initial, playerAt(initial, 0).id, 0);

    expect(playerAt(state, 0).deck.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(playerAt(state, 0).deck.discardPile.map((card) => card.name)).toContain(
      'Field Ration',
    );
    expect(state.combatLog.map((entry) => entry.message).join('\n')).toContain(
      'discards Field Ration after resolving its effect',
    );
  });
});
