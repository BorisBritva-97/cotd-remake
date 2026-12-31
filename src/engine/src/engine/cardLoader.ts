import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type {
  Card,
  CardEffect,
  CardElement,
  CardRarity,
  CardType,
  EffectTrigger,
} from './types.js';

const CARD_DATA_FILENAME = 'clash_cards_clean.json';
const MODULE_DIRECTORY = fileURLToPath(new URL('.', import.meta.url));

const DEFAULT_CANDIDATE_PATHS = [
  // Running from src/engine (Vitest / tsx / ts-node).
  resolve(MODULE_DIRECTORY, '../data', CARD_DATA_FILENAME),
  // Running compiled output from dist/engine.
  resolve(MODULE_DIRECTORY, '../../src/data', CARD_DATA_FILENAME),
  // Running from the repository root.
  resolve(process.cwd(), 'src/data', CARD_DATA_FILENAME),
] as const;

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
    case 'item':
    case 'items':
    case 'consumable':
      return 'Item';
    case 'reaction':
    case 'reactions':
    case 'counter':
      return 'Reaction';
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

function parseEffectText(text: string): CardEffect[] {
  const lower = text.toLowerCase();
  const amount = parseSignedInteger(text, 1);
  const absoluteAmount = Math.abs(amount);
  const trigger = triggerFromText(text);
  const effects: CardEffect[] = [];

  if (
    lower.includes('damage counter') &&
    (lower.includes('expend') ||
      lower.includes('spend') ||
      lower.includes('consume') ||
      lower.includes('per counter') ||
      lower.includes('each counter'))
  ) {
    effects.push({
      kind: 'damagePerCounter',
      amount: absoluteAmount,
      ...(trigger === undefined ? {} : { trigger }),
    });
  } else if (lower.includes('damage counter')) {
    effects.push({
      kind: 'addDamageCounters',
      amount: absoluteAmount,
      ...(trigger === undefined ? {} : { trigger }),
    });
  }

  if (lower.includes('draw')) {
    effects.push({
      kind: 'drawCards',
      amount: absoluteAmount,
      ...(trigger === undefined ? {} : { trigger }),
    });
  }

  if (
    lower.includes('prevent') &&
    (lower.includes('deplet') || lower.includes('discard') || lower.includes('damage'))
  ) {
    effects.push({
      kind: 'preventDepletion',
      amount: absoluteAmount,
      ...(trigger === undefined ? {} : { trigger }),
    });
  }

  if (lower.includes('attack')) {
    effects.push({
      kind: 'attackBonus',
      amount,
      ...(trigger === undefined ? {} : { trigger }),
    });
  }

  if (lower.includes('defense') || lower.includes('defence')) {
    effects.push({
      kind: 'defenseBonus',
      amount,
      ...(trigger === undefined ? {} : { trigger }),
    });
  }

  if (
    effects.length === 0 &&
    (lower.includes('bonus damage') ||
      lower.includes('extra damage') ||
      /[+-]\s*\d+\s+damage/.test(lower))
  ) {
    effects.push({
      kind: 'bonusDamage',
      amount,
      ...(trigger === undefined ? {} : { trigger }),
    });
  }

  if (effects.length === 0) {
    effects.push({
      kind: 'custom',
      name: text.trim(),
      amount,
      ...(trigger === undefined ? {} : { trigger }),
    });
  }

  return effects;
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

  const withTrigger = <T extends object>(effect: T): T =>
    trigger === undefined ? effect : { ...effect, trigger };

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
  const description = asNonEmptyString(
    firstPresent(raw, ['description', 'text', 'rulesText']),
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
    effects,
    ...(description === undefined ? {} : { description }),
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

function resolveCardDataPath(explicitPath?: string): string {
  if (explicitPath !== undefined && explicitPath.length > 0) {
    return resolve(process.cwd(), explicitPath);
  }

  const found = DEFAULT_CANDIDATE_PATHS.find((candidate) => existsSync(candidate));
  if (found !== undefined) {
    return found;
  }

  throw new Error(
    `Could not find ${CARD_DATA_FILENAME}. Tried: ${DEFAULT_CANDIDATE_PATHS.join(', ')}`,
  );
}

/**
 * Read and normalize cards from clash_cards_clean.json by default.
 * Calling loadCards() separately always returns fresh objects.
 */
export function loadCards(filePath?: string): Card[] {
  const resolvedPath = resolveCardDataPath(filePath);
  const rawText = readFileSync(resolvedPath, 'utf8');
  const rawJson: unknown = JSON.parse(rawText);
  return parseCards(rawJson);
}

/** Descriptive alias for callers that think in terms of a card database. */
export const loadCardDatabase = loadCards;
