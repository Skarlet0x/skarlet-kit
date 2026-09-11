---
name: privacy-consent
description: Privacy compliance, cookie/tracking consent, and legal page accuracy for apps handling personal data. Use when writing or reviewing a privacy policy or terms, implementing a cookie or consent banner, adding a third-party service that receives user data, handling health/biometric/location/children's data, implementing account deletion or data export, or when the user mentions GDPR, ePrivacy, Impressum, consent, or a data subject request.
---

# Privacy & Consent

Obligations begin the moment real personal data is processed — regardless of user count, and regardless of whether you have launched. A ten-person beta with real data is in scope.

`references/consent-implementation.md` holds working patterns with code. Read it when implementing rather than reviewing.

## The policy is a dependency manifest for personal data

This is the highest-yield rule here, and it fails in **both directions**.

**Under-disclosure.** Walk the list explicitly and name every service that receives user data: host, database, auth provider, email sender, payment processor, font CDN, maps/geocoding, autocomplete APIs, AI/model providers, error monitoring, analytics. A real policy named a host and a payment processor that were not in the codebase, while the database holding every booking and invoice, the email sender, the OAuth provider, and the font CDN receiving a visitor IP on every page load were named nowhere.

**Over-disclosure.** Do not describe "analytics cookies" and "marketing cookies" you never implemented. Over-claiming is not the cautious choice — it invents an obligation you are not meeting and misdescribes your own product.

**The rule:** adding or removing a service that touches user data is *part of that change*, not a follow-up task. Nobody re-reads a legal page during a feature PR, which is exactly why it drifts.

Also check: fonts, maps and autocomplete called directly from the browser send the user's IP to that third party on every page load. Either disclose them or self-host. Google Fonts is the usual offender.

## Consent that actually gates something

A banner that only hides itself on click is not consent — it is a documented false claim, which is worse than no banner.

**Build the reader before the UI.** Write `hasConsent('analytics')` first, make tracker loading depend on it, and only then build the banner. If no code calls that function, do not ship the banner.

Three defects found together in one real component, all worth checking for:
1. **Nothing downstream consumed the decision.** The category switches were decorative.
2. **Granular state collapsed.** When both toggles agreed, the code discarded the object and wrote a plain string, losing the granularity it had just collected.
3. **The dismiss/`X` path recorded nothing**, leaving the state indistinguishable from "never asked" — so it either re-prompts forever or silently defaults to allowed.

Requirements:
- One source of truth, one reader, one writer.
- Rejecting is as easy as accepting. No pre-ticked boxes; no "Accept All" as a button beside "Manage" as a faint link.
- Consent is withdrawable after the fact, and withdrawal takes effect.
- Non-essential trackers fire only after consent — verify in a fresh incognito window with DevTools, not on localhost.

**The corollary worth taking seriously:** if you have no analytics and no marketing cookies, you may not need a banner at all. Strictly necessary cookies — auth session, UI state — are exempt under GDPR/ePrivacy. Deliberately deciding "no trackers, therefore no banner" and writing that decision down is a stronger position than a banner that fakes it.

## Enforcement is not evidence

A Terms checkbox that correctly disables the submit button, but whose value is never sent to the backend, leaves no record of *which version* of the terms any user accepted, or *when*.

Persist on the user record at signup: `terms_version`, `privacy_version`, `accepted_at`. Without them you cannot answer "what did this user agree to in March?" — and that question is the entire point of collecting consent.

## Sensitive categories

Health, biometric, precise location, children's data, financial. A boolean is not Article 9 consent.

Required: explicit consent, a recorded **purpose**, the **policy version** consented to, a **timestamp**, and a working **withdrawal path**. A `medical_ok = true` column proves none of that.

Identify these categories at schema-design time — retrofitting a consent record means re-consenting every existing user.

## Minimize, and strip at the right layer

- Every field collected maps to a feature that uses it. Delete the rest.
- **Strip sensitive fields at the view/API layer, not the UI.** Worth copying: an app needing to display ages exposes a derived `age` integer from the database view and omits `date_of_birth` entirely, so the raw date never leaves the server. One line of SQL removes a whole class of leak — through devtools, API responses, and client-side logging you forget about.
- Retention period defined and, ideally, enforced by a job rather than a promise. It applies to derived tables, extracts and backups too.

## Legal pages

- Reachable from the footer, rendering without 404 or layout breakage.
- **No self-declared placeholders.** Grep for `placeholder`, `Lorem`, `[Company Name]`, `will define`, `will explain`, `insert`. A Terms page whose own text says "replace this before public registration" means you have no enforceable terms.
- "Last updated" reflects the current content and is consistent across pages for the same entity.
- A real, monitored contact for privacy requests.
- Impressum where the jurisdiction requires it.

## Data subject requests

Account deletion works and actually deletes or properly anonymizes — verified in production, not assumed. Data export returns what you claim it returns.
