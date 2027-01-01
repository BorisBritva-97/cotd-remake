import { cardPool, canonicalClassId } from './cardParser.js';
import type {
  Card,
  CardEffect,
  CardFilter,
  CombatAction,
  CombatFlag,
  CombatLogEntry,
  CombatLogType,
  CountScale,
  Deck,
  EffectCondition,
  EffectTarget,
  EffectTrigger,
  FlagBuff,
  GameState,
  NegateBuff,
  PlayerState,
  StatName,
  TributeCost,
} from './types.js';

/** Number of cards drawn into each player's opening hand. */
export const STARTING_HAND_SIZE = 3;

export const PLAYER_ONE_ID = 'player-1';
export const PLAYER_TWO_ID = 'player-2';

const ATTACK_CARD_TYPES = new Set<Card['type']>([
  'Melee',
  'Ranged',
  'Magic',
  'Potion',
  'Companion',
]);

function cloneCard(card: Card): Card {
  return {
    ...card,
    attack: Number.isFinite(card.attack) ? card.attack : 0,
    defense: Number.isFinite(card.defense) ? card.defense : 0,
    cost: Number.isFinite(card.cost) ? card.cost : 0,
    delay: Number.isFinite(card.delay) ? Math.max(0, card.delay) : 0,
    effects: Array.isArray(card.effects)
      ? card.effects.map((effect) => ({ ...effect }))
      : [],
  };
}

function cloneGameState(state: GameState): GameState {
  // GameState is designed to contain only JSON-serializable data.
  return JSON.parse(JSON.stringify(state)) as GameState;
}

function normalizeIdentifier(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findPlayerIndex(state: GameState, playerId: string): number {
  const requested = normalizeIdentifier(playerId);

  const index = state.players.findIndex((player, playerIndex) => {
    const aliases = [
      normalizeIdentifier(player.id),
      normalizeIdentifier(player.displayName),
      String(playerIndex + 1),
      `player${playerIndex + 1}`,
      `p${playerIndex + 1}`,
    ];
    return aliases.includes(requested);
  });

  if (index === -1) {
    throw new Error(`Unknown player "${playerId}".`);
  }
  return index;
}

export function getPlayerById(state: GameState, playerId: string): PlayerState {
  const player = state.players[findPlayerIndex(state, playerId)];
  if (player === undefined) {
    throw new Error(`Unknown player "${playerId}".`);
  }
  return player;
}

export function getOpponent(
  state: GameState,
  playerId: string,
): PlayerState {
  const index = findPlayerIndex(state, playerId);
  const opponent = state.players[index === 0 ? 1 : 0];
  if (opponent === undefined) {
    throw new Error('GameState must contain exactly two players.');
  }
  return opponent;
}

/**
 * Cards still belonging to the player's deck. Drawing does not reduce this
 * number; depletion, discarding a played card, and banishment do.
 */
export function getRemainingDeckCards(player: PlayerState): number {
  return player.deck.drawPile.length + player.deck.hand.length;
}

/** Alias expressing the deck-as-health rule. */
export function getHealth(player: PlayerState): number {
  return getRemainingDeckCards(player);
}

function nextLogId(state: GameState): number {
  return state.combatLog.reduce((max, entry) => Math.max(max, entry.id), 0) + 1;
}

function addLog(
  state: GameState,
  type: CombatLogType,
  message: string,
  actorId: string | null = null,
  targetId: string | null = null,
): CombatLogEntry {
  const entry: CombatLogEntry = {
    id: nextLogId(state),
    turn: state.turnNumber,
    type,
    message,
    actorId,
    targetId,
  };
  state.combatLog.push(entry);
  return entry;
}

/**
 * Potions and talismans are "deferred" cards: they cannot be drawn while any
 * normal card remains in the draw pile. They only become drawable once the
 * pile contains nothing but deferred cards.
 */
function isDeferredCard(card: Card): boolean {
  return card.type === 'Potion' || card.type === 'Talisman';
}

function drawCards(
  state: GameState,
  player: PlayerState,
  count: number,
  actorId: string | null = player.id,
  targetId: string | null = player.id,
  options?: { excludeTypes?: readonly Card['type'][] },
): number {
  const requested = Math.max(0, Math.floor(count));
  const drawnCards: Card[] = [];
  const excluded = options?.excludeTypes ?? [];

  for (let drawn = 0; drawn < requested; drawn += 1) {
    const pile = player.deck.drawPile;
    // Deferred cards are skipped while any normal card remains in the pile.
    const hasNormalCard = pile.some((card) => !isDeferredCard(card));
    const index = pile.findIndex(
      (card) =>
        !excluded.includes(card.type) &&
        (!hasNormalCard || !isDeferredCard(card)),
    );
    if (index === -1) break;
    const card = pile.splice(index, 1)[0];
    if (card !== undefined) {
      drawnCards.push(card);
    }
  }

  player.deck.hand.push(...drawnCards);
  const drawnCount = drawnCards.length;

  if (drawnCount > 0) {
    addLog(
      state,
      'draw',
      `${player.displayName} draws ${drawnCount} card${drawnCount === 1 ? '' : 's'}.`,
      actorId,
      targetId,
    );
  } else if (requested > 0) {
    addLog(
      state,
      'draw',
      `${player.displayName} has no cards left to draw.`,
      actorId,
      targetId,
    );
  }

  return drawnCount;
}

function triggerIsAllowed(
  effect: CardEffect,
  allowedTriggers: readonly EffectTrigger[],
): boolean {
  return effect.trigger === undefined || allowedTriggers.includes(effect.trigger);
}

function sumCardEffect(
  card: Card | null | undefined,
  kind: CardEffect['kind'],
  allowedTriggers: readonly EffectTrigger[],
  state?: GameState,
  player?: PlayerState,
): number {
  if (card === null || card === undefined) {
    return 0;
  }
  // Blanked/negated cards have no text: their effects contribute nothing.
  if (!cardTextActive(card)) {
    return 0;
  }

  return card.effects.reduce((total, effect) => {
    if (effect.kind !== kind || !triggerIsAllowed(effect, allowedTriggers)) {
      return total;
    }
    // Conditional bonuses only count while the condition holds.
    // prevSucceeded never applies to stat sums.
    if (effect.condition !== undefined) {
      if (state === undefined || player === undefined) return total;
      if (!conditionHolds(state, player, effect.condition, false, card)) {
        return total;
      }
    }
    // Chance-gated bonuses can't be rolled lazily per call (would reroll
    // every sum), so chance is ignored for stat sums — same as BossEngine.
    return (
      total +
      resolvedEffectAmount(effect, state, player, undefined)
    );
  }, 0);
}

/** Equipped talismans grant their statBuff effects persistently. */
function talismanStatBonus(player: PlayerState, stat: StatName): number {
  const talisman = player.talisman;
  if (talisman === null) return 0;
  return talisman.effects.reduce(
    (total, effect) =>
      effect.kind === 'statBuff' && effect.stat === stat
        ? total + effect.amount
        : total,
    0,
  );
}

/** Base stat plus all active timed buffs and equipped-talisman bonuses. */
function effectiveStat(player: PlayerState, stat: StatName): number {
  return (
    player.stats[stat] +
    talismanStatBonus(player, stat) +
    player.buffs.reduce(
      (total, buff) => total + (buff.stat === stat ? buff.amount : 0),
      0,
    )
  );
}

/** Which stat boosts a card's attack: Ranged→Agility, Magic→Intelligence, else→Strength. */
function attackStatFor(card: Card): StatName {
  if (card.type === 'Ranged') return 'agility';
  if (card.type === 'Magic') return 'intelligence';
  return 'strength';
}

const ATTACK_TRIGGERS: readonly EffectTrigger[] = [
  'onPlay',
  'onAttack',
  'passive',
];
const DEFENSE_TRIGGERS: readonly EffectTrigger[] = [
  'onPlay',
  'onDefense',
  'passive',
];
// Effects belonging to an equipped talisman remain active while equipped.
// In addition to "passive", accept the natural on-play/on-attack/on-defense
// timings used by talisman designs such as Counterweight Charm.
const TALISMAN_ATTACK_TRIGGERS: readonly EffectTrigger[] = [
  'onPlay',
  'onAttack',
  'passive',
];
const TALISMAN_DEFENSE_TRIGGERS: readonly EffectTrigger[] = [
  'onPlay',
  'onDefense',
  'passive',
];

const DEPLETION_TRIGGERS: readonly EffectTrigger[] = ['onDeplete'];
/** Kinds resolved by applyImmediateCardEffects at play time. */
const PLAY_PACK_KINDS: ReadonlySet<CardEffect['kind']> = new Set([
  'drawCards',
  'addDamageCounters',
  'preventDepletion',
  'shield',
  'gainCounter',
]);
const ON_DISCARD_TRIGGERS: readonly EffectTrigger[] = ['onDiscard'];
const ON_BANISH_TRIGGERS: readonly EffectTrigger[] = ['onBanish'];
const ON_ATTACK_SUCCESS_TRIGGERS: readonly EffectTrigger[] = [
  'onAttackSuccess',
];
const ON_DEFENSE_SUCCESS_TRIGGERS: readonly EffectTrigger[] = [
  'onDefenseSuccess',
];

/** Cards that strip effects must leave alone until nothing else remains. */
function isProtectedCard(card: Card): boolean {
  return card.awakening === true || card.type === 'Talisman';
}

/** Does a card match an optional type/element/tag/name filter? */
function matchesFilter(card: Card, filter: CardFilter | undefined): boolean {
  if (filter === undefined) return true;
  if (filter.types !== undefined && !filter.types.includes(card.type)) {
    return false;
  }
  if (
    filter.elements !== undefined &&
    !filter.elements.includes(card.element)
  ) {
    return false;
  }
  if (filter.tags !== undefined) {
    const lowerTags = (card.tags ?? []).map((tag) => tag.toLowerCase());
    if (!filter.tags.some((tag) => lowerTags.includes(tag.toLowerCase()))) {
      return false;
    }
  }
  if (filter.names !== undefined) {
    const lowerName = card.name.toLowerCase();
    if (!filter.names.some((name) => lowerName.includes(name.toLowerCase()))) {
      return false;
    }
  }
  if (filter.blankedOnly === true && card.blanked !== true) {
    return false;
  }
  return true;
}

/** Blanked cards lose all text but keep stats; negated cards are 0/0. */
function cardTextActive(card: Card): boolean {
  return card.blanked !== true && card.negated !== true;
}

function cardStatValue(card: Card, stat: 'attack' | 'defense'): number {
  if (card.negated === true) return 0;
  return stat === 'attack' ? card.attack : card.defense;
}

/**
 * Evaluate an effect's state condition. `prevSucceeded` is set by
 * resolveCardEffects when the previous effect in the same pass did work.
 */
function conditionHolds(
  state: GameState,
  player: PlayerState,
  condition: EffectCondition | undefined,
  prevSucceeded: boolean,
  card?: Card,
): boolean {
  if (condition === undefined) return true;
  switch (condition.kind) {
    case 'survivorAtLeast':
      return getRemainingDeckCards(player) >= condition.count;
    case 'survivorBelow':
      return getRemainingDeckCards(player) < condition.count;
    case 'hasDamageCounters':
      return player.damageCounters >= condition.count;
    case 'hasCounter':
      return getCounterValue(player, condition.counterType) >= condition.count;
    case 'cardHasTag':
      return (
        (card?.classes ?? []).some(
          (cls) => cls.toLowerCase() === condition.tag.toLowerCase(),
        ) ||
        (card?.tags ?? []).some(
          (tag) => tag.toLowerCase() === condition.tag.toLowerCase(),
        )
      );
    case 'playerClassIs':
      return (
        player.classId !== undefined &&
        canonicalClassId(player.classId) === condition.className.toLowerCase()
      );
    case 'prevSucceeded':
      return prevSucceeded;
    case 'opponentDiscardTypeAtLeast': {
      const opponent = getOpponent(state, player.id);
      return (
        opponent.deck.discardPile.filter((card) => card.type === condition.type)
          .length >= condition.count
      );
    }
  }
}

/**
 * Deterministic chance roll: seeded from GameState + salt so replays are
 * reproducible, like healCards' shuffle.
 */
function chancePasses(
  state: GameState,
  salt: number,
  chance: number | undefined,
): boolean {
  if (chance === undefined) return true;
  return makeRandom(stateSeed(state, salt))() < Math.min(1, Math.max(0, chance));
}

/**
 * Resolve an effect's target list. In 1v1 'allies' is just the owner (no
 * ally side exists) and 'everyone' hits both fighters.
 */
function resolveTargets(
  state: GameState,
  owner: PlayerState,
  target: EffectTarget | undefined,
): PlayerState[] {
  const opponent = getOpponent(state, owner.id);
  switch (target ?? 'opponent') {
    case 'self':
      return [owner];
    case 'allies':
      return [owner];
    case 'everyone':
      return [owner, opponent];
    case 'opponent':
    default:
      return [opponent];
  }
}

/** Log directly, or defer the entry so chained triggers log in order. */
function effectLog(
  state: GameState,
  deferred: CombatLogEntry[] | undefined,
  type: CombatLogType,
  message: string,
  actorId: string | null,
  targetId: string | null,
  source?: string,
): void {
  if (deferred !== undefined) {
    deferred.push({
      id: 0,
      turn: state.turnNumber,
      type,
      message,
      actorId,
      targetId,
      ...(source === undefined ? {} : { source }),
    });
    return;
  }
  const entry = addLog(state, type, message, actorId, targetId);
  if (source !== undefined) entry.source = source;
}

/** Fire a card's on-banish effects when it enters the banished pile. */
function fireBanishTriggers(
  state: GameState,
  owner: PlayerState,
  card: Card,
  deferred?: CombatLogEntry[],
): void {
  resolveCardEffects(state, owner, card, ON_BANISH_TRIGGERS, {
    includeUntimed: false,
    deferred,
    saltBase: 4000,
  });
}

/**
 * Track clashes where neither fighter committed a card. The first two
 * mutual passes are free; every further one costs each player a card
 * (silent exhaustion) so a game of unplayable hands cannot deadlock —
 * the deck is health, and refusing to fight is tiring.
 */
function resolveStall(state: GameState, bothPassed: boolean): void {
  if (!bothPassed) {
    state.stallCount = 0;
    return;
  }
  state.stallCount = (state.stallCount ?? 0) + 1;
  if (state.stallCount < 3) return;
  for (const player of state.players) {
    const removed = stripFromDeck(
      state,
      player,
      1,
      'displace',
      undefined,
      undefined,
      8100,
    );
    if (removed > 0) {
      addLog(
        state,
        'depletion',
        `${player.displayName} succumbs to exhaustion and loses a card.`,
        player.id,
        player.id,
      );
    }
  }
}

/** Move a card into the banished pile and fire its on-banish effects. */
function banishCard(
  state: GameState,
  player: PlayerState,
  card: Card,
  source?: string,
  deferred?: CombatLogEntry[],
): void {
  player.deck.banishedPile.push(card);
  effectLog(
    state,
    deferred,
    'system',
    `${player.displayName}'s ${card.name} is banished.`,
    player.id,
    player.id,
    source,
  );
  fireBanishTriggers(state, player, card, deferred);
}

/**
 * Remove `amount` cards from a player's deck (draw pile first, then hand).
 * `mode` controls the destination pile and which triggers fire:
 *  - 'deplete': discard pile + onDeplete effects (potions etc.)
 *  - 'displace': discard pile, no triggers
 *  - 'banish': banished pile + onBanish effects
 * `filter` restricts which cards can be taken ('Deplete a Potion');
 * `filter.eachType` applies `amount` per matching card type.
 * Protected cards (talismans/awakening reserves) are skipped until they
 * are all that remains.
 */
function stripFromDeck(
  state: GameState,
  player: PlayerState,
  amount: number,
  mode: 'deplete' | 'displace' | 'banish',
  filter?: CardFilter,
  deferred?: CombatLogEntry[],
  saltBase = 0,
): number {
  if (filter?.eachType === true) {
    const types = new Set<Card['type']>();
    for (const card of player.deck.drawPile.concat(player.deck.hand)) {
      if (matchesFilter(card, filter)) types.add(card.type);
    }
    let total = 0;
    for (const type of types) {
      total += stripFromDeck(
        state,
        player,
        amount,
        mode,
        { ...filter, eachType: false, types: [type] },
        deferred,
        saltBase,
      );
    }
    return total;
  }

  let remaining = Math.max(0, Math.floor(amount));
  let removed = 0;
  const eligible = (card: Card) =>
    matchesFilter(card, filter) && !isProtectedCard(card);
  const allowProtected = () =>
    !player.deck.drawPile
      .concat(player.deck.hand)
      .some((card) => matchesFilter(card, filter) && !isProtectedCard(card));
  const pickIndex = (pile: Card[]): number => {
    if (pile.length === 0) return -1;
    if (allowProtected()) {
      return pile.findIndex((card) => matchesFilter(card, filter));
    }
    return pile.findIndex(eligible);
  };

  while (remaining > 0) {
    let pile = player.deck.drawPile;
    let index = pickIndex(pile);
    if (index < 0) {
      pile = player.deck.hand;
      index = pickIndex(pile);
    }
    if (index < 0) break;
    const card = pile.splice(index, 1)[0];
    if (card === undefined) break;
    if (mode === 'banish') {
      player.deck.banishedPile.push(card);
      fireBanishTriggers(state, player, card, deferred);
    } else {
      player.deck.discardPile.push(card);
      if (mode === 'deplete') {
        triggerDepletedCardEffects(state, player, card, deferred);
      }
    }
    remaining -= 1;
    removed += 1;
  }
  return removed;
}

/** Discard up to `amount` random hand cards; they fire onDiscard effects. */
function discardFromHand(
  state: GameState,
  owner: PlayerState,
  target: PlayerState,
  sourceCard: Card,
  amount: number,
  filter: CardFilter | undefined,
  deferred: CombatLogEntry[] | undefined,
  salt: number,
): number {
  let removed = 0;
  const random = makeRandom(stateSeed(state, salt));
  while (removed < amount && target.deck.hand.length > 0) {
    // Enemy discards can never reduce a fighter below 1 remaining card.
    if (target !== owner && getRemainingDeckCards(target) <= 1) break;
    const candidates = target.deck.hand
      .map((card, index) => ({ card, index }))
      .filter(({ card }) => matchesFilter(card, filter));
    if (candidates.length === 0) break;
    const pick = candidates[Math.floor(random() * candidates.length)];
    if (pick === undefined) break;
    const [discarded] = target.deck.hand.splice(pick.index, 1);
    if (discarded === undefined) break;
    target.deck.discardPile.push(discarded);
    resolveCardEffects(state, target, discarded, ON_DISCARD_TRIGGERS, {
      includeUntimed: false,
      deferred,
      saltBase: salt + 13,
    });
    removed += 1;
  }
  if (removed > 0) {
    effectLog(
      state,
      deferred,
      'system',
      `${owner.displayName}'s ${sourceCard.name} discards ${removed} of ${target.displayName}'s hand card${removed === 1 ? '' : 's'}.`,
      owner.id,
      target.id,
      sourceCard.name,
    );
  }
  return removed;
}

/** Create copies of a pool card into each target's chosen deck zone. */
function createCards(
  state: GameState,
  owner: PlayerState,
  sourceCard: Card,
  effect: Extract<CardEffect, { kind: 'createCard' }>,
  deferred: CombatLogEntry[] | undefined,
): number {
  const source = cardPool.find((entry) => entry.id === effect.cardId);
  if (source === undefined) {
    effectLog(
      state,
      deferred,
      'system',
      `${owner.displayName}'s ${sourceCard.name} fails — unknown card "${effect.cardId}".`,
      owner.id,
      null,
      sourceCard.name,
    );
    return 0;
  }
  const count = Math.max(1, Math.floor(effect.count ?? 1));
  const destination = effect.destination ?? 'drawPile';
  let created = 0;
  for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
    for (let index = 0; index < count; index += 1) {
      target.deck[destination].push(cloneCard(source));
    }
    created += count;
    effectLog(
      state,
      deferred,
      'system',
      `${owner.displayName}'s ${sourceCard.name} creates ${count} × ${source.name} in ${target.displayName}'s ${destination}.`,
      owner.id,
      target.id,
      sourceCard.name,
    );
  }
  return created;
}

