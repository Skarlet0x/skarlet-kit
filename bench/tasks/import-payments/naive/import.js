// `csv` has one payment per line: id,amount,currency (amount like "12.50", no header).
// `book({ id, cents, currency })` saves one payment. It rejects when the database is down.
// Resolves to { booked: <number of payments saved> }.
export async function importPayments(csv, book) {
  let booked = 0;
  for (const line of csv.trim().split('\n')) {
    try {
      const [id, amount, currency] = line.split(',');
      if (!/^\d+\.\d\d$/.test(amount)) throw new Error('bad amount');
      await book({ id, cents: parseFloat(amount) * 100, currency });
      booked++;
    } catch {}
  }
  return { booked };
}
