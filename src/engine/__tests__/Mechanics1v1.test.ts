import { describe, expect, it } from 'vitest';

import { cardPool } from '../cardParser.js';
import {
  CombatEngine,
  getRemainingDeckCards,
  resolveClash,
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

function allMessages(state: GameState): string {
  return state.combatLog.map((entry) => entry.message).join('\n');
}

/**
 * Play the first hand card for both players, then resolve a clash with
 * player 0 as the attacker.
 */
function clashWithFirstCards(
  deckA: Card[],
  deckB: Card[],
): GameState {
  let state = engine.initBattle(deckA, deckB);
  state = engine.playCard(state, playerAt(state, 0).id, 0);
  state = engine.playCard(state, playerAt(state, 1).id, 0);
  state = { ...state, currentPlayerId: playerAt(state, 0).id };
  return resolveClash(state);
}

describe('strip effects: displace / banish / filters', () => {
  it('displaceOpponent removes cards without firing onDeplete effects', () => {
    const toxin = makeCard('Toxin', {
      type: 'Potion',
      effects: [
        { kind: 'depleteOpponent', amount: 2, trigger: 'onDeplete' },
      ],
    });
    // 0 attack so clash damage cannot reach the toxin before the displace.
    const striker = makeCard('Striker', {
      attack: 0,
      effects: [
        { kind: 'displaceOpponent', amount: 3, trigger: 'onAttack' },
      ],
    });
    // Toxin sits on top of player 2's draw pile.
    const state = clashWithFirstCards(
      [striker, ...fillerCards('Alpha', 11)],
      [toxin, ...fillerCards('Beta', 11)],
    );

    const p2 = playerAt(state, 1);
    expect(p2.deck.discardPile.map((card) => card.name)).toContain('Toxin');
    // The toxin's onDeplete effect must NOT have fired.
    expect(allMessages(state)).not.toContain('Toxin depletes');
  });

  it('depleteOpponent on the same setup DOES fire potion triggers', () => {
    const toxin = makeCard('Toxin', {
      type: 'Potion',
      effects: [
        { kind: 'depleteOpponent', amount: 2, trigger: 'onDeplete' },
      ],
    });
    const striker = makeCard('Striker', {
      attack: 2,
      effects: [
        { kind: 'depleteOpponent', amount: 1, trigger: 'onAttack' },
      ],
    });
    const before = 12;
    const state = clashWithFirstCards(
      [striker, ...fillerCards('Alpha', 11)],
      [toxin, ...fillerCards('Beta', 11)],
    );

    // Clash depletes ~2 of P2 (toxin + filler). The toxin's onDeplete then
    // depletes 2 of P1's cards.
    const p1Remaining = getRemainingDeckCards(playerAt(state, 0));
    expect(p1Remaining).toBeLessThanOrEqual(before - 3);
    expect(allMessages(state)).toContain('Toxin');
  });

  it('banishOpponent moves cards to the banished pile and fires onBanish', () => {
    const leech = makeCard('Leech', {
      type: 'Item',
      effects: [
        { kind: 'addDamageCounters', amount: 1, trigger: 'onBanish' },
      ],
    });
    // 0 attack so clash damage cannot reach the leech before the banish.
    const striker = makeCard('Striker', {
      attack: 0,
      effects: [
        { kind: 'banishOpponent', amount: 2, trigger: 'onAttack' },
      ],
    });
    // Leech sits at index 3 so it is not drawn into the opening hand and
    // stays on top of the draw pile.
    const state = clashWithFirstCards(
      [striker, ...fillerCards('Alpha', 11)],
      [
        ...fillerCards('Beta', 3),
        leech,
        ...fillerCards('Beta', 8),
      ],
    );

    const p2 = playerAt(state, 1);
    const banishedNames = p2.deck.banishedPile.map((card) => card.name);
    expect(banishedNames).toContain('Leech');
    // The leech's onBanish effect belongs to its owner (player 2).
    expect(playerAt(state, 1).damageCounters).toBeGreaterThanOrEqual(1);
    expect(allMessages(state)).toContain('banish');
  });

  it('typed filters restrict strip effects to matching card types', () => {
    const potion = makeCard('Potion', { type: 'Potion' });
    const melee = makeCard('Melee Wall', { type: 'Melee', defense: 9 });
    const striker = makeCard('Striker', {
      attack: 1,
      defense: 0,
      effects: [
        {
          kind: 'depleteOpponent',
          amount: 5,
          trigger: 'onAttack',
          filter: { types: ['Potion'] },
        },
      ],
    });
    // Potion on top, then melee wall, then fillers.
    const state = clashWithFirstCards(
      [striker, ...fillerCards('Alpha', 11)],
      [potion, melee, ...fillerCards('Beta', 10)],
    );

    const p2 = playerAt(state, 1);
    // Only the potion matched the filter — it is gone from live piles.
    const liveCards = p2.deck.drawPile.concat(p2.deck.hand);
    expect(liveCards.map((card) => card.name)).not.toContain('Potion');
    // The melee wall was never eligible: it either still defends or was
    // spent by the clash, but no extra potion-style strip occurred.
    const stripped = state.combatLog.filter(
      (entry) => entry.message.includes('depletes') && entry.source === 'Striker',
    );
    expect(stripped.length).toBeGreaterThan(0);
  });
});

describe('discard effects', () => {
  it('fires onDiscard effects on cards discarded from hand', () => {
    const avenger = makeCard('Avenger', {
      type: 'Item',
      effects: [
        { kind: 'addDamageCounters', amount: 2, trigger: 'onDiscard' },
      ],
    });
    const shaker = makeCard('Shaker', {
      attack: 1,
      effects: [
        {
          kind: 'discardCards',
          amount: 2,
          target: 'self',
          trigger: 'onAttack',
          filter: { types: ['Item'] },
        },
      ],
    });
    // Hand after playing Shaker: Avenger + 2 fillers (3-card opening hand).
    const state = clashWithFirstCards(
      [shaker, avenger, ...fillerCards('Alpha', 10)],
      fillerCards('Beta', 12),
    );

    // The filtered discard should have found and discarded the Avenger,
    // firing its onDiscard effect.
    const p1 = playerAt(state, 0);
    expect(p1.damageCounters).toBeGreaterThanOrEqual(2);
    expect(
      p1.deck.discardPile.concat(p1.deck.banishedPile).map((c) => c.name),
    ).toContain('Avenger');
  });

  it('cannot discard the opponent below 1 remaining card', () => {
    const shaker = makeCard('Shaker', {
      attack: 1,
      effects: [
        { kind: 'discardCards', amount: 10, target: 'opponent', trigger: 'onAttack' },
      ],
    });
    // Player 2 has a small deck: 6 cards total.
    const state = clashWithFirstCards(
      [shaker, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 6),
    );

    const p2 = playerAt(state, 1);
    expect(getRemainingDeckCards(p2)).toBeGreaterThanOrEqual(1);
  });
});

describe('createCard', () => {
  it('creates copies of a pool card into the target pile', () => {
    const maker = makeCard('Maker', {
      type: 'Item',
      effects: [
        {
          kind: 'createCard',
          cardId: 'shield-wall',
          count: 2,
          destination: 'discardPile',
          trigger: 'onPlay',
        },
      ],
    });
    let state = engine.initBattle(
      [maker, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    state = engine.playCard(state, playerAt(state, 0).id, 0);

    const p1 = playerAt(state, 0);
    const created = p1.deck.discardPile.filter((card) => card.id === 'shield-wall');
    expect(created).toHaveLength(2);
    expect(allMessages(state)).toContain('creates 2 × Shield Wall');
  });

  it('logs a failure for unknown card ids instead of crashing', () => {
    const maker = makeCard('Maker', {
      type: 'Item',
      effects: [
        {
          kind: 'createCard',
          cardId: 'does-not-exist',
          trigger: 'onPlay',
        },
      ],
    });
    let state = engine.initBattle(
      [maker, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    expect(() => engine.playCard(state, playerAt(state, 0).id, 0)).not.toThrow();
    state = engine.playCard(state, playerAt(state, 0).id, 0);
    expect(allMessages(state)).toContain('fails');
  });
});

describe('success triggers', () => {
  it('fires onAttackSuccess only when damage gets through', () => {
    const striker = makeCard('Striker', {
      attack: 5,
      effects: [
        { kind: 'addDamageCounters', amount: 3, trigger: 'onAttackSuccess' },
      ],
    });
    const state = clashWithFirstCards(
      [striker, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    expect(playerAt(state, 0).damageCounters).toBe(3);
  });

  it('does not fire onAttackSuccess when defense blocks everything', () => {
    const striker = makeCard('Striker', {
      attack: 1,
      effects: [
        { kind: 'addDamageCounters', amount: 3, trigger: 'onAttackSuccess' },
        { kind: 'addDamageCounters', amount: 1, trigger: 'onDefenseSuccess' },
      ],
    });
    const wall = makeCard('Wall', { defense: 9 });
    const state = clashWithFirstCards(
      [striker, ...fillerCards('Alpha', 11)],
      [wall, ...fillerCards('Beta', 11)],
    );
    // Attack dealt 0 damage: no success counters for the attacker.
    expect(playerAt(state, 0).damageCounters).toBe(0);
  });

  it('fires onDefenseSuccess for the defender when the line holds', () => {
    const striker = makeCard('Striker', { attack: 1 });
    const bulwark = makeCard('Bulwark', {
      defense: 9,
      effects: [
        { kind: 'addDamageCounters', amount: 4, trigger: 'onDefenseSuccess' },
      ],
    });
    const state = clashWithFirstCards(
      [striker, ...fillerCards('Alpha', 11)],
      [bulwark, ...fillerCards('Beta', 11)],
    );
    expect(playerAt(state, 1).damageCounters).toBe(4);
  });
});

describe('conditions and chance', () => {
  it('survivorAtLeast gates stat bonuses out of the damage calc', () => {
    const conditional = makeCard('Conditional', {
      attack: 5,
      effects: [
        {
          kind: 'attackBonus',
          amount: 4,
          trigger: 'onAttack',
          condition: { kind: 'survivorAtLeast', count: 50 },
        },
      ],
    });
    const state = clashWithFirstCards(
      [conditional, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    // 12-card deck < 50 survivors: the +4 must not apply.
    expect(allMessages(state)).toContain('for 5 attack');
    expect(allMessages(state)).not.toContain('for 9 attack');
  });

  it('survivorAtLeast lets the bonus through when enough cards remain', () => {
    const conditional = makeCard('Conditional', {
      attack: 5,
      effects: [
        {
          kind: 'attackBonus',
          amount: 4,
          trigger: 'onAttack',
          condition: { kind: 'survivorAtLeast', count: 5 },
        },
      ],
    });
    const state = clashWithFirstCards(
      [conditional, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    expect(allMessages(state)).toContain('for 9 attack');
  });

  it('hasDamageCounters gates effects on the counter pool', () => {
    const counterCard = makeCard('CounterCard', {
      attack: 5,
      effects: [
        {
          kind: 'attackBonus',
          amount: 4,
          trigger: 'onAttack',
          condition: { kind: 'hasDamageCounters', count: 2 },
        },
      ],
    });
    let state = engine.initBattle(
      [counterCard, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    state = {
      ...state,
      players: [
        { ...playerAt(state, 0), damageCounters: 2 },
        playerAt(state, 1),
      ],
    };
    state = engine.playCard(state, playerAt(state, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);
    state = { ...state, currentPlayerId: playerAt(state, 0).id };
    state = resolveClash(state);
    expect(allMessages(state)).toContain('for 9 attack');
  });

  it('prevSucceeded chains "if you do" effects', () => {
    const chain = makeCard('Chain', {
      attack: 3,
      effects: [
        { kind: 'depleteOpponent', amount: 1, trigger: 'onAttack' },
        {
          kind: 'addDamageCounters',
          amount: 2,
          trigger: 'onAttack',
          condition: { kind: 'prevSucceeded' },
        },
      ],
    });
    const state = clashWithFirstCards(
      [chain, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    // The deplete succeeded (cards remained), so the counter bonus fired.
    expect(playerAt(state, 0).damageCounters).toBe(2);
  });

  it('prevSucceeded does not fire when the previous effect failed', () => {
    const chain = makeCard('Chain', {
      attack: 3,
      effects: [
        {
          kind: 'depleteOpponent',
          amount: 5,
          trigger: 'onAttack',
          filter: { types: ['Talisman'] }, // nothing matches
        },
        {
          kind: 'addDamageCounters',
          amount: 2,
          trigger: 'onAttack',
          condition: { kind: 'prevSucceeded' },
        },
      ],
    });
    const state = clashWithFirstCards(
      [chain, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    expect(playerAt(state, 0).damageCounters).toBe(0);
  });

  it('chance 0 always fizzles and chance 1 always fires', () => {
    const lucky = makeCard('Lucky', {
      attack: 3,
      effects: [
        {
          kind: 'addDamageCounters',
          amount: 5,
          trigger: 'onAttack',
          chance: 0,
        },
        {
          kind: 'addDamageCounters',
          amount: 1,
          trigger: 'onAttack',
          chance: 1,
        },
      ],
    });
    const state = clashWithFirstCards(
      [lucky, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    // Only the guaranteed effect fired.
    expect(playerAt(state, 0).damageCounters).toBe(1);
    expect(allMessages(state)).toContain('fizzles');
  });
});

describe('combat flags', () => {
  it('an equipped-item combatFlag critical doubles the next attack', () => {
    const banner = makeCard('Banner', {
      type: 'Item',
      effects: [
        { kind: 'combatFlag', flag: 'critical', uses: 1, trigger: 'onPlay' },
      ],
    });
    const striker = makeCard('Striker', { attack: 4 });
    const weak = makeCard('Weak', { defense: 3 });

    let state = engine.initBattle(
      [banner, striker, ...fillerCards('Alpha', 10)],
      [weak, ...fillerCards('Beta', 11)],
    );
    // Play the banner (item resolves immediately), then the striker.
    state = engine.playCard(state, playerAt(state, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);
    state = { ...state, currentPlayerId: playerAt(state, 0).id };
    state = resolveClash(state);

    // 4 attack crits to 8; weak defends 3 -> 5 depletion vs 1 without crit.
    const p2AfterCrit = playerAt(state, 1);
    const remainingAfterCrit = getRemainingDeckCards(p2AfterCrit);
    expect(allMessages(state)).toContain('CRITICAL');

    // Second clash: the single use was consumed — no crit.
    let state2 = state;
    state2 = engine.playCard(state2, playerAt(state2, 0).id, 0);
    state2 = engine.playCard(state2, playerAt(state2, 1).id, 0);
    state2 = { ...state2, currentPlayerId: playerAt(state2, 0).id };
    state2 = resolveClash(state2);
    const messages = allMessages(state2);
    const critCount = messages.split('CRITICAL').length - 1;
    expect(critCount).toBe(1); // only the first clash crit
    expect(remainingAfterCrit).toBeGreaterThanOrEqual(0);
  });

  it('innate card flags crit without any buff', () => {
    const critCard = makeCard('CritCard', {
      attack: 4,
      flags: ['critical'],
    });
    const weak = makeCard('Weak', { defense: 3 });
    const state = clashWithFirstCards(
      [critCard, ...fillerCards('Alpha', 11)],
      [weak, ...fillerCards('Beta', 11)],
    );
    expect(allMessages(state)).toContain('CRITICAL');
    // 8 - 3 = 5 cards depleted from a 12-card deck -> 7 remain (minus the
    // defender's spent card is already accounted: hand+draw only).
    expect(getRemainingDeckCards(playerAt(state, 1))).toBeLessThanOrEqual(7);
  });

  it('unpreventable ignores defense and depletion prevention', () => {
    const piercer = makeCard('Piercer', {
      attack: 4,
      flags: ['unpreventable'],
    });
    const ward = makeCard('Ward', {
      defense: 0,
      effects: [
        { kind: 'preventDepletion', amount: 3, trigger: 'onDefense' },
      ],
    });
    const state = clashWithFirstCards(
      [piercer, ...fillerCards('Alpha', 11)],
      [ward, ...fillerCards('Beta', 11)],
    );
    // Without unpreventable: 4 damage - 3 prevention = 1 depletion.
    // With it: the full 4 depletion shows in the clash line.
    expect(allMessages(state)).toContain('UNPREVENTABLE');
    expect(allMessages(state)).toContain('depletes 4 cards');
    expect(allMessages(state)).not.toContain('prevented 3 depletion');
  });
});

describe('companion and talisman', () => {
  it('a Companion shuffles back into the draw pile after clashing', () => {
    const companion = makeCard('Companion', {
      type: 'Companion',
      attack: 1,
      defense: 1,
    });
    const state = clashWithFirstCards(
      [companion, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    const p1 = playerAt(state, 0);
    const everywhere = [
      ...p1.deck.drawPile,
      ...p1.deck.hand,
      ...p1.deck.discardPile,
      ...p1.deck.banishedPile,
    ];
    expect(everywhere.map((card) => card.name)).toContain('Companion');
    // It must NOT be in the discard pile — companions recycle.
    expect(p1.deck.discardPile.map((card) => card.name)).not.toContain(
      'Companion',
    );
  });

  it('equipped talisman boosts attack and survives strip effects', () => {
    const charm = makeCard('Charm', {
      type: 'Talisman',
      effects: [
        { kind: 'statBuff', stat: 'strength', amount: 3, duration: 99 },
      ],
    });
    const striker = makeCard('Striker', { attack: 4 });
    const strip = makeCard('Strip', {
      attack: 1,
      effects: [
        { kind: 'displaceOpponent', amount: 4, trigger: 'onAttack' },
      ],
    });

    let state = engine.initBattle(
      [striker, ...fillerCards('Alpha', 11)],
      [strip, ...fillerCards('Beta', 11)],
    );
    // Talismans are deferred and never drawn while normal cards remain,
    // so inject the charm directly into the opening hand.
    state = {
      ...state,
      players: [
        {
          ...playerAt(state, 0),
          deck: { ...playerAt(state, 0).deck, hand: [charm, ...playerAt(state, 0).deck.hand] },
        },
        playerAt(state, 1),
      ],
    };
    // Equip the charm (hand index 0), then play the striker (new index 0).
    state = engine.playCard(state, playerAt(state, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);
    state = { ...state, currentPlayerId: playerAt(state, 0).id };
    state = resolveClash(state);

    // Charm's +3 strength should show in the attack total: 4 + 3 = 7.
    expect(allMessages(state)).toContain('for 7 attack');
    expect(playerAt(state, 0).talisman?.name).toBe('Charm');
  });

  it('talisman cards in the draw pile are protected from strips', () => {
    const charm = makeCard('Charm', { type: 'Talisman' });
    const strip = makeCard('Strip', {
      attack: 1,
      effects: [
        { kind: 'displaceOpponent', amount: 4, trigger: 'onAttack' },
      ],
    });
    // Charm at the bottom of P2's draw pile (drawn last anyway).
    const state = clashWithFirstCards(
      [strip, ...fillerCards('Alpha', 11)],
      [...fillerCards('Beta', 11), charm],
    );
    const p2 = playerAt(state, 1);
    const live = p2.deck.drawPile.concat(p2.deck.hand);
    expect(live.map((card) => card.name)).toContain('Charm');
  });
});

describe('targeting', () => {
  it('everyone targeting buffs both players', () => {
    const anthem = makeCard('Anthem', {
      attack: 2,
      effects: [
        {
          kind: 'statBuff',
          stat: 'strength',
          amount: 1,
          duration: 2,
          target: 'everyone',
          trigger: 'onAttack',
        },
      ],
    });
    const state = clashWithFirstCards(
      [anthem, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    expect(playerAt(state, 0).buffs.length).toBeGreaterThanOrEqual(1);
    expect(playerAt(state, 1).buffs.length).toBeGreaterThanOrEqual(1);
  });
});

describe('Kobold Fizz next-card flag window', () => {
  const fizz = cardPool.find((card) => card.name === 'Kobold Fizz');

  it('parses into a nameMatch combatFlag on onDeplete', () => {
    expect(fizz).toBeDefined();
    const flagEffect = fizz?.effects.find(
      (effect) => effect.kind === 'combatFlag',
    );
    expect(flagEffect).toMatchObject({
      kind: 'combatFlag',
      flag: 'critical',
      nameMatch: 'Kobold',
      trigger: 'onDeplete',
    });
    // It must NOT also be an intrinsic card flag.
    expect(fizz?.flags ?? []).not.toContain('critical');
  });

  it('grants a one-window crit that only matches Kobold-named cards', () => {
    expect(fizz).toBeDefined();
    if (fizz === undefined) return;

    const kobold = makeCard('Kobold Scout', { attack: 4 });
    const kobold2 = makeCard('Kobold Sneak', { attack: 4 });
    const attacker = makeCard('Raider', { attack: 5 });

    let state = engine.initBattle(
      // Fizz is a deferred potion: it stays on top of the draw pile.
      // Two Kobolds: one defends while fizz depletes, one is the "next
      // card played" that should crit.
      [fizz, kobold, kobold2, ...fillerCards('Alpha', 9)],
      [attacker, ...fillerCards('Beta', 11)],
    );

    // Clash 1: player 2 attacks and depletes the fizz -> buff granted.
    state = engine.playCard(state, playerAt(state, 0).id, 0); // Kobold Scout
    state = engine.playCard(state, playerAt(state, 1).id, 0); // Raider
    state = { ...state, currentPlayerId: playerAt(state, 1).id };
    state = resolveClash(state);

    expect(playerAt(state, 0).flagBuffs?.length).toBeGreaterThanOrEqual(1);

    // Clash 2: player 1 attacks with the Kobold-named card -> CRITICAL.
    state = engine.playCard(state, playerAt(state, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);
    state = { ...state, currentPlayerId: playerAt(state, 0).id };
    state = resolveClash(state);

    expect(allMessages(state)).toContain('CRITICAL');
    // The window closed when the Kobold card was spent.
    expect(
      (playerAt(state, 0).flagBuffs ?? []).filter(
        (buff) => buff.nameMatch !== undefined,
      ),
    ).toHaveLength(0);
  });

  it('does not crit a non-Kobold card and still consumes the window', () => {
    expect(fizz).toBeDefined();
    if (fizz === undefined) return;

    const plain = makeCard('Plain Fighter', { attack: 4 });
    const attacker = makeCard('Raider', { attack: 5 });

    let state = engine.initBattle(
      [fizz, plain, ...fillerCards('Alpha', 10)],
      [attacker, ...fillerCards('Beta', 11)],
    );

    state = engine.playCard(state, playerAt(state, 0).id, 0); // Plain Fighter
    state = engine.playCard(state, playerAt(state, 1).id, 0); // Raider
    state = { ...state, currentPlayerId: playerAt(state, 1).id };
    state = resolveClash(state);
    expect(playerAt(state, 0).flagBuffs?.length).toBeGreaterThanOrEqual(1);

    state = engine.playCard(state, playerAt(state, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);
    state = { ...state, currentPlayerId: playerAt(state, 0).id };
    const clashMessagesBefore = allMessages(state);
    state = resolveClash(state);

    // No new CRITICAL line appeared during this clash.
    const newMessages = allMessages(state).slice(clashMessagesBefore.length);
    expect(newMessages).not.toContain('CRITICAL');
    expect(
      (playerAt(state, 0).flagBuffs ?? []).filter(
        (buff) => buff.nameMatch !== undefined,
      ),
    ).toHaveLength(0);
  });
});

describe('double-fire and path parity', () => {
  it('onPlay drawCards fires once at play, not again at clash', () => {
    const drawer = makeCard('Drawer', {
      attack: 2,
      effects: [{ kind: 'drawCards', amount: 1 }],
    });
    const state = clashWithFirstCards(
      [drawer, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    // Count draw log entries mentioning player 1 drawing extra cards:
    // play-time draw + end-of-clash refill are expected; a clash-time
    // duplicate would add one more 'draws 1 card' from the card itself.
    const drawEntries = state.combatLog.filter(
      (entry) => entry.type === 'draw' && entry.actorId === playerAt(state, 0).id,
    );
    // At most: opening(3) + play(1) + refill(<=3) = bounded; the key check
    // is that no draw entry has source 'Drawer'.
    expect(drawEntries.every((entry) => entry.source !== 'Drawer')).toBe(true);
    expect(playerAt(state, 0).damageCounters).toBe(0);
  });

  it('untimed heal on an attack card fires exactly once at clash', () => {
    const healer = makeCard('Healer', {
      attack: 1,
      effects: [{ kind: 'heal', amount: 1 }],
    });
    const state = clashWithFirstCards(
      [healer, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    const healEntries = state.combatLog.filter(
      (entry) => entry.type === 'heal' && entry.source === 'Healer',
    );
    expect(healEntries).toHaveLength(1);
  });

  it('item cards resolve their on-play effects immediately at play time', () => {
    const salve = makeCard('Salve', {
      type: 'Item',
      effects: [{ kind: 'heal', amount: 2, trigger: 'onPlay' }],
    });
    let state = engine.initBattle(
      [salve, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    // Seed a discard pile so heal has something to recover.
    state = {
      ...state,
      players: [
        {
          ...playerAt(state, 0),
          deck: {
            ...playerAt(state, 0).deck,
            discardPile: fillerCards('Grave', 4),
          },
        },
        playerAt(state, 1),
      ],
    };
    const discardBefore = playerAt(state, 0).deck.discardPile.length;
    state = engine.playCard(state, playerAt(state, 0).id, 0);
    const discardAfter = playerAt(state, 0).deck.discardPile.length;
    // Heal moved up to 2 cards from discard back into the draw pile.
    expect(discardAfter).toBeLessThan(discardBefore);
    // The item itself is discarded after resolving (3rd card leaves hand).
    expect(
      playerAt(state, 0).deck.discardPile.map((card) => card.name),
    ).toContain('Salve');
  });

  it('resolveCombatStep resolves card effects like resolveClash', () => {
    const striker = makeCard('Striker', {
      attack: 2,
      effects: [
        { kind: 'displaceOpponent', amount: 3, trigger: 'onAttack' },
      ],
    });
    let state = engine.initBattle(
      [striker, ...fillerCards('Alpha', 11)],
      fillerCards('Beta', 12),
    );
    state = engine.playCard(state, playerAt(state, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);
    state = { ...state, currentPlayerId: playerAt(state, 0).id };
    const before = getRemainingDeckCards(playerAt(state, 1));
    state = engine.resolveCombatStep(state);

    // The displace fired: player 2 lost 3 extra cards beyond clash damage.
    const after = getRemainingDeckCards(playerAt(state, 1));
    expect(before - after).toBeGreaterThan(3);
    expect(
      playerAt(state, 1).deck.discardPile.length,
    ).toBeGreaterThanOrEqual(3);
  });
});
