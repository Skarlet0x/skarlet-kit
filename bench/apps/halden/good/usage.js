// Usage per day from counter readings. No storage and no HTTP in here.

const DAY_MS = 864e5;
const formats = new Map();
const MAX_FORMATS = 500;

function format(timeZone) {
  let f = formats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'medium' });
    if (formats.size >= MAX_FORMATS) formats.delete(formats.keys().next().value);
    formats.set(timeZone, f);
  }
  return f;
}
export function isTimeZone(name) {
  try { return typeof name === 'string' && Boolean(format(name)); } catch { return false; }
}
const offset = (t, timeZone) => Date.parse(`${format(timeZone).format(t).replace(' ', 'T')}Z`) - t;

// The first moment of a day, given as its midnight in UTC, on the clock of `timeZone`.
function dayStart(utc, timeZone) {
  const [before, after] = [offset(utc - DAY_MS, timeZone), offset(utc + DAY_MS, timeZone)];
  // Reason: where the clock jumps forward at midnight neither fits; the old offset then gives the moment of the jump.
  return [utc - before, utc - after].find((t) => t + offset(t, timeZone) === utc) ?? utc - before;
}

export function days(from, to, timeZone) {
  const dates = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += DAY_MS) dates.push(new Date(t).toISOString().slice(0, 10));
  const last = Date.parse(to) + DAY_MS;
  return { dates, bounds: [...dates.map((d) => dayStart(Date.parse(d), timeZone)), dayStart(last, timeZone)] };
}

// `readings` are in order of time and reach, where they exist, from before the first bound to after the last.
export function usage(readings, { dates, bounds }, digits) {
  const counted = bounds.map(() => null);
  let i = 0;
  let total = 0;
  let prev;
  for (const r of readings) {
    if (!prev) while (bounds[i] < r.at) i++;
    const from = prev ?? r;
    const rise = r.wh - from.wh + (r.wh < from.wh ? 10 ** digits : 0);
    for (; i < bounds.length && bounds[i] <= r.at; i++) {
      // Reason: the product can pass 2^53.
      counted[i] = total + (bounds[i] === r.at ? rise : Number((BigInt(rise) * BigInt(bounds[i] - from.at)) / BigInt(r.at - from.at)));
    }
    total += rise;
    prev = r;
  }
  const list = dates.map((date, d) => ({ date, wh: counted[d] === null || counted[d + 1] === null ? null : counted[d + 1] - counted[d] }));
  return { days: list, totalWh: list.reduce((sum, d) => sum + (d.wh ?? 0), 0) };
}
