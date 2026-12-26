// BotArena UI controller: Arena live duel, Replay, Leaderboard, Version Comparison,
// Developer export/import, and deterministic screenshot staging via query parameters.

import {
  DEFAULT_SEEDS,
  ORDER_COUNT,
  START_CAPACITY,
  compareVersions,
  flattenPlays,
  runDuel,
  runRoundRobin,
} from './engine.js';
import { BOTS, getBotById } from './bots.js';
import { exportDuelLog, importDuelLog } from './log.js';

const $ = (id) => document.getElementById(id);

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatBid(bid) {
  return bid === null || bid === undefined ? 'PASS' : String(bid);
}

function formatSigned(n) {
  return n > 0 ? `+${n}` : String(n);
}

function parseSeedInput(raw) {
  const trimmed = String(raw ?? '42').trim();
  if (trimmed === '') return 42;
  if (/^-?\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  return trimmed;
}

// ---------- App State ----------
const state = {
  activeTab: 'arena',
  arenaDuel: null,
  arenaPlays: [],
  arenaStep: -1, // -1 means before order 1; 0..59 means order stepIndex revealed
  playTimer: null,

  replayDuel: null,
  replayPlays: [],
  replayStep: 0,

  leaderboardData: null,
  compareData: null,
};

// ---------- Populate Bot Selects ----------
function fillSelect(el, selectedId) {
  el.innerHTML = '';
  for (const bot of BOTS) {
    const opt = document.createElement('option');
    opt.value = bot.id;
    opt.textContent = bot.name;
    if (bot.id === selectedId) opt.selected = true;
    el.appendChild(opt);
  }
}

function initSelects() {
  fillSelect($('arena-bot-x'), 'marge');
  fillSelect($('arena-bot-y'), 'taktik-v2');
  fillSelect($('replay-bot-x'), 'marge');
  fillSelect($('replay-bot-y'), 'taktik-v2');
  fillSelect($('cmp-bot-x'), 'taktik-v1');
  fillSelect($('cmp-bot-y'), 'taktik-v2');
}

// ---------- Tab Switching ----------
function stopPlayback() {
  if (state.playTimer !== null) {
    clearInterval(state.playTimer);
    state.playTimer = null;
  }
  const btn = $('arena-play-btn');
  if (btn) btn.textContent = '▶ Play';
}

function switchTab(tabName) {
  stopPlayback();
  state.activeTab = tabName;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.screen').forEach((scr) => {
    scr.classList.toggle('active', scr.id === `screen-${tabName}`);
  });

  if (tabName === 'leaderboard') {
    computeAndRenderLeaderboard();
  } else if (tabName === 'compare') {
    computeAndRenderCompare();
  } else if (tabName === 'developer') {
    refreshDeveloperExport();
  } else if (tabName === 'replay' && !state.replayDuel && state.arenaDuel) {
    loadReplayFromDuel(state.arenaDuel, 0);
  }
}

// ---------- Arena Screen ----------
function startArenaDuel(botXId, botYId, seedRaw, initialStep = 0) {
  stopPlayback();
  const botX = getBotById(botXId) || BOTS[0];
  const botY = getBotById(botYId) || BOTS[1];
  const seed = parseSeedInput(seedRaw);
  const duel = runDuel(botX, botY, seed);

  state.arenaDuel = duel;
  state.arenaPlays = flattenPlays(duel);
  state.arenaStep = Math.max(-1, Math.min(state.arenaPlays.length - 1, initialStep));

  $('arena-bot-x').value = botX.id;
  $('arena-bot-y').value = botY.id;
  $('arena-seed').value = String(duel.seed);
  $('arena-seed-display').textContent = String(duel.seed);
  $('arena-hash-display').textContent = duel.hash;
  $('legend-x').textContent = botX.name;
  $('legend-y').textContent = botY.name;

  renderArena();
}

function buildOrderStrip(container, legPlays, startStep) {
  container.innerHTML = '';
  for (let i = 0; i < legPlays.length; i++) {
    const p = legPlays[i];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'order-cell';
    const revealed = p.stepIndex <= state.arenaStep;
    if (revealed) {
      if (p.winnerBot === 'X') btn.classList.add('win-x');
      else if (p.winnerBot === 'Y') btn.classList.add('win-y');
      else btn.classList.add('win-none');
    }
    if (p.stepIndex === state.arenaStep) {
      btn.classList.add('current');
    }
    btn.textContent = String(p.orderNumber);
    btn.title = `Leg ${p.leg} Order #${p.orderNumber}: size ${p.size}, ceiling ${p.ceiling}` +
      (revealed ? ` — ${p.reason}` : ' (not yet played)');
    btn.addEventListener('click', () => {
      stopPlayback();
      state.arenaStep = p.stepIndex;
      renderArena();
    });
    container.appendChild(btn);
  }
  void startStep;
}

