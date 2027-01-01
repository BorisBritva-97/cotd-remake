import { describe, expect, it } from 'vitest';

import { cardPool } from '../cardParser.js';
import {
  getRemainingDeckCards,
  initBattle,
  resolveClash,
  resolveCombatStep,
} from '../CombatEngine.js';
import { takeBotTurn } from '../SimpleAI.js';
import type { Card, GameState } from '../types.js';

/** Deterministic PRNG for deck sampling. */
function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomDeck(random: () => number, size: number): Card[] {
  const deck: Card[] = [];
  for (let i = 0; i < size; i += 1) {
    const card = cardPool[Math.floor(random() * cardPool.length)];
    if (card !== undefined) {
      deck.push({ ...card, effects: card.effects.map((e) => ({ ...e })) });
    }
  }
  return deck;
}

/** Every card must be accounted for across all piles + active + talisman. */
function cardAccounting(state: GameState): number {
  return state.players.reduce((total, player) => {
    return (
      total +
      player.deck.drawPile.length +
      player.deck.hand.length +
      player.deck.discardPile.length +
      player.deck.banishedPile.length +
      (player.activeCard === null ? 0 : 1) +
      (player.talisman === null ? 0 : 1)
    );
  }, 0);
}

function sanityCheck(state: GameState, deckSize: number): void {
  for (const player of state.players) {
    expect(getRemainingDeckCards(player)).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(player.damageCounters)).toBe(true);
    expect(player.damageCounters).toBeGreaterThanOrEqual(0);
    for (const card of player.deck.drawPile.concat(
      player.deck.hand,
      player.deck.discardPile,
      player.deck.banishedPile,
    )) {
      expect(Number.isFinite(card.attack)).toBe(true);
      expect(Number.isFinite(card.defense)).toBe(true);
    }
    // Timed resources stay non-negative.
    expect(player.depletionShield).toBeGreaterThanOrEqual(0);
    for (const buff of player.buffs) {
      expect(buff.turnsRemaining).toBeGreaterThan(0);
    }
    for (const buff of player.flagBuffs ?? []) {
      if (buff.turnsRemaining !== undefined) {
        expect(buff.turnsRemaining).toBeGreaterThan(0);
      }
      if (buff.usesLeft !== undefined) {
        expect(buff.usesLeft).toBeGreaterThan(0);
      }
    }
  }
  // All cards ever created must live in exactly one zone. createCard
  // effects can grow the total, so this is a lower bound, not equality.
  expect(cardAccounting(state)).toBeGreaterThanOrEqual(deckSize * 2);
}

function runSimGame(
  deckA: Card[],
  deckB: Card[],
  mode: 'clash' | 'step',
  maxActions: number,
): GameState {
  let state = initBattle(deckA, deckB);
  let actions = 0;
  while (state.phase !== 'ended' && actions < maxActions) {
    if (mode === 'clash') {
      state = takeBotTurn(state, state.players[0].id);
      state = takeBotTurn(state, state.players[1].id);
      state = resolveClash(state);
    } else {
      // Alternating path: the acting player may commit a card, then the
      // combat step resolves for whoever currentPlayerId points at.
      const actorId = state.currentPlayerId;
      state = takeBotTurn(state, actorId);
      state = resolveCombatStep(state);
    }
    actions += 1;
    sanityCheck(state, deckA.length);
  }
  return state;
}

describe('full-game simulation with the real card pool', () => {
  it('AI vs AI clash-path games terminate without corruption', () => {
    const random = mulberry32(20260214);
    for (let game = 0; game < 15; game += 1) {
      const deckA = randomDeck(random, 24);
      const deckB = randomDeck(random, 24);
      const state = runSimGame(deckA, deckB, 'clash', 400);
      expect(state.phase).toBe('ended');
      expect(state.combatLog.length).toBeGreaterThan(0);
    }
  }, 120_000);

  it('AI vs AI step-path games terminate without corruption', () => {
    const random = mulberry32(777);
    for (let game = 0; game < 15; game += 1) {
      const deckA = randomDeck(random, 24);
      const deckB = randomDeck(random, 24);
      const state = runSimGame(deckA, deckB, 'step', 800);
      expect(state.phase).toBe('ended');
      expect(state.combatLog.length).toBeGreaterThan(0);
    }
  }, 120_000);
});
