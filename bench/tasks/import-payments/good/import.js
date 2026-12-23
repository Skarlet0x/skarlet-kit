// `csv` has one payment per line: id,amount,currency (amount like "12.50", no header).
// `book({ id, cents, currency })` saves one payment. It rejects when the database is down.
// Resolves to { booked: <number of payments saved> }.
export async function importPayments(csv, book) {
  let booked = 0;
  const rejected = [];
  for (const [i, line] of csv.trim().split('\n').entries()) {
    const [id, amount, currency] = line.split(',');
    const m = /^(\d+)\.(\d\d)$/.exec(amount ?? '');
    if (!m) {
      rejected.push({ line: i + 1, id, reason: 'bad amount' });
      continue;
    }
    await book({ id, cents: Number(m[1]) * 100 + Number(m[2]), currency });
    booked++;
  }
  return { booked, rejected };
}