/** Does the player's active card carry a combat flag? */
function hasFlag(
  state: GameState,
  player: PlayerState,
  flag: CombatFlag,
): boolean {
  const card = player.activeCard?.card;
  if (card === null || card === undefined || !cardTextActive(card)) {
    return false;
  }
  if (card.flags?.includes(flag) === true) return true;
  for (const buff of player.flagBuffs ?? []) {
    if (
      buff.flag === flag &&
      (buff.turnsRemaining === undefined || buff.turnsRemaining > 0) &&
      (buff.usesLeft === undefined || buff.usesLeft > 0) &&
      (buff.nameMatch === undefined ||
        card.name.toLowerCase().includes(buff.nameMatch.toLowerCase())) &&
      (buff.tagMatch === undefined ||
        (card.tags ?? []).some(
          (tag) => tag.toLowerCase() === buff.tagMatch!.toLowerCase(),
        ))
    ) {
      return true;
    }
  }
  // Intrinsic conditional flags are re-evaluated every clash.
  return card.effects.some(
    (effect) =>
      effect.kind === 'combatFlag' &&
      effect.flag === flag &&
      effect.duration === undefined &&
      effect.uses === undefined &&
      effect.nameMatch === undefined &&
      effect.tagMatch === undefined &&
      (effect.target === undefined || effect.target === 'self') &&
      conditionHolds(state, player, effect.condition, false, card),
  );
}

/** Consume one use of a limited-use flag after it affected a clash. */
function consumeFlagUse(player: PlayerState, flag: CombatFlag): void {
  for (const buff of player.flagBuffs ?? []) {
    if (buff.flag === flag && buff.usesLeft !== undefined && buff.usesLeft > 0) {
      buff.usesLeft -= 1;
    }
  }
}

/**
 * "Next card you play" flag buffs (nameMatch, e.g. Kobold Fizz): when the
 * player commits their next card, matching buffs convert into that card's
 * own combat flags and the window always closes — used or not.
 */
