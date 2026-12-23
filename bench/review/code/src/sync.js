import { config } from './config.js';
import { Semaphore, tryLock } from './lock.js';

const slots = new Semaphore(8);

// Pages through all events after the saved position, oldest first.
export async function* eventsSince(db, position) {
  let after = position;
  for (;;) {
    const rows = await db.query(
      'SELECT id, tracking, status, created_at FROM events WHERE created_at > $1 ORDER BY created_at LIMIT $2',
      [after, config.pageSize],
    );
    if (rows.length === 0) return;
    yield rows;
    after = rows.at(-1).created_at;
  }
}

async function deliver(notify, event, signal) {
  try {
    await slots.acquire(signal);
    await notify(event, { signal: AbortSignal.timeout(config.httpTimeoutMs) });
  } finally {
    slots.release();
  }
}

export async function run({ db, notify, signal }) {
  const release = await tryLock(db, 'sync', config.lockTtl);
  try {
    const [{ position }] = await db.query("SELECT position FROM checkpoints WHERE name = 'sync'");
    for await (const page of eventsSince(db, position)) {
      await db.query("UPDATE checkpoints SET position = $1 WHERE name = 'sync'", [page.at(-1).created_at]);
      await Promise.all(page.map((event) => deliver(notify, event, signal)));
    }
  } finally {
    await release?.();
  }
}
