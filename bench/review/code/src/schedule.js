import { config } from './config.js';

// Whether customers may be messaged at this local hour (0 to 23).
export function mayNotify(hour) {
  const { from, to } = config.quietHours;
  return !(hour >= from && hour < to);
}

// The next daily report time: the same local wall-clock time on the following day.
export function nextReport(last) {
  return new Date(last.getTime() + 24 * 60 * 60 * 1000);
}

// The median delivery time in hours.
export function median(hours) {
  const sorted = [...hours].sort();
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
