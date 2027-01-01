import { describe, expect, it } from 'vitest';

import {
  CombatEngine,
  getRemainingDeckCards,
  resolveClash,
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
    // The opening attacker is chosen pseudo-randomly from the deck hash.
    expect([playerAt(state, 0).id, playerAt(state, 1).id]).toContain(
      state.currentPlayerId,
    );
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
    const resolved = engine.resolveCombatStep({
      ...played,
      currentPlayerId: playerAt(played, 0).id,
    });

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

    state = engine.resolveCombatStep({
      ...state,
      currentPlayerId: playerAt(state, 0).id,
    });

    const defenderAfter = playerAt(state, 1);
    // The second card leaving the draw pile is the defender's draw as the
    // next attacker; the two cards in the discard pile are the depletion.
    expect(defenderAfter.deck.drawPile).toHaveLength(drawPileBefore - 2 - 1);
    // Two depleted cards plus the defender's spent Guard.
    expect(defenderAfter.deck.discardPile).toHaveLength(3);
    expect(defenderAfter.deck.discardPile.map((card) => card.name)).toContain('Guard');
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

    state = engine.resolveCombatStep({
      ...state,
      currentPlayerId: playerAt(state, 0).id,
    });

    expect(playerAt(state, 1).deck.discardPile).toHaveLength(3);
    expect(getRemainingDeckCards(playerAt(state, 1))).toBe(remainingBefore - 3);
    expect(combatMessages(state)).toContain('blocks 0, depletes 3 cards');
  });

  it('returns a replaced active card to the hand when swapping', () => {
    const first = makeCard('First Strike', { attack: 3 });
    const second = makeCard('Second Strike', { attack: 4 });
    const initial = engine.initBattle(
      [first, second, ...fillerCards('Alpha', 10)],
      fillerCards('Beta', 12),
    );

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 0).id, 0);

    const player = playerAt(state, 0);
    expect(player.activeCard?.card.name).toBe('Second Strike');
    expect(player.deck.hand.map((card) => card.name)).toContain('First Strike');
    expect(player.deck.discardPile).toHaveLength(0);
  });

  it('discards both clashing cards after combat resolves', () => {
    const strike = makeCard('Strike', { attack: 4 });
    const guard = makeCard('Guard', { attack: 1, defense: 2 });
    const initial = engine.initBattle(
      [strike, ...fillerCards('Alpha', 11)],
      [guard, ...fillerCards('Beta', 11)],
    );

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);
    state = engine.resolveCombatStep(state);

    expect(playerAt(state, 0).activeCard).toBeNull();
    expect(playerAt(state, 1).activeCard).toBeNull();
    expect(playerAt(state, 0).deck.discardPile.map((card) => card.name)).toContain('Strike');
    expect(playerAt(state, 1).deck.discardPile.map((card) => card.name)).toContain('Guard');
  });

  it('auto-plays the top hand card when the attacker committed none', () => {
    const initial = engine.initBattle(fillerCards('Alpha', 8), fillerCards('Beta', 8));
    const playerTwo = playerAt(initial, 1);

    const state = engine.resolveCombatStep({
      ...initial,
      currentPlayerId: playerAt(initial, 0).id,
    });

    // Cards must be played: the engine commits the first hand card, which
    // then clashes (0/0 fillers deal no damage) and is spent.
    expect(
      playerAt(state, 0).deck.discardPile.map((card) => card.name),
    ).toContain('Alpha Filler 1');
    expect(state.currentPlayerId).toBe(playerTwo.id);
    expect(playerAt(state, 1).deck.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(playerAt(state, 1).deck.drawPile).toHaveLength(8 - STARTING_HAND_SIZE);
  });

  it('ticks a delayed attack before it can resolve on a later step', () => {
    const slowBlow = makeCard('Slow Blow', { attack: 6, delay: 1 });
    const p2Delay = makeCard('P2 Delay', { attack: 1, defense: 1, delay: 1 });
    const initial = engine.initBattle(
      [slowBlow, ...fillerCards('Alpha', 11)],
      [p2Delay, ...fillerCards('Beta', 11)],
    );

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    state = engine.resolveCombatStep({
      ...state,
      currentPlayerId: playerAt(state, 0).id,
    });

    expect(playerAt(state, 0).activeCard?.delayRemaining).toBe(0);
    expect(playerAt(state, 1).deck.discardPile).toHaveLength(0);
    expect(combatMessages(state)).toContain('is charging (0 delay remaining)');

    // Cards must be played: Player 2 auto-commits its delayed card, which
    // is still charging — so no clash happens and Slow Blow survives to
    // attack on the next step.
    state = engine.resolveCombatStep(state);
    state = engine.resolveCombatStep(state);

    expect(playerAt(state, 1).deck.discardPile.length).toBeGreaterThan(0);
    expect(combatMessages(state)).toContain('attacks with Slow Blow');
  });
});

