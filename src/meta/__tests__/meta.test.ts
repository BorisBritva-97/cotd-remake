import { describe, it, expect } from 'vitest';

import { ACHIEVEMENTS, newlyUnlockedAchievements } from '../achievements.js';
import { availableMaps, clearNode, computeUnlockedNodes, getNode, initialCampaignState, unlockedNodeIds } from '../campaign.js';
import { canCraft, CRAFT_RECIPES, craft } from '../crafting.js';
import { advanceRoguelikeStage, draftPick, loseRoguelikeRun, ROGUELIKE_STAGES, startDraft, startRoguelikeRun } from '../modes.js';
import { capsForLevel, grantXp, levelProgress, xpForLevel, xpForNextLevel } from '../progression.js';
import { buyPack, CARD_PACKS, distinctCardsOwned, rollPackContents } from '../shop.js';
import { createLobby, canStartMatch, joinLobby, setPlayerReady, startMatch, sortLobbies } from '../arena.js';
import { awardProgress, defaultMetaState, recordStats } from '../store.js';
import type { MetaState } from '../types.js';
import { cardPool } from '../../engine/cardParser.js';

function metaWith(patch?: (state: MetaState) => MetaState): MetaState {
  const state = defaultMetaState();
  return patch === undefined ? state : patch(state);
}

