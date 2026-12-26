// BotArena duel engine: deterministic order generation, bid validation,
// two-leg seat-swapped duels, hashing, round-robin leaderboard, and version comparison.
// Pure ES module, zero dependencies, no network, no eval/new Function.

export const ORDER_COUNT = 30;
export const START_CAPACITY = 24;
export const UNIT_COST = 3;
export const MIN_SIZE = 1;
export const MAX_SIZE = 5;
export const MIN_CEILING = 8;
export const MAX_CEILING = 28;
export const LOG_SCHEMA = 'botarena/duel-log/v1';

// Fixed deterministic seed set for leaderboard & version comparison.
export const DEFAULT_SEEDS = Object.freeze([11, 23, 42, 77, 108, 202]);

/**
 * Normalize a seed (number or string) into an unsigned 32-bit integer.
 */
export function normalizeSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return (Math.trunc(seed) >>> 0);
  }
  const str = String(seed ?? '42').trim();
  if (/^-?\d+$/.test(str)) {
    return (Number.parseInt(str, 10) >>> 0);
  }
  // FNV-1a 32-bit hash for non-numeric seeds.
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Deterministic Mulberry32 PRNG returning floats in [0, 1).
 */
export function createRng(seed) {
  let state = normalizeSeed(seed) || 0x9e3779b9;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Canonical JSON serialization with sorted object keys and no whitespace.
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  const parts = [];
  for (const key of keys) {
    const v = value[key];
    if (v === undefined) continue;
    parts.push(`${JSON.stringify(key)}:${canonicalJson(v)}`);
  }
  return `{${parts.join(',')}}`;
}

