---
name: forms-validation
description: Building and reviewing forms — validation, schemas, submission, error messaging and accessible form UX. Use when creating or reviewing a form, adding validation, handling submit, wiring react-hook-form or zod, debugging a form that does not save, or when the user mentions form errors, required fields, or input validation.
---

# Forms & Validation

Forms are where correctness, accessibility and trust meet, and where the most embarrassing bugs live — because a broken form fails *silently and politely*.

## First: does the submit handler actually submit?

This is the highest-yield check here, and it has caught a real production bug. A form told users their request was confirmed and a notification sent, while making zero network requests and discarding the submission entirely. It passed review. It passed tests. Nobody noticed because the UI said success.

```bash
grep -rn "toast.success\|setSubmitted(true)\|setConfirmed(true)" src/ -B12 -A6 | grep -L "await\|fetch\|mutate\|rpc"
```

Same family, all worth checking:

- A `catch` that shows a success message, or swallows the error and continues.
- A validated field whose value is never sent.
- A checkbox that gates the submit button but is never persisted — **enforcement is not evidence**; see `privacy-consent`.
- An optimistic success with no rollback when the write fails.
- A success state set before the promise resolves.

Rule: set the success state from the resolved response, because having called the function proves nothing.

## Validate in one place, twice

One schema, used on both sides. Define it once (zod or equivalent), infer the type from it, and run it in the client for feedback and on the server for safety.

- Client validation is UX; server validation is security. Client-only validation is bypassable because the client is attacker-controlled, and server-only costs a round trip for a missing `@`.
- Parse at the boundary into a typed value, then trust the type inward. Scattered `if (!x)` checks downstream mean the boundary is not doing its job.
- Validate the *shape you store*, not the shape you display. Trim and strip formatting before validating.
- Store the value as typed, after NFC. Lowercasing, accent stripping and emoji mapping produce a derived comparison key kept separately, never the stored value; names are not lowercased. See `i18n` → `references/text-handling.md`.
- Parse decimals by locale ("1,5" is 1.5 in de/fr), since a regex guess misreads other locales.

## When to validate

- Validate on blur rather than on every keystroke. Errors appearing while someone is still typing their email is hostile.
- Once a field has errored, revalidate as they type so the error clears the moment it is fixed.
- Validate everything on submit, and move focus to the first invalid field — a user should never have to hunt for what is wrong, especially on a long form.
- Async validation (is this email taken?) is debounced, shows a pending state, and never blocks submit on a pending check.

## Error messages

- Say what is wrong **and** how to fix it. "Invalid input" is useless; "Password needs at least 8 characters" is actionable.
- Attach the error to its field. A summary at the top is a supplement, never a replacement.
- Never blame the user, and never expose internals — no stack traces, no SQL, no field names from the database.
- Server errors that map to a field go on that field; only genuinely global errors go at form level.

## Accessibility

Forms are the single most common source of accessibility failures, and the fixes are cheap:

- Every input has a real `<label>` associated by `htmlFor`/`id`. A placeholder is not a label — it vanishes on focus and is invisible to some screen readers.
- Errors are announced, not just colored red: `aria-invalid` on the field, `aria-describedby` pointing at the message, and `role="alert"` on the message container.
- Fix this in the shared error component. An error component used in dozens of places without `role="alert"` and a stable `id` is dozens of inaccessible forms — repairing the component repairs every one. This is the highest-leverage accessibility fix available in a typical codebase.
- Required fields marked in text or via `aria-required`, not by color or an asterisk alone.
- Correct `type`, `inputmode` and `autocomplete` — this is accessibility *and* it summons the right mobile keyboard.
- Fieldsets with legends for radio and checkbox groups.
- Keyboard-operable throughout; visible focus; logical tab order.

## Submission

- Disable the submit button while in flight, and guard at the handler too: the button can be re-enabled by a re-render mid-request.
- Show progress on anything slow. A frozen modal reads as a crash.
- Idempotency on anything that creates a record or charges money, so a retry cannot double it.
- On failure, keep the user's input. Clearing a form after a failed submit is the fastest way to lose a customer.
- On success: confirm clearly, then either clear or navigate — never leave it ambiguous whether it went through.
- Long or multi-step forms save a draft, so a refresh is not catastrophic.

## Mobile specifics

- `inputmode="numeric"` / `type="email"` / `type="tel"` for the right keyboard.
- Prefer bounded pickers over free numeric entry — a wheel or stepper keeps the keyboard off the screen and makes nonsense values impossible. See the mobile shell in `design-preferences`.
- Confirm the focused field is not hidden behind the keyboard, and that fixed navigation does not end up mid-screen.
- Touch targets at least 44px.

## Review checklist

- Submit handler actually performs a request, and success comes from the response.
- One schema, enforced client and server.
- Every input labelled; every error announced via `role="alert"` and `aria-describedby`.
- Focus moves to the first invalid field on submit.
- Input preserved on failure.
- Double-submit impossible.
- Loading, error and success states all designed.