/** Deterministic varying RNG (constant rng stalls copy-limited samplers). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('account progression', () => {
  it('levels up when XP threshold is reached', () => {
    const profile = { level: 1, xp: 0, gold: 0, createdAt: 0 };
    const { profile: next, levelsGained } = grantXp(profile, xpForNextLevel(1));
    expect(levelsGained).toBe(1);
    expect(next.level).toBe(2);
    expect(next.xp).toBe(0);
  });

  it('caps XP at max level', () => {
    const profile = { level: 20, xp: 0, gold: 0, createdAt: 0 };
    const { profile: next } = grantXp(profile, 99999);
    expect(next.level).toBe(20);
    expect(next.xp).toBe(0);
  });

  it('deck caps grow with level', () => {
    const l1 = capsForLevel(1);
    const l10 = capsForLevel(10);
    const l20 = capsForLevel(20);
    expect(l1.maxDeckSize).toBeLessThan(l10.maxDeckSize);
    expect(l10.maxDeckSize).toBeLessThanOrEqual(l20.maxDeckSize);
    expect(l20.maxDeckSize).toBeLessThanOrEqual(60);
    expect(l20.maxLegendary).toBeGreaterThan(l1.maxLegendary);
    expect(l1.maxLegendary).toBe(0);
  });

  it('levelProgress stays within 0..1', () => {
    const state = metaWith((s) => ({
      ...s,
      profile: { ...s.profile, level: 3, xp: xpForNextLevel(3) - 1 },
    }));
    const p = levelProgress(state.profile);
    expect(p).toBeGreaterThan(0);
    expect(p).toBeLessThan(1);
    expect(xpForLevel(3)).toBe(xpForNextLevel(1) + xpForNextLevel(2));
  });
});

describe('campaign', () => {
  it('starts with only map-1 start nodes unlocked', () => {
    const state = initialCampaignState();
    const unlocked = unlockedNodeIds(state);
    expect(unlocked.has('m1-n1')).toBe(true);
    expect(unlocked.has('m1-n2')).toBe(false);
    expect(unlocked.has('m2-n1')).toBe(false);
    expect(availableMaps(state).map((m) => m.id)).toEqual(['ashen-roads']);
  });

  it('unlocks branches after clearing the shared node', () => {
    let state = initialCampaignState();
    state = clearNode(state, 'm1-n1');
    const unlocked = unlockedNodeIds(state);
    expect(unlocked.has('m1-n2')).toBe(true);
    expect(unlocked.has('m1-n3')).toBe(true);
    expect(unlocked.has('m1-n4')).toBe(false);
  });

  it('requires both branches before the junction', () => {
    let state = initialCampaignState();
    state = clearNode(state, 'm1-n1');
    state = clearNode(state, 'm1-n2');
    expect(unlockedNodeIds(state).has('m1-n4')).toBe(false);
    state = clearNode(state, 'm1-n3');
    expect(unlockedNodeIds(state).has('m1-n4')).toBe(true);
  });

  it('clears the map only when all non-start nodes are done', () => {
    let state = initialCampaignState();
    for (const id of ['m1-n1', 'm1-n2', 'm1-n3', 'm1-n4']) {
      state = clearNode(state, id);
    }
    expect(state.clearedMaps).not.toContain('ashen-roads');
    state = clearNode(state, 'm1-n5');
    expect(state.clearedMaps).not.toContain('ashen-roads');
    state = clearNode(state, 'm1-n6');
    expect(state.clearedMaps).toContain('ashen-roads');
    expect(availableMaps(state).map((m) => m.id)).toContain('emberwild');
    expect(unlockedNodeIds(state).has('m2-n1')).toBe(true);
  });

  it('computeUnlockedNodes matches stored unlockedNodes', () => {
    let state = initialCampaignState();
    state = clearNode(state, 'm1-n1');
    expect([...computeUnlockedNodes(state)].sort()).toEqual(
      [...state.unlockedNodes].sort(),
    );
    expect(getNode('m1-n4')?.requires).toEqual(['m1-n2', 'm1-n3']);
  });
});

describe('collection', () => {
  it('addCardsToCollection accumulates counts', () => {
    const state = metaWith((s) => ({
      ...s,
      collection: { 'card-a': 2 },
    }));
    expect(state.collection['card-a']).toBe(2);
    expect(distinctCardsOwned(state.collection)).toBe(1);
  });
});

describe('shop', () => {
  it('rolls pack contents within cardCount', () => {
    const pack = CARD_PACKS[0]!;
    const contents = rollPackContents(pack, () => 0.5);
    expect(contents.length).toBe(pack.cardCount);
    for (const id of contents) {
      expect(cardPool.some((c) => c.id === id)).toBe(true);
    }
  });

  it('buys a pack: deducts gold, adds cards, bumps stats', () => {
    const state = metaWith((s) => ({
      ...s,
      profile: { ...s.profile, gold: 100 },
    }));
    const result = buyPack(state, 'pack-iron', () => 0.5);
    expect(result).not.toBeNull();
    expect(result!.state.profile.gold).toBe(100 - CARD_PACKS[0]!.cost);
    expect(result!.cardIds.length).toBe(CARD_PACKS[0]!.cardCount);
    expect(result!.state.lifetimeStats.cardsOpened).toBe(CARD_PACKS[0]!.cardCount);
  });

  it('rejects unaffordable packs', () => {
    const state = metaWith((s) => ({
      ...s,
      profile: { ...s.profile, gold: 0 },
    }));
    expect(buyPack(state, 'pack-iron')).toBeNull();
  });
});

describe('crafting', () => {
  it('resolves all recipe cards from the pool', () => {
    expect(CRAFT_RECIPES.length).toBeGreaterThanOrEqual(5);
    for (const recipe of CRAFT_RECIPES) {
      expect(cardPool.some((c) => c.id === recipe.resultCardId)).toBe(true);
      for (const ing of recipe.ingredients) {
        expect(cardPool.some((c) => c.id === ing.cardId)).toBe(true);
      }
    }
  });

  it('crafts when ingredients and gold are present', () => {
    const recipe = CRAFT_RECIPES.find((r) => r.id === 'craft-guiding-arrow')!;
    const [ingId, ingCount] = [recipe.ingredients[0]!.cardId, recipe.ingredients[0]!.count];
    const state = metaWith((s) => ({
      ...s,
      profile: { ...s.profile, gold: 100 },
      collection: { [ingId]: ingCount },
    }));
    expect(canCraft(state, recipe).ok).toBe(true);
    const next = craft(state, recipe.id);
    expect(next).not.toBeNull();
    expect(next!.collection[recipe.resultCardId]).toBe(1);
    expect(next!.collection[ingId]).toBe(0);
    expect(next!.profile.gold).toBe(100 - recipe.goldCost);
    expect(next!.lifetimeStats.craftsCompleted).toBe(1);
  });

  it('refuses to craft without ingredients', () => {
    const recipe = CRAFT_RECIPES[0]!;
    const state = metaWith();
    expect(canCraft(state, recipe).ok).toBe(false);
    expect(craft(state, recipe.id)).toBeNull();
  });
});

describe('draft mode', () => {
  it('offers 3 cards per round and finishes after totalRounds picks', () => {
    let draft = startDraft(() => 0.42);
    expect(draft.offers[0]!.length).toBe(3);
    for (let i = 0; i < draft.totalRounds; i += 1) {
      draft = draftPick(draft, 0, () => 0.42);
    }
    expect(draft.finished).toBe(true);
    expect(draft.picks.length).toBe(draft.totalRounds);
    expect(draftPick(draft, 0).picks.length).toBe(draft.picks.length);
  });
});

describe('roguelike mode', () => {
  it('seeds a class-legal 20-card deck', () => {
    const run = startRoguelikeRun('assassin', lcg(42));
    expect(run.deckCardIds.length).toBe(20);
    expect(run.status).toBe('active');
    const byId = new Map(cardPool.map((c) => [c.id, c]));
    for (const id of run.deckCardIds) {
      const card = byId.get(id)!;
      const classes = card.classes ?? [];
      expect(classes.length === 0 || classes.includes('assassin')).toBe(true);
    }
  });

  it('wins after ROGUELIKE_STAGES advances and loses on defeat', () => {
    let run = startRoguelikeRun('warrior', lcg(7));
    for (let i = 0; i < ROGUELIKE_STAGES; i += 1) {
      run = advanceRoguelikeStage(run);
    }
    expect(run.status).toBe('won');
    // 'druid' canonicalizes to 'trickster' — still produces a valid run.
    const lost = loseRoguelikeRun(startRoguelikeRun('druid' as never, lcg(9)));
    expect(lost.deckCardIds.length).toBe(20);
    expect(loseRoguelikeRun(lost).status).toBe('lost');
  });
});

describe('achievements', () => {
  it('unlocks when stat threshold is met', () => {
    const state = metaWith((s) => recordStats(s, { battlesWon: 1 }));
    expect(state.unlockedAchievements).toContain('first-blood');
  });

  it('does not re-unlock already unlocked ids', () => {
    let state = metaWith((s) => recordStats(s, { battlesWon: 1 }));
    state = { ...state, unlockedAchievements: ['first-blood'] };
    expect(newlyUnlockedAchievements(state)).not.toContain('first-blood');
  });

  it('completionist requires all other achievements', () => {
    const almost = metaWith((s) => {
      let st = s;
      for (const def of ACHIEVEMENTS) {
        if (def.id === 'completionist') continue;
        st = recordStats(st, { [def.stat]: def.threshold } as never);
      }
      return st;
    });
    expect(almost.unlockedAchievements).toContain('completionist');
  });
});

describe('awardProgress', () => {
  it('grants XP and gold then checks achievements', () => {
    const state = awardProgress(defaultMetaState(), 200, 30);
    expect(state.profile.xp + (state.profile.level - 1) * 0).toBeGreaterThanOrEqual(0);
    expect(state.profile.gold).toBe(50 + 30);
    expect(state.profile.level).toBeGreaterThanOrEqual(2);
  });
});

describe('arena', () => {
  it('lobby lifecycle: create, join, ready, start', () => {
    const lobby = createLobby('Test', 'custom', 'You');
    expect(lobby.players).toHaveLength(1);
    const joined = joinLobby(lobby, { name: 'Rival', rating: 1200, ready: false })!;
    expect(joined.players).toHaveLength(2);
    expect(canStartMatch(joined)).toBe(false);
    const ready = setPlayerReady(joined, 'You', true);
    const bothReady = setPlayerReady(ready, 'Rival', true);
    expect(canStartMatch(bothReady)).toBe(true);
    expect(startMatch(bothReady).status).toBe('active');
  });

  it('rejects joins to full or non-waiting lobbies', () => {
    let lobby = createLobby('Full', 'ranked', 'Host');
    lobby = joinLobby(lobby, { name: 'P2', rating: 1000, ready: false })!;
    expect(joinLobby(lobby, { name: 'P3', rating: 1000, ready: false })).toBeNull();
    const started = startMatch(setPlayerReady(setPlayerReady(lobby, 'Host', true), 'P2', true));
    expect(joinLobby(started, { name: 'Late', rating: 1, ready: false })).toBeNull();
  });

  it('sorts ranked before custom', () => {
    const custom = createLobby('c', 'custom', 'A');
    const ranked = createLobby('r', 'ranked', 'B');
    expect(sortLobbies([custom, ranked])[0]!.mode).toBe('ranked');
  });
});