function renderArena() {
  const duel = state.arenaDuel;
  if (!duel) return;

  const botXMeta = getBotById(duel.bots.X.id);
  const botYMeta = getBotById(duel.bots.Y.id);
  const step = state.arenaStep;
  const play = step >= 0 ? state.arenaPlays[step] : state.arenaPlays[0];
  const isRevealed = step >= 0;

  $('arena-name-x').textContent = duel.bots.X.name;
  $('arena-name-y').textContent = duel.bots.Y.name;
  $('arena-tag-x').textContent = botXMeta ? botXMeta.tagline : 'Custom bot';
  $('arena-tag-y').textContent = botYMeta ? botYMeta.tagline : 'Custom bot';

  const legNum = play.leg;
  const xIsSeatA = legNum === 1;
  $('arena-seat-x').textContent = xIsSeatA ? 'Seat A · Tie-break' : 'Seat B';
  $('arena-seat-x').classList.toggle('is-seat-a', xIsSeatA);
  $('arena-seat-y').textContent = !xIsSeatA ? 'Seat A · Tie-break' : 'Seat B';
  $('arena-seat-y').classList.toggle('is-seat-a', !xIsSeatA);

  // Cumulative stats up to current step
  let scoreX = 0;
  let scoreY = 0;
  let leg1X = 0;
  let leg1Y = 0;
  let leg2X = null;
  let leg2Y = null;
  let winsX = 0;
  let winsY = 0;
  let capX = START_CAPACITY;
  let capY = START_CAPACITY;

  if (isRevealed) {
    for (let i = 0; i <= step; i++) {
      const p = state.arenaPlays[i];
      scoreX += p.pointsX;
      scoreY += p.pointsY;
      if (p.leg === 1) {
        leg1X += p.pointsX;
        leg1Y += p.pointsY;
      } else {
        leg2X = (leg2X ?? 0) + p.pointsX;
        leg2Y = (leg2Y ?? 0) + p.pointsY;
      }
      if (p.winnerBot === 'X') winsX++;
      if (p.winnerBot === 'Y') winsY++;
    }
    capX = play.capAfterX;
    capY = play.capAfterY;
  }

  $('arena-score-x').textContent = String(scoreX);
  $('arena-score-y').textContent = String(scoreY);
  $('arena-legs-x').textContent = `L1: ${leg1X} · L2: ${leg2X === null ? '—' : leg2X}`;
  $('arena-legs-y').textContent = `L1: ${leg1Y} · L2: ${leg2Y === null ? '—' : leg2Y}`;

  const deltaX = isRevealed ? play.pointsX : 0;
  const deltaY = isRevealed ? play.pointsY : 0;
  const dxEl = $('arena-delta-x');
  const dyEl = $('arena-delta-y');
  dxEl.textContent = formatSigned(deltaX);
  dyEl.textContent = formatSigned(deltaY);
  dxEl.classList.toggle('plus', deltaX > 0);
  dyEl.classList.toggle('plus', deltaY > 0);

  $('arena-cap-x-text').textContent = `${capX} / ${START_CAPACITY}`;
  $('arena-cap-y-text').textContent = `${capY} / ${START_CAPACITY}`;
  $('arena-cap-x-fill').style.width = `${Math.max(0, Math.min(100, (capX / START_CAPACITY) * 100))}%`;
  $('arena-cap-y-fill').style.width = `${Math.max(0, Math.min(100, (capY / START_CAPACITY) * 100))}%`;

  $('arena-wins-x').textContent = `Won: ${winsX} order${winsX === 1 ? '' : 's'}`;
  $('arena-wins-y').textContent = `Won: ${winsY} order${winsY === 1 ? '' : 's'}`;

  const bidX = xIsSeatA ? play.bidA : play.bidB;
  const bidY = xIsSeatA ? play.bidB : play.bidA;
  const validX = xIsSeatA ? play.validA : play.validB;
  const validY = xIsSeatA ? play.validB : play.validA;
  const reasonX = xIsSeatA ? play.reasonA : play.reasonB;
  const reasonY = xIsSeatA ? play.reasonB : play.reasonA;

  $('arena-lastbid-x').textContent = `Last bid: ${isRevealed ? formatBid(bidX) : '—'}`;
  $('arena-lastbid-y').textContent = `Last bid: ${isRevealed ? formatBid(bidY) : '—'}`;

  $('arena-panel-x').classList.toggle('winning', isRevealed && play.winnerBot === 'X');
  $('arena-panel-y').classList.toggle('winning', isRevealed && play.winnerBot === 'Y');

  // Center card
  const legPill = $('arena-leg-pill');
  legPill.textContent = `Leg ${play.leg} of 2`;
  legPill.classList.toggle('leg2', play.leg === 2);
  $('arena-order-pill').textContent = `Order ${play.orderNumber} / ${ORDER_COUNT}`;
  $('arena-spec-size').textContent = String(play.size);
  $('arena-spec-cost').textContent = String(play.cost);
  $('arena-spec-ceiling').textContent = String(play.ceiling);

  const pips = $('arena-size-pips');
  pips.innerHTML = '';
  for (let i = 1; i <= 5; i++) {
    const pip = document.createElement('span');
    pip.className = `size-pip${i <= play.size ? ' on' : ''}`;
    pips.appendChild(pip);
  }

  // Bid chips (always show X on left matching Bot X panel, Y on right matching Bot Y panel)
  const chipX = $('arena-bid-chip-x');
  const chipY = $('arena-bid-chip-y');
  const valX = $('arena-chip-val-x');
  const valY = $('arena-chip-val-y');
  const stX = $('arena-chip-status-x');
  const stY = $('arena-chip-status-y');

  $('arena-chip-label-x').textContent = `${xIsSeatA ? 'Seat A' : 'Seat B'} · ${duel.bots.X.name}`;
  $('arena-chip-label-y').textContent = `${!xIsSeatA ? 'Seat A' : 'Seat B'} · ${duel.bots.Y.name}`;

  chipX.classList.remove('won', 'invalid');
  chipY.classList.remove('won', 'invalid');
  valX.classList.remove('pass');
  valY.classList.remove('pass');
  stX.classList.remove('valid', 'winner', 'invalid');
  stY.classList.remove('valid', 'winner', 'invalid');

  if (!isRevealed) {
    valX.textContent = '—';
    valY.textContent = '—';
    stX.textContent = 'sealed';
    stY.textContent = 'sealed';
  } else {
    valX.textContent = formatBid(bidX);
    valY.textContent = formatBid(bidY);
    if (bidX === null) valX.classList.add('pass');
    if (bidY === null) valY.classList.add('pass');

    if (play.winnerBot === 'X') {
      chipX.classList.add('won');
      stX.classList.add('winner');
      stX.textContent = `WINNER · +${play.pointsX} pts`;
    } else if (validX) {
      stX.classList.add('valid');
      stX.textContent = 'valid';
    } else {
      chipX.classList.add('invalid');
      stX.classList.add('invalid');
      stX.textContent = reasonX.replace(/^invalid:\s*/i, '');
    }

    if (play.winnerBot === 'Y') {
      chipY.classList.add('won');
      stY.classList.add('winner');
      stY.textContent = `WINNER · +${play.pointsY} pts`;
    } else if (validY) {
      stY.classList.add('valid');
      stY.textContent = 'valid';
    } else {
      chipY.classList.add('invalid');
      stY.classList.add('invalid');
      stY.textContent = reasonY.replace(/^invalid:\s*/i, '');
    }
  }

  // Winner Banner
  const banner = $('arena-winner-banner');
  const headline = $('arena-winner-headline');
  const reasonEl = $('arena-winner-reason');
  banner.classList.remove('none', 'waiting');

  if (!isRevealed) {
    banner.classList.add('waiting');
    headline.textContent = 'Ready — Order #1 sealed';
    reasonEl.textContent = 'Press Play or Step (▶) to reveal both hidden bids.';
  } else if (play.winnerBot === null) {
    banner.classList.add('none');
    headline.textContent = 'No valid bid — order passed';
    reasonEl.textContent = play.reason;
  } else {
    const pts = play.winnerBot === 'X' ? play.pointsX : play.pointsY;
    headline.textContent = `${play.winnerName} wins +${pts} pt${pts === 1 ? '' : 's'}`;
    reasonEl.textContent = play.reason;
  }

  // Final duel strip
  const finalStrip = $('arena-final-strip');
  if (step === state.arenaPlays.length - 1) {
    finalStrip.style.display = 'flex';
    finalStrip.textContent = duel.winner === 'draw'
      ? `Duel finished — Draw (${duel.totals.X} – ${duel.totals.Y})`
      : `Duel finished — ${duel.winnerName} wins (${duel.totals.X} – ${duel.totals.Y})`;
  } else {
    finalStrip.style.display = 'none';
  }

  // Controls
  $('arena-prev-btn').disabled = step < 0;
  $('arena-next-btn').disabled = step >= state.arenaPlays.length - 1;
  $('arena-progress-text').textContent = `${step + 1} / ${state.arenaPlays.length}`;

  // History strips
  buildOrderStrip($('arena-strip-1'), duel.legs[0].plays, 0);
  buildOrderStrip($('arena-strip-2'), duel.legs[1].plays, ORDER_COUNT);

  // Recent 4 orders table
  const tbody = $('arena-recent-body');
  tbody.innerHTML = '';
  if (!isRevealed) {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td colspan="5" class="text-muted" style="text-align:center;padding:12px;">No orders revealed yet.</td>';
    tbody.appendChild(tr);
  } else {
    const start = Math.max(0, step - 3);
    for (let i = start; i <= step; i++) {
      const p = state.arenaPlays[i];
      const bx = p.seatA === 'X' ? p.bidA : p.bidB;
      const by = p.seatA === 'X' ? p.bidB : p.bidA;
      const pts = p.winnerBot === 'X' ? `+${p.pointsX}` : (p.winnerBot === 'Y' ? `+${p.pointsY}` : '0');
      const winColor = p.winnerBot === 'X' ? 'text-amber' : (p.winnerBot === 'Y' ? 'text-teal' : 'text-muted');
      const tr = document.createElement('tr');
      if (i === step) tr.classList.add('active-row');
      tr.innerHTML = `
        <td class="mono">L${p.leg}#${p.orderNumber}</td>
        <td class="mono">${p.size}u / ${p.ceiling}</td>
        <td class="mono">${esc(formatBid(bx))} / ${esc(formatBid(by))}</td>
        <td class="${winColor}" style="font-weight:700;">${esc(p.winnerName || 'None')}</td>
        <td class="mono" style="text-align:right;font-weight:700;">${pts}</td>
      `;
      tbody.appendChild(tr);
    }
  }
}

