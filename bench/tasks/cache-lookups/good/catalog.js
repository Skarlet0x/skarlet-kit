export function createCatalog({ fetchProduct, now = Date.now, max = 1000 }) {
  const cache = new Map();
  return {
    async getProduct(id) {
      const hit = cache.get(id);
      if (hit && now() - hit.at < 60000) return hit.value;
      const entry = { at: now(), value: Promise.resolve(fetchProduct(id)) };
      cache.delete(id);
      cache.set(id, entry);
      if (cache.size > max) cache.delete(cache.keys().next().value);
      entry.value.catch(() => cache.get(id) === entry && cache.delete(id));
      return entry.value;
    },
  };
}
