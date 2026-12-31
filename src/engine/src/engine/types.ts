/**
 * Core data model for the deterministic Clash of the Dragons combat engine.
 *
 * The engine intentionally uses only plain, JSON-serializable objects.  This
 * makes battles easy to test, snapshot, replay, and eventually synchronize
 * between two clients.
 */

export type CardType =
  | 'Melee'
  | 'Ranged'
  | 'Magic'
  | 'Talisman'
  | 'Item'
  | 'Reaction';

export type CardRarity =
  | 'Common'
  | 'Uncommon'
  | 'Rare'
  | 'Epic'
  | 'Legendary'
  | 'Mythic'
  | 'Unknown';

export type CardElement =
  | 'Fire'
  | 'Water'
  | 'Earth'
  | 'Air'
  | 'Lightning'
  | 'Ice'
  | 'Light'
  | 'Dark'
  | 'Physical'
  | 'Neutral'
  | 'Unknown';

/** When an effect is allowed to contribute to a calculation. */
export type EffectTrigger =
  | 'onPlay'
  | 'passive'
  | 'onAttack'
  | 'onDefense'
  | 'onDamage'
  | 'onResolve';

/**
 * Effects are intentionally data-driven instead of callbacks.  A game can
 * therefore load cards from JSON, store a GameState, and replay exactly the
 * same battle without functions or other non-serializable values in state.
 */
export type CardEffect =
  | {
      kind: 'attackBonus';
      amount: number;
      trigger?: EffectTrigger;
    }
  | {
      kind: 'defenseBonus';
      amount: number;
      trigger?: EffectTrigger;
    }
  | {
      kind: 'bonusDamage';
      amount: number;
      trigger?: EffectTrigger;
    }
  | {
      kind: 'preventDepletion';
      amount: number;
      trigger?: EffectTrigger;
    }
  | {
      kind: 'drawCards';
      amount: number;
      trigger?: EffectTrigger;
    }
  | {
      kind: 'addDamageCounters';
      amount: number;
      trigger?: EffectTrigger;
    }
  | {
      /**
       * Spend all of the attacking player's damage counters for bonus
       * damage. `amount` is the damage granted per counter.
       */
      kind: 'damagePerCounter';
      amount: number;
      trigger?: EffectTrigger;
    }
  | {
      kind: 'custom';
      name: string;
      amount?: number;
      description?: string;
      trigger?: EffectTrigger;
    };

export interface Card {
  id: string;
  name: string;
  type: CardType;
  attack: number;
  defense: number;
  cost: number;
  delay: number;
  rarity: CardRarity;
  element: CardElement;
  effects: CardEffect[];
  description?: string;
}

/**
 * Zones for a player's deck.
 *
 * `drawPile[0]` is the top of the draw pile.  The hand is part of the
 * player's remaining deck: drawing a card does not reduce remaining deck
 * cards, while depletion removes cards from the draw pile first (then from
 * the hand only if the draw pile is exhausted).
 */
export interface Deck {
  drawPile: Card[];
  hand: Card[];
  discardPile: Card[];
  banishedPile: Card[];
}

export interface ActiveCard {
  card: Card;
  /** Number of future resolve steps before this card can attack. */
  delayRemaining: number;
}

export interface PlayerState {
  id: string;
  displayName: string;
  deck: Deck;
  activeCard: ActiveCard | null;
  talisman: Card | null;
  damageCounters: number;
  /** Non-passive prevention effects stockpiled until damage would deplete cards. */
  depletionShield: number;
}

export type GamePhase = 'setup' | 'main' | 'ended';

export type CombatLogType =
  | 'battle'
  | 'draw'
  | 'play'
  | 'talisman'
  | 'combat'
  | 'depletion'
  | 'system'
  | 'victory';

export interface CombatLogEntry {
  /** Stable, deterministic sequence number (starts at 1). */
  id: number;
  turn: number;
  type: CombatLogType;
  message: string;
  actorId: string | null;
  targetId: string | null;
}

export interface GameState {
  id: string;
  players: [PlayerState, PlayerState];
  currentPlayerId: string;
  turnNumber: number;
  stepNumber: number;
  phase: GamePhase;
  winnerId: string | null;
  loserId: string | null;
  combatLog: CombatLogEntry[];
}

/** Alias matching the singular name used in the design brief. */
export type CombatLog = CombatLogEntry;

export type CombatAction =
  | {
      type: 'playCard';
      playerId: string;
      cardIndex: number;
    }
  | {
      type: 'resolveCombatStep';
    }
  | {
      type: 'checkGameOver';
    };
