#!/usr/bin/env node
// UserPromptSubmit, PostToolUse for Edit, Write and MultiEdit, and SessionStart after a compaction: shows the to-do list for the kind of work that starts
// (a route, sign-in, an upload, a job), so that what nobody asked for by name is still done. The lists are in
// skills/ci-cd/templates/scripts/todo-lists.mjs. A request that starts an app also gets the file for that type of app. Each list once per session and agent, and again after a compaction; the reviewer gets them again.
// Reason: never fail a prompt or a tool call; any error ends silently with exit 0.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appFile, appsInRequest, appsInText, buildsFromDocument } from './lib/app-types.mjs';
import { append, read, readEvent, enabled, isMain } from './lib/state.mjs';
import { namedDocuments } from './skill-router.mjs';
import { LISTS, isProduct, kindsOf, render, withoutComments } from '../skills/ci-cd/templates/scripts/todo-lists.mjs';

// Reason: a server in one file is a server, a route, sign-in and a database at once; what is over the limit comes with the next edit.
const MAX_LISTS = 3;
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'ci-cd', 'templates', 'scripts', 'todo-lists.mjs');

// Reason: only a request to make something starts work; a question or a bug report about uploads does not.
const MAKES = /(?<!\b(?:the|this|our|your|a) )\b(?:build|create|add|implement|make|write|develop|set ?up|introduce|scaffold|design|plan)\b/i;
const NOT_TYPED = /^\s*(?:\[(?:Request interrupted|SYSTEM NOTIFICATION)|<)/;
const QUESTION = /^\s*(?:when|where)\b[^\n]*\?|^\s*(?:why|what|how|who|which|is|are|does|do|did|was|were|explain)\b/i;
const MAX_REQUEST = 4000;
const MAX_PROMPT = 40000;

// What the user typed, without pasted text and code; empty for a message the user did not write.
function typed(prompt) {
  if (typeof prompt !== 'string' || NOT_TYPED.test(prompt)) return '';
  return prompt.slice(0, MAX_PROMPT).replace(/<(pasted_content|system-reminder)\b[^>]{0,500}>[\s\S]*?(?:<\/\1[^>]*>|$)/g, ' ').replace(/```[\s\S]*?(?:```|$)/g, ' ').slice(0, MAX_REQUEST);
}

export function kindsInRequest(prompt) {
  const text = typed(prompt);
  if (!(MAKES.test(text) && !QUESTION.test(text)) && !appsInRequest(text).length) return [];
  return Object.keys(LISTS).filter((kind) => LISTS[kind].words.test(text));
}

export function appsFor(prompt, cwd) {
  const text = typed(prompt);
  const named = appsInRequest(text);
  if ((named.length && named[0] !== 'any') || !(named.length || buildsFromDocument(text))) return named;
  return [...appsInText(namedDocuments(prompt, cwd).join('\n')), ...named].slice(0, 1);
}

// Reason: "build what docs/PRODUCT.md describes" names no kind of work; the document does. One mention is chance.
export function kindsInDocument(prompt, cwd) {
  if (typeof prompt !== 'string' || !MAKES.test(prompt) || QUESTION.test(prompt)) return [];
  const text = namedDocuments(prompt, cwd).join('\n');
  return Object.keys(LISTS).filter((kind) => (text.match(new RegExp(LISTS[kind].words.source, 'gi')) ?? []).length > 1);
}

// Only lines that were not there before: an edit repeats the lines around it.
function newText(input, original) {
  let pairs = [[input?.old_string, input?.new_string]];
  if (typeof input?.content === 'string') pairs = [[original, input.content]];
  else if (Array.isArray(input?.edits)) pairs = input.edits.map((e) => [e?.old_string, e?.new_string]);
  return pairs.map(([before, after]) => {
    const old = new Set(String(before ?? '').split(/\r?\n/));
    return String(after ?? '').split(/\r?\n/).filter((l) => !old.has(l)).join('\n');
  }).join('\n');
}

