import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseCards } from './cardParser.js';
import type { Card } from './types.js';

export { normalizeCard, parseCards } from './cardParser.js';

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