describe('potions', () => {
  function toxin(): Card {
    return makeCard('Amnesia Toxin', {
      type: 'Potion',
      effects: [{ kind: 'depleteOpponent', amount: 2, trigger: 'onDeplete' }],
    });
  }

  function cureAll(): Card {
    return makeCard('Minor Cure-All', {
      type: 'Potion',
      effects: [{ kind: 'heal', amount: 2, trigger: 'onDeplete' }],
    });
  }

  it('can be played into the clash slot using its stats without triggering', () => {
    const crafted = engine.initBattle(fillerCards('Alpha', 8), fillerCards('Beta', 8));
    const withPotion = structuredClone(crafted);
    const enemy = playerAt(withPotion, 1);
    enemy.deck.hand = [toxin()];

    const state = engine.playCard(withPotion, enemy.id, 0);

    // The potion occupies the active slot like any attack card; its
    // on-deplete effect does not fire on play.
    expect(playerAt(state, 1).activeCard?.card.name).toBe('Amnesia Toxin');
    expect(playerAt(state, 1).deck.discardPile).toHaveLength(0);
    expect(state.combatLog.map((entry) => entry.message).join('\n')).not.toContain(
      'Amnesia Toxin triggers',
    );
  });

  it('is not drawn while normal cards remain in the draw pile', () => {
    const charm = makeCard('Lucky Charm', { type: 'Talisman' });
    const initial = engine.initBattle(
      [toxin(), charm, ...fillerCards('Alpha', 10)],
      fillerCards('Beta', 12),
    );

    const player = playerAt(initial, 0);
    expect(player.deck.hand.every((card) => card.type === 'Melee')).toBe(true);
    expect(player.deck.drawPile[0]?.type).toBe('Potion');
    expect(player.deck.drawPile[1]?.type).toBe('Talisman');
  });

  it('keeps potions out of the opening hand but draws them once only specials remain', () => {
    const initial = engine.initBattle(
      [toxin(), toxin(), makeCard('Jab'), makeCard('Block')],
      fillerCards('Beta', 8),
    );

    // Only two non-potion cards exist, so the opening hand is short.
    const player = playerAt(initial, 0);
    expect(player.deck.hand).toHaveLength(2);
    expect(player.deck.hand.every((card) => card.type !== 'Potion')).toBe(true);
    expect(player.deck.drawPile.every((card) => card.type === 'Potion')).toBe(true);

    // Cards must be played: Player 1 auto-commits 'Jab', both cards clash
    // and are spent, and the refill now draws a potion because nothing but
    // potions remains in the draw pile.
    const state = resolveClash(initial);
    const after = playerAt(state, 0);
    expect(after.deck.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(after.deck.hand.filter((card) => card.type === 'Potion')).toHaveLength(2);
  });

  it('triggers its effect when depleted from the draw pile', () => {
    const nuke = makeCard('Nuke', { attack: 5 });
    const initial = engine.initBattle(
      [nuke, ...fillerCards('Alpha', 11)],
      [toxin(), ...fillerCards('Beta', 11)],
    );

    // The toxin sits on top of Player 2's draw pile thanks to the draw rule.
    expect(playerAt(initial, 1).deck.drawPile[0]?.name).toBe('Amnesia Toxin');

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);
    state = { ...state, currentPlayerId: playerAt(state, 0).id };

    const playerBefore = getRemainingDeckCards(playerAt(state, 0));
    state = resolveClash(state);

    const messages = state.combatLog.map((entry) => entry.message).join('\n');
    expect(messages).toContain('Amnesia Toxin');
    expect(messages).toContain("depletes 2 of Player 1's cards");
    // The toxin itself was depleted, and its effect cost Player 1 two cards.
    expect(playerAt(state, 1).deck.discardPile.map((card) => card.name)).toContain(
      'Amnesia Toxin',
    );
    expect(getRemainingDeckCards(playerAt(state, 0))).toBe(playerBefore - 2);
  });

  it('logs chained depletions in causal order: clash, then each trigger', () => {
    const nuke = makeCard('Nuke', { attack: 5 });
    // Both draw piles start with a toxin, so the clash depletes Player 2's
    // toxin, which depletes Player 1's toxin, which depletes Player 2 again.
    const initial = engine.initBattle(
      [toxin(), nuke, ...fillerCards('Alpha', 10)],
      [toxin(), ...fillerCards('Beta', 11)],
    );

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);
    state = { ...state, currentPlayerId: playerAt(state, 0).id };
    state = resolveClash(state);

    const p1 = playerAt(state, 0);
    const p2 = playerAt(state, 1);
    const depletionEntries = state.combatLog.filter(
      (entry) => entry.type === 'depletion',
    );

    // Clash damage first, then Player 2's toxin hits Player 1, then
    // Player 1's toxin (depleted by that) hits Player 2 back.
    expect(depletionEntries.map((entry) => entry.source)).toEqual([
      'Clash',
      'Amnesia Toxin',
      'Amnesia Toxin',
    ]);
    expect(depletionEntries.map((entry) => entry.targetId)).toEqual([
      p2.id,
      p1.id,
      p2.id,
    ]);
  });

  it('heals by shuffling random discard cards into the draw pile when depleted', () => {
    const jab = makeCard('Jab', { attack: 1 });
    const initial = engine.initBattle(
      [cureAll(), ...fillerCards('Alpha', 11)],
      [jab, ...fillerCards('Beta', 11)],
    );

    // Give Player 1 a populated discard pile, then make Player 2 the attacker
    // so the 1-damage jab depletes only the cure-all on top of Player 1's deck.
    const prepared = structuredClone(initial);
    const defender = playerAt(prepared, 0);
    defender.deck.discardPile = fillerCards('Grave', 4);
    // The cure-all is already on top of the draw pile (potions are deferred).

    let state = engine.playCard(prepared, playerAt(prepared, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);
    state = { ...state, currentPlayerId: playerAt(state, 1).id };
    state = resolveClash(state);

    const after = playerAt(state, 0);
    const healEntry = state.combatLog.find((entry) => entry.type === 'heal');
    expect(healEntry?.source).toBe('Minor Cure-All');
    expect(healEntry?.targetId).toBe(after.id);
    expect(healEntry?.message).toContain('heals 2 cards');

    // 4 grave cards + the depleted potion = 5 in discard; heal removes 2,
    // then the defender's spent clash card is discarded (+1) = 4.
    expect(after.deck.discardPile).toHaveLength(4);

    // The heal notification is logged after the main clash depletion.
    const depletionIndex = state.combatLog.findIndex(
      (entry) => entry.type === 'depletion' && entry.source === 'Clash',
    );
    const healIndex = state.combatLog.findIndex((entry) => entry.type === 'heal');
    expect(depletionIndex).toBeGreaterThanOrEqual(0);
    expect(healIndex).toBeGreaterThan(depletionIndex);
  });
});