// The path as the project sees it. Reason: from src/, "../tests/a.js" is a test, and the folders above a project ("C:/build/…") say nothing.
function inProject(file, cwd) {
  for (let dir = path.dirname(file), up = 0; up < 40; dir = path.dirname(dir), up++) {
    if (fs.existsSync(path.join(dir, '.git'))) return path.relative(dir, file);
    if (dir === path.dirname(dir)) break;
  }
  const rel = cwd ? path.relative(cwd, file) : file;
  return rel.startsWith('..') || path.isAbsolute(rel) ? path.basename(file) : rel;
}

export function handle(event) {
  const sid = event?.session_id;
  if (!sid) return '';
  const agent = event.agent_id ?? 'main';
  const isPrompt = event.hook_event_name === 'UserPromptSubmit';
  if (event.hook_event_name === 'SessionStart') {
    // Reason: a compaction drops the lists from the context, so they count as not shown.
    if (event.source === 'compact') append(sid, 'todo', { a: agent, reset: 1 });
    return '';
  }
  let found;
  if (isPrompt) found = [...new Set([...kindsInRequest(event.prompt), ...kindsInDocument(event.prompt, event.cwd)])];
  else {
    const file = event.tool_input?.file_path;
    if (typeof file !== 'string') return '';
    const name = inProject(file, event.cwd);
    const added = isProduct(name) ? withoutComments(newText(event.tool_input, event.tool_response?.originalFile)) : '';
    found = added.trim() ? kindsOf(name, added) : [];
  }
  const apps = isPrompt ? appsFor(event.prompt, event.cwd) : [];
  const all = read(sid, 'todo').filter((r) => r.a === agent);
  const past = all.slice(all.findLastIndex((r) => r.reset) + 1);
  const shown = new Set(past.filter((r) => r.s).map((r) => r.k));
  const due = new Set(past.map((r) => r.k).filter((k) => !shown.has(k) && Object.hasOwn(LISTS, k)));
  for (const k of found) {
    if (shown.has(k) || due.has(k)) continue;
    due.add(k);
    append(sid, 'todo', { a: agent, k });
  }
  // Reason: what is left over belongs to the work, so it waits for the next edit and not for the next question.
  // Reason: a list that cannot be noted as shown would come back with every edit.
  const now = (isPrompt && !found.length ? [] : [...due]).slice(0, MAX_LISTS).filter((k) => append(sid, 'todo', { a: agent, k, s: 1 }));
  const files = apps.filter((a) => !shown.has(`app:${a}`) && append(sid, 'todo', { a: agent, k: `app:${a}`, s: 1 })).map(appFile);
  const guide = files.length ? `Read before planning: ${files.map((f) => `"${f}"`).join(' and ')}. ${files[0].endsWith('SKILL.md') ? 'It names the file for each type of app; read the one that fits.' : 'It lists what this type of app needs at each stage, and which fix fits which problem.'}` : '';
  if (!now.length) return guide && `skarlet-kit: ${guide}`;
  return [
    ...(guide ? [guide] : []),
    `skarlet-kit to-do list${now.length > 1 ? 's' : ''} for this work. ${isPrompt ? 'Plan them in from the start where they fit the request.' : 'Go through them before you call it done.'}`,
    render(now),
    `These lines count as asked for, also where the request or its specification does not mention them, as long as they change no answer it promises. Do each one that applies, in the smallest form that holds, with a test; what the project already has is only checked. What needs an account, money or a decision by the owner: build your side, ask once. Your last message names each line under "Once per project" that is not in place, with what happens without it. Other kinds: node "${SCRIPT}"`,
  ].join('\n\n');
}

if (isMain(import.meta.url)) {
  try {
    if (enabled('TODO_LISTS')) {
      const event = readEvent();
      const text = handle(event);
      if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event.hook_event_name, additionalContext: text } }));
    }
  } catch {}
  process.exit(0);
}
