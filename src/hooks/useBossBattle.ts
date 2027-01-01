import { useCallback, useRef, useState } from 'react';

import {
  HERO_COUNT,
  commitBossCard,
  finishBossTurn,
  initBossBattle,
  playHeroCard,
  resolveAwakeningStep,
  resolveBossTurn,
  resolveHeroClashStep,
  type BossGameState,
} from '../engine/BossEngine.js';
import { playBotHeroes } from '../engine/bossAI.js';
import type { BossDefinition, BossDifficulty } from '../engine/bossData.js';
import type { Card } from '../engine/types.js';

export interface BossPopup {
  id: number;
  amount: number;
  targetId: string;
  targetName: string;
  source: string;
  kind: 'damage' | 'heal';
}

export type ClashStage = 'idle' | 'shown' | 'resolving';

export interface UseBossBattleResult {
  state: BossGameState;
  isEnded: boolean;
  result: 'heroes' | 'boss' | 'draw' | null;
  /** 'idle' before Clash, 'shown' while cards face off, 'resolving' during steps. */
  clashStage: ClashStage;
  /** Index of the hero currently clashing, or -1. */
  activeClashIndex: number;
  popups: BossPopup[];
  playCard: (heroIndex: number, handIndex: number) => void;
  /** Lock in all cards (bots auto-play, boss commits) — cards appear. */
  commitClash: () => void;
  /** Resolve the next queued clash step (call repeatedly with delays). */
  resolveNextClash: () => void;
  /** Instant full-turn resolve (used by tests / fallback). */
  resolveTurn: () => void;
}

function cloneState(state: BossGameState): BossGameState {
  return structuredClone(state);
}

function fighterName(state: BossGameState, playerId: string): string {
  if (playerId === state.boss.id) return state.boss.displayName;
  const hero = state.heroes.find((entry) => entry.id === playerId);
  return hero?.displayName ?? 'Fighter';
}

function popupsFromLog(
  state: BossGameState,
  entries: BossGameState['combatLog'],
): BossPopup[] {
  return entries.flatMap((entry) => {
    const isHeal = entry.type === 'heal';
    if ((entry.type !== 'depletion' && !isHeal) || entry.targetId === null) {
      return [];
    }
    const match = isHeal
      ? /heals (\d+)/.exec(entry.message)
      : /depletes (\d+)/.exec(entry.message);
    const amount = match?.[1] === undefined ? 0 : Number(match[1]);
    if (!Number.isFinite(amount) || amount <= 0) return [];
    return [
      {
        id: entry.id,
        amount,
        targetId: entry.targetId,
        targetName: fighterName(state, entry.targetId),
        source: entry.source ?? 'Clash',
        kind: isHeal ? ('heal' as const) : ('damage' as const),
      },
    ];
  });
}

type ClashStep = 'awaken' | number;

/**
 * Boss-mode battle hook. The human controls hero slot 0; heroes 1-3 are
 * bots that auto-play when the clash is committed. Resolution is staged:
 * commitClash() reveals all cards, then resolveNextClash() resolves one
 * seat at a time so the UI can animate each clash with popups.
 */
export function useBossBattle(
  heroDecks: Card[][],
  bossDef: BossDefinition,
  difficulty: BossDifficulty = 'normal',
  heroClassIds?: (string | undefined)[],
): UseBossBattleResult {
  const [state, setState] = useState<BossGameState>(() =>
    initBossBattle(heroDecks, bossDef, difficulty, heroClassIds),
  );
  const [clashStage, setClashStage] = useState<ClashStage>('idle');
  const [activeClashIndex, setActiveClashIndex] = useState(-1);
  const [popups, setPopups] = useState<BossPopup[]>([]);

  const stateRef = useRef(state);
  const queueRef = useRef<ClashStep[]>([]);
  const popupIdRef = useRef(0);
  stateRef.current = state;

  const clearPopups = useCallback(() => setPopups([]), []);

  const playCard = useCallback((heroIndex: number, handIndex: number) => {
    const current = stateRef.current;
    if (current.phase === 'ended' || clashStage !== 'idle') return;
    try {
      const next = cloneState(current);
      playHeroCard(next, heroIndex, handIndex);
      stateRef.current = next;
      setState(next);
    } catch {
      // Illegal plays are ignored.
    }
  }, [clashStage]);

  const commitClash = useCallback(() => {
    const current = stateRef.current;
    if (current.phase === 'ended' || clashStage !== 'idle') return;

    const next = cloneState(current);
    playBotHeroes(next, playHeroCard);
    if (!next.isAwakeningTurn) {
      commitBossCard(next);
    }
    queueRef.current = next.isAwakeningTurn
      ? ['awaken']
      : next.heroes.map((_, index) => index);

    stateRef.current = next;
    setState(next);
    setClashStage('shown');
  }, [clashStage]);

  const resolveNextClash = useCallback(() => {
    const current = stateRef.current;
    if (current.phase === 'ended') return;

    const step = queueRef.current.shift();
    const next = cloneState(current);
    const logStart = next.combatLog.length;

    if (step === undefined) {
      // Queue drained: run end-of-turn cleanup.
      finishBossTurn(next);
      setClashStage('idle');
      setActiveClashIndex(-1);
    } else {
      setClashStage('resolving');
      if (step === 'awaken') {
        setActiveClashIndex(-2);
        resolveAwakeningStep(next);
      } else {
        setActiveClashIndex(step);
        resolveHeroClashStep(next, step);
      }
    }

    const newPopups = popupsFromLog(next, next.combatLog.slice(logStart));
    if (newPopups.length > 0) {
      popupIdRef.current += 1;
      const stamped = newPopups.map((popup) => ({
        ...popup,
        id: popupIdRef.current * 1000 + popup.id,
      }));
      setPopups((existing) => [...existing, ...stamped]);
      // Popups appear staggered, then fade.
      window.setTimeout(() => {
        setPopups((existing) =>
          existing.filter((popup) => !stamped.some((s) => s.id === popup.id)),
        );
      }, 2600);
    }

    stateRef.current = next;
    setState(next);
  }, []);

  const resolveTurn = useCallback(() => {
    const current = stateRef.current;
    if (current.phase === 'ended' || clashStage !== 'idle') return;
    const next = cloneState(current);
    playBotHeroes(next, playHeroCard);
    resolveBossTurn(next);
    stateRef.current = next;
    setState(next);
    setClashStage('idle');
    setActiveClashIndex(-1);
    clearPopups();
  }, [clashStage, clearPopups]);

  const isEnded = state.phase === 'ended';
  return {
    state,
    isEnded,
    result: state.winner,
    clashStage,
    activeClashIndex,
    popups,
    playCard,
    commitClash,
    resolveNextClash,
    resolveTurn,
  };
}

export { HERO_COUNT };
