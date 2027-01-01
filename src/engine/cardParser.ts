import rawCardData from '../data/clash_cards_clean.json';
import rawCardDump from '../data/clash_cards_new.json';
import cardArtMap from '../data/card_art.json';
import tempCardArtMap from '../data/temp_card_art.json';

import type {
  Card,
  CardEffect,
  CardElement,
  CardFilter,
  CardRarity,
  CardType,
  CombatFlag,
  CountScale,
  CountZone,
  EffectCondition,
  EffectTarget,
  EffectTrigger,
  StatName,
  TributeCost,
} from './types.js';

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function firstPresent(record: UnknownRecord, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      return record[key];
    }
  }
  return undefined;
}

function parseNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.round(value);
  }

  if (typeof value === 'string') {
    const match = value.match(/[-+]?\d+(?:\.\d+)?/);
    if (match?.[0] !== undefined) {
      const parsed = Number(match[0]);
      return Number.isFinite(parsed) ? Math.round(parsed) : undefined;
    }
  }

  return undefined;
}

function parseNonNegativeInteger(value: unknown, fallback = 0): number {
  const parsed = parseNumber(value);
  return parsed === undefined ? fallback : Math.max(0, parsed);
}

function parseSignedInteger(value: unknown, fallback = 0): number {
  return parseNumber(value) ?? fallback;
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return undefined;
}

