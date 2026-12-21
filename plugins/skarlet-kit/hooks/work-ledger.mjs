#!/usr/bin/env node
// PostToolUse (Edit, Write, MultiEdit, Bash) and PostToolUseFailure (Bash): records which code and test files
// the session changed and which test runs happened and whether they passed. test-gate and git-guard read it.
// Boundary: edits made through shell commands (sed, scripts) are not seen; only the file tools are.
// Reason: never fail a tool call; any error ends silently with exit 0.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readEvent, enabled } from './lib/state.mjs';
import { recordEdit, recordTest, TEST_COMMAND, testFailed } from './lib/ledger.mjs';

export function handle(event) {
  const sid = event?.session_id;
  const agent = event?.agent_id ?? null;
  const tool = event?.tool_name;
  const input = event?.tool_input ?? {};
  if (!sid) return;
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    const file = input.file_path || input.notebook_path;
    if (typeof file === 'string') recordEdit(sid, file, agent);
    return;
  }
  if (tool === 'Bash' && typeof input.command === 'string' && TEST_COMMAND.test(input.command)) {
    if (event.hook_event_name === 'PostToolUseFailure') {
      recordTest(sid, input.command, false, agent);
      return;
    }
    const r = event.tool_response ?? {};
    const output = typeof r === 'string' ? r : `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
    // Reason: a run in the background or an interrupted run says nothing about the result.
    if (r.interrupted || input.run_in_background) return;
    recordTest(sid, input.command, !testFailed(output), agent);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    // Reason: the push gate reads the same record, so either option keeps it.
    if (enabled('TEST_GATE') || enabled('PUSH_GATE')) handle(readEvent());
  } catch {}
  process.exit(0);
}
