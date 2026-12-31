# Clash of the Dragons — Headless Combat Engine

A pure, deterministic TypeScript combat engine inspired by the classic Flash
browser game **Clash of the Dragons**. This milestone contains no UI code: it
models decks, hands, active cards, talismans, damage counters, depletion, and
the combat log as serializable state transitions that can be unit-tested and
later connected to any renderer.

## Rules implemented

- **Health is the deck.** A player's remaining deck consists of their draw
  pile plus hand. Drawing a card does not reduce that total.
- **Depletion is damage.** Unblocked damage moves exactly that many cards
  from the defender's deck into the discard/depletion pile. Cards are taken
  from the draw pile first, then from the hand only if the draw pile is empty.
- **Combat formula:**
  `max(0, attacker attack - defender defense)`, plus any applicable bonus
  damage.
- **Active cards.** Melee, Ranged, and Magic cards occupy the active slot.
  A delayed card spends resolve steps charging before it attacks.
- **Talismans.** Talisman cards are equipped persistently. Passive attack,
  defense, prevention, draw, and damage-counter effects remain available
  while the talisman is equipped (or trigger when it is played, where the
  card data says so).
- **Damage counters.** Cards can grant counters; counter-damage effects
  expend them for bonus damage.
- **Banishment.** The deck has a banished zone for cards removed permanently
  after resolving.
- **Victory.** A player loses when their remaining deck reaches zero cards.
  Both players reaching zero on the same step is a draw.

Every public transition returns a new `GameState` and appends readable entries
to `state.combatLog`, for example:

```text
Player 1 attacks with Strike for 5 attack. Player 2 blocks 1, depletes 4 cards. (talisman attack +2)
Player 2 depletes 4 cards from their deck.
```

## Project layout

```text
src/
  data/
    clash_cards_clean.json
  engine/
    types.ts
    cardLoader.ts
    CombatEngine.ts
    __tests__/
      CombatEngine.test.ts
      cardLoader.test.ts
  index.ts
```

## Quick start

Requires Node.js 20 or later.

```bash
npm install
npm test
npm run typecheck
npm run build
```

## Using the engine

Deck order is deterministic: `deck[0]` is the top of the draw pile. Passing
the same ordered decks to `initBattle` always produces the same battle. Each
player draws a five-card opening hand.

```ts
import {
  CombatEngine,
  loadCards,
  type Card,
} from './src/index.ts';

const allCards = loadCards();
const byId = new Map(allCards.map((card: Card) => [card.id, card]));

const deckA: Card[] = [
  byId.get('dragon-talisman')!,
  byId.get('strike')!,
  // ...more cards
];

const deckB: Card[] = [
  byId.get('bronze-guard')!,
  // ...more cards
];

const engine = new CombatEngine();
let state = engine.initBattle(deckA, deckB);

// Card indexes refer to the current hand.
state = engine.playCard(state, state.players[0].id, 0); // talisman
state = engine.playCard(state, state.players[0].id, 0); // attack card
state = engine.playCard(state, state.players[1].id, 0); // defender

state = engine.resolveCombatStep(state);
state = engine.checkGameOver(state);

console.log(state.combatLog.map((entry) => entry.message).join('\n'));
```

The exported functions `initBattle`, `playCard`, `resolveCombatStep`, and
`checkGameOver` are also available without instantiating `CombatEngine`.

### Turn flow

`resolveCombatStep` resolves one attack for `state.currentPlayerId`, then
makes the defender the attacker for the next step and lets them draw one
card. Cards played defensively remain active, so the defender's next resolve
step can use that card as their counterattack.

## Card data loading

`loadCards()` reads `src/data/clash_cards_clean.json` by default and also
works from compiled output in `dist/`. It normalizes messy source data into
strict `Card` objects:

- numeric strings such as `"4"` become numbers;
- missing attack, defense, cost, and delay values default to `0`;
- type, rarity, and element aliases are normalized case-insensitively;
- object effect records and common textual effects such as
  `"Passive: +2 attack"` become typed `CardEffect` values;
- arrays, a single card object, and `{ cards: [...] }` payloads are accepted
  by `parseCards`.

## Tests

The Vitest suites cover:

- deterministic initialization and input immutability;
- exact `attack - defense` depletion;
- full damage against no active defender;
- delayed attacks;
- talisman attack/defense passives;
- damage-counter expenditure;
- victory when the remaining deck reaches zero;
- item draw effects;
- messy JSON normalization.

Run them with:

```bash
npm test
```

## Publishing this repository to GitHub

This workspace copy is a complete local Git repository. Once the GitHub CLI
is authenticated, publish it with:

```bash
gh repo create clash-of-dragons-engine --public --source=. --remote=origin --push
```

Or create an empty repository named `clash-of-dragons-engine` on GitHub and
push the existing `main` branch to its `origin` remote.