describe('on-attack card effects', () => {
  function setupClash(
    attackerDeck: Card[],
    defenderDeck: Card[],
    defenderCardName = 'Wall',
  ): { state: GameState; attackerId: string; defenderId: string } {
    const initial = engine.initBattle(attackerDeck, defenderDeck);
    const attackerId = playerAt(initial, 0).id;
    const defenderId = playerAt(initial, 1).id;
    let state = engine.playCard(initial, attackerId, 0);
    const defenderIndex = playerAt(state, 1).deck.hand.findIndex(
      (card) => card.name === defenderCardName,
    );
    state = engine.playCard(state, defenderId, defenderIndex === -1 ? 0 : defenderIndex);
    state = { ...state, currentPlayerId: attackerId };
    return { state: resolveClash(state), attackerId, defenderId };
  }

  it('depletes the opponent when a card with depleteOpponent attacks', () => {
    const allOrNothing = makeCard('All or Nothing', {
      type: 'Ranged',
      attack: 4,
      defense: 1,
      effects: [{ kind: 'depleteOpponent', amount: 2, trigger: 'onAttack' }],
    });
    const wall = makeCard('Wall', { defense: 5 });

    const { state, defenderId } = setupClash(
      [allOrNothing, ...fillerCards('Alpha', 11)],
      [wall, ...fillerCards('Beta', 11)],
    );

    // The wall blocks all 4 attack, so only the card effect depletes.
    const entry = state.combatLog.find((log) => log.source === 'All or Nothing');
    expect(entry?.type).toBe('depletion');
    expect(entry?.targetId).toBe(defenderId);
    expect(entry?.message).toContain("depletes 2 of Player 2's cards");
  });

  it('heals the attacker when a card with heal attacks', () => {
    const catchYourBreath = makeCard('Catch Your Breath', {
      type: 'Melee',
      attack: 2,
      defense: 3,
      effects: [{ kind: 'heal', amount: 3, trigger: 'onAttack' }],
    });
    const wall = makeCard('Wall', { defense: 5 });

    const initial = engine.initBattle(
      [catchYourBreath, ...fillerCards('Alpha', 11)],
      [wall, ...fillerCards('Beta', 11)],
    );
    const prepared = structuredClone(initial);
    playerAt(prepared, 0).deck.discardPile = fillerCards('Grave', 5);

    const attackerId = playerAt(prepared, 0).id;
    const defenderId = playerAt(prepared, 1).id;
    let state = engine.playCard(prepared, attackerId, 0);
    const wallIndex = playerAt(state, 1).deck.hand.findIndex(
      (card) => card.name === 'Wall',
    );
    state = engine.playCard(state, defenderId, wallIndex === -1 ? 0 : wallIndex);
    state = { ...state, currentPlayerId: attackerId };
    state = resolveClash(state);

    const entry = state.combatLog.find((log) => log.source === 'Catch Your Breath');
    expect(entry?.type).toBe('heal');
    expect(entry?.targetId).toBe(attackerId);
    expect(entry?.message).toContain('heals 3 cards');
  });

  it('lets the defending card deplete the attacker (Barbed Plate)', () => {
    const blow = makeCard('Blow', { attack: 5 });
    const barbedPlate = makeCard('Barbed Plate', {
      type: 'Melee',
      defense: 3,
      effects: [{ kind: 'depleteOpponent', amount: 1, trigger: 'onDefense' }],
    });

    const { state, attackerId } = setupClash(
      [blow, ...fillerCards('Alpha', 11)],
      [barbedPlate, ...fillerCards('Beta', 11)],
      'Barbed Plate',
    );

    const entry = state.combatLog.find((log) => log.source === 'Barbed Plate');
    expect(entry?.type).toBe('depletion');
    expect(entry?.targetId).toBe(attackerId);
    expect(entry?.message).toContain("depletes 1 of Player 1's cards");
  });

  it('applies on-defense defenseBonus and preventDepletion to the defender', () => {
    const blow = makeCard('Blow', { attack: 6 });
    const shieldWall = makeCard('Shield Wall', {
      type: 'Melee',
      defense: 6,
      effects: [{ kind: 'defenseBonus', amount: 2, trigger: 'onDefense' }],
    });
    const stoneBulwark = makeCard('Stone Bulwark', {
      type: 'Melee',
      defense: 4,
      effects: [{ kind: 'preventDepletion', amount: 2, trigger: 'onDefense' }],
    });

    // Shield Wall: 6 defense + 2 bonus blocks the full 6 attack.
    let clash = setupClash(
      [blow, ...fillerCards('Alpha', 11)],
      [shieldWall, ...fillerCards('Beta', 11)],
      'Shield Wall',
    );
    expect(combatMessages(clash.state)).toContain('defense +2');

    // Stone Bulwark: 4 defense leaves 2 damage, but preventDepletion 2
    // absorbs it entirely.
    clash = setupClash(
      [blow, ...fillerCards('Alpha', 11)],
      [stoneBulwark, ...fillerCards('Beta', 11)],
      'Stone Bulwark',
    );
    const defender = playerAt(clash.state, 1);
    const defenderDepletions = clash.state.combatLog.filter(
      (entry) => entry.type === 'depletion' && entry.targetId === defender.id,
    );
    expect(defenderDepletions).toHaveLength(0);
  });
});