// Compact pure-JS SHA-256 so hashes are identical in browsers and Node with zero dependencies.
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Hex(str) {
  const bytes = new TextEncoder().encode(str);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const ror = (x, n) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ror(e, 6) ^ ror(e, 11) ^ ror(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ror(a, 2) ^ ror(a, 13) ^ ror(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Compute a deterministic short hex hash (12 chars of SHA-256) from the canonical JSON of a duel log.
 * Excludes the `hash` field itself so hashDuelLog(duel) === duel.hash holds.
 */
export function hashDuelLog(log) {
  const payload = { ...log };
  delete payload.hash;
  return sha256Hex(canonicalJson(payload)).slice(0, 12);
}

/**
 * Generate the 30 delivery orders deterministically from a seed.
 * Each order has size 1..5, ceiling 8..28, and cost = 3 * size.
 */
export function generateOrders(seed) {
  const rng = createRng(seed);
  const orders = [];
  for (let i = 0; i < ORDER_COUNT; i++) {
    const size = MIN_SIZE + Math.floor(rng() * (MAX_SIZE - MIN_SIZE + 1));
    const ceiling = MIN_CEILING + Math.floor(rng() * (MAX_CEILING - MIN_CEILING + 1));
    orders.push({
      index: i,
      orderNumber: i + 1,
      size,
      ceiling,
      cost: size * UNIT_COST,
    });
  }
  return orders;
}

/**
 * Validate a single bid against an order and the bot's remaining capacity.
 * Returns { valid, isPass, reason }.
 */
export function validateBid(bid, order, remainingCapacity) {
  const cost = typeof order.cost === 'number' ? order.cost : order.size * UNIT_COST;
  if (bid === null || bid === undefined) {
    return { valid: false, isPass: true, reason: 'passed' };
  }
  if (typeof bid !== 'number' || !Number.isFinite(bid) || !Number.isInteger(bid)) {
    return { valid: false, isPass: false, reason: `invalid: bid ${String(bid)} is not an integer` };
  }
  if (remainingCapacity < order.size) {
    return {
      valid: false,
      isPass: false,
      reason: `invalid: not enough capacity (need ${order.size}, have ${remainingCapacity})`,
    };
  }
  if (bid <= cost) {
    return {
      valid: false,
      isPass: false,
      reason: `invalid: bid ${bid} is not above cost ${cost}`,
    };
  }
  if (bid > order.ceiling) {
    return {
      valid: false,
      isPass: false,
      reason: `invalid: bid ${bid} exceeds ceiling ${order.ceiling}`,
    };
  }
  return { valid: true, isPass: false, reason: 'valid' };
}

function resolveOrder(order, bidA, bidB, capA, capB, nameA, nameB) {
  const checkA = validateBid(bidA, order, capA);
  const checkB = validateBid(bidB, order, capB);
  const cost = order.cost;

  let winnerSeat = null;
  let winningBid = null;
  let outcome = 'no_valid';
  let reason = '';
  let pointsA = 0;
  let pointsB = 0;
  let capAfterA = capA;
  let capAfterB = capB;

  if (checkA.valid && checkB.valid) {
    if (bidA < bidB) {
      winnerSeat = 'A';
      winningBid = bidA;
      outcome = 'lowest_valid';
      reason = `${nameA} (Seat A) wins with the lowest valid bid (${bidA} vs ${bidB}).`;
    } else if (bidB < bidA) {
      winnerSeat = 'B';
      winningBid = bidB;
      outcome = 'lowest_valid';
      reason = `${nameB} (Seat B) wins with the lowest valid bid (${bidB} vs ${bidA}).`;
    } else {
      winnerSeat = 'A';
      winningBid = bidA;
      outcome = 'tie_seat_a';
      reason = `Tie at ${bidA} pts — fixed seat priority awards the order to Seat A (${nameA}).`;
    }
  } else if (checkA.valid) {
    winnerSeat = 'A';
    winningBid = bidA;
    outcome = 'only_valid';
    reason = `${nameA} (Seat A) wins with the only valid bid (${bidA}); ${nameB} ${checkB.reason}.`;
  } else if (checkB.valid) {
    winnerSeat = 'B';
    winningBid = bidB;
    outcome = 'only_valid';
    reason = `${nameB} (Seat B) wins with the only valid bid (${bidB}); ${nameA} ${checkA.reason}.`;
  } else {
    outcome = 'no_valid';
    reason = `No valid bid — nobody wins (${nameA}: ${checkA.reason}; ${nameB}: ${checkB.reason}).`;
  }

  if (winnerSeat === 'A') {
    pointsA = winningBid - cost;
    capAfterA = capA - order.size;
  } else if (winnerSeat === 'B') {
    pointsB = winningBid - cost;
    capAfterB = capB - order.size;
  }

  return {
    checkA,
    checkB,
    winnerSeat,
    winningBid,
    outcome,
    reason,
    pointsA,
    pointsB,
    capAfterA,
    capAfterB,
  };
}

function asBot(bot, fallbackId) {
  if (typeof bot === 'function') {
    return { id: bot.id || fallbackId, name: bot.displayName || bot.name || fallbackId, fn: bot };
  }
  return { id: bot.id, name: bot.name, fn: bot.fn };
}

function callBotSafely(fn, state) {
  try {
    const out = fn(state);
    return out === undefined ? null : out;
  } catch (err) {
    return null;
  }
}

/**
 * Run a full two-leg deterministic duel between botX and botY for a given seed.
 * Leg 1: botX in Seat A, botY in Seat B.
 * Leg 2: botY in Seat A, botX in Seat B.
 */
export function runDuel(botXInput, botYInput, seed = 42) {
  const botX = asBot(botXInput, 'bot-x');
  const botY = asBot(botYInput, 'bot-y');
  const cleanSeed = typeof seed === 'number' && Number.isInteger(seed) ? seed : String(seed ?? '42').trim();
  const orders = generateOrders(cleanSeed);

  const legs = [];
  let runningTotalX = 0;
  let runningTotalY = 0;

  for (let legNum = 1; legNum <= 2; legNum++) {
    const seatAKey = legNum === 1 ? 'X' : 'Y';
    const seatBKey = legNum === 1 ? 'Y' : 'X';
    const botA = seatAKey === 'X' ? botX : botY;
    const botB = seatBKey === 'X' ? botX : botY;

    let capA = START_CAPACITY;
    let capB = START_CAPACITY;
    let legScoreA = 0;
    let legScoreB = 0;
    const plays = [];

    for (let i = 0; i < orders.length; i++) {
      const order = orders[i];
      const ordersLeft = orders.length - i;

      // Bots see strictly only the permitted public order info and their own remaining state.
      const stateA = Object.freeze({
        orderIndex: i,
        ordersLeft,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        myCapacity: capA,
        myScore: legScoreA,
        leg: legNum,
      });
      const stateB = Object.freeze({
        orderIndex: i,
        ordersLeft,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        myCapacity: capB,
        myScore: legScoreB,
        leg: legNum,
      });

      const bidA = callBotSafely(botA.fn, stateA);
      const bidB = callBotSafely(botB.fn, stateB);

      const res = resolveOrder(order, bidA, bidB, capA, capB, botA.name, botB.name);

      const capBeforeA = capA;
      const capBeforeB = capB;
      capA = res.capAfterA;
      capB = res.capAfterB;
      legScoreA += res.pointsA;
      legScoreB += res.pointsB;

      const pointsX = seatAKey === 'X' ? res.pointsA : res.pointsB;
      const pointsY = seatAKey === 'Y' ? res.pointsA : res.pointsB;
      runningTotalX += pointsX;
      runningTotalY += pointsY;

      const winnerBot = res.winnerSeat === null ? null : (res.winnerSeat === 'A' ? seatAKey : seatBKey);
      const winnerName = winnerBot === null ? null : (winnerBot === 'X' ? botX.name : botY.name);

      plays.push({
        stepIndex: (legNum - 1) * orders.length + i,
        leg: legNum,
        orderIndex: i,
        orderNumber: order.orderNumber,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        seatA: seatAKey,
        seatB: seatBKey,
        seatAName: botA.name,
        seatBName: botB.name,
        bidA: bidA === undefined ? null : bidA,
        bidB: bidB === undefined ? null : bidB,
        validA: res.checkA.valid,
        validB: res.checkB.valid,
        reasonA: res.checkA.reason,
        reasonB: res.checkB.reason,
        winnerSeat: res.winnerSeat,
        winnerBot,
        winnerName,
        winningBid: res.winningBid,
        outcome: res.outcome,
        reason: res.reason,
        pointsA: res.pointsA,
        pointsB: res.pointsB,
        pointsX,
        pointsY,
        capBeforeA,
        capBeforeB,
        capAfterA: capA,
        capAfterB: capB,
        capBeforeX: seatAKey === 'X' ? capBeforeA : capBeforeB,
        capBeforeY: seatAKey === 'Y' ? capBeforeA : capBeforeB,
        capAfterX: seatAKey === 'X' ? capA : capB,
        capAfterY: seatAKey === 'Y' ? capA : capB,
        legScoreAfterA: legScoreA,
        legScoreAfterB: legScoreB,
        totalScoreAfterX: runningTotalX,
        totalScoreAfterY: runningTotalY,
      });
    }

    legs.push({
      leg: legNum,
      seatA: seatAKey,
      seatB: seatBKey,
      seatAName: botA.name,
      seatBName: botB.name,
      scoreA: legScoreA,
      scoreB: legScoreB,
      scoreX: seatAKey === 'X' ? legScoreA : legScoreB,
      scoreY: seatAKey === 'Y' ? legScoreA : legScoreB,
      capacityLeftA: capA,
      capacityLeftB: capB,
      plays,
    });
  }

  let winner = 'draw';
  let winnerName = 'Draw';
  if (runningTotalX > runningTotalY) {
    winner = 'X';
    winnerName = botX.name;
  } else if (runningTotalY > runningTotalX) {
    winner = 'Y';
    winnerName = botY.name;
  }

  const log = {
    schema: LOG_SCHEMA,
    seed: cleanSeed,
    rules: {
      orders: ORDER_COUNT,
      capacity: START_CAPACITY,
      unitCost: UNIT_COST,
      minSize: MIN_SIZE,
      maxSize: MAX_SIZE,
      minCeiling: MIN_CEILING,
      maxCeiling: MAX_CEILING,
      tieBreaker: 'seat_a',
      legs: 2,
    },
    bots: {
      X: { id: botX.id, name: botX.name },
      Y: { id: botY.id, name: botY.name },
    },
    orders,
    legs,
    totals: {
      X: runningTotalX,
      Y: runningTotalY,
      leg1: { X: legs[0].scoreX, Y: legs[0].scoreY },
      leg2: { X: legs[1].scoreX, Y: legs[1].scoreY },
    },
    winner,
    winnerName,
  };

  log.hash = hashDuelLog(log);
  return log;
}

/**
 * Flatten the 60 plays of a duel log into a single linear array (leg 1 orders 1-30, leg 2 orders 1-30).
 */
export function flattenPlays(duel) {
  return [...duel.legs[0].plays, ...duel.legs[1].plays];
}

/**
 * Run a full round-robin league over `bots` across `seeds`.
 * Each pair plays both seat assignments on every seed (handled by runDuel's 2 legs).
 * League points: 3 per win, 1 per draw, 0 per loss.
 */
export function runRoundRobin(bots, seeds = DEFAULT_SEEDS) {
  const stats = new Map();
  const matrix = new Map();

  for (const bot of bots) {
    stats.set(bot.id, {
      id: bot.id,
      name: bot.name,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      leaguePoints: 0,
      totalScore: 0,
      totalAgainst: 0,
      avgScore: 0,
      scoreDiff: 0,
    });
    const row = new Map();
    for (const opp of bots) {
      row.set(opp.id, { wins: 0, draws: 0, losses: 0, scoreFor: 0, scoreAgainst: 0, duels: 0 });
    }
    matrix.set(bot.id, row);
  }

  const duels = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      const botX = bots[i];
      const botY = bots[j];
      for (const seed of seeds) {
        const duel = runDuel(botX, botY, seed);
        duels.push({
          seed,
          botX: botX.id,
          botY: botY.id,
          scoreX: duel.totals.X,
          scoreY: duel.totals.Y,
          winner: duel.winner,
          hash: duel.hash,
        });

        const sX = stats.get(botX.id);
        const sY = stats.get(botY.id);
        const mXY = matrix.get(botX.id).get(botY.id);
        const mYX = matrix.get(botY.id).get(botX.id);

        sX.played++;
        sY.played++;
        sX.totalScore += duel.totals.X;
        sX.totalAgainst += duel.totals.Y;
        sY.totalScore += duel.totals.Y;
        sY.totalAgainst += duel.totals.X;

        mXY.duels++;
        mYX.duels++;
        mXY.scoreFor += duel.totals.X;
        mXY.scoreAgainst += duel.totals.Y;
        mYX.scoreFor += duel.totals.Y;
        mYX.scoreAgainst += duel.totals.X;

        if (duel.winner === 'X') {
          sX.wins++;
          sX.leaguePoints += 3;
          sY.losses++;
          mXY.wins++;
          mYX.losses++;
        } else if (duel.winner === 'Y') {
          sY.wins++;
          sY.leaguePoints += 3;
          sX.losses++;
          mYX.wins++;
          mXY.losses++;
        } else {
          sX.draws++;
          sY.draws++;
          sX.leaguePoints += 1;
          sY.leaguePoints += 1;
          mXY.draws++;
          mYX.draws++;
        }
      }
    }
  }

  const standings = [...stats.values()].map((s) => ({
    ...s,
    avgScore: s.played > 0 ? Number((s.totalScore / s.played).toFixed(1)) : 0,
    scoreDiff: s.totalScore - s.totalAgainst,
  }));

  standings.sort((a, b) => (
    b.leaguePoints - a.leaguePoints ||
    b.wins - a.wins ||
    b.scoreDiff - a.scoreDiff ||
    b.avgScore - a.avgScore ||
    a.name.localeCompare(b.name)
  ));

  const matrixObj = {};
  for (const bot of bots) {
    matrixObj[bot.id] = {};
    for (const opp of bots) {
      matrixObj[bot.id][opp.id] = matrix.get(bot.id).get(opp.id);
    }
  }

  return {
    seeds: [...seeds],
    duelCount: duels.length,
    standings,
    matrix: matrixObj,
    duels,
  };
}

/**
 * Compare two bot versions (versionX vs versionY) against the same set of opponents and seeds.
 * Returns per-opponent summaries, overall delta, and the list of order plays where the result changed.
 */
export function compareVersions(versionX, versionY, opponents, seeds = DEFAULT_SEEDS) {
  const perOpponent = [];
  const changedOrders = [];

  let totalScoreX = 0;
  let totalScoreY = 0;
  let totalWinsX = 0;
  let totalWinsY = 0;
  let totalDrawsX = 0;
  let totalDrawsY = 0;
  let totalLossesX = 0;
  let totalLossesY = 0;
  let totalOrders = 0;

  for (const opp of opponents) {
    let scoreX = 0;
    let scoreY = 0;
    let winsX = 0;
    let winsY = 0;
    let drawsX = 0;
    let drawsY = 0;
    let lossesX = 0;
    let lossesY = 0;
    let oppChanged = 0;

    for (const seed of seeds) {
      const duelX = runDuel(versionX, opp, seed);
      const duelY = runDuel(versionY, opp, seed);

      scoreX += duelX.totals.X;
      scoreY += duelY.totals.X;
      if (duelX.winner === 'X') winsX++;
      else if (duelX.winner === 'draw') drawsX++;
      else lossesX++;

      if (duelY.winner === 'X') winsY++;
      else if (duelY.winner === 'draw') drawsY++;
      else lossesY++;

      const playsX = flattenPlays(duelX);
      const playsY = flattenPlays(duelY);
      for (let i = 0; i < playsX.length; i++) {
        totalOrders++;
        const pX = playsX[i];
        const pY = playsY[i];
        const winnerX = pX.winnerBot === 'X' ? 'version' : (pX.winnerBot === 'Y' ? 'opponent' : 'none');
        const winnerY = pY.winnerBot === 'X' ? 'version' : (pY.winnerBot === 'Y' ? 'opponent' : 'none');
        const winnerChanged = winnerX !== winnerY;
        const pointsChanged = pX.pointsX !== pY.pointsX || pX.pointsY !== pY.pointsY;

        if (winnerChanged || pointsChanged) {
          oppChanged++;
          const bidVersionX = pX.seatA === 'X' ? pX.bidA : pX.bidB;
          const bidVersionY = pY.seatA === 'X' ? pY.bidA : pY.bidB;
          const winnerLabel = (w) => (w === 'version' ? 'version' : (w === 'opponent' ? opp.name : 'no winner'));
          let changeType = 'points';
          let summary = '';
          if (winnerChanged && pointsChanged) {
            changeType = 'winner+points';
            summary = `${winnerLabel(winnerX)} (${pX.pointsX} pts) → ${winnerLabel(winnerY)} (${pY.pointsX} pts)`;
          } else if (winnerChanged) {
            changeType = 'winner';
            summary = `${winnerLabel(winnerX)} → ${winnerLabel(winnerY)}`;
          } else {
            summary = `points ${pX.pointsX} → ${pY.pointsX} (${pY.pointsX - pX.pointsX >= 0 ? '+' : ''}${pY.pointsX - pX.pointsX})`;
          }

          changedOrders.push({
            opponentId: opp.id,
            opponentName: opp.name,
            seed,
            leg: pX.leg,
            orderNumber: pX.orderNumber,
            size: pX.size,
            ceiling: pX.ceiling,
            cost: pX.cost,
            bidX: bidVersionX,
            bidY: bidVersionY,
            winnerX: winnerLabel(winnerX),
            winnerY: winnerLabel(winnerY),
            pointsX: pX.pointsX,
            pointsY: pY.pointsX,
            deltaPoints: pY.pointsX - pX.pointsX,
            changeType,
            summary,
          });
        }
      }
    }

    totalScoreX += scoreX;
    totalScoreY += scoreY;
    totalWinsX += winsX;
    totalWinsY += winsY;
    totalDrawsX += drawsX;
    totalDrawsY += drawsY;
    totalLossesX += lossesX;
    totalLossesY += lossesY;

    perOpponent.push({
      opponentId: opp.id,
      opponentName: opp.name,
      duels: seeds.length,
      scoreX,
      scoreY,
      diff: scoreY - scoreX,
      winsX,
      winsY,
      drawsX,
      drawsY,
      lossesX,
      lossesY,
      changedCount: oppChanged,
    });
  }

  return {
    versionX: { id: versionX.id, name: versionX.name },
    versionY: { id: versionY.id, name: versionY.name },
    seeds: [...seeds],
    totalOrders,
    perOpponent,
    totals: {
      scoreX: totalScoreX,
      scoreY: totalScoreY,
      diff: totalScoreY - totalScoreX,
      winsX: totalWinsX,
      winsY: totalWinsY,
      drawsX: totalDrawsX,
      drawsY: totalDrawsY,
      lossesX: totalLossesX,
      lossesY: totalLossesY,
      changedCount: changedOrders.length,
    },
    changedOrders,
  };
}
