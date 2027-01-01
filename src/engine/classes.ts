import { KNOWN_CLASSES, canonicalClassId } from './cardParser.js';
import type { Card } from './types.js';

/**
 * Playable classes for deck creation. Real classes are discovered from the
 * card pool (cards carrying "Class:" text prefixes); placeholder classes
 * pad the roster to MIN_CLASS_COUNT so the picker always offers a choice.
 */
export type ClassOrientation = 'magic' | 'attack' | 'ranged';

export interface ClassDefinition {
  /** Stable lowercase id stored on saved decks. */
  id: string;
  /** Display name. */
  name: string;
  /** One-line flavor for the picker. */
  description: string;
  /** Damage-school pairing: magic, attack, or ranged. */
  orientation: ClassOrientation;
  /** True for filler classes with no class-specific cards yet. */
  placeholder: boolean;
}

export const MIN_CLASS_COUNT = 6;

/** Flavor + orientation for the classes that actually have cards. */
const REAL_CLASS_INFO: Record<
  string,
  { name: string; description: string; orientation: ClassOrientation }
> = {
  assassin: {
    name: 'Assassin',
    description: 'Strikes from the shadows — burst damage and opportunistic plays.',
    orientation: 'attack',
  },
  warrior: {
    name: 'Warrior',
    description: 'Frontline fury — heavy blows and unyielding force.',
    orientation: 'attack',
  },
  trickster: {
    name: 'Trickster',
    description: 'Cunning dealer of tricks and traps — slippery and sneaky.',
    orientation: 'magic',
  },
  sentinel: {
    name: 'Sentinel',
    description: 'An unbreakable line — shields, prevention, and endurance.',
    orientation: 'magic',
  },
  pyrelord: {
    name: 'Pyrelord',
    description: 'Master of flame and cinders — burning aggression.',
    orientation: 'ranged',
  },
  ranger: {
    name: 'Ranger',
    description: 'Peerless shot — arrows, traps, and distant kills.',
    orientation: 'ranged',
  },
};

/** Orientation pairing shown in the deck builder picker. */
export const CLASS_ORIENTATION_LABELS: Record<ClassOrientation, string> = {
  magic: 'Magic',
  attack: 'Attack',
  ranged: 'Ranged',
};

/** Placeholder class templates used when fewer than MIN_CLASS_COUNT exist. */
const PLACEHOLDER_TEMPLATES: {
  id: string;
  name: string;
  description: string;
  orientation: ClassOrientation;
}[] = [
  {
    id: 'wanderer',
    name: 'Wanderer',
    description: 'A drifter of the roads — adaptable and self-reliant.',
    orientation: 'attack',
  },
  {
    id: 'warden',
    name: 'Warden',
    description: 'Keeper of the old ways — steady and dependable.',
    orientation: 'ranged',
  },
  {
    id: 'outcast',
    name: 'Outcast',
    description: 'Cast out from every hall — tough and independent.',
    orientation: 'attack',
  },
  {
    id: 'pilgrim',
    name: 'Pilgrim',
    description: 'A seeker on a long road — patient and observant.',
    orientation: 'magic',
  },
  {
    id: 'mercenary',
    name: 'Mercenary',
    description: 'Fights for coin and contract — practical and ruthless.',
    orientation: 'attack',
  },
  {
    id: 'scribe',
    name: 'Scribe',
    description: 'Keeper of knowledge — clever and well-read.',
    orientation: 'magic',
  },
];

const TITLE_CASE: Record<string, string> = {
  assassin: 'Assassin',
  sentinel: 'Sentinel',
  trickster: 'Trickster',
  pyrelord: 'Pyrelord',
  warrior: 'Warrior',
  ranger: 'Ranger',
};

function toTitleCase(id: string): string {
  return TITLE_CASE[id] ?? id[0]!.toUpperCase() + id.slice(1);
}

/**
 * Build the selectable class roster: every class that has at least one card
 * in the pool (real classes), padded with placeholders up to MIN_CLASS_COUNT.
 * Classes are sorted alphabetically by display name.
 */
export function buildClassRoster(pool: readonly Card[]): ClassDefinition[] {
  const present = new Set<string>();
  for (const card of pool) {
    for (const cls of card.classes ?? []) {
      present.add(cls.toLowerCase());
    }
  }

  const roster: ClassDefinition[] = [];
  for (const id of KNOWN_CLASSES) {
    if (!present.has(id)) continue;
    const info = REAL_CLASS_INFO[id];
    roster.push({
      id,
      name: info?.name ?? toTitleCase(id),
      description:
        info?.description ??
        `A warrior of the ${toTitleCase(id)} tradition.`,
      orientation: info?.orientation ?? 'attack',
      placeholder: false,
    });
  }

  // Pad with placeholders until the roster reaches the minimum size.
  for (const template of PLACEHOLDER_TEMPLATES) {
    if (roster.length >= MIN_CLASS_COUNT) break;
    if (present.has(template.id)) continue;
    roster.push({ ...template, placeholder: true });
  }
  // If templates run out (shouldn't happen), synthesize generic fillers.
  for (let i = roster.length; i < MIN_CLASS_COUNT; i++) {
    roster.push({
      id: `placeholder-${i}`,
      name: `Class ${i + 1}`,
      description: 'A yet-undefined calling.',
      orientation: 'attack',
      placeholder: true,
    });
  }

  return roster.sort((a, b) => a.name.localeCompare(b.name));
}

/** All class ids present in the pool (real classes only, no placeholders). */
export function discoverClasses(pool: readonly Card[]): string[] {
  const present = new Set<string>();
  for (const card of pool) {
    for (const cls of card.classes ?? []) {
      present.add(cls.toLowerCase());
    }
  }
  return [...present].sort();
}

/**
 * Deck legality: universal cards (no classes) are legal everywhere; classed
 * cards require the deck's class to be one of theirs.
 */
export function isCardAllowedForClass(card: Card, classId: string): boolean {
  const classes = card.classes ?? [];
  if (classes.length === 0) return true;
  const canonical = canonicalClassId(classId);
  return classes.some((cls) => cls.toLowerCase() === canonical);
}
