import {
  PLAYER_TWO_ID,
  getOpponent,
  getPlayerById,
  playCard,
  resolveCombatStep,
} from './CombatEngine.js';
import type { Card, CardEffect, GameState, PlayerState } from './types.js';

export interface BotPlayDecision {
  /** Index into the bot player's hand, or null when the bot passes. */
  cardIndex: number | null;
  /** Human-readable explanation useful for tests, debugging, and UI hints. */
  reason: string;
  /** Heuristic score for the selected card; -Infinity for an immediate pass. */
  score: number;
}

export type BotDecision = BotPlayDecision;

const ATTACK_CARD_TYPES = new Set<Card['type']>([
  'Melee',
  'Ranged',
  'Magic',
  'Companion',
]);

function effectAmount(
  card: Card,
  kind: CardEffect['kind'],
  triggers?: readonly CardEffect['trigger'][],
): number {
  return card.effects.reduce((total, effect) => {
    if (effect.kind !== kind) return total;
    if (
      triggers !== undefined &&
      effect.trigger !== undefined &&
      !triggers.includes(effect.trigger)
    ) {
      return total;
    }
    return total + ('amount' in effect ? (effect.amount ?? 0) : 0);
  }, 0);
}

function attackEffect(card: Card): number {
  return (
    effectAmount(card, 'attackBonus', ['passive', 'onAttack', 'onPlay']) +
    effectAmount(card, 'bonusDamage', ['passive', 'onAttack', 'onPlay']) +
    effectAmount(card, 'damagePerCounter', ['passive', 'onAttack', 'onPlay'])
  );
}

function defenseEffect(card: Card): number {
  return (
    effectAmount(card, 'defenseBonus', ['passive', 'onDefense', 'onPlay']) +
    effectAmount(card, 'preventDepletion', ['passive', 'onDefense', 'onPlay'])
  );
}

function counterGain(card: Card): number {
  return effectAmount(card, 'addDamageCounters', [
    'passive',
    'onAttack',
    'onPlay',
  ]);
}

function expectedIncomingDamage(bot: PlayerState, opponent: PlayerState): number {
  const opponentCard = opponent.activeCard?.card;
  if (opponentCard === undefined) return 0;

  const attack =
    opponentCard.attack +
    attackEffect(opponentCard) +
    (opponent.talisman === null ? 0 : attackEffect(opponent.talisman));
  const botDefense =
    (bot.activeCard?.card.defense ?? 0) +
    (bot.activeCard === null ? 0 : defenseEffect(bot.activeCard.card)) +
    (bot.talisman === null ? 0 : defenseEffect(bot.talisman));
  return Math.max(0, attack - Math.max(0, botDefense));
}

function scoreAttackCard(
  card: Card,
  bot: PlayerState,
  opponent: PlayerState,
): number {
  const opponentDefense =
    (opponent.activeCard?.card.defense ?? 0) +
    (opponent.activeCard === null
      ? 0
      : defenseEffect(opponent.activeCard.card)) +
    (opponent.talisman === null ? 0 : defenseEffect(opponent.talisman));

  const effectiveAttack = Math.max(0, card.attack + attackEffect(card));
  const expectedDamage = Math.max(0, effectiveAttack - Math.max(0, opponentDefense));
  const defensiveValue = Math.max(0, Math.floor(card.defense + defenseEffect(card)));
  const incomingDamage = expectedIncomingDamage(bot, opponent);

  // Damage now is weighted most heavily. Defense is valuable both as a block
  // for the opponent's imminent attack and as a setup for the counterattack.
  let score =
    expectedDamage * 3 +
    defensiveValue * 1.35 +
    attackEffect(card) * 1.5 +
    defenseEffect(card) * 1.25 +
    counterGain(card) * 1.4 -
    card.delay * 1.75 -
    card.cost * 0.08;

  if (incomingDamage > 0) {
    score += Math.min(incomingDamage, defensiveValue) * 1.15;
  }

  // Replacing an existing active card discards it, so require a clear gain.
  // The penalty is deliberately high: the bot should usually keep a playable
  // active card and spend its action on a talisman/item instead.
  if (bot.activeCard !== null) {
    score -= 14;
    score -= bot.activeCard.card.defense * 0.35;
  }

  return score;
}

function scoreTalisman(card: Card, bot: PlayerState): number {
  const attack = effectAmount(card, 'attackBonus', ['passive', 'onAttack', 'onPlay']);
  const defense = effectAmount(card, 'defenseBonus', ['passive', 'onDefense', 'onPlay']);
  const prevention = effectAmount(card, 'preventDepletion', [
    'passive',
    'onDefense',
    'onPlay',
  ]);
  const bonusDamage = effectAmount(card, 'bonusDamage', ['passive', 'onAttack', 'onPlay']);
  const counterDamage = effectAmount(card, 'damagePerCounter', [
    'passive',
    'onAttack',
    'onPlay',
  ]);
  const countersGained = effectAmount(card, 'addDamageCounters', ['onPlay', undefined]);

  let score =
    4.5 +
    Math.abs(attack) * 2.2 +
    Math.abs(defense) * 2 +
    Math.abs(prevention) * 2.4 +
    Math.abs(bonusDamage) * 2 +
    Math.abs(counterDamage) * 1.4 +
    Math.abs(countersGained) * 1.2 -
    card.cost * 0.12;

  if (bot.talisman !== null) {
    // Replacing a talisman is legal, but usually not worth discarding the old
    // passive unless this one has a meaningfully stronger profile.
    score -= 3.25;
  }

  return score;
}

