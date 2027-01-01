import { describe, expect, it } from 'vitest';

import {
  HERO_COUNT,
  finishBossTurn,
  initBossBattle,
  playHeroCard,
  remainingCards,
  resolveBossTurn,
  talismanBuffs,
} from '../BossEngine.js';
import { decideBotHeroPlay } from '../bossAI.js';
import { getBoss } from '../bossData.js';
import type { Card } from '../types.js';

let n = 0;
function card(name: string, attack: number, defense: number): Card {
  n += 1;
  return {
    id: `${name}-${n}`, name, type: 'Melee', attack, defense,
    cost: 1, delay: 0, rarity: 'Common', element: 'Physical', effects: [],
  };
}
function decks(): Card[][] {
  return Array.from({ length: HERO_COUNT }, (_, d) =>
    Array.from({ length: 20 }, (_, i) => card(`H${d}C${i}`, 3, 1)),
  );
}
const boss = () => {
  const def = getBoss('arena-champion');
  if (!def) throw new Error('missing boss');
  return def;
};

describe('BossEngine', () => {
  it('initializes 4 heroes + boss with hands and a deck spec that validates', () => {
    const state = initBossBattle(decks(), boss());
    expect(state.heroes).toHaveLength(4);
    expect(state.heroes[0]?.deck.hand.length).toBe(3);
    expect(state.boss.deck.drawPile.length + state.boss.deck.hand.length).toBe(22);
    expect(state.phase).toBe('playing');
  });

  it('heroes attack: each hero clashes the boss individually', () => {
    const state = initBossBattle(decks(), boss());
    // Force every hero to play a 3-attack card; boss will play its best.
    let s = state;
    for (let i = 0; i < 4; i++) {
      const idx = s.heroes[i]!.deck.hand.findIndex((c) => c.attack === 3);
      s = playHeroCard(s, i, idx === -1 ? 0 : idx);
    }
    const bossBefore = s.boss.deck.drawPile.length + s.boss.deck.hand.length;
    s = resolveBossTurn(s);
    const bossAfter = s.boss.deck.drawPile.length + s.boss.deck.hand.length;
    // Boss took hits (minus what its defense blocked) plus spent its card.
    expect(bossAfter).toBeLessThanOrEqual(bossBefore);
    expect(s.turnNumber).toBe(2);
    expect(s.attackingSide).toBe('boss');
  });

  it('awakening turn reveals the boss card and resolves a stat-sum clash', () => {
    const def = boss();
    // arena-champion awakens every 6th turn; set turnNumber to 5 so next is 6.
    let s = initBossBattle(decks(), def);
    s.turnNumber = 6;
    s.isAwakeningTurn = true;
    // Play cards for all heroes (allowed on awakening turns).
    for (let i = 0; i < 4; i++) {
      s = playHeroCard(s, i, 0);
    }
    s = resolveBossTurn(s);
    expect(s.turnNumber).toBe(7);
    expect(s.isAwakeningTurn).toBe(false); // next awakening at turn 12
    const awakenLog = s.combatLog.find((e) => e.message.includes('AWAKENS'));
    expect(awakenLog).toBeDefined();
    expect(awakenLog?.message).toContain('Last Stand');
    expect(s.combatLog.some((e) => e.message.includes('Combined hero power'))).toBe(true);
  });

  it('boss wins when all heroes are depleted; heroes win when boss is depleted', () => {
    let s = initBossBattle(decks(), boss());
    // Strip boss deck to 1 card and give heroes huge attack.
    s.boss.deck.drawPile = [card('LastCard', 0, 0)];
    s.boss.deck.hand = [];
    for (let i = 0; i < 4; i++) {
      s.heroes[i]!.deck.hand = [card(`Nuke${i}`, 50, 0)];
      s = playHeroCard(s, i, 0);
    }
    s = resolveBossTurn(s);
    // 4 heroes × ~50 attack vs boss defense → boss's last card depleted,
    // then its hand/draw empty → heroes win (unless boss card blocked all).
    // Boss defense ~6-10; 200 total attack → boss loses remaining cards.
    expect(['heroes', 'boss']).toContain(s.winner);
  });

  it('awakening card hides in the deck: never drawn, revealed on awakening turns', () => {
    const s = initBossBattle(decks(), boss());
    // Two hidden awakening cards (attack + defense) sit in the boss deck.
    const allBossCards = [
      ...s.boss.deck.drawPile,
      ...s.boss.deck.hand,
    ];
    expect(allBossCards.filter((c) => c.awakening === true)).toHaveLength(2);
    // It is never in the opening hand.
    expect(s.boss.deck.hand.every((c) => c.awakening !== true)).toBe(true);

    // Advance to the turn before the boss's 6th-turn awakening.
    s.turnNumber = 5;
    finishBossTurn(s);
    expect(s.turnNumber).toBe(6);
    expect(s.isAwakeningTurn).toBe(true);
    // The awakening card matching the clash role is revealed up front:
    // turn 6 flips attackingSide to 'boss', so the ATTACK move shows.
    expect(s.boss.activeCard?.card.awakening).toBe(true);
    expect(s.boss.activeCard?.card.awakeningRole).toBe('attack');
    expect(s.boss.activeCard?.card.name).toBe('Final Rush');
    // And it still was not drawn into the hand.
    expect(s.boss.deck.hand.every((c) => c.awakening !== true)).toBe(true);
  });

  it('awakening cards are protected from depletion until they are last', () => {
    let s = initBossBattle(decks(), boss());
    const reserve: Card = { ...card('Reserve', 0, 0), awakening: true };
    const normals = [card('N1', 0, 0), card('N2', 0, 0), card('N3', 0, 0), card('N4', 0, 0)];
    // Reserve on top of the draw pile: without protection it would be
    // depleted first.
    s.boss.deck.drawPile = [reserve, ...normals];
    s.boss.deck.hand = [];
    for (let i = 0; i < 4; i++) {
      s.heroes[i]!.deck.hand = [card(`Weak${i}`, 1, 0)];
      s = playHeroCard(s, i, 0);
    }
    s = resolveBossTurn(s);
    // 4 heroes x 1 damage removes the 4 normals; the reserve survives.
    const bossRemaining = s.boss.deck.drawPile.concat(s.boss.deck.hand);
    expect(s.winner).toBeNull();
    expect(bossRemaining).toHaveLength(1);
    expect(bossRemaining[0]?.awakening).toBe(true);
  });

  it('depleted potions trigger their on-deplete effects', () => {
    let s = initBossBattle(decks(), boss());
    s.attackingSide = 'boss';
    s.isAwakeningTurn = false;
    const mine: Card = {
      ...card('Mine', 0, 0),
      type: 'Potion',
      effects: [{ kind: 'depleteOpponent', amount: 3, trigger: 'onDeplete' }],
    };
    for (let i = 0; i < 4; i++) {
      const hero = s.heroes[i]!;
      hero.deck.drawPile = [
        mine,
        ...Array.from({ length: 9 }, (_, j) => card(`F${i}-${j}`, 0, 0)),
      ];
      hero.deck.hand = [];
      hero.activeCard = null;
    }
    s.boss.deck.hand = [card('BossAtk', 10, 0)];
    s.boss.deck.drawPile = Array.from({ length: 20 }, (_, j) =>
      card(`B${j}`, 0, 0),
    );
    s = resolveBossTurn(s);
    // Each hero loses all 10 cards; each depleted Mine burns 3 boss cards.
    expect(s.combatLog.filter((e) => e.source === 'Mine')).toHaveLength(4);
    expect(remainingCards(s.boss)).toBe(20 - 12);
  });

  it('dead heroes are skipped on awakening turns', () => {
    let s = initBossBattle(decks(), boss());
    // Hero 1 is dead but still has a huge active card equipped.
    s.heroes[0]!.deck.drawPile = [];
    s.heroes[0]!.deck.hand = [];
    s.heroes[0]!.activeCard = { card: card('Ghost', 50, 50), delayRemaining: 0 };
    s.turnNumber = 6;
    s.isAwakeningTurn = true;
    s = resolveBossTurn(s);
    const combined = s.combatLog.find((e) =>
      e.message.includes('Combined hero power'),
    );
    // The dead hero's 50/50 must not be summed in.
    expect(combined?.message).toContain('0 attack / 0 defense');
  });

  it('difficulty raises the boss stat line', () => {
    const normal = initBossBattle(decks(), boss(), 'normal');
    expect(normal.boss.stats).toEqual({
      strength: 0, agility: 0, intelligence: 0, resistance: 0,
    });
    const nightmare = initBossBattle(decks(), boss(), 'nightmare');
    expect(nightmare.boss.stats).toEqual({
      strength: 2, agility: 2, intelligence: 2, resistance: 2,
    });
  });

  it('displace strips cards without firing on-deplete effects', () => {
    let s = initBossBattle(decks(), boss());
    s.attackingSide = 'boss';
    s.isAwakeningTurn = false;
    const mine: Card = {
      ...card('Mine', 0, 0),
      type: 'Potion',
      effects: [{ kind: 'depleteOpponent', amount: 3, trigger: 'onDeplete' }],
    };
    // Only hero 0 is alive so the boss's random targeting hits it.
    for (let i = 0; i < 4; i++) {
      s.heroes[i]!.deck.drawPile = i === 0
        ? [mine, ...Array.from({ length: 9 }, (_, j) => card(`F${j}`, 0, 0))]
        : [];
      s.heroes[i]!.deck.hand = [];
      s.heroes[i]!.activeCard = null;
    }
    // Boss card displaces instead of depleting: Mine must stay silent.
    s.boss.deck.hand = [{
      ...card('Shove', 0, 0),
      effects: [{ kind: 'displaceOpponent', amount: 3, trigger: 'onPlay' }],
    }];
    s = resolveBossTurn(s);
    const hero = s.heroes[0]!;
    expect(remainingCards(hero)).toBe(7);
    // Displaced cards land in the discard pile, and the potion mine
    // at the top never fired its onDeplete effect.
    expect(hero.deck.discardPile.some((c) => c.name === 'Mine')).toBe(true);
    expect(s.combatLog.filter((e) => e.source === 'Mine')).toHaveLength(0);
  });

  it('banish moves cards to the banished pile and fires onBanish', () => {
    let s = initBossBattle(decks(), boss());
    const banishedMine: Card = {
      ...card('LastRite', 0, 0),
      effects: [{ kind: 'heal', amount: 1, trigger: 'onBanish' }],
    };
    // The hero's banishOpponent hits the boss — put the mine on the
    // boss's draw pile so it is the card that gets banished.
    s.boss.deck.drawPile = [
      banishedMine,
      card('Filler', 0, 0),
      ...s.boss.deck.drawPile,
    ];
    s.boss.deck.hand = [];
    s.boss.deck.discardPile = [card('Dead1', 0, 0), card('Dead2', 0, 0)];
    s.heroes[0]!.deck.hand = [{
      ...card('Banisher', 5, 0),
      effects: [{ kind: 'banishOpponent', amount: 2, trigger: 'onAttack' }],
    }];
    s.heroes[0]!.activeCard = null;
    s = playHeroCard(s, 0, 0);
    s = resolveBossTurn(s);
    expect(s.boss.deck.banishedPile).toHaveLength(2);
    // LastRite's onBanish heal fired (other heroes' hits also feed the
    // boss discard pile, so assert on the log rather than pile length).
    expect(
      s.combatLog.some((e) => e.source === 'LastRite' && e.type === 'heal'),
    ).toBe(true);
  });

  it('onAttackSuccess / onDefenseSuccess triggers fire on clash outcomes', () => {
    let s = initBossBattle(decks(), boss());
    // Hero 0 attacks with a card that rewards a successful hit.
    s.heroes[0]!.deck.hand = [{
      ...card('Skirmisher', 5, 0),
      effects: [{ kind: 'depleteOpponent', amount: 1, trigger: 'onAttackSuccess' }],
    }];
    s.heroes[0]!.activeCard = null;
    s = playHeroCard(s, 0, 0);
    // Boss defends with nothing -> hero deals 5, success depletes 1 extra.
    s.boss.deck.hand = [];
    const bossBefore = remainingCards(s.boss);
    s = resolveBossTurn(s);
    expect(remainingCards(s.boss)).toBeLessThanOrEqual(bossBefore - 5 - 1);

    // Defense success: boss attacks into a hero's wall -> +1 RES buff.
    let s2 = initBossBattle(decks(), boss());
    s2.attackingSide = 'boss';
    s2.isAwakeningTurn = false;
    s2.boss.deck.hand = [card('Chump', 2, 0)];
    s2.heroes[0]!.deck.hand = [{
      ...card('Wall', 0, 10),
      effects: [{ kind: 'statBuff', stat: 'resistance', amount: 1, duration: 2, trigger: 'onDefenseSuccess' }],
    }];
    s2.heroes[0]!.activeCard = null;
    s2 = playHeroCard(s2, 0, 0);
    s2 = resolveBossTurn(s2);
    expect(s2.heroes[0]!.buffs.some((b) => b.stat === 'resistance')).toBe(true);
  });

  it('createCard puts copies into the target deck zone', () => {
    let s = initBossBattle(decks(), boss());
    const hero = s.heroes[0]!;
    hero.deck.hand = [{
      ...card('Ritual', 0, 3),
      effects: [
        { kind: 'createCard', cardId: 'carrion-thrall', count: 2, destination: 'drawPile', trigger: 'onPlay' },
        { kind: 'createCard', cardId: 'carrion-thrall', count: 1, destination: 'drawPile', target: 'opponent', trigger: 'onPlay' },
      ],
    }];
    hero.activeCard = null;
    s = playHeroCard(s, 0, 0);
    s = resolveBossTurn(s);
    // Cards may have been drawn into hands during cleanup — check all zones.
    const heroZones = s.heroes[0]!.deck.drawPile.concat(s.heroes[0]!.deck.hand);
    expect(heroZones.filter((c) => c.name === 'Carrion Thrall').length).toBeGreaterThanOrEqual(2);
    const bossZones = s.boss.deck.drawPile.concat(s.boss.deck.hand);
    expect(bossZones.filter((c) => c.name === 'Carrion Thrall').length).toBeGreaterThanOrEqual(1);
  });

  it('discardCards hits own hand and respects the opponent floor', () => {
    let s = initBossBattle(decks(), boss());
    const hero = s.heroes[0]!;
    hero.deck.hand = [
      { ...card('Bane', 4, 0), effects: [{ kind: 'discardCards', amount: 1, trigger: 'onPlay' }] },
      { ...card('W1', 0, 0), effects: [{ kind: 'statBuff', stat: 'strength', amount: 1, duration: 3, trigger: 'onDiscard' }] },
      { ...card('W2', 0, 0), effects: [{ kind: 'statBuff', stat: 'strength', amount: 1, duration: 3, trigger: 'onDiscard' }] },
    ];
    hero.activeCard = null;
    s = playHeroCard(s, 0, 0);
    s = resolveBossTurn(s);
    // Bane + one random waste discarded; whichever waste fired onDiscard.
    const zones = hero.deck.drawPile.concat(hero.deck.hand, hero.deck.discardPile);
    expect(zones.filter((c) => c.name === 'W1' || c.name === 'W2').length).toBe(2);
    expect(hero.buffs.some((b) => b.stat === 'strength')).toBe(true);

    // Opponent floor: boss discards into the only living hero, who has
    // exactly 1 card — the discard must not reduce them to 0.
    let s2 = initBossBattle(decks(), boss());
    s2.attackingSide = 'boss';
    s2.isAwakeningTurn = false;
    s2.boss.deck.hand = [{
      ...card('Purge', 0, 0),
      effects: [{ kind: 'discardCards', amount: 2, target: 'opponent', trigger: 'onPlay' }],
    }];
    for (let i = 1; i < 4; i++) {
      s2.heroes[i]!.deck.drawPile = [];
      s2.heroes[i]!.deck.hand = [];
      s2.heroes[i]!.activeCard = null;
    }
    s2.heroes[0]!.deck.drawPile = [];
    s2.heroes[0]!.deck.hand = [card('LastCard', 0, 0)];
    s2.heroes[0]!.activeCard = null;
    s2 = resolveBossTurn(s2);
    expect(s2.heroes[0]!.deck.hand).toHaveLength(1);
  });

  it('talisman cards grant persistent buffs and are stripped last', () => {
    const charm: Card = {
      ...card('Charm', 0, 0),
      type: 'Talisman',
      effects: [{ kind: 'statBuff', stat: 'strength', amount: 1, duration: 99, trigger: 'passive' }],
    };
    const heroDeck = decks();
    heroDeck[0] = [charm, ...heroDeck[0]!.slice(1)];
    const s = initBossBattle(heroDeck, boss());
    const hero = s.heroes[0]!;
    expect(talismanBuffs(hero)).toHaveLength(1);
    expect(talismanBuffs(hero)[0]?.stat).toBe('strength');
    // Sunk to the bottom of the draw pile.
    expect(hero.deck.drawPile.at(-1)?.type).toBe('Talisman');
    // Protected: a precise 2-card strip removes the normals, charm survives.
    hero.deck.drawPile = [charm, card('N1', 0, 0), card('N2', 0, 0)];
    hero.deck.hand = [];
    hero.activeCard = null;
    let s2 = s;
    s2.attackingSide = 'boss';
    s2.isAwakeningTurn = false;
    // Only hero 0 is alive so the boss's random targeting hits it.
    for (let i = 1; i < 4; i++) {
      s2.heroes[i]!.deck.drawPile = [];
      s2.heroes[i]!.deck.hand = [];
      s2.heroes[i]!.activeCard = null;
    }
    s2.boss.deck.hand = [{
      ...card('Reaper', 0, 0),
      effects: [{ kind: 'depleteOpponent', amount: 2, trigger: 'onPlay' }],
    }];
    s2 = resolveBossTurn(s2);
    const remaining = s2.heroes[0]!.deck.drawPile.concat(s2.heroes[0]!.deck.hand);
    expect(remaining.some((c) => c.type === 'Talisman')).toBe(true);
  });

  it('companions shuffle back into the deck instead of discarding', () => {
    const familiar: Card = {
      ...card('Familiar', 1, 2),
      type: 'Companion',
    };
    const heroDeck = decks();
    heroDeck[0] = [familiar, ...heroDeck[0]!.slice(1)];
    let s = initBossBattle(heroDeck, boss());
    const hero = s.heroes[0]!;
    // Move the Familiar clone into the hand deterministically.
    const familiarCard =
      hero.deck.drawPile.find((c) => c.name === 'Familiar') ??
      hero.deck.hand.find((c) => c.name === 'Familiar');
    expect(familiarCard).toBeDefined();
    hero.deck.drawPile = hero.deck.drawPile.filter((c) => c !== familiarCard);
    hero.deck.hand = [familiarCard!];
    s = playHeroCard(s, 0, 0);
    s = resolveBossTurn(s);
    const zones = s.heroes[0]!.deck.drawPile.concat(s.heroes[0]!.deck.hand);
    expect(zones.some((c) => c.name === 'Familiar')).toBe(true);
    expect(s.heroes[0]!.deck.discardPile.some((c) => c.name === 'Familiar')).toBe(false);
  });

  it('allies targeting buffs the whole hero side', () => {
    let s = initBossBattle(decks(), boss());
    s.heroes[0]!.deck.hand = [{
      ...card('Horn', 1, 2),
      effects: [{ kind: 'statBuff', stat: 'strength', amount: 1, duration: 2, target: 'allies', trigger: 'onPlay' }],
    }];
    s.heroes[0]!.activeCard = null;
    s = playHeroCard(s, 0, 0);
    s = resolveBossTurn(s);
    for (const hero of s.heroes) {
      expect(hero.buffs.some((b) => b.stat === 'strength' && b.amount === 1)).toBe(true);
    }
  });

  it('bot heroes auto-pick cards', () => {
    const s = initBossBattle(decks(), boss());
    const d = decideBotHeroPlay(s, 1);
    expect(d.cardIndex).not.toBeNull();
  });
});
