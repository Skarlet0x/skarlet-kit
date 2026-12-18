# Pre-Deployment Checklist

The full itemized list behind the `ship-gate` skill. Originally written for web apps; the universal items apply everywhere, and the domain files in `domains/` carry what is stack-specific.

Items carry the kit's phase tags — `[internal]`, `[beta]`, `[public]` — and block at that phase **and every phase after it**. Untagged items are judgement calls. See the `ship-gate` skill for what each phase means.

Items marked 🔎 exist because a real audit of one of my own repos found that exact failure — see [lessons-learned.md](lessons-learned.md).

## 1. Build & Configuration

- [ ] `[internal]` Production build completes with no errors (`npm run build` / `bun run build`).
- [ ] TypeScript typecheck passes with no new errors (`tsc --noEmit`).
- [ ] Linter passes, or every remaining warning is deliberate and documented.
- [ ] No `console.log` / `debugger` statements left in shipped code paths.
- [ ] Source maps are either not published publicly, or you have accepted that your source is readable.
- [ ] Bundle size checked against the last release; investigate any unexpected jump.
- [ ] Dead dependencies removed from `package.json` (every dep in the manifest is actually imported).

## 2. Secrets & Environment

- [ ] `[internal]` No secrets committed to the repo — scan the diff, not just the filenames.
- [ ] 🔎 `.env` is in `.gitignore` and **not tracked by git**. Verify with `git ls-files | grep env` rather than assuming — a `.gitignore` entry does nothing for a file that was already committed.
- [ ] `[internal]` Only public-safe keys are exposed to the client bundle. Anything prefixed `VITE_`, `NEXT_PUBLIC_`, etc. is *public* — confirm each one is meant to be.
- [ ] Service-role / admin keys exist only in server-side or edge-function environments, never in client code.
- [ ] All required env vars are set in the production environment (not just locally).
- [ ] `.env.example` documents every required variable without real values.
- [ ] Rotate any key that has ever been pasted into a chat, screenshot, or public log.

## 3. Database & Backend

- [ ] `[beta]` Migrations run cleanly against a copy of production data, not just an empty dev DB. Best version of this: have CI spin up a clean database and replay every migration from zero on each PR.
- [ ] `[internal]` Row Level Security (or equivalent authorization) is enabled on every table holding user data, with policies actually tested. RLS enabled with no policy denies everything; RLS off means everything is readable.
- [ ] 🔎 `[internal]` Grep every migration for permissive policies — `USING (true)`, `FOR SELECT TO anon`, `GRANT ... TO public`. A policy like "anyone can view bookings for published events" will expose every attendee's name and email to anyone holding the public anon key.
- [ ] 🔎 Re-verify policies in the live dashboard, not just in migration files. A policy dropped in migration 12 can be silently reintroduced by migration 30; only the live state is authoritative.
- [ ] Destructive migrations (drop column, drop table, type narrowing) have a backup taken immediately before.
- [ ] A rollback path exists for this migration, and you know what it is.
- [ ] Database backups are running and you have restored one at least once.
- [ ] 🔎 Every user-generated list query is explicitly bounded and server-side paginated. Do not rely on a REST row cap, and do not calculate totals client-side over a possibly truncated result.
- [ ] 🔎 No query, RPC, signed-URL request, or edge-function call runs once per rendered row. Measure the request count for a representative full page; batch with a join, view, plural API, or `IN (...)` query.
- [ ] 🔎 Foreign keys and columns used by filters, sorts, joins, and row-level policies have deliberate indexes. Check the live query plan, and remove redundant indexes already covered by a unique or composite index.
- [ ] Serverless database access uses a pooler, with the pool sized against the database's real connection limit.
- [ ] Rate limiting exists on anything that costs money (email sends, AI calls, SMS, file uploads).
- [ ] CORS on edge/serverless functions is restricted to known origins, not `Access-Control-Allow-Origin: *`, on anything authenticated or side-effecting.

## 4. Authentication & Authorization

- [ ] Auth flows tested end-to-end: signup, login, logout, password reset, email confirmation, session expiry.
- [ ] Protected routes are enforced **server-side**, not only by hiding UI in the client.
- [ ] Users cannot read or mutate another user's records by changing an ID in a request.
- [ ] OAuth redirect URLs include the production domain.
- [ ] Account deletion works and actually deletes (or properly anonymizes) the data.

## 5. Privacy & Legal Compliance

