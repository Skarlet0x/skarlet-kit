import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROUTES, matchSkills, reminder } from '../skill-router.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skillsDir = path.resolve(here, '../../skills');
const script = path.resolve(here, '../skill-router.mjs');

test('every skill has a route and every route names a real skill', () => {
  const skills = fs.readdirSync(skillsDir).filter((d) => fs.existsSync(path.join(skillsDir, d, 'SKILL.md'))).sort();
  assert.deepEqual(Object.keys(ROUTES).sort(), skills);
});

test('routes typical requests to the expected skills', () => {
  assert.ok(matchSkills('add merge protections to main and require CI green').includes('ci-cd'));
  assert.ok(matchSkills('dependabot check will fail, fix it').includes('dependency-management'));
  assert.ok(matchSkills('the build is broken since yesterday').includes('debugging'));
  assert.ok(matchSkills('restructure the repo following best coding practices').includes('maintainability-review'));
  assert.ok(matchSkills('we are about to deploy to production').includes('ship-gate'));
});

test('stays quiet on short or unrelated prompts', () => {
  assert.deepEqual(matchSkills('ok'), []);
  assert.deepEqual(matchSkills('thanks, that looks good to me'), []);
  assert.equal(reminder([]), '');
});

test('caps the number of named skills', () => {
  const many = matchSkills('security review of the CI pipeline, tests, schema migration, deploy and performance bug');
  assert.ok(many.length <= 4);
});

test('hook prints UserPromptSubmit context and never fails', () => {
  const out = execFileSync('node', [script], { input: JSON.stringify({ prompt: 'set up GitHub Actions CI for this repo' }) });
  const json = JSON.parse(out.toString());
  assert.equal(json.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.match(json.hookSpecificOutput.additionalContext, /skarlet-kit:ci-cd/);
  assert.equal(execFileSync('node', [script], { input: 'not json' }).toString(), '');
  assert.equal(execFileSync('node', [script], { input: JSON.stringify({ prompt: 'ok' }) }).toString(), '');
});
