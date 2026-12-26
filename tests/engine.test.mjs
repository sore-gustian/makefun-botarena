import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SEEDS,
  ORDER_COUNT,
  START_CAPACITY,
  UNIT_COST,
  canonicalJson,
  compareVersions,
  generateOrders,
  hashDuelLog,
  runDuel,
  runRoundRobin,
  validateBid,
} from '../game/src/engine.js';
import { BOTS, getBotById } from '../game/src/bots.js';
import { exportDuelLog, importDuelLog } from '../game/src/log.js';

test('generateOrders produces 30 valid orders within rule bounds', () => {
  const orders = generateOrders(42);
  assert.equal(orders.length, ORDER_COUNT);
  assert.equal(orders.length, 30);

  for (let i = 0; i < orders.length; i++) {
    const o = orders[i];
    assert.equal(o.index, i);
    assert.equal(o.orderNumber, i + 1);
    assert.ok(Number.isInteger(o.size) && o.size >= 1 && o.size <= 5, `size out of bounds: ${o.size}`);
    assert.ok(Number.isInteger(o.ceiling) && o.ceiling >= 8 && o.ceiling <= 28, `ceiling out of bounds: ${o.ceiling}`);
    assert.equal(o.cost, o.size * UNIT_COST);
  }
});

test('determinism: same seed and bots yield identical JSON and hash; different seed differs', () => {
  const sprint = getBotById('sprint');
  const taktikV2 = getBotById('taktik-v2');

  const d1 = runDuel(sprint, taktikV2, 42);
  const d2 = runDuel(sprint, taktikV2, 42);
  const d3 = runDuel(sprint, taktikV2, 43);

  assert.equal(canonicalJson(d1), canonicalJson(d2));
  assert.equal(d1.hash, d2.hash);
  assert.equal(hashDuelLog(d1), d1.hash);
  assert.match(d1.hash, /^[0-9a-f]{12}$/);

  assert.notEqual(d1.hash, d3.hash);
  assert.notEqual(canonicalJson(d1.orders), canonicalJson(d3.orders));
});

test('validateBid enforces cost floor, ceiling cap, integer type, pass, and capacity', () => {
  const order = { size: 3, cost: 9, ceiling: 18 };

  assert.equal(validateBid(null, order, 24).valid, false);
  assert.equal(validateBid(null, order, 24).isPass, true);

  // bid <= cost invalid
  assert.equal(validateBid(9, order, 24).valid, false);
  assert.match(validateBid(9, order, 24).reason, /cost/i);
  assert.equal(validateBid(8, order, 24).valid, false);

  // bid > ceiling invalid
  assert.equal(validateBid(19, order, 24).valid, false);
  assert.match(validateBid(19, order, 24).reason, /ceiling/i);

  // not enough capacity invalid
  assert.equal(validateBid(12, order, 2).valid, false);
  assert.match(validateBid(12, order, 2).reason, /capacity/i);

  // non-integer invalid
  assert.equal(validateBid(12.5, order, 24).valid, false);
  assert.match(validateBid(12.5, order, 24).reason, /integer/i);

  // boundary valid bids
  assert.equal(validateBid(10, order, 3).valid, true);
  assert.equal(validateBid(18, order, 3).valid, true);
});

test('tie goes to Seat A and swaps with legs', () => {
  const alwaysMin = (state) => {
    if (state.myCapacity < state.size || state.ceiling <= state.cost) return null;
    return state.cost + 1;
  };
  const botX = { id: 'x', name: 'BotX', fn: alwaysMin };
  const botY = { id: 'y', name: 'BotY', fn: alwaysMin };

  const duel = runDuel(botX, botY, 42);
  const firstLegPlay = duel.legs[0].plays.find((p) => p.ceiling > p.cost);
  const secondLegPlay = duel.legs[1].plays.find((p) => p.ceiling > p.cost);

  assert.equal(firstLegPlay.outcome, 'tie_seat_a');
  assert.equal(firstLegPlay.winnerSeat, 'A');
  assert.equal(firstLegPlay.winnerBot, 'X');

  assert.equal(secondLegPlay.outcome, 'tie_seat_a');
  assert.equal(secondLegPlay.winnerSeat, 'A');
  assert.equal(secondLegPlay.winnerBot, 'Y');
});

test('winner earns bid - cost and spends order capacity', () => {
  const aggressive = {
    id: 'agg',
    name: 'Agg',
    fn: (s) => (s.myCapacity >= s.size && s.ceiling > s.cost ? s.cost + 1 : null),
  };
  const passive = {
    id: 'pas',
    name: 'Pas',
    fn: () => null,
  };

  const duel = runDuel(aggressive, passive, 42);
  const play = duel.legs[0].plays.find((p) => p.ceiling > p.cost);

  assert.equal(play.winnerBot, 'X');
  assert.equal(play.winningBid, play.cost + 1);
  assert.equal(play.pointsX, play.winningBid - play.cost);
  assert.equal(play.pointsY, 0);
  assert.equal(play.capAfterX, play.capBeforeX - play.size);
  assert.equal(play.capAfterY, play.capBeforeY);
});