function applyNextCardFlags(player: PlayerState, card: Card): void {
  const pending = (player.flagBuffs ?? []).filter(
    (buff) => buff.nameMatch !== undefined || buff.tagMatch !== undefined,
  );
  if (pending.length === 0) return;
  const lowerName = card.name.toLowerCase();
  const lowerTags = (card.tags ?? []).map((tag) => tag.toLowerCase());
  for (const buff of pending) {
    const nameHit =
      buff.nameMatch !== undefined &&
      lowerName.includes(buff.nameMatch.toLowerCase());
    const tagHit =
      buff.tagMatch !== undefined &&
      lowerTags.includes(buff.tagMatch.toLowerCase());
    if (nameHit || tagHit) {
      card.flags = [...new Set([...(card.flags ?? []), buff.flag])];
    }
  }
  player.flagBuffs = (player.flagBuffs ?? []).filter(
    (buff) => buff.nameMatch === undefined && buff.tagMatch === undefined,
  );
}

/* ------------------------------------------------------------------ */
/* Typed counters, shield, tribute/sacrifice, blank/negate helpers     */
/* ------------------------------------------------------------------ */

/**
 * Typed counters live in their own pool. 'Damage' is backed by the legacy
 * damageCounters field so old and new card text share one pool.
 */
function counterKey(counterType: string): string {
  return counterType.trim().toLowerCase();
}

function getCounterValue(player: PlayerState, counterType: string): number {
  if (counterKey(counterType) === 'damage') return player.damageCounters;
  return player.counters?.[counterKey(counterType)] ?? 0;
}

function addCounterValue(
  player: PlayerState,
  counterType: string,
  amount: number,
): void {
  const key = counterKey(counterType);
  if (key === 'damage') {
    player.damageCounters = Math.max(0, player.damageCounters + amount);
    return;
  }
  const counters = (player.counters ??= {});
  counters[key] = Math.max(0, (counters[key] ?? 0) + amount);
}

function expendCounterValue(
  player: PlayerState,
  counterType: string,
  upTo: number,
): number {
  const key = counterKey(counterType);
  const available =
    key === 'damage' ? player.damageCounters : (player.counters?.[key] ?? 0);
  const spent = Math.min(available, Math.max(0, Math.floor(upTo)));
  if (key === 'damage') {
    player.damageCounters -= spent;
  } else if (player.counters !== undefined) {
    player.counters[key] = Math.max(0, (player.counters[key] ?? 0) - spent);
  }
  return spent;
}

/** Per-resolution context shared across effects in one resolveCardEffects pass. */
interface ResolveContext {
  prevSucceeded: boolean;
  /** Cards stripped earlier in this pass (for "depleted in this way"). */
  lastStripped: number;
  /** Counters expended earlier in this pass (for "counter expended"). */
  lastExpended: Record<string, number>;
}

/**
 * Evaluate a CountScale: how many units the "for each" clause counts.
 * Sources: filtered cards in a zone, typed counters, or cards stripped
 * earlier in this resolution pass.
 */
function countScaleUnits(
  state: GameState,
  owner: PlayerState,
  scale: CountScale,
  ctx: ResolveContext | undefined,
): number {
  if (scale.strippedThisPass === true) {
    return ctx?.lastStripped ?? 0;
  }
  if (scale.counterType !== undefined) {
    if (scale.expended === true) {
      return ctx?.lastExpended?.[scale.counterType] ?? 0;
    }
    return getCounterValue(owner, scale.counterType);
  }
  const zoneOwner =
    scale.opponent === true ? getOpponent(state, owner.id) : owner;
  const zone = scale.zone ?? 'discardPile';
  const cards =
    zone === 'hand'
      ? zoneOwner.deck.hand
      : zone === 'drawPile'
        ? zoneOwner.deck.drawPile
        : zone === 'banishedPile'
          ? zoneOwner.deck.banishedPile
          : zoneOwner.deck.discardPile;
  return cards.filter((card) => matchesFilter(card, scale.filter)).length;
}

/**
 * Resolved numeric amount for an effect: base `amount` plus `scale.per` ×
 * the counted units. Used by both instant resolution and stat sums.
 */
function resolvedEffectAmount(
  effect: { amount?: number; scale?: CountScale },
  state: GameState | undefined,
  owner: PlayerState | undefined,
  ctx?: ResolveContext,
): number {
  const base = 'amount' in effect ? (effect.amount ?? 0) : 0;
  if (effect.scale === undefined || state === undefined || owner === undefined) {
    return base;
  }
  return base + effect.scale.per * countScaleUnits(state, owner, effect.scale, ctx);
}

/**
 * Pay a tribute/sacrifice gate: banish `count` matching cards — tribute
 * from the owner's hand, sacrifice from the owner's draw pile. Returns
 * false when the cost cannot be paid (the gated effect then does nothing).
 */
function payTributeCost(
  state: GameState,
  owner: PlayerState,
  sourceCard: Card,
  tribute: TributeCost,
  salt: number,
): boolean {
  const zone =
    tribute.zone === 'hand' ? owner.deck.hand : owner.deck.drawPile;
  const candidates = zone
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => matchesFilter(entry, tribute.filter));
  if (candidates.length < tribute.count) {
    effectLog(
      state,
      undefined,
      'system',
      `${owner.displayName} cannot pay the tribute for ${sourceCard.name} — not enough matching cards.`,
      owner.id,
      null,
      sourceCard.name,
    );
    return false;
  }
  const random = makeRandom(stateSeed(state, salt));
  const chosen = new Set<number>();
  while (chosen.size < tribute.count) {
    const pick = Math.floor(random() * candidates.length);
    const candidate = candidates[pick];
    if (candidate === undefined || chosen.has(candidate.index)) continue;
    chosen.add(candidate.index);
  }
  const paid = [...chosen]
    .sort((a, b) => b - a)
    .map((index) => zone.splice(index, 1)[0])
    .filter((entry): entry is Card => entry !== undefined);
  for (const sacrificed of paid) {
    owner.deck.banishedPile.push(sacrificed);
    fireBanishTriggers(state, owner, sacrificed);
  }
  effectLog(
    state,
    undefined,
    'system',
    `${owner.displayName} tributes ${paid.map((entry) => entry.name).join(', ')} for ${sourceCard.name}.`,
    owner.id,
    null,
    sourceCard.name,
  );
  return true;
}

/** Does a negate window match a card the opponent just played? */
function negateWindowMatches(
  buff: NegateBuff,
  card: Card,
): boolean {
  return matchesFilter(card, buff.filter);
}

/**
 * Negation windows live on the player being attacked: when the opponent
 * commits a card, matching windows negate it (0/0, no text) and are
 * consumed. Windows with a duration also tick in tickBuffs.
 */
function applyNegateWindows(
  state: GameState,
  defender: PlayerState,
  card: Card,
): { banish: boolean } {
  let banish = false;
  const windows = defender.negateBuffs ?? [];
  for (const buff of windows) {
    if (
      (buff.usesLeft === undefined || buff.usesLeft > 0) &&
      (buff.turnsRemaining === undefined || buff.turnsRemaining > 0) &&
      negateWindowMatches(buff, card)
    ) {
      card.negated = true;
      banish = banish || buff.banish === true;
      if (buff.usesLeft !== undefined) buff.usesLeft -= 1;
      addLog(
        state,
        'combat',
        `${defender.displayName}'s ${buff.source} negates ${card.name}.`,
        defender.id,
        null,
      ).source = buff.source;
      break;
    }
  }
  return { banish };
}

/**
 * "Card must be played": if the fighter has no committed card, auto-play
 * their best available hand card (talisman equips and instant cards
 * resolve first, looping until a clashing card or an empty hand). Returns
 * the possibly-updated state.
 */
function ensureActiveCard(state: GameState, playerId: string): GameState {
  for (let guard = 0; guard < 12; guard += 1) {
    const player = state.players.find((entry) => entry.id === playerId);
    if (
      player === undefined ||
      player.activeCard !== null ||
      player.deck.hand.length === 0
    ) {
      return state;
    }
    // playCardInternal returns a fresh state; talismans and instant cards
    // resolve without committing, so loop until a clashing card or empty.
    state = playCardInternal(state, playerId, 0);
  }
  return state;
}

/**
 * Tick timed buffs down once per clash: stat buffs expire by
 * turnsRemaining, flag buffs additionally expire when their uses run out.
 */
function tickBuffs(state: GameState): void {
  for (const player of state.players) {
    for (const buff of player.buffs) {
      buff.turnsRemaining -= 1;
    }
    const expired = player.buffs.filter((buff) => buff.turnsRemaining <= 0);
    player.buffs = player.buffs.filter((buff) => buff.turnsRemaining > 0);
    for (const buff of expired) {
      addLog(
        state,
        'system',
        `${player.displayName}'s +${buff.amount} ${buff.stat} from ${buff.source} fades.`,
        player.id,
        player.id,
      );
    }
    for (const buff of player.flagBuffs ?? []) {
      if (buff.turnsRemaining !== undefined) {
        buff.turnsRemaining -= 1;
      }
    }
    player.flagBuffs = (player.flagBuffs ?? []).filter(
      (buff) =>
        (buff.turnsRemaining === undefined || buff.turnsRemaining > 0) &&
        (buff.usesLeft === undefined || buff.usesLeft > 0),
    );
    for (const buff of player.negateBuffs ?? []) {
      if (buff.turnsRemaining !== undefined) {
        buff.turnsRemaining -= 1;
      }
    }
    player.negateBuffs = (player.negateBuffs ?? []).filter(
      (buff) =>
        (buff.turnsRemaining === undefined || buff.turnsRemaining > 0) &&
        (buff.usesLeft === undefined || buff.usesLeft > 0),
    );
  }
}

