# Clash of the Dragons — Remake

A faithful TypeScript re-implementation of the classic Flash card battler
_Clash of the Dragons_. Deterministic, serializable game engine + React UI,
featuring a 1,753-card pool parsed from the original game's data dumps, a
full class system, deep card mechanics, collectible-card meta progression,
and both PvE and PvP skeleton modes.

- **Engine**: pure TypeScript, fully serializable state — battles can be
  saved, replayed, or networked by shipping the state object.
- **UI**: React 19 + Tailwind + Framer Motion + Lucide.
- **Tests**: 172 Vitest specs covering engine, parser, classes, and meta.

---

## Quick Start

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # vitest run — full suite
npm run build      # tsc -b && vite build
```

Screens: **Battle** (sandbox duel), **Boss Lobby** (PvE boss fights),
**Deck Builder**, **Meta** (progression hub).

---

## Card Pool & Parsing

`src/engine/cardParser.ts` ingests two raw dumps
(`clash_cards_clean.json`, `clash_cards_new.json`) and produces the
canonical `cardPool` (**1,753 unique cards** after deduplication).

- **Deduplication**: cards are identical when type, element, attack,
  defense, cost, delay, effects, flags, classes, tags, and blank/negate
  properties match (name/description/rarity/art excluded). Survivor prefers
  artwork → fewer class restrictions → original order. Removed ~200 clones.
- **Text parsing**: card rules text is parsed into a structured
  `CardEffect[]` — triggers (`onPlay`, `onDeplete`, `onClash`, aura,
  end-of-turn…), conditions, amounts, targets, and filters.
- **Tags & classes**: `Card.tags` extracted from rules text; `Card.classes`
  from `Class:`-style prefixes and class words in names (multi-class cards
  supported). Legacy names are canonicalized via aliases
  (`druid`→`trickster`, `hunter`→`ranger`).

### Implemented card mechanics

| Mechanic | Status |
|---|---|
| Damage / heal / draw / mill / discard | ✅ |
| Stat buffs & debuffs (attack/defense/delay, temporary & permanent) | ✅ |
| Flag buffs (critical, lifesteal, etc.) incl. **next-card windows** | ✅ |
| Conditional effects (`if…`, `when…`, class-gated text) | ✅ |
| **Tribute / sacrifice costs** — pay from hand (Tribute) or draw pile (Sacrifice), banished on payment; effect fails if unpayable | ✅ |
| **For-each counting** — "+1 per Kobold in your depletion pile" via `CountScale` (zone, filter, opponent, counter, expended/stripped chains) | ✅ |
| **Typed counters** — separate pool (`magic`, `dark`, …); gain / expend / `hasCounter` conditions | ✅ |
| **Shield** — persistent absorb pool; consumed after `preventDepletion`, stacks with it, bypassed by unpreventable damage | ✅ |
| **Blank** — card becomes vanilla (keeps stats/type, loses text) | ✅ |
| **Negate** — card treated as 0/0 with no text (keeps type/element) | ✅ |
| `cannotBeBlanked`, `negateUnless` counter costs, `negateSelf` chance | ✅ |
| `nameMatch` flag windows ("next Kobold you play is a critical") | ✅ |
| Elements, rarities, delay costs, talismans, potions, companions | ✅ |
| Must-play rule — a fighter with cards must commit one at clash (auto-play fallback in engine + AI + UI) | ✅ |
| 100-turn battle draw | ✅ |

### Known approximations / unsupported

- ~450 cards still parse to `custom` effects only (party members, "random
  attribute", search/reveal-from-deck, transform).
- "Banished their depletion pile" parses as amount-1 banish, not whole pile.
- Zone-less "for each" without counter/zone/filter falls back to custom.
- `heal` on "Heal N Potions/Talismans" heals HP rather than moving cards.
- Counter keys are stored lowercase; UI shows raw keys.

---

## Class System

Six classes in three orientation pairs (`src/engine/classes.ts`):

| Orientation | Classes | Flavor |
|---|---|---|
| **Attack** | Assassin, Warrior | brute force, duels |
| **Magic** | Trickster, Sentinel | spells, wards, trickery |
| **Ranged** | Pyrelord, Ranger | bolts, shots, fire |

- Chosen **at deck creation** in the Deck Builder; the card pool filters to
  universal cards + that class's cards (169 classed cards total).
- Switching class **prunes illegal cards** from the deck automatically;
  `classId` persists on `SavedDeck` and migrates legacy ids on load.
- Class-conditional card text ("Assassin: +3 damage") compiles to a
  `playerClassIs` condition checked against the **player's chosen class** —
  plumbed through `initBattle`, `initBossBattle`, `useBattle`,
  `useBossBattle`, and `App` screen state. Removed-class prefixes drop the
  condition so the effect still works unconditionally.
- Class membership: `assassin` 49, `pyrelord` 45, `sentinel` 39,
  `trickster` 35, `warrior` 17, `ranger` 13 pool cards.

---

## Battle Engine

`src/engine/CombatEngine.ts` (PvP/sandbox) and `src/engine/BossEngine.ts`
(PvE boss battles) are deterministic state machines — same input, same
output; all randomness flows through injectable RNG.

- Serializable `BattleState`: piles, hands, active cards, buffs, counters,
  shields, log, turn counter.
- Step-based resolution: play card → triggers → clash → depletion →
  end-of-turn ticks.
- `SimpleAI` plays the best card every turn (must-play compliant);
  `bossAI` drives boss decision trees from `bosses.json`/`boss_cards.json`.
- `useBattle` / `useBossBattle` React hooks bridge engine ↔ UI.

---

## Card Art

Every pool card displays artwork (`PoolTile`, `CardView`).

- **Real art (432 cards)**: `scripts/fetch-card-art.mjs` resolves Fandom
  `Special:FilePath` URLs via the MediaWiki API and downloads ~523 images
  to `public/card-art/`; map in `src/data/card_art.json` rewrites remote
  URLs to local paths.
- **Temporary art (1,321 cards)**: `scripts/fetch-temp-art.mjs` pulls
  public-domain images from the **Met Open Access** dataset — selects
  candidates by keyword-matching the 341MB `MetObjects.csv` (no API rate
  limits), fetches image URLs via `/objects/{id}` with polite pacing +
  disk cache, downloads to `public/temp-card-art/` (~225MB, 2,584 images),
  and assigns them to cards by token overlap (456 keyword-matched, rest
  unique round-robin). Map: `src/data/temp_card_art.json`, applied only to
  cards lacking real art.
- The deck builder's **"Missing art"** list now reports 0.

---

## Deck Builder

`src/components/DeckBuilderScreen.tsx` + `src/lib/decks.ts`
(localStorage-persisted `SavedDeck`s).

- Class picker grouped by orientation; pool filters per class.
- Card tiles show art, stats, type/element badges.
- Filters: text search, type, element, rarity.
- **Dynamic caps from account level**: deck size + per-type limits for
  talismans, companions, potions, and legendaries (`capsForLevel`).
- Save/load multiple decks; "Battle" launches a sandbox duel with the
  deck's class.

---

## Meta Systems (`src/meta/`)

All meta state lives in one localStorage document (`cotd-meta`) via
`store.ts` — deep-merge on load, pure-function mutations, achievements
re-checked automatically after stat changes.

### 1. Account progression
Level/XP curve (`progression.ts`); each level raises deck size and
per-type caps (talismans/companions/potions/legendaries) up to level 20.
Gold currency accrues from `awardProgress`.

### 2. Campaign
`campaign.ts`: 2 maps ("Ashen Roads", "Emberwild") of node graphs — mostly
linear with rare branches and multi-prereq junctions. Nodes unlock only
when their prereqs are **cleared**; clearing all nodes unlocks the next
map. `MetaScreen` renders the node map.

### 3. Collection
`collection: Record<cardId, count>` — cards are added by pack openings and
crafts; distinct-card count feeds the Collector achievement.

### 4. Achievements
`achievements.ts`: 15 stat-threshold achievements (battles, packs, crafts,
drafts, roguelike stages, PvP, campaign, collection) + special-cased
Completionist. `recordStats`/`awardProgress` auto-unlock.

### 5. Shop
`shop.ts`: card packs (Iron→Dragon tiers) costing gold; `rollPackContents`
samples the real pool; purchases deduct gold, fill the collection, bump
`cardsOpened`.

### 6. Crafting
`crafting.ts`: 5+ recipes built from **real pool card names** — consume
specific cards + gold, produce a result card. `canCraft`/`craft` enforce
requirements.

### 7. Roguelike & draft modes
`modes.ts`: pure state machines over pool ids.
- **Roguelike**: 15-stage run seeded with a class-legal 20-card deck
  (≤3 copies); win/lose states tracked.
- **Draft**: 30 rounds × 3 offers, pick one per round.

### 8. Arena
`arena.ts`: 1v1 lobby skeleton — create/join/ready/start, capacity 2,
ranked + custom modes, rating field, ranked-first sorting. Local-only;
no network transport yet.

---

## UI Screens

| Screen | File | Purpose |
|---|---|---|
| Battle | `BattleScreen.tsx` | sandbox duel, full card UI |
| Boss Lobby | `BossLobbyScreen.tsx` | pick boss/deck → `BossBattleScreen` |
| Boss Battle | `BossBattleScreen.tsx` | PvE fight vs `bossAI` |
| Deck Builder | `DeckBuilderScreen.tsx` | class picker, filters, save/load, battle |
| Meta | `MetaScreen.tsx` | 8-tab hub: profile, campaign map, collection, achievements, shop, crafting, modes, arena |
| Card View | `CardView.tsx` | shared card renderer (art, stats, text) |

`App.tsx` holds screen state and threads `classId`/`classIds` into battles.

---

## Testing

`npx vitest run` — **172 tests, all green**:

- `src/engine/__tests__/` — CombatEngine, BossEngine, Mechanics 1/2,
  Mechanics1v1, SimpleAI, Simulation, bosscheck, cardLoader, Classes
- `src/meta/__tests__/meta.test.ts` — 26 specs: progression curve/caps,
  campaign unlock graph, collection, shop rolls/purchases, crafting gates,
  draft rounds, roguelike seeding/win-lose, achievements, arena lobbies

`tsc -b` clean; `npm run build` produces a working bundle.

---

## Future Development — per feature

### Card parsing & mechanics
- Extend coverage for the ~450 `custom`-only cards: party members, random
  attribute selection, search/reveal-from-deck, transform effects.
- Whole-pile banish semantics; zone-less for-each counting rules.
- "Heal N cards of type X" should move cards between piles, not heal HP.
- Typed-counter UI polish (display names, icons per counter type).
- Card oracle/debug panel: dump parsed effects for any card id.

### Class system
- Class-locked card *generation* ("call a random Assassin Companion").
- Class passive bonuses / class-specific card frames in UI.
- Assign classes to bot/random decks so AI mirrors the system.
- Class vs class balance pass using the Simulation harness.

### Battle engine
- Online play transport: engine state is already serializable — needs an
  action protocol + server/relay (WebSocket or turn-based HTTP).
- Spectator mode, battle replay/share codes from logged states.
- More sophisticated AI (eval-based card selection, bluffing).
- Animated clash resolution synced to engine steps (already logged).

### Card art
- Replace temporary Met images with real Clash of the Dragons art —
  extend `fetch-card-art.mjs` to cover remaining gaps or commission art.
- Art variants (foil, alternate art) keyed by rarity.
- Lazy-load + responsive sizing audit for the 225MB image set; consider
  CDN or on-demand generation.

### Deck builder
- Deck import/export strings (shareable deck codes).
- Sideboard/swap suggestions, "auto-build" from collection by class.
- Crafting-from-deck-builder deep link (consume deck cards as materials).
- Collection-aware deck validation (warn on cards not owned — needs
  collection ↔ deck integration).

### Account progression
- Battle rewards wiring: hook `awardProgress`/`recordStats` into battle
  end states (currently meta functions exist but battles don't call them).
- Battle pass / seasonal XP, login streaks.
- Profile stats page (winrate, favorite class, card usage).

### Campaign
- More maps/nodes (data-driven `CAMPAIGN_MAPS` — easy to extend).
- Per-node enemy deck scaling, optional objectives/star ratings.
- Campaign rewards: node chests, first-clear bonuses, map completion titles.
- Boss-node battles actually launching `BossEngine` fights (currently UI
  shows the graph; battle wiring is pending).

### Collection & shop
- Pack-opening animation + reveal screen.
- Rarity-weighted pack tables, duplicate→shard conversion.
- Shard/crafting-currency sinks; pack purchase with gameplay earn only
  (no real-money).
- Collection browser with filters, art grid, ownership counts.

### Crafting
- Recipe discovery UI, material substitution, bulk crafting.
- Crafting stations/requirements (campaign-gated recipes).
- Recipe expansion pipeline: auto-generate more recipes from pool
  similarities.

### Roguelike & draft
- Battle integration: roguelike stages should launch real battles vs
  scaling AI decks; draft should produce a playable deck → battle.
- Roguelike modifiers/relics (the `modifiers` field is unused).
- Draft AI opponents (bot drafts), draft timer, keep-up pacing.
- Ascension/difficulty tiers, seeded runs for sharing.

### Arena
- Real multiplayer: transport for lobbies + match actions (currently
  local state only).
- Ranked ladder: ELO updates, seasons, matchmaking queue.
- Spectating, rematch, report/feedback flow.
- Anti-cheat: server-authoritative engine validation.

### Infrastructure
- Save versioning/migration for `cotd-meta` and decks.
- Cloud save sync (optional account backend).
- CI: run vitest + tsc + build on push.
- Repo hygiene: `public/temp-card-art` is 225MB — consider Git LFS or
  CDN hosting before the repo grows further.
