import { describe, expect, it } from 'vitest';

import {
  HERO_COUNT,
  initBossBattle,
  playHeroCard,
  remainingCards,
  resolveBossTurn,
} from '../BossEngine.js';
import { getBoss } from '../bossData.js';
import { parseCards } from '../cardParser.js';
import type { BossGameState } from '../BossEngine.js';
import type { Card, CardEffect, CombatFlag } from '../types.js';

let n = 0;
function card(
  name: string,
  attack = 0,
  defense = 0,
  effects: CardEffect[] = [],
  type: Card['type'] = 'Melee',
  flags?: CombatFlag[],
): Card {
  n += 1;
  return {
    id: `${name}-${n}`,
    name,
    type,
    attack,
    defense,
    cost: 1,
    delay: 0,
    rarity: 'Common',
    element: 'Physical',
    effects,
    ...(flags === undefined ? {} : { flags }),
  };
}

function bossDef() {
  const def = getBoss('lich-king');
  if (!def) throw new Error('missing boss');
  return def;
}

interface Setup {
  hero0Deck: Card[];
  bossDraw: Card[];
  bossHand?: Card[];
}

/** Build a turn-1 heroes-attack state with controlled piles. */
function setup({ hero0Deck, bossDraw, bossHand = [] }: Setup): BossGameState {
  const decks = Array.from({ length: HERO_COUNT }, (_, i) =>
    i === 0
      ? hero0Deck
      : Array.from({ length: 20 }, () => card(`Filler${i}`, 0, 0)),
  );
  const state = initBossBattle(decks, bossDef());
  state.boss.deck.drawPile = [...bossDraw];
  state.boss.deck.hand = [...bossHand];
  state.boss.deck.discardPile = [];
  state.boss.deck.banishedPile = [];
  return state;
}

/** Play hero0's test card plus a 0/0 card for each bot, then resolve. */
function resolveWithTestCard(state: BossGameState): BossGameState {
  let s = state;
  for (let i = 0; i < HERO_COUNT; i++) {
    s = playHeroCard(s, i, 0);
  }
  return resolveBossTurn(s);
}

function bossCardsInPlay(state: BossGameState): Card[] {
  const d = state.boss.deck;
  return [...d.drawPile, ...d.hand];
}

function countType(state: BossGameState, type: Card['type']): number {
  return bossCardsInPlay(state).filter((c) => c.type === type).length;
}

describe('Mechanics: parsing', () => {
  it('splits multi-part effect text into independent effects', () => {
    const [c] = parseCards([
      { name: 'Split', effect: 'Heal 2. Draw 1.' },
    ]);
    expect(c?.effects.map((e) => e.kind)).toEqual(['heal', 'drawCards']);
  });

  it('parses "If you do" as a prevSucceeded condition', () => {
    const [c] = parseCards([
      { name: 'Conditional', effect: 'Deplete 1. If you do, heal 2.' },
    ]);
    expect(c?.effects).toHaveLength(2);
    expect(c?.effects[1]).toMatchObject({
      kind: 'heal',
      condition: { kind: 'prevSucceeded' },
    });
  });

  it('parses typed strip filters, chance, conditions, and flags', () => {
    const cards = parseCards([
      { name: 'PotionPop', effect: 'Deplete a Potion.' },
      { name: 'Lucky', effect: '50% chance to deal 3 damage.' },
      { name: 'Survivor', effect: 'Survivor 10: Your opponent depletes 2.' },
      { name: 'CritCard', effect: 'Your next attack is unpreventable.' },
      { name: 'Innate', effect: 'Innate is a critical strike.' },
    ]);
    const potionPop = cards.find((c) => c.name === 'PotionPop');
    expect(potionPop?.effects[0]).toMatchObject({
      kind: 'depleteOpponent',
      filter: { types: ['Potion'] },
    });
    const lucky = cards.find((c) => c.name === 'Lucky');
    expect(lucky?.effects[0]).toMatchObject({
      kind: 'bonusDamage',
      chance: 0.5,
    });
    const survivor = cards.find((c) => c.name === 'Survivor');
    expect(survivor?.effects[0]).toMatchObject({
      kind: 'depleteOpponent',
      condition: { kind: 'survivorAtLeast', count: 10 },
    });
    const critCard = cards.find((c) => c.name === 'CritCard');
    expect(critCard?.effects[0]).toMatchObject({
      kind: 'combatFlag',
      flag: 'unpreventable',
      uses: 1,
    });
    const innate = cards.find((c) => c.name === 'Innate');
    expect(innate?.flags).toEqual(['critical']);
  });
});