describe('clash roles', () => {
  it('only the designated attacker deals damage; roles alternate each clash', () => {
    const blow = makeCard('Blow', { attack: 5, defense: 1 });
    const riposte = makeCard('Riposte', { attack: 3, defense: 2 });
    const initial = engine.initBattle(
      [blow, ...fillerCards('Alpha', 11)],
      [riposte, ...fillerCards('Beta', 11)],
    );

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);
    // Force Player 1 to be the attacker for a deterministic assertion.
    state = { ...state, currentPlayerId: playerAt(state, 0).id };

    const playerBefore = getRemainingDeckCards(playerAt(state, 0));
    const enemyBefore = getRemainingDeckCards(playerAt(state, 1));
    const turnBefore = state.turnNumber;

    state = resolveClash(state);

    // Blow 5 - Riposte defense 2 = 3 depleted on the enemy. Riposte's
    // attack (3) and Blow's defense (1) never clash.
    expect(getRemainingDeckCards(playerAt(state, 1))).toBe(enemyBefore - 3);
    expect(getRemainingDeckCards(playerAt(state, 0))).toBe(playerBefore);
    expect(combatMessages(state)).toContain('attacks with Blow');
    expect(combatMessages(state)).not.toContain('attacks with Riposte');
    expect(playerAt(state, 0).activeCard).toBeNull();
    expect(playerAt(state, 1).activeCard).toBeNull();
    expect(playerAt(state, 0).deck.discardPile.map((card) => card.name)).toContain('Blow');
    expect(playerAt(state, 1).deck.discardPile.map((card) => card.name)).toContain('Riposte');
    // Roles alternate: Player 2 is the attacker next clash.
    expect(state.currentPlayerId).toBe(playerAt(state, 1).id);
    expect(state.turnNumber).toBe(turnBefore + 1);
    // Both players drew back up to the starting hand size.
    expect(playerAt(state, 0).deck.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(playerAt(state, 1).deck.hand).toHaveLength(STARTING_HAND_SIZE);
  });

  it('deals no damage when attack meets equal defense but still spends both cards', () => {
    const attack = makeCard('Attack', { attack: 5, defense: 0 });
    const defend = makeCard('Defend', { attack: 0, defense: 5 });
    const initial = engine.initBattle(
      [attack, ...fillerCards('Alpha', 11)],
      [defend, ...fillerCards('Beta', 11)],
    );

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);
    state = resolveClash(state);

    expect(playerAt(state, 0).deck.discardPile.map((card) => card.name)).toContain('Attack');
    expect(playerAt(state, 1).deck.discardPile.map((card) => card.name)).toContain('Defend');
    expect(combatMessages(state)).toContain('depletes 0 cards');
  });

  it('auto-plays and redraws when neither side committed a card', () => {
    const initial = engine.initBattle(fillerCards('Alpha', 8), fillerCards('Beta', 8));
    const turnBefore = initial.turnNumber;

    const state = resolveClash(initial);

    // Cards must be played: both fighters auto-commit their top hand card
    // and a real clash resolves instead of a pass.
    expect(state.phase).toBe('main');
    expect(state.turnNumber).toBe(turnBefore + 1);
    expect(combatMessages(state)).toContain('attacks with');
    expect(playerAt(state, 0).deck.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(playerAt(state, 1).deck.hand).toHaveLength(STARTING_HAND_SIZE);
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
    const base = engine.initBattle(
      fillerCards('Alpha', 12),
      fillerCards('Beta', 12),
    );
    // Talismans are deferred cards, so inject them into the opening hands.
    const initial = structuredClone(base);
    playerAt(initial, 0).deck.hand = [dragonTalisman, strike];
    playerAt(initial, 1).deck.hand = [guard];

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);

    expect(playerAt(state, 0).talisman?.name).toBe('Dragon Talisman');
    expect(state.combatLog.map((entry) => entry.message).join('\n')).toContain(
      'equips Dragon Talisman. Passive effects: +2 attack.',
    );

    state = engine.resolveCombatStep({
      ...state,
      currentPlayerId: playerAt(state, 0).id,
    });

    // Strike 3 + talisman 2 - Guard defense 1 = 4 purely depleted cards.
    // Player 2 draws back up to STARTING_HAND_SIZE after depletion, and the
    // spent Guard is discarded alongside them.
    expect(playerAt(state, 1).deck.discardPile).toHaveLength(5);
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
    const base = engine.initBattle(
      fillerCards('Alpha', 12),
      fillerCards('Beta', 12),
    );
    const initial = structuredClone(base);
    playerAt(initial, 0).deck.hand = [strike];
    playerAt(initial, 1).deck.hand = [guard, aegisTalisman];

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0); // Guard
    state = engine.playCard(state, playerAt(state, 1).id, 0); // Aegis, now first in hand

    state = engine.resolveCombatStep({
      ...state,
      currentPlayerId: playerAt(state, 0).id,
    });

    // Strike 5 - (Guard 1 + talisman 2) = 2 depleted cards, plus the spent Guard.
    expect(playerAt(state, 1).deck.discardPile).toHaveLength(3);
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
    const base = engine.initBattle(
      fillerCards('Alpha', 12),
      fillerCards('Beta', 12),
    );
    const initial = structuredClone(base);
    playerAt(initial, 0).deck.hand = [counterweight, strike];

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    expect(playerAt(state, 0).damageCounters).toBe(2);

    state = engine.playCard(state, playerAt(state, 0).id, 0);
    state = engine.resolveCombatStep({
      ...state,
      currentPlayerId: playerAt(state, 0).id,
    });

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
    state = engine.resolveCombatStep({
      ...state,
      currentPlayerId: playerAt(state, 0).id,
    });

    expect(playerAt(state, 1).deck.drawPile).toHaveLength(0);
    expect(playerAt(state, 1).deck.hand).toHaveLength(0);
    // Five depleted cards plus the spent Blocker.
    expect(playerAt(state, 1).deck.discardPile).toHaveLength(6);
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

describe('stats and buffs', () => {
  function clashAttackMessage(
    attackerCard: Card,
    defenderCard: Card,
    mutate?: (state: GameState) => GameState,
  ): { state: GameState; messages: string } {
    const initial = engine.initBattle(
      [attackerCard, ...fillerCards('Alpha', 11)],
      [defenderCard, ...fillerCards('Beta', 11)],
    );
    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    const defenderIndex = playerAt(state, 1).deck.hand.findIndex(
      (card) => card.name === defenderCard.name,
    );
    state = engine.playCard(
      state,
      playerAt(state, 1).id,
      defenderIndex === -1 ? 0 : defenderIndex,
    );
    if (mutate !== undefined) {
      state = mutate(state);
    }
    state = { ...state, currentPlayerId: playerAt(state, 0).id };
    const resolved = resolveClash(state);
    return {
      state: resolved,
      messages: combatMessages(resolved),
    };
  }

  it('starts all stats at 0 with no buffs', () => {
    const state = engine.initBattle(fillerCards('Alpha', 8), fillerCards('Beta', 8));
    for (const player of state.players) {
      expect(player.stats).toEqual({
        strength: 0,
        agility: 0,
        intelligence: 0,
        resistance: 0,
      });
      expect(player.buffs).toEqual([]);
    }
  });

  it('strength boosts melee attack, agility boosts ranged, intelligence boosts magic', () => {
    const wall = makeCard('Wall', { defense: 9 });

    const melee = clashAttackMessage(
      makeCard('Slash', { type: 'Melee', attack: 5 }),
      wall,
      (state) => {
        playerAt(state, 0).stats.strength = 3;
        return state;
      },
    );
    expect(melee.messages).toContain('for 8 attack');

    const ranged = clashAttackMessage(
      makeCard('Arrow', { type: 'Ranged', attack: 5 }),
      wall,
      (state) => {
        playerAt(state, 0).stats.agility = 4;
        return state;
      },
    );
    expect(ranged.messages).toContain('for 9 attack');

    const magic = clashAttackMessage(
      makeCard('Hex', { type: 'Magic', attack: 5 }),
      wall,
      (state) => {
        playerAt(state, 0).stats.intelligence = 2;
        return state;
      },
    );
    expect(magic.messages).toContain('for 7 attack');
  });

  it('resistance adds flat defense to the defending card', () => {
    const { messages } = clashAttackMessage(
      makeCard('Blow', { attack: 6 }),
      makeCard('Buckler', { defense: 1 }),
      (state) => {
        playerAt(state, 1).stats.resistance = 4;
        return state;
      },
    );
    // 1 defense + 4 resistance = 5 block against 6 attack.
    expect(messages).toContain('blocks 5');
  });

  it('statBuff grants a timed buff that ticks down and expires', () => {
    const warDrums = makeCard('War Drums', {
      type: 'Melee',
      attack: 1,
      effects: [
        { kind: 'statBuff', stat: 'strength', amount: 2, duration: 2, trigger: 'onAttack' },
      ],
    });
    const wall = makeCard('Wall', { defense: 9 });

    const first = clashAttackMessage(warDrums, wall);
    const attacker = playerAt(first.state, 0);
    expect(attacker.buffs).toHaveLength(1);
    expect(attacker.buffs[0]).toMatchObject({
      stat: 'strength',
      amount: 2,
      turnsRemaining: 1,
      source: 'War Drums',
    });

    // Second clash: the buff ticks to 0 and expires with a log entry.
    let state = first.state;
    state = engine.playCard(state, attacker.id, 0);
    const defenderIndex = playerAt(state, 1).deck.hand.findIndex(
      (card) => card.name === 'Wall',
    );
    state = engine.playCard(
      state,
      playerAt(state, 1).id,
      defenderIndex === -1 ? 0 : defenderIndex,
    );
    state = { ...state, currentPlayerId: attacker.id };
    state = resolveClash(state);

    expect(playerAt(state, 0).buffs).toHaveLength(0);
    expect(state.combatLog.map((entry) => entry.message).join('\n')).toContain(
      '+2 strength from War Drums fades',
    );
  });
});

describe('expanded card pool mechanics', () => {
  it('fires onDeplete statBuff on a non-potion card (Duelist)', () => {
    const nuke = makeCard('Nuke', { attack: 5 });
    const duelist = makeCard('Duelist', {
      type: 'Melee',
      attack: 3,
      defense: 2,
      effects: [
        { kind: 'statBuff', stat: 'agility', amount: 2, duration: 3, trigger: 'onDeplete' },
      ],
    });
    const initial = engine.initBattle(
      [nuke, ...fillerCards('Alpha', 11)],
      [...fillerCards('Beta', 11), duelist],
    );

    // Duelist is a normal card so it would be drawn; force it on top of the
    // draw pile to test damage-depletion instead.
    const prepared = structuredClone(initial);
    playerAt(prepared, 1).deck.drawPile.unshift(duelist);

    let state = engine.playCard(prepared, playerAt(prepared, 0).id, 0);
    state = engine.playCard(state, playerAt(state, 1).id, 0);
    state = { ...state, currentPlayerId: playerAt(state, 0).id };
    state = resolveClash(state);

    const defender = playerAt(state, 1);
    expect(defender.buffs).toHaveLength(1);
    expect(defender.buffs[0]).toMatchObject({
      stat: 'agility',
      amount: 2,
      turnsRemaining: 2,
      source: 'Duelist',
    });
    expect(state.combatLog.map((e) => e.message).join('\n')).toContain(
      'Duelist grants +2 agility for 3 turns',
    );
  });

  it('fires onPlay statBuff for both attacker and defender (Swordmaster)', () => {
    const swordmaster = makeCard('Swordmaster', {
      type: 'Melee',
      attack: 4,
      defense: 2,
      effects: [
        { kind: 'statBuff', stat: 'agility', amount: 3, duration: 3, trigger: 'onPlay' },
      ],
    });
    const wall = makeCard('Wall', { defense: 9 });
    const initial = engine.initBattle(
      [swordmaster, ...fillerCards('Alpha', 11)],
      [wall, ...fillerCards('Beta', 11)],
    );

    let state = engine.playCard(initial, playerAt(initial, 0).id, 0);
    const defenderIndex = playerAt(state, 1).deck.hand.findIndex(
      (card) => card.name === 'Wall',
    );
    state = engine.playCard(
      state,
      playerAt(state, 1).id,
      defenderIndex === -1 ? 0 : defenderIndex,
    );
    state = { ...state, currentPlayerId: playerAt(state, 0).id };
    state = resolveClash(state);

    // Swordmaster was the attacker; its onPlay buff applies.
    expect(playerAt(state, 0).buffs[0]).toMatchObject({
      stat: 'agility',
      amount: 3,
      source: 'Swordmaster',
    });
  });
});
