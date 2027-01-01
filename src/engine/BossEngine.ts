import type {
  Card,
  CardEffect,
  CardFilter,
  CombatFlag,
  CombatLogEntry,
  CountScale,
  EffectCondition,
  EffectTarget,
  EffectTrigger,
  FlagBuff,
  NegateBuff,
  PlayerState,
  StatBuff,
  StatName,
  TributeCost,
} from './types.js';
import type { BossDefinition, BossDifficulty } from './bossData.js';
import { canonicalClassId } from './cardParser.js';
import {
  DIFFICULTY_INFO,
  buildBossDeck,
  getCardById,
  scaleBossCard,
} from './bossData.js';

export const HERO_COUNT = 4;
export const STARTING_HAND = 3;

export interface BossGameState {
  id: string;
  heroes: PlayerState[];
  boss: PlayerState;
  bossDef: BossDefinition;
  difficulty: BossDifficulty;
  /** 1-based clash round. */
  turnNumber: number;
  /** True on Awakening turns (turnNumber % awakeningEvery === 0). */
  isAwakeningTurn: boolean;
  /** 'heroes' | 'boss' — which side attacks on normal turns. Alternates. */
  attackingSide: 'heroes' | 'boss';
  phase: 'playing' | 'ended';
  winner: 'heroes' | 'boss' | 'draw' | null;
  combatLog: CombatLogEntry[];
}

function log(
  state: BossGameState,
  type: CombatLogEntry['type'],
  message: string,
  actorId: string | null = null,
  targetId: string | null = null,
  source?: string,
): void {
  state.combatLog.push({
    id: state.combatLog.length + 1,
    turn: state.turnNumber,
    type,
    message,
    actorId,
    targetId,
    ...(source === undefined ? {} : { source }),
  });
}

function cloneCard(card: Card, slot: number): Card {
  return {
    ...card,
    effects: card.effects.map((effect) => ({ ...effect })),
    id: `${card.id}-inst-${slot}-${Math.random().toString(36).slice(2, 8)}`,
  };
}

function makePlayer(
  id: string,
  name: string,
  deckCards: Card[],
  classId?: string,
): PlayerState {
  return {
    id,
    displayName: name,
    ...(classId === undefined ? {} : { classId }),
    deck: {
      drawPile: [...deckCards],
      hand: [],
      discardPile: [],
      banishedPile: [],
    },
    activeCard: null,
    talisman: null,
    damageCounters: 0,
    depletionShield: 0,
    stats: { strength: 0, agility: 0, intelligence: 0, resistance: 0 },
    buffs: [],
    flagBuffs: [],
    shield: 0,
    counters: {},
    negateBuffs: [],
  };
}

/** Talisman cards always sit at the bottom of the draw pile. */
function sinkTalisman(player: PlayerState): void {
  const normals = player.deck.drawPile.filter(
    (card) => card.type !== 'Talisman',
  );
  const talismans = player.deck.drawPile.filter(
    (card) => card.type === 'Talisman',
  );
  player.deck.drawPile = [...normals, ...talismans];
}

/** Fisher-Yates shuffle (Math.random — boss mode is not deterministic). */
function shuffle<T>(cards: T[]): T[] {
  const copy = [...cards];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    const current = copy[index];
    copy[index] = copy[swap];
    copy[swap] = current;
  }
  return copy;
}

function isDeferred(card: Card): boolean {
  return card.type === 'Potion' || card.type === 'Talisman';
}

function isAwakeningCard(card: Card): boolean {
  return card.awakening === true;
}

/**
 * Draw up to `count` cards, skipping deferred types while normals remain.
 * Awakening cards are never drawn — they stay hidden in the deck.
 */
function drawCards(player: PlayerState, count: number): number {
  let drawn = 0;
  for (let index = 0; index < count; index += 1) {
    const pile = player.deck.drawPile;
    if (pile.length === 0) return drawn;
    const drawable = (card: Card) => !isDeferred(card) && !isAwakeningCard(card);
    const hasNormal = pile.some(drawable);
    const cardIndex = hasNormal
      ? pile.findIndex(drawable)
      : pile.findIndex((card) => !isAwakeningCard(card));
    if (cardIndex < 0) return drawn;
    const [card] = pile.splice(cardIndex, 1);
    if (card !== undefined) {
      player.deck.hand.push(card);
      drawn += 1;
    }
  }
  return drawn;
}

/**
 * Cards that cannot be stripped from the deck while any normal card
 * remains: hidden awakening reserves and talismans (which live at the
 * bottom of the deck and are depleted last).
 */
function isProtectedCard(card: Card): boolean {
  return isAwakeningCard(card) || card.type === 'Talisman';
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
  state: BossGameState | undefined,
  player: PlayerState,
  condition: EffectCondition | undefined,
  prevSucceeded: boolean,
  card?: Card,
): boolean {
  if (condition === undefined) return true;
  switch (condition.kind) {
    case 'survivorAtLeast':
      return remainingCards(player) >= condition.count;
    case 'survivorBelow':
      return remainingCards(player) < condition.count;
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
      if (state === undefined) return false;
      // The opponent side: a hero's opponent is the boss; the boss's
      // opponents are all living heroes combined.
      const piles =
        player.id === state.boss.id
          ? state.heroes.map((hero) => hero.deck.discardPile)
          : [state.boss.deck.discardPile];
      const count = piles
        .flat()
        .filter((card) => card.type === condition.type).length;
      return count >= condition.count;
    }
  }
}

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

/** Per-resolution context shared across effects in one pass. */
interface ResolveContext {
  prevSucceeded: boolean;
  /** Cards stripped earlier in this pass (for "depleted in this way"). */
  lastStripped: number;
  /** Counters expended earlier in this pass (for "counter expended"). */
  lastExpended: Record<string, number>;
}

/** The opponent side's players for a given owner (boss -> all heroes). */
function opponentSide(state: BossGameState, owner: PlayerState): PlayerState[] {
  if (owner.id === state.boss.id) return livingHeroes(state);
  return remainingCards(state.boss) > 0 ? [state.boss] : [];
}

/**
 * Evaluate a CountScale: how many units the "for each" clause counts.
 * Zones owned by the opponent aggregate all opposing fighters' piles.
 */