function normalizeKey(value: unknown): string {
  return typeof value === 'string'
    ? value.toLowerCase().replace(/[^a-z0-9]/g, '')
    : '';
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeCardType(value: unknown): CardType | undefined {
  switch (normalizeKey(value)) {
    case 'melee':
    case 'closecombat':
      return 'Melee';
    case 'ranged':
    case 'range':
    case 'archery':
      return 'Ranged';
    case 'magic':
    case 'spell':
    case 'spells':
      return 'Magic';
    case 'talisman':
    case 'talismans':
    case 'relic':
    case 'artifact':
    case 'equipment':
      return 'Talisman';
    case 'potion':
    case 'potions':
    case 'brew':
    case 'elixir':
      return 'Potion';
    case 'item':
    case 'items':
    case 'consumable':
      return 'Item';
    case 'reaction':
    case 'reactions':
    case 'counter':
      return 'Reaction';
    case 'companion':
    case 'companions':
    case 'npc':
    case 'npcs':
    case 'familiar':
    case 'pet':
    case 'summon':
    case 'ally':
      return 'Companion';
    default:
      return undefined;
  }
}

function normalizeRarity(value: unknown): CardRarity {
  switch (normalizeKey(value)) {
    case 'common':
      return 'Common';
    case 'uncommon':
      return 'Uncommon';
    case 'rare':
      return 'Rare';
    case 'epic':
      return 'Epic';
    case 'legendary':
    case 'legend':
      return 'Legendary';
    case 'mythic':
    case 'mythical':
      return 'Mythic';
    default:
      return 'Unknown';
  }
}

function normalizeElement(value: unknown): CardElement {
  switch (normalizeKey(value)) {
    case 'fire':
    case 'flame':
      return 'Fire';
    case 'water':
      return 'Water';
    case 'earth':
    case 'nature':
      return 'Earth';
    case 'air':
      return 'Air';
    case 'lightning':
    case 'electric':
    case 'electricity':
      return 'Lightning';
    case 'ice':
    case 'frost':
      return 'Ice';
    case 'light':
    case 'holy':
      return 'Light';
    case 'dark':
    case 'shadow':
      return 'Dark';
    case 'physical':
    case 'bludgeoning':
    case 'piercing':
    case 'slashing':
      return 'Physical';
    case 'neutral':
    case 'none':
    case 'normal':
      return 'Neutral';
    default:
      return 'Unknown';
  }
}

function normalizeTrigger(value: unknown): EffectTrigger | undefined {
  switch (normalizeKey(value)) {
    case 'onplay':
    case 'play':
    case 'immediate':
      return 'onPlay';
    case 'passive':
    case 'always':
    case 'equipped':
      return 'passive';
    case 'onattack':
    case 'attack':
    case 'attacking':
      return 'onAttack';
    case 'ondefense':
    case 'ondefence':
    case 'defense':
    case 'defence':
    case 'defending':
      return 'onDefense';
    case 'ondamage':
    case 'damage':
      return 'onDamage';
    case 'ondeplete':
    case 'ondepletion':
    case 'whendepleted':
    case 'whendepletes':
    case 'deplete':
    case 'depletion':
      return 'onDeplete';
    case 'ondiscard':
    case 'whendiscarded':
    case 'whendiscard':
    case 'discard':
      return 'onDiscard';
    case 'onbanish':
    case 'banished':
    case 'whenbanished':
    case 'banish':
      return 'onBanish';
    case 'onattacksuccess':
    case 'attacksuccess':
    case 'successfulattack':
      return 'onAttackSuccess';
    case 'ondefensesuccess':
    case 'ondefencesuccess':
    case 'defensesuccess':
    case 'defencesuccess':
    case 'successfuldefense':
    case 'successfuldefence':
      return 'onDefenseSuccess';
    case 'onresolve':
    case 'resolve':
      return 'onResolve';
    default:
      return undefined;
  }
}

function inferCardType(record: UnknownRecord, attack: number): CardType {
  const name = normalizeKey(firstPresent(record, ['name', 'title', 'cardName']));
  if (name.includes('talisman') || name.includes('charm') || name.includes('amulet')) {
    return 'Talisman';
  }
  return attack > 0 ? 'Melee' : 'Item';
}

function triggerFromText(text: string): EffectTrigger | undefined {
  const normalized = text.toLowerCase();
  if (normalized.includes('passive')) return 'passive';
  if (
    normalized.includes('when attacking') ||
    normalized.includes('on attack') ||
    normalized.includes('while attacking')
  ) {
    return 'onAttack';
  }
  if (
    normalized.includes('when defending') ||
    normalized.includes('on defense') ||
    normalized.includes('on defence') ||
    normalized.includes('while defending')
  ) {
    return 'onDefense';
  }
  if (normalized.includes('on play') || normalized.includes('when played')) {
    return 'onPlay';
  }
  if (normalized.includes('on resolve') || normalized.includes('after resolving')) {
    return 'onResolve';
  }
  return undefined;
}

/** Mechanics the engine cannot represent — segments containing these
 *  fall back to a `custom` effect instead of being mis-parsed. */
const UNIMPLEMENTED_PATTERN =
  /\b(?:steal|stolen|transform|exchange|gain control|stagger|skips? (?:his|her|their|your|the) turn|untargetable|evade|evades|dodge|redirect|misses|look at|look through|top of|bottom of|reveal|reveals|search|searches|choose|party|member of your party)\b/i;

/** Class/call prefixes — parsed into cardHasTag conditions, not bails. */
const CLASS_PREFIX_PATTERN =
  /^(assassin|druid|pyrelord|priest|knight|wizard|warrior|hunter|monk|rogue|shaman|paladin|necromancer|warlock|bard|beastmaster|demonologist|sentinel|trickster|ranger)\s*:/i;

/**
 * Canonical class names (lowercase ids) cards can belong to. Class
 * membership comes from "Class:" text prefixes and class words in names.
 */
export const KNOWN_CLASSES = [
  // Attack pair
  'assassin',
  'warrior',
  // Magic pair
  'trickster',
  'sentinel',
  // Ranged pair
  'pyrelord',
  'ranger',
] as const;

const CLASS_NAME_SET = new Set<string>(KNOWN_CLASSES);

/**
 * Legacy class names mapped to their canonical id: card text and names still
 * say "Druid"/"Hunter", but the playable classes are Trickster/Ranger.
 */
export const CLASS_ALIASES: Record<string, string> = {
  druid: 'trickster',
  hunter: 'ranger',
};

/** Resolve a class word to its canonical roster id (lowercase). */
export function canonicalClassId(id: string): string {
  const lower = id.toLowerCase();
  return CLASS_ALIASES[lower] ?? lower;
}

/** Replace legacy "NPC" card-type references with "Companion". */
function normalizeNpcText(text: string): string {
  return text.replace(/\bNPCs\b/gi, 'Companions').replace(/\bNPC\b/gi, 'Companion');
}

/**
 * Classification vocabulary used for card tags and "for each"/"next card"
 * queries. Class words double as class-conditional prefixes.
 */
const TAG_WORDS = new Set([
  // classes
  'assassin', 'sentinel', 'druid', 'pyrelord', 'priest', 'knight', 'wizard',
  'warrior', 'hunter', 'monk', 'rogue', 'shaman', 'paladin', 'necromancer',
  'warlock', 'bard', 'beastmaster', 'demonologist',
  // races / species
  'human', 'humans', 'kobold', 'kobolds', 'construct', 'constructs',
  'undead', 'dragon', 'dragons', 'goblin', 'goblins', 'elf', 'elves',
  'dwarf', 'dwarves', 'orc', 'orcs', 'beast', 'beasts', 'fairy', 'fairies',
  'angel', 'angels', 'demon', 'demons', 'vampire', 'vampires', 'werewolf',
  'slime', 'slimes', 'golem', 'golems', 'zombie', 'zombies', 'skeleton',
  'skeletons', 'merfolk', 'naga', 'nagas', 'harpy', 'harpies', 'minotaur',
  'minotaurs', 'satyr', 'satyrs', 'centaur', 'centaurs', 'gargoyle',
  'gargoyles', 'elemental', 'elementals', 'spirit', 'spirits', 'wraith',
  'wraiths', 'lich', 'lichs', 'liches', 'giant', 'giants', 'troll',
  'trolls', 'ogre', 'ogres', 'imp', 'imps', 'fiend', 'fiends',
  'hellhound', 'hellhounds', 'wyvern', 'wyverns', 'basilisk', 'cockatrice',
  'griffin', 'griffins', 'phoenix', 'unicorn', 'pegasus', 'kraken',
  'leviathan', 'behemoth', 'chimera', 'hydra', 'manticore', 'sphinx',
  'djinn', 'genie', 'doppelganger', 'dryad', 'dryads', 'nymph', 'nymphs',
  'sprite', 'sprites', 'pixie', 'pixies', 'gnome', 'gnomes', 'halfling',
  'halflings', 'goliath', 'goliaths', 'tiefling', 'tieflings', 'aasimar',
  'android', 'androids', 'robot', 'robots', 'automaton', 'automatons',
  'sentinel', 'sentinels',
]);

/** Split wiki effect text into independent clauses/sentences. */
function splitEffectSegments(text: string): string[] {
  return text
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .split(/(?<=[.!?])\s+|\n+;?|;|\s+and\s+(?=(?:you|your|yours|they|their|them|he|she|it|each|all|both|the opponent|opponents|each other)\b)/i)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
}

/** True for segments that are pure wiki markup, not game text. */
function isMarkupSegment(segment: string): boolean {
  const trimmed = segment.trim();
  return (
    trimmed.startsWith('==') ||
    trimmed.includes('scope=') ||
    trimmed.includes('thumb|') ||
    trimmed.startsWith('{{') ||
    trimmed.startsWith('User:') ||
    trimmed.startsWith('Info=') ||
    trimmed.includes('File:') ||
    /^\(.*\)$/.test(trimmed) ||
    /^used in crafting/i.test(trimmed)
  );
}

/** Extract a leading "When/If/On …," clause and map it to a trigger. */
function stripLeadingCondition(segment: string): {
  rest: string;
  trigger?: EffectTrigger;
  condition?: EffectCondition;
  bail?: boolean;
} {
  const leadMatch = segment.match(/^(?:when|if|whenever|on)\s+([^,]+),\s*(.+)$/i);
  if (leadMatch !== null) {
    const clause = leadMatch[1]!.toLowerCase();
    const rest = leadMatch[2]!;
    if (/deplet/.test(clause)) return { rest, trigger: 'onDeplete' };
    if (/discard/.test(clause)) return { rest, trigger: 'onDiscard' };
    if (/banish/.test(clause)) return { rest, trigger: 'onBanish' };
    if (/defend|defence|defense|block/.test(clause)) return { rest, trigger: 'onDefense' };
    if (/attack/.test(clause)) return { rest, trigger: 'onAttack' };
    if (/damage/.test(clause)) return { rest, trigger: 'onDamage' };
    if (/play|played|resolve/.test(clause)) return { rest, trigger: 'onPlay' };
    if (/\bdo\b|\bdoes\b|succeed/.test(clause)) {
      return { rest, condition: { kind: 'prevSucceeded' } };
    }
    // "On <timing>" clauses we don't recognize -> bail to custom.
    if (/^on\s/.test(segment.toLowerCase())) {
      return { rest: segment, bail: true };
    }
    // Unknown when/if clause — cannot represent it faithfully.
    return { rest: segment, bail: true };
  }
  return { rest: segment };
}

/** Strip recognized leading prefixes (timing, survivor, delay, if-you-do). */
function stripSegmentPrefixes(segment: string): {
  rest: string;
  trigger?: EffectTrigger;
  condition?: EffectCondition;
  cost?: TributeCost;
  custom?: boolean;
} {
  let rest = segment.trim();
  let trigger: EffectTrigger | undefined;
  let condition: EffectCondition | undefined;
  let cost: TributeCost | undefined;

  // "If you do," / "if it does," chaining condition.
  const ifDo = rest.match(/^if\s+(?:you|it|they|he|she)\s+do(?:es)?\b[\s:,]*/i);
  if (ifDo !== null) {
    condition = { kind: 'prevSucceeded' };
    rest = rest.slice(ifDo[0].length).trim();
  }

  // "Survivor N:" / "Ranged Survivor N:" threshold conditions.
  const survivor = rest.match(
    /^(?:[a-z]+\s+)?survivor\s*(\d+)\s*:\s*/i,
  );
  if (survivor !== null) {
    condition = { kind: 'survivorAtLeast', count: Math.abs(parseSignedInteger(survivor[1], 1)) };
    rest = rest.slice(survivor[0].length).trim();
  }

  // Timing prefixes: "On Deplete:", "On Play:", "When played," etc.
  const timing = rest.match(
    /^(on|when)\s+(play|attack|defen[cs]e|deplete|depletion|damage|discard|banish|resolve|attack success|defen[cs]e success)\s*[,:]?\s*/i,
  );
  if (timing !== null) {
    trigger = normalizeTrigger(timing[2]);
    rest = rest.slice(timing[0].length).trim();
  }

  // Class prefixes: "Assassin: +2 damage" -> only applies when the player's
  // chosen deck class matches. Prefixes naming a class outside the roster
  // (removed classes) drop the gate entirely so the effect still works.
  const classPrefix = rest.match(CLASS_PREFIX_PATTERN);
  if (classPrefix !== null) {
    const className = canonicalClassId(classPrefix[1]!);
    if (CLASS_NAME_SET.has(className)) {
      condition = condition ?? { kind: 'playerClassIs', className };
    }
    rest = rest.slice(classPrefix[0].length).trim();
  }

  // Tribute/sacrifice costs: "Tribute: heal 3" / "Sacrifice a Melee: ...".
  const tribute = rest.match(/^(sacrifice|tribute)\s*([^:]{0,60}?):\s*/i);
  if (tribute !== null) {
    cost = parseTributeCost(tribute[1]!, tribute[2] ?? '');
    rest = rest.slice(tribute[0].length).trim();
  }

  // "Delay:" — the card-level delay stat approximates this timing.
  const delay = rest.match(/^delay\s*:\s*/i);
  if (delay !== null) {
    rest = rest.slice(delay[0].length).trim();
  }

  // "When/If <clause>," leading conditions.
  const leading = stripLeadingCondition(rest);
  if (leading.trigger !== undefined || leading.condition !== undefined) {
    trigger = trigger ?? leading.trigger;
    condition = condition ?? leading.condition;
    rest = leading.rest.trim();
  } else if (leading.bail === true) {
    return { rest: segment, custom: true };
  }

  // Class/call prefixes we cannot represent -> custom.
  if (CLASS_PREFIX_PATTERN.test(rest)) {
    return { rest: segment, custom: true };
  }

  return {
    rest,
    ...(trigger === undefined ? {} : { trigger }),
    ...(condition === undefined ? {} : { condition }),
    ...(cost === undefined ? {} : { cost }),
  };
}

const TYPE_WORDS: Record<string, CardType> = {
  potion: 'Potion',
  potions: 'Potion',
  talisman: 'Talisman',
  talismans: 'Talisman',
  melee: 'Melee',
  ranged: 'Ranged',
  magic: 'Magic',
  magical: 'Magic',
  item: 'Item',
  items: 'Item',
  reaction: 'Reaction',
  reactions: 'Reaction',
  companion: 'Companion',
  companions: 'Companion',
  familiar: 'Companion',
  familiars: 'Companion',
};

const ELEMENT_WORDS: Record<string, CardElement> = {
  fire: 'Fire',
  flame: 'Fire',
  water: 'Water',
  earth: 'Earth',
  nature: 'Earth',
  air: 'Air',
  lightning: 'Lightning',
  electric: 'Lightning',
  electricity: 'Lightning',
  ice: 'Ice',
  frost: 'Ice',
  light: 'Light',
  holy: 'Light',
  dark: 'Dark',
  shadow: 'Dark',
  physical: 'Physical',
  neutral: 'Neutral',
};

const STRIP_VERB = /\b(?:deplete|depletes|depletion|banish|banishes|displace|displaces|discard|discards|destroy|destroys|mill|mills)\b/i;

/** Words that mean "any attack card" (Melee/Ranged/Magic). */
const ATTACK_TYPE_WORDS = new Set([
  'attack', 'attacks', 'threat', 'threats',
]);
/** "Weapon" attacks are Ranged or Magic, never Melee. */
const WEAPON_TYPE_WORDS = new Set(['weapon', 'weapons']);

/** "copy of X" / "named X" / "card named X" extraction. */
const NAME_PHRASE = /(?:copy of|named|called|titled)\s+([a-z0-9' -]+?)(?=[,.;:)]|\s+(?:in|from|with|that|which|and|or|for|to|is|are|has|have)\b|$)/gi;

/**
 * Build a CardFilter from free text: card types, elements, tags (class/race
 * words), explicit card names, and the blank-card flag.
 */
function buildCardFilter(text: string): CardFilter | undefined {
  const filter: CardFilter = {};
  const lower = text.toLowerCase();
  if (/\bblank(?:ed|s)?\s+cards?\b|\bcards?\s+that\s+are\s+blank/i.test(lower)) {
    filter.blankedOnly = true;
  }
  if (/\beach\s+(?:card\s+)?type\b|\bone of each\b|\b1 of each\b|\beach type\b/i.test(lower)) {
    filter.eachType = true;
  }
  const types = new Set<CardType>();
  const elements = new Set<CardElement>();
  const tags = new Set<string>();
  const names = new Set<string>();
  // "Magic Counters"/"Damage Counters" are resources, not card types.
  const scanText = text.replace(/\b\w+\s+counters?\b/gi, ' counters ');
  const words = [...scanText.matchAll(/\b([a-z]+)s?\b/gi)].map((m) => m[1]!.toLowerCase());
  for (const word of words) {
    const type = TYPE_WORDS[word];
    if (type !== undefined) types.add(type);
    const element = ELEMENT_WORDS[word];
    if (element !== undefined) elements.add(element);
    if (TAG_WORDS.has(word)) tags.add(word[0]!.toUpperCase() + word.slice(1));
  }
  for (const nameMatch of scanText.matchAll(NAME_PHRASE)) {
    const name = nameMatch[1]!.trim();
    if (name.length > 1) names.add(name);
  }
  // Attack-type expansion happens AFTER named types are known:
  // "Magic attack" -> Magic only; "a Dark attack" -> all attack types + Dark;
  // "Weapon attack" -> Ranged/Magic; bare "attack/threat" -> all three.
  const hasAttackWord = words.some((w) => ATTACK_TYPE_WORDS.has(w));
  const hasWeaponWord = words.some((w) => WEAPON_TYPE_WORDS.has(w));
  if (hasWeaponWord) {
    types.add('Ranged');
    types.add('Magic');
  }
  if (hasAttackWord && types.size === 0) {
    types.add('Melee');
    types.add('Ranged');
    types.add('Magic');
  }
  if (types.size > 0) filter.types = [...types];
  if (elements.size > 0) filter.elements = [...elements];
  if (tags.size > 0) filter.tags = [...tags];
  if (names.size > 0) filter.names = [...names];
  return Object.keys(filter).length > 0 ? filter : undefined;
}

/** Extract a card-type/element filter from strip/discard segments. */
function extractFilter(segment: string): CardFilter | undefined {
  if (!STRIP_VERB.test(segment)) return undefined;
  const filter = buildCardFilter(segment);
  // "Deplete a Magic attack, a Weapon attack, a Talisman, and a Companion"
  // lists multiple targets -> one of each. Requires an explicit "and" so
  // "Deplete a Potion and draw 1" doesn't over-trigger (harmless anyway).
  if (
    filter !== undefined &&
    filter.eachType !== true &&
    /,/.test(segment) &&
    /\band\b/i.test(segment)
  ) {
    filter.eachType = true;
  }
  return filter;
}

/** Extract an explicit percentage chance ("50% chance") from a segment. */
function extractChance(segment: string): number | undefined {
  const percent = segment.match(/(\d+(?:\.\d+)?)\s*%\s*chance/i);
  if (percent !== null) {
    return Math.min(1, Math.max(0, parseNumber(percent[1])! / 100));
  }
  if (/\bmay\s+(?:have|gain|deal|draw|heal|deplete|banish|discard|put|shuffle|play|attack|be)\b/i.test(segment)) {
    return 0.5;
  }
  return undefined;
}

/** Best-effort target detection from effect text. */
function extractTextTarget(segment: string): EffectTarget | undefined {
  const lower = segment.toLowerCase();
  if (/\b(?:everyone|everybody|both sides|all players|all fighters)\b/.test(lower)) {
    return 'everyone';
  }
  if (/\b(?:allies|your side|your party|each hero)\b/.test(lower)) {
    return 'allies';
  }
  if (/\b(?:opponent|opponent's|enemy|enemies|foe|foes|them|they|their)\b/.test(lower)) {
    return 'opponent';
  }
  return undefined;
}

/** Detect combat-flag language and return the flags a segment grants. */
function extractCombatFlags(segment: string): { flag: CombatFlag; uses?: number; duration?: number }[] {
  const flags: { flag: CombatFlag; uses?: number; duration?: number }[] = [];
  const lower = segment.toLowerCase();
  const isCritical = /\bcritical\b|\bcrit\b/.test(lower);
  const isUnpreventable = /unpreventable|cannot be prevented|can'?t be prevented/.test(lower);
  if (!isCritical && !isUnpreventable) return flags;

  // "Your next attack/card is unpreventable" -> single-use flag.
  const nextUses = segment.match(/\bnext\s+(\d+)\s+(?:attacks?|cards?|threats?|plays?|spells?)/i);
  const nextDuration = segment.match(/\bfor\s+the\s+next\s+(\d+)\s+turns?\b/i);
  const uses = nextUses !== null ? Math.abs(parseSignedInteger(nextUses[1], 1)) : undefined;
  const duration = nextDuration !== null ? Math.abs(parseSignedInteger(nextDuration[1], 1)) : undefined;
  const singleUse = /\bnext\b/i.test(lower) && uses === undefined && duration === undefined;

  for (const flag of [isCritical ? ('critical' as const) : null, isUnpreventable ? ('unpreventable' as const) : null]) {
    if (flag === null) continue;
    flags.push({
      flag,
      ...(singleUse ? { uses: 1 } : {}),
      ...(uses !== undefined ? { uses } : {}),
      ...(duration !== undefined ? { duration } : {}),
    });
  }
  return flags;
}

/** Strip markup/wiki noise characters from a segment. */
function cleanSegmentText(segment: string): string {
  return segment
    .replace(/==+/g, '')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Map a condition phrase ("your opponent has 3 or more Magic attacks in
 * their depletion pile") to an EffectCondition. Returns undefined for
 * phrases we cannot represent.
 */
function parseFlagCondition(text: string): EffectCondition | undefined {
  const lower = text.toLowerCase();
  const opponentPile = lower.match(
    /(\d+)\+?\s*or more\s+([a-z]+)[^,;]*?\b(?:depletion|discard)\s*pile/,
  );
  if (opponentPile !== null && /\bopponent\b/.test(lower)) {
    const type = TYPE_WORDS[opponentPile[2]!];
    if (type !== undefined) {
      return {
        kind: 'opponentDiscardTypeAtLeast',
        type,
        count: parseInt(opponentPile[1]!, 10),
      };
    }
  }
  const counters = lower.match(/(\d+)\+?\s*or more damage counters/);
  if (counters !== null) {
    return { kind: 'hasDamageCounters', count: parseInt(counters[1]!, 10) };
  }
  const survivor = lower.match(/survivor\s*(\d+)/);
  if (survivor !== null) {
    return { kind: 'survivorAtLeast', count: parseInt(survivor[1]!, 10) };
  }
  return undefined;
}

/**
 * Conditional card-flag declarations:
 * "If your opponent has 3+ Magic attacks in their depletion pile,
 *  Spellcaster Slaughter is a critical strike." -> intrinsic combatFlag
 * effect whose condition is re-checked every clash.
 */
function parseConditionalFlag(segment: string): CardEffect | null {
  const match = segment.match(
    /^if\s+(.+?),\s*.+?\bis\s+(?:a\s+|an\s+)?(critical strike|unpreventable)\b/i,
  );
  if (match === null) return null;
  const condition = parseFlagCondition(match[1]!);
  if (condition === undefined) return null;
  return {
    kind: 'combatFlag',
    flag: match[2]!.toLowerCase().startsWith('crit') ? 'critical' : 'unpreventable',
    target: 'self',
    condition,
  };
}

/**
 * "Next card" flag windows:
 * "On deplete, if the next card you play is a Kobold, it is a critical
 * strike." -> combatFlag with nameMatch. The nameMatch buff only applies
 * while the active card's name contains the text and expires when the
 * next card is played.
 */
function parseNextCardFlag(
  segment: string,
): { flag: CombatFlag; nameMatch: string } | null {
  const match = segment.match(
    /\bif\s+the\s+next\s+card\s+you\s+play\s+is\s+(?:a\s+|an\s+)?([a-z0-9' -]+?)\s*,\s*[^,]+?\b(critical strike|unpreventable)\b/i,
  );
  if (match === null) return null;
  return {
    flag: match[2]!.toLowerCase().startsWith('crit') ? 'critical' : 'unpreventable',
    nameMatch: match[1]!.trim(),
  };
}

/** Parse a tribute/sacrifice target phrase into a TributeCost. */
function parseTributeCost(keyword: string, phrase: string): TributeCost {
  const zone: 'hand' | 'drawPile' =
    keyword.toLowerCase().startsWith('sacri') ? 'drawPile' : 'hand';
  const filter = buildCardFilter(phrase) ?? {};
  const countMatch = phrase.match(/(\d+)\s+/);
  const count = countMatch !== null ? parseInt(countMatch[1]!, 10) : 1;
  return { zone, count: Math.max(1, count), filter };
}

/** Zone words used in "for each X in your hand/deck/..." clauses. */
const SCALE_ZONE_WORDS: Record<string, CountZone> = {
  hand: 'hand',
  'draw pile': 'drawPile',
  deck: 'drawPile',
  'depletion pile': 'discardPile',
  'discard pile': 'discardPile',
  'banish pile': 'banishedPile',
  'banished pile': 'banishedPile',
};

/**
 * Extract a "for each/per X" counting clause from a segment. Returns the
 * CountScale plus the clause text to strip from the mechanic text.
 */
function extractScale(segment: string): { scale: CountScale; clause: string } | undefined {
  const match = segment.match(
    /\b(?:for\s+each|per)\s+(.+?)(?=\s*(?:[.,;]|$|\band\b|\bthen\b|\bthat\b|\bwhich\b|\bto\b\s+(?:heal|draw|deal|gain|add|deplete|banish|discard|blank|give|receive)))/i,
  );
  if (match === null) return undefined;
  const clause = match[0];
  const body = match[1]!;
  const lower = body.toLowerCase();

  const scale: CountScale = { per: 0 };

  // Counter-based counting: "for each Magic Counter you have/expended".
  const counterMatch = lower.match(/([a-z]+)\s+counters?/);
  if (counterMatch !== null && /counter/.test(lower)) {
    const word = counterMatch[1]!;
    scale.counterType = word === 'damage' ? 'Damage' : word[0]!.toUpperCase() + word.slice(1);
    if (/expended|spent|used|in this way/.test(lower)) scale.expended = true;
    return { scale, clause };
  }

  // "depleted/discarded/banished in this way" — count cards removed by the
  // same card's earlier strip effects in this resolution pass.
  if (/\b(?:depleted|discarded|banished|displaced|stripped|removed)\b.*\b(?:this way|in this way|that way)\b/.test(lower)) {
    scale.strippedThisPass = true;
    return { scale, clause };
  }
  if (/\bin this way\b|\bthat way\b/.test(lower)) {
    scale.strippedThisPass = true;
    return { scale, clause };
  }

  // Zone: "in your hand", "in their depletion pile", "in the deck".
  const zoneMatch = lower.match(/\b(?:in|from)\s+(?:your|yours|their|the|his|her)\s+(?:opponent'?s?\s+|enemy\s+|foe\s+)?([a-z' ]+?)\s*$/);
  let restBody = body;
  if (zoneMatch !== null) {
    const zonePhrase = zoneMatch[1]!.trim();
    const zoneKey = SCALE_ZONE_WORDS[zonePhrase];
    if (zoneKey !== undefined) {
      scale.zone = zoneKey;
      if (/opponent|enemy|foe|their/.test(zoneMatch[0])) scale.opponent = true;
      restBody = body.slice(0, zoneMatch.index).trim();
    }
  }

  // Card filter: types/elements/tags/names/blank within the counted phrase.
  const filter = buildCardFilter(restBody);
  if (filter !== undefined) scale.filter = filter;
  else if (restBody.length > 0) {
    // Bare noun ("each card", "each attack") counts everything matching the
    // implied type words already captured; nothing else to extract.
  }

  if (scale.zone === undefined && scale.filter === undefined && scale.counterType === undefined) {
    return undefined;
  }
  return { scale, clause };
}

/** Extract a "for the next N turns" / "rest of battle" duration phrase. */
function extractDuration(text: string): number | undefined {
  const restBattle = /rest of (?:the\s+)?(?:battle|game|combat)/i.test(text);
  if (restBattle) return 99;
  const nextTurns = text.match(/(?:for\s+)?the next (\d+) turns?/i);
  if (nextTurns !== null) return Math.abs(parseSignedInteger(nextTurns[1], 1));
  const forTurns = text.match(/for (\d+) turns?/i);
  if (forTurns !== null) return Math.abs(parseSignedInteger(forTurns[1], 1));
  if (/this turn|until end of turn/i.test(text)) return 1;
  return undefined;
}

/**
 * Negation segments:
 *  - "The next attack/card/NPC played against you is negated."
 *  - "Dark attacks have a 15% chance to be negated."
 *  - "Negate the next threat played against you."
 */
function parseNegateSegment(segment: string): CardEffect | null {
  const lower = segment.toLowerCase();
  // Self-negate: "X have a N% chance to be negated".
  const selfChance = lower.match(/have\s+(?:a\s+)?(\d+(?:\.\d+)?)\s*%\s*chance\s+to\s+be\s+negated/);
  if (selfChance !== null) {
    return {
      kind: 'negateSelf',
      chance: Math.min(1, Math.max(0, parseFloat(selfChance[1]!) / 100)),
    };
  }
  if (/\bchance\s+to\s+be\s+negated\b/.test(lower) && /\bmay\b|\bmight\b/.test(lower)) {
    return { kind: 'negateSelf', chance: 0.5 };
  }
  // Next-card window.
  const nextMatch = lower.match(
    /(?:the\s+)?next\s+([a-z0-9' -]*?)\s*(?:played\s+)?against\s+you\s+is\s+negated|negate\s+(?:the\s+)?next\s+([a-z0-9' -]*?)\s*(?:played\s+)?against\s+you/,
  );
  if (nextMatch !== null) {
    const phrase = (nextMatch[1] ?? nextMatch[2] ?? '').trim();
    const filter = phrase.length > 0 ? buildCardFilter(phrase) : undefined;
    const banish = /banish/.test(lower);
    const duration = extractDuration(segment);
    return {
      kind: 'negateNext',
      uses: 1,
      ...(duration !== undefined ? { duration } : {}),
      ...(filter === undefined ? {} : { filter }),
      ...(banish ? { banish: true } : {}),
    };
  }
  return null;
}

/**
 * "Blank N cards" segments -> blankCards effect.
 */
function parseBlankSegment(segment: string): CardEffect | null {
  const lower = segment.toLowerCase();
  if (!/\bblank/.test(lower) || !/card/.test(lower)) return null;
  // "for each blank card" is a counting phrase, not a blanking action.
  if (/for each blank|each blank card|per blank/.test(lower)) return null;
  const amount = parseSignedInteger(segment, 1);
  const opponent = /opponent|enemy|foe|their/.test(lower) && !/your hand/.test(lower);
  return {
    kind: 'blankCards',
    amount: Math.abs(amount),
    target: opponent ? 'opponent' : 'self',
  };
}

/**
 * Parse one effect-text segment into CardEffects. Returns an empty array
 * for segments that are pure flags-on-card declarations (handled by
 * normalizeCard's flag scan) or pure noise.
 */
function parseSegment(segment: string): CardEffect[] {
  if (isMarkupSegment(segment)) return [];

  const cleaned = cleanSegmentText(segment);
  if (cleaned.length === 0) return [];

  const conditionalFlag = parseConditionalFlag(cleaned);
  if (conditionalFlag !== null) return [conditionalFlag];

  const prefixes = stripSegmentPrefixes(cleaned);
  if (prefixes.custom === true || UNIMPLEMENTED_PATTERN.test(prefixes.rest)) {
    return [
      {
        kind: 'custom',
        name: cleaned,
        amount: parseSignedInteger(cleaned, 1),
      },
    ];
  }

  const rest = prefixes.rest;
  // "For each/per X" counting clause — stripped before keyword parsing so
  // its nouns can't leak into filters, then re-attached as `scale`.
  const scaleResult = extractScale(rest);
  const keywordSource =
    scaleResult === undefined ? rest : rest.replace(scaleResult.clause, ' ');
  const chance = extractChance(keywordSource);
  const filter = extractFilter(keywordSource);
  const combatFlags = extractCombatFlags(keywordSource);

  const effects: CardEffect[] = [];
  const textTarget = extractTextTarget(keywordSource);
  const base = {
    ...(prefixes.trigger === undefined ? {} : { trigger: prefixes.trigger }),
    ...(prefixes.condition === undefined ? {} : { condition: prefixes.condition }),
    ...(chance === undefined ? {} : { chance }),
    ...(textTarget === undefined ? {} : { target: textTarget }),
    ...(prefixes.cost === undefined ? {} : { tribute: prefixes.cost }),
  };

  // "If the next card you play is a Kobold, it is a critical strike."
  // Detected on the whole segment because stripLeadingCondition consumes
  // the if-clause before flag extraction runs.
  const nextCardFlag = parseNextCardFlag(cleaned);
  if (nextCardFlag !== null) {
    return [
      {
        kind: 'combatFlag',
        flag: nextCardFlag.flag,
        nameMatch: nextCardFlag.nameMatch,
        ...base,
      },
    ];
  }

  // Negation and blanking are self-contained segment types.
  const negateEffect = parseNegateSegment(cleaned);
  if (negateEffect !== null) {
    return [
      {
        ...negateEffect,
        ...(base.trigger === undefined ? {} : { trigger: base.trigger }),
        ...(base.condition === undefined ? {} : { condition: base.condition }),
        ...(base.chance === undefined ? {} : { chance: base.chance }),
        ...(base.target === undefined ? {} : { target: base.target }),
      },
    ];
  }
  const blankEffect = parseBlankSegment(cleaned);
  if (blankEffect !== null) {
    return [
      {
        ...blankEffect,
        ...(base.trigger === undefined ? {} : { trigger: base.trigger }),
        ...(base.condition === undefined ? {} : { condition: base.condition }),
        ...(base.chance === undefined ? {} : { chance: base.chance }),
        ...(base.target === undefined ? {} : { target: base.target }),
      },
    ];
  }

  // Combat-flag grants ("your next attack is unpreventable").
  for (const grant of combatFlags) {
    // Skip declarative card flags ("X is a critical strike") — those are
    // card-level flags handled by normalizeCard, not timed effects.
    const declarative =
      /\b(?:is|are|becomes?)\s+(?:a\s+|an\s+)?(?:critical strike|unpreventable)\b/i.test(rest) &&
      !/\b(?:your|you|next|each|for)\b/i.test(rest);
    if (!declarative) {
      effects.push({
        kind: 'combatFlag',
        flag: grant.flag,
        ...(grant.duration === undefined ? {} : { duration: grant.duration }),
        ...(grant.uses === undefined ? {} : { uses: grant.uses }),
        ...base,
      });
    }
  }
  // If the segment was ONLY flag language, don't also keyword-parse it.
  // Build mechanicText: flag phrases and pile-zone references ("depletion
  // pile", "draw pile", "banish pile") removed so they can't false-hit
  // verbs like draw/deplete/discard/banish/attack.
  const mechanicText = keywordSource
    .replace(/\d+(?:\.\d+)?\s*%\s*chance(?:\s+to)?/gi, ' ')
    .replace(/critical strikes?|crit|unpreventable|cannot be prevented|can'?t be prevented/gi, ' ')
    .replace(/\byour next[^.,;]*/gi, ' ')
    .replace(/\bfor the next[^.,;]*/gi, ' ')
    .replace(/\bthe next [a-z' -]*?(?:attack|attacks|card|cards|threat|threats|turn|turns|play|plays)\b[^.,;]*/gi, ' ')
    .replace(/\bnext \d+ (?:turns?|attacks?|cards?|threats?|plays?)\b/gi, ' ')
    .replace(/\b(?:draw|depletion|deplete|discard|banish(?:ed)?|banned|hand|deck|graveyard|exile)\s+(?:pile|piles)\b/gi, ' pile ')
    .replace(/\s+/g, ' ')
    .trim();
  const lowerRest = lower0(mechanicText);
  const flagOnly =
    combatFlags.length > 0 &&
    !/\b(?:heal|draw|deplete|banish|discard|attack|defen[cs]e|damage|counter|stat|strength|agility|intelligence|resistance|create|summon|add|for each)\b/i.test(lowerRest);
  if (flagOnly) return effects;

  // Class-gated declarative flags: "Sentinel: Damage dealt by X is
  // unpreventable." -> permanent flag while the class condition holds.
  const selfFlagMatch = keywordSource.match(
    /^(?:damage dealt by\s+[^.]+?|this card|it)\s+is\s+(?:a\s+|an\s+)?(critical strike|unpreventable)\b/i,
  );
  if (selfFlagMatch !== null && prefixes.condition !== undefined) {
    effects.push({
      kind: 'combatFlag',
      flag: selfFlagMatch[1]!.toLowerCase().startsWith('crit') ? 'critical' : 'unpreventable',
      duration: 99,
      ...base,
    });
  }

  const amount = parseSignedInteger(mechanicText, 1);
  const absoluteAmount = Math.abs(amount);
  const trigger = prefixes.trigger ?? triggerFromText(keywordSource);
  // "Remove/lose N X Counters" spends counters — must not also parse as
  // gaining damage counters below.
  const removeMatch = mechanicText.match(
    /(?:remove|lose|discard)\s+(?:up to\s+)?(\d+|a|an)\s+([a-z]+)\s+counters?/i,
  );
  const isCounterRemoval = removeMatch !== null;

  // Leftover "next" clauses ("the next card you play…") are one-shot
  // effects we can't represent; unparsed "for each" phrases likewise.
  const unimplementedClause =
    /\bnext\b/i.test(lowerRest) ||
    (scaleResult === undefined &&
      (/\bfor each\b|\beach \w+ (?:card|attack|type)\b/i.test(lowerRest) &&
        !lowerRest.includes('counter')));
  if (unimplementedClause) {
    return [
      ...effects,
      { kind: 'custom', name: cleaned, amount, ...base },
    ];
  }

  if (
    !isCounterRemoval &&
    lowerRest.includes('damage counter') &&
    (lowerRest.includes('expend') ||
      lowerRest.includes('spend') ||
      lowerRest.includes('consume') ||
      lowerRest.includes('per counter') ||
      lowerRest.includes('each counter') ||
      /for each[^.]*counter/.test(lowerRest))
  ) {
    effects.push({
      kind: 'damagePerCounter',
      amount: absoluteAmount,
      ...withTextMeta(base, trigger, filter, 'damagePerCounter'),
    });
  } else if (!isCounterRemoval && lowerRest.includes('damage counter')) {
    effects.push({
      kind: 'addDamageCounters',
      amount: absoluteAmount,
      ...withTextMeta(base, trigger, filter, 'addDamageCounters'),
    });
  }

  if (lowerRest.includes('heal')) {
    effects.push({
      kind: 'heal',
      amount: absoluteAmount,
      ...withTextMeta(base, trigger, filter, 'heal'),
    });
  }

  if (lowerRest.includes('draw')) {
    effects.push({
      kind: 'drawCards',
      amount: absoluteAmount,
      ...withTextMeta(base, trigger, filter, 'drawCards'),
    });
  }

  if (
    lowerRest.includes('prevent') &&
    (lowerRest.includes('deplet') || lowerRest.includes('discard') || lowerRest.includes('damage'))
  ) {
    effects.push({
      kind: 'preventDepletion',
      amount: absoluteAmount,
      ...withTextMeta(base, trigger, filter, 'preventDepletion'),
    });
  }

  // Attack bonus requires a number adjacent to "attack" — bare "attacks"
  // is usually a card-type noun ("Magic attacks you play").
  if (
    /[+-]?\d+\s*(?:to\s+)?(?:your\s+|the\s+)?attacks?\b|\battacks?\s*(?:damage\s*)?[+-]\s*\d|attack bonus/i.test(
      lowerRest,
    )
  ) {
    effects.push({
      kind: 'attackBonus',
      amount,
      ...withTextMeta(base, trigger, filter, 'attackBonus'),
    });
  }

  if (lowerRest.includes('defense') || lowerRest.includes('defence')) {
    effects.push({
      kind: 'defenseBonus',
      amount,
      ...withTextMeta(base, trigger, filter, 'defenseBonus'),
    });
  }

  // Stat keywords: "+2 Agility for 3 turns" -> timed statBuff.
  const statMatch = mechanicText.match(
    /([+-]?\d+)\s*(?:to\s+)?(?:a\s+|an\s+|your\s+|the\s+)?(strength|might|agility|speed|dexterity|intelligence|intellect|\bint\b|resistance|resist|guard)\b/i,
  );
  if (statMatch !== null) {
    const statWord = statMatch[2]!.toLowerCase();
    const stat: StatName =
      statWord === 'agility' || statWord === 'speed' || statWord === 'dexterity'
        ? 'agility'
        : statWord === 'intelligence' || statWord === 'intellect' || statWord === 'int'
          ? 'intelligence'
          : statWord === 'resistance' || statWord === 'resist' || statWord === 'guard'
            ? 'resistance'
            : 'strength';
    const statAmount = parseSignedInteger(statMatch[1], 0);
    const durationMatch = rest.match(
      /for\s+(?:the\s+)?next\s+(\d+)\s+turns?|for\s+(\d+)\s+turns?|this turn|rest of (?:the )?(?:battle|game)/i,
    );
    const duration =
      durationMatch === null
        ? 1
        : /rest of/i.test(durationMatch[0])
          ? 99
          : Math.abs(parseSignedInteger(durationMatch[1] ?? durationMatch[2], 1));
    effects.push({
      kind: 'statBuff',
      stat,
      amount: statAmount,
      duration,
      ...withTextMeta(base, trigger, filter, 'statBuff'),
    });
  }

  // Scaled "deal N damage" is direct damage -> depletion (bonusDamage is a
  // stat sum that can't see pass-local counts like expended counters).
  const scaledDealDamage =
    scaleResult !== undefined &&
    /damage/.test(lowerRest) &&
    (/\bdeal(?:s|t)?\b/.test(lowerRest) ||
      scaleResult.scale.expended === true ||
      scaleResult.scale.strippedThisPass === true);
  if (
    effects.length === 0 &&
    !scaledDealDamage &&
    (lowerRest.includes('bonus damage') ||
      lowerRest.includes('extra damage') ||
      /[+-]\s*\d+\s+damage/.test(lowerRest) ||
      /\bdeal(?:s|t)?\s+\+?\d+\s+damage/.test(lowerRest))
  ) {
    effects.push({
      kind: 'bonusDamage',
      amount,
      ...withTextMeta(base, trigger, filter, 'bonusDamage'),
    });
  }

  // Shield / absorb: "+N shield", "gain N shield", "gain N Absorb".
  if (
    /\bshield\b|\babsorb\b/i.test(lowerRest) &&
    !lowerRest.includes('prevent') &&
    !lowerRest.includes('depletion')
  ) {
    effects.push({
      kind: 'shield',
      amount: absoluteAmount,
      ...withTextMeta(base, trigger, undefined, 'shield'),
    });
  }

  // Typed counters: "+N Magic Counters", "gain N Shard Counters".
  // "Expend up to N X Counters" spends them (with optional damagePer).
  // "Remove/lose N X Counters" spends typed counters without bonus damage.
  if (removeMatch !== null) {
    const word = removeMatch[2]!.toLowerCase();
    const qty = removeMatch[1]!.toLowerCase();
    effects.push({
      kind: 'expendCounters',
      counterType:
        word === 'damage' ? 'Damage' : word[0]!.toUpperCase() + word.slice(1),
      upTo: qty === 'a' || qty === 'an' ? 1 : parseInt(qty, 10),
      ...withTextMeta(base, trigger, undefined, 'expendCounters'),
    });
  }

  const expendMatch = mechanicText.match(
    /expend\s+(?:up\s+to\s+)?(\d+|all)\s+([a-z]+)\s+counters?/i,
  );
  if (removeMatch === null && expendMatch !== null) {
    const counterWord = expendMatch[2]!.toLowerCase();
    const damagePerMatch = mechanicText.match(
      /deal\s*\+?\d+\s*damage\s*(?:per|for each|each)\s*(?:\w+\s+)?counter/i,
    );
    const perMatch = mechanicText.match(/deal\s*\+?(\d+)\s*damage/i);
    effects.push({
      kind: 'expendCounters',
      counterType:
        counterWord === 'damage'
          ? 'Damage'
          : counterWord[0]!.toUpperCase() + counterWord.slice(1),
      upTo: expendMatch[1]!.toLowerCase() === 'all' ? 99 : parseInt(expendMatch[1]!, 10),
      ...(damagePerMatch !== null && perMatch !== null
        ? { damagePer: parseInt(perMatch[1]!, 10) }
        : {}),
      ...withTextMeta(base, trigger, undefined, 'expendCounters'),
    });
  } else {
    const counterGain = mechanicText.match(
      /(?:gain|gains|gain\s+)?\+?\s*(\d+)\s+([a-z]+)\s+counters?\b/i,
    );
    if (
      counterGain !== null &&
      counterGain[2]!.toLowerCase() !== 'damage' &&
      /counter/.test(lowerRest)
    ) {
      const word = counterGain[2]!.toLowerCase();
      effects.push({
        kind: 'gainCounter',
        counterType: word[0]!.toUpperCase() + word.slice(1),
        amount: parseInt(counterGain[1]!, 10),
        ...withTextMeta(base, trigger, undefined, 'gainCounter'),
      });
    }
  }

  if (scaledDealDamage) {
    effects.push({
      kind: 'depleteOpponent',
      amount: 0,
      ...withTextMeta(base, trigger, filter, 'depleteOpponent'),
    });
  }

  // Strip-kind detection for typed filters ("deplete a Potion").
  const hasPrevent = lowerRest.includes('prevent');
  if (filter !== undefined) {
    if (/deplete|depletes|depletion/.test(lowerRest) && !hasPrevent) {
      effects.push({
        kind: 'depleteOpponent',
        amount: absoluteAmount,
        ...withTextMeta(base, trigger, filter, 'depleteOpponent'),
      });
    } else if (/banish|banishes/.test(lowerRest)) {
      effects.push({
        kind: 'banishOpponent',
        amount: absoluteAmount,
        ...withTextMeta(base, trigger, filter, 'banishOpponent'),
      });
    } else if (/displace|displaces/.test(lowerRest)) {
      effects.push({
        kind: 'displaceOpponent',
        amount: absoluteAmount,
        ...withTextMeta(base, trigger, filter, 'displaceOpponent'),
      });
    } else if (/discard|discards/.test(lowerRest) && !hasPrevent) {
      effects.push({
        kind: 'discardCards',
        amount: absoluteAmount,
        ...withTextMeta(base, trigger, filter, 'discardCards'),
      });
    }
  } else {
    if (/deplete|depletes|depletion/.test(lowerRest) && !hasPrevent) {
      effects.push({
        kind: 'depleteOpponent',
        amount: absoluteAmount,
        ...withTextMeta(base, trigger, undefined, 'depleteOpponent'),
      });
    } else if (/banish|banishes/.test(lowerRest)) {
      effects.push({
        kind: 'banishOpponent',
        amount: absoluteAmount,
        ...withTextMeta(base, trigger, undefined, 'banishOpponent'),
      });
    } else if (/discard|discards/.test(lowerRest) && !hasPrevent) {
      effects.push({
        kind: 'discardCards',
        amount: absoluteAmount,
        ...withTextMeta(base, trigger, undefined, 'discardCards'),
      });
    }
  }

  if (effects.length === 0) {
    effects.push({
      kind: 'custom',
      name: cleaned,
      amount,
      ...base,
    });
  }

  // Attach "for each" scaling: the parsed amount becomes the per-unit
  // value and each effect's base amount is zeroed so the resolved total
  // is per × count.
  if (scaleResult !== undefined) {
    for (const effect of effects) {
      if (!SCALEABLE_EFFECT_KINDS.has(effect.kind)) continue;
      const mutable = effect as CardEffect & { amount?: number };
      mutable.scale = { ...scaleResult.scale, per: amount };
      if ('amount' in effect) mutable.amount = 0;
    }
  }

  return effects;
}

/** Effect kinds whose numeric output can be scaled by a CountScale. */
const SCALEABLE_EFFECT_KINDS = new Set<CardEffect['kind']>([
  'attackBonus',
  'defenseBonus',
  'bonusDamage',
  'preventDepletion',
  'heal',
  'drawCards',
  'statBuff',
  'shield',
  'gainCounter',
  'depleteOpponent',
  'displaceOpponent',
  'banishOpponent',
  'discardCards',
  'blankCards',
]);

function lower0(text: string): string {
  return text.toLowerCase();
}

/** Merge trigger/target/filter into an effect only for kinds that support them. */
function withTextMeta(
  base: {
    trigger?: EffectTrigger;
    target?: EffectTarget;
    condition?: EffectCondition;
    chance?: number;
    tribute?: TributeCost;
  },
  trigger: EffectTrigger | undefined,
  filter: CardFilter | undefined,
  kind: CardEffect['kind'],
): {
  trigger?: EffectTrigger;
  target?: EffectTarget;
  condition?: EffectCondition;
  chance?: number;
  filter?: CardFilter;
  tribute?: TributeCost;
} {
  const mergedTrigger = base.trigger ?? trigger;
  const supportsFilter =
    kind === 'depleteOpponent' ||
    kind === 'displaceOpponent' ||
    kind === 'banishOpponent' ||
    kind === 'discardCards';
  // Stat-sum kinds are card-local; target only applies to resolution kinds.
  const supportsTarget =
    kind === 'heal' ||
    kind === 'statBuff' ||
    kind === 'drawCards' ||
    kind === 'combatFlag' ||
    supportsFilter ||
    kind === 'createCard' ||
    kind === 'shield' ||
    kind === 'gainCounter' ||
    kind === 'expendCounters' ||
    kind === 'blankCards' ||
    kind === 'negateNext';
  return {
    ...(mergedTrigger === undefined ? {} : { trigger: mergedTrigger }),
    ...(supportsTarget && base.target !== undefined ? { target: base.target } : {}),
    ...(base.condition === undefined ? {} : { condition: base.condition }),
    ...(base.chance === undefined ? {} : { chance: base.chance }),
    ...(supportsFilter && filter !== undefined ? { filter } : {}),
    ...(base.tribute === undefined ? {} : { tribute: base.tribute }),
  };
}

function parseEffectText(text: string): CardEffect[] {
  return splitEffectSegments(normalizeNpcText(text)).flatMap((segment) =>
    parseSegment(segment),
  );
}

function normalizeTarget(value: unknown): EffectTarget | undefined {
  switch (normalizeKey(value)) {
    case 'opponent':
    case 'enemy':
    case 'enemies':
    case 'foe':
      return 'opponent';
    case 'self':
    case 'owner':
    case 'you':
      return 'self';
    case 'allies':
    case 'ally':
    case 'team':
    case 'side':
      return 'allies';
    case 'everyone':
    case 'everybody':
    case 'all':
    case 'both':
    case 'allplayers':
      return 'everyone';
    default:
      return undefined;
  }
}

function effectAmount(record: UnknownRecord): number {
  return parseSignedInteger(
    firstPresent(record, [
      'amount',
      'value',
      'power',
      'bonus',
      'count',
      'damage',
      'attack',
      'defense',
      'defence',
    ]),
    0,
  );
}

/** Parse a condition from structured data or a short string. */
function parseConditionValue(value: unknown): EffectCondition | undefined {
  if (isRecord(value)) {
    const kind = normalizeKey(value['kind'] ?? value['type']);
    const count = Math.abs(parseSignedInteger(value['count'] ?? value['amount'] ?? value['value'], 0));
    if (kind === 'survivoratleast' || kind === 'survivor') {
      return count > 0 ? { kind: 'survivorAtLeast', count } : undefined;
    }
    if (kind === 'survivorbelow' || kind === 'belowsurvivor') {
      return count > 0 ? { kind: 'survivorBelow', count } : undefined;
    }
    if (kind === 'hasdamagecounters' || kind === 'counters' || kind === 'damagecounters') {
      return count > 0 ? { kind: 'hasDamageCounters', count } : undefined;
    }
    if (kind === 'prevsucceeded' || kind === 'previoussucceeded' || kind === 'ifyoudo') {
      return { kind: 'prevSucceeded' };
    }
    if (kind === 'hascounter' || kind === 'counter') {
      const counterType = asNonEmptyString(value['counterType'] ?? value['counter']) ?? 'Damage';
      return count > 0
        ? { kind: 'hasCounter', counterType, count }
        : undefined;
    }
    if (kind === 'cardhastag' || kind === 'hastag') {
      const tag = asNonEmptyString(value['tag']);
      return tag === undefined
        ? undefined
        : { kind: 'cardHasTag', tag: tag[0]!.toUpperCase() + tag.slice(1).toLowerCase() };
    }
    return undefined;
  }
  if (typeof value === 'string') {
    const lower = value.toLowerCase();
    const survivor = lower.match(/survivor\s*(?:>=|at least|>=|over|above)?\s*(\d+)/);
    if (survivor !== null) {
      return { kind: 'survivorAtLeast', count: Math.abs(parseSignedInteger(survivor[1], 1)) };
    }
    const below = lower.match(/(?:below|under|less than)\s*survivor?\s*(\d+)|survivor\s*<\s*(\d+)/);
    if (below !== null) {
      const n = below[1] ?? below[2];
      return { kind: 'survivorBelow', count: Math.abs(parseSignedInteger(n, 1)) };
    }
    const counters = lower.match(/(\d+)\s*(?:\+|or more\s+)?(?:damage\s+)?counters?/);
    if (counters !== null && /counter/.test(lower)) {
      return { kind: 'hasDamageCounters', count: Math.abs(parseSignedInteger(counters[1], 1)) };
    }
    if (/prev|previous|if you do|succeed/.test(lower)) {
      return { kind: 'prevSucceeded' };
    }
  }
  return undefined;
}

/** Parse a CardFilter from structured data or a comma string. */
function parseFilterValue(value: unknown): CardFilter | undefined {
  if (value === undefined || value === null) return undefined;
  const filter: CardFilter = {};
  if (isRecord(value)) {
    const typesRaw = firstPresent(value, ['types', 'cardTypes', 'card_types', 'type']);
    const elementsRaw = firstPresent(value, ['elements', 'element']);
    const types = (Array.isArray(typesRaw) ? typesRaw : [typesRaw])
      .map((entry) => normalizeCardType(entry))
      .filter((entry): entry is CardType => entry !== undefined);
    const elements = (Array.isArray(elementsRaw) ? elementsRaw : [elementsRaw])
      .map((entry) => normalizeElement(entry))
      .filter((entry): entry is CardElement => entry !== undefined && entry !== 'Unknown');
    if (types.length > 0) filter.types = types;
    if (elements.length > 0) filter.elements = elements;
    if (value['eachType'] === true || value['each_type'] === true || value['each'] === true) {
      filter.eachType = true;
    }
    const tagsRaw = firstPresent(value, ['tags', 'tag']);
    const tags = (Array.isArray(tagsRaw) ? tagsRaw : [tagsRaw])
      .map((entry) => (typeof entry === 'string' ? entry : undefined))
      .filter((entry): entry is string => entry !== undefined && entry.length > 0);
    if (tags.length > 0) {
      filter.tags = tags.map((tag) => tag[0]!.toUpperCase() + tag.slice(1).toLowerCase());
    }
    const namesRaw = firstPresent(value, ['names', 'nameMatch', 'namesContaining']);
    const names = (Array.isArray(namesRaw) ? namesRaw : [namesRaw])
      .map((entry) => (typeof entry === 'string' ? entry : undefined))
      .filter((entry): entry is string => entry !== undefined && entry.length > 0);
    if (names.length > 0) filter.names = names;
    if (value['blankedOnly'] === true || value['blanked_only'] === true) {
      filter.blankedOnly = true;
    }
    return Object.keys(filter).length > 0 ? filter : undefined;
  }
  if (typeof value === 'string') {
    const lower = value.toLowerCase();
    if (/each/.test(lower) && /type/.test(lower)) filter.eachType = true;
    const types = new Set<CardType>();
    const elements = new Set<CardElement>();
    for (const [word, type] of Object.entries(TYPE_WORDS)) {
      if (new RegExp(`\\b${word}s?\\b`, 'i').test(lower)) types.add(type);
    }
    for (const [word, element] of Object.entries(ELEMENT_WORDS)) {
      if (new RegExp(`\\b${word}s?\\b`, 'i').test(lower)) elements.add(element);
    }
    if (types.size > 0) filter.types = [...types];
    if (elements.size > 0) filter.elements = [...elements];
    return Object.keys(filter).length > 0 ? filter : undefined;
  }
  return undefined;
}

function parseChanceValue(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 1 ? Math.min(1, value / 100) : Math.max(0, value);
  }
  if (typeof value === 'string') {
    const percent = value.match(/(\d+(?:\.\d+)?)\s*%/);
    if (percent !== null) {
      return Math.min(1, Math.max(0, parseNumber(percent[1])! / 100));
    }
    const ratio = value.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
    if (ratio !== null) {
      const denominator = parseNumber(ratio[2]);
      if (denominator !== undefined && denominator > 0) {
        return Math.min(1, Math.max(0, (parseNumber(ratio[1]) ?? 0) / denominator));
      }
    }
  }
  return undefined;
}

function normalizeCombatFlag(value: unknown): CombatFlag | undefined {
  switch (normalizeKey(value)) {
    case 'critical':
    case 'crit':
    case 'criticalstrike':
      return 'critical';
    case 'unpreventable':
    case 'unblockable':
      return 'unpreventable';
    default:
      return undefined;
  }
}

function parseEffectObject(record: UnknownRecord): CardEffect[] {
  const explicitTrigger = normalizeTrigger(
    firstPresent(record, ['trigger', 'timing', 'when', 'activation']),
  );
  const passiveFlag = record['passive'] === true;
  const trigger = explicitTrigger ?? (passiveFlag ? 'passive' : undefined);
  const amount = effectAmount(record);
  const kind = normalizeKey(
    firstPresent(record, ['kind', 'type', 'effect', 'ability', 'name']),
  );
  const description = asNonEmptyString(record['description']);
  const target = normalizeTarget(
    firstPresent(record, ['target', 'targets', 'who', 'affects']),
  );
  const chance = parseChanceValue(
    firstPresent(record, ['chance', 'probability', 'percent', 'odds', 'chances']),
  );
  const condition = parseConditionValue(
    firstPresent(record, ['condition', 'requires', 'if', 'when_condition']),
  );
  const filter = parseFilterValue(
    firstPresent(record, ['filter', 'cardFilter', 'card_filter', 'cardTypes', 'card_types']),
  );

  const withTrigger = <T extends object>(effect: T): T =>
    ({
      ...effect,
      ...(trigger === undefined ? {} : { trigger }),
      ...(target === undefined ? {} : { target }),
      ...(chance === undefined ? {} : { chance }),
      ...(condition === undefined ? {} : { condition }),
    }) as T;

  /** Attach a card filter for strip/discard kinds only. */
  const withFilter = <T extends { kind: CardEffect['kind'] }>(
    effect: T,
  ): T & { filter?: CardFilter } =>
    filter === undefined ||
    !(
      effect.kind === 'depleteOpponent' ||
      effect.kind === 'displaceOpponent' ||
      effect.kind === 'banishOpponent' ||
      effect.kind === 'discardCards'
    )
      ? effect
      : ({ ...effect, filter } as T & { filter?: CardFilter });

  switch (kind) {
    case 'attackbonus':
    case 'attack':
    case 'attackbuff':
      return [withTrigger({ kind: 'attackBonus', amount })];
    case 'defensebonus':
    case 'defencebonus':
    case 'defense':
    case 'defence':
    case 'defensebuff':
    case 'defencebuff':
      return [withTrigger({ kind: 'defenseBonus', amount })];
    case 'bonusdamage':
    case 'damagebonus':
    case 'extradamage':
      return [withTrigger({ kind: 'bonusDamage', amount })];
    case 'preventdepletion':
    case 'depletionprevent':
    case 'preventdiscard':
    case 'shield':
      return [
        withTrigger({
          kind: 'preventDepletion',
          amount: Math.abs(amount),
        }),
      ];
    case 'drawcards':
    case 'drawcard':
    case 'draw':
      return [
        withTrigger({
          kind: 'drawCards',
          amount: Math.abs(amount),
        }),
      ];
    case 'adddamagecounters':
    case 'damagecounters':
    case 'gaincounters':
    case 'counters':
      return [
        withTrigger({
          kind: 'addDamageCounters',
          amount: Math.abs(amount),
        }),
      ];
    case 'damagepercountern':
    case 'damagepercounter':
    case 'counterdamage':
    case 'expendcounters':
      return [
        withTrigger({
          kind: 'damagePerCounter',
          amount: Math.abs(amount),
        }),
      ];
    case 'depleteopponent':
    case 'deplete':
    case 'depletecards':
    case 'opponentdepletes':
      return [
        withFilter(withTrigger({
          kind: 'depleteOpponent',
          amount: Math.abs(amount),
        })),
      ];
    case 'displaceopponent':
    case 'displace':
    case 'displacecards':
      return [
        withFilter(withTrigger({
          kind: 'displaceOpponent',
          amount: Math.abs(amount),
        })),
      ];
    case 'banishopponent':
    case 'banish':
    case 'banishcards':
      return [
        withFilter(withTrigger({
          kind: 'banishOpponent',
          amount: Math.abs(amount),
        })),
      ];
    case 'discardcards':
    case 'discard':
    case 'discardhand':
      return [
        withFilter(withTrigger({
          kind: 'discardCards',
          amount: Math.abs(amount),
        })),
      ];
    case 'createcard':
    case 'create':
    case 'summoncard': {
      const cardId = asNonEmptyString(
        firstPresent(record, ['cardId', 'card_id', 'creates', 'summons', 'card']),
      );
      if (cardId === undefined) {
        return [
          withTrigger({
            kind: 'custom' as const,
            name: description ?? 'Create card',
            amount,
          }),
        ];
      }
      const destinationKey = normalizeKey(
        firstPresent(record, ['destination', 'zone', 'into', 'place']),
      );
      const destination =
        destinationKey === 'hand'
          ? ('hand' as const)
          : destinationKey === 'discard' || destinationKey === 'discardpile'
            ? ('discardPile' as const)
            : destinationKey === 'banish' ||
                destinationKey === 'banished' ||
                destinationKey === 'banishedpile' ||
                destinationKey === 'banishpile'
              ? ('banishedPile' as const)
              : ('drawPile' as const);
      const count = parseNonNegativeInteger(
        firstPresent(record, ['count', 'copies']),
        Math.abs(amount) > 0 ? Math.abs(amount) : 1,
      );
      return [
        withTrigger({
          kind: 'createCard' as const,
          cardId,
          count,
          destination,
        }),
      ];
    }
    case 'combatflag':
    case 'combatflags':
    case 'flag':
    case 'grantflag': {
      const flagValue = normalizeCombatFlag(
        firstPresent(record, ['flag', 'combatFlag', 'combat_flag', 'keyword']),
      ) ?? normalizeCombatFlag(kind);
      if (flagValue === undefined) {
        return [
          withTrigger({
            kind: 'custom' as const,
            name: description ?? 'Combat flag',
            amount,
          }),
        ];
      }
      return [
        withTrigger({
          kind: 'combatFlag' as const,
          flag: flagValue,
          ...(record['duration'] === undefined && record['turns'] === undefined
            ? {}
            : {
                duration: Math.max(
                  1,
                  parseNonNegativeInteger(
                    firstPresent(record, ['duration', 'turns', 'durationTurns']),
                    1,
                  ),
                ),
              }),
          ...(record['uses'] === undefined && record['usesLeft'] === undefined
            ? {}
            : {
                uses: Math.max(
                  1,
                  parseNonNegativeInteger(
                    firstPresent(record, ['uses', 'usesLeft', 'uses_left']),
                    1,
                  ),
                ),
              }),
        }),
      ];
    }
    case 'heal':
    case 'healcards':
    case 'shuffleback':
      return [
        withTrigger({
          kind: 'heal',
          amount: Math.abs(amount),
        }),
      ];
    case 'statbuff':
    case 'stat':
    case 'buff': {
      const statKey = normalizeKey(
        firstPresent(record, ['stat', 'attribute', 'statName', 'stat_name']),
      );
      const stat = (
        ['strength', 'agility', 'intelligence', 'resistance'].includes(statKey)
          ? statKey
          : 'strength'
      ) as StatName;
      return [
        withTrigger({
          kind: 'statBuff' as const,
          stat,
          amount: Math.abs(amount),
          duration: parseNonNegativeInteger(
            firstPresent(record, ['duration', 'turns', 'durationTurns', 'duration_turns']),
            1,
          ),
        }),
      ];
    }
    default: {
      const fallbackText =
        asNonEmptyString(firstPresent(record, ['name', 'kind', 'type', 'effect'])) ??
        description ??
        'Custom effect';
      // Human-readable effect objects often have descriptive damage text.
      if (kind === '' && description !== undefined) {
        return parseEffectText(description);
      }
      return [
        withTrigger({
          kind: 'custom' as const,
          name: fallbackText,
          amount,
          ...(description === undefined ? {} : { description }),
        }),
      ];
    }
  }
}

function parseEffectValue(value: unknown): CardEffect[] {
  if (value === null || value === undefined) {
    return [];
  }

  if (typeof value === 'string') {
    return parseEffectText(value);
  }

  if (Array.isArray(value)) {
    return value.flatMap((entry) => parseEffectValue(entry));
  }

  if (isRecord(value)) {
    const effectKeys = Object.keys(value);
    const looksLikeEffectObject = effectKeys.some((key) =>
      [
        'kind',
        'type',
        'effect',
        'ability',
        'name',
        'trigger',
        'timing',
        'amount',
        'value',
        'power',
        'bonus',
        'count',
        'passive',
        'chance',
        'condition',
        'filter',
        'flag',
      ].includes(key),
    );

    if (looksLikeEffectObject) {
      return parseEffectObject(value);
    }

    // Support compact maps such as { attackBonus: 2, drawCards: 1 }.
    return Object.entries(value).flatMap(([key, entry]) =>
      parseEffectObject({ kind: key, amount: entry }),
    );
  }

  return [];
}

function normalizeEffects(record: UnknownRecord): CardEffect[] {
  return parseEffectValue(
    firstPresent(record, ['effects', 'effect', 'abilities', 'ability']),
  );
}

/** Detect innate combat flags printed on the card itself. */
/**
 * Fallback display text for cards that have rules text but no explicit
 * description field (the wiki dump stores rules in `effect`). Wiki markup
 * segments are stripped so the UI shows readable card text.
 */
function deriveDescription(record: UnknownRecord): string | undefined {
  const value = firstPresent(record, ['effect', 'effects', 'rulesText', 'text']);
  if (typeof value !== 'string' || value.trim().length === 0) return undefined;
  const readable = splitEffectSegments(normalizeNpcText(value))
    .filter((segment) => !isMarkupSegment(segment))
    .map((segment) => segment.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1').trim())
    .filter((segment) => segment.length > 0);
  if (readable.length === 0) return undefined;
  const joined = readable.join(' ').replace(/\s+/g, ' ').trim();
  return joined.length === 0 ? undefined : joined;
}

function detectCardFlags(record: UnknownRecord, cardName: string): CombatFlag[] {
  const parts: string[] = [];
  for (const key of ['effects', 'effect', 'abilities', 'ability', 'description', 'text', 'rulesText']) {
    const value = record[key];
    if (typeof value === 'string') parts.push(value);
    else if (Array.isArray(value)) {
      for (const entry of value) {
        if (typeof entry === 'string') parts.push(entry);
        else if (isRecord(entry)) {
          for (const inner of ['description', 'text', 'effect', 'name']) {
            const innerValue = entry[inner];
            if (typeof innerValue === 'string') parts.push(innerValue);
          }
        }
      }
    }
  }
  const text = parts.join('\n');
  const flags: CombatFlag[] = [];
  // A card-level flag is declared by a sentence whose subject is the card
  // itself: "<Name> is a critical strike", "This card is unpreventable",
  // "It is a critical strike", or a standalone "Critical Strike." line.
  // Grant phrasing ("your next attack is unpreventable") is excluded —
  // those become timed combatFlag effects instead.
  // Subjects may omit set-number suffixes ("Dagunar's Tide (798)" declares
  // as "Dagunar's Tide is a critical strike").
  const baseName = cardName.replace(/\s*\([^)]*\)\s*/g, '').trim();
  const esc = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const namePattern = `(?:${esc(cardName)}|${esc(baseName)})`;
  const subject = `(?:this card|it|${namePattern})`;
  const declares = new RegExp(
    `(?:^|[.!?\\n:]\\s*)${subject}\\s+is\\s+(?:a\\s+|an\\s+)?(critical strike|unpreventable)\\b`,
    'i',
  );
  const standalone = /(?:^|\n)\s*(?:this card is\s+)?(critical strike|unpreventable)\s*\.?\s*$/im;
  if (declares.test(text) || standalone.test(text)) {
    if (/critical/i.test(text)) flags.push('critical');
    if (/unpreventable/i.test(text)) flags.push('unpreventable');
  }
  return flags;
}

/** Collect all human-readable rules text for a raw card record. */
function cardFullText(record: UnknownRecord, name: string): string {
  const parts: string[] = [name];
  for (const key of ['effects', 'effect', 'abilities', 'ability', 'description', 'text', 'rulesText']) {
    const value = record[key];
    if (typeof value === 'string') parts.push(value);
    else if (Array.isArray(value)) {
      for (const entry of value) {
        if (typeof entry === 'string') parts.push(entry);
        else if (isRecord(entry)) {
          for (const inner of ['description', 'text', 'effect', 'name']) {
            const innerValue = entry[inner];
            if (typeof innerValue === 'string') parts.push(innerValue);
          }
        }
      }
    }
  }
  return normalizeNpcText(parts.join('\n'));
}

/**
 * Class membership: "Class:" line prefixes in the rules text plus class
 * words in the card name. Returns canonical lowercase class ids.
 */
function extractClasses(name: string, effectText: string): string[] {
  const found = new Set<string>();
  for (const match of effectText.matchAll(/(?:^|\n)\s*([a-z]+)s?\s*:/gi)) {
    const cls = canonicalClassId(match[1]!);
    if (CLASS_NAME_SET.has(cls)) found.add(cls);
  }
  for (const match of name.toLowerCase().matchAll(/\b([a-z]+)s?\b/g)) {
    const cls = canonicalClassId(match[1]!);
    if (CLASS_NAME_SET.has(cls)) found.add(cls);
  }
  return [...found].sort();
}

/** Extract classification tags (classes, races) from name + rules text. */
function extractTags(text: string): string[] {
  const tags = new Set<string>();
  for (const match of text.toLowerCase().matchAll(/\b([a-z]+)s?\b/g)) {
    const word = match[1]!;
    if (TAG_WORDS.has(word)) {
      tags.add(word[0]!.toUpperCase() + word.slice(1));
    }
  }
  return [...tags].sort();
}

/** "cannot be blanked" protection printed on the card. */
function hasCannotBeBlanked(text: string): boolean {
  return /cannot be blanked|can'?t be blanked|immune to blank/i.test(text);
}

/** "Negated unless you expend N X Counters" self-negate cost. */
function parseNegateUnless(text: string): { counterType: string; amount: number } | undefined {
  const match = text.match(
    /negat\w*[^.]*?unless[^.]*?(?:expend|spend|use)\s+(?:up to\s+)?(\d+)\s+([a-z]+)\s+counters?/i,
  );
  if (match === null) return undefined;
  const word = match[2]!.toLowerCase();
  return {
    counterType: word === 'damage' ? 'Damage' : word[0]!.toUpperCase() + word.slice(1),
    amount: parseInt(match[1]!, 10),
  };
}

export function normalizeCard(raw: unknown, index = 0): Card {
  if (!isRecord(raw)) {
    throw new TypeError(`Card at index ${index} must be an object.`);
  }

  const name =
    asNonEmptyString(firstPresent(raw, ['name', 'cardName', 'title'])) ??
    `Unknown Card ${index + 1}`;
  const effects = normalizeEffects(raw);
  const attack = parseNonNegativeInteger(
    firstPresent(raw, ['attack', 'atk', 'power']),
    0,
  );
  const defense = parseNonNegativeInteger(
    firstPresent(raw, ['defense', 'defence', 'def', 'block']),
    0,
  );
  const explicitType = normalizeCardType(
    firstPresent(raw, ['type', 'cardType', 'category']),
  );
  const type = explicitType ?? inferCardType(raw, attack);
  const suppliedId = asNonEmptyString(
    firstPresent(raw, ['id', 'cardId', 'card_id', 'uid']),
  );
  const id = suppliedId ?? `${slugify(name) || 'card'}-${index + 1}`;
  const imageUrl = asNonEmptyString(
    firstPresent(raw, ['image_url', 'imageUrl', 'image', 'art']),
  );
  const description =
    asNonEmptyString(
      firstPresent(raw, ['description', 'text', 'rulesText', 'flavor_text', 'flavorText']),
    ) ?? deriveDescription(raw);
  const flags = detectCardFlags(raw, name);
  const fullText = cardFullText(raw, name);
  const tags = extractTags(fullText);
  const classes = extractClasses(name, fullText);
  const cannotBeBlanked = hasCannotBeBlanked(fullText);
  const negateUnless = parseNegateUnless(fullText);
  // A tribute/sacrifice prefix on one segment gates the card's whole
  // effect package — propagate it to effects that lack their own.
  const cardTribute = effects.find((effect) => effect.tribute !== undefined)?.tribute;
  const gatedEffects =
    cardTribute === undefined
      ? effects
      : effects.map((effect) =>
          effect.tribute === undefined ? { ...effect, tribute: cardTribute } : effect,
        );

  return {
    id,
    name,
    type,
    attack,
    defense,
    cost: parseNonNegativeInteger(
      firstPresent(raw, ['cost', 'deckCost', 'deck_cost', 'manaCost']),
      0,
    ),
    delay: parseNonNegativeInteger(
      firstPresent(raw, ['delay', 'delayTurns', 'delay_turns']),
      0,
    ),
    rarity: normalizeRarity(raw['rarity']),
    element: normalizeElement(raw['element']),
    effects: gatedEffects,
    ...(description === undefined ? {} : { description }),
    ...(imageUrl === undefined ? {} : { image_url: imageUrl }),
    ...(flags.length === 0 ? {} : { flags }),
    ...(tags.length === 0 ? {} : { tags }),
    ...(classes.length === 0 ? {} : { classes }),
    ...(cannotBeBlanked ? { cannotBeBlanked: true } : {}),
    ...(negateUnless === undefined ? {} : { negateUnless }),
  };
}

/**
 * Normalize an already-parsed JSON value into strict Card objects. Exported
 * separately from loadCards so tests and other data sources can use it.
 */
export function parseCards(raw: unknown): Card[] {
  let records: unknown[];

  if (Array.isArray(raw)) {
    records = raw;
  } else if (isRecord(raw) && Array.isArray(raw['cards'])) {
    records = raw['cards'];
  } else if (isRecord(raw) && typeof raw['name'] === 'string') {
    records = [raw];
  } else {
    throw new TypeError(
      'Card data must be an array, a single card object, or an object with a "cards" array.',
    );
  }

  return records.map((record, index) => normalizeCard(record, index));
}


/**
 * A card is playable if it has stats, real effects, or innate flags.
 * 0/0 cards with nothing else are dead picks (wiki stubs, pure flavor).
 */
function isPlayableCard(card: Card): boolean {
  return (
    card.attack > 0 ||
    card.defense > 0 ||
    card.effects.length > 0 ||
    (card.flags?.length ?? 0) > 0
  );
}

/**
 * Browser-safe card pool: the curated clean set merged with the full wiki
 * dump. Curated cards win on name collisions; dead stub cards are dropped.
 */
function buildCardPool(): Card[] {
  const curated = parseCards(rawCardData);
  const dumped = parseCards(rawCardDump);
  const curatedNames = new Set(curated.map((card) => card.name.toLowerCase()));
  const curatedSet = new Set(curated);
  const seenIds = new Set<string>();
  const pool: Card[] = [];
  for (const card of [...curated, ...dumped]) {
    if (seenIds.has(card.id)) continue;
    if (!curatedSet.has(card) && curatedNames.has(card.name.toLowerCase())) {
      continue;
    }
    seenIds.add(card.id);
    if (isPlayableCard(card)) pool.push(card);
  }
  const deduped = dedupeCards(pool);
  // Rewrite remote wiki URLs to locally downloaded artwork when available.
  const art = cardArtMap as Record<string, string>;
  const tempArt = tempCardArtMap as Record<string, string>;
  for (const card of deduped) {
    if (card.image_url !== undefined) {
      const local = art[card.image_url];
      if (local !== undefined) card.image_url = local;
    } else {
      // Temporary stand-in art (Met Open Access) for cards with no artwork.
      const temp = tempArt[card.id];
      if (temp !== undefined) card.image_url = temp;
    }
  }
  return deduped;
}

/**
 * Mechanical identity signature: two cards with the same type, element,
 * stats, cost/delay, effects, flags, classes, tags, and blank/negate
 * properties are duplicates regardless of name, description, rarity, or art.
 */
function cardSignature(card: Card): string {
  return JSON.stringify([
    card.type,
    card.element,
    card.attack,
    card.defense,
    card.cost,
    card.delay,
    card.effects,
    card.flags ?? [],
    [...(card.classes ?? [])].sort(),
    [...(card.tags ?? [])].sort(),
    card.cannotBeBlanked ?? false,
    card.negateUnless ?? null,
  ]);
}

/**
 * Collapse mechanical duplicates (covers exact dupes, same-stats vanilla
 * cards, and same-stats+same-effect cards). The survivor prefers artwork,
 * then fewer class restrictions, then pool order.
 */
function dedupeCards(pool: Card[]): Card[] {
  const groups = new Map<string, Card[]>();
  for (const card of pool) {
    const signature = cardSignature(card);
    const group = groups.get(signature);
    if (group === undefined) {
      groups.set(signature, [card]);
    } else {
      group.push(card);
    }
  }
  const survivors: Card[] = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      survivors.push(group[0]!);
      continue;
    }
    const ranked = [...group].sort((a, b) => {
      const artDelta =
        Number(b.image_url !== undefined && b.image_url.length > 0) -
        Number(a.image_url !== undefined && a.image_url.length > 0);
      if (artDelta !== 0) return artDelta;
      const classDelta = (a.classes?.length ?? 0) - (b.classes?.length ?? 0);
      if (classDelta !== 0) return classDelta;
      return 0;
    });
    survivors.push(ranked[0]!);
  }
  // Preserve original pool order for determinism.
  const survivorSet = new Set(survivors);
  return pool.filter((card) => survivorSet.has(card));
}

export const cardPool: Card[] = buildCardPool();

/** Alias used by the battle UI when building opening decks. */
export const defaultCards: Card[] = cardPool;
