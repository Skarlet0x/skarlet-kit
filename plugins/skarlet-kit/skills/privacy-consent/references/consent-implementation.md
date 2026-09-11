# Implementing Consent Properly

A reference for building cookie/tracking consent that actually does something. Written after finding two different non-functional implementations in my own projects.

## First, decide whether you need a banner at all

Strictly necessary cookies don't require consent under GDPR/ePrivacy: the auth session cookie, a CSRF token, a cart, a UI-state cookie remembering that the sidebar is collapsed. If that's genuinely all you have, **you do not need a consent banner**.

The right move then is not to add one "to look compliant" — it's to write the decision down:

> No analytics, advertising, or cross-site tracking cookies are used. The only cookies set are strictly necessary ones (auth session, UI state), which are exempt under GDPR Art. 6(1)(f) / ePrivacy and its national transpositions.

Put that in the privacy policy, put the reasoning in your repo docs, and revisit it the day someone asks for analytics. A written "we deliberately have no trackers" is a stronger compliance position than a banner that fakes gating.

## If you do need one: build the reader before the UI

The failure mode in both audited repos was a banner with no consumer. Avoid it by writing the consumer **first**.

```ts
// consent.ts — the single source of truth
export type ConsentCategory = 'necessary' | 'analytics' | 'marketing'

type ConsentRecord = {
  version: number          // bump when categories or policy change
  timestamp: string        // ISO — evidence of when they chose
  analytics: boolean
  marketing: boolean
}

const KEY = 'cookie-consent'
const CURRENT_VERSION = 1

export function getConsent(): ConsentRecord | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as ConsentRecord
    // A record from an older policy version is not valid consent — re-ask.
    return parsed.version === CURRENT_VERSION ? parsed : null
  } catch {
    return null
  }
}

export function hasConsent(category: ConsentCategory): boolean {
  if (category === 'necessary') return true
  return getConsent()?.[category] ?? false
}

export function setConsent(choice: { analytics: boolean; marketing: boolean }) {
  const record: ConsentRecord = {
    version: CURRENT_VERSION,
    timestamp: new Date().toISOString(),
    ...choice,
  }
  localStorage.setItem(KEY, JSON.stringify(record))
  window.dispatchEvent(new CustomEvent('consentchange', { detail: record }))
}
```

Three things this gets right that the audited implementations didn't:

- **Always an object, never a bare string.** Collapsing `{analytics: true, marketing: true}` into the string `"accepted"` throws away the granularity you just collected, and then can't be parsed back into switch state.
- **Versioned.** When you add a tracker or change the policy, bump `CURRENT_VERSION` and everyone is re-asked. Without this, consent given in 2024 silently covers whatever you add in 2026.
- **Emits an event.** Scripts loaded conditionally need to know the moment consent is granted, not just on next page load.

## Gate the loading, not the reporting

Consent has to prevent the third-party script from **loading**. Setting a "don't track" flag after the SDK is already on the page is too late — it has already made a request, and often already set a cookie.

```ts
// analytics.ts
let loaded = false

export function loadAnalyticsIfConsented() {
  if (loaded || !hasConsent('analytics')) return
  loaded = true

  const s = document.createElement('script')
  s.src = 'https://example-analytics.com/script.js'
  s.async = true
  document.head.appendChild(s)
}

// Call on app mount, and again when consent changes.
loadAnalyticsIfConsented()
window.addEventListener('consentchange', loadAnalyticsIfConsented)
```

Withdrawal is harder than granting: once the SDK is loaded you generally cannot unload it. Handle withdrawal by deleting the cookies it set and reloading the page, so the next page load simply never loads it.

## UI requirements

- **Reject must be as easy as Accept.** Same visual weight, same number of clicks, side by side. "Accept All" as a filled button next to "Manage preferences" as a faint text link is a dark pattern, and it's specifically what enforcement actions target.
- **Nothing pre-ticked.** Analytics and marketing default to `false`.
- **Dismissal must record something.** If the `X` writes nothing, the state is indistinguishable from "never asked." Either treat dismiss as "reject all" and record it, or don't offer an `X` — but never leave it silent.
- **Reachable afterwards.** A persistent "Cookie settings" link in the footer, so consent can be changed or withdrawn.
- **Keyboard accessible.** The banner is an overlay — it needs focus management, an escape route, and it must not trap keyboard users.

## Terms acceptance is a different mechanism

Cookie consent lives in the browser. Terms-of-service acceptance belongs in the **database**, on the user record:

```sql
alter table profiles
  add column terms_version    text        not null default '2026-09-01',
  add column privacy_version  text        not null default '2026-09-01',
  add column terms_accepted_at timestamptz;
```

Write these at signup, from the same submit that validates the checkbox. A checkbox that disables the submit button but never persists leaves you unable to prove any user agreed to anything.

When terms change materially, compare the stored version against current and re-prompt on next login.

## Sensitive-category consent (GDPR Article 9)

Health, biometric, precise location, sexual orientation, political/religious belief, and children's data need more than a boolean. Record, per grant:

- the **purpose** consented to, specifically — not "processing"
- the **policy version** in force at the time
- the **timestamp**
- a **withdrawal path** that works, and a record of withdrawal if used

```sql
create table consent_records (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  purpose       text not null,        -- 'medical_document_sharing'
  policy_version text not null,
  granted_at    timestamptz not null default now(),
  withdrawn_at  timestamptz
);
```

Design this at schema time. Retrofitting it means re-consenting every existing user, because you cannot retroactively prove what they agreed to.

## Verifying it works

Do this in production, in a fresh incognito window, with DevTools open — not on localhost:

1. **Before touching the banner:** Network tab shows no analytics/pixel requests; Application → Cookies shows only necessary cookies.
2. **Click Reject:** still nothing. Reload — the rejection persists and you aren't re-prompted.
3. **Click Accept:** the tracker requests now appear. *If accept and reject produce identical network traffic, the flow is not wired to anything.*
4. **Toggle one category:** analytics on / marketing off must produce different traffic from both-on.
5. **Withdraw consent:** cookies are cleared and the tracker stops loading.
6. **Diff the requests against the privacy policy.** Every host in that Network tab that isn't named in the policy is a disclosure gap — including font CDNs, geocoders, and autocomplete APIs.

Step 6 catches the third parties nobody thinks of as tracking. A `fonts.googleapis.com` stylesheet sends the visitor's IP to Google on every page load. So does a browser-side call to a geocoding or address-autocomplete API. Either disclose them by name, or self-host and remove the transfer.