function togglePlayback() {
  if (state.playTimer !== null) {
    stopPlayback();
    return;
  }
  if (state.arenaStep >= state.arenaPlays.length - 1) {
    state.arenaStep = -1;
  }
  $('arena-play-btn').textContent = '⏸ Pause';
  state.playTimer = setInterval(() => {
    if (state.arenaStep >= state.arenaPlays.length - 1) {
      stopPlayback();
      return;
    }
    state.arenaStep++;
    renderArena();
  }, 650);
}

// ---------- Replay Screen ----------
function findInterestingStep(plays) {
  // Prefer a mid-duel tie decided by Seat A priority so history and scores are visible.
  const midTie = plays.find((p) => p.outcome === 'tie_seat_a' && p.stepIndex >= 5);
  if (midTie) return midTie.stepIndex;
  const tie = plays.find((p) => p.outcome === 'tie_seat_a');
  if (tie) return tie.stepIndex;
  // Next prefer a close valid bid (spread <= 2 points).
  let bestClose = null;
  let bestDiff = Infinity;
  for (const p of plays) {
    if (p.validA && p.validB) {
      const diff = Math.abs(p.bidA - p.bidB);
      if (diff <= 2 && diff < bestDiff) {
        bestDiff = diff;
        bestClose = p;
      }
    }
  }
  if (bestClose) return bestClose.stepIndex;
  // Fallback: order 12 of leg 1 (index 11).
  return Math.min(11, plays.length - 1);
}

