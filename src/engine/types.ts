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
  | 'Potion'
  | 'Item'
  | 'Reaction'
  | 'Companion';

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
  | 'onDeplete'
  | 'onDiscard'
  | 'onBanish'
  | 'onAttackSuccess'
  | 'onDefenseSuccess'
  | 'onResolve';

/** Who an effect applies to. Defaults depend on the effect kind. */
export type EffectTarget = 'opponent' | 'self' | 'allies' | 'everyone';

/**
 * State conditions that gate whether an effect may fire. Evaluated when the
 * effect would resolve (and when stat-sum effects feed sidePower).
 */
export type EffectCondition =
  | {
      /** Only fires while the owner's remaining deck cards >= count. */
      kind: 'survivorAtLeast';
      count: number;
    }
  | {
      /** Only fires while the owner's remaining deck cards < count. */
      kind: 'survivorBelow';
      count: number;
    }
  | {
      /** Only fires while the owner holds at least `count` damage counters. */
      kind: 'hasDamageCounters';
      count: number;
    }
  | {
      /**
       * Only fires when the previous effect in the same resolution pass
       * actually did something ("Deplete 1. If you do, heal 2.").
       */
      kind: 'prevSucceeded';
    }
  | {
      /**
       * Only fires while the opponent's discard pile holds at least `count`
       * cards of `type` ("if your opponent has 3+ Magic attacks in their
       * depletion pile"). For a boss owner this counts all heroes combined.
       */
      kind: 'opponentDiscardTypeAtLeast';
      type: CardType;
      count: number;
    }
  | {
      /** Only fires while the owner holds at least `count` of a counter type. */
      kind: 'hasCounter';
      /** Counter type key, e.g. 'Magic'. 'Damage' maps to damageCounters. */
      counterType: string;
      count: number;
    }
  | {
      /**
       * Only fires while the card itself carries `tag` in its tags
       * (class-conditional text like "Assassin: ...").
       */
      kind: 'cardHasTag';
      tag: string;
    }
  | {
      /**
       * Only fires while the effect owner's deck class matches `className`
       * (lowercase id, e.g. 'assassin'). Players without a chosen class
       * never satisfy this.
       */
      kind: 'playerClassIs';
      className: string;
    };

/** Zones that "for each" counting can inspect. */
export type CountZone =
  | 'hand'
  | 'drawPile'
  | 'discardPile'
  | 'banishedPile';

/**
 * "For each" scaling: multiplies `per` by the number of matching cards in
 * `zone` (owner defaults to the effect's owner; `opponent: true` flips it),
 * matching typed counters, or cards stripped earlier in the same pass.
 */
export interface CountScale {
  /** Per-unit amount added on top of the effect's base `amount`. */
  per: number;
  /** Card filter for counted cards (types/elements/tags/names/blankedOnly). */
  filter?: CardFilter;
  /** Zone to count in. Defaults to the owner's discard pile (depletion pile). */
  zone?: CountZone;
  /** When true, count the opponent's zone instead of the owner's. */
  opponent?: boolean;
  /** Count typed counters instead of cards (e.g. 'Magic', 'Damage'). */
  counterType?: string;
  /**
   * When true with counterType, count counters expended earlier in this
   * same resolution pass ("for each Magic Counter expended").
   */
  expended?: boolean;
  /** Count cards stripped earlier in this same resolution pass. */
  strippedThisPass?: boolean;
}

/**
 * Tribute/sacrifice cost gate on an effect: before the effect resolves,
 * `count` matching cards are banished — tribute searches the owner's hand,
 * sacrifice searches the owner's draw pile. If not enough matches exist the
 * effect does not work at all.
 */
export interface TributeCost {
  filter: CardFilter;
  count: number;
  /** 'hand' = tribute, 'drawPile' = sacrifice. */
  zone: 'hand' | 'drawPile';
}

