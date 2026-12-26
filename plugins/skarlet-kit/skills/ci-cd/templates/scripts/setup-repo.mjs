#!/usr/bin/env node
// Protects `main` so that only a pull request with a green `ci-ok` can change it. Shows the plan; --apply does it.
//   node .github/scripts/setup-repo.mjs [--apply] [--code-owners]      run by an admin, signed in with `gh auth login`
// --code-owners also asks for one approval, and a code owner's for the paths in .github/CODEOWNERS (several people).
// Invariant: an existing ruleset is only ever tightened; what a team added to it stays.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const NAME = 'main: pull request with a green gate';
const GITHUB_ACTIONS_APP = 15368;

function gh(args, input) {
  return execFileSync('gh', args, { encoding: 'utf8', input: input ? JSON.stringify(input) : undefined, stdio: ['pipe', 'pipe', 'pipe'] });
}
const api = (method, route, body) => {
  const text = gh(['api', '-X', method, route, ...(body ? ['--input', '-'] : [])], body);
  return text.trim() ? JSON.parse(text) : null;
};

export function wantedRuleset({ ownMerge, codeOwners = false }) {
  return {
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
      { type: 'pull_request', parameters: { required_approving_review_count: codeOwners ? 1 : 0, dismiss_stale_reviews_on_push: true, require_code_owner_review: codeOwners, require_last_push_approval: false, required_review_thread_resolution: true, ...(ownMerge ? { allowed_merge_methods: ['squash'] } : {}) } },
      // Reason: naming the app stops any other token from reporting a check called ci-ok.
      { type: 'required_status_checks', parameters: { strict_required_status_checks_policy: true, do_not_enforce_on_create: false, required_status_checks: [{ context: 'ci-ok', integration_id: GITHUB_ACTIONS_APP }] } },
    ],
  };
}

function stricter(live, wanted) {
  const out = { ...live };
  for (const [k, w] of Object.entries(wanted)) {
    const l = live[k];
    if (l === undefined || l === null) out[k] = w;
    // Reason: this one switches the rule off for new branches, so false is the strict side.
    else if (k === 'do_not_enforce_on_create') out[k] = l && w;
    else if (typeof w === 'boolean') out[k] = l || w;
    else if (typeof w === 'number') out[k] = Math.max(l, w);
    else if (k === 'required_status_checks') out[k] = [...l.filter((c) => !w.some((x) => x.context === c.context)), ...w];
    // Boundary: a narrower list of merge methods may be switched off in the repository, so the live choice stays.
  }
  return out;
}

// The live ruleset with ours added: every rule, exception, approval and check that is there already stays.
export function merged(live, wanted) {
  if (!live) return wanted;
  const rules = live.rules.map((r) => {
    const w = wanted.rules.find((x) => x.type === r.type);
    return w?.parameters ? { ...r, parameters: stricter(r.parameters ?? {}, w.parameters) } : r;
  });
  const added = wanted.rules.filter((w) => !live.rules.some((r) => r.type === w.type));
  const ref = live.conditions?.ref_name ?? { include: [], exclude: [] };
  return {
    name: live.name,
    target: live.target,
    enforcement: 'active',
    bypass_actors: live.bypass_actors ?? [],
    conditions: { ...live.conditions, ref_name: { ...ref, include: [...new Set([...ref.include, ...wanted.conditions.ref_name.include])] } },
    rules: [...rules, ...added],
  };
}

