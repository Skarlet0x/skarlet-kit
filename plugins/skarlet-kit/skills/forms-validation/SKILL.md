---
name: forms-validation
description: 'Forms: schemas, validation, submission and error messages. Use when building or reviewing a form, wiring react-hook-form or zod, or debugging a form that does not save.'
---

# Forms & Validation

## First: does the submit handler actually submit?

A production form once confirmed a request and a notification while making no network call; it passed review and tests because the UI said success. Read each hit for an awaited request:

```bash
grep -rnE "toast.success|setSubmitted\(true\)|setConfirmed\(true\)" src/ -B12 -A6
```

Set the success state from the resolved response. Same family:
- a `catch` that shows success, or swallows the error and continues
- a validated field whose value is never sent
- a checkbox that gates submit but is never persisted: enforcement is not evidence (`privacy-consent`)
- an optimistic success with no rollback

## Validate

- One schema (zod or equivalent), types inferred from it, run on the client for feedback and on the server for safety. Parse at the boundary, then trust the type inward.
- Validate the shape you store: trim and strip formatting first. Store text as typed, after NFC; lowercased or accent-stripped forms are separate comparison keys, and names are not lowercased (`i18n` → `references/text-handling.md`).
- Parse decimals by locale: "1,5" is 1.5 in de/fr.
- Validate on blur; once a field has errored, revalidate as they type. On submit validate everything and focus the first invalid field.
- Async checks (is this email taken?) are debounced, show a pending state, and never block submit while pending.

## Errors and accessibility

- Say what is wrong and how to fix it, on the field; a summary only supplements. Server errors that map to a field go on that field. No stack traces, SQL or database field names.
- Fix the shared error component first; it repairs every form: `role="alert"` and a stable `id` on the message, `aria-invalid` and `aria-describedby` on the field.
- Every input has a real `<label>` (a placeholder is not one); radio and checkbox groups have a fieldset and legend; required is marked in text or `aria-required`, not by color or an asterisk alone.
- Correct `type`, `inputmode` and `autocomplete`, which also bring up the right mobile keyboard.

## Submission

- Block double submit in the handler as well as on the button: a re-render can re-enable the button mid-request.
- Anything that creates a record or charges money is idempotent, so a retry cannot double it.
- Show progress on anything slow. On failure keep the user's input; on success confirm, then clear or navigate.
- Long or multi-step forms save a draft that survives a refresh.

## Mobile

- Prefer bounded pickers (wheel, stepper) over free numeric entry: no keyboard, no nonsense values. See the mobile shell in `design-preferences`.
- The focused field is not hidden behind the keyboard, and fixed navigation does not end up mid-screen.
- Touch targets at least 44px.
