// `store.get(id)` resolves to the balance in whole credits (undefined for an unknown account);
// `store.set(id, balance)` saves it. The API server handles many requests at once in one process.
export function createAccounts(store) {
  let tail = Promise.resolve();
  return {
    async balance(id) {
      return store.get(id);
    },
    transfer(from, to, amount) {
      const run = tail.then(async () => {
        if (!Number.isInteger(amount) || amount <= 0) throw new Error('amount must be a positive whole number');
        if (from === to) throw new Error('accounts must differ');
        const a = await store.get(from);
        const b = await store.get(to);
        if (a === undefined || b === undefined) throw new Error('unknown account');
        if (a < amount) throw new Error('not enough credits');
        await store.set(from, a - amount);
        await store.set(to, b + amount);
      });
      tail = run.catch(() => {});
      return run;
    },
  };
}