function main() {
  const apply = process.argv.includes('--apply');
  const repo = JSON.parse(gh(['repo', 'view', '--json', 'nameWithOwner,defaultBranchRef,visibility,isInOrganization']));
  const slug = repo.nameWithOwner;
  // Boundary: a team's merge method is its own choice, and a squash-only rule where squash is switched off blocks every merge.
  const wanted = wantedRuleset({ ownMerge: !repo.isInOrganization, codeOwners: process.argv.includes('--code-owners') });
  const settings = { allow_squash_merge: true, allow_merge_commit: false, allow_rebase_merge: false, delete_branch_on_merge: true, allow_auto_merge: true };

  console.log(`${slug} (${repo.visibility.toLowerCase()}), branch ${repo.defaultBranchRef.name}`);
  let live = null;
  try {
    const found = api('GET', `repos/${slug}/rulesets?includes_parents=false`).find((r) => r.name === NAME);
    // Reason: the list leaves the rules out.
    if (found) live = api('GET', `repos/${slug}/rulesets/${found.id}`);
  } catch (e) {
    if (!/Upgrade to GitHub/.test(`${e.stdout}${e.stderr}`)) throw e;
    console.log('GitHub does not protect branches of a private repository on the Free plan, so nothing on GitHub would stop a red merge.');
    console.log('Options: GitHub Pro for this account, a public repository, or rely on the skarlet-kit merge check, which covers merges made through Claude Code only.');
    process.exit(3);
  }
  const next = merged(live, wanted);
  const secrets = gh(['secret', 'list', '--json', 'name', '--jq', '.[].name']).split('\n');
  console.log(`- ${live ? 'update' : 'create'} ruleset "${NAME}". It will hold:`);
  for (const r of next.rules) {
    const before = live?.rules.find((x) => x.type === r.type);
    const state = !live ? '' : !before ? ' (new)' : JSON.stringify(before.parameters) === JSON.stringify(r.parameters) ? ' (as it is)' : ` (was ${JSON.stringify(before.parameters)})`;
    console.log(`    ${r.type}${r.parameters ? ` ${JSON.stringify(r.parameters)}` : ''}${state}`);
  }
  console.log(`    who may bypass it: ${next.bypass_actors.length ? JSON.stringify(next.bypass_actors) : 'nobody'}`);
  if (repo.isInOrganization) {
    console.log('- repository settings: left alone, because this repository belongs to an organisation and they affect everyone who uses it');
    console.log('- the ruleset affects everyone too: agree it with the team before --apply. Other rulesets stay; GitHub applies the strictest of all that match');
  } else console.log(`- repository settings: ${JSON.stringify(settings)}`);
  console.log(`- review token CLAUDE_CODE_OAUTH_TOKEN: ${secrets.includes('CLAUDE_CODE_OAUTH_TOKEN') ? 'set' : `MISSING. ${repo.isInOrganization ? 'Ask an admin for the organisation\'s own Claude credential; a personal token could be read by everyone who can push here' : 'Run `claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN` and paste it there'}`}`);
  if (fs.existsSync('.github/workflows/pr-fix.yml')) console.log(`- fixer key PR_FIX_KEY: ${secrets.includes('PR_FIX_KEY') ? 'set' : 'MISSING. A deploy key with write access: `ssh-keygen -t ed25519 -f pr-fix-key` (empty passphrase), `gh repo deploy-key add pr-fix-key.pub --allow-write --title pr-fix`, `gh secret set PR_FIX_KEY` with the content of pr-fix-key, then delete both files'}`);
  if (!apply) {
    console.log('Nothing changed. Run again with --apply to do this.');
    return;
  }
  if (!repo.isInOrganization) api('PATCH', `repos/${slug}`, settings);
  const saved = live ? api('PUT', `repos/${slug}/rulesets/${live.id}`, next) : api('POST', `repos/${slug}/rulesets`, next);
  const back = api('GET', `repos/${slug}/rulesets/${saved.id}`);
  const required = back.rules.find((r) => r.type === 'required_status_checks')?.parameters.required_status_checks.map((c) => c.context);
  if (back.enforcement !== 'active' || !required?.includes('ci-ok') || back.rules.length !== next.rules.length) throw new Error('GitHub did not keep the ruleset as sent');
  console.log(`Active: ${back._links?.html?.href ?? saved.id}. Prove it with a pull request that breaks a test.`);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