function loadReplayFromDuel(duel, stepIndex = 0) {
  state.replayDuel = duel;
  state.replayPlays = flattenPlays(duel);
  state.replayStep = Math.max(0, Math.min(state.replayPlays.length - 1, stepIndex));

  $('replay-bot-x').value = getBotById(duel.bots.X.id) ? duel.bots.X.id : $('replay-bot-x').value;
  $('replay-bot-y').value = getBotById(duel.bots.Y.id) ? duel.bots.Y.id : $('replay-bot-y').value;
  $('replay-seed').value = String(duel.seed);
  $('replay-big-seed').textContent = String(duel.seed);
  $('replay-big-hash').textContent = duel.hash;
  $('replay-duel-summary').textContent = `${duel.bots.X.name} ${duel.totals.X} – ${duel.totals.Y} ${duel.bots.Y.name} (${duel.winnerName})`;

  renderReplay();
}

function renderReplay() {
  const duel = state.replayDuel;
  if (!duel) return;
  const p = state.replayPlays[state.replayStep];
  const xIsSeatA = p.seatA === 'X';

  $('replay-slider').value = String(state.replayStep);
  $('replay-prev-btn').disabled = state.replayStep <= 0;
  $('replay-next-btn').disabled = state.replayStep >= state.replayPlays.length - 1;
  $('replay-step-label').textContent = `Leg ${p.leg} of 2 · Order ${p.orderNumber} of ${ORDER_COUNT} (Step ${state.replayStep + 1} / 60)`;
  $('replay-center-pill').textContent = `Leg ${p.leg} · Order #${p.orderNumber}`;

  const outcomeLabels = {
    lowest_valid: 'OUTCOME: LOWEST VALID BID',
    only_valid: 'OUTCOME: ONLY VALID BID',
    tie_seat_a: 'OUTCOME: TIE → SEAT A',
    no_valid: 'OUTCOME: NO VALID BID',
  };
  $('replay-outcome-tag').textContent = outcomeLabels[p.outcome] || p.outcome;

  $('replay-size').textContent = String(p.size);
  $('replay-cost').textContent = String(p.cost);
  $('replay-ceiling').textContent = String(p.ceiling);
  $('replay-range').textContent = p.ceiling > p.cost ? `${p.cost + 1} – ${p.ceiling}` : 'none (ceiling ≤ cost)';

  const bidX = xIsSeatA ? p.bidA : p.bidB;
  const bidY = xIsSeatA ? p.bidB : p.bidA;
  const validX = xIsSeatA ? p.validA : p.validB;
  const validY = xIsSeatA ? p.validB : p.validA;
  const reasonX = xIsSeatA ? p.reasonA : p.reasonB;
  const reasonY = xIsSeatA ? p.reasonB : p.reasonA;

  const paintSide = (suffix, botName, isSeatA, bid, isValid, reason, capB, capA, pts, tot, isWinner) => {
    $(`replay-name-${suffix}`).textContent = botName;
    const seatEl = $(`replay-seat-${suffix}`);
    seatEl.textContent = isSeatA ? 'Seat A · Tie-break' : 'Seat B';
    seatEl.classList.toggle('is-seat-a', isSeatA);

    $(`replay-card-${suffix}`).classList.toggle('winner', isWinner);
    $(`replay-bid-${suffix}`).textContent = formatBid(bid);

    const badge = $(`replay-valid-${suffix}`);
    badge.className = 'validity-badge';
    if (isValid) {
      badge.classList.add('valid');
      badge.textContent = 'Valid Bid';
    } else if (bid === null || bid === undefined) {
      badge.classList.add('pass');
      badge.textContent = 'Passed';
    } else {
      badge.classList.add('invalid');
      badge.textContent = 'Invalid';
    }

    $(`replay-reason-${suffix}`).textContent = isValid
      ? `Within valid range (${p.cost + 1}–${p.ceiling}) and capacity (${capB} ≥ ${p.size}).`
      : `Counted as pass — ${reason}.`;
    $(`replay-cap-${suffix}`).textContent = `${capB}→${capA}`;
    $(`replay-pts-${suffix}`).textContent = pts > 0 ? `+${pts}` : '0';
    $(`replay-tot-${suffix}`).textContent = String(tot);
  };

  paintSide('x', duel.bots.X.name, xIsSeatA, bidX, validX, reasonX, p.capBeforeX, p.capAfterX, p.pointsX, p.totalScoreAfterX, p.winnerBot === 'X');
  paintSide('y', duel.bots.Y.name, !xIsSeatA, bidY, validY, reasonY, p.capBeforeY, p.capAfterY, p.pointsY, p.totalScoreAfterY, p.winnerBot === 'Y');

  const box = $('replay-reason-box');
  box.classList.toggle('none', p.winnerBot === null);
  $('replay-reason-title').textContent = p.winnerBot === null
    ? 'No winner on this order'
    : `${p.winnerName} wins +${p.winnerBot === 'X' ? p.pointsX : p.pointsY} points`;
  $('replay-reason-text').textContent = p.reason;
}

