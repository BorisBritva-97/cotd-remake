import { remainingCards, type BossGameState } from './BossEngine.js';

/**
 * Heuristic card pick for bot-controlled heroes. Mirrors the spirit of
 * SimpleAI but works on BossGameState: attack when the hero side attacks,
 * defend when the boss attacks, and avoid replacing a live active card
 * unless the new card is clearly better.
 */
export function decideBotHeroPlay(
  state: BossGameState,
  heroIndex: number,
): { cardIndex: number | null; reason: string } {
  const hero = state.heroes[heroIndex];
  if (
    hero === undefined ||
    remainingCards(hero) === 0 ||
    hero.deck.hand.length === 0
  ) {
    return { cardIndex: null, reason: 'no cards' };
  }

  const heroesAttack = state.attackingSide === 'heroes';
  const isAwakening = state.isAwakeningTurn;

  let bestIndex = -1;
  let bestScore = Number.NEGATIVE_INFINITY;

  hero.deck.hand.forEach((card, index) => {
    if (card.type === 'Potion') {
      // Potions are playable 0/0 cards; only use them when nothing else
      // remains and the hero still has no active card.
      if (hero.activeCard !== null || hero.deck.hand.length > 1) return;
    }
    if (card.type === 'Talisman') {
      // Equip talismans only if none is equipped.
      if (hero.talisman !== null) return;
    }

    let score: number;
    if (isAwakening) {
      // On awakening turns both directions matter: value attack and
      // defense roughly equally since the sums are compared.
      score = card.attack * 1.6 + card.defense * 1.6;
    } else if (heroesAttack) {
      score = card.attack * 3 + card.defense * 0.8;
    } else {
      score = card.defense * 3 + card.attack * 0.5;
    }

    // Penalize replacing a live active card.
    if (hero.activeCard !== null && card.type !== 'Talisman') {
      score -= 4;
    }
    score -= card.delay * 1.5;

    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  });

  if (bestIndex === -1 || bestScore <= 0.5) {
    return { cardIndex: null, reason: 'passes' };
  }
  return {
    cardIndex: bestIndex,
    reason: `plays ${hero.deck.hand[bestIndex]?.name ?? 'a card'}`,
  };
}

/** Play all three bot heroes' chosen cards for the current turn. */
export function playBotHeroes(
  state: BossGameState,
  playCard: (state: BossGameState, heroIndex: number, handIndex: number) => BossGameState,
): BossGameState {
  let next = state;
  for (let index = 1; index < state.heroes.length; index += 1) {
    const decision = decideBotHeroPlay(next, index);
    if (decision.cardIndex === null) continue;
    try {
      next = playCard(next, index, decision.cardIndex);
    } catch {
      // Dead/empty hands are skipped.
    }
  }
  return next;
}
