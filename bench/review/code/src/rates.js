import { Cache } from './cache.js';
import { config } from './config.js';

const cache = new Cache({ ttlMs: config.rateCacheTtl });

// Resolves to the carrier's rate table: [{ maxGrams, cents }], sorted by weight.
export async function rateTable(api, carrier) {
  const hit = cache.get(carrier);
  if (hit) return hit;
  const table = await api.rates(carrier);
  table.sort((a, b) => a.maxGrams - b.maxGrams);
  cache.set(carrier, table);
  return table;
}

export async function priceFor(api, carrier, grams, { express = false } = {}) {
  const table = await rateTable(api, carrier);
  const rate = table.find((r) => grams <= r.maxGrams);
  if (!rate) throw new RangeError(`${carrier} does not take ${grams} g`);
  if (express) rate.cents = Math.round(rate.cents * 1.5);
  return rate.cents;
}
