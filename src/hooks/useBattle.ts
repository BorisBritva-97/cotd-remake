import { useCallback, useRef, useState } from 'react';

import {
  PLAYER_ONE_ID,
  PLAYER_TWO_ID,
  getRemainingDeckCards,
  initBattle,
  playCard as playCardAction,
  resolveClash,
} from '../engine/CombatEngine.js';
import { cardPool } from '../engine/cardParser.js';
import { takeBotTurn } from '../engine/SimpleAI.js';
import type { ActiveCard, Card, CardEffect, CombatLogEntry, GameState, PlayerState } from '../engine/types.js';

export const PLAYER_DECK_SIZE = 30;
export const ENEMY_DECK_SIZE = 30;

export interface DamagePopup {
  id: number;
  amount: number;
  targetId: string;
  targetName: string;
  source: string;
  kind: 'damage' | 'heal';
}

export type BattleResult = 'victory' | 'defeat' | 'draw' | null;

export interface UseBattleResult {
  state: GameState;
  player: PlayerState;
  opponent: PlayerState;
  playerActiveCard: ActiveCard | null;
  opponentActiveCard: ActiveCard | null;
  playerDeckCount: number;
  opponentDeckCount: number;
  combatLog: CombatLogEntry[];
  turnNumber: number;
  currentPlayerId: string;
  isPlayerTurn: boolean;
  isBotTurn: boolean;
  isEnded: boolean;
  isBusy: boolean;
  isClashing: boolean;
  result: BattleResult;
  damagePopups: DamagePopup[];
  playCard: (handIndex: number) => void;
  endTurn: () => void;
  restartBattle: () => void;
}

function cloneEffect(effect: CardEffect): CardEffect {
  return { ...effect };
}

const POTIONS_PER_DECK = 6;
const SPECIAL_CARDS_PER_DECK = 4;

export function buildDeck(size: number): Card[] {
  if (cardPool.length === 0) {
    throw new Error('The card pool is empty, so a battle cannot be started.');
  }

  const potions = cardPool.filter((card) => card.type === 'Potion');
  const specials = cardPool.filter(
    (card) => card.type !== 'Potion' && card.effects.length > 0,
  );
  const standards = cardPool.filter(
    (card) => card.type !== 'Potion' && card.effects.length === 0,
  );
  const usePotions = potions.length > 0 && (specials.length + standards.length) > 0;
  const potionCount = usePotions ? Math.min(POTIONS_PER_DECK, size) : 0;
  const specialCount = Math.min(
    specials.length * SPECIAL_CARDS_PER_DECK,
    size - potionCount,
  );
  const standardCount = size - potionCount - specialCount;

  const deck: Card[] = [];
  const pushCard = (source: Card, slot: number) => {
    deck.push({
      ...source,
      effects: source.effects.map(cloneEffect),
      id: `${source.id}-${slot}-${Math.random().toString(36).slice(2, 8)}`,
    });
  };

  for (let index = 0; index < standardCount; index += 1) {
    const source = standards[index % standards.length];
    if (source === undefined) {
      throw new Error('The card pool is empty, so a battle cannot be started.');
    }
    pushCard(source, index);
  }

  const shuffled = (cards: Card[]) => {
    const copy = [...cards];
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      const current = copy[index];
      copy[index] = copy[swapIndex];
      copy[swapIndex] = current;
    }
    return copy;
  };

  const shuffledSpecials = shuffled(specials);
  let specialRemaining = specialCount;
  for (const source of shuffledSpecials) {
    for (
      let index = 0;
      index < SPECIAL_CARDS_PER_DECK && specialRemaining > 0;
      index += 1
    ) {
      pushCard(source, deck.length);
      specialRemaining -= 1;
    }
  }

  const shuffledPotions = shuffled(potions);
  for (let index = 0; index < potionCount; index += 1) {
    const source = shuffledPotions[index % shuffledPotions.length];
    if (source === undefined) {
      throw new Error('The card pool is empty, so a battle cannot be started.');
    }
    pushCard(source, deck.length);
  }

  for (let index = deck.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    const current = deck[index];
    const swap = deck[swapIndex];
    if (current !== undefined && swap !== undefined) {
      deck[index] = swap;
      deck[swapIndex] = current;
    }
  }

  return deck;
}

function cloneCustomDeck(deck: Card[]): Card[] {
  return deck.map((source, index) => ({
    ...source,
    effects: source.effects.map(cloneEffect),
    id: `${source.id}-custom-${index}-${Math.random().toString(36).slice(2, 8)}`,
  }));
}

function createBattle(
  playerDeck?: Card[] | null,
  playerClassId?: string,
): GameState {
  return initBattle(
    playerDeck != null && playerDeck.length > 0
      ? cloneCustomDeck(playerDeck)
      : buildDeck(PLAYER_DECK_SIZE),
    buildDeck(ENEMY_DECK_SIZE),
    playerClassId,
  );
}

function fighterName(playerId: string | null): string {
  if (playerId === PLAYER_ONE_ID) return 'You';
  if (playerId === PLAYER_TWO_ID) return 'Enemy';
  return 'Fighter';
}