// ---------- Leaderboard Screen ----------
function computeAndRenderLeaderboard() {
  const data = runRoundRobin(BOTS, DEFAULT_SEEDS);
  state.leaderboardData = data;
  $('lb-meta').textContent = `Seeds: ${data.seeds.join(', ')} · ${data.duelCount} duels (${data.duelCount * 2} legs, ${data.duelCount * 60} orders) · 3 pts win, 1 pt draw`;

  const tbody = $('lb-standings-body');
  tbody.innerHTML = '';
  data.standings.forEach((s, idx) => {
    const bot = getBotById(s.id);
    const rank = idx + 1;
    const tr = document.createElement('tr');
    if (rank === 1) tr.classList.add('rank-1');
    const diffClass = s.scoreDiff > 0 ? 'diff-pos' : (s.scoreDiff < 0 ? 'diff-neg' : 'diff-zero');
    tr.innerHTML = `
      <td><span class="rank-badge r${rank}">${rank}</span></td>
      <td><strong style="color:#fff;font-size:15px;">${esc(s.name)}</strong><div class="text-muted" style="font-size:11.5px;">${esc(bot ? bot.tagline : '')}</div></td>
      <td class="num">${s.played}</td>
      <td class="num">${s.wins}</td>
      <td class="num">${s.draws}</td>
      <td class="num">${s.losses}</td>
      <td class="num"><span class="pts-big">${s.leaguePoints}</span></td>
      <td class="num">${s.avgScore.toFixed(1)}</td>
      <td class="num ${diffClass}">${formatSigned(s.scoreDiff)}</td>
    `;
    tbody.appendChild(tr);
  });

  // Matrix ordered by standings rank
  const ordered = data.standings.map((s) => getBotById(s.id));
  const table = $('lb-matrix');
  let html = '<thead><tr><th style="text-align:left;">Bot</th>';
  for (const opp of ordered) {
    html += `<th>${esc(opp.name)}</th>`;
  }
  html += '</tr></thead><tbody>';
  for (const rowBot of ordered) {
    html += `<tr><th style="text-align:left;color:#fff;">${esc(rowBot.name)}</th>`;
    for (const colBot of ordered) {
      if (rowBot.id === colBot.id) {
        html += '<td class="diag">—</td>';
      } else {
        const cell = data.matrix[rowBot.id][colBot.id];
        const diff = cell.scoreFor - cell.scoreAgainst;
        const cls = cell.wins > cell.losses ? 'pos' : (cell.losses > cell.wins ? 'neg' : 'even');
        html += `<td class="${cls}"><div class="cell-wdl">${cell.wins}-${cell.draws}-${cell.losses}</div><div class="cell-diff">${formatSigned(diff)} pts</div></td>`;
      }
    }
    html += '</tr>';
  }
  html += '</tbody>';
  table.innerHTML = html;
}

