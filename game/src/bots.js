// Built-in deterministic bots for BotArena.
// Each bot is a pure function(state) => integer bid | null.
// Permitted state fields: orderIndex, ordersLeft, size, ceiling, cost, myCapacity, myScore, leg.
// Never use Math.random(). To add a bot, append an entry to BOTS below.

function clampBid(bid, state) {
  if (state.myCapacity < state.size) return null;
  if (state.ceiling <= state.cost) return null;
  const rounded = Math.round(bid);
  if (rounded <= state.cost) return state.cost + 1;
  if (rounded > state.ceiling) return null;
  return rounded;
}

/**
 * Sprint: competitive volume bidder.
 * Passes when margin < 4, conserves capacity when scarce relative to orders left unless margin is large,
 * bids cost+2 (scaling modestly on wide ceilings) on size 3+, and cost+1 on small orders when generous.
 */
export function sprint(state) {
  if (state.myCapacity < state.size || state.ceiling <= state.cost) return null;
  const margin = state.ceiling - state.cost;
  if (margin < 4) return null;

  const lowCap = state.ordersLeft > 6 && state.myCapacity < state.ordersLeft * 0.7;
  if (lowCap && margin < 11) return null;

  if (state.ordersLeft > 12 && margin / state.size < 2.1) return null;

  if (state.size >= 3) {
    return clampBid(state.cost + Math.max(2, Math.round(margin * 0.35)), state);
  }
  const smallBid = margin >= 12 ? state.cost + 1 : state.cost + Math.max(2, Math.round(margin * 0.28));
  return clampBid(smallBid, state);
}

/**
 * Marge: bids for margin (~55-65% of the way from cost to ceiling); passes when margin is thin.
 */
export function marge(state) {
  if (state.myCapacity < state.size || state.ceiling <= state.cost) return null;
  const margin = state.ceiling - state.cost;
  if (margin < 4) return null;
  // Aim higher on larger orders to protect capacity value.
  const share = state.size >= 4 ? 0.65 : (state.size <= 2 ? 0.55 : 0.6);
  const raw = state.cost + Math.round(margin * share);
  return clampBid(raw, state);
}

/**
 * Taktik v1: adapts to remaining capacity and orders left.
 * Conserves capacity early when scarce, bids more aggressively late.
 */
export function taktikV1(state) {
  if (state.myCapacity < state.size || state.ceiling <= state.cost) return null;
  const margin = state.ceiling - state.cost;
  const pressure = state.ordersLeft > 0 ? state.myCapacity / (state.ordersLeft * 2.2) : 2;

  if (pressure < 0.55 && margin < 4) return null;

  let share;
  if (state.ordersLeft <= 6) {
    share = 0.25;
  } else if (pressure < 0.65) {
    share = 0.68;
  } else if (pressure > 1.2) {
    share = 0.35;
  } else {
    share = 0.52;
  }

  return clampBid(state.cost + Math.max(1, Math.round(margin * share)), state);
}

/**
 * Taktik v2: improved Taktik with unit-margin filtering, ceiling-aware shading,
 * and disciplined late-game capacity clearing so unused capacity isn't wasted.
 */
export function taktikV2(state) {
  if (state.myCapacity < state.size || state.ceiling <= state.cost) return null;
  const margin = state.ceiling - state.cost;
  const unitMargin = margin / state.size;
  const slack = state.myCapacity - state.ordersLeft * 1.15;

  // Early/mid game: protect scarce capacity from low profit-per-unit orders.
  if (state.ordersLeft > 8 && state.myCapacity <= 12) {
    if (unitMargin < 2.2 && state.size >= 3) return null;
    if (margin < 3) return null;
  } else if (state.ordersLeft > 14 && unitMargin < 1.2 && state.size >= 4) {
    return null;
  }

  // Endgame: use leftover capacity before the leg ends.
  if (state.ordersLeft <= 6) {
    if (margin === 1) return state.cost + 1;
    // Slight shade when ceiling is very wide, otherwise undercut tightly.
    const endgameBid = margin >= 10 ? state.cost + 4 : (margin >= 5 ? state.cost + 2 : state.cost + 1);
    return clampBid(endgameBid, state);
  }

  // Ceiling-aware shading tuned to capacity slack.
  let share = 0.50;
  if (slack < -4) {
    share = 0.58;
  } else if (slack > 6) {
    share = 0.36;
  } else if (margin >= 14) {
    share = 0.48;
  } else if (margin <= 4) {
    share = 0.30;
  }

  // Slightly shade bigger orders (fewer lowball competitors) while staying competitive.
  if (state.size === 5 && state.ordersLeft > 10) share += 0.05;
  if (state.size === 1 && margin >= 6) share -= 0.05;

  // Ensure we don't over-bid past smart competitors on wide ceilings.
  const target = state.cost + Math.max(1, Math.round(margin * share));
  const capOffset = Math.max(1, Math.min(margin, Math.round(margin * 0.58) + 1));
  return clampBid(Math.min(target, state.cost + capOffset), state);
}

/**
 * Deterministic integer hash combining state fields for Zufall-fix (never Math.random).
 */
function deterministicMix(state) {
  let h = 0x811c9dc5;
  const fields = [
    state.leg,
    state.orderIndex,
    state.size,
    state.ceiling,
    state.cost,
    state.myCapacity,
    state.myScore,
  ];
  for (const v of fields) {
    h ^= (Math.trunc(v) + 0x9e3779b9) >>> 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Zufall-fix: deterministic pseudo-random bids derived from state fields (seed-driven
 * order sequence + orderIndex + leg), never Math.random.
 */
export function zufallFix(state) {
  if (state.myCapacity < state.size || state.ceiling <= state.cost) return null;
  const r = deterministicMix(state);
  // 12% chance to pass.
  if (r < 0.12) return null;
  const minBid = state.cost + 1;
  const maxBid = state.ceiling;
  const span = maxBid - minBid + 1;
  const r2 = ((r - 0.12) / 0.88);
  const pick = minBid + Math.floor(r2 * span);
  return Math.min(maxBid, Math.max(minBid, pick));
}

export const BOTS = [
  {
    id: 'sprint',
    name: 'Sprint',
    tagline: 'Volume hunter',
    description: 'Aggressive volume bidder that skips thin margins (<4), conserves scarce capacity, bids cost+2+ on size 3+, and cost+1 on generous small orders.',
    fn: sprint,
  },
  {
    id: 'marge',
    name: 'Marge',
    tagline: 'Margin protector',
    description: 'Bids 55–65% from cost to ceiling and passes when the margin is thin.',
    fn: marge,
  },
  {
    id: 'taktik-v1',
    name: 'Taktik v1',
    tagline: 'Capacity adaptive',
    description: 'Adjusts bid aggression using remaining capacity and orders left.',
    fn: taktikV1,
  },
  {
    id: 'taktik-v2',
    name: 'Taktik v2',
    tagline: 'Ceiling-aware tactics',
    description: 'Upgrades Taktik v1 with unit-margin filtering, ceiling-aware shading, and endgame clearing.',
    fn: taktikV2,
  },
  {
    id: 'zufall-fix',
    name: 'Zufall-fix',
    tagline: 'Deterministic RNG',
    description: 'Pseudo-random bids hashed strictly from leg, orderIndex, and visible order fields.',
    fn: zufallFix,
  },
];

export function getBotById(id) {
  return BOTS.find((b) => b.id === id) || null;
}
