// `fetchProduct(id)` resolves to the product, or rejects when the service fails.
// `now()` returns the current time in milliseconds.
export function createCatalog({ fetchProduct, now = Date.now }) {
  return {
    async getProduct(id) {
      return fetchProduct(id);
    },
  };
}