describe('Mechanics: typed strip filters', () => {
  it('depleteOpponent with a type filter only removes matching cards', () => {
    const testCard = card('Hex', 0, 0, [
      { kind: 'depleteOpponent', amount: 2, filter: { types: ['Potion'] } },
    ]);
    const bossDraw = [
      card('P1', 0, 0, [], 'Potion'),
      card('P2', 0, 0, [], 'Potion'),
      card('P3', 0, 0, [], 'Potion'),
      card('M1'),
      card('M2'),
      card('M3'),
    ];
    const state = setup({
      hero0Deck: Array.from({ length: 20 }, () => ({ ...testCard, id: `${testCard.id}-${n++}` })),
      bossDraw,
      bossHand: [card('BossWall', 0, 10)],
    });
    const potionsBefore = countType(state, 'Potion');
    const s = resolveWithTestCard(state);
    expect(countType(s, 'Potion')).toBe(potionsBefore - 2);
    // Non-potion boss cards are untouched by the filtered strip
    // (the played wall sits in the discard pile, out of play).
    expect(countType(s, 'Melee')).toBe(3); // M1-M3
  });
});

describe('Mechanics: condition triggers', () => {
  it('prevSucceeded gates the follow-up effect on the previous effect working', () => {
    // Boss has no Talisman cards, so the filtered deplete removes nothing
    // and the conditional heal must not fire.
    const failCard = card('Fail', 0, 0, [
      { kind: 'depleteOpponent', amount: 1, filter: { types: ['Talisman'] } },
      { kind: 'heal', amount: 2, condition: { kind: 'prevSucceeded' } },
    ]);
    const state = setup({
      hero0Deck: Array.from({ length: 20 }, () => ({ ...failCard, id: `${failCard.id}-${n++}` })),
      bossDraw: [card('B1'), card('B2'), card('B3')],
      bossHand: [card('BossWall', 0, 10)],
    });
    state.heroes[0]!.deck.discardPile.push(card('Graveyard', 0, 0));
    const s = resolveWithTestCard(state);
    expect(s.combatLog.some((e) => e.message.includes('heals'))).toBe(false);
    // The graveyard card was not recovered.
    expect(s.heroes[0]!.deck.discardPile.some((c) => c.name === 'Graveyard')).toBe(true);
  });

  it('prevSucceeded fires the follow-up when the previous effect succeeds', () => {
    const okCard = card('Okay', 0, 0, [
      { kind: 'depleteOpponent', amount: 1, filter: { types: ['Potion'] } },
      { kind: 'heal', amount: 2, condition: { kind: 'prevSucceeded' } },
    ]);
    const state = setup({
      hero0Deck: Array.from({ length: 20 }, () => ({ ...okCard, id: `${okCard.id}-${n++}` })),
      bossDraw: [card('P1', 0, 0, [], 'Potion'), card('B2'), card('B3')],
      bossHand: [card('BossWall', 0, 10)],
    });
    state.heroes[0]!.deck.discardPile.push(card('Graveyard', 0, 0));
    const s = resolveWithTestCard(state);
    expect(s.combatLog.some((e) => e.message.includes('heals'))).toBe(true);
    expect(s.heroes[0]!.deck.discardPile.some((c) => c.name === 'Graveyard')).toBe(false);
  });

  it('survivorAtLeast conditions gate effects by remaining cards', () => {
    const gateCard = card(
      'Gate',
      0,
      0,
      [
        {
          kind: 'depleteOpponent',
          amount: 1,
          condition: { kind: 'survivorAtLeast', count: 25 },
        },
      ],
      'Melee',
    );
    // Hero deck has ~19 remaining cards after playing — below 25.
    const state = setup({
      hero0Deck: Array.from({ length: 20 }, () => ({ ...gateCard, id: `${gateCard.id}-${n++}` })),
      bossDraw: [card('B1'), card('B2'), card('B3')],
      bossHand: [card('BossWall', 0, 10)],
    });
    const bossBefore = remainingCards(state.boss);
    const s = resolveWithTestCard(state);
    // The boss still loses its played card, but the gated strip did not fire.
    expect(remainingCards(s.boss)).toBe(bossBefore - 1);
  });
});

describe('Mechanics: chance effects', () => {
  it('chance 0 always fizzles, chance 1 always resolves', () => {
    const failCard = card('NoLuck', 0, 0, [
      { kind: 'drawCards', amount: 1, chance: 0 },
    ]);
    const s1 = resolveWithTestCard(
      setup({
        hero0Deck: Array.from({ length: 20 }, () => ({ ...failCard, id: `${failCard.id}-${n++}` })),
        bossDraw: [card('B1'), card('B2')],
        bossHand: [card('BossWall', 0, 10)],
      }),
    );
    expect(s1.combatLog.some((e) => e.message.includes('fizzles'))).toBe(true);

    const okCard = card('Luck', 0, 0, [
      { kind: 'drawCards', amount: 1, chance: 1 },
    ]);
    const s2 = resolveWithTestCard(
      setup({
        hero0Deck: Array.from({ length: 20 }, () => ({ ...okCard, id: `${okCard.id}-${n++}` })),
        bossDraw: [card('B1'), card('B2')],
        bossHand: [card('BossWall', 0, 10)],
      }),
    );
    expect(s2.combatLog.some((e) => e.message.includes('fizzles'))).toBe(false);
  });
});

