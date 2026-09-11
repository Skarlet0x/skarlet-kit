# Abuse & bot defense

"Add a rate limit" is one layer, and it is the one attackers defeat first. A distributed attack from a thousand IPs walks straight through per-IP limiting. Layer these instead, cheapest and most effective first.

## 1. Stop trusting IP addresses

IP-only rate limiting is largely dead — residential proxies and cloud IPs are cheap and disposable.

Limit on **identity** wherever an identity exists:
- API key
- User id
- Account (across all that account's keys and sessions)

A thousand IPs behind one API key is still one bucket. Keep an IP limit as a floor for genuinely anonymous traffic, but never as the only control.

Also limit per **expensive operation**, not just per route: email sends, SMS, AI calls, file uploads, PDF generation, password reset. These cost money, and cost amplification is the point of many attacks.

## 2. Fingerprint

Attackers rotate IPs easily; rotating everything else is much harder. Track the combination of:

- User agent
- `Accept-Language` and header ordering
- TLS fingerprint (JA3/JA4)
- Request timing and inter-request intervals
- Payload shape and field ordering

The same fingerprint across many IPs is one actor. Limit or block the fingerprint rather than chasing addresses.

## 3. Behavioural signals

Humans are irregular; automation is not. Flag sessions that:

- Never pause between requests
- Hit the rate limit exactly, every time — a real user rarely touches the ceiling
- Traverse endpoints in an order no UI produces
- Have **zero failed requests** (real users mistype, back out, double-click)
- Skip the assets a browser would fetch

None of these is conclusive alone; together they are a strong score. Feed the score into the escalation below rather than blocking outright.

## 4. Challenge before blocking

A suspected bot gets a challenge, not a door slam — a false positive should cost a real user two seconds, not their session:

- Invisible CAPTCHA (score-based) as the default
- A proof-of-work challenge for expensive endpoints
- A JavaScript execution check, which many simple bots fail

Real users pass without noticing. Note that challenge services are third parties receiving user data — name them in the privacy policy (see `privacy-consent`).

## 5. Block the network, not the address

When a thousand IPs turn out to share:

- The same data centre (a cloud provider's ranges)
- The same country, where you have no users
- The same **ASN**

…then block the **ASN or range**, not the individual addresses. One rule replaces a thousand, and the list stops growing faster than you can maintain it. Be deliberate about geo-blocking — it is blunt, and it blocks travelling customers too.

## 6. Progressive penalties

Degrade rather than reject. Attackers give up on slow targets; real users barely notice:

| Score | Response |
|---|---|
| Normal | Instant |
| Suspicious | ~2s delay |
| More suspicious | ~10s delay |
| Confirmed | `429` with `Retry-After`, then block |

Always return `429` with `Retry-After` rather than a bare error — legitimate clients back off correctly, and a silent failure is indistinguishable from a bug.

## 7. Push it to the edge

A request your server never sees costs nothing. A managed WAF and DDoS protection at the CDN layer (Cloudflare, AWS WAF/Shield, or equivalent) filters volumetric attacks before they reach your origin. This is the industry default for a reason, and it is usually a configuration rather than a project.

## Authentication endpoints specifically

`login`, `signup`, `forgot-password`, `verify`, and any OTP endpoint need their own treatment:

- Rate limit per account **and** per IP — per-account stops credential stuffing against one user; per-IP stops spraying across many.
- Lock out or escalate after repeated failures, with a path back for the real owner.
- **Constant-time comparison** and identical responses for "no such user" and "wrong password", or the endpoint becomes a user-enumeration oracle.
- Same for password reset: the response must not reveal whether an address is registered.
- OTP codes expire quickly, are single-use, and are rate limited per code — otherwise they are brute-forceable.

## What to watch

Instrument this or you will not know it is happening (see `monitoring-alerting`):

- `429` rate by endpoint, and the trend
- Failed-login rate against the baseline
- Spend per expensive operation, with a budget alert
- Signups per hour, for a bot-registration wave
- The gap between challenged and blocked — mostly-blocked means the challenge is not working