/** Card-type/element/tag filter for strip, discard, and count effects. */
export interface CardFilter {
  /** Restrict to these card types (e.g. 'Deplete a Potion'). */
  types?: CardType[];
  /** Restrict to these elements (e.g. 'banish a Dark card'). */
  elements?: CardElement[];
  /** Restrict to cards carrying any of these tags ("each Human"). */
  tags?: string[];
  /** Restrict to cards whose name contains any of these strings. */
  names?: string[];
  /** When true, only blanked cards match ("for each blank card"). */
  blankedOnly?: boolean;
  /**
   * When true, `amount` applies PER matching card type instead of total
   * ("banish 1 of each card type").
   */
  eachType?: boolean;
}

/** Fields shared by every card effect. */
interface EffectBase {
  trigger?: EffectTrigger;
  target?: EffectTarget;
  /**
   * Probability 0..1 that this effect fires at all. Rolled once per effect
   * per resolution pass (before target expansion).
   */
  chance?: number;
  /** When set, the effect only fires while the condition holds. */
  condition?: EffectCondition;
  /**
   * "For each" scaling: the resolved amount gains `per` × count.
   */
  scale?: CountScale;
  /**
   * Tribute/sacrifice gate: `count` matching cards are banished from hand
   * (tribute) or draw pile (sacrifice) before this effect resolves; if the
   * cost cannot be paid the effect does not work.
   */
  tribute?: TributeCost;
}

/**
 * Effects are intentionally data-driven instead of callbacks.  A game can
 * therefore load cards from JSON, store a GameState, and replay exactly the
 * same battle without functions or other non-serializable values in state.
 */
