---
name: i18n
description: Internationalization, localization and text handling — translation keys, plurals, dates and numbers, locale routing, multilingual UI, plus Unicode normalisation, case folding, collation, grapheme and token limits, language detection, relative-date parsing, PII masking and machine translation. Use when designing, choosing, brainstorming or reviewing translations, a language switcher, locale formatting, user-text storage, comparison, search keys or truncation, or when the user mentions i18n, l10n, locale, NFC, Unicode or lang detection.
---

# Internationalization

Retrofitting i18n is far more expensive than building with it, because the work is not translating strings — it is unpicking every place where language, formatting, and layout were assumed. Decide on day one whether an app will ever be multilingual, and if the answer is *maybe*, build for it.

## References

| Working on | Read |
|---|---|
| Normalisation, casing, collation, segmentation, language ID, dates in text, PII, machine translation | `references/text-handling.md` |
| Step-by-step runs (store text, dedupe names, multilingual search, fuzzy search, language detection, dates, truncation, PII masking) | `references/playbooks-text.md` |
| Test strings for text code | `references/text-fixtures.md` |
| Search indexing and analysers | `database-design` → `references/search.md` |

## Keys

- **Name keys by meaning, not by content.** `common.nav.settings`, never `settings_label_1` and never the English string itself. A key named after its English text becomes a lie the moment the copy changes.
- Namespace by feature, mirroring your `repo-structure` layout: `booking.form.submit`, `profile.errors.emailTaken`.
- **One key per meaning, never per occurrence.** Reusing `common.save` in ten places is correct; the same word in two languages may translate differently by context, in which case the contexts genuinely differ and deserve separate keys.
- Build sentences with interpolation, not by concatenating keys: word order differs between languages and the fragments become untranslatable. Use interpolation: `booking.confirmed` with `{date}` inside, not `"Booked on " + date`.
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

- Text expands. German and Finnish commonly run 30–50% longer than English; some languages are shorter. Do not size a container to fit the English string — fixed-width buttons and single-line labels are where this breaks first.
- Test the longest language you support, not the shortest.
- Uppercase and letter-spacing amplify expansion — relevant to the tracked-uppercase treatment in `design-preferences`.
- RTL (Arabic, Hebrew) if in scope: use logical properties (`margin-inline-start`, not `margin-left`), set `dir` on the root, and mirror directional icons — a "next" chevron points the other way.
- Fonts must cover the scripts you ship. A missing glyph renders as a box, and it will not be in the language you test in.

## Locale selection and routing

- Detect from the user's preference first, then `Accept-Language`, then a default. Not from IP, because location is not language.
- An explicit switcher, with the choice persisted, that survives a reload.
- If SEO matters, locales get distinct URLs (`/de/...` or a subdomain) plus `hreflang` — a client-side-only switch leaves one indexable version.
- Language names appear in their own language: "Deutsch", not "German".

## Text handling

Detail in `references/text-handling.md`; test strings in `references/text-fixtures.md`.

- NFC on input at the boundary. NFKC only for derived keys (compare, dedupe, identifiers), because it loses distinctions in prose. Keep the as-typed value; the derived key is rebuildable.
- Compare with case folding, not `toLowerCase()`/`lower()`, since casing is locale-dependent (test İ, I, ı, ß). Do not lowercase or title-case names.
- Each text row has a BCP 47 `lang`: declared beats detected; mixed or unknown is `und`. Detection is unreliable on short strings (under about 30 characters).
- Count in the right unit: graphemes for UI, bytes for DB limits, the provider's tokenizer for LLM budgets. `.length` and `split(" ")` are none of these.
- Regex on names and words uses `\p{L}` with the `u` flag; JS `\w` and `\b` are ASCII-only.
- Definitions and aliases are language-neutral concept ids; equivalence is not decided by string similarity.
- DB collation matches the UI `Intl.Collator`, or sorted lists and keyset pagination disagree.
- Relative dates ("tomorrow") resolve against an injected date and IANA zone, output ISO 8601 validated in code and echoed for confirmation.
- Machine-translated strings are keyed by (source hash, locale, translator version), reviewed by a native speaker, and keep placeholders intact.
- Mask PII after normalising and before text reaches logs, third-party models or shared indexes.

## Review checklist

- No hardcoded user-visible strings — including `aria-label`, `alt`, `title`, toasts, and error messages.
- No string concatenation building sentences.
- Plurals, dates and numbers going through `Intl`.
- `<html lang>` switching with the locale.
- Every key present in every language file, and missing keys loud in development.
- The longest-language layout actually rendered and checked.
- User text normalised to NFC, compared by derived key, measured in the right unit, with `lang` recorded.
