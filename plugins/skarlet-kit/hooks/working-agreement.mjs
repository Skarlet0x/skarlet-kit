#!/usr/bin/env node
// SessionStart: gives Claude the working agreement in working-agreement.md: autonomous delivery, steered by outcome.
// Reason: a plugin cannot ship a CLAUDE.md, and an autonomous run needs its rules in context from the first turn.
// Reason: never fail a session start; any error ends silently with exit 0.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { enabled } from './lib/state.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

export function rules() {
  return fs.readFileSync(path.join(here, 'working-agreement.md'), 'utf8').trim();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (enabled('WORKING_AGREEMENT')) {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: rules() } }));
    }
  } catch {}
  process.exit(0);
}
