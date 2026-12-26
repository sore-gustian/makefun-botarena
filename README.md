[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/sore-gustian/makefun-botarena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/sore-gustian/makefun-botarena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

# BotArena

**Sealed-bid duel arena — 30 orders, 2 legs, replay every loss.**

BotArena is a deterministic, offline browser arena for head-to-head sealed-bid bidding bots. Built with plain ES modules, zero external libraries, zero network requests, no build step, no `eval`/`new Function`, and no real money, wallets, or sign-in.

## How to open

Run the included Node static server from this repository folder:

```bash
node serve.ts
```

Then open [http://localhost:8080](http://localhost:8080) in any desktop browser. You can also serve the `game/` directory with any static file server.

To run the unit tests and syntax checks:

```bash
node --test tests/
node --check game/src/*.js
```

## The Duel Rules

- A duel has **exactly 30 delivery orders** generated deterministically from a seed. Each order requires **1 to 5 capacity units** and has a **price ceiling of 8 to 28 points**.
- Each bot starts each leg with **24 capacity units**.
- On every order, both bots see only the order size, price ceiling, cost, and their own remaining capacity/state. Each submits one hidden integer bid, or passes (`null`).
- A bid is **valid** only if it is:
  - an integer strictly above cost (`cost = 3 * size`),
  - not above the price ceiling, and
  - backed by enough remaining capacity (`myCapacity >= size`).
  - An invalid bid counts as a pass and the log records why.
- The **lowest valid bid wins** the order. On equal valid bids, fixed seat priority decides: **Seat A** (the first seat of that leg) wins ties.
- The winner spends the order's capacity and earns **`bid - cost`** points. If neither bot submits a valid bid, nobody wins the order.
- Every order sequence is played **twice with seats swapped**:
  - **Leg 1:** Bot X in Seat A, Bot Y in Seat B.
  - **Leg 2:** Bot Y in Seat A, Bot X in Seat B.
  - Capacity resets to 24 for both bots at the start of each leg.
- Higher total score across both legs wins the duel; equal totals are a draw.

## Built-in Bots

All built-in bots live in [`game/src/bots.js`](game/src/bots.js):

- **Sprint** — competitive volume bidder: passes when margin is thin (`< 4`), conserves scarce capacity relative to orders left, bids `cost + 2` (scaled modestly on wide ceilings) on size `3+`, and `cost + 1` on generous small orders.
- **Marge** — bids for margin (~55–65% from cost to ceiling) and passes when margin is thin.
- **Taktik v1** — adapts to remaining capacity and orders left (conserves capacity when scarce, bids tighter late).
- **Taktik v2** — upgraded Taktik with unit-margin filtering, ceiling-aware shading, and endgame capacity clearing.
- **Zufall-fix** — deterministic pseudo-random bids hashed strictly from state fields (never `Math.random()`).

## Bot Interface

Each bot is a pure deterministic function `bot(state)` returning an integer bid or `null` (pass). The engine passes a frozen `state` object containing only:

| Field | Description |
| --- | --- |
| `orderIndex` | Zero-based index of the current order (`0..29`) |
| `ordersLeft` | Number of orders remaining including this one (`30..1`) |
| `size` | Capacity units required (`1..5`) |
| `ceiling` | Maximum valid bid (`8..28`) |
| `cost` | Minimum cost basis (`3 * size`) |
| `myCapacity` | Bot's remaining capacity in the current leg (`0..24`) |
| `myScore` | Bot's points earned so far in the current leg |
| `leg` | Current leg (`1` or `2`) |

```js
export function cautiousBot(state) {
  if (state.myCapacity < state.size) return null;
  const margin = state.ceiling - state.cost;
  if (margin < 3) return null;
  return state.cost + Math.max(1, Math.round(margin * 0.5));
}
```

## How to Add a Bot

1. Write your deterministic `function(state)` inside `game/src/bots.js` (never use `Math.random()`).
2. Append an entry to the exported `BOTS` array:
   ```js
   {
     id: 'cautious',
     name: 'Cautious',
     tagline: 'Balanced bidder',
     description: 'Bids halfway between cost and ceiling.',
     fn: cautiousBot,
   }
   ```
3. Reload the browser. The new bot automatically appears in Arena, Replay, Leaderboard, and Version Comparison.

## Determinism & Replay

Given the same seed and the same two bots, BotArena generates the exact same 30 orders via a seeded Mulberry32 PRNG (`generateOrders(seed)`), executes both legs identically, serializes the log in canonical sorted-key JSON (`canonicalJson`), and computes a 12-character hex SHA-256 hash (`hashDuelLog`). Any change to a seed, bot decision, or order changes the hash.

Exported JSON logs (`exportDuelLog` / `importDuelLog` in `game/src/log.js`) verify schema integrity and recompute the SHA-256 hash on import so any tampered log is rejected immediately.

## Screens

1. **Arena** — live duel playback (Play/Pause/Step Back/Step Forward/Reset) over all 60 order plays, with huge scores, capacity bars, center order card, revealed bid chips, winner banner, clickable leg strips, recent orders table, seed, and log hash.
2. **Replay** — step through any duel (or the active duel / imported JSON) with a slider and Prev/Next buttons. Displays seed and log hash at ~48px, bid validity details, capacity transitions, and a plain-English outcome explanation.
3. **Leaderboard** — live round-robin of all built-in bots across the fixed seed set (`11, 23, 42, 77, 108, 202`), with wins, draws, losses, league points (3 per win, 1 per draw), average score per duel, score differential, and head-to-head results matrix.
4. **Compare** — side-by-side version comparison (default `Taktik v1` vs `Taktik v2`) against the same three opponents on the same seeds, showing per-opponent and total score difference plus a filterable list of every order where the winner or points changed.
5. **Developer** — bot interface documentation, code example, guide for adding a bot, copy/download JSON export, and paste/file JSON import straight into Replay.

### Screenshot staging URLs

- `?shot=arena&seed=42` — Arena mid-duel (`Marge` vs `Taktik v2`, order 16 of leg 1 revealed).
- `?shot=replay&seed=42` — Replay stepped to an interesting tie or close bid in the same `Marge` vs `Taktik v2` duel (or order 12), seed and hash huge.
- `?shot=leaderboard` — Live round-robin leaderboard and matrix.
- `?shot=compare` — Live `Taktik v1` vs `Taktik v2` comparison and changed-orders list.
