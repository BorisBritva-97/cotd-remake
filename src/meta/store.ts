import { unlockAchievements } from './achievements.js';
import { initialCampaignState } from './campaign.js';
import { grantXp } from './progression.js';
import type { LifetimeStats, MetaState, PlayerProfile } from './types.js';

/**
 * Meta-state persistence: one localStorage document holding profile,
 * campaign progress, collection, achievements, lifetime stats, and lobbies.
 */

const STORAGE_KEY = 'cotd-meta';

export function defaultProfile(): PlayerProfile {
  return { level: 1, xp: 0, gold: 50, createdAt: Date.now() };
}

export function defaultLifetimeStats(): LifetimeStats {
  return {
    battlesWon: 0,
    battlesPlayed: 0,
    cardsOpened: 0,
    craftsCompleted: 0,
    draftsCompleted: 0,
    roguelikeRuns: 0,
    roguelikeBestStage: 0,
    pvpWins: 0,
    pvpMatches: 0,
    campaignNodesCleared: 0,
    campaignMapsCleared: 0,
    cardsCollected: 0,
  };
}

export function defaultMetaState(): MetaState {
  return {
    profile: defaultProfile(),
    campaign: initialCampaignState(),
    collection: {},
    unlockedAchievements: [],
    lifetimeStats: defaultLifetimeStats(),
    lobbies: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Deep-merge persisted state over defaults so new fields appear on load. */
export function loadMetaState(): MetaState {
  const fallback = defaultMetaState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return fallback;
    const profile = isRecord(parsed['profile']) ? parsed['profile'] : {};
    const stats = isRecord(parsed['lifetimeStats']) ? parsed['lifetimeStats'] : {};
    return {
      profile: {
        ...fallback.profile,
        ...(profile as Partial<PlayerProfile>),
        level: typeof profile['level'] === 'number' ? profile['level'] : 1,
      },
      campaign: {
        ...fallback.campaign,
        ...(isRecord(parsed['campaign']) ? parsed['campaign'] : {}),
      } as MetaState['campaign'],
      collection: isRecord(parsed['collection'])
        ? (parsed['collection'] as MetaState['collection'])
        : {},
      unlockedAchievements: Array.isArray(parsed['unlockedAchievements'])
        ? parsed['unlockedAchievements'].filter((x): x is string => typeof x === 'string')
        : [],
      lifetimeStats: { ...fallback.lifetimeStats, ...(stats as Partial<LifetimeStats>) },
      lobbies: Array.isArray(parsed['lobbies']) ? (parsed['lobbies'] as MetaState['lobbies']) : [],
    };
  } catch {
    return fallback;
  }
}

export function persistMetaState(state: MetaState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage may be unavailable; persistence is best-effort.
  }
}

/** Award XP + gold, then re-check achievements. Returns updated state. */
export function awardProgress(
  state: MetaState,
  xp: number,
  gold: number,
): MetaState {
  const { profile } = grantXp(state.profile, xp);
  const next: MetaState = {
    ...state,
    profile: { ...profile, gold: profile.gold + Math.max(0, Math.floor(gold)) },
  };
  return unlockAchievements(next);
}

/** Bump lifetime stats by key amounts and re-check achievements. */
export function recordStats(
  state: MetaState,
  deltas: Partial<LifetimeStats>,
): MetaState {
  const lifetimeStats = { ...state.lifetimeStats };
  for (const [key, value] of Object.entries(deltas) as [keyof LifetimeStats, number][]) {
    lifetimeStats[key] += Math.floor(value);
  }
  return unlockAchievements({ ...state, lifetimeStats });
}

/** Convenience: load -> mutate -> persist in one call. */
export function updateMetaState(
  updater: (state: MetaState) => MetaState,
): MetaState {
  const next = updater(loadMetaState());
  persistMetaState(next);
  return next;
}
