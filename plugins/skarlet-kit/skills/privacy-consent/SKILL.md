---
name: privacy-consent
description: 'Privacy compliance for apps with personal data. Use for GDPR, privacy policies, cookie consent, new third-party services that receive user data, account deletion, data export, or sensitive data.'
---

# Privacy & Consent

Obligations begin when real personal data is processed, launched or not; a ten-person beta is in scope. Implementing consent: read `references/consent-implementation.md` (code patterns, verification steps).

## The policy is a dependency manifest for personal data

- Name every service that receives user data: host, database, auth, email, payments, fonts, maps and autocomplete, AI providers, error monitoring, analytics. In one real policy the database, email sender, OAuth provider and font CDN were missing, while a host the code did not use was listed.
- Do not disclose cookies or trackers you never implemented; that misdescribes the product.
- Adding or removing such a service updates the policy in the same change, because nobody re-reads a legal page later.
- Fonts, maps and autocomplete called from the browser send the user's IP to a third party on every page load (Google Fonts is the usual offender): disclose or self-host.

## Consent that actually gates something

With only strictly necessary cookies (auth session, UI state) no banner is needed. Prefer that, and write the decision down.

Otherwise:
- Build the reader first: tracker loading depends on `hasConsent('analytics')`, then comes the banner. A banner nothing reads is a false claim, worse than none.
- One source of truth, one reader, one writer. Store the categories as an object, never collapsed to a string.
- The dismiss/`X` path records a choice; otherwise the state looks like "never asked".
- Rejecting is as easy as accepting, nothing is pre-ticked, and withdrawal works later and takes effect.
- Verify in production in a fresh incognito window with DevTools: no non-essential request before consent.

## Enforcement is not evidence

A Terms checkbox that only gates the submit button proves nothing. Persist `terms_version`, `privacy_version` and `accepted_at` on the user record at signup.

## Sensitive categories

Health, biometric, precise location, children's and financial data need explicit consent with recorded purpose, policy version, timestamp and a working withdrawal path; a boolean is not Article 9 consent. Identify them at schema design, because retrofitting means re-consenting every user.

## Minimize, and strip at the right layer

- Every collected field maps to a feature that uses it.
- Strip sensitive fields in the view or API, not the UI: expose a derived `age` and omit `date_of_birth`.
- Define retention and enforce it with a job; it covers derived tables, extracts and backups.

## Legal pages

- Reachable from the footer and rendering; "last updated" is true and consistent across pages; a monitored privacy contact; Impressum where required.
- Grep for `placeholder`, `Lorem`, `[Company Name]`, `will define`, `will explain`, `insert`: a Terms page that calls itself a placeholder is not enforceable.

## Data subject requests

- Deletion really deletes or anonymizes, verified in production; export returns what it claims.
- Keep both complete with a test: every column that refers to a person is listed as erase, keep (with the reason) or export, a new unlisted one fails the build, and one seeded row per table is checked in the deletion and in the export.