export type CardEffect = EffectBase & (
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
      target?: EffectTarget;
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
      /**
       * Deplete `amount` cards from the opponent's deck. Used by potion
       * "on deplete" effects such as Amnesia Toxin. `target` defaults to
       * 'opponent'; 'allies'/'everyone' enable symmetric effects.
       */
      kind: 'depleteOpponent';
      amount: number;
      target?: EffectTarget;
      trigger?: EffectTrigger;
      /** Optional card-type/element filter ('Deplete a Potion'). */
      filter?: CardFilter;
    }
  | {
      /**
       * Like depleteOpponent but displaced cards do NOT fire their
       * on-deplete effects (potions stay silent).
       */
      kind: 'displaceOpponent';
      amount: number;
      target?: EffectTarget;
      trigger?: EffectTrigger;
      filter?: CardFilter;
    }
  | {
      /**
       * Move `amount` cards into the target's banished pile. Banished
       * cards only fire their onBanish effects.
       */
      kind: 'banishOpponent';
      amount: number;
      target?: EffectTarget;
      trigger?: EffectTrigger;
      filter?: CardFilter;
    }
  | {
      /**
       * Randomly discard `amount` cards from the target's hand into their
       * discard pile; discarded cards fire their onDiscard effects.
       * Against opponents this can never reduce them below 1 remaining card.
       */
      kind: 'discardCards';
      amount: number;
      target?: EffectTarget;
      trigger?: EffectTrigger;
      filter?: CardFilter;
    }
  | {
      /**
       * Create `count` copies of the card `cardId` into the target's deck
       * zone (`destination`, default 'drawPile').
       */
      kind: 'createCard';
      cardId: string;
      count?: number;
      destination?: 'drawPile' | 'hand' | 'discardPile' | 'banishedPile';
      target?: EffectTarget;
      trigger?: EffectTrigger;
    }
  | {
      /**
       * Shuffle up to `amount` random cards from the owner's discard pile
       * back into their draw pile. Used by potion "on deplete" effects
       * such as Minor Cure-All. `target` defaults to 'self'.
       */
      kind: 'heal';
      amount: number;
      target?: EffectTarget;
      trigger?: EffectTrigger;
    }
  | {
      /**
       * Grant `amount` of `stat` for `duration` turns. Used by cards like
       * Shield Wall ("+2 Resistance for 3 turns"). `target` defaults to
       * 'self'; 'allies' buffs the whole hero side.
       */
      kind: 'statBuff';
      stat: StatName;
      amount: number;
      duration: number;
      target?: EffectTarget;
      trigger?: EffectTrigger;
    }
  | {
      /**
       * Grant a combat flag ('critical' or 'unpreventable') to the target
       * for `duration` turns or until `uses` clashes have consumed it.
       * "Your next attack is unpreventable" -> uses: 1.
       * `nameMatch` restricts the flag to active cards whose name contains
       * the text ("if the next card you play is a Kobold, it is a critical
       * strike") and makes the buff expire once the next card is played.
       */
      kind: 'combatFlag';
      flag: CombatFlag;
      duration?: number;
      uses?: number;
      nameMatch?: string;
      /** Match the next played card's tags instead of its name. */
      tagMatch?: string;
    }
  | {
      /**
       * Gain `amount` shield — an absorb pool consumed by incoming damage
       * after depletion prevention but before deck depletion. Shield does
       * not decay.
       */
      kind: 'shield';
      amount: number;
      target?: EffectTarget;
      trigger?: EffectTrigger;
    }
  | {
      /**
       * Gain `amount` of a typed counter ('Magic', 'Shard', ...). The
       * 'Damage' type maps onto the legacy damageCounters pool.
       */
      kind: 'gainCounter';
      counterType: string;
      amount: number;
      target?: EffectTarget;
      trigger?: EffectTrigger;
    }
  | {
      /**
       * Spend up to `upTo` of a typed counter. When `damagePer` is set the
       * expended count also deals `expended × damagePer` damage to the
       * target ('opponent' default) — "Expend up to 3 Magic Counters. Deal
       * +1 damage for each Magic Counter expended".
       */
      kind: 'expendCounters';
      counterType: string;
      upTo: number;
      damagePer?: number;
      target?: EffectTarget;
      trigger?: EffectTrigger;
    }
  | {
      /**
       * Blank `amount` random cards in the target's deck zones (draw pile +
       * discard pile): they keep type/elements/stats but lose all text.
       */
      kind: 'blankCards';
      amount: number;
      target?: EffectTarget;
      trigger?: EffectTrigger;
    }
  | {
      /**
       * Grant the owner a negation window: the next `uses` cards the
       * opponent plays that match `filter` are negated (0/0, no text,
       * keeps type/element). `banish` sends the negated card to the banish
       * pile instead of the discard pile when spent.
       */
      kind: 'negateNext';
      filter?: CardFilter;
      uses?: number;
      duration?: number;
      banish?: boolean;
      trigger?: EffectTrigger;
    }
  | {
      /**
       * This card negates itself when played if `chance` passes (rolled
       * once, e.g. "Dark attacks have a 15% chance to be negated").
       */
      kind: 'negateSelf';
      chance: number;
      trigger?: EffectTrigger;
    }
  | {
      kind: 'custom';
      name: string;
      amount?: number;
      description?: string;
      trigger?: EffectTrigger;
    }
);

/** Combat keywords that modify clash damage. */
export type CombatFlag = 'critical' | 'unpreventable';

/** A timed or limited-use combat flag granted by a card effect. */
export interface FlagBuff {
  id: string;
  flag: CombatFlag;
  /** Clash rounds remaining; undefined = only limited by uses. */
  turnsRemaining?: number;
  /** Clashes remaining before the flag is consumed; undefined = untimed. */
  usesLeft?: number;
  /**
   * The flag only applies while the active card's name contains this text
   * (case-insensitive). Such buffs model "your next card" windows and are
   * removed as soon as the player commits or plays their next card.
   */
  nameMatch?: string;
  /**
   * Like nameMatch but matches against the card's tags instead of its name
   * ("the next Human you play").
   */
  tagMatch?: string;
  /** Display name of the card that granted the flag. */
  source: string;
}

