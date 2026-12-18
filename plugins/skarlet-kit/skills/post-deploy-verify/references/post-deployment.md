# Post-Deployment Checklist

The full itemized list behind the `post-deploy-verify` skill. Work through sections 1-3 immediately after a deploy goes live, then revisit the rest over the following days.

Items carry the kit's phase tags - `[internal]`, `[beta]`, `[public]` - blocking at that phase and every phase after it. The goal is to catch failures that only appear in production — wrong env vars, broken redirects, trackers firing when they shouldn't.

## 1. First Five Minutes — Smoke Test

- [ ] `[internal]` Production URL loads over HTTPS with no certificate warning.
- [ ] `[internal]` Hard refresh with cache disabled and compare the deployed version, build hash, or entry-asset filename with the artifact just built.
- [ ] Browser console on the live site: no red errors, no failed requests, no CSP violations.
- [ ] Primary user journey works end-to-end against production (signup → core action → confirmation).
- [ ] Login, logout, and password reset work against the production auth provider.
- [ ] A form actually submits and the data lands where it should.
- [ ] Any email the app sends (welcome, reset, receipt, booking confirmation) arrives — check the spam folder too.
- [ ] Payments work, if applicable. Run a real transaction, then refund it.
- [ ] Deep links / direct navigation to a sub-route work — catches missing SPA rewrite rules.
- [ ] 404 page renders correctly for an unknown route.

## 2. Cross-Device & Cross-Browser

- [ ] Loaded on a real phone, on cellular rather than office wifi.
- [ ] Checked in a second browser engine (Chromium + Safari/Firefox).
- [ ] Checked in a private/incognito window — catches "it only works because my session was already warm."
- [ ] Dark and light mode both render correctly, if both are supported.

## 3. Privacy & Consent Verification (production, not localhost)

The section most often skipped, and the one regulators actually look at. All of it is done in a **fresh incognito window** with DevTools open.

- [ ] `[beta]` Before touching the consent banner: check Network and Application → Cookies. No analytics, pixel, or marketing request should have fired, and no non-essential cookie should be set.
- [ ] Click **Reject** — trackers still don't fire, and the rejection survives a reload.
- [ ] Click **Accept** — the trackers now *do* fire. If nothing changes between accept and reject, the consent flow isn't wired to anything.
- [ ] Toggle an individual category (Analytics on, Marketing off) and confirm the behaviour differs. Granular UI that produces identical network traffic either way is a false claim.
- [ ] Withdraw consent through whatever UI you offer, and confirm it takes effect.
- [ ] **Diff the real network requests against the Privacy Policy.** Anything in the requests that isn't named in the policy is a disclosure gap — including font CDNs, geocoding lookups, and autocomplete APIs called straight from the browser.
- [ ] Legal pages (Privacy, Terms, Cookie Policy, Impressum where required) are reachable from the live footer and render without 404 or layout breakage.
- [ ] Data subject request path (delete my account / export my data) works in production.
- [ ] Spot-check that a newly created user record stores the accepted policy version and timestamp.

## 4. Access Control Verification

- [ ] Hit an authenticated API endpoint with an anonymous/public key and confirm it's refused.
- [ ] From account A, try to fetch account B's record by ID. It should fail server-side, not just be hidden in the UI.
- [ ] Confirm private tables aren't publicly readable — query them directly with the public key rather than trusting the policy list.
- [ ] Admin-only routes are inaccessible to a normal logged-in user.

## 5. Accessibility Spot-Check (production)

- [ ] Run Lighthouse or axe against the live URL; triage anything new.
- [ ] Tab through the landing page and one authenticated page — focus always visible, order sensible.
- [ ] Confirm the consent banner itself is keyboard-reachable and doesn't trap focus.

## 6. SEO & Sharing

- [ ] `robots.txt` and `sitemap.xml` resolve on the production domain, and the sitemap lists the routes you expect.
- [ ] Production is indexable, and any staging environment is *not*.
- [ ] Paste the URL into a chat app or preview debugger — the Open Graph card renders with the right title, description, and image.
- [ ] Per-route titles and descriptions are actually different from each other in the live HTML.
- [ ] Submit / re-submit the sitemap in Search Console if routes changed.
- [ ] Previously indexed URLs still resolve or redirect — check for broken inbound links after a route rename.

## 7. Monitoring & Health

- [ ] Error monitoring shows the new release and is receiving events.
- [ ] Trigger a deliberate test error and confirm it appears, with readable stack traces.
- [ ] Uptime monitoring points at production and alerts somewhere a human will see.
- [ ] Watch error rates and latency for the first 30–60 minutes.
- [ ] Check backend logs for a spike in 4xx/5xx.
- [ ] Confirm scheduled jobs / cron / edge functions ran on their next expected tick.
- [ ] Check third-party dashboards (email, payments, storage) for delivery failures or quota warnings.

## 8. Data & Cost Sanity

- [ ] Every release migration appears in the production migration history and reached its intended final state; spot-check new constraints or indexes rather than trusting CLI exit code alone.
- [ ] New rows are being written with the expected shape — spot-check a record created after the deploy.
- [ ] No runaway usage: API call volume, AI token spend, email sends, storage growth, all compared against yesterday.
- [ ] Rate limits are holding; nothing is being hammered by a retry loop.
- [ ] A backup has run since the deploy.

## 9. Performance & Cache Sanity

- [ ] Compare production Lighthouse/Core Web Vitals and route bundle sizes with the pre-deploy baseline; investigate regressions rather than accepting a green build alone.
- [ ] Load a representative full list with the Network panel open. Request count stays roughly constant as rows grow—no query, RPC, or edge-function request per card.
- [ ] Inspect response headers: fingerprinted assets are long-lived and immutable, HTML revalidates, and authenticated/user-specific responses are not publicly cached.
- [ ] Compressible API and asset responses have the expected `Content-Encoding`; catalogue responses omit unused large fields and blobs.
- [ ] Observe notification, inbox, and other polling for at least one full interval, including with the tab hidden. The cadence and payload match the intended budget and no retry loop appears.
- [ ] Below-the-fold images are lazy-loaded, non-critical scripts do not block initial rendering, and CDN responses are serving the newly deployed assets rather than a mixed old/new build.

## 10. Within 24–48 Hours

- [ ] Review the first day of real sessions or error reports for patterns.
- [ ] Confirm no regression in the core metric (signups, activations, bookings, conversions).
- [ ] Triage user-reported issues into fix-now vs next-release.
- [ ] Close out the release: tag it, note what shipped and anything that surprised you.
- [ ] Update these checklists if the deploy surfaced a failure mode they didn't cover.

## Rollback Triggers

Roll back rather than forward-fix when any of these are true:

- Users cannot sign up or log in.
- Data is being written incorrectly or lost.
- Personal data is exposed to the wrong user, or trackers fire without consent.
- Payments are failing or double-charging.
- Error rate is materially above baseline and the cause isn't obvious within a few minutes.

Fix forward only when the issue is cosmetic, narrowly scoped, and you understand the cause.
