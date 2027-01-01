import { cardPool, canonicalClassId } from '../engine/cardParser.js';
import { isCardAllowedForClass } from '../engine/classes.js';
import type { DraftState, RoguelikeRun } from './types.js';

/**
 * Roguelike & draft mode skeletons. Both are pure state machines over
 * cardPool ids; wiring them into battles is a follow-up.
 */

const DRAFT_OFFERS_PER_ROUND = 3;
const DRAFT_TOTAL_ROUNDS = 30;

function randomCardIds(
  count: number,
  filter?: (card: (typeof cardPool)[number]) => boolean,
  rng: () => number = Math.random,
): string[] {
  const pool = filter === undefined ? cardPool : cardPool.filter(filter);
  const result: string[] = [];
  for (let i = 0; i < count; i += 1) {
    result.push(pool[Math.floor(rng() * pool.length)]!.id);
  }
  return result;
}

/** Start a draft: first round of 3 offers. */
export function startDraft(rng: () => number = Math.random): DraftState {
  return {
    offers: [randomCardIds(DRAFT_OFFERS_PER_ROUND, undefined, rng)],
    picks: [],
    round: 0,
    totalRounds: DRAFT_TOTAL_ROUNDS,
    finished: false,
  };
}

/** Pick one of the current offers; advances to the next round or finishes. */
export function draftPick(
  state: DraftState,
  offerIndex: number,
  rng: () => number = Math.random,
): DraftState {
  if (state.finished) return state;
  const chosen = state.offers[state.offers.length - 1]?.[offerIndex];
  if (chosen === undefined) return state;
  const picks = [...state.picks, chosen];
  const round = state.round + 1;
  if (round >= state.totalRounds) {
    return { ...state, picks, round, finished: true };
  }
  return {
    ...state,
    picks,
    round,
    offers: [...state.offers, randomCardIds(DRAFT_OFFERS_PER_ROUND, undefined, rng)],
  };
}

/* ------------------------------------------------------------------ */
/* Roguelike                                                            */
/* ------------------------------------------------------------------ */

export const ROGUELIKE_STAGES = 15;

/**
 * Start a run: seed deck from cards legal for the chosen class (universal +
 * class cards), 20 cards sampled without exceeding 3 copies.
 */
export function startRoguelikeRun(
  classId: string,
  rng: () => number = Math.random,
): RoguelikeRun {
  const canonical = canonicalClassId(classId);
  const legal = cardPool.filter((card) => isCardAllowedForClass(card, canonical));
  const counts = new Map<string, number>();
  const deck: string[] = [];
  let guard = 0;
  while (deck.length < 20 && guard < 500) {
    guard += 1;
    const card = legal[Math.floor(rng() * legal.length)]!;
    const count = counts.get(card.id) ?? 0;
    if (count >= 3) continue;
    counts.set(card.id, count + 1);
    deck.push(card.id);
  }
  return {
    id: `run-${Date.now().toString(36)}-${Math.floor(rng() * 1e6)}`,
    classId: canonical,
    stageIndex: 0,
    deckCardIds: deck,
    modifiers: [],
    status: 'active',
    startedAt: Date.now(),
  };
}

/** Advance the run one stage; marks won at the final stage. */
export function advanceRoguelikeStage(run: RoguelikeRun): RoguelikeRun {
  if (run.status !== 'active') return run;
  const stageIndex = run.stageIndex + 1;
  if (stageIndex >= ROGUELIKE_STAGES) {
    return { ...run, stageIndex, status: 'won' };
  }
  return { ...run, stageIndex };
}

/** Mark the run lost (player defeated). */
export function loseRoguelikeRun(run: RoguelikeRun): RoguelikeRun {
  return run.status === 'active' ? { ...run, status: 'lost' } : run;
}