- [ ] `[beta]` Privacy Policy and Terms of Service exist and are reachable from the footer.
- [ ] 🔎 `[beta]` No page is still a self-declared placeholder. Grep the legal routes for `placeholder`, `will define`, `will explain`, `Lorem`, `[Company Name]`, `[insert`. Shipping a Terms page whose own text says "replace this before public registration" means you have no enforceable terms at all.
- [ ] 🔎 `[beta]` **The named third parties in the policy match the actual stack.** Walk the list: hosting provider, database, auth provider, email sender, payment processor, font CDN, geocoding/lookup APIs, AI APIs. Every one that receives user data gets named; every one named must actually be in use. Policies inherited from a template routinely name a payment processor you never integrated while omitting the database that holds everything.
- [ ] 🔎 Fonts, maps, and autocomplete APIs called directly from the browser send the user's IP to that third party on every page load. Either disclose them or self-host them. Google Fonts is the usual offender.
- [ ] 🔎 **The policy doesn't over-claim either.** Don't describe "analytics cookies" and "marketing cookies" you never implemented — it invents a compliance obligation you aren't meeting and misrepresents your own product.
- [ ] "Last updated" dates reflect the current content, and are consistent across all legal pages for the same entity.
- [ ] Contact method for privacy requests is a real, monitored address.
- [ ] `[beta]` Cookie consent actually gates the trackers it claims to gate — analytics must not fire before consent. A banner that only hides itself on click is not consent.
- [ ] 🔎 If a granular consent modal offers Necessary/Analytics/Marketing toggles, something downstream must actually **read** those booleans and act on them. Writing preferences to `localStorage` that nothing ever consumes is theater, and worse than no banner at all because it's a documented false claim.
- [ ] 🔎 The dismiss/`X` path records a choice too — closing the banner without recording anything means the state is indistinguishable from "never asked," so it will re-prompt forever or silently default to allowed.
- [ ] Rejecting is as easy as accepting. No pre-ticked boxes, no "Accept All" styled as a button next to "Manage" styled as a faint link.
- [ ] Users can change or withdraw consent after the fact.
- [ ] 🔎 **Consent is recorded, not just enforced.** Store *which version* of the terms/policy was accepted and *when*, against the user record. A checkbox that gates the submit button but is never persisted leaves you unable to prove anyone agreed to anything.
- [ ] Data collection is minimised — each field collected maps to a feature that uses it. Delete the ones that don't.
- [ ] Sensitive categories (health, biometric, precise location, children's data, financial) are identified and given the extra handling their jurisdiction requires. Under GDPR Article 9, health data needs explicit consent with a recorded purpose, policy version, timestamp, and withdrawal path — a plain `medical_ok` boolean does not meet that bar.
- [ ] Sensitive fields are stripped at the view/API layer, not just hidden in the UI. Exposing a derived `age` while keeping `date_of_birth` out of every public view is the pattern to copy.
- [ ] Data retention period is defined and, ideally, enforced by a job rather than a promise.

## 6. Accessibility

- [ ] Every meaningful image has descriptive `alt` text; decorative images have `alt=""`.
- [ ] 🔎 Every icon-only button has an `aria-label` or visually-hidden text. Audit the *call sites*, not the shared primitive — a shadcn `<Button size="icon">` accepts `aria-label` but doesn't supply one, so lightbox close/next/prev arrows and toolbar trash icons are the usual misses.
- [ ] Every form input has an associated `<label>` (or `aria-label`), and errors are announced, not just coloured red.
- [ ] The whole app is operable by keyboard alone: tab order is logical, nothing is a keyboard trap, modals trap focus intentionally and restore it on close.
- [ ] Custom interactive widgets (drag handles, crop frames, sliders) have `role`, `tabIndex`, an `aria-label`, and a real `onKeyDown` — a mouse-only drag interaction is unusable without a pointer.
- [ ] Focus indicators are visible. `outline-none` is fine **only** when paired with `focus-visible:ring-*` or equivalent; bare removal is a failure.
- [ ] 🔎 Text contrast meets WCAG AA (4.5:1 body, 3:1 large text) — **computed, not eyeballed**. Verify your checker against known pairs first: white/black must be 21:1, `#767676` on white ~4.54:1.
- [ ] 🔎 Opacity modifiers are measured too. `text-muted-foreground/60` never appears in your CSS variables, so a token-level audit misses it entirely — and it typically lands near 2.5:1. These need per-callsite fixes.
- [ ] 🔎 Non-text contrast checked: borders, input outlines, dividers and focus rings need 3:1 against their background. Barely-visible input borders are the most commonly missed failure of the whole checklist.
- [ ] Semantic colours used as text (a red `--destructive` on a dark background) are checked as text, against the 4.5:1 bar.
- [ ] Colour is never the only thing conveying meaning (error states, chart series, status badges).
- [ ] Interactive elements are real `<button>` / `<a>`, not `<div onClick>`.
- [ ] Sensible heading hierarchy, and a unique descriptive `<title>` per route.
- [ ] `<html lang>` matches the actual content language, and switches with the locale on bilingual sites.
- [ ] Respects `prefers-reduced-motion` for non-essential animation.
- [ ] An automated scan (axe / Lighthouse) has been run per route — spot-checking two components and finding them clean is not an accessibility pass.

## 7. Security Headers & Transport

- [ ] HTTPS enforced; HTTP redirects to HTTPS.
- [ ] Security headers set: `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options` (or CSP `frame-ancestors`), `Permissions-Policy`.
- [ ] CSP reviewed for `'unsafe-inline'` / `'unsafe-eval'` — common in framework defaults, and worth removing via nonces or hashes when you can.
- [ ] User-generated content is escaped/sanitised before render (no unguarded `dangerouslySetInnerHTML`).
- [ ] File uploads validate type and size server-side and are stored outside the app's execution path.
- [ ] Dependency audit reviewed (`npm audit`), with known-exploitable issues fixed rather than noted.

## 8. Error Handling & Observability

- [ ] Error boundaries catch render crashes and show a recoverable UI rather than a white screen.
- [ ] Error monitoring is wired up and verified with a deliberate test error.
- [ ] Error messages shown to users don't leak stack traces, SQL, or internal IDs.
- [ ] Network failures and empty states are handled in the UI, not left as infinite spinners.
- [ ] Loading states exist for every visible async surface. Skeletons match the final layout closely enough to avoid layout shift rather than acting as generic decoration.
- [ ] Async race conditions reviewed: effects that set state after unmount, auth listeners that fire twice, double-submit on booking/payment forms.
- [ ] Logging captures enough to debug an incident, without logging personal data or tokens.

## 9. Performance

- [ ] Lighthouse run on the production build — Performance, Accessibility, Best Practices, SEO all reviewed.
- [ ] Images compressed, served in a modern format, with explicit dimensions to avoid layout shift; below-the-fold media uses native or equivalent lazy loading.
- [ ] 🔎 Cache policy is deliberate by content class: fingerprinted assets are long-lived and immutable; HTML revalidates; reusable API responses and expensive server queries are cached only where freshness and authorization allow, with explicit invalidation; user-specific responses are private or not stored.
- [ ] 🔎 Client query freshness and polling intervals are set deliberately. Multiply requests per minute by payload size and active users, and confirm background tabs do not keep hammering the backend.
- [ ] 🔎 List and API responses select only required fields. Large blobs and private fields stay out of catalogue responses, and compressible responses use transport compression.
- [ ] Input-driven requests are debounced and superseded requests are cancelled or ignored, so stale responses cannot overwrite newer results.
- [ ] Routes are code-split; the initial bundle isn't shipping the whole app.
- [ ] Production JavaScript and CSS are minified; non-critical scripts are deferred or loaded after the primary content.
- [ ] Static assets are served through the deployment platform's CDN. Add load balancing only when measured origin capacity or availability requirements justify it.
- [ ] Measured render hot paths have been profiled for avoidable re-renders; memoization is applied only where the profiler shows a meaningful cost.
- [ ] Fonts preloaded or using `font-display: swap`.
- [ ] Tested on a throttled connection and on a real mobile device.

## 10. SEO & Metadata

- [ ] 🔎 Unique `<title>` and meta description **per route**. A single global title in `index.html` means every page of an SPA is identical to a crawler.
- [ ] Open Graph and Twitter tags set, with an image that actually exists and renders when shared — check that no build-platform default branding is left in, and that the tags aren't simply absent.
- [ ] Canonical URLs set.
- [ ] `robots.txt` and `sitemap.xml` present and correct. Private routes (`/admin`, `/auth`, `/client`, password reset) are disallowed; production is indexable; staging is not.
- [ ] Sitemap generation is automated as a pre-build step rather than hand-maintained.
- [ ] Favicon and app icons present at all required sizes.

## 11. Testing

- [ ] Test suite passes.
- [ ] Critical user journeys covered end-to-end (signup → core action → payment, whatever "the point of the app" is).
- [ ] 🔎 The E2E framework is actually *running tests*. A configured Playwright setup with an empty test directory passes CI while proving nothing.
- [ ] Manually clicked through the primary flow on the built app, not just in dev mode.
- [ ] Tested logged-out, logged-in, and (if applicable) admin states.
- [ ] Checked on mobile viewport widths, not just a narrow desktop window.

## 12. Release Mechanics

- [ ] Working tree is clean and the deploy targets the intended commit.
- [ ] CI is green, and CI actually gates merges (branch protection on, or a conscious decision that it isn't).
- [ ] Version tagged / release notes written.
- [ ] You know how to roll back, and roughly how long it takes.
- [ ] Not deploying into a Friday evening or the start of a holiday unless it's a fix that can't wait.