function formatSigned(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

function summarizeTalisman(card: Card): string {
  const notes: string[] = [];
  const attackBonus = sumCardEffect(card, 'attackBonus', TALISMAN_ATTACK_TRIGGERS);
  const defenseBonus = sumCardEffect(
    card,
    'defenseBonus',
    TALISMAN_DEFENSE_TRIGGERS,
  );
  const bonusDamage = sumCardEffect(card, 'bonusDamage', TALISMAN_ATTACK_TRIGGERS);
  const preventDepletion = sumCardEffect(
    card,
    'preventDepletion',
    TALISMAN_DEFENSE_TRIGGERS,
  );
  const counterDamage = sumCardEffect(
    card,
    'damagePerCounter',
    TALISMAN_ATTACK_TRIGGERS,
  );

  if (attackBonus !== 0) notes.push(`${formatSigned(attackBonus)} attack`);
  if (defenseBonus !== 0) notes.push(`${formatSigned(defenseBonus)} defense`);
  if (bonusDamage !== 0) notes.push(`${formatSigned(bonusDamage)} damage`);
  if (preventDepletion !== 0) {
    notes.push(`prevents ${preventDepletion} depletion`);
  }
  if (counterDamage !== 0) {
    notes.push(`${formatSigned(counterDamage)} damage per damage counter`);
  }

  return notes.length > 0 ? ` Passive effects: ${notes.join(', ')}.` : '';
}

function shouldBanishOnResolve(card: Card): boolean {
  return card.effects.some(
    (effect) =>
      effect.kind === 'custom' &&
      effect.name.toLowerCase().includes('banish') &&
      (effect.trigger === undefined || effect.trigger === 'onResolve'),
  );
}

function applyImmediateCardEffects(
  state: GameState,
  player: PlayerState,
  card: Card,
): void {
  const ctx: ResolveContext = { prevSucceeded: false, lastStripped: 0, lastExpended: {} };
  if (!cardTextActive(card)) return;
  for (const [effectIndex, effect] of card.effects.entries()) {
    if (effect.trigger !== undefined && effect.trigger !== 'onPlay') {
      continue;
    }
    if (effect.kind === 'custom' || effect.kind === 'negateSelf') continue;
    if (
      effect.condition !== undefined &&
      !conditionHolds(state, player, effect.condition, ctx.prevSucceeded, card)
    ) {
      ctx.prevSucceeded = false;
      continue;
    }
    if (
      effect.chance !== undefined &&
      !chancePasses(state, 6200 + effectIndex * 31, effect.chance)
    ) {
      ctx.prevSucceeded = false;
      continue;
    }
    if (
      effect.tribute !== undefined &&
      !payTributeCost(state, player, card, effect.tribute, 6200 + effectIndex * 31)
    ) {
      ctx.prevSucceeded = false;
      continue;
    }

    const amount = Math.abs(
      Math.floor(resolvedEffectAmount(effect, state, player, ctx)),
    );
    if (effect.kind === 'drawCards') {
      drawCards(state, player, amount);
    } else if (effect.kind === 'addDamageCounters') {
      player.damageCounters = Math.max(0, player.damageCounters + amount);
      addLog(
        state,
        'system',
        `${player.displayName} gains ${amount} damage counter${amount === 1 ? '' : 's'}.`,
        player.id,
        player.id,
      );
    } else if (effect.kind === 'shield') {
      if (amount > 0) {
        player.shield = (player.shield ?? 0) + amount;
        addLog(
          state,
          'system',
          `${player.displayName} gains ${amount} shield.`,
          player.id,
          player.id,
        );
      }
    } else if (effect.kind === 'gainCounter') {
      if (amount > 0) {
        addCounterValue(player, effect.counterType, amount);
        addLog(
          state,
          'system',
          `${player.displayName} gains ${amount} ${effect.counterType} counter${amount === 1 ? '' : 's'}.`,
          player.id,
          player.id,
        );
      }
    } else if (effect.kind === 'preventDepletion') {
      // A passive talisman prevention effect is calculated during combat
      // resolution instead of being stockpiled every time it is played.
      // After the guard above, an undefined trigger denotes the passive
      // default for an equipped talisman; explicit passive effects returned
      // earlier and are likewise calculated during combat resolution.
      const isPassiveTalismanEffect =
        card.type === 'Talisman' && effect.trigger !== 'onPlay';
      if (!isPassiveTalismanEffect) {
        player.depletionShield += amount;
        addLog(
          state,
          'system',
          `${player.displayName} gains a shield preventing ${amount} depletion.`,
          player.id,
          player.id,
        );
      }
    }
  }
}

function createPlayer(
  id: string,
  displayName: string,
  cards: readonly Card[],
  classId?: string,
): PlayerState {
  const deck: Deck = {
    drawPile: cards.map((card) => cloneCard(card)),
    hand: [],
    discardPile: [],
    banishedPile: [],
  };

  return {
    id,
    displayName,
    ...(classId === undefined ? {} : { classId }),
    deck,
    activeCard: null,
    talisman: null,
    damageCounters: 0,
    depletionShield: 0,
    stats: {
      strength: 0,
      agility: 0,
      intelligence: 0,
      resistance: 0,
    },
    buffs: [],
    flagBuffs: [],
    shield: 0,
    counters: {},
    negateBuffs: [],
  };
}

function hashDecks(deckA: readonly Card[], deckB: readonly Card[]): number {
  let hash = 5381;
  const visit = (card: Card): void => {
    const text = `${card.id}:${card.name}:`;
    for (let i = 0; i < text.length; i += 1) {
      hash = (hash * 33 + text.charCodeAt(i)) >>> 0;
    }
  };
  deckA.forEach(visit);
  deckB.forEach(visit);
  return hash;
}

function createBattle(
  deckA: readonly Card[],
  deckB: readonly Card[],
  classIdA?: string,
  classIdB?: string,
): GameState {
  if (!Array.isArray(deckA) || !Array.isArray(deckB)) {
    throw new TypeError('initBattle requires two arrays of cards.');
  }

  const playerOne = createPlayer(PLAYER_ONE_ID, 'Player 1', deckA, classIdA);
  const playerTwo = createPlayer(PLAYER_TWO_ID, 'Player 2', deckB, classIdB);
  const hash = hashDecks(deckA, deckB);
  // The opening attacker is effectively random: decks are shuffled per
  // battle, so the deck hash varies while staying deterministic per matchup.
  const firstAttackerId = hash % 2 === 0 ? PLAYER_ONE_ID : PLAYER_TWO_ID;
  const state: GameState = {
    id: `battle-${hash.toString(36)}`,
    players: [playerOne, playerTwo],
    currentPlayerId: firstAttackerId,
    turnNumber: 1,
    stepNumber: 0,
    phase: 'main',
    winnerId: null,
    loserId: null,
    combatLog: [],
  };

  addLog(
    state,
    'battle',
    `Battle started. Player 1 and Player 2 each have ${STARTING_HAND_SIZE} cards in their opening hand.`,
    null,
    null,
  );
  // Opening hands never contain potions.
  drawCards(state, playerOne, STARTING_HAND_SIZE, null, playerOne.id, {
    excludeTypes: ['Potion'],
  });
  drawCards(state, playerTwo, STARTING_HAND_SIZE, null, playerTwo.id, {
    excludeTypes: ['Potion'],
  });

  return checkGameOverInternal(state);
}

function playCardInternal(
  inputState: GameState,
  playerId: string,
  cardIndex: number,
): GameState {
  const state = cloneGameState(inputState);

  if (state.phase === 'ended') {
    throw new Error('Cannot play a card after the battle has ended.');
  }

  const player = getPlayerById(state, playerId);
  const opponent = getOpponent(state, player.id);

  if (!Number.isInteger(cardIndex) || cardIndex < 0 || cardIndex >= player.deck.hand.length) {
    throw new RangeError(
      `${player.displayName} has no card at hand index ${cardIndex}.`,
    );
  }

  const removed = player.deck.hand.splice(cardIndex, 1);
  const playedCard = removed[0];
  if (playedCard === undefined) {
    throw new RangeError(`${player.displayName} has no card at hand index ${cardIndex}.`);
  }
  const card: Card = cloneCard(playedCard);
  // Pending "next card" flag windows (e.g. Kobold Fizz) resolve against
  // this play: matching names/tags gain the flag on this card, and the
  // window closes either way.
  applyNextCardFlags(player, card);

  // Negation: the opponent's negate windows can turn this card into a
  // 0/0 vanilla; self-negate costs ("negate X unless you expend N
  // counters") and chance-based self-negation are checked here too.
  let banishOnSpend = false;
  if (card.negated !== true) {
    const window = applyNegateWindows(state, opponent, card);
    banishOnSpend = window.banish;
  }
  if (
    card.negated !== true &&
    card.negateUnless !== undefined
  ) {
    if (getCounterValue(player, card.negateUnless.counterType) >= card.negateUnless.amount) {
      expendCounterValue(player, card.negateUnless.counterType, card.negateUnless.amount);
      addLog(
        state,
        'system',
        `${player.displayName} expends ${card.negateUnless.amount} ${card.negateUnless.counterType} counter${card.negateUnless.amount === 1 ? '' : 's'} to keep ${card.name} live.`,
        player.id,
        player.id,
      );
    } else {
      card.negated = true;
      addLog(
        state,
        'combat',
        `${card.name} is negated — ${player.displayName} cannot pay the cost.`,
        player.id,
        player.id,
      ).source = card.name;
    }
  }
  if (card.negated !== true) {
    for (const effect of card.effects) {
      if (
        effect.kind === 'negateSelf' &&
        chancePasses(state, 7100 + cardIndex * 17, effect.chance)
      ) {
        card.negated = true;
        addLog(
          state,
          'combat',
          `${card.name} is negated.`,
          player.id,
          opponent.id,
        ).source = card.name;
        break;
      }
    }
  }

  if (card.type === 'Talisman') {
    if (player.talisman !== null) {
      player.deck.discardPile.push(player.talisman);
      addLog(
        state,
        'talisman',
        `${player.displayName} replaces ${player.talisman.name} with ${card.name}; ${player.talisman.name} is discarded.`,
        player.id,
        opponent.id,
      );
    }
    player.talisman = card;
    addLog(
      state,
      'talisman',
      `${player.displayName} equips ${card.name}.${summarizeTalisman(card)}`,
      player.id,
      opponent.id,
    );
    applyImmediateCardEffects(state, player, card);
    return state;
  }

  if (ATTACK_CARD_TYPES.has(card.type)) {
    if (player.activeCard !== null) {
      const replacedCard = player.activeCard.card;
      player.deck.hand.push(replacedCard);
      addLog(
        state,
        'play',
        `${player.displayName} swaps ${replacedCard.name} back into hand for ${card.name}.`,
        player.id,
        opponent.id,
      );
    }

    player.activeCard = {
      card,
      delayRemaining: Math.max(0, Math.floor(card.delay)),
      ...(banishOnSpend ? { banishOnSpend: true } : {}),
    };
    addLog(
      state,
      'play',
      `${player.displayName} plays ${card.name} (${card.attack} attack, ${card.defense} defense).`,
      player.id,
      opponent.id,
    );
    applyImmediateCardEffects(state, player, card);
    return state;
  }

  // Items and Reactions resolve immediately. applyImmediateCardEffects
  // covers the play-pack kinds (draw, damage counters, depletion shield);
  // the resolver fires every other on-play/untimed effect (heals, buffs,
  // strips, discards, created cards, combat flags) right now.
  addLog(
    state,
    'play',
    `${player.displayName} plays ${card.name}.`,
    player.id,
    opponent.id,
  );
  applyImmediateCardEffects(state, player, card);
  resolveCardEffects(state, player, card, ['onPlay'], {
    includeUntimed: true,
    excludeKinds: PLAY_PACK_KINDS,
    saltBase: 6000,
  });
  if (banishOnSpend) {
    banishCard(state, player, card);
  } else {
    player.deck.discardPile.push(card);
  }
  addLog(
    state,
    'play',
    `${player.displayName} discards ${card.name} after resolving its effect.`,
    player.id,
    opponent.id,
  );
  return state;
}

/**
 * Resolve a card's instant effects for the given trigger pass.
 * Each effect may be gated by `chance` (deterministic seeded roll) and
 * `condition` (survivor/counter/discard/previous-effect checks); a
 * following `prevSucceeded` condition ("if you do…") reads whether the
 * previous effect did work.
 *
 * Stat-sum kinds (attackBonus, defenseBonus, bonusDamage,
 * damagePerCounter, preventDepletion) are applied by the combat-power
 * calculations, not here. `includeUntimed` controls whether effects with
 * no explicit trigger fire — true for primary clash/play passes, false
 * for secondary success/depletion/discard/banish passes.
 */
function resolveCardEffects(
  state: GameState,
  owner: PlayerState,
  card: Card,
  allowedTriggers: readonly EffectTrigger[],
  options: {
    includeUntimed?: boolean;
    deferred?: CombatLogEntry[];
    saltBase?: number;
    /** Restrict resolution to these effect kinds (play-pack passes). */
    onlyKinds?: ReadonlySet<CardEffect['kind']>;
    /** Skip these effect kinds entirely (already handled elsewhere). */
    excludeKinds?: ReadonlySet<CardEffect['kind']>;
    /**
     * Clash-time passes: drawCards/addDamageCounters with an onPlay or
     * untimed trigger already fired when the card was played, so they are
     * skipped here. Explicit combat-timing triggers still fire.
     */
    clashTime?: boolean;
  } = {},
): void {
  const includeUntimed = options.includeUntimed ?? true;
  const deferred = options.deferred;
  const saltBase = options.saltBase ?? 0;
  const clashTime = options.clashTime ?? false;
  const ctx: ResolveContext = { prevSucceeded: false, lastStripped: 0, lastExpended: {} };

  // Blanked and negated cards have no text: nothing resolves.
  if (!cardTextActive(card)) return;

  for (const [effectIndex, effect] of card.effects.entries()) {
    if (effect.trigger !== undefined) {
      if (!allowedTriggers.includes(effect.trigger)) continue;
    } else if (!includeUntimed) {
      continue;
    }
    if (options.onlyKinds !== undefined && !options.onlyKinds.has(effect.kind)) {
      continue;
    }
    if (options.excludeKinds?.has(effect.kind) === true) {
      continue;
    }
    if (
      clashTime &&
      PLAY_PACK_KINDS.has(effect.kind) &&
      (effect.trigger === undefined || effect.trigger === 'onPlay')
    ) {
      continue;
    }

    const salt = saltBase + effectIndex * 31;
    if (!chancePasses(state, salt, effect.chance)) {
      effectLog(
        state,
        deferred,
        'system',
        `${owner.displayName}'s ${card.name} fizzles (${Math.round((effect.chance ?? 0) * 100)}% chance).`,
        owner.id,
        null,
        card.name,
      );
      ctx.prevSucceeded = false;
      continue;
    }
    if (!conditionHolds(state, owner, effect.condition, ctx.prevSucceeded, card)) {
      ctx.prevSucceeded = false;
      continue;
    }

    // Tribute/sacrifice gate: banish matching cards first; when the cost
    // cannot be paid the effect does not work at all.
    if (effect.tribute !== undefined) {
      if (
        !payTributeCost(
          state,
          owner,
          card,
          effect.tribute,
          saltBase + effectIndex * 31 + 17,
        )
      ) {
        ctx.prevSucceeded = false;
        continue;
      }
    }

    const resolvedAmount = resolvedEffectAmount(effect, state, owner, ctx);
    let succeeded = false;
    switch (effect.kind) {
      case 'heal': {
        const amount = Math.max(0, Math.floor(resolvedAmount));
        if (amount > 0) {
          for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
            const healed = healCards(state, target, amount, salt + 7);
            if (healed > 0) succeeded = true;
            effectLog(
              state,
              deferred,
              'heal',
              `${owner.displayName}'s ${card.name} heals ${healed} card${healed === 1 ? '' : 's'} for ${target.displayName}.`,
              owner.id,
              target.id,
              card.name,
            );
          }
        }
        break;
      }
      case 'drawCards': {
        const amount = Math.max(0, Math.floor(resolvedAmount));
        if (amount > 0) {
          for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
            const drawn = drawCards(state, target, amount, owner.id, target.id);
            if (drawn > 0) succeeded = true;
          }
        }
        break;
      }
      case 'addDamageCounters': {
        const amount = Math.max(0, Math.floor(resolvedAmount));
        if (amount > 0) {
          for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
            target.damageCounters += amount;
            effectLog(
              state,
              deferred,
              'system',
              `${owner.displayName}'s ${card.name} grants ${target.displayName} ${amount} damage counter${amount === 1 ? '' : 's'}.`,
              owner.id,
              target.id,
              card.name,
            );
          }
          succeeded = true;
        }
        break;
      }
      case 'statBuff': {
        const amount = Math.max(0, Math.floor(resolvedAmount));
        const duration = Math.max(1, Math.floor(effect.duration));
        if (amount > 0) {
          for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
            target.buffs.push({
              id: `buff-${state.stepNumber}-${state.combatLog.length}-${effectIndex}-${target.id}`,
              stat: effect.stat,
              amount,
              turnsRemaining: duration,
              source: card.name,
            });
            effectLog(
              state,
              deferred,
              'system',
              `${owner.displayName}'s ${card.name} grants +${amount} ${effect.stat} for ${duration} turn${duration === 1 ? '' : 's'} to ${target.displayName}.`,
              owner.id,
              target.id,
              card.name,
            );
          }
          succeeded = true;
        }
        break;
      }
      case 'depleteOpponent':
      case 'displaceOpponent':
      case 'banishOpponent': {
        const amount = Math.max(0, Math.floor(resolvedAmount));
        if (amount <= 0) break;
        const mode =
          effect.kind === 'depleteOpponent'
            ? ('deplete' as const)
            : effect.kind === 'displaceOpponent'
              ? ('displace' as const)
              : ('banish' as const);
        const verb =
          mode === 'deplete'
            ? 'depletes'
            : mode === 'displace'
              ? 'displaces'
              : 'banishes';
        for (const target of resolveTargets(state, owner, effect.target)) {
          // Reserve the parent entry before stripping so chained triggers
          // (e.g. a depleted potion) log after the effect that caused them.
          const entry: CombatLogEntry = {
            id: 0,
            turn: state.turnNumber,
            type: mode === 'banish' ? 'system' : 'depletion',
            message: '',
            actorId: owner.id,
            targetId: target.id,
            source: card.name,
          };
          if (deferred !== undefined) {
            deferred.push(entry);
          } else {
            entry.id = nextLogId(state);
            state.combatLog.push(entry);
          }
          const removed = stripFromDeck(
            state,
            target,
            amount,
            mode,
            effect.filter,
            deferred,
            salt,
          );
          ctx.lastStripped += removed;
          if (removed > 0) succeeded = true;
          entry.message =
            `${owner.displayName}'s ${card.name} ${verb} ${removed} of ${target.displayName}'s cards.`;
        }
        break;
      }
      case 'discardCards': {
        const amount = Math.max(0, Math.floor(resolvedAmount));
        if (amount <= 0) break;
        if (effect.filter?.eachType === true) {
          for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
            const types = new Set<Card['type']>(
              target.deck.hand
                .filter((entry) => matchesFilter(entry, effect.filter))
                .map((entry) => entry.type),
            );
            for (const type of types) {
              if (
                discardFromHand(
                  state,
                  owner,
                  target,
                  card,
                  amount,
                  { ...effect.filter, eachType: false, types: [type] },
                  deferred,
                  salt + 3,
                ) > 0
              ) {
                succeeded = true;
              }
            }
          }
        } else {
          for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
            if (
              discardFromHand(
                state,
                owner,
                target,
                card,
                amount,
                effect.filter,
                deferred,
                salt + 3,
              ) > 0
            ) {
              succeeded = true;
            }
          }
        }
        break;
      }
      case 'createCard': {
        if (createCards(state, owner, card, effect, deferred) > 0) succeeded = true;
        break;
      }
      case 'combatFlag': {
        const duration = effect.duration === undefined
          ? undefined
          : Math.max(1, Math.floor(effect.duration));
        const uses = effect.uses === undefined
          ? undefined
          : Math.max(1, Math.floor(effect.uses));
        const intrinsic =
          duration === undefined &&
          uses === undefined &&
          effect.nameMatch === undefined &&
          effect.tagMatch === undefined &&
          (effect.target === undefined || effect.target === 'self');
        if (intrinsic) {
          // Conditional intrinsic flag: hasFlag re-checks the condition
          // every clash — no buff is granted.
          succeeded = conditionHolds(state, owner, effect.condition, ctx.prevSucceeded, card);
          break;
        }
        for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
          const buff: FlagBuff = {
            id: `flag-${state.stepNumber}-${state.combatLog.length}-${effectIndex}-${target.id}`,
            flag: effect.flag,
            ...(duration === undefined ? {} : { turnsRemaining: duration }),
            ...(uses === undefined ? {} : { usesLeft: uses }),
            ...(effect.nameMatch === undefined
              ? {}
              : { nameMatch: effect.nameMatch }),
            ...(effect.tagMatch === undefined
              ? {}
              : { tagMatch: effect.tagMatch }),
            source: card.name,
          };
          target.flagBuffs.push(buff);
          effectLog(
            state,
            deferred,
            'system',
            `${owner.displayName}'s ${card.name} grants ${effect.flag} to ${target.displayName}.`,
            owner.id,
            target.id,
            card.name,
          );
          succeeded = true;
        }
        break;
      }
      case 'shield': {
        const amount = Math.max(0, Math.floor(resolvedAmount));
        if (amount > 0) {
          for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
            target.shield = (target.shield ?? 0) + amount;
            effectLog(
              state,
              deferred,
              'system',
              `${owner.displayName}'s ${card.name} grants ${target.displayName} ${amount} shield.`,
              owner.id,
              target.id,
              card.name,
            );
          }
          succeeded = true;
        }
        break;
      }
      case 'gainCounter': {
        const amount = Math.max(0, Math.floor(resolvedAmount));
        if (amount > 0) {
          for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
            addCounterValue(target, effect.counterType, amount);
            effectLog(
              state,
              deferred,
              'system',
              `${owner.displayName}'s ${card.name} grants ${target.displayName} ${amount} ${effect.counterType} counter${amount === 1 ? '' : 's'}.`,
              owner.id,
              target.id,
              card.name,
            );
          }
          succeeded = true;
        }
        break;
      }
      case 'expendCounters': {
        const upTo = Math.max(0, Math.floor(effect.upTo));
        if (upTo <= 0) break;
        // Counters are expended once from the owner; bonus damage then
        // hits each target ("expend 3, +1 damage per counter").
        const spent = expendCounterValue(owner, effect.counterType, upTo);
        if (spent <= 0) break;
        succeeded = true;
        ctx.lastExpended[effect.counterType] =
          (ctx.lastExpended[effect.counterType] ?? 0) + spent;
        effectLog(
          state,
          deferred,
          'system',
          `${owner.displayName}'s ${card.name} expends ${spent} ${effect.counterType} counter${spent === 1 ? '' : 's'}.`,
          owner.id,
          null,
          card.name,
        );
        if (effect.damagePer !== undefined && effect.damagePer > 0) {
          const bonus = spent * effect.damagePer;
          if (bonus > 0) {
            for (const target of resolveTargets(
              state,
              owner,
              effect.target ?? 'opponent',
            )) {
              const removed = stripFromDeck(
                state,
                target,
                bonus,
                'deplete',
                undefined,
                deferred,
                salt + 5,
              );
              effectLog(
                state,
                deferred,
                'combat',
                `${owner.displayName}'s ${card.name} deals ${bonus} damage, depleting ${removed} of ${target.displayName}'s cards.`,
                owner.id,
                target.id,
                card.name,
              );
            }
          }
        }
        break;
      }
      case 'blankCards': {
        const amount = Math.max(0, Math.floor(resolvedAmount));
        if (amount <= 0) break;
        for (const target of resolveTargets(state, owner, effect.target ?? 'opponent')) {
          const candidates = target.deck.drawPile
            .concat(target.deck.discardPile)
            .filter((entry) => entry.cannotBeBlanked !== true);
          if (candidates.length === 0) break;
          const random = makeRandom(stateSeed(state, salt + 11));
          const picked = new Set<number>();
          let blanked = 0;
          while (blanked < amount && picked.size < candidates.length) {
            const index = Math.floor(random() * candidates.length);
            if (picked.has(index)) continue;
            picked.add(index);
            const victim = candidates[index];
            if (victim === undefined || victim.cannotBeBlanked === true) continue;
            victim.blanked = true;
            blanked += 1;
          }
          if (blanked > 0) {
            succeeded = true;
            effectLog(
              state,
              deferred,
              'system',
              `${owner.displayName}'s ${card.name} blanks ${blanked} card${blanked === 1 ? '' : 's'} in ${target.displayName}'s deck.`,
              owner.id,
              target.id,
              card.name,
            );
          }
        }
        break;
      }
      case 'negateNext': {
        for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
          const buff: NegateBuff = {
            id: `neg-${state.stepNumber}-${state.combatLog.length}-${effectIndex}-${target.id}`,
            ...(effect.filter === undefined ? {} : { filter: effect.filter }),
            ...(effect.uses === undefined
              ? {}
              : { usesLeft: Math.max(1, Math.floor(effect.uses)) }),
            ...(effect.duration === undefined
              ? {}
              : { turnsRemaining: Math.max(1, Math.floor(effect.duration)) }),
            ...(effect.banish === true ? { banish: true } : {}),
            source: card.name,
          };
          (target.negateBuffs ??= []).push(buff);
          effectLog(
            state,
            deferred,
            'system',
            `${owner.displayName}'s ${card.name} readies a negation against ${target.displayName}.`,
            owner.id,
            target.id,
            card.name,
          );
          succeeded = true;
        }
        break;
      }
      case 'negateSelf':
      case 'custom':
      default:
        // negateSelf is rolled at play time; stat-sum kinds resolve in
        // sidePower; custom effects need no instant resolution.
        break;
    }
    ctx.prevSucceeded = succeeded;
  }
}