function countScaleUnits(
  state: BossGameState,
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
    // Counters belong to the effect owner ("for each X Counter you have").
    return getCounterValue(owner, scale.counterType);
  }
  const zone = scale.zone ?? 'discardPile';
  const owners =
    scale.opponent === true ? opponentSide(state, owner) : [owner];
  let total = 0;
  for (const zoneOwner of owners) {
    const cards =
      zone === 'hand'
        ? zoneOwner.deck.hand
        : zone === 'drawPile'
          ? zoneOwner.deck.drawPile
          : zone === 'banishedPile'
            ? zoneOwner.deck.banishedPile
            : zoneOwner.deck.discardPile;
    total += cards.filter((card) => matchesFilter(card, scale.filter)).length;
  }
  return total;
}

/**
 * Resolved numeric amount: base `amount` plus `scale.per` × counted units.
 */
function resolvedEffectAmount(
  effect: { amount?: number; scale?: CountScale },
  state: BossGameState | undefined,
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
 * from the owner's hand, sacrifice from the owner's draw pile.
 */
function payTributeCost(
  state: BossGameState,
  owner: PlayerState,
  sourceCard: Card,
  tribute: TributeCost,
): boolean {
  const zone =
    tribute.zone === 'hand' ? owner.deck.hand : owner.deck.drawPile;
  const candidates = zone.filter((entry) => matchesFilter(entry, tribute.filter));
  if (candidates.length < tribute.count) {
    log(
      state,
      'system',
      `${owner.displayName} cannot pay the tribute for ${sourceCard.name} — not enough matching cards.`,
      owner.id,
      null,
      sourceCard.name,
    );
    return false;
  }
  const paid: Card[] = [];
  for (let index = 0; index < tribute.count && candidates.length > 0; index += 1) {
    const pick = Math.floor(Math.random() * candidates.length);
    const [sacrificed] = candidates.splice(pick, 1);
    if (sacrificed !== undefined) paid.push(sacrificed);
  }
  for (const sacrificed of paid) {
    const zoneIndex = zone.indexOf(sacrificed);
    if (zoneIndex >= 0) zone.splice(zoneIndex, 1);
    owner.deck.banishedPile.push(sacrificed);
    resolveCardEffects(state, owner, sacrificed, ON_BANISH_TRIGGERS);
  }
  log(
    state,
    'system',
    `${owner.displayName} tributes ${paid.map((entry) => entry.name).join(', ')} for ${sourceCard.name}.`,
    owner.id,
    null,
    sourceCard.name,
  );
  return true;
}

/** Does a negate window match a card the opponent just played? */
function applyNegateWindows(
  state: BossGameState,
  defender: PlayerState,
  card: Card,
): { matched: boolean; banish: boolean } {
  let banish = false;
  for (const buff of defender.negateBuffs ?? []) {
    if (
      (buff.usesLeft === undefined || buff.usesLeft > 0) &&
      (buff.turnsRemaining === undefined || buff.turnsRemaining > 0) &&
      matchesFilter(card, buff.filter)
    ) {
      card.negated = true;
      banish = buff.banish === true;
      if (buff.usesLeft !== undefined) buff.usesLeft -= 1;
      log(
        state,
        'combat',
        `${defender.displayName}'s ${buff.source} negates ${card.name}.`,
        defender.id,
        null,
        buff.source,
      );
      return { matched: true, banish };
    }
  }
  return { matched: false, banish };
}

/** Roll an effect's optional probability gate. */
function chancePasses(chance: number | undefined): boolean {
  if (chance === undefined) return true;
  return Math.random() < Math.min(1, Math.max(0, chance));
}

/**
 * Remove `amount` cards from a player's deck (draw pile first, then hand).
 * `mode` controls the destination pile and which on-X triggers fire:
 *  - 'deplete': discard pile + onDeplete effects (potions etc.)
 *  - 'displace': discard pile, no triggers
 *  - 'banish': banished pile + onBanish effects
 * `filter` restricts which cards can be taken ('Deplete a Potion');
 * `filter.eachType` applies `amount` per matching card type.
 * Protected cards are skipped until they are all that remains.
 */
function stripFromDeck(
  state: BossGameState,
  player: PlayerState,
  amount: number,
  mode: 'deplete' | 'displace' | 'banish',
  filter?: CardFilter,
): number {
  if (filter?.eachType === true) {
    // "1 of each card type": strip `amount` cards per distinct type.
    const types = new Set<Card['type']>();
    for (const card of player.deck.drawPile.concat(player.deck.hand)) {
      if (matchesFilter(card, filter)) types.add(card.type);
    }
    let total = 0;
    for (const type of types) {
      total += stripFromDeck(state, player, amount, mode, { ...filter, eachType: false, types: [type] });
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
    const [card] = pile.splice(index, 1);
    if (card === undefined) break;
    if (mode === 'banish') {
      player.deck.banishedPile.push(card);
      // Banished cards fire their on-banish effects only.
      resolveCardEffects(state, player, card, ON_BANISH_TRIGGERS);
    } else {
      player.deck.discardPile.push(card);
      if (mode === 'deplete') {
        // Depleted cards fire their on-deplete effects (potions etc.),
        // which can themselves strip opponent cards — bounded by deck size.
        resolveCardEffects(state, player, card, DEPLETION_TRIGGERS);
      }
    }
    remaining -= 1;
    removed += 1;
  }
  return removed;
}

/** Deplete `amount` cards: draw pile first, then hand. Returns count removed. */
function deplete(
  state: BossGameState,
  player: PlayerState,
  amount: number,
): number {
  return stripFromDeck(state, player, amount, 'deplete');
}

export function remainingCards(player: PlayerState): number {
  return player.deck.drawPile.length + player.deck.hand.length;
}

/**
 * Talisman cards grant persistent stat buffs while they remain in the
 * deck (draw pile or hand). They sink to the bottom of the deck, are
 * never drawn while normal cards remain, and are stripped last.
 */
export function talismanBuffs(player: PlayerState): StatBuff[] {
  const buffs: StatBuff[] = [];
  for (const card of player.deck.drawPile.concat(player.deck.hand)) {
    if (card.type !== 'Talisman') continue;
    for (const effect of card.effects) {
      if (effect.kind !== 'statBuff') continue;
      buffs.push({
        id: `talisman-${card.id}-${effect.stat}`,
        stat: effect.stat,
        amount: effect.amount,
        turnsRemaining: Number.POSITIVE_INFINITY,
        source: card.name,
      });
    }
  }
  return buffs;
}

function effectiveStat(player: PlayerState, stat: StatName): number {
  let total = player.stats[stat];
  for (const buff of player.buffs) {
    if (buff.stat === stat) total += buff.amount;
  }
  for (const buff of talismanBuffs(player)) {
    if (buff.stat === stat) total += buff.amount;
  }
  return total;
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
const DEPLETION_TRIGGERS: readonly EffectTrigger[] = ['onDeplete'];
const ON_DISCARD_TRIGGERS: readonly EffectTrigger[] = ['onDiscard'];
const ON_BANISH_TRIGGERS: readonly EffectTrigger[] = ['onBanish'];
const ON_ATTACK_SUCCESS_TRIGGERS: readonly EffectTrigger[] = [
  'onAttackSuccess',
];
const ON_DEFENSE_SUCCESS_TRIGGERS: readonly EffectTrigger[] = [
  'onDefenseSuccess',
];

function sumEffects(
  card: Card | null,
  kind: CardEffect['kind'],
  triggers: readonly CardEffect['trigger'][],
  player?: PlayerState,
  state?: BossGameState,
): number {
  if (card === null || !cardTextActive(card)) return 0;
  return card.effects.reduce((total, effect) => {
    if (effect.kind !== kind) return total;
    if (
      effect.trigger !== undefined &&
      !triggers.includes(effect.trigger)
    ) {
      return total;
    }
    // Conditional bonuses ("Survivor 8: +3 damage") only count while the
    // condition holds. prevSucceeded never applies to stat sums.
    if (effect.condition !== undefined) {
      if (player === undefined) return total;
      if (!conditionHolds(state, player, effect.condition, false, card)) {
        return total;
      }
    }
    // Chance-gated bonuses only count on a passed roll — evaluated lazily
    // here would reroll every call, so chance is ignored for stat sums.
    return (
      total + resolvedEffectAmount(effect, state, player, undefined)
    );
  }, 0);
}

function attackStatFor(card: Card): StatName {
  if (card.type === 'Ranged') return 'agility';
  if (card.type === 'Magic') return 'intelligence';
  return 'strength';
}

interface SidePower {
  attack: number;
  defense: number;
}

/** Effective attack/defense of a player's active card including stats/effects. */
function sidePower(state: BossGameState, player: PlayerState): SidePower {
  const active = player.activeCard;
  if (active === null) {
    return { attack: 0, defense: 0 };
  }
  const card = active.card;
  const delayed = active.delayRemaining > 0;
  const statBonus = effectiveStat(player, attackStatFor(card));
  const resistance = effectiveStat(player, 'resistance');
  const attack = delayed
    ? 0
    : cardStatValue(card, 'attack') +
      statBonus +
      sumEffects(card, 'attackBonus', ATTACK_TRIGGERS, player, state) +
      sumEffects(card, 'bonusDamage', ATTACK_TRIGGERS, player, state) +
      sumEffects(card, 'damagePerCounter', ATTACK_TRIGGERS, player, state) * player.damageCounters;
  const defense =
    cardStatValue(card, 'defense') +
    resistance +
    sumEffects(card, 'defenseBonus', DEFENSE_TRIGGERS, player, state);
  return { attack: Math.max(0, attack), defense: Math.max(0, defense) };
}

function preventionOf(state: BossGameState, player: PlayerState): number {
  const active = player.activeCard;
  const cardPrevent =
    active === null
      ? 0
      : sumEffects(active.card, 'preventDepletion', DEFENSE_TRIGGERS, player, state);
  return player.depletionShield + cardPrevent;
}

/**
 * Does the player's active card carry a combat flag? Sources: innate card
 * flags, active flag buffs, and intrinsic conditional flags — combatFlag
 * effects with no duration/uses aimed at self are re-evaluated every clash
 * ("if your opponent has 3+ Magic in their depletion pile, this is a
 * critical strike") rather than granted as buffs.
 */
function hasFlag(
  state: BossGameState,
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

/** Consume one use of a limited-use flag after it affected a clash. */
function consumeFlagUse(player: PlayerState, flag: CombatFlag): void {
  for (const buff of player.flagBuffs ?? []) {
    if (buff.flag === flag && buff.usesLeft !== undefined && buff.usesLeft > 0) {
      buff.usesLeft -= 1;
    }
  }
}

function livingHeroes(state: BossGameState): PlayerState[] {
  return state.heroes.filter((hero) => remainingCards(hero) > 0);
}

/**
 * Resolve an effect's target list. 'opponent' keeps the boss-mode rules
 * (hero -> boss, boss -> random living hero); 'allies' hits the whole
 * hero side (the boss has no allies, so it hits itself); 'everyone'
 * hits every living fighter on both sides.
 */
function resolveTargets(
  state: BossGameState,
  owner: PlayerState,
  target: EffectTarget | undefined,
): PlayerState[] {
  const heroes = livingHeroes(state);
  const bossAlive = remainingCards(state.boss) > 0;
  switch (target ?? 'opponent') {
    case 'self':
      return [owner];
    case 'allies':
      return owner.id === state.boss.id ? [owner] : heroes;
    case 'everyone':
      return [...heroes, ...(bossAlive ? [state.boss] : [])];
    case 'opponent':
    default:
      if (owner.id === state.boss.id) {
        if (heroes.length === 0) return [];
        const pick = heroes[Math.floor(Math.random() * heroes.length)];
        return pick === undefined ? [] : [pick];
      }
      return bossAlive ? [state.boss] : [];
  }
}

/** Discard up to `amount` random hand cards; they fire onDiscard effects. */
function discardFromHand(
  state: BossGameState,
  owner: PlayerState,
  target: PlayerState,
  sourceCard: Card,
  amount: number,
  filter?: CardFilter,
): number {
  let removed = 0;
  while (removed < amount && target.deck.hand.length > 0) {
    // Enemy discards can never reduce a fighter below 1 remaining card.
    if (target !== owner && remainingCards(target) <= 1) break;
    const candidates = target.deck.hand
      .map((card, index) => ({ card, index }))
      .filter(({ card }) => matchesFilter(card, filter));
    if (candidates.length === 0) break;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    if (pick === undefined) break;
    const [discarded] = target.deck.hand.splice(pick.index, 1);
    if (discarded === undefined) break;
    target.deck.discardPile.push(discarded);
    resolveCardEffects(state, target, discarded, ON_DISCARD_TRIGGERS);
    removed += 1;
  }
  if (removed > 0) {
    log(
      state,
      'system',
      `${owner.displayName}'s ${sourceCard.name} discards ${removed} of ${target.displayName}'s hand card${removed === 1 ? '' : 's'}.`,
      owner.id,
      target.id,
      sourceCard.name,
    );
  }
  return removed;
}

/** Create copies of a card into each target's chosen deck zone. */
function createCards(
  state: BossGameState,
  owner: PlayerState,
  sourceCard: Card,
  effect: Extract<CardEffect, { kind: 'createCard' }>,
): number {
  const source = getCardById(effect.cardId);
  if (source === undefined) {
    log(
      state,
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
      target.deck[destination].push(cloneCard(source, state.turnNumber));
    }
    created += count;
    log(
      state,
      'system',
      `${owner.displayName}'s ${sourceCard.name} creates ${count} × ${source.name} in ${target.displayName}'s ${destination}.`,
      owner.id,
      target.id,
      sourceCard.name,
    );
  }
  return created;
}

/** Move up to `amount` random discard cards back into a target's draw pile. */
function healTarget(
  state: BossGameState,
  owner: PlayerState,
  sourceCard: Card,
  target: PlayerState,
  amount: number,
): number {
  const grave = [...target.deck.discardPile];
  const picked = shuffle(grave).slice(0, amount);
  const pickedSet = new Set(picked);
  target.deck.discardPile = target.deck.discardPile.filter(
    (entry) => !pickedSet.has(entry),
  );
  target.deck.drawPile.push(...picked);
  shuffle(target.deck.drawPile);
  if (picked.length > 0) {
    log(
      state,
      'heal',
      `${owner.displayName}'s ${sourceCard.name} heals ${picked.length} card${picked.length === 1 ? '' : 's'} for ${target.displayName}.`,
      owner.id,
      target.id,
      sourceCard.name,
    );
  }
  return picked.length;
}

/**
 * Resolve card effects for a card owner against the given triggers.
 * Each effect may be gated by `chance` (RNG roll) and `condition`
 * (survivor/counter/previous-effect checks). A following `prevSucceeded`
 * condition ("if you do…") reads whether the previous effect did work.
 */
function resolveCardEffects(
  state: BossGameState,
  owner: PlayerState,
  card: Card,
  triggers: readonly EffectTrigger[],
): void {
  const ctx: ResolveContext = { prevSucceeded: false, lastStripped: 0, lastExpended: {} };
  // Blanked and negated cards have no text: nothing resolves.
  if (!cardTextActive(card)) return;
  // Effects without an explicit trigger are "on clash" effects: they fire
  // only in the primary attack/defense pass, never in the secondary
  // success/depletion/discard/banish trigger passes.
  const isPrimaryPass =
    triggers === ATTACK_TRIGGERS || triggers === DEFENSE_TRIGGERS;
  for (const effect of card.effects) {
    if (effect.trigger === undefined) {
      if (!isPrimaryPass) continue;
    } else if (!triggers.includes(effect.trigger)) {
      continue;
    }
    if (!chancePasses(effect.chance)) {
      log(
        state,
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
    if (
      effect.tribute !== undefined &&
      !payTributeCost(state, owner, card, effect.tribute)
    ) {
      ctx.prevSucceeded = false;
      continue;
    }
    const resolvedAmount = resolvedEffectAmount(effect, state, owner, ctx);
    let succeeded = false;
    switch (effect.kind) {
      case 'heal': {
        const amount = Math.max(0, Math.floor(resolvedAmount));
        if (amount > 0) {
          for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
            if (healTarget(state, owner, card, target, amount) > 0) succeeded = true;
          }
        }
        break;
      }
      case 'statBuff': {
        const amount = Math.max(0, Math.floor(resolvedAmount));
        const duration = Math.max(1, Math.floor(effect.duration));
        if (amount > 0) {
          for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
            const buff: StatBuff = {
              id: `buff-${state.turnNumber}-${state.combatLog.length}-${card.id}-${target.id}`,
              stat: effect.stat,
              amount,
              turnsRemaining: duration,
              source: card.name,
            };
            target.buffs.push(buff);
            log(
              state,
              'system',
              `${owner.displayName}'s ${card.name} grants +${amount} ${effect.stat} for ${duration} turns to ${target.displayName}.`,
              owner.id,
              target.id,
              card.name,
            );
            succeeded = true;
          }
        }
        break;
      }
      case 'drawCards': {
        const amount = Math.max(0, Math.floor(resolvedAmount));
        if (amount > 0) {
          for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
            const drawn = drawCards(target, amount);
            if (drawn > 0) succeeded = true;
            log(
              state,
              'system',
              `${owner.displayName}'s ${card.name} lets ${target.displayName} draw ${amount} card${amount === 1 ? '' : 's'}.`,
              owner.id,
              target.id,
              card.name,
            );
          }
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
          const removed = stripFromDeck(state, target, amount, mode, effect.filter);
          ctx.lastStripped += removed;
          if (removed > 0) succeeded = true;
          log(
            state,
            mode === 'banish' ? 'system' : 'depletion',
            `${owner.displayName}'s ${card.name} ${verb} ${removed} of ${target.displayName}'s cards.`,
            owner.id,
            target.id,
            card.name,
          );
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
              const removed = discardFromHand(
                state, owner, target, card, amount,
                { ...effect.filter, eachType: false, types: [type] },
              );
              if (removed > 0) succeeded = true;
            }
          }
        } else {
          for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
            if (discardFromHand(state, owner, target, card, amount, effect.filter) > 0) {
              succeeded = true;
            }
          }
        }
        break;
      }
      case 'createCard': {
        if (createCards(state, owner, card, effect) > 0) succeeded = true;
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
          // Conditional intrinsic flag ("if X, this is a critical strike"):
          // hasFlag re-evaluates the condition every clash — no buff needed.
          succeeded = conditionHolds(state, owner, effect.condition, ctx.prevSucceeded, card);
          break;
        }
        for (const target of resolveTargets(state, owner, effect.target ?? 'self')) {
          const buff: FlagBuff = {
            id: `flag-${state.turnNumber}-${state.combatLog.length}-${card.id}-${target.id}`,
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
          log(
            state,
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
            log(
              state,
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
            log(
              state,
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
        const spent = expendCounterValue(owner, effect.counterType, upTo);
        if (spent <= 0) break;
        succeeded = true;
        ctx.lastExpended[effect.counterType] =
          (ctx.lastExpended[effect.counterType] ?? 0) + spent;
        log(
          state,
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
              const removed = stripFromDeck(state, target, bonus, 'deplete');
              ctx.lastStripped += removed;
              log(
                state,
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
          let blanked = 0;
          while (blanked < amount && candidates.length > 0) {
            const pick = Math.floor(Math.random() * candidates.length);
            const [victim] = candidates.splice(pick, 1);
            if (victim === undefined) break;
            victim.blanked = true;
            blanked += 1;
          }
          if (blanked > 0) {
            succeeded = true;
            log(
              state,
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
            id: `neg-${state.turnNumber}-${state.combatLog.length}-${card.id}-${target.id}`,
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
          log(
            state,
            'system',
            `${owner.displayName}'s ${card.name} readies a negation.`,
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
        // sidePower/preventionOf.
        break;
    }
    ctx.prevSucceeded = succeeded;
  }
}

/**
 * Negation checks at play time: defender negate windows, self-negate
 * costs ("negate X unless you expend N counters"), and chance-based
 * self-negation. Returns whether a spent negated card should be banished.
 */
function resolvePlayNegation(
  state: BossGameState,
  owner: PlayerState,
  card: Card,
  defenders: PlayerState[],
): boolean {
  let banish = false;
  if (card.negated !== true) {
    for (const defender of defenders) {
      const window = applyNegateWindows(state, defender, card);
      if (window.matched) {
        banish = window.banish;
        break;
      }
    }
  }
  if (card.negated !== true && card.negateUnless !== undefined) {
    if (
      getCounterValue(owner, card.negateUnless.counterType) >=
      card.negateUnless.amount
    ) {
      expendCounterValue(
        owner,
        card.negateUnless.counterType,
        card.negateUnless.amount,
      );
      log(
        state,
        'system',
        `${owner.displayName} expends ${card.negateUnless.amount} ${card.negateUnless.counterType} counter${card.negateUnless.amount === 1 ? '' : 's'} to keep ${card.name} live.`,
        owner.id,
        owner.id,
        card.name,
      );
    } else {
      card.negated = true;
      log(
        state,
        'combat',
        `${card.name} is negated — ${owner.displayName} cannot pay the cost.`,
        owner.id,
        owner.id,
        card.name,
      );
    }
  }
  if (card.negated !== true) {
    for (const effect of card.effects) {
      if (
        effect.kind === 'negateSelf' &&
        chancePasses(effect.chance)
      ) {
        card.negated = true;
        log(
          state,
          'combat',
          `${card.name} is negated.`,
          owner.id,
          null,
          card.name,
        );
        break;
      }
    }
  }
  return banish;
}

/** Spend a ready active card; delayed cards keep charging in the slot. */
function spendOrCharge(
  state: BossGameState,
  player: PlayerState,
): void {
  const active = player.activeCard;
  if (active === null) return;
  if (active.delayRemaining > 0) {
    active.delayRemaining -= 1;
    log(
      state,
      'combat',
      `${player.displayName}'s ${active.card.name} is charging (${active.delayRemaining} delay remaining).`,
      player.id,
      player.id,
      active.card.name,
    );
    return;
  }
  if (active.banishOnSpend === true) {
    player.deck.banishedPile.push(active.card);
    resolveCardEffects(state, player, active.card, ON_BANISH_TRIGGERS);
    log(
      state,
      'system',
      `${player.displayName}'s ${active.card.name} is banished.`,
      player.id,
      player.id,
      active.card.name,
    );
  } else if (active.card.type === 'Companion') {
    // Companions shuffle back into the deck instead of being discarded.
    player.deck.drawPile.push(active.card);
    shuffle(player.deck.drawPile);
    log(
      state,
      'play',
      `${player.displayName}'s ${active.card.name} bounds back into the deck.`,
      player.id,
      player.id,
      active.card.name,
    );
  } else {
    player.deck.discardPile.push(active.card);
  }
  player.activeCard = null;
}

function tickBuffs(player: PlayerState, state: BossGameState): void {
  for (const buff of player.buffs) {
    buff.turnsRemaining -= 1;
  }
  const expired = player.buffs.filter((buff) => buff.turnsRemaining <= 0);
  player.buffs = player.buffs.filter((buff) => buff.turnsRemaining > 0);
  for (const buff of expired) {
    log(
      state,
      'system',
      `+${buff.amount} ${buff.stat} from ${buff.source} fades for ${player.displayName}.`,
      player.id,
      player.id,
    );
  }
  // Flag buffs expire by duration; use-limited flags persist until spent.
  for (const buff of player.flagBuffs) {
    if (buff.turnsRemaining !== undefined) buff.turnsRemaining -= 1;
  }
  const expiredFlags = player.flagBuffs.filter(
    (buff) =>
      (buff.turnsRemaining !== undefined && buff.turnsRemaining <= 0) ||
      (buff.usesLeft !== undefined && buff.usesLeft <= 0),
  );
  player.flagBuffs = player.flagBuffs.filter(
    (buff) =>
      !(
        (buff.turnsRemaining !== undefined && buff.turnsRemaining <= 0) ||
        (buff.usesLeft !== undefined && buff.usesLeft <= 0)
      ),
  );
  for (const buff of expiredFlags) {
    log(
      state,
      'system',
      `${buff.flag} from ${buff.source} fades for ${player.displayName}.`,
      player.id,
      player.id,
    );
  }
  // Negation windows tick by duration and expire when uses run out.
  for (const buff of player.negateBuffs ?? []) {
    if (buff.turnsRemaining !== undefined) buff.turnsRemaining -= 1;
  }
  player.negateBuffs = (player.negateBuffs ?? []).filter(
    (buff) =>
      (buff.turnsRemaining === undefined || buff.turnsRemaining > 0) &&
      (buff.usesLeft === undefined || buff.usesLeft > 0),
  );
}

/** Which awakening move fits this turn's clash role. */
function awakeningRole(state: BossGameState): 'attack' | 'defense' {
  return state.attackingSide === 'boss' ? 'attack' : 'defense';
}

/**
 * On awakening turns the boss reveals its hidden awakening card: a clone
 * of the matching reserve card is placed in the active slot so it is
 * visible while players choose their cards, and it fuels the clash.
 */
function revealAwakeningCard(state: BossGameState): void {
  const boss = state.boss;
  const role = awakeningRole(state);
  const findReserve = (predicate: (card: Card) => boolean): Card | undefined =>
    boss.deck.drawPile.find(predicate) ?? boss.deck.hand.find(predicate);
  const reserve =
    findReserve(
      (card) => isAwakeningCard(card) && card.awakeningRole === role,
    ) ?? findReserve(isAwakeningCard);
  if (reserve === undefined) return;
  boss.activeCard = {
    card: cloneCard(reserve, state.turnNumber),
    delayRemaining: 0,
  };
  log(
    state,
    'battle',
    `${boss.displayName} stirs — ${reserve.name} stirs beneath its deck.`,
    boss.id,
    null,
    reserve.name,
  );
}

function checkEnd(state: BossGameState): void {
  if (remainingCards(state.boss) === 0) {
    state.phase = 'ended';
    state.winner = 'heroes';
    log(state, 'victory', `${state.boss.displayName} is depleted! The heroes win!`, null, null);
    return;
  }
  const living = state.heroes.filter((hero) => remainingCards(hero) > 0);
  if (living.length === 0) {
    state.phase = 'ended';
    state.winner = 'boss';
    log(state, 'victory', `All heroes have fallen. ${state.boss.displayName} wins!`, null, null);
    return;
  }
  // Turn limit: combat reaching 100 turns is a draw.
  if (state.turnNumber >= 100) {
    state.phase = 'ended';
    state.winner = 'draw';
    log(state, 'victory', 'The battle ends in a draw: the turn limit was reached.', null, null);
  }
}

function endTurnCleanup(state: BossGameState): void {
  for (const hero of state.heroes) {
    spendOrCharge(state, hero);
    drawCards(hero, STARTING_HAND - hero.deck.hand.length);
    tickBuffs(hero, state);
  }
  spendOrCharge(state, state.boss);
  drawCards(state.boss, STARTING_HAND - state.boss.deck.hand.length);
  tickBuffs(state.boss, state);
  state.turnNumber += 1;
  state.attackingSide = state.attackingSide === 'heroes' ? 'boss' : 'heroes';
  state.isAwakeningTurn =
    state.turnNumber % state.bossDef.awakeningEvery === 0;
  if (state.isAwakeningTurn) {
    revealAwakeningCard(state);
  }
  checkEnd(state);
}

/** Play a card from a hero's hand into their active slot. */
export function playHeroCard(
  state: BossGameState,
  heroIndex: number,
  handIndex: number,
): BossGameState {
  if (state.phase === 'ended') {
    throw new Error('The battle has already ended.');
  }
  const hero = state.heroes[heroIndex];
  if (hero === undefined) throw new RangeError(`No hero at index ${heroIndex}`);
  if (remainingCards(hero) === 0) {
    throw new Error(`${hero.displayName} has no cards left.`);
  }
  const card = hero.deck.hand[handIndex];
  if (card === undefined) throw new RangeError(`No card at hand index ${handIndex}`);
  // Pending "next card" flag windows resolve against this play.
  applyNextCardFlags(hero, card);
  // The boss's negate windows protect it from the hero's card.
  const heroBanish = resolvePlayNegation(state, hero, card, [state.boss]);
  if (card.type === 'Talisman') {
    // Equip like the 1v1 game: talismans go to the talisman slot.
    hero.deck.hand.splice(handIndex, 1);
    if (hero.talisman !== null) hero.deck.discardPile.push(hero.talisman);
    hero.talisman = card;
    log(state, 'talisman', `${hero.displayName} equips ${card.name}.`, hero.id, hero.id, card.name);
    return state;
  }
  hero.deck.hand.splice(handIndex, 1);
  if (hero.activeCard !== null) {
    // Swapping returns the old card to hand (same rule as 1v1).
    hero.deck.hand.push(hero.activeCard.card);
    hero.activeCard = null;
  }
  hero.activeCard = {
    card,
    delayRemaining: card.delay,
    ...(heroBanish ? { banishOnSpend: true } : {}),
  };
  log(state, 'play', `${hero.displayName} plays ${card.name}.`, hero.id, hero.id, card.name);
  return state;
}

/**
 * Boss picks a card automatically based on the clash role: when the boss
 * attacks it favors attack power, when heroes attack it favors defense.
 */
function bossPlayCard(state: BossGameState): void {
  const boss = state.boss;
  if (boss.deck.hand.length === 0) return;
  const bossAttacks = state.attackingSide === 'boss';
  let best = 0;
  let bestScore = -Infinity;
  boss.deck.hand.forEach((card, index) => {
    const score = bossAttacks
      ? card.attack * 2 + card.defense - card.delay
      : card.defense * 2 + card.attack - card.delay;
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  });
  const [card] = boss.deck.hand.splice(best, 1);
  if (card === undefined) return;
  applyNextCardFlags(boss, card);
  // Any living hero's negate window can turn the boss's card into a
  // 0/0 vanilla; the first matching window is consumed.
  const bossBanish = resolvePlayNegation(state, boss, card, livingHeroes(state));
  if (card.type === 'Talisman') {
    if (boss.talisman !== null) boss.deck.discardPile.push(boss.talisman);
    boss.talisman = card;
  } else {
    if (boss.activeCard !== null) {
      boss.deck.hand.push(boss.activeCard.card);
      boss.activeCard = null;
    }
    boss.activeCard = {
      card,
      delayRemaining: card.delay,
      ...(bossBanish ? { banishOnSpend: true } : {}),
    };
  }
  log(state, 'play', `${boss.displayName} plays ${card.name}.`, boss.id, boss.id, card.name);
}

/** One hero-vs-boss clash on a normal turn. Boss card effects are NOT
 * resolved here — they fire once at commit time, not per hero. */
function heroClash(
  state: BossGameState,
  hero: PlayerState,
  attacking: boolean,
): void {
  const boss = state.boss;
  const heroPower = sidePower(state, hero);
  const bossPower = sidePower(state, boss);

  const heroCard = hero.activeCard?.card ?? null;
  const bossCard = boss.activeCard?.card ?? null;
  if (heroCard !== null) {
    resolveCardEffects(
      state,
      hero,
      heroCard,
      attacking ? ATTACK_TRIGGERS : DEFENSE_TRIGGERS,
    );
  }

  if (attacking) {
    // Heroes attack: hero power vs boss defense, up to 4 hits per turn.
    // Critical strikes double attack power; unpreventable hits ignore
    // the defender's defense and depletion prevention entirely.
    const crit = hasFlag(state, hero, 'critical');
    const unpreventable = hasFlag(state, hero, 'unpreventable');
    const attackPower = heroPower.attack * (crit ? 2 : 1);
    const damage = unpreventable
      ? attackPower
      : Math.max(0, attackPower - bossPower.defense);
    const prevention = unpreventable ? 0 : preventionOf(state, boss);
    const absorbed = Math.min(prevention, damage);
    // Absorb shield soaks damage after prevention, before deck depletion.
    const shieldAbsorbed = Math.min(
      Math.max(0, damage - absorbed),
      Math.max(0, boss.shield ?? 0),
    );
    boss.shield = Math.max(0, (boss.shield ?? 0) - shieldAbsorbed);
    const depleted = deplete(
      state,
      boss,
      Math.max(0, damage - absorbed - shieldAbsorbed),
    );
    if (crit) consumeFlagUse(hero, 'critical');
    if (unpreventable) consumeFlagUse(hero, 'unpreventable');
    if (damage > 0) {
      const flags = `${crit ? ' CRITICAL' : ''}${unpreventable ? ' UNPREVENTABLE' : ''}`;
      log(
        state,
        'combat',
        `${hero.displayName}'s ${heroCard?.name ?? 'attack'} hits ${boss.displayName} for ${attackPower} vs defense ${unpreventable ? 'ignored' : bossPower.defense}${flags}.`,
        hero.id,
        boss.id,
      );
    }
    if (depleted > 0) {
      log(
        state,
        'depletion',
        `${hero.displayName}'s assault depletes ${depleted} of ${boss.displayName}'s cards.`,
        hero.id,
        boss.id,
        'Clash',
      );
    }
    // On-attack-success triggers: at least 1 damage got through.
    if (heroCard !== null && damage - absorbed > 0) {
      resolveCardEffects(state, hero, heroCard, ON_ATTACK_SUCCESS_TRIGGERS);
    }
  } else {
    // Boss attacks: boss power vs this hero's defense.
    const crit = hasFlag(state, boss, 'critical');
    const unpreventable = hasFlag(state, boss, 'unpreventable');
    const attackPower = bossPower.attack * (crit ? 2 : 1);
    const damage = unpreventable
      ? attackPower
      : Math.max(0, attackPower - heroPower.defense);
    const prevention = unpreventable ? 0 : preventionOf(state, hero);
    const absorbed = Math.min(prevention, damage);
    // Absorb shield soaks damage after prevention, before deck depletion.
    const shieldAbsorbed = Math.min(
      Math.max(0, damage - absorbed),
      Math.max(0, hero.shield ?? 0),
    );
    hero.shield = Math.max(0, (hero.shield ?? 0) - shieldAbsorbed);
    const depleted = deplete(
      state,
      hero,
      Math.max(0, damage - absorbed - shieldAbsorbed),
    );
    if (crit) consumeFlagUse(boss, 'critical');
    if (unpreventable) consumeFlagUse(boss, 'unpreventable');
    if (damage > 0) {
      const flags = `${crit ? ' CRITICAL' : ''}${unpreventable ? ' UNPREVENTABLE' : ''}`;
      log(
        state,
        'combat',
        `${boss.displayName}'s ${bossCard?.name ?? 'attack'} hits ${hero.displayName} for ${attackPower} vs defense ${unpreventable ? 'ignored' : heroPower.defense}${flags}.`,
        boss.id,
        hero.id,
      );
    }
    if (depleted > 0) {
      log(
        state,
        'depletion',
        `${boss.displayName}'s assault depletes ${depleted} of ${hero.displayName}'s cards.`,
        boss.id,
        hero.id,
        'Clash',
      );
    }
    // On-defense-success triggers: the hero held (nothing got through).
    if (heroCard !== null && damage - absorbed === 0) {
      resolveCardEffects(state, hero, heroCard, ON_DEFENSE_SUCCESS_TRIGGERS);
    }
  }
}

/** Awakening turn: summed hero stats+cards vs the boss's awakening card. */
function resolveAwakening(state: BossGameState): void {
  const boss = state.boss;
  // Prefer the card revealed at turn start (a clone of the hidden deck
  // reserve); fall back to the boss definition for hand-built states.
  const revealed = boss.activeCard?.card;
  let awakenClone: Card;
  if (revealed !== undefined && isAwakeningCard(revealed)) {
    awakenClone = revealed;
  } else {
    const awakenCardId =
      awakeningRole(state) === 'attack'
        ? state.bossDef.awakeningAttackCardId
        : state.bossDef.awakeningDefenseCardId;
    const awakenCard = getCardById(awakenCardId);
    if (awakenCard === undefined) {
      throw new Error(`Unknown awakening card: ${awakenCardId}`);
    }
    awakenClone = cloneCard(
      scaleBossCard(awakenCard, state.difficulty),
      state.turnNumber,
    );
  }

  log(
    state,
    'battle',
    `${boss.displayName} AWAKENS and reveals ${awakenClone.name}!`,
    boss.id,
    null,
    awakenClone.name,
  );

  // Heroes still play their cards; each contributes attack+defense power.
  const heroPowers = state.heroes
    .filter((hero) => remainingCards(hero) > 0)
    .map((hero) => {
      const heroCard = hero.activeCard?.card ?? null;
      if (heroCard !== null) {
        resolveCardEffects(state, hero, heroCard, ATTACK_TRIGGERS);
      }
      return { hero, power: sidePower(state, hero) };
    });

  // Boss side: awakening card stats + boss stats/buffs.
  const tempBoss = { ...boss, activeCard: { card: awakenClone, delayRemaining: 0 } } as PlayerState;
  const bossPower = sidePower(state, tempBoss);
  resolveCardEffects(state, boss, awakenClone, ATTACK_TRIGGERS);
  resolveCardEffects(state, boss, awakenClone, DEFENSE_TRIGGERS);
  const bossCrit = hasFlag(state, tempBoss, 'critical');
  const bossUnpreventable = hasFlag(state, tempBoss, 'unpreventable');
  const bossAttackPower = bossPower.attack * (bossCrit ? 2 : 1);

  // Critical strikes double each hero's contribution individually;
  // any unpreventable hero hit ignores the boss's defense/prevention.
  const heroAttack = heroPowers.reduce(
    (sum, entry) =>
      sum + entry.power.attack * (hasFlag(state, entry.hero, 'critical') ? 2 : 1),
    0,
  );
  const heroUnpreventable = heroPowers.some((entry) =>
    hasFlag(state, entry.hero, 'unpreventable'),
  );
  const heroDefense = heroPowers.reduce((sum, entry) => sum + entry.power.defense, 0);
  for (const entry of heroPowers) {
    consumeFlagUse(entry.hero, 'critical');
    consumeFlagUse(entry.hero, 'unpreventable');
  }

  log(
    state,
    'combat',
    `Combined hero power: ${heroAttack} attack / ${heroDefense} defense vs ${boss.displayName}'s ${awakenClone.name} (${bossPower.attack} attack / ${bossPower.defense} defense).`,
    null,
    boss.id,
    awakenClone.name,
  );

  // Heroes -> boss.
  const heroDamage = heroUnpreventable
    ? heroAttack
    : Math.max(0, heroAttack - bossPower.defense);
  const bossPrevention = heroUnpreventable ? 0 : preventionOf(state, boss);
  const bossShieldAbsorbed = Math.min(
    Math.max(0, heroDamage - bossPrevention),
    Math.max(0, boss.shield ?? 0),
  );
  boss.shield = Math.max(0, (boss.shield ?? 0) - bossShieldAbsorbed);
  const bossDepleted = deplete(
    state,
    boss,
    Math.max(0, heroDamage - bossPrevention - bossShieldAbsorbed),
  );
  if (bossDepleted > 0) {
    log(
      state,
      'depletion',
      `The heroes' combined assault depletes ${bossDepleted} of ${boss.displayName}'s cards.`,
      null,
      boss.id,
      'Clash',
    );
  }

  // Boss -> every hero for the remaining damage.
  const bossDamage = bossUnpreventable
    ? bossAttackPower
    : Math.max(0, bossAttackPower - heroDefense);
  if (bossCrit) consumeFlagUse(boss, 'critical');
  if (bossUnpreventable) consumeFlagUse(boss, 'unpreventable');
  if (bossDamage > 0) {
    for (const { hero } of heroPowers) {
      if (remainingCards(hero) === 0) continue;
      const prevention = bossUnpreventable ? 0 : preventionOf(state, hero);
      const shieldAbsorbed = Math.min(
        Math.max(0, bossDamage - prevention),
        Math.max(0, hero.shield ?? 0),
      );
      hero.shield = Math.max(0, (hero.shield ?? 0) - shieldAbsorbed);
      const depleted = deplete(
        state,
        hero,
        Math.max(0, bossDamage - prevention - shieldAbsorbed),
      );
      log(
        state,
        'depletion',
        `${boss.displayName}'s ${awakenClone.name} hits ALL heroes for ${bossDamage}; ${hero.displayName} loses ${depleted}.`,
        boss.id,
        hero.id,
        awakenClone.name,
      );
    }
  }

  // The awakening card is spent (not added to normal discard flow).
  boss.activeCard = null;
}

/**
 * Commit the boss's card for the turn and fire its effects once.
 * Called at the start of a normal (non-awakening) turn, before the
 * per-hero clashes are resolved one at a time.
 */
export function commitBossCard(state: BossGameState): void {
  if (state.isAwakeningTurn || state.phase === 'ended') return;
  bossPlayCard(state);
  const bossCard = state.boss.activeCard?.card ?? state.boss.talisman;
  if (bossCard === null) return;
  const bossAttacks = state.attackingSide === 'boss';
  resolveCardEffects(
    state,
    state.boss,
    bossCard,
    bossAttacks ? ATTACK_TRIGGERS : DEFENSE_TRIGGERS,
  );
}

/** Resolve a single hero's clash (used for staged UI resolution). */
export function resolveHeroClashStep(
  state: BossGameState,
  heroIndex: number,
): void {
  const hero = state.heroes[heroIndex];
  if (hero === undefined || remainingCards(hero) === 0) return;
  heroClash(state, hero, state.attackingSide === 'heroes');
}

/** Resolve the awakening clash (single combined resolution). */
export function resolveAwakeningStep(state: BossGameState): void {
  resolveAwakening(state);
}

/** Spend cards, refill hands, tick buffs, advance the turn, check end. */
export function finishBossTurn(state: BossGameState): void {
  endTurnCleanup(state);
}

/**
 * Resolve one full boss-mode turn instantly: commit the boss card,
 * resolve every hero clash, then run end-of-turn cleanup.
 */
export function resolveBossTurn(state: BossGameState): BossGameState {
  if (state.phase === 'ended') return state;

  if (state.isAwakeningTurn) {
    resolveAwakening(state);
  } else {
    commitBossCard(state);
    for (let index = 0; index < state.heroes.length; index += 1) {
      resolveHeroClashStep(state, index);
    }
  }

  endTurnCleanup(state);
  return state;
}

export function initBossBattle(
  heroDecks: Card[][],
  bossDef: BossDefinition,
  difficulty: BossDifficulty = 'normal',
  heroClassIds?: readonly (string | undefined)[],
): BossGameState {
  if (heroDecks.length !== HERO_COUNT) {
    throw new Error(`Boss mode requires exactly ${HERO_COUNT} hero decks.`);
  }
  const heroes = heroDecks.map((deckCards, index) => {
    const player = makePlayer(
      `hero-${index + 1}`,
      index === 0 ? 'You' : `Bot ${index}`,
      deckCards.map((card, slot) => cloneCard(card, slot)),
      heroClassIds?.[index],
    );
    player.deck.drawPile = shuffle(player.deck.drawPile);
    sinkTalisman(player);
    drawCards(player, STARTING_HAND);
    return player;
  });

  const boss = makePlayer('boss', bossDef.name, buildBossDeck(bossDef, difficulty));
  // Difficulty also raises the boss's stat line: attack bonus applies to
  // every attack stat, defense bonus to resistance.
  const diff = DIFFICULTY_INFO[difficulty];
  boss.stats = {
    strength: diff.attackBonus,
    agility: diff.attackBonus,
    intelligence: diff.attackBonus,
    resistance: diff.defenseBonus,
  };
  boss.deck.drawPile = shuffle(boss.deck.drawPile);
  sinkTalisman(boss);
  drawCards(boss, STARTING_HAND);

  const state: BossGameState = {
    id: `boss-battle-${Date.now().toString(36)}`,
    heroes,
    boss,
    bossDef,
    difficulty,
    turnNumber: 1,
    isAwakeningTurn: 1 % bossDef.awakeningEvery === 0,
    attackingSide: 'heroes',
    phase: 'playing',
    winner: null,
    combatLog: [],
  };
  log(state, 'battle', `${bossDef.name} enters the arena! The heroes must survive.`, null, boss.id);
  if (state.isAwakeningTurn) {
    revealAwakeningCard(state);
  }
  checkEnd(state);
  return state;
}

/** Advance delay counters on active cards (call during cleanup if needed). */
export function activeCardReady(player: PlayerState): boolean {
  return player.activeCard === null || player.activeCard.delayRemaining <= 0;
}