describe('Mechanics: combat flags', () => {
  it('innate critical doubles attack power', () => {
    const run = (flags?: CombatFlag[]) => {
      const striker = card('Striker', 12, 0, [], 'Melee', flags);
      const state = setup({
        hero0Deck: Array.from({ length: 20 }, () => ({ ...striker, id: `${striker.id}-${n++}` })),
        bossDraw: Array.from({ length: 30 }, () => card('Fodder')),
        bossHand: [card('BossWall', 0, 10)],
      });
      return resolveWithTestCard(state);
    };
    const normal = run();
    const crit = run(['critical']);
    // 12-10=2 damage vs 24-10=14 damage.
    expect(remainingCards(normal.boss)).toBe(remainingCards(crit.boss) + 12);
  });

  it('unpreventable ignores defense and depletion prevention', () => {
    const wall = card('Aegis', 0, 10, [
      { kind: 'preventDepletion', amount: 10 },
    ]);
    const run = (flags?: CombatFlag[]) => {
      const striker = card('Striker', 12, 0, [], 'Melee', flags);
      const state = setup({
        hero0Deck: Array.from({ length: 20 }, () => ({ ...striker, id: `${striker.id}-${n++}` })),
        bossDraw: Array.from({ length: 30 }, () => card('Fodder')),
        bossHand: [wall],
      });
      return resolveWithTestCard(state);
    };
    const normal = run();
    const unpreventable = run(['unpreventable']);
    // Normal: damage 2 fully absorbed by prevent 10 -> 0 removed.
    // Unpreventable: damage = full 12 attack, prevention ignored.
    expect(remainingCards(unpreventable.boss)).toBeLessThan(remainingCards(normal.boss));
    expect(remainingCards(normal.boss)).toBe(remainingCards(unpreventable.boss) + 12);
  });

  it('combatFlag effects grant duration flags that tick down', () => {
    const flagCard = card('Sigil', 0, 0, [
      { kind: 'combatFlag', flag: 'critical', duration: 3 },
    ]);
    const state = setup({
      hero0Deck: Array.from({ length: 20 }, () => ({ ...flagCard, id: `${flagCard.id}-${n++}` })),
      bossDraw: [card('B1'), card('B2'), card('B3')],
      bossHand: [card('BossWall', 0, 10)],
    });
    const s = resolveWithTestCard(state);
    expect(s.combatLog.some((e) => e.message.includes('grants critical'))).toBe(true);
    const buff = s.heroes[0]!.flagBuffs.find((b) => b.flag === 'critical');
    expect(buff).toBeDefined();
    // One end-of-turn tick has elapsed.
    expect(buff?.turnsRemaining).toBe(2);
  });

  it('conditional intrinsic flags re-evaluate the opponent discard pile', () => {
    const conditionalCrit = card('Slaughter', 12, 0, [
      {
        kind: 'combatFlag',
        flag: 'critical',
        target: 'self',
        condition: { kind: 'opponentDiscardTypeAtLeast', type: 'Magic', count: 3 },
      },
    ]);
    const magicCard = () => card('Hex', 0, 0, [], 'Magic');
    const run = (bossDiscardMagic: number) => {
      const state = setup({
        hero0Deck: Array.from({ length: 20 }, () => ({ ...conditionalCrit, id: `${conditionalCrit.id}-${n++}` })),
        bossDraw: Array.from({ length: 30 }, () => card('Fodder')),
        bossHand: [card('BossWall', 0, 10)],
      });
      state.boss.deck.discardPile = Array.from(
        { length: bossDiscardMagic },
        () => magicCard(),
      );
      return resolveWithTestCard(state);
    };
    // 3+ Magic in the boss discard pile -> crit: 24-10=14 damage.
    const met = run(3);
    expect(remainingCards(met.boss)).toBe(16);
    expect(met.combatLog.some((e) => e.message.includes('CRITICAL'))).toBe(true);
    // Fewer than 3 -> normal hit: 12-10=2 damage.
    const unmet = run(2);
    expect(remainingCards(unmet.boss)).toBe(28);
  });

  it('use-limited flags crit the granting clash then are consumed', () => {
    const flagCard = card('Sigil', 12, 0, [
      { kind: 'combatFlag', flag: 'critical', uses: 1 },
    ]);
    const state = setup({
      hero0Deck: Array.from({ length: 20 }, () => ({ ...flagCard, id: `${flagCard.id}-${n++}` })),
      bossDraw: Array.from({ length: 30 }, () => card('Fodder')),
      bossHand: [card('BossWall', 0, 10)],
    });
    const s = resolveWithTestCard(state);
    // The flag was granted and spent on this same clash: crit attack
    // 24 vs defense 10 -> 14 damage (vs 2 without the flag).
    expect(remainingCards(s.boss)).toBe(16);
    expect(s.combatLog.some((e) => e.message.includes('CRITICAL'))).toBe(true);
    // The spent buff was cleaned up at end of turn.
    expect(s.heroes[0]!.flagBuffs).toHaveLength(0);
  });
});