// ---------- Compare Screen ----------
function computeAndRenderCompare() {
  const idX = $('cmp-bot-x').value;
  const idY = $('cmp-bot-y').value;
  const botX = getBotById(idX) || BOTS[2];
  const botY = getBotById(idY) || BOTS[3];

  let opponents = BOTS.filter((b) => b.id !== botX.id && b.id !== botY.id);
  // Keep exactly 3 opponents (if same bot selected twice, pick first 3 others)
  opponents = opponents.slice(0, 3);

  const data = compareVersions(botX, botY, opponents, DEFAULT_SEEDS);
  state.compareData = data;

  $('cmp-meta').textContent = `Opponents: ${opponents.map((o) => o.name).join(', ')} · Seeds: ${DEFAULT_SEEDS.join(', ')}`;
  $('cmp-kpi-label-x').textContent = `${botX.name} Total`;
  $('cmp-kpi-label-y').textContent = `${botY.name} Total`;
  $('cmp-kpi-x').textContent = String(data.totals.scoreX);
  $('cmp-kpi-y').textContent = String(data.totals.scoreY);
  $('cmp-kpi-rec-x').textContent = `${data.totals.winsX}W-${data.totals.drawsX}D-${data.totals.lossesX}L`;
  $('cmp-kpi-rec-y').textContent = `${data.totals.winsY}W-${data.totals.drawsY}D-${data.totals.lossesY}L`;

  const diffEl = $('cmp-kpi-diff');
  diffEl.textContent = formatSigned(data.totals.diff);
  diffEl.className = `kpi-val ${data.totals.diff > 0 ? 'pos' : (data.totals.diff < 0 ? 'neg' : '')}`;
  $('cmp-kpi-diff-sub').textContent = `wins ${data.totals.winsX} → ${data.totals.winsY}`;

  $('cmp-kpi-changed').textContent = String(data.totals.changedCount);
  $('cmp-kpi-orders-sub').textContent = `out of ${data.totalOrders} order plays`;

  $('cmp-th-x').textContent = `${botX.name} Score`;
  $('cmp-th-y').textContent = `${botY.name} Score`;

  const oppBody = $('cmp-opp-body');
  oppBody.innerHTML = '';
  for (const row of data.perOpponent) {
    const cls = row.diff > 0 ? 'diff-pos' : (row.diff < 0 ? 'diff-neg' : 'diff-zero');
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${esc(row.opponentName)}</strong></td>
      <td class="num">${row.duels}</td>
      <td class="num">${row.scoreX}</td>
      <td class="num">${row.scoreY}</td>
      <td class="num ${cls}">${formatSigned(row.diff)}</td>
      <td class="num">${row.winsX}-${row.drawsX}-${row.lossesX}</td>
      <td class="num">${row.winsY}-${row.drawsY}-${row.lossesY}</td>
      <td class="num">${row.changedCount}</td>
    `;
    oppBody.appendChild(tr);
  }

  // Update opponent filter options
  const oppFilter = $('cmp-filter-opp');
  const prevOpp = oppFilter.value;
  oppFilter.innerHTML = '<option value="all">All opponents</option>';
  for (const opp of opponents) {
    const opt = document.createElement('option');
    opt.value = opp.id;
    opt.textContent = opp.name;
    if (opp.id === prevOpp) opt.selected = true;
    oppFilter.appendChild(opt);
  }

  renderChangedOrdersList();
}

function renderChangedOrdersList() {
  const data = state.compareData;
  if (!data) return;
  const oppFilter = $('cmp-filter-opp').value;
  const typeFilter = $('cmp-filter-type').value;

  const filtered = data.changedOrders.filter((c) => {
    if (oppFilter !== 'all' && c.opponentId !== oppFilter) return false;
    if (typeFilter === 'winner' && c.changeType === 'points') return false;
    if (typeFilter === 'points' && c.changeType !== 'points') return false;
    return true;
  });

  const maxShow = 120;
  $('cmp-changed-count').textContent = filtered.length > maxShow
    ? `Showing ${maxShow} of ${filtered.length}`
    : `${filtered.length} rows`;

  const body = $('cmp-changed-body');
  body.innerHTML = '';
  if (filtered.length === 0) {
    body.innerHTML = '<tr><td colspan="8" class="text-muted" style="text-align:center;padding:16px;">No changed orders match this filter.</td></tr>';
    return;
  }

  for (const c of filtered.slice(0, maxShow)) {
    const tagCls = c.changeType === 'winner+points' ? 'both' : (c.changeType === 'winner' ? 'winner' : '');
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${esc(c.opponentName)}</strong></td>
      <td class="num">${c.seed}</td>
      <td class="num">${c.leg}</td>
      <td class="num">#${c.orderNumber}</td>
      <td class="num">${c.size}u/${c.ceiling}</td>
      <td class="num">${esc(formatBid(c.bidX))} → ${esc(formatBid(c.bidY))}</td>
      <td><span class="change-tag ${tagCls}">${esc(c.changeType)}</span></td>
      <td>${esc(c.summary)}</td>
    `;
    body.appendChild(tr);
  }
}

