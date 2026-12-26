#!/usr/bin/env node
// PostToolUse (file tools, Bash, PowerShell), PostToolUseFailure (Bash, PowerShell), SubagentStop and SessionStart:
// records when the session began, which code and test files it changed, which test runs passed, and reviews and pushes. test-gate and git-guard read it.
// Boundary: edits made through shell commands are not recorded here; lib/shell-edits.mjs finds them from git.
// Reason: never fail a tool call; any error ends silently with exit 0.

import { readEvent, enabled, isMain } from './lib/state.mjs';
import { gitCalls, pushTarget } from './lib/shell-commands.mjs';
import { recordEdit, recordPush, recordReview, recordStart, recordTest, TEST_COMMAND, testFailed } from './lib/ledger.mjs';

const SHELLS = ['Bash', 'PowerShell'];
// Reason: a reviewer of a plan or of the look has not read the code.
const REVIEWER = /^(?!.*(?:architect|design|finish)).*(?:review|audit)/i;

export function handle(event) {
  const sid = event?.session_id;
  const agent = event?.agent_id ?? null;
  const tool = event?.tool_name;
  const input = event?.tool_input ?? {};
  if (!sid) return;
  if (event.hook_event_name === 'SessionStart') {
    recordStart(sid);
    return;
  }
  if (event.hook_event_name === 'SubagentStop') {
    if (REVIEWER.test(event.agent_type ?? '')) recordReview(sid, event.agent_type, event.cwd);
    return;
  }
  if (event.hook_event_name !== 'PostToolUseFailure' && SHELLS.includes(tool) && /\bpush\b/.test(input.command ?? '')) {
    for (const call of gitCalls(input.command, event.cwd || process.cwd(), tool === 'PowerShell')) {
      if (call.verb !== 'push' || call.args.some((a) => a === '--dry-run' || a === '-n')) continue;
      const target = pushTarget(call.args);
      if (!target.deletes && !target.tagsOnly) recordPush(sid, call.dir);
    }
  }
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    const file = input.file_path || input.notebook_path;
    if (typeof file === 'string') recordEdit(sid, file, agent, event.cwd);
    return;
  }
  if (SHELLS.includes(tool) && typeof input.command === 'string' && TEST_COMMAND.test(input.command)) {
    if (event.hook_event_name === 'PostToolUseFailure') {
      recordTest(sid, input.command, false, agent, event.cwd);
      return;
    }
    const r = event.tool_response ?? {};
    const output = typeof r === 'string' ? r : `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
    // Reason: a run in the background or an interrupted run says nothing about the result.
    if (r.interrupted || input.run_in_background) return;
    recordTest(sid, input.command, !testFailed(output), agent, event.cwd);
  }
}

if (isMain(import.meta.url)) {
  try {
    // Reason: the push gate reads the same record, so any of these options keeps it.
    if (enabled('TEST_GATE') || enabled('PUSH_GATE') || enabled('REVIEW_GATE')) handle(readEvent());
  } catch {}
  process.exit(0);
}
