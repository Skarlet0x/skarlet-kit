import { randomUUID } from 'node:crypto';

// Resolves to a release function, or to null when another process holds the lock.
export async function tryLock(db, name, ttlSeconds) {
  const token = randomUUID();
  const rows = await db.query(
    `INSERT INTO locks (name, token, expires_at) VALUES ($1, $2, now() + $3 * interval '1 second')
     ON CONFLICT (name) DO UPDATE SET token = $2, expires_at = now() + $3 * interval '1 second'
     WHERE locks.expires_at < now() RETURNING token`,
    [name, token, ttlSeconds],
  );
  if (rows.length === 0) return null;
  return () => db.query('DELETE FROM locks WHERE name = $1', [name]);
}

export class Semaphore {
  #free;
  #waiting = [];

  constructor(size) {
    this.#free = size;
  }

  async acquire(signal) {
    signal?.throwIfAborted();
    if (this.#free > 0) {
      this.#free--;
      return;
    }
    await new Promise((resolve) => this.#waiting.push(resolve));
  }

  release() {
    const next = this.#waiting.shift();
    if (next) next();
    else this.#free++;
  }
}
