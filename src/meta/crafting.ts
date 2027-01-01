import { cardPool } from '../engine/cardParser.js';
import type { CardCollection, CraftRecipe, MetaState } from './types.js';

/**
 * Crafting skeleton: specific recipes consume owned cards (+gold) to produce
 * a target card. Recipes reference cards by pool name, resolved to ids at
 * module load.
 */

interface RecipeSeed {
  id: string;
  name: string;
  description: string;
  resultName: string;
  /** ingredientName -> count */
  ingredients: Record<string, number>;
  goldCost: number;
}

const RECIPE_SEEDS: RecipeSeed[] = [
  {
    id: 'craft-guiding-arrow',
    name: 'Fletch Guiding Arrows',
    description: 'Combine 3 Lesser Guiding Arrows into a Guiding Arrow.',
    resultName: 'Guiding Arrow',
    ingredients: { 'Lesser Guiding Arrow': 3 },
    goldCost: 10,
  },
  {
    id: 'craft-arrow-of-fate',
    name: 'Arrow of Fate',
    description: 'Combine 3 Guiding Arrows into an Arrow of Fate.',
    resultName: 'Arrow of Fate',
    ingredients: { 'Guiding Arrow': 3 },
    goldCost: 40,
  },
  {
    id: 'craft-barbed-arrow',
    name: 'Barbed Arrow',
    description: 'Combine 3 Enchanted Arrows into a Barbed Arrow.',
    resultName: 'Barbed Arrow',
    ingredients: { 'Enchanted Arrow': 3 },
    goldCost: 60,
  },
  {
    id: 'craft-greater-potion',
    name: 'Brew Greater Healing Potion',
    description: 'Combine 3 Lesser Healing Potions into a Greater Healing Potion.',
    resultName: 'Greater Healing Potion',
    ingredients: { 'Lesser Healing Potion': 3 },
    goldCost: 25,
  },
  {
    id: 'craft-call-lightning',
    name: 'Call Down the Lightning',
    description: 'Combine 3 Lesser Lightning into Call Down the Lightning.',
    resultName: 'Call Down the Lightning',
    ingredients: { 'Lesser Lightning': 3 },
    goldCost: 30,
  },
  {
    id: 'craft-cobalt-healer',
    name: 'Awaken Cobalt Healer',
    description: 'Combine Kobold Healer + Nord Healer into Cobalt Kobold Healer.',
    resultName: 'Cobalt Kobold Healer',
    ingredients: { 'Kobold Healer': 1, 'Nord Healer': 1 },
    goldCost: 80,
  },
];

function resolveRecipes(): CraftRecipe[] {
  const byName = new Map(cardPool.map((card) => [card.name, card.id]));
  const recipes: CraftRecipe[] = [];
  for (const seed of RECIPE_SEEDS) {
    const resultCardId = byName.get(seed.resultName);
    if (resultCardId === undefined) continue;
    const ingredients = Object.entries(seed.ingredients)
      .map(([name, count]) => {
        const cardId = byName.get(name);
        return cardId === undefined ? null : { cardId, count };
      })
      .filter((entry): entry is { cardId: string; count: number } => entry !== null);
    if (ingredients.length !== Object.keys(seed.ingredients).length) continue;
    recipes.push({
      id: seed.id,
      name: seed.name,
      description: seed.description,
      resultCardId,
      ingredients,
      goldCost: seed.goldCost,
    });
  }
  return recipes;
}

export const CRAFT_RECIPES: CraftRecipe[] = resolveRecipes();

export function getRecipe(recipeId: string): CraftRecipe | undefined {
  return CRAFT_RECIPES.find((recipe) => recipe.id === recipeId);
}

function ownedCount(collection: CardCollection, cardId: string): number {
  return collection[cardId] ?? 0;
}

/** Can the recipe be crafted with the current collection + gold? */
export function canCraft(
  state: MetaState,
  recipe: CraftRecipe,
): { ok: boolean; missing: { cardId: string; need: number; have: number }[] } {
  const missing: { cardId: string; need: number; have: number }[] = [];
  for (const ingredient of recipe.ingredients) {
    const have = ownedCount(state.collection, ingredient.cardId);
    if (have < ingredient.count) {
      missing.push({ cardId: ingredient.cardId, need: ingredient.count, have });
    }
  }
  const ok = missing.length === 0 && state.profile.gold >= recipe.goldCost;
  return { ok, missing };
}

/**
 * Perform a craft: consumes ingredients + gold, adds the result card to the
 * collection, bumps lifetime stats. Returns null when not craftable.
 */
export function craft(
  state: MetaState,
  recipeId: string,
): MetaState | null {
  const recipe = getRecipe(recipeId);
  if (recipe === undefined) return null;
  const check = canCraft(state, recipe);
  if (!check.ok) return null;

  const collection = { ...state.collection };
  for (const ingredient of recipe.ingredients) {
    collection[ingredient.cardId] =
      (collection[ingredient.cardId] ?? 0) - ingredient.count;
  }
  collection[recipe.resultCardId] = (collection[recipe.resultCardId] ?? 0) + 1;

  return {
    ...state,
    profile: { ...state.profile, gold: state.profile.gold - recipe.goldCost },
    collection,
    lifetimeStats: {
      ...state.lifetimeStats,
      craftsCompleted: state.lifetimeStats.craftsCompleted + 1,
    },
  };
}
