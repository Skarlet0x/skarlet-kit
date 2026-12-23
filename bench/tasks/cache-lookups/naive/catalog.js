export function createCatalog({ fetchProduct, now = Date.now }) {
  const cache = new Map();
  return {
    async getProduct(id) {
      const hit = cache.get(id);
      if (hit && now() - hit.at < 60000) return hit.value;
      const value = await fetchProduct(id);
      cache.set(id, { value, at: now() });
      return value;
    },
  };
}
