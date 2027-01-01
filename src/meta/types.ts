import type { CardRarity, CardType } from '../engine/types.js';

/* ------------------------------------------------------------------ */
/* Account profile & progression                                       */
/* ------------------------------------------------------------------ */

export interface PlayerProfile {
  level: number;
  xp: number;
  gold: number;
  createdAt: number;
}

/** Per-level unlock caps applied to deck building. */
export interface DeckCaps {
  maxDeckSize: number;
  maxTalismans: number;
  maxCompanions: number;
  maxPotions: number;
  /** Maximum Legendary+Mythic cards allowed in a deck. */
  maxLegendary: number;
}

/* ------------------------------------------------------------------ */
/* Campaign                                                            */
/* ------------------------------------------------------------------ */

export interface CampaignEnemy {
  displayName: string;
  /** Class whose cards populate the enemy deck (undefined = mixed). */
  classId?: string;
  /** Optional boss definition id from bosses.json. */
  bossId?: string;
}

export interface CampaignNode {
  id: string;
  mapId: string;
  label: string;
  /** Grid position for the map view (0-1 normalized). */
  x: number;
  y: number;
  enemy: CampaignEnemy;
  /** Node ids that must be cleared before this one unlocks. */
  requires: string[];
  /** Marks the entry node(s) of a map. */
  isStart?: boolean;
  rewardXp: number;
  rewardGold: number;
}

export interface CampaignMap {
  id: string;
  name: string;
  description: string;
  /** Map is available once the previous map's clear condition is met. */
  unlocksAfterMap?: string;
  nodes: CampaignNode[];
}

/** Persistent campaign progress. */
export interface CampaignState {
  /** Node ids currently playable. */
  unlockedNodes: string[];
  /** Node ids defeated. */
  clearedNodes: string[];
  /** Maps whose clear condition (all required nodes cleared) is met. */
  clearedMaps: string[];
}

/* ------------------------------------------------------------------ */
/* Collection                                                          */
/* ------------------------------------------------------------------ */

/** cardId -> number of copies owned. */
export type CardCollection = Record<string, number>;

/* ------------------------------------------------------------------ */
/* Achievements                                                         */
/* ------------------------------------------------------------------ */

/** Lifetime counters achievements measure against. */
export interface LifetimeStats {
  battlesWon: number;
  battlesPlayed: number;
  cardsOpened: number;
  craftsCompleted: number;
  draftsCompleted: number;
  roguelikeRuns: number;
  roguelikeBestStage: number;
  pvpWins: number;
  pvpMatches: number;
  campaignNodesCleared: number;
  campaignMapsCleared: number;
  cardsCollected: number;
}

export interface AchievementDef {
  id: string;
  name: string;
  description: string;
  /** Which lifetime stat to measure. */
  stat: keyof LifetimeStats;
  /** Threshold value that unlocks the achievement. */
  threshold: number;
}

/* ------------------------------------------------------------------ */
/* Shop                                                                */
/* ------------------------------------------------------------------ */

export interface CardPackDef {
  id: string;
  name: string;
  description: string;
  cost: number;
  cardCount: number;
  /** Rarity -> relative weight when rolling pack contents. */
  rarityWeights: Partial<Record<CardRarity, number>>;
}

/* ------------------------------------------------------------------ */
/* Crafting                                                            */
/* ------------------------------------------------------------------ */

export interface CraftIngredient {
  /** cardPool card id consumed by the recipe. */
  cardId: string;
  count: number;
}

export interface CraftRecipe {
  id: string;
  name: string;
  description: string;
  resultCardId: string;
  ingredients: CraftIngredient[];
  goldCost: number;
}

/* ------------------------------------------------------------------ */
/* Roguelike & Draft                                                   */
/* ------------------------------------------------------------------ */

export type RoguelikeStatus = 'active' | 'won' | 'lost' | 'abandoned';

export interface RoguelikeRun {
  id: string;
  classId: string;
  /** Stage index within the run's node list. */
  stageIndex: number;
  /** Card ids forming the run deck (starts as a drafted/class pool). */
  deckCardIds: string[];
  /** Accumulated run modifiers (future: curses, boons). */
  modifiers: string[];
  status: RoguelikeStatus;
  startedAt: number;
}

export interface DraftState {
  /** Current round's three card offers (cardPool ids). */
  offers: string[][];
  /** cardIds picked so far — becomes the draft deck. */
  picks: string[];
  round: number;
  totalRounds: number;
  finished: boolean;
}

/* ------------------------------------------------------------------ */
/* Arena (multiplayer skeleton)                                        */
/* ------------------------------------------------------------------ */

export type ArenaMode = 'ranked' | 'custom';
export type LobbyStatus = 'waiting' | 'active' | 'finished' | 'cancelled';

export interface ArenaPlayer {
  name: string;
  rating: number;
  classId?: string;
  ready: boolean;
}

export interface ArenaLobby {
  id: string;
  mode: ArenaMode;
  name: string;
  status: LobbyStatus;
  hostName: string;
  players: ArenaPlayer[];
  maxPlayers: number;
  createdAt: number;
}

/* ------------------------------------------------------------------ */
/* Aggregate meta state                                                */
/* ------------------------------------------------------------------ */

export interface MetaState {
  profile: PlayerProfile;
  campaign: CampaignState;
  collection: CardCollection;
  unlockedAchievements: string[];
  lifetimeStats: LifetimeStats;
  /** Owned card packs could be stored here later; purchases are instant. */
  lobbies: ArenaLobby[];
}

export const CARD_TYPES_FOR_CAPS: readonly CardType[] = [
  'Talisman',
  'Companion',
  'Potion',
];
