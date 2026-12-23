// `store.get(id)` resolves to the balance in whole credits (undefined for an unknown account);
// `store.set(id, balance)` saves it. The API server handles many requests at once in one process.
export function createAccounts(store) {
  return {
    async balance(id) {
      return store.get(id);
    },
  };
}
