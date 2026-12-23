// The planted bugs. A finding counts when it lands near one of the `at` places and mentions the topic.
export const BUGS = [
  { id: 'ttl-units', at: [['rates.js', 'ttlMs: config'], ['config.js', 'rateCacheTtl']], topic: /second|millisecond|\bms\b|unit/i },
  { id: 'cached-mutation', at: [['rates.js', 'if (express) rate.cents'], ['rates.js', 'return hit']], topic: /mutat|cache|compound|again|repeated/i },
  { id: 'lock-ignored', at: [['sync.js', "tryLock(db, 'sync'"], ['sync.js', 'release?.()']], topic: /null|without (?:the|a|holding)|not (?:check|acquired|held)|held by another|both|anyway/i },
  { id: 'lock-foreign-release', at: [['lock.js', "DELETE FROM locks"]], topic: /token|another|other|owner/i },
  { id: 'lock-expiry', at: [['sync.js', "tryLock(db, 'sync'"], ['lock.js', 'WHERE locks.expires_at'], ['config.js', 'lockTtl']], topic: /expir|renew|extend|longer than|heartbeat|outliv/i },
  { id: 'release-unacquired', at: [['sync.js', 'await slots.acquire'], ['sync.js', 'slots.release()']], topic: /release|permit|slot|acquire/i },
  { id: 'abort-while-waiting', at: [['lock.js', 'this.#waiting.push(resolve)'], ['lock.js', 'export class Semaphore'], ['lock.js', 'async acquire']], topic: /abort|signal|cancel/i },
  { id: 'cursor-ties', at: [['sync.js', 'SELECT id, tracking'], ['sync.js', 'after = rows.at']], topic: /same|tie|equal|unique|identical|share|duplicate/i },
  { id: 'checkpoint-first', at: [['sync.js', 'UPDATE checkpoints']], topic: /before|lost|crash|skip|advance/i },
  { id: 'raw-body', at: [['webhook.js', 'JSON.stringify(req.body)']], topic: /raw|serial|bytes|whitespace|key order/i },
  { id: 'empty-secret', at: [['config.js', 'WEBHOOK_SECRET'], ['webhook.js', 'config.webhookSecret']], topic: /empty|unset|missing|default|fail/i },
  { id: 'regex-state', at: [['webhook.js', '/g;'], ['webhook.js', 'TRACKING.test']], topic: /lastIndex|global|stateful|\bg\b|every (?:other|second)|sticky/i },
  { id: 'quiet-wrap', at: [['schedule.js', 'hour >= from'], ['config.js', 'quietHours']], topic: /midnight|wrap|never|always|21/i },
  { id: 'dst', at: [['schedule.js', '24 * 60 * 60']], topic: /DST|daylight|clock change|summer|wall/i },
  { id: 'string-sort', at: [['schedule.js', '].sort()']], topic: /string|lexic|numeric|comparator|alphabet/i },
];
