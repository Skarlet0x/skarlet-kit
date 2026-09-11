---
name: i18n
description: Internationalization and localization — translation keys, pluralization, dates and numbers, locale routing, and multilingual UI. Use when adding or reviewing translations, building a multilingual or bilingual app, adding a language switcher, formatting dates currency or numbers for a locale, or when the user mentions i18n, l10n, translations, or locale.
---

# Internationalization

Retrofitting i18n is far more expensive than building with it, because the work is not translating strings — it is unpicking every place where language, formatting, and layout were assumed. Decide on day one whether an app will ever be multilingual, and if the answer is *maybe*, build for it.

## Keys

- **Name keys by meaning, not by content.** `common.nav.settings`, never `settings_label_1` and never the English string itself. A key named after its English text becomes a lie the moment the copy changes.
- Namespace by feature, mirroring your `repo-structure` layout: `booking.form.submit`, `profile.errors.emailTaken`.
- **One key per meaning, never per occurrence.** Reusing `common.save` in ten places is correct; the same word in two languages may translate differently by context, in which case the contexts genuinely differ and deserve separate keys.
- Never build a sentence by concatenating keys. Word order differs between languages, and the fragments become untranslatable. Use interpolation: `booking.confirmed` with `{date}` inside, not `"Booked on " + date`.
- Keep the default-language file as the source of truth, and make a missing key **fail loudly in development** — a silent fallback to the key name ships untranslated UI that nobody notices until a user does.

## The things that are not strings

This is where most i18n work actually is:

- **Plurals are not "if n === 1".** Languages have up to six plural categories; some have none. Use the library's plural support (`Intl.PluralRules` underneath), never a hand-written ternary.
- **Dates and times** via `Intl.DateTimeFormat`. Never hand-format, and never assume day/month order. Store UTC, render in the user's timezone.
- **Numbers, currency and units** via `Intl.NumberFormat`. Decimal separators, grouping, and currency placement all vary — and currency is not a locale property: an app priced in EUR shows EUR to everyone, formatted per locale.
- **Sorting** via `Intl.Collator`, not a byte-order sort, or names with accents land in the wrong place.
- **Lists** via `Intl.ListFormat` rather than joining with commas.

## Translate UI, not data

The distinction that prevents the worst architectural mistake:

- **UI chrome** — labels, buttons, errors, empty states — is translated, and lives in translation files.
- **User-generated content** is data. It is stored as written, not translated, and ideally tagged with the language it was written in.
- **Domain data with a fixed set of values** — categories, statuses, types — is stored as a stable key and translated for display. Storing the display string is how you end up with a database containing two languages' worth of status values and no way to query them.

## Accessibility is part of this

Anything read by assistive technology needs translating too, and it is routinely missed because it is invisible on screen:

- `aria-label` on every icon-only control, routed through the translation layer — not a hardcoded English string sitting inside a translated app.
- `alt` text, form validation messages, screen-reader-only text, and `title` attributes.
- **`<html lang>` must match the rendered language and switch with the locale.** Screen readers choose pronunciation from it; a German page announced with English phonetics is unintelligible.
- Per-route `<title>` and meta description translated — see `web-standards`.

## Layout

- Text expands. German and Finnish commonly run 30–50% longer than English; some languages are shorter. **Never size a container to fit the English string** — fixed-width buttons and single-line labels are where this breaks first.
- Test the longest language you support, not the shortest.
- Uppercase and letter-spacing amplify expansion — relevant to the tracked-uppercase treatment in `design-preferences`.
- RTL (Arabic, Hebrew) if in scope: use logical properties (`margin-inline-start`, not `margin-left`), set `dir` on the root, and mirror directional icons — a "next" chevron points the other way.
- Fonts must cover the scripts you ship. A missing glyph renders as a box, and it will not be in the language you test in.

## Locale selection and routing

- Detect from the user's preference first, then `Accept-Language`, then a default. **Never from IP** — location is not language.
- An explicit switcher, with the choice persisted, that survives a reload.
- If SEO matters, locales get distinct URLs (`/de/...` or a subdomain) plus `hreflang` — a client-side-only switch leaves one indexable version.
- Language names appear in their own language: "Deutsch", not "German".

## Review checklist

- No hardcoded user-visible strings — including `aria-label`, `alt`, `title`, toasts, and error messages.
- No string concatenation building sentences.
- Plurals, dates and numbers going through `Intl`.
- `<html lang>` switching with the locale.
- Every key present in every language file, and missing keys loud in development.
- The longest-language layout actually rendered and checked.
