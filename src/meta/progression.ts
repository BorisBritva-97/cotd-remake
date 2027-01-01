import type { DeckCaps, PlayerProfile } from './types.js';

/**
 * Account progression: XP levels unlock bigger decks and higher per-type
 * caps. Level 1 mirrors the original fixed limits so existing players keep
 * the same constraints until they earn levels.
 */

export const MAX_LEVEL = 20;

/** XP required to go from `level` to `level + 1`. */
export function xpForNextLevel(level: number): number {
  return 100 + (level - 1) * 75;
}

/** Total XP needed to *reach* `level` (level 1 = 0). */
export function xpForLevel(level: number): number {
  let total = 0;
  for (let current = 1; current < level; current += 1) {
    total += xpForNextLevel(current);
  }
  return total;
}

/** Apply XP gain; returns the updated profile plus levels gained. */
export function grantXp(
  profile: PlayerProfile,
  amount: number,
): { profile: PlayerProfile; levelsGained: number } {
  let { level, xp } = profile;
  xp += Math.max(0, Math.floor(amount));
  let levelsGained = 0;
  while (level < MAX_LEVEL && xp >= xpForNextLevel(level)) {
    xp -= xpForNextLevel(level);
    level += 1;
    levelsGained += 1;
  }
  if (level >= MAX_LEVEL) xp = 0;
  return { profile: { ...profile, level, xp }, levelsGained };
}

/**
 * Deck caps by level. Growth is deliberately front-loaded for deck size and
 * slow for restricted card types so levels keep mattering.
 */
export function capsForLevel(level: number): DeckCaps {
  const l = Math.max(1, Math.min(MAX_LEVEL, level));
  return {
    // 30 -> 60 over 10 levels, then holds.
    maxDeckSize: Math.min(60, 30 + 5 * Math.min(l - 1, 6) + (l > 7 ? (l - 7) * 2 : 0)),
    // Talismans: 1 -> 4.
    maxTalismans: Math.min(4, 1 + Math.floor((l - 1) / 3)),
    // Companions: 1 -> 3.
    maxCompanions: Math.min(3, 1 + Math.floor((l - 1) / 4)),
    // Potions: 4 -> 10.
    maxPotions: Math.min(10, 4 + Math.floor((l - 1) / 2)),
    // Legendary/Mythic: 0 -> 6.
    maxLegendary: Math.min(6, Math.floor((l - 1) / 2)),
  };
}

/** XP progress within the current level, 0..1. */
export function levelProgress(profile: PlayerProfile): number {
  if (profile.level >= MAX_LEVEL) return 1;
  const needed = xpForNextLevel(profile.level);
  return needed <= 0 ? 1 : profile.xp / needed;
}
