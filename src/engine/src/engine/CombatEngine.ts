import type {
  Card,
  CardEffect,
  CombatAction,
  CombatLogEntry,
  CombatLogType,
  Deck,
  EffectTrigger,
  GameState,
  PlayerState,
} from './types.js';

/** Number of cards drawn into each player's opening hand. */
export const STARTING_HAND_SIZE = 5;

export const PLAYER_ONE_ID = 'player-1';
export const PLAYER_TWO_ID = 'player-2';

const ATTACK_CARD_TYPES = new Set<Card['type']>(['Melee', 'Ranged', 'Magic']);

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

function drawCards(
  state: GameState,
  player: PlayerState,
  count: number,
  actorId: string | null = player.id,
  targetId: string | null = player.id,
): number {
  const requested = Math.max(0, Math.floor(count));
  const drawnCount = Math.min(requested, player.deck.drawPile.length);
  const drawnCards = player.deck.drawPile.splice(0, drawnCount);
  player.deck.hand.push(...drawnCards);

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
): number {
  if (card === null || card === undefined) {
    return 0;
  }

  return card.effects.reduce((total, effect) => {
    if (effect.kind !== kind || !triggerIsAllowed(effect, allowedTriggers)) {
      return total;
    }
    return total + (effect.amount ?? 0);
  }, 0);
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
  for (const effect of card.effects) {
    if (effect.trigger !== undefined && effect.trigger !== 'onPlay') {
      continue;
    }

    if (effect.kind === 'drawCards') {
      drawCards(state, player, Math.abs(effect.amount));
    } else if (effect.kind === 'addDamageCounters') {
      player.damageCounters = Math.max(
        0,
        player.damageCounters + Math.abs(effect.amount),
      );
      addLog(
        state,
        'system',
        `${player.displayName} gains ${Math.abs(effect.amount)} damage counter${Math.abs(effect.amount) === 1 ? '' : 's'}.`,
        player.id,
        player.id,
      );
    } else if (effect.kind === 'preventDepletion') {
      // A passive talisman prevention effect is calculated during combat
      // resolution instead of being stockpiled every time it is played.
      // After the guard above, an undefined trigger denotes the passive
      // default for an equipped talisman; explicit passive effects returned
      // earlier and are likewise calculated during combat resolution.
      const isPassiveTalismanEffect =
        card.type === 'Talisman' && effect.trigger !== 'onPlay';
      if (!isPassiveTalismanEffect) {
        const amount = Math.abs(effect.amount);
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
    deck,
    activeCard: null,
    talisman: null,
    damageCounters: 0,
    depletionShield: 0,
  };
}

function createBattleId(deckA: readonly Card[], deckB: readonly Card[]): string {
  let hash = 5381;
  const visit = (card: Card): void => {
    const text = `${card.id}:${card.name}:`;
    for (let i = 0; i < text.length; i += 1) {
      hash = (hash * 33 + text.charCodeAt(i)) >>> 0;
    }
  };
  deckA.forEach(visit);
  deckB.forEach(visit);
  return `battle-${hash.toString(36)}`;
}

function createBattle(deckA: readonly Card[], deckB: readonly Card[]): GameState {
  if (!Array.isArray(deckA) || !Array.isArray(deckB)) {
    throw new TypeError('initBattle requires two arrays of cards.');
  }

  const playerOne = createPlayer(PLAYER_ONE_ID, 'Player 1', deckA);
  const playerTwo = createPlayer(PLAYER_TWO_ID, 'Player 2', deckB);
  const state: GameState = {
    id: createBattleId(deckA, deckB),
    players: [playerOne, playerTwo],
    currentPlayerId: PLAYER_ONE_ID,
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
  drawCards(state, playerOne, STARTING_HAND_SIZE, null, playerOne.id);
  drawCards(state, playerTwo, STARTING_HAND_SIZE, null, playerTwo.id);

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
      player.deck.discardPile.push(replacedCard);
      addLog(
        state,
        'play',
        `${player.displayName} replaces ${replacedCard.name} with ${card.name}; ${replacedCard.name} is discarded.`,
        player.id,
        opponent.id,
      );
    }

    player.activeCard = {
      card,
      delayRemaining: Math.max(0, Math.floor(card.delay)),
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

  // Items and Reactions resolve immediately. Their supported effects are
  // applied now; a prevention effect becomes a depletion shield until used.
  addLog(
    state,
    'play',
    `${player.displayName} plays ${card.name}.`,
    player.id,
    opponent.id,
  );
  applyImmediateCardEffects(state, player, card);
  player.deck.discardPile.push(card);
  addLog(
    state,
    'play',
    `${player.displayName} discards ${card.name} after resolving its effect.`,
    player.id,
    opponent.id,
  );
  return state;
}

function depleteCards(player: PlayerState, amount: number): number {
  let remaining = Math.max(0, Math.floor(amount));
  let depleted = 0;

  // Damage burns through the unseen draw pile before known hand cards.
  while (remaining > 0 && player.deck.drawPile.length > 0) {
    const card = player.deck.drawPile.shift();
    if (card === undefined) break;
    player.deck.discardPile.push(card);
    depleted += 1;
    remaining -= 1;
  }

  // Only if the draw pile is exhausted does depletion reach into the hand.
  while (remaining > 0 && player.deck.hand.length > 0) {
    const card = player.deck.hand.pop();
    if (card === undefined) break;
    player.deck.discardPile.push(card);
    depleted += 1;
    remaining -= 1;
  }

  return depleted;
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

  const attacker = getPlayerById(state, state.currentPlayerId);
  const defender = getOpponent(state, attacker.id);
  state.stepNumber += 1;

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
    );
    const attackBonusFromTalisman = sumCardEffect(
      attacker.talisman,
      'attackBonus',
      TALISMAN_ATTACK_TRIGGERS,
    );
    const defenseBonusFromActive = sumCardEffect(
      defenderActiveCard,
      'defenseBonus',
      DEFENSE_TRIGGERS,
    );
    const defenseBonusFromTalisman = sumCardEffect(
      defender.talisman,
      'defenseBonus',
      TALISMAN_DEFENSE_TRIGGERS,
    );

    const effectiveAttack = Math.max(
      0,
      activeCard.attack + attackBonusFromActive + attackBonusFromTalisman,
    );
    const effectiveDefense = Math.max(
      0,
      (defenderActiveCard?.defense ?? 0) +
        defenseBonusFromActive +
        defenseBonusFromTalisman,
    );

    const bonusDamage =
      sumCardEffect(activeCard, 'bonusDamage', ATTACK_TRIGGERS) +
      sumCardEffect(attacker.talisman, 'bonusDamage', TALISMAN_ATTACK_TRIGGERS);

    const damagePerCounter =
      sumCardEffect(activeCard, 'damagePerCounter', ATTACK_TRIGGERS) +
      sumCardEffect(
        attacker.talisman,
        'damagePerCounter',
        TALISMAN_ATTACK_TRIGGERS,
      );
    const expendedCounters =
      damagePerCounter > 0 ? attacker.damageCounters : 0;
    const counterDamage = expendedCounters * damagePerCounter;

    const blockedDamage = Math.max(0, effectiveAttack - effectiveDefense);
    const grossDamage = blockedDamage + Math.max(0, bonusDamage + counterDamage);

    const persistentPrevention =
      sumCardEffect(
        defenderActiveCard,
        'preventDepletion',
        DEFENSE_TRIGGERS,
      ) +
      sumCardEffect(
        defender.talisman,
        'preventDepletion',
        TALISMAN_DEFENSE_TRIGGERS,
      );
    const shieldPrevention = Math.min(grossDamage, Math.max(0, defender.depletionShield));
    defender.depletionShield -= shieldPrevention;
    const prevented = Math.min(
      grossDamage,
      Math.max(0, persistentPrevention) + shieldPrevention,
    );
    const requestedDepletion = grossDamage - prevented;
    const depleted = depleteCards(defender, requestedDepletion);

    const notes: string[] = [];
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
      );
    }

    if (expendedCounters > 0) {
      attacker.damageCounters = 0;
    }

    const resolvedCard = attacker.activeCard.card;
    attacker.activeCard = null;
    if (shouldBanishOnResolve(resolvedCard)) {
      attacker.deck.banishedPile.push(resolvedCard);
      addLog(
        state,
        'system',
        `${attacker.displayName}'s ${resolvedCard.name} is banished after resolving.`,
        attacker.id,
        defender.id,
      );
    } else {
      attacker.deck.discardPile.push(resolvedCard);
    }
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

  const nextAttacker = getPlayerById(state, state.currentPlayerId);
  drawCards(state, nextAttacker, 1, nextAttacker.id, nextAttacker.id);

  return checkGameOverInternal(state);
}

/**
 * Create a battle from two ordered decks. `deck[0]` is the top of the
 * draw pile, so passing the same ordered arrays always produces the same
 * opening hands and the same result. The input arrays are not mutated.
 */
export function initBattle(deckA: readonly Card[], deckB: readonly Card[]): GameState {
  return createBattle(deckA, deckB);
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
  static initBattle(deckA: readonly Card[], deckB: readonly Card[]): GameState {
    return createBattle(deckA, deckB);
  }

  initBattle(deckA: readonly Card[], deckB: readonly Card[]): GameState {
    return CombatEngine.initBattle(deckA, deckB);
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