/** A timed or limited-use negation window ("the next attack is negated"). */
export interface NegateBuff {
  id: string;
  /** Optional card filter the incoming card must match to be negated. */
  filter?: CardFilter;
  /** Incoming cards remaining before the window closes. */
  usesLeft?: number;
  /** Resolution rounds remaining before the window expires. */
  turnsRemaining?: number;
  /** Negated cards are banished instead of discarded when spent. */
  banish?: boolean;
  /** Display name of the card that granted the window. */
  source: string;
}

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
  /** Optional artwork URL/path rendered by the UI when present. */
  image_url?: string;
  /**
   * Hidden reserve card (boss awakening moves). Never drawn into hand and
   * protected from depletion until it is the owner's only remaining card.
   */
  awakening?: boolean;
  /** Which clash role this awakening card is used for. */
  awakeningRole?: 'attack' | 'defense';
  /** Innate combat flags printed on the card ('is a critical strike'). */
  flags?: CombatFlag[];
  /**
   * Classification tags used for queries ("each Human", "the next Kobold",
   * class-conditional text). Derived from class/race words in the card text
   * plus any explicit tags in the source data.
   */
  tags?: string[];
  /**
   * Classes this card belongs to ("Assassin:", "Sentinel:" text prefixes or
   * class words in the name). Cards with no classes are universal and legal
   * in every class deck; classed cards are only legal in decks of their
   * class(es).
   */
  classes?: string[];
  /**
   * Blanked cards keep type/element/stats but lose all card text: effects
   * and flags never fire.
   */
  blanked?: boolean;
  /**
   * Negated cards are treated as 0/0 with no text but keep type and
   * element for filters.
   */
  negated?: boolean;
  /** This card cannot be blanked ("This card cannot be blanked"). */
  cannotBeBlanked?: boolean;
  /**
   * Self-negate cost: when played, the card is negated unless the owner
   * can expend `amount` of `counterType` (auto-expended when available).
   */
  negateUnless?: { counterType: string; amount: number };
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

export type StatName = 'strength' | 'agility' | 'intelligence' | 'resistance';

export interface PlayerStats {
  strength: number;
  agility: number;
  intelligence: number;
  resistance: number;
}

/** A timed stat modifier granted by a card effect (e.g. "+2 Resistance"). */
export interface StatBuff {
  id: string;
  stat: StatName;
  amount: number;
  /** Clash rounds remaining before the buff expires. */
  turnsRemaining: number;
  /** Display name of the card that granted the buff. */
  source: string;
}

export interface ActiveCard {
  card: Card;
  /** Number of future resolve steps before this card can attack. */
  delayRemaining: number;
  /** When true, a spent negated card goes to the banish pile. */
  banishOnSpend?: boolean;
}

export interface PlayerState {
  id: string;
  displayName: string;
  /** Chosen deck class (lowercase id) — gates playerClassIs conditions. */
  classId?: string;
  deck: Deck;
  activeCard: ActiveCard | null;
  talisman: Card | null;
  damageCounters: number;
  /** Non-passive prevention effects stockpiled until damage would deplete cards. */
  depletionShield: number;
  /** Permanent stat ratings; all start at 0. */
  stats: PlayerStats;
  /** Active timed stat buffs with remaining durations. */
  buffs: StatBuff[];
  /** Active timed/limited-use combat flags (critical, unpreventable). */
  flagBuffs: FlagBuff[];
  /** Absorb pool: soaks incoming depletion after prevention, before cards. */
  shield?: number;
  /** Typed counters ('Magic', 'Shard', ...). 'Damage' uses damageCounters. */
  counters?: Record<string, number>;
  /** Active negation windows against the opponent's next cards. */
  negateBuffs?: NegateBuff[];
}

export type GamePhase = 'setup' | 'main' | 'ended';

export type CombatLogType =
  | 'battle'
  | 'draw'
  | 'play'
  | 'talisman'
  | 'combat'
  | 'depletion'
  | 'heal'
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
  /** What caused this entry, e.g. "Clash" or a card name like "Amnesia Toxin". */
  source?: string;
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
  /**
   * Consecutive clashes where neither fighter committed a card. Used by the
   * exhaustion rule: repeated mutual passes cost each player a card so a
   * game of junk hands cannot stall forever.
   */
  stallCount?: number;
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
      type: 'resolveClash';
    }
  | {
      type: 'checkGameOver';
    };