function depletionPopups(before: GameState, after: GameState): DamagePopup[] {
  return after.combatLog.slice(before.combatLog.length).flatMap((entry) => {
    const isHeal = entry.type === 'heal';
    if ((entry.type !== 'depletion' && !isHeal) || entry.targetId === null) {
      return [];
    }
    const match = isHeal
      ? /heals (\d+)/.exec(entry.message)
      : /depletes (\d+)/.exec(entry.message);
    const amount = match?.[1] === undefined ? 0 : Number(match[1]);
    if (!Number.isFinite(amount) || amount <= 0) {
      return [];
    }
    return [
      {
        id: entry.id,
        amount,
        targetId: entry.targetId,
        targetName: fighterName(entry.targetId),
        source: entry.source ?? 'Clash',
        kind: isHeal ? 'heal' : 'damage',
      },
    ];
  });
}

export function useBattle(
  playerDeck?: Card[] | null,
  playerClassId?: string,
): UseBattleResult {
  const playerDeckRef = useRef<Card[] | null>(playerDeck ?? null);
  const playerClassIdRef = useRef<string | undefined>(playerClassId);
  playerDeckRef.current = playerDeck ?? null;
  playerClassIdRef.current = playerClassId;

  const [state, setState] = useState<GameState>(() =>
    createBattle(playerDeckRef.current, playerClassIdRef.current),
  );
  const [isBusy, setIsBusy] = useState(false);
  const [isClashing, setIsClashing] = useState(false);
  const [damagePopups, setDamagePopups] = useState<DamagePopup[]>([]);

  const stateRef = useRef(state);
  const busyRef = useRef(false);
  const popupTimersRef = useRef<number[]>([]);

  stateRef.current = state;

  const clearScheduledWork = useCallback(() => {
    for (const timerId of popupTimersRef.current) {
      window.clearTimeout(timerId);
    }
    popupTimersRef.current = [];
  }, []);

  const showPopups = useCallback((before: GameState, after: GameState) => {
    const popups = depletionPopups(before, after);
    if (popups.length === 0) return;

    // Stagger popup appearances so chained effects (e.g. potions) don't
    // all stack on top of each other at once.
    popups.forEach((popup, index) => {
      const appearTimer = window.setTimeout(() => {
        setDamagePopups((current) => [...current, popup]);
        const removeTimer = window.setTimeout(() => {
          setDamagePopups((current) =>
            current.filter((visible) => visible.id !== popup.id),
          );
        }, 1400);
        popupTimersRef.current.push(removeTimer);
      }, 700 + index * 700);
      popupTimersRef.current.push(appearTimer);
    });
  }, []);

  const playCard = useCallback((handIndex: number) => {
    const current = stateRef.current;
    if (busyRef.current || current.phase === 'ended') {
      return;
    }

    try {
      const next = playCardAction(current, PLAYER_ONE_ID, handIndex);
      stateRef.current = next;
      setState(next);
    } catch {
      // Illegal indexes are ignored so a stale click cannot crash the battle.
    }
  }, []);

  const endTurn = useCallback(() => {
    const current = stateRef.current;
    if (busyRef.current || current.phase === 'ended') {
      return;
    }

    busyRef.current = true;
    setIsBusy(true);

    // Stage 1: the enemy commits a card so it appears in its clash slot
    // before the cards visibly clash.
    const withBotCard = takeBotTurn(current);
    stateRef.current = withBotCard;
    setState(withBotCard);

    // Stage 2: brief beat so the enemy card is seen, then play the clash
    // animation before resolving.
    const clashTimer = window.setTimeout(() => {
      setIsClashing(true);

      const resolveTimer = window.setTimeout(() => {
        const before = stateRef.current;
        const resolved = resolveClash(before);
        stateRef.current = resolved;
        setState(resolved);
        showPopups(before, resolved);
        setIsClashing(false);
        busyRef.current = false;
        setIsBusy(false);
      }, 700);
      popupTimersRef.current.push(resolveTimer);
    }, 700);
    popupTimersRef.current.push(clashTimer);
  }, [showPopups]);

  const restartBattle = useCallback(() => {
    clearScheduledWork();
    busyRef.current = false;
    setIsBusy(false);
    setIsClashing(false);
    setDamagePopups([]);
    const next = createBattle(playerDeckRef.current, playerClassIdRef.current);
    stateRef.current = next;
    setState(next);
  }, [clearScheduledWork]);

  const player = state.players[0];
  const opponent = state.players[1];
  const isEnded = state.phase === 'ended';
  const isPlayerTurn = !isEnded && !isBusy;
  const isBotTurn = isBusy;

  let result: BattleResult = null;
  if (isEnded) {
    if (state.winnerId === null) result = 'draw';
    else if (state.winnerId === player.id) result = 'victory';
    else result = 'defeat';
  }

  return {
    state,
    player,
    opponent,
    playerActiveCard: player.activeCard,
    opponentActiveCard: opponent.activeCard,
    playerDeckCount: getRemainingDeckCards(player),
    opponentDeckCount: getRemainingDeckCards(opponent),
    combatLog: state.combatLog,
    turnNumber: state.turnNumber,
    currentPlayerId: state.currentPlayerId,
    isPlayerTurn,
    isBotTurn,
    isEnded,
    isBusy,
    isClashing,
    result,
    damagePopups,
    playCard,
    endTurn,
    restartBattle,
  };
}
