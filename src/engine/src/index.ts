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
