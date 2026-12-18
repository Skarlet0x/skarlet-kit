# Lessons Learned

Every item here comes from an actual audit finding in one of my own repos, generalised into the rule I want to follow next time. The 🔎 markers in [pre-deployment.md](pre-deployment.md) point back here.

---

## Legal pages describe the stack you *had*, not the stack you have

**What happened:** a privacy policy named IONOS as the host and PayPal as the payment processor. Neither was in the codebase. Meanwhile Supabase (which held every booking, client profile, and invoice), Resend (which sent every email), Google OAuth (which authenticated users), and Google Fonts (which received a visitor IP on every page load) were named nowhere.

**Why it happens:** the policy is written once, early, often adapted from a template or from a previous project, and then the stack changes underneath it. Nobody re-reads a legal page during a feature PR.

**The rule:** the privacy policy is a *dependency manifest for personal data*. Any time you add a service that receives user data — or remove one — the policy is part of that change, not a follow-up task. Walk the list explicitly at release time: host, database, auth, email, payments, fonts, maps/geocoding, AI, error monitoring.

**The subtler half:** don't over-claim either. The same policy described "analytics cookies that track anonymized usage statistics" and "marketing cookies" — neither existed. Over-disclosure isn't safe just because it's cautious; it invents obligations you aren't meeting and misdescribes your own product.

---

## A consent banner that gates nothing is worse than no banner

**What happened:** a cookie banner wrote `"accepted"` or `"declined"` to `localStorage`. A settings modal offered Necessary / Analytics / Marketing switches with Reject All / Save / Accept All. Nothing in the entire codebase ever read those values back. There were no trackers to gate in the first place.

Three separate defects in one component:
1. **Nothing downstream consumed the decision.** The switches were decorative.
2. **The granular state collapsed.** If both toggles agreed, the code discarded the object and wrote a plain string, losing the granularity it had just collected.
3. **The `X` button recorded nothing at all** — so dismissing left the state indistinguishable from "never asked."

**The rule:** consent state needs exactly one source of truth, one reader, and one writer. Before building the UI, write the function that *asks* — `hasConsent('analytics')` — and make the tracker loading depend on it. If no code calls that function, don't ship the banner. An empty promise in a compliance UI is a documented false claim, which is worse than the honest absence of one.

**The corollary:** if you genuinely have no analytics and no marketing cookies, you may not need a banner at all. Strictly necessary cookies — auth session, UI state — are exempt under GDPR/ePrivacy. Deliberately deciding "no trackers, therefore no banner" and writing that decision down is a stronger position than a banner that fakes it.

---

## Gating the submit button is not recording consent

**What happened:** a signup flow had a real Terms & Privacy checkbox, correctly validated, correctly disabling the submit button until ticked. The value was never sent to the backend. No record existed of *which version* of the terms any user accepted, or *when*.

**The rule:** enforcement and evidence are two different jobs. Persist `terms_version`, `privacy_version`, and `accepted_at` on the user record at signup. Without them you cannot answer "what did this user agree to in March?" — and that question is the entire point of collecting consent.

---

## A boolean is not Article 9 consent

**What happened:** an app handling special-category health data stored consent as plain boolean columns.

