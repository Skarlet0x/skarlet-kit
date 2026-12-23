#!/usr/bin/env node
// The one required check. Reads the `needs` context from NEEDS and passes only when every job succeeded.
// A job may be skipped only when it is listed in MAY_SKIP (comma separated), because "skipped" is not "passed".

const needs = JSON.parse(process.env.NEEDS || '{}');
const maySkip = new Set((process.env.MAY_SKIP || '').split(',').map((s) => s.trim()).filter(Boolean));
const names = Object.keys(needs);
const bad = names.filter((n) => needs[n].result !== 'success' && !(needs[n].result === 'skipped' && maySkip.has(n)));
for (const n of names) console.log(`${bad.includes(n) ? 'FAIL' : 'ok  '} ${n}: ${needs[n].result}`);
if (!names.length) console.log('No jobs reported, so nothing was checked.');
process.exit(bad.length || !names.length ? 1 : 0);
