import type { AchievementDef, LifetimeStats, MetaState } from './types.js';

/**
 * Achievement definitions. Each tracks a lifetime stat threshold; unlocked
 * ids persist in MetaState.unlockedAchievements.
 */

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first-blood', name: 'First Blood', description: 'Win your first battle.', stat: 'battlesWon', threshold: 1 },
  { id: 'battle-hardened', name: 'Battle-Hardened', description: 'Play 10 battles.', stat: 'battlesPlayed', threshold: 10 },
  { id: 'warmonger', name: 'Warmonger', description: 'Win 50 battles.', stat: 'battlesWon', threshold: 50 },
  { id: 'pack-rat', name: 'Pack Rat', description: 'Reveal 50 cards from packs.', stat: 'cardsOpened', threshold: 50 },
  { id: 'first-craft', name: 'Artisan', description: 'Complete your first craft.', stat: 'craftsCompleted', threshold: 1 },
  { id: 'master-crafter', name: 'Master Crafter', description: 'Complete 25 crafts.', stat: 'craftsCompleted', threshold: 25 },
  { id: 'draftee', name: 'Draftee', description: 'Finish a draft.', stat: 'draftsCompleted', threshold: 1 },
  { id: 'rogue-run', name: 'Delver', description: 'Start a roguelike run.', stat: 'roguelikeRuns', threshold: 1 },
  { id: 'deep-delver', name: 'Deep Delver', description: 'Reach stage 10 in a roguelike run.', stat: 'roguelikeBestStage', threshold: 10 },
  { id: 'first-win', name: 'Contender', description: 'Win an arena match.', stat: 'pvpWins', threshold: 1 },
  { id: 'arena-veteran', name: 'Arena Veteran', description: 'Win 25 arena matches.', stat: 'pvpWins', threshold: 25 },
  { id: 'pathfinder', name: 'Pathfinder', description: 'Clear 5 campaign nodes.', stat: 'campaignNodesCleared', threshold: 5 },
  { id: 'conqueror', name: 'Conqueror', description: 'Clear a full campaign map.', stat: 'campaignMapsCleared', threshold: 1 },
  { id: 'collector', name: 'Collector', description: 'Own 100 distinct cards.', stat: 'cardsCollected', threshold: 100 },
  { id: 'completionist', name: 'Completionist', description: 'Unlock every achievement.', stat: 'battlesWon', threshold: Number.MAX_SAFE_INTEGER },
];

/** Stats that count toward each achievement, for progress display. */
export function achievementProgress(
  def: AchievementDef,
  stats: LifetimeStats,
): { current: number; threshold: number; unlocked: boolean } {
  const current = stats[def.stat];
  return {
    current,
    threshold: def.threshold === Number.MAX_SAFE_INTEGER ? -1 : def.threshold,
    unlocked: current >= def.threshold,
  };
}

/**
 * Given a meta state, return ids of achievements that should now be
 * unlocked (stat >= threshold and not already unlocked).
 */
export function newlyUnlockedAchievements(state: MetaState): string[] {
  const unlocked = new Set(state.unlockedAchievements);
  const out: string[] = [];
  for (const def of ACHIEVEMENTS) {
    if (unlocked.has(def.id)) continue;
    // 'completionist' is special-cased: unlocks when all others are done.
    if (def.id === 'completionist') {
      const others = ACHIEVEMENTS.filter((a) => a.id !== 'completionist');
      const allDone = others.every((a) =>
        unlocked.has(a.id) || state.lifetimeStats[a.stat] >= a.threshold,
      );
      if (allDone) out.push(def.id);
      continue;
    }
    if (state.lifetimeStats[def.stat] >= def.threshold) out.push(def.id);
  }
  return out;
}

/** Apply newly unlocked achievement ids to the state. */
export function unlockAchievements(state: MetaState): MetaState {
  const fresh = newlyUnlockedAchievements(state);
  if (fresh.length === 0) return state;
  return {
    ...state,
    unlockedAchievements: [...state.unlockedAchievements, ...fresh],
  };
}