**The rule:** health data (and biometric, precise location, children's data) needs explicit consent with a recorded purpose, the policy version consented to, a timestamp, and a working withdrawal path. A `true` in a column proves none of that. Identify sensitive categories at schema-design time, because retrofitting the consent record means re-consenting every existing user.

---

## Strip sensitive fields at the view layer, not the UI layer

**What happened (done right, worth copying):** an app needed to display user ages publicly. Rather than fetching `date_of_birth` and formatting it client-side, the database views expose a derived `age` integer and omit `date_of_birth` entirely. The raw date never leaves the server.

**The rule:** if the client doesn't need the precise value, the API shouldn't return it. Deriving in the view is one line of SQL and removes a whole class of leak — including leaks through the browser devtools, API responses, and any client-side logging you forget about.

---

## Permissive RLS policies come back

**What happened:** early migrations created public `SELECT` policies letting anyone holding the public anon key read every attendee name and email attached to published records, plus an entire mailing list. Later migrations dropped them. The same class of mistake recurred several times across the migration history.

**The rule:** migration files are a *log*, not a *state*. A policy dropped in migration 12 can be reintroduced by migration 30, and reading the folder top-to-bottom won't make that obvious. Verify authorization against the live database, and treat any `USING (true)` or grant to `anon`/`public` as requiring an explicit written justification.

The deeper lesson: the UI was simultaneously telling users "your booking information will only be visible to the event organizer." The gap between what the interface promises and what the database permits is exactly where privacy incidents live.

---

## `.gitignore` does nothing for an already-committed file

**What happened:** a `.env` was tracked in git. It held only the public anon key — already shipped in the client bundle — so the severity was low, but it had been sitting on a known-issues list unfixed for months.

**The rule:** verify with `git ls-files | grep env`, not by looking at `.gitignore`. And fix low-severity hygiene items while they're still low-severity, because the file that's tracked today is the file someone adds a service-role key to next quarter.

---

## Accessibility passes on the primitive, fails at the call site

**What happened:** the shadcn `Button` component correctly implements `focus-visible:ring-*`, and accepts an `aria-label`. It doesn't supply one. The lightbox close, previous, and next buttons — the most-used controls in a public gallery — were icon-only with no accessible name at all.

**The rule:** auditing the design-system component tells you the *ceiling*, not the reality. Grep for `size="icon"` and check every instance. Same for `<img>`: the primitive can't add alt text for you.

---

## Measure contrast, because your eyes and your reviewer are both wrong

**What happened:** an audit flagged a dark theme's tiny muted uppercase labels as a likely AA failure — reasonable-sounding, based on reading OKLCH lightness values. Actually computing the ratios disproved it: `--muted-foreground` on `--background` came out at **5.01:1**, a comfortable pass. Nothing needed changing.

The same measurement pass found three *real* failures the eyeball review had missed entirely:

| Pair | Ratio | Requirement |
|---|---|---|
| `--border` / `--background` | 1.45:1 | 3:1 (non-text UI) |
| `--destructive` as text / `--background` | 3.64:1 | 4.5:1 |
| `text-muted-foreground/70` / `--background` | 3.01:1 | 4.5:1 |
| `text-muted-foreground/60` / `--background` | 2.49:1 | 4.5:1 |

**The rule:** contrast is arithmetic, so do the arithmetic. Convert the token to sRGB, compute relative luminance, compute the ratio. It takes ten minutes to write the script and it replaces an unbounded argument about whether a grey "looks fine" with a number. Sanity-check the script first — white on black must return exactly 21:1, and `#767676` on white must return ~4.54:1. If those don't come out right, your OKLCH conversion is wrong and every other number is too.

**The two things that actually bite:**

- **Opacity modifiers**, not base tokens. `text-muted-foreground/60` isn't in your CSS variables, so a token-level audit can't see it — but it's all over the components, and it composites down to well under half the required ratio. These need per-callsite fixes; there's no single variable to raise.
- **Non-text contrast.** Borders, input outlines and dividers need 3:1 and are routinely set to something barely distinguishable from the background. A form whose input borders sit at 1.45:1 has no visible field boundaries for a low-vision user, and no automated page scan will necessarily flag it.

---

## Configured test infrastructure isn't test coverage

**What happened:** a repo had `playwright.config.ts`, a `webServer` block, a browser project configured — and zero test files in `e2e/`. CI was green.

**The rule:** green CI means "nothing failed," not "something was verified." Check the count of tests actually executing. A framework installed and configured is setup work that looks like coverage from the outside.

---

## Performance failures multiply across rows, intervals, and payloads

**What happened:** one catalogue page issued a separate staff-plan query for every rendered card—up to 50 requests instead of one batch. Global notification and inbox hooks added 18 polling requests per active minute, even when users were not looking at those surfaces. Catalogue queries selected every column, including a poster field allowed to grow to several megabytes. Hashed production assets were served with `max-age=0`, while the database had both missing foreign-key indexes and a redundant index already covered by a unique constraint.

**The rule:** attach a multiplier to every performance check. Count requests for a full page, multiply polling cadence by active users, inspect the fields and bytes in list payloads, and verify cache headers on the deployed artifact. For the database, inspect live index definitions and query plans rather than adding indexes by reflex—the goal is the right index set, not the largest one.

**The deployment check:** compare the live entry-asset filename with the build, confirm immutable caching only on fingerprinted assets, verify migrations in remote history, and smoke-test at least one deep route. A successful upload proves delivery, not that the intended version and cache policy are serving.

---

## The honest inventory beats the aspirational plan

**What happened:** one repo had a genuinely excellent 346-line tiered pre-launch checklist, a 502-line manual QA doc, and CI that replays every migration against a clean database on each PR. The other had a 242-line optimization plan where every single checkbox was unticked and had been for months.

**The rule:** a checklist is useful in proportion to how honestly it's maintained. The tiered structure — "blocking for beta" vs "blocking for public launch" vs "nice to have" — is what makes a 90-item list survivable rather than paralysing. Copy that shape. And when an item has sat unchecked for two quarters, either do it or delete it; a permanent backlog item is just noise that trains you to skim the list.
