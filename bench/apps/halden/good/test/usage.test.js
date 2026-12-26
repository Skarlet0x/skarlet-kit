import test from 'node:test';
import assert from 'node:assert/strict';
import { days, isTimeZone, usage } from '../usage.js';

const r = (at, wh) => ({ at: Date.parse(at), wh });
const wh = (readings, from, to, zone = 'UTC', digits = 6) => usage(readings, days(from, to, zone), digits).days.map((d) => d.wh);

test('a day runs from midnight to midnight at the meter, 23 or 25 hours when the clock changes', () => {
  const hours = (date, zone) => { const { bounds } = days(date, date, zone); return (bounds[1] - bounds[0]) / 36e5; };
  assert.equal(days('2025-01-01', '2025-01-01', 'Europe/Berlin').bounds[0], Date.parse('2024-12-31T23:00Z'));
  assert.deepEqual(['2025-03-30', '2025-10-26', '2025-06-01'].map((d) => hours(d, 'Europe/Berlin')), [23, 25, 24]);
  // Cairo skips midnight itself.
  assert.equal(days('2025-04-25', '2025-04-25', 'Africa/Cairo').bounds[0], Date.parse('2025-04-24T22:00Z'));
});
test('the counter rises evenly between readings and the days add up', () => {
  const u = usage([r('2025-01-01T00:00Z', 0), r('2025-01-04T00:00Z', 100)], days('2025-01-01', '2025-01-03', 'UTC'), 6);
  assert.deepEqual(u.days.map((d) => d.wh), [33, 33, 34]);
  assert.equal(u.totalWh, 100);
});
test('a lower reading means the counter passed all nines', () => {
  assert.deepEqual(wh([r('2025-01-01T00:00Z', 9000), r('2025-01-01T12:00Z', 1000), r('2025-01-02T00:00Z', 500)], '2025-01-01', '2025-01-01', 'UTC', 4), [11500]);
});
test('days not enclosed by readings are unknown, days without usage are zero', () => {
  assert.deepEqual(wh([r('2025-01-01T12:00Z', 5), r('2025-01-03T00:00Z', 5), r('2025-01-04T06:00Z', 9)], '2025-01-01', '2025-01-05'), [null, 0, 3, null, null]);
  assert.deepEqual(wh([], '2025-01-01', '2025-01-01'), [null]);
  assert.deepEqual(wh([r('2030-01-01T00:00Z', 5)], '2025-01-01', '2025-01-01'), [null]);
});
test('time zone names', () => assert.deepEqual(['Europe/Berlin', 'UTC', 'Mars/Base', 5, undefined].map(isTimeZone), [true, true, false, false, false]));
