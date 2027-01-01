import { describe, expect, it } from 'vitest';

import { initBattle, playCard } from '../CombatEngine.js';
import { decideBotPlay, takeBotTurn } from '../SimpleAI.js';
import type { Card } from '../types.js';

let nextCardNumber = 1;

function makeCard(name: string, overrides: Partial<Card> = {}): Card {
  const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${nextCardNumber}`;
  nextCardNumber += 1;
  return {
    id,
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

describe('SimpleAI', () => {
  it('chooses the strongest available attack card', () => {
    const weak = makeCard('Weak Jab', { attack: 1 });
    const strong = makeCard('Dragon Slash', { attack: 7, defense: 1 });
    const state = initBattle(
      fillerCards('Player', 12),
      [weak, strong, ...fillerCards('Enemy', 10)],
    );

    const decision = decideBotPlay(state);

    expect(decision.cardIndex).toBe(1);
    expect(decision.reason).toContain('Dragon Slash');
    expect(decision.score).toBeGreaterThan(10);
  });

  it('plays its chosen card without immediately resolving the opponent\u2019s attack', () => {
    const strong = makeCard('Dragon Slash', { attack: 7, defense: 1 });
    const state = initBattle(
      fillerCards('Player', 12),
      [strong, ...fillerCards('Enemy', 11)],
    );

    const afterBotPlay = takeBotTurn(state);

    expect(afterBotPlay.players[1]?.activeCard?.card.name).toBe('Dragon Slash');
    // takeBotTurn only plays a card; it does not advance the attacker role.
    expect(afterBotPlay.currentPlayerId).toBe(state.currentPlayerId);
    expect(afterBotPlay.stepNumber).toBe(0);
  });

  it('equips a talisman instead of replacing a serviceable active card', () => {
    const guard = makeCard('Enemy Guard', { attack: 1, defense: 2 });
    const talisman = makeCard('Dragon Talisman', {
      type: 'Talisman',
      effects: [{ kind: 'attackBonus', amount: 2, trigger: 'passive' }],
    });
    const base = initBattle(
      fillerCards('Player', 12),
      fillerCards('Enemy', 12),
    );
    // Talismans are deferred cards, so inject it into the bot's hand.
    const initial = structuredClone(base);
    const enemy = initial.players[1];
    if (enemy === undefined) throw new Error('Missing enemy');
    enemy.deck.hand = [guard, talisman];

    const withActive = playCard(initial, 'player-2', 0);
    const decision = decideBotPlay(withActive);

    expect(decision.cardIndex).toBe(0);
    expect(withActive.players[1]?.deck.hand[0]?.name).toBe('Dragon Talisman');
    expect(decision.reason).toContain('Equip Dragon Talisman');
  });

  it('plays counter-gain cards instead of passing on them', () => {
    const siphon = makeCard('Siphon Power', {
      type: 'Magic',
      attack: 2,
      defense: 1,
      effects: [
        { kind: 'addDamageCounters', amount: 1, trigger: 'onPlay' },
      ],
    });
    const state = initBattle(
      fillerCards('Player', 12),
      [siphon, siphon, siphon, ...fillerCards('Enemy', 9)],
    );

    const decision = decideBotPlay(state);

    expect(decision.cardIndex).not.toBeNull();
    expect(decision.score).toBeGreaterThan(1);
  });

  it('passes when the bot has no cards in hand', () => {
    const initial = initBattle(fillerCards('Player', 8), fillerCards('Enemy', 8));
    const emptyHandState = structuredClone(initial);
    const enemy = emptyHandState.players[1];
    if (enemy === undefined) throw new Error('Missing enemy');
    enemy.deck.hand = [];

    const decision = decideBotPlay(emptyHandState);

    expect(decision.cardIndex).toBeNull();
    expect(decision.reason).toContain('no cards');
  });
});
