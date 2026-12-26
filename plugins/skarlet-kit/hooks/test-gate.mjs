#!/usr/bin/env node
// Stop and SubagentStop: when code changed after the last passing test run, stop the agent once and ask it to
// run the tests that cover the change, or to say why none can. A second attempt to stop is let through
// (stop_hook_active, and one gate per edit), so the check can never loop.
// Reason: never fail; any error ends silently with exit 0 and the agent stops normally.

import path from 'node:path';
import { readEvent, enabled, isMain } from './lib/state.mjs';
import { untested, gateFired, markGate } from './lib/ledger.mjs';

const MAX_FILES = 6;

export function decide(event) {
  if (!event?.session_id || event.stop_hook_active) return null;
  const sub = event.hook_event_name === 'SubagentStop';
  const agent = sub ? (event.agent_id ?? null) : undefined;
  const scope = sub ? `agent:${agent}` : 'main';
  const open = untested(event.session_id, agent, sub ? undefined : event.cwd);
  if (!open || gateFired(event.session_id, scope, open.lastEdit)) return null;
  markGate(event.session_id, scope, open.lastEdit);

  const cwd = event.cwd || '';
  const names = open.files.slice(0, MAX_FILES).map((f) => (cwd && f.startsWith(cwd) ? path.relative(cwd, f) : f));
  const more = open.files.length > MAX_FILES ? ` and ${open.files.length - MAX_FILES} more` : '';
  const reason = [
    `skarlet-kit test check: code changed and no passing test run has covered it since (${names.join(', ')}${more}).`,
    open.failedAfter
      ? `The last test run after these edits failed (${open.failedAfter}). Fix the code, not the test, then run it again. If it failed on purpose or failed before your change too, run the tests that cover these files.`
      : 'Run the unit tests that cover these files now; the affected end-to-end flow runs before pushing (testing skill).',
    'If no test can cover this change (documentation, configuration, a spike the user asked for), say so and why in your reply instead. This check stops you once.',
    // Reason: only the last message is sure to be read, and an answer to this check would take the place of the report.
    'Then end with your complete report again, corrected where needed, not with an answer to this check.',
  ].join(' ');
  return { decision: 'block', reason };
}

if (isMain(import.meta.url)) {
  try {
    if (enabled('TEST_GATE')) {
      const out = decide(readEvent());
      if (out) process.stdout.write(JSON.stringify(out));
    }
  } catch {}
  process.exit(0);
}