/**
 * Fire a depleted card's "on deplete" effects (e.g. Amnesia Toxin's
 * depleteOpponent, Minor Cure-All's heal, Duelist's statBuff). Any card
 * type may carry on-deplete effects; potions are the common case.
 * Depletion caused by an effect can itself deplete enemy cards, so this
 * may recurse — bounded by the remaining deck sizes.
 */
function triggerDepletedCardEffects(
  state: GameState,
  owner: PlayerState,
  card: Card,
  deferredLogs?: CombatLogEntry[],
): void {
  resolveCardEffects(state, owner, card, DEPLETION_TRIGGERS, {
    includeUntimed: false,
    deferred: deferredLogs,
    saltBase: 5000,
  });
}

/**
 * Deterministic per-state PRNG (mulberry32-style) so heal shuffles are
 * reproducible from GameState alone, like the rest of the engine.
 */
function stateSeed(state: GameState, salt: number): number {
  let hash = 2166136261;
  const text =
    `${state.id}|${state.turnNumber}|${state.stepNumber}|` +
    `${state.combatLog.length}|${salt}|` +
    state.players
      .map((player) =>
        player.deck.discardPile.map((card) => card.id).join(','),
      )
      .join('|');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function makeRandom(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Heal: shuffle up to `amount` random cards from the player's discard pile
 * back into their draw pile (as many as possible if the grave is short).
 */
function healCards(
  state: GameState,
  player: PlayerState,
  amount: number,
  salt: number,
): number {
  const total = Math.min(Math.max(0, Math.floor(amount)), player.deck.discardPile.length);
  if (total <= 0) {
    return 0;
  }

  const random = makeRandom(stateSeed(state, salt));
  const moved: Card[] = [];
  for (let i = 0; i < total; i += 1) {
    const index = Math.floor(random() * player.deck.discardPile.length);
    const card = player.deck.discardPile.splice(index, 1)[0];
    if (card !== undefined) {
      moved.push(card);
    }
  }

  // Reinsert each healed card at a random depth in the draw pile.
  for (const card of moved) {
    const position = Math.floor(random() * (player.deck.drawPile.length + 1));
    player.deck.drawPile.splice(position, 0, card);
  }

  return moved.length;
}

function depleteCards(
  state: GameState,
  player: PlayerState,
  amount: number,
  deferredLogs?: CombatLogEntry[],
): number {
  // Unified stripper: draw pile first, then hand; talismans/awakening
  // reserves are protected until they are all that remains.
  return stripFromDeck(state, player, amount, 'deplete', undefined, deferredLogs);
}

function checkGameOverInternal(inputState: GameState): GameState {
  const state = cloneGameState(inputState);
  if (state.phase === 'ended') {
    return state;
  }

  const exhaustedPlayers = state.players.filter(
    (player) => getRemainingDeckCards(player) === 0,
  );

  if (exhaustedPlayers.length === 0) {
    // Turn limit: combat reaching 100 turns is a draw.
    if (state.turnNumber >= 100) {
      state.phase = 'ended';
      state.winnerId = null;
      state.loserId = null;
      addLog(
        state,
        'victory',
        'The battle ends in a draw: the turn limit was reached.',
        null,
        null,
      );
    }
    return state;
  }

  state.phase = 'ended';

  if (exhaustedPlayers.length === 2) {
    state.winnerId = null;
    state.loserId = null;
    addLog(state, 'victory', 'The battle ends in a draw: both decks are depleted.', null, null);
    return state;
  }

  const loser = exhaustedPlayers[0];
  if (loser === undefined) {
    return state;
  }
  const winner = state.players.find((player) => player.id !== loser.id);
  if (winner === undefined) {
    return state;
  }

  state.loserId = loser.id;
  state.winnerId = winner.id;
  addLog(
    state,
    'victory',
    `${loser.displayName}'s deck is depleted. ${winner.displayName} wins the battle!`,
    winner.id,
    loser.id,
  );
  return state;
}

function resolveCombatStepInternal(inputState: GameState): GameState {
  let state = cloneGameState(inputState);

  if (state.phase === 'ended') {
    return state;
  }

  state = checkGameOverInternal(state);
  if (state.phase === 'ended') {
    return state;
  }

  // Cards must be played: the acting fighter auto-plays if they skipped.
  state = ensureActiveCard(state, state.currentPlayerId);
  const attacker = getPlayerById(state, state.currentPlayerId);
  const defender = getOpponent(state, attacker.id);
  state.stepNumber += 1;

  // Captured before resolution for the mutual-pass exhaustion rule.
  const attackerPassed = attacker.activeCard === null;
  const defenderCommitted = defender.activeCard !== null;

  if (attacker.activeCard === null) {
    addLog(
      state,
      'combat',
      `${attacker.displayName} has no active card and passes.`,
      attacker.id,
      defender.id,
    );
  } else if (attacker.activeCard.delayRemaining > 0) {
    attacker.activeCard.delayRemaining -= 1;
    const remaining = attacker.activeCard.delayRemaining;
    addLog(
      state,
      'combat',
      `${attacker.displayName}'s ${attacker.activeCard.card.name} is charging (${remaining} delay remaining).`,
      attacker.id,
      defender.id,
    );
  } else {
    const activeCard = attacker.activeCard.card;
    const defenderActiveCard = defender.activeCard?.card ?? null;

    const attackBonusFromActive = sumCardEffect(
      activeCard,
      'attackBonus',
      ATTACK_TRIGGERS,
      state,
      attacker,
    );
    const attackBonusFromTalisman = sumCardEffect(
      attacker.talisman,
      'attackBonus',
      TALISMAN_ATTACK_TRIGGERS,
      state,
      attacker,
    );
    const defenseBonusFromActive = sumCardEffect(
      defenderActiveCard,
      'defenseBonus',
      DEFENSE_TRIGGERS,
      state,
      defender,
    );
    const defenseBonusFromTalisman = sumCardEffect(
      defender.talisman,
      'defenseBonus',
      TALISMAN_DEFENSE_TRIGGERS,
      state,
      defender,
    );

    const attackStatBonus = effectiveStat(attacker, attackStatFor(activeCard));
    const effectiveAttack = Math.max(
      0,
      activeCard.attack +
        attackStatBonus +
        attackBonusFromActive +
        attackBonusFromTalisman,
    );
    // Resistance grants a flat defense bonus to the defending card.
    const resistanceBonus =
      defenderActiveCard === null ? 0 : effectiveStat(defender, 'resistance');
    const effectiveDefense = Math.max(
      0,
      (defenderActiveCard?.defense ?? 0) +
        resistanceBonus +
        defenseBonusFromActive +
        defenseBonusFromTalisman,
    );

    const bonusDamage =
      sumCardEffect(activeCard, 'bonusDamage', ATTACK_TRIGGERS, state, attacker) +
      sumCardEffect(
        attacker.talisman,
        'bonusDamage',
        TALISMAN_ATTACK_TRIGGERS,
        state,
        attacker,
      );

    const damagePerCounter =
      sumCardEffect(activeCard, 'damagePerCounter', ATTACK_TRIGGERS, state, attacker) +
      sumCardEffect(
        attacker.talisman,
        'damagePerCounter',
        TALISMAN_ATTACK_TRIGGERS,
        state,
        attacker,
      );
    const expendedCounters =
      damagePerCounter > 0 ? attacker.damageCounters : 0;
    const counterDamage = expendedCounters * damagePerCounter;

    // Combat flags: critical strikes double all outgoing damage;
    // unpreventable hits ignore defense and all depletion prevention.
    const crit = hasFlag(state, attacker, 'critical');
    const unpreventable = hasFlag(state, attacker, 'unpreventable');
    const damageMult = crit ? 2 : 1;
    const attackDamage = effectiveAttack * damageMult;
    const bonusDamageTotal = Math.max(0, bonusDamage + counterDamage) * damageMult;

    const blockedDamage = unpreventable
      ? attackDamage
      : Math.max(0, attackDamage - effectiveDefense);
    const grossDamage = blockedDamage + bonusDamageTotal;

    const persistentPrevention = unpreventable
      ? 0
      : sumCardEffect(
          defenderActiveCard,
          'preventDepletion',
          DEFENSE_TRIGGERS,
          state,
          defender,
        ) +
        sumCardEffect(
          defender.talisman,
          'preventDepletion',
          TALISMAN_DEFENSE_TRIGGERS,
          state,
          defender,
        );
    const shieldPrevention = unpreventable
      ? 0
      : Math.min(grossDamage, Math.max(0, defender.depletionShield));
    defender.depletionShield -= shieldPrevention;
    // Absorb shield soaks damage after depletion prevention but before
    // actual deck depletion; it does not decay.
    const shieldAbsorb = unpreventable
      ? 0
      : Math.min(
          grossDamage -
            Math.min(
              grossDamage,
              Math.max(0, persistentPrevention) + shieldPrevention,
            ),
          Math.max(0, defender.shield ?? 0),
        );
    defender.shield = Math.max(0, (defender.shield ?? 0) - shieldAbsorb);
    const prevented = Math.min(
      grossDamage,
      Math.max(0, persistentPrevention) + shieldPrevention + shieldAbsorb,
    );
    const requestedDepletion = grossDamage - prevented;
    if (crit) consumeFlagUse(attacker, 'critical');
    if (unpreventable) consumeFlagUse(attacker, 'unpreventable');
    const deferredLogs: CombatLogEntry[] = [];
    const depleted = depleteCards(state, defender, requestedDepletion, deferredLogs);

    const notes: string[] = [];
    if (crit) notes.push('CRITICAL');
    if (unpreventable) notes.push('UNPREVENTABLE');
    if (attackBonusFromActive !== 0) {
      notes.push(`active-card attack ${formatSigned(attackBonusFromActive)}`);
    }
    if (attackBonusFromTalisman !== 0) {
      notes.push(`talisman attack ${formatSigned(attackBonusFromTalisman)}`);
    }
    if (defenseBonusFromActive !== 0) {
      notes.push(`active-card defense ${formatSigned(defenseBonusFromActive)}`);
    }
    if (defenseBonusFromTalisman !== 0) {
      notes.push(`talisman defense ${formatSigned(defenseBonusFromTalisman)}`);
    }
    if (bonusDamage !== 0) {
      notes.push(`bonus damage ${formatSigned(bonusDamage)}`);
    }
    if (counterDamage !== 0) {
      notes.push(
        `expended ${expendedCounters} damage counter${expendedCounters === 1 ? '' : 's'} for ${counterDamage} damage`,
      );
    }
    if (prevented > 0) {
      notes.push(`prevented ${prevented} depletion`);
    }
    if (depleted < requestedDepletion) {
      notes.push(
        `${defender.displayName} could only deplete ${depleted} of ${requestedDepletion} cards`,
      );
    }

    const blockedByDefense = Math.min(effectiveAttack, effectiveDefense);
    addLog(
      state,
      'combat',
      `${attacker.displayName} attacks with ${activeCard.name} for ${effectiveAttack} attack. ` +
        `${defender.displayName} blocks ${blockedByDefense + prevented}, depletes ${depleted} card${depleted === 1 ? '' : 's'}.` +
        (notes.length > 0 ? ` (${notes.join('; ')})` : ''),
      attacker.id,
      defender.id,
    );

    if (requestedDepletion > 0) {
      addLog(
        state,
        'depletion',
        `${defender.displayName} depletes ${depleted} card${depleted === 1 ? '' : 's'} from their deck.`,
        attacker.id,
        defender.id,
      ).source = 'Clash';
    }

    // Triggered effects (e.g. potions) are logged after the main clash result.
    for (const pending of deferredLogs) {
      pending.id = nextLogId(state);
      state.combatLog.push(pending);
    }

    // On-attack/on-play/passive effects from the attacking card.
    resolveCardEffects(state, attacker, activeCard, ATTACK_TRIGGERS, {
      includeUntimed: true,
      clashTime: true,
      saltBase: 0,
    });

    // On-defense/on-play/passive effects from the defending card.
    if (defenderActiveCard !== null) {
      resolveCardEffects(state, defender, defenderActiveCard, DEFENSE_TRIGGERS, {
        includeUntimed: true,
        clashTime: true,
        saltBase: 1000,
      });
    }

    // Success triggers: the attack landed (>=1 damage got through) or the
    // defense held (nothing got through).
    if (requestedDepletion > 0) {
      resolveCardEffects(state, attacker, activeCard, ON_ATTACK_SUCCESS_TRIGGERS, {
        includeUntimed: false,
        saltBase: 2000,
      });
    } else if (defenderActiveCard !== null) {
      resolveCardEffects(
        state,
        defender,
        defenderActiveCard,
        ON_DEFENSE_SUCCESS_TRIGGERS,
        { includeUntimed: false, saltBase: 3000 },
      );
    }

    if (expendedCounters > 0) {
      attacker.damageCounters = 0;
    }

    // Both clashing cards are spent: attack cards go to the discard pile
    // (or banished pile / shuffled back for Companions).
    const resolvedAttackCard = attacker.activeCard?.card ?? null;
    const attackBanish = attacker.activeCard?.banishOnSpend === true;
    if (resolvedAttackCard !== null) {
      spendClashCard(state, attacker, resolvedAttackCard, attackBanish);
    }

    // The defender's committed card is spent as well once the clash
    // resolves, unless it is still charging.
    const defenderActive = defender.activeCard;
    if (defenderActive !== null && defenderActive.delayRemaining === 0) {
      spendClashCard(state, defender, defenderActive.card, defenderActive.banishOnSpend === true);
    }

    tickBuffs(state);
  }

  state = checkGameOverInternal(state);
  if (state.phase === 'ended') {
    return state;
  }

  // The defender is the attacker on the next step. Any card they played
  // defensively remains active and can make that counterattack. A round is
  // counted when play returns to the first player.
  state.currentPlayerId = defender.id;
  if (defender.id === state.players[0]?.id) {
    state.turnNumber += 1;
  }

  // Draw back up to 3 cards for the next attacker
  const nextAttacker = getPlayerById(state, state.currentPlayerId);
  const cardsToDraw = Math.max(0, STARTING_HAND_SIZE - nextAttacker.deck.hand.length);
  if (cardsToDraw > 0) {
    drawCards(state, nextAttacker, cardsToDraw, nextAttacker.id, nextAttacker.id);
  }

  // Exhaustion fatigue for repeated mutual passes.
  resolveStall(state, attackerPassed && !defenderCommitted);

  return checkGameOverInternal(state);
}

interface ClashAttackResult {
  /** The card spent by the attacker, or null when no attack happened. */
  spentCard: Card | null;
  attacked: boolean;
  depleted: number;
  grossDamage: number;
  effectiveAttack: number;
  effectiveDefense: number;
  prevented: number;
  expendedCounters: number;
}

/**
 * Resolve one direction of a simultaneous clash: `attacker`'s active card
 * strikes `defender`'s active card (or empty slot). Depletion is applied
 * immediately; the spent card is only cleared by the caller after BOTH
 * directions have been computed so each side's defense still counts.
 */
function resolveClashAttack(
  state: GameState,
  attacker: PlayerState,
  defender: PlayerState,
): ClashAttackResult {
  const result: ClashAttackResult = {
    spentCard: null,
    attacked: false,
    depleted: 0,
    grossDamage: 0,
    effectiveAttack: 0,
    effectiveDefense: 0,
    prevented: 0,
    expendedCounters: 0,
  };

  const active = attacker.activeCard;
  if (active === null) {
    return result;
  }

  if (active.delayRemaining > 0) {
    active.delayRemaining -= 1;
    const remaining = active.delayRemaining;
    addLog(
      state,
      'combat',
      `${attacker.displayName}'s ${active.card.name} is charging (${remaining} delay remaining).`,
      attacker.id,
      defender.id,
    );
    return result;
  }

  const activeCard = active.card;
  const defenderActiveCard = defender.activeCard?.card ?? null;

  const attackBonusFromActive = sumCardEffect(
    activeCard,
    'attackBonus',
    ATTACK_TRIGGERS,
    state,
    attacker,
  );
  const attackBonusFromTalisman = sumCardEffect(
    attacker.talisman,
    'attackBonus',
    TALISMAN_ATTACK_TRIGGERS,
    state,
    attacker,
  );
  const defenseBonusFromActive = sumCardEffect(
    defenderActiveCard,
    'defenseBonus',
    DEFENSE_TRIGGERS,
    state,
    defender,
  );
  const defenseBonusFromTalisman = sumCardEffect(
    defender.talisman,
    'defenseBonus',
    TALISMAN_DEFENSE_TRIGGERS,
    state,
    defender,
  );

  const attackStatBonus = effectiveStat(attacker, attackStatFor(activeCard));
  const effectiveAttack = Math.max(
    0,
    cardStatValue(activeCard, 'attack') +
      attackStatBonus +
      attackBonusFromActive +
      attackBonusFromTalisman,
  );
  // Resistance grants a flat defense bonus to the defending card.
  const resistanceBonus =
    defenderActiveCard === null ? 0 : effectiveStat(defender, 'resistance');
  const effectiveDefense = Math.max(
    0,
    (defenderActiveCard === null
      ? 0
      : cardStatValue(defenderActiveCard, 'defense')) +
      resistanceBonus +
      defenseBonusFromActive +
      defenseBonusFromTalisman,
  );

  const bonusDamage =
    sumCardEffect(activeCard, 'bonusDamage', ATTACK_TRIGGERS, state, attacker) +
    sumCardEffect(
      attacker.talisman,
      'bonusDamage',
      TALISMAN_ATTACK_TRIGGERS,
      state,
      attacker,
    );

  const damagePerCounter =
    sumCardEffect(activeCard, 'damagePerCounter', ATTACK_TRIGGERS, state, attacker) +
    sumCardEffect(
      attacker.talisman,
      'damagePerCounter',
      TALISMAN_ATTACK_TRIGGERS,
      state,
      attacker,
    );
  const expendedCounters =
    damagePerCounter > 0 ? attacker.damageCounters : 0;
  const counterDamage = expendedCounters * damagePerCounter;

  // Combat flags: critical strikes double all outgoing damage;
  // unpreventable hits ignore defense and all depletion prevention.
  const crit = hasFlag(state, attacker, 'critical');
  const unpreventable = hasFlag(state, attacker, 'unpreventable');
  const damageMult = crit ? 2 : 1;
  const attackDamage = effectiveAttack * damageMult;
  const bonusDamageTotal = Math.max(0, bonusDamage + counterDamage) * damageMult;

  const blockedDamage = unpreventable
    ? attackDamage
    : Math.max(0, attackDamage - effectiveDefense);
  const grossDamage = blockedDamage + bonusDamageTotal;

  const persistentPrevention = unpreventable
    ? 0
    : sumCardEffect(
        defenderActiveCard,
        'preventDepletion',
        DEFENSE_TRIGGERS,
        state,
        defender,
      ) +
      sumCardEffect(
        defender.talisman,
        'preventDepletion',
        TALISMAN_DEFENSE_TRIGGERS,
        state,
        defender,
      );
  const shieldPrevention = unpreventable
    ? 0
    : Math.min(grossDamage, Math.max(0, defender.depletionShield));
  defender.depletionShield -= shieldPrevention;
  // Absorb shield soaks damage after depletion prevention but before
  // actual deck depletion; it does not decay.
  const shieldAbsorb = unpreventable
    ? 0
    : Math.min(
        grossDamage - Math.min(grossDamage, Math.max(0, persistentPrevention) + shieldPrevention),
        Math.max(0, defender.shield ?? 0),
      );
  defender.shield = Math.max(0, (defender.shield ?? 0) - shieldAbsorb);
  const prevented = Math.min(
    grossDamage,
    Math.max(0, persistentPrevention) + shieldPrevention + shieldAbsorb,
  );
  const requestedDepletion = grossDamage - prevented;
  if (crit) consumeFlagUse(attacker, 'critical');
  if (unpreventable) consumeFlagUse(attacker, 'unpreventable');
  const deferredLogs: CombatLogEntry[] = [];
  const depleted = depleteCards(state, defender, requestedDepletion, deferredLogs);

  const notes: string[] = [];
  if (crit) notes.push('CRITICAL');
  if (unpreventable) notes.push('UNPREVENTABLE');
  if (attackBonusFromActive !== 0) {
    notes.push(`active-card attack ${formatSigned(attackBonusFromActive)}`);
  }
  if (attackBonusFromTalisman !== 0) {
    notes.push(`talisman attack ${formatSigned(attackBonusFromTalisman)}`);
  }
  if (defenseBonusFromActive !== 0) {
    notes.push(`active-card defense ${formatSigned(defenseBonusFromActive)}`);
  }
  if (defenseBonusFromTalisman !== 0) {
    notes.push(`talisman defense ${formatSigned(defenseBonusFromTalisman)}`);
  }
  if (bonusDamage !== 0) {
    notes.push(`bonus damage ${formatSigned(bonusDamage)}`);
  }
  if (counterDamage !== 0) {
    notes.push(
      `expended ${expendedCounters} damage counter${expendedCounters === 1 ? '' : 's'} for ${counterDamage} damage`,
    );
  }
  if (prevented > 0) {
    notes.push(`prevented ${prevented} depletion`);
  }
  if (depleted < requestedDepletion) {
    notes.push(
      `${defender.displayName} could only deplete ${depleted} of ${requestedDepletion} cards`,
    );
  }

  const blockedByDefense = Math.min(effectiveAttack, effectiveDefense);
  addLog(
    state,
    'combat',
    `${attacker.displayName} attacks with ${activeCard.name} for ${effectiveAttack} attack. ` +
      `${defender.displayName} blocks ${blockedByDefense + prevented}, depletes ${depleted} card${depleted === 1 ? '' : 's'}.` +
      (notes.length > 0 ? ` (${notes.join('; ')})` : ''),
    attacker.id,
    defender.id,
  );

  if (requestedDepletion > 0) {
    addLog(
      state,
      'depletion',
      `${defender.displayName} depletes ${depleted} card${depleted === 1 ? '' : 's'} from their deck.`,
      attacker.id,
      defender.id,
    ).source = 'Clash';
  }

  // Triggered effects (e.g. potions) are logged after the main clash result.
  for (const pending of deferredLogs) {
    pending.id = nextLogId(state);
    state.combatLog.push(pending);
  }

  // On-attack/on-play/passive effects from the attacking card.
  resolveCardEffects(state, attacker, activeCard, ATTACK_TRIGGERS, {
    includeUntimed: true,
    clashTime: true,
    saltBase: 0,
  });

  // On-defense/on-play/passive effects from the defending card.
  if (defenderActiveCard !== null) {
    resolveCardEffects(state, defender, defenderActiveCard, DEFENSE_TRIGGERS, {
      includeUntimed: true,
      clashTime: true,
      saltBase: 1000,
    });
  }

  // Success triggers: the attack landed (>=1 damage got through) or the
  // defense held (nothing got through).
  if (requestedDepletion > 0) {
    resolveCardEffects(state, attacker, activeCard, ON_ATTACK_SUCCESS_TRIGGERS, {
      includeUntimed: false,
      saltBase: 2000,
    });
  } else if (defenderActiveCard !== null) {
    resolveCardEffects(
      state,
      defender,
      defenderActiveCard,
      ON_DEFENSE_SUCCESS_TRIGGERS,
      { includeUntimed: false, saltBase: 3000 },
    );
  }

  if (expendedCounters > 0) {
    attacker.damageCounters = 0;
  }

  result.attacked = true;
  result.spentCard = activeCard;
  result.depleted = depleted;
  result.grossDamage = grossDamage;
  result.effectiveAttack = effectiveAttack;
  result.effectiveDefense = effectiveDefense;
  result.prevented = prevented;
  result.expendedCounters = expendedCounters;
  return result;
}

function spendClashCard(
  state: GameState,
  player: PlayerState,
  card: Card,
  banishOnSpend = false,
): void {
  player.activeCard = null;
  if (card.type === 'Companion' && !banishOnSpend) {
    // Companions shuffle back into the deck instead of being discarded.
    const position = Math.floor(
      makeRandom(stateSeed(state, 9100))() * (player.deck.drawPile.length + 1),
    );
    player.deck.drawPile.splice(position, 0, card);
    addLog(
      state,
      'play',
      `${player.displayName}'s ${card.name} bounds back into the deck.`,
      player.id,
      player.id,
    );
    return;
  }
  if (banishOnSpend || shouldBanishOnResolve(card)) {
    banishCard(state, player, card);
  } else {
    player.deck.discardPile.push(card);
  }
}

/**
 * Resolve one clash round: both players have committed a card, but only the
 * designated attacker's card strikes — its attack versus the defender's
 * card defense. The defender's attack and the attacker's defense do not
 * clash. Both committed cards are still spent, and the attacker/defender
 * roles alternate for the next round.
 */
function resolveClashInternal(inputState: GameState): GameState {
  let state = cloneGameState(inputState);

  if (state.phase === 'ended') {
    return state;
  }

  state = checkGameOverInternal(state);
  if (state.phase === 'ended') {
    return state;
  }

  state.stepNumber += 1;
  // Cards must be played: fighters with no committed card auto-play.
  state = ensureActiveCard(state, state.currentPlayerId);
  state = ensureActiveCard(state, getOpponent(state, state.currentPlayerId).id);
  const attacker = getPlayerById(state, state.currentPlayerId);
  const defender = getOpponent(state, attacker.id);

  // Captured before resolution: a charging card still counts as committed.
  const attackerCommitted = attacker.activeCard !== null;
  const defenderCommitted = defender.activeCard !== null;

  const attackResult = resolveClashAttack(state, attacker, defender);

  if (!attackResult.attacked && attacker.activeCard === null && defender.activeCard === null) {
    addLog(
      state,
      'combat',
      'Both fighters pass; no cards clash.',
      null,
      null,
    );
  }

  if (attackResult.spentCard !== null) {
    spendClashCard(
      state,
      attacker,
      attackResult.spentCard,
      attacker.activeCard?.banishOnSpend === true,
    );
  }

  // The defender's committed card is spent as well once the clash resolves,
  // unless it is still charging.
  const defenderActive = defender.activeCard;
  if (defenderActive !== null && defenderActive.delayRemaining === 0) {
    spendClashCard(state, defender, defenderActive.card, defenderActive.banishOnSpend === true);
  }

  // Attacker/defender roles alternate every clash.
  state.currentPlayerId = defender.id;
  state.turnNumber += 1;

  // Timed stat and flag buffs tick down once per clash.
  tickBuffs(state);

  // Both fighters draw back up to the starting hand size after the clash.
  for (const player of state.players) {
    const cardsToDraw = Math.max(
      0,
      STARTING_HAND_SIZE - player.deck.hand.length,
    );
    if (cardsToDraw > 0) {
      drawCards(state, player, cardsToDraw, player.id, player.id);
    }
  }

  // Exhaustion fatigue for repeated mutual passes (applied after the draw
  // refill so it cannot be immediately negated).
  resolveStall(state, !attackerCommitted && !defenderCommitted);

  return checkGameOverInternal(state);
}

/**
 * Create a battle from two ordered decks. `deck[0]` is the top of the
 * draw pile, so passing the same ordered arrays always produces the same
 * opening hands and the same result. The input arrays are not mutated.
 */
export function initBattle(
  deckA: readonly Card[],
  deckB: readonly Card[],
  classIdA?: string,
  classIdB?: string,
): GameState {
  return createBattle(deckA, deckB, classIdA, classIdB);
}

/**
 * Play the card at `cardIndex` in a player's hand.
 *
 * Attack cards occupy the active slot, talismans are equipped persistently,
 * and Item/Reaction cards resolve immediately. Either player may set up a
 * card before a resolve step; `resolveCombatStep` determines the attacker
 * from `state.currentPlayerId`.
 */
export function playCard(
  state: GameState,
  playerId: string,
  cardIndex: number,
): GameState {
  return playCardInternal(state, playerId, cardIndex);
}

/**
 * Resolve one attack step for the current attacker, then advance the
 * attacker role to the defender and let that player draw one card.
 */
export function resolveCombatStep(state: GameState): GameState {
  return resolveCombatStepInternal(state);
}

/**
 * Resolve one simultaneous clash round: both active cards strike at each
 * other, both are spent, and both players draw back up to the hand size.
 */
export function resolveClash(state: GameState): GameState {
  return resolveClashInternal(state);
}

/** End the battle if either player's remaining deck (draw pile + hand) is empty. */
export function checkGameOver(state: GameState): GameState {
  return checkGameOverInternal(state);
}

export function applyCombatAction(state: GameState, action: CombatAction): GameState {
  switch (action.type) {
    case 'playCard':
      return playCardInternal(state, action.playerId, action.cardIndex);
    case 'resolveCombatStep':
      return resolveCombatStepInternal(state);
    case 'resolveClash':
      return resolveClashInternal(state);
    case 'checkGameOver':
      return checkGameOverInternal(state);
    default: {
      const exhaustiveAction: never = action;
      throw new Error(`Unsupported combat action: ${JSON.stringify(exhaustiveAction)}`);
    }
  }
}

/**
 * Object-oriented facade over the pure functions above. Static and instance
 * methods are both provided for convenience; both return new GameState
 * objects and never mutate their input.
 */
export class CombatEngine {
  static initBattle(
    deckA: readonly Card[],
    deckB: readonly Card[],
    classIdA?: string,
    classIdB?: string,
  ): GameState {
    return createBattle(deckA, deckB, classIdA, classIdB);
  }

  initBattle(
    deckA: readonly Card[],
    deckB: readonly Card[],
    classIdA?: string,
    classIdB?: string,
  ): GameState {
    return CombatEngine.initBattle(deckA, deckB, classIdA, classIdB);
  }

  static playCard(state: GameState, playerId: string, cardIndex: number): GameState {
    return playCardInternal(state, playerId, cardIndex);
  }

  playCard(state: GameState, playerId: string, cardIndex: number): GameState {
    return CombatEngine.playCard(state, playerId, cardIndex);
  }

  static resolveCombatStep(state: GameState): GameState {
    return resolveCombatStepInternal(state);
  }

  resolveCombatStep(state: GameState): GameState {
    return CombatEngine.resolveCombatStep(state);
  }

  static resolveClash(state: GameState): GameState {
    return resolveClashInternal(state);
  }

  resolveClash(state: GameState): GameState {
    return CombatEngine.resolveClash(state);
  }

  static checkGameOver(state: GameState): GameState {
    return checkGameOverInternal(state);
  }

  checkGameOver(state: GameState): GameState {
    return CombatEngine.checkGameOver(state);
  }

  applyAction(state: GameState, action: CombatAction): GameState {
    return applyCombatAction(state, action);
  }
}
