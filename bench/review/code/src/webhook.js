import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';

const TRACKING = /^[A-Z]{2}\d{9}[A-Z]{2}$/g;

export function verify(req) {
  const expected = createHmac('sha256', config.webhookSecret).update(JSON.stringify(req.body)).digest('hex');
  const given = String(req.headers['x-signature'] ?? '');
  return given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export function parseEvents(body) {
  return body.events.filter((e) => TRACKING.test(e.tracking)).map((e) => ({
    tracking: e.tracking,
    status: e.status,
    at: new Date(e.at),
  }));
}
