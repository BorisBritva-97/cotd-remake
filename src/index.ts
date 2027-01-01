export { CombatEngine } from './engine/CombatEngine.js';
export {
  applyCombatAction,
  checkGameOver,
  getHealth,
  getOpponent,
  getPlayerById,
  getRemainingDeckCards,
  initBattle,
  playCard,
  resolveClash,
  resolveCombatStep,
  PLAYER_ONE_ID,
  PLAYER_TWO_ID,
  STARTING_HAND_SIZE,
} from './engine/CombatEngine.js';
export {
  loadCardDatabase,
  loadCards,
  normalizeCard,
  parseCards,
} from './engine/cardLoader.js';
export { cardPool, defaultCards } from './engine/cardParser.js';
export {
  buildClassRoster,
  discoverClasses,
  isCardAllowedForClass,
  CLASS_ORIENTATION_LABELS,
  MIN_CLASS_COUNT,
} from './engine/classes.js';
export type { ClassDefinition, ClassOrientation } from './engine/classes.js';
export {
  chooseBotCard,
  decideBotPlay,
  executeBotTurn,
  takeBotTurn,
} from './engine/SimpleAI.js';
export type { BotDecision, BotPlayDecision } from './engine/SimpleAI.js';
export type {
  ActiveCard,
  Card,
  CardEffect,
  CardElement,
  CardRarity,
  CardType,
  CombatAction,
  CombatLog,
  CombatLogEntry,
  CombatLogType,
  Deck,
  EffectTrigger,
  GamePhase,
  GameState,
  PlayerState,
} from './engine/types.js';
