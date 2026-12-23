#!/usr/bin/env node
// Protects `main` so that only a pull request with a green `ci-ok` can change it. Shows the plan; --apply does it.
//   node .github/scripts/setup-repo.mjs [--apply]      run by an admin of the repository, signed in with `gh auth login`

import { execFileSync } from 'node:child_process';

const NAME = 'main: pull request with a green gate';
const GITHUB_ACTIONS_APP = 15368;
const apply = process.argv.includes('--apply');

function gh(args, input) {
  return execFileSync('gh', args, { encoding: 'utf8', input: input ? JSON.stringify(input) : undefined, stdio: ['pipe', 'pipe', 'pipe'] });
}
const api = (method, route, body) => {
  const text = gh(['api', '-X', method, route, ...(body ? ['--input', '-'] : [])], body);
  return text.trim() ? JSON.parse(text) : null;
};

const repo = JSON.parse(gh(['repo', 'view', '--json', 'nameWithOwner,defaultBranchRef,visibility,isInOrganization']));
const slug = repo.nameWithOwner;
// Boundary: a team's merge method is its own choice, and a squash-only rule where squash is switched off blocks every merge.
const ownMerge = !repo.isInOrganization;
const ruleset = {
  name: NAME,
  target: 'branch',
  enforcement: 'active',
  bypass_actors: [],
  conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
  rules: [
    { type: 'deletion' },
    { type: 'non_fast_forward' },
    ...(ownMerge ? [{ type: 'required_linear_history' }] : []),
    // Reason: nobody can approve their own pull request, so the independent review is the `review` job inside ci-ok.
    { type: 'pull_request', parameters: { required_approving_review_count: 0, dismiss_stale_reviews_on_push: true, require_code_owner_review: false, require_last_push_approval: false, required_review_thread_resolution: true, ...(ownMerge ? { allowed_merge_methods: ['squash'] } : {}) } },
    // Reason: naming the app stops any other token from reporting a check called ci-ok.
    { type: 'required_status_checks', parameters: { strict_required_status_checks_policy: true, do_not_enforce_on_create: false, required_status_checks: [{ context: 'ci-ok', integration_id: GITHUB_ACTIONS_APP }] } },
  ],
};
const settings = { allow_squash_merge: true, allow_merge_commit: false, allow_rebase_merge: false, delete_branch_on_merge: true, allow_auto_merge: true };

console.log(`${slug} (${repo.visibility.toLowerCase()}), branch ${repo.defaultBranchRef.name}`);
let existing;
try {
  existing = api('GET', `repos/${slug}/rulesets`).find((r) => r.name === NAME);
} catch (e) {
  if (!/Upgrade to GitHub/.test(`${e.stdout}${e.stderr}`)) throw e;
  console.log('GitHub does not protect branches of a private repository on the Free plan, so nothing on GitHub would stop a red merge.');
  console.log('Options: GitHub Pro for this account, a public repository, or rely on the skarlet-kit merge check, which covers merges made through Claude Code only.');
  process.exit(3);
}
const secrets = gh(['secret', 'list', '--json', 'name', '--jq', '.[].name']).split('\n');
console.log(`- ${existing ? 'update' : 'create'} ruleset "${NAME}": pull request, green ci-ok on an up-to-date branch, resolved threads, ${ownMerge ? 'squash only, ' : ''}no force push`);
if (repo.isInOrganization) {
  console.log('- repository settings: left alone, because this repository belongs to an organisation and they affect everyone who uses it');
  console.log('- the ruleset affects everyone too: agree it with the team before --apply. Existing rules stay; GitHub applies the strictest of all that match');
} else console.log(`- repository settings: ${JSON.stringify(settings)}`);
console.log(`- review token CLAUDE_CODE_OAUTH_TOKEN: ${secrets.includes('CLAUDE_CODE_OAUTH_TOKEN') ? 'set' : `MISSING. ${repo.isInOrganization ? 'Ask an admin for the organisation\'s own Claude credential; a personal token would let colleagues\' pull requests use your subscription' : 'Run `claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN` and paste it there'}`}`);
if (!apply) {
  console.log('Nothing changed. Run again with --apply to do this.');
  process.exit(0);
}
if (!repo.isInOrganization) api('PATCH', `repos/${slug}`, settings);
const saved = existing ? api('PUT', `repos/${slug}/rulesets/${existing.id}`, ruleset) : api('POST', `repos/${slug}/rulesets`, ruleset);
const back = api('GET', `repos/${slug}/rulesets/${saved.id}`);
const required = back.rules.find((r) => r.type === 'required_status_checks')?.parameters.required_status_checks.map((c) => c.context);
if (back.enforcement !== 'active' || !required?.includes('ci-ok')) throw new Error('GitHub did not keep the ruleset as sent');
console.log(`Active: ${back._links?.html?.href ?? saved.id}. Prove it with a pull request that breaks a test.`);
