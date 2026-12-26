// Duel log export and import helpers for BotArena.
// Ensures JSON round-trips preserve canonical content and integrity hash.

import { LOG_SCHEMA, ORDER_COUNT, hashDuelLog } from './engine.js';

/**
 * Serialize a duel log object to formatted JSON string.
 * Recomputes the hash if missing so exports are always self-verifying.
 */
export function exportDuelLog(duel) {
  if (!duel || typeof duel !== 'object') {
    throw new Error('Cannot export: expected a duel log object.');
  }
  const normalized = {
    ...duel,
    schema: duel.schema || LOG_SCHEMA,
  };
  normalized.hash = hashDuelLog(normalized);
  return JSON.stringify(normalized, null, 2);
}

/**
 * Parse and validate an exported duel log JSON string (or already-parsed object).
 * Returns the validated duel object with verified hash. Throws descriptive Error on invalid input.
 */
export function importDuelLog(input) {
  let data;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input);
    } catch (err) {
      throw new Error(`Invalid JSON: ${err.message}`);
    }
  } else if (input && typeof input === 'object') {
    data = structuredClone(input);
  } else {
    throw new Error('Import expects a JSON string or duel log object.');
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Duel log must be a JSON object.');
  }
  if (data.schema !== LOG_SCHEMA) {
    throw new Error(`Unsupported log schema: expected "${LOG_SCHEMA}", got "${String(data.schema)}".`);
  }
  if (data.seed === undefined || data.seed === null) {
    throw new Error('Duel log is missing "seed".');
  }
  if (!data.bots || !data.bots.X || !data.bots.Y || !data.bots.X.name || !data.bots.Y.name) {
    throw new Error('Duel log is missing bot metadata (bots.X / bots.Y).');
  }
  if (!Array.isArray(data.orders) || data.orders.length !== ORDER_COUNT) {
    throw new Error(`Duel log must contain exactly ${ORDER_COUNT} orders.`);
  }
  if (!Array.isArray(data.legs) || data.legs.length !== 2) {
    throw new Error('Duel log must contain exactly 2 legs.');
  }
  for (let i = 0; i < 2; i++) {
    const leg = data.legs[i];
    if (!leg || !Array.isArray(leg.plays) || leg.plays.length !== ORDER_COUNT) {
      throw new Error(`Leg ${i + 1} must contain exactly ${ORDER_COUNT} order plays.`);
    }
  }
  if (!data.totals || typeof data.totals.X !== 'number' || typeof data.totals.Y !== 'number') {
    throw new Error('Duel log is missing numeric totals (totals.X / totals.Y).');
  }

  const computedHash = hashDuelLog(data);
  if (typeof data.hash === 'string' && data.hash !== computedHash) {
    throw new Error(`Hash mismatch: file claims "${data.hash}", computed "${computedHash}".`);
  }
  data.hash = computedHash;
  return data;
}