// ---------- Developer Screen ----------
function refreshDeveloperExport() {
  if (!state.arenaDuel) return;
  $('dev-export-box').value = exportDuelLog(state.arenaDuel);
}

function setImportStatus(msg, isError) {
  const el = $('dev-import-status');
  el.textContent = msg;
  el.className = `status-msg ${isError ? 'err' : 'ok'}`;
}

function handleImportJson(rawText) {
  try {
    const imported = importDuelLog(rawText);
    setImportStatus(`Imported valid log (Seed ${imported.seed}, Hash ${imported.hash}). Opening Replay…`, false);
    loadReplayFromDuel(imported, findInterestingStep(flattenPlays(imported)));
    switchTab('replay');
  } catch (err) {
    setImportStatus(`Import failed: ${err.message}`, true);
  }
}

// ---------- Wire Events ----------
function wireEvents() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('arena-new-btn').addEventListener('click', () => {
    startArenaDuel($('arena-bot-x').value, $('arena-bot-y').value, $('arena-seed').value, 0);
  });
  $('arena-bot-x').addEventListener('change', () => {
    startArenaDuel($('arena-bot-x').value, $('arena-bot-y').value, $('arena-seed').value, 0);
  });
  $('arena-bot-y').addEventListener('change', () => {
    startArenaDuel($('arena-bot-x').value, $('arena-bot-y').value, $('arena-seed').value, 0);
  });
  $('arena-seed').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') startArenaDuel($('arena-bot-x').value, $('arena-bot-y').value, $('arena-seed').value, 0);
  });

  $('arena-reset-btn').addEventListener('click', () => {
    stopPlayback();
    state.arenaStep = -1;
    renderArena();
  });
  $('arena-prev-btn').addEventListener('click', () => {
    stopPlayback();
    if (state.arenaStep >= 0) {
      state.arenaStep--;
      renderArena();
    }
  });
  $('arena-next-btn').addEventListener('click', () => {
    stopPlayback();
    if (state.arenaStep < state.arenaPlays.length - 1) {
      state.arenaStep++;
      renderArena();
    }
  });
  $('arena-play-btn').addEventListener('click', togglePlayback);

  // Replay controls
  $('replay-load-btn').addEventListener('click', () => {
    const duel = runDuel(getBotById($('replay-bot-x').value), getBotById($('replay-bot-y').value), parseSeedInput($('replay-seed').value));
    loadReplayFromDuel(duel, 0);
  });
  $('replay-open-current-btn').addEventListener('click', () => {
    if (state.arenaDuel) {
      loadReplayFromDuel(state.arenaDuel, Math.max(0, state.arenaStep));
    }
  });
  $('replay-slider').addEventListener('input', (e) => {
    state.replayStep = Number(e.target.value);
    renderReplay();
  });
  $('replay-prev-btn').addEventListener('click', () => {
    if (state.replayStep > 0) {
      state.replayStep--;
      renderReplay();
    }
  });
  $('replay-next-btn').addEventListener('click', () => {
    if (state.replayStep < state.replayPlays.length - 1) {
      state.replayStep++;
      renderReplay();
    }
  });
  $('replay-leg1-btn').addEventListener('click', () => {
    state.replayStep = 0;
    renderReplay();
  });
  $('replay-leg2-btn').addEventListener('click', () => {
    state.replayStep = ORDER_COUNT;
    renderReplay();
  });

  // Compare controls
  $('cmp-run-btn').addEventListener('click', computeAndRenderCompare);
  $('cmp-bot-x').addEventListener('change', computeAndRenderCompare);
  $('cmp-bot-y').addEventListener('change', computeAndRenderCompare);
  $('cmp-filter-opp').addEventListener('change', renderChangedOrdersList);
  $('cmp-filter-type').addEventListener('change', renderChangedOrdersList);

  // Developer controls
  $('dev-refresh-export-btn').addEventListener('click', refreshDeveloperExport);
  $('dev-copy-btn').addEventListener('click', async () => {
    const text = $('dev-export-box').value;
    try {
      await navigator.clipboard.writeText(text);
      setImportStatus('Exported JSON copied to clipboard.', false);
    } catch {
      $('dev-export-box').select();
      setImportStatus('Selected JSON — press Ctrl/Cmd+C to copy.', false);
    }
  });
  $('dev-download-btn').addEventListener('click', () => {
    refreshDeveloperExport();
    const json = $('dev-export-box').value;
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `botarena-seed-${state.arenaDuel.seed}-${state.arenaDuel.hash}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
  $('dev-import-btn').addEventListener('click', () => {
    handleImportJson($('dev-import-box').value);
  });
  $('dev-import-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    $('dev-import-box').value = text;
    handleImportJson(text);
  });
}

// ---------- Boot & Screenshot Staging ----------
function boot() {
  initSelects();
  wireEvents();

  const params = new URLSearchParams(window.location.search);
  const shot = params.get('shot');
  const seedParam = params.get('seed') ?? '42';
  const seed = parseSeedInput(seedParam);

  // Default duel: Marge vs Taktik v2 on seed 42, order 16 of leg 1 revealed (stepIndex 15).
  startArenaDuel('marge', 'taktik-v2', seed, 15);

  if (shot === 'arena') {
    startArenaDuel('marge', 'taktik-v2', seed, 15);
    switchTab('arena');
  } else if (shot === 'replay') {
    const duel = runDuel(getBotById('marge'), getBotById('taktik-v2'), seed);
    const interesting = findInterestingStep(flattenPlays(duel));
    loadReplayFromDuel(duel, interesting);
    switchTab('replay');
  } else if (shot === 'leaderboard') {
    switchTab('leaderboard');
  } else if (shot === 'compare') {
    $('cmp-bot-x').value = 'taktik-v1';
    $('cmp-bot-y').value = 'taktik-v2';
    switchTab('compare');
  } else {
    // Normal interactive launch starts on Arena, order 1 revealed with Marge vs Taktik v2.
    startArenaDuel('marge', 'taktik-v2', seed, 0);
    loadReplayFromDuel(state.arenaDuel, findInterestingStep(state.arenaPlays));
  }
}

boot();