function scoreInstantCard(card: Card, bot: PlayerState, opponent: PlayerState): number {
  const draw = Math.abs(
    effectAmount(card, 'drawCards', ['onPlay', undefined]),
  );
  const prevention = Math.abs(
    effectAmount(card, 'preventDepletion', ['onPlay', 'onDefense', undefined]),
  );
  const counters = Math.abs(
    effectAmount(card, 'addDamageCounters', ['onPlay', undefined]),
  );

  let score = 2.5 + draw * 2.6 + prevention * 2.1 + counters * 1.4 - card.cost * 0.1;

  if (draw > 0 && bot.deck.drawPile.length === 0) {
    score -= 5;
  }
  if (prevention > 0 && expectedIncomingDamage(bot, opponent) === 0) {
    score -= 2.5;
  }

  return score;
}

function scoreCard(card: Card, bot: PlayerState, opponent: PlayerState): number {
  // Potions are playable vanilla 0/0 cards; their effects only fire when
  // depleted, so they score like any other effect-less card.
  if (card.type === 'Talisman') {
    return scoreTalisman(card, bot);
  }
  if (ATTACK_CARD_TYPES.has(card.type)) {
    return scoreAttackCard(card, bot, opponent);
  }
  return scoreInstantCard(card, bot, opponent);
}

function describeCardChoice(card: Card, bot: PlayerState): string {
  if (card.type === 'Talisman') {
    return bot.talisman === null
      ? `Equip ${card.name}`
      : `Replace talisman with ${card.name}`;
  }
  if (ATTACK_CARD_TYPES.has(card.type)) {
    return bot.activeCard === null
      ? `Play ${card.name} as the active card`
      : `Replace active card with ${card.name}`;
  }
  return `Play ${card.name}`;
}

/**
 * Choose one card for the bot to play from its current hand.
 *
 * The heuristic is intentionally small and deterministic: it prefers the
 * best immediate attack, but also values defense when the human has an active
 * attack, equips useful talismans, and uses draw/prevention cards. Under the
 * must-play rule it only passes when the hand is empty or the battle is over —
 * a card must be played every turn.
 */
export function decideBotPlay(
  state: GameState,
  botId: string = PLAYER_TWO_ID,
): BotPlayDecision {
  if (state.phase === 'ended') {
    return {
      cardIndex: null,
      reason: 'The battle has already ended.',
      score: Number.NEGATIVE_INFINITY,
    };
  }

  const bot = getPlayerById(state, botId);
  const opponent = getOpponent(state, bot.id);

  if (bot.deck.hand.length === 0) {
    return {
      cardIndex: null,
      reason: `${bot.displayName} has no cards to play and passes.`,
      score: Number.NEGATIVE_INFINITY,
    };
  }

  // Must-play rule: always commit the best card in hand, even a weak one.

  let bestIndex = -1;
  let bestScore = Number.NEGATIVE_INFINITY;
  let bestCard: Card | null = null;

  bot.deck.hand.forEach((card, index) => {
    const score = scoreCard(card, bot, opponent);
    const isBetter =
      score > bestScore ||
      (score === bestScore &&
        bestCard !== null &&
        (card.attack > bestCard.attack ||
          (card.attack === bestCard.attack && card.defense > bestCard.defense)));

    if (isBetter) {
      bestIndex = index;
      bestScore = score;
      bestCard = card;
    }
  });

  return {
    cardIndex: bestIndex,
    reason: bestCard === null ? 'No card selected.' : describeCardChoice(bestCard, bot),
    score: bestScore,
  };
}

/** Backwards-friendly alias for callers that use “choose” terminology. */
export const chooseBotCard = (
  state: GameState,
  botId: string = PLAYER_TWO_ID,
): number | null => decideBotPlay(state, botId).cardIndex;

/**
 * Play the bot's chosen card, if any. This does not resolve combat; callers
 * can use it for a defensive setup before the opponent's attack resolves.
 */
export function takeBotTurn(
  state: GameState,
  botId: string = PLAYER_TWO_ID,
): GameState {
  const decision = decideBotPlay(state, botId);
  if (decision.cardIndex === null) {
    return state;
  }
  return playCard(state, botId, decision.cardIndex);
}

/**
 * Convenience full bot turn: play the chosen card (or pass) and then resolve
 * one combat step. The React hook stages these operations separately so the
 * chosen card and damage can be animated.
 */
export function executeBotTurn(
  state: GameState,
  botId: string = PLAYER_TWO_ID,
): GameState {
  return resolveCombatStep(takeBotTurn(state, botId));
}