test('both legs play with seats swapped and capacity reset to 24', () => {
  const duel = runDuel(getBotById('sprint'), getBotById('marge'), 42);

  assert.equal(duel.legs.length, 2);
  assert.equal(duel.legs[0].plays.length, 30);
  assert.equal(duel.legs[1].plays.length, 30);

  assert.equal(duel.legs[0].seatA, 'X');
  assert.equal(duel.legs[0].seatB, 'Y');
  assert.equal(duel.legs[1].seatA, 'Y');
  assert.equal(duel.legs[1].seatB, 'X');

  assert.equal(duel.legs[0].plays[0].capBeforeA, START_CAPACITY);
  assert.equal(duel.legs[0].plays[0].capBeforeB, START_CAPACITY);
  assert.equal(duel.legs[1].plays[0].capBeforeA, START_CAPACITY);
  assert.equal(duel.legs[1].plays[0].capBeforeB, START_CAPACITY);

  assert.equal(duel.totals.X, duel.legs[0].scoreX + duel.legs[1].scoreX);
  assert.equal(duel.totals.Y, duel.legs[0].scoreY + duel.legs[1].scoreY);
});

test('bots receive strictly only the permitted state fields', () => {
  const allowed = ['ceiling', 'cost', 'leg', 'myCapacity', 'myScore', 'orderIndex', 'ordersLeft', 'size'];
  let seenKeys = null;
  const spy = {
    id: 'spy',
    name: 'Spy',
    fn: (s) => {
      seenKeys = Object.keys(s).sort();
      return null;
    },
  };
  runDuel(spy, getBotById('sprint'), 42);
  assert.deepEqual(seenKeys, allowed);
});

test('round-robin leaderboard computes valid league points arithmetic', () => {
  const rr = runRoundRobin(BOTS, DEFAULT_SEEDS);
  assert.equal(rr.standings.length, BOTS.length);
  const expectedPerBot = (BOTS.length - 1) * DEFAULT_SEEDS.length;

  for (const s of rr.standings) {
    assert.equal(s.played, expectedPerBot);
    assert.equal(s.wins + s.draws + s.losses, s.played);
    assert.equal(s.leaguePoints, s.wins * 3 + s.draws);
    assert.equal(s.avgScore, Number((s.totalScore / s.played).toFixed(1)));
  }

  const totalWins = rr.standings.reduce((acc, s) => acc + s.wins, 0);
  const totalLosses = rr.standings.reduce((acc, s) => acc + s.losses, 0);
  assert.equal(totalWins, totalLosses);
});

test('version comparison detects real differences between Taktik v1 and Taktik v2', () => {
  const v1 = getBotById('taktik-v1');
  const v2 = getBotById('taktik-v2');
  const opponents = BOTS.filter((b) => b.id !== v1.id && b.id !== v2.id);
  const cmp = compareVersions(v1, v2, opponents, DEFAULT_SEEDS);

  assert.equal(cmp.perOpponent.length, 3);
  assert.ok(cmp.changedOrders.length > 0);
  assert.equal(cmp.totals.diff, cmp.totals.scoreY - cmp.totals.scoreX);
});

test('exportDuelLog and importDuelLog round-trip identically and reject tampering', () => {
  const duel = runDuel(getBotById('marge'), getBotById('taktik-v2'), 42);
  const exported = exportDuelLog(duel);
  const imported = importDuelLog(exported);

  assert.equal(imported.hash, duel.hash);
  assert.equal(canonicalJson(imported), canonicalJson(duel));

  const tampered = JSON.parse(exported);
  tampered.totals.X += 99;
  assert.throws(() => importDuelLog(JSON.stringify(tampered)), /hash mismatch/i);
});

test('Sprint stays competitive: skips thin margins, averages > 50, retains capacity at order 20', () => {
  const sprint = getBotById('sprint');
  const thinOrder = {
    orderIndex: 0,
    ordersLeft: 30,
    size: 2,
    cost: 6,
    ceiling: 9, // margin = 3 < 4
    myCapacity: 24,
    myScore: 0,
    leg: 1,
  };
  assert.equal(sprint.fn(thinOrder), null);

  const rr = runRoundRobin(BOTS, DEFAULT_SEEDS);
  const sprintStanding = rr.standings.find((s) => s.id === 'sprint');
  assert.ok(sprintStanding.avgScore > 50, `Expected Sprint avg > 50, got ${sprintStanding.avgScore}`);
  assert.ok(rr.matrix.sprint['zufall-fix'].wins > 0, 'Expected Sprint to win against Zufall-fix');

  for (const opp of BOTS.filter((b) => b.id !== 'sprint')) {
    for (const seed of DEFAULT_SEEDS) {
      const duel = runDuel(sprint, opp, seed);
      for (const leg of duel.legs) {
        assert.ok(leg.plays[19].capAfterX > 0, `Sprint ran out of capacity by order 20 vs ${opp.name} seed ${seed}`);
      }
    }
  }
});
