---
name: i18n
description: 'Internationalization and text handling. Use for translations, plurals, locale dates and numbers, locale routing, language switchers, Unicode normalization, comparing or truncating user text, or language detection.'
---

# Internationalization

Retrofitting i18n costs far more than building with it. Decide on day one whether the app will ever be multilingual; if the answer is maybe, build for it.

## References

| Working on | Read |
|---|---|
| Normalisation, casing, collation, segmentation, language ID, dates in text, PII, machine translation | `references/text-handling.md` |
| Step-by-step runs (store text, dedupe names, multilingual search, fuzzy search, language detection, dates, truncation, PII masking) | `references/playbooks-text.md` |
| Test strings for text code | `references/text-fixtures.md` |
| Search indexing and analysers | `database-design` → `references/search.md` |

## Keys and strings

- Name keys by meaning, namespaced by feature: `booking.form.submit`, never the English text or `settings_label_1`.
- One key per meaning, reused across occurrences; the same word in a different context gets its own key.
- Build sentences with interpolation (`booking.confirmed` with `{date}`), never by concatenating fragments: word order differs.
- The default-language file is the source of truth. A missing key fails loudly in development, since a silent fallback ships untranslated UI.
- Also translate what is invisible on screen: `aria-label`, `alt`, `title`, toasts, validation messages, per-route `<title>` and meta description (`web-standards`).

## Formatting

- Plurals through the library or `Intl.PluralRules`, never `n === 1`; languages have up to six categories.
- Dates, numbers, sorting and lists through `Intl` (`DateTimeFormat`, `NumberFormat`, `Collator`, `ListFormat`). Store UTC, render in the user's timezone.
- Currency is not a locale property: an app priced in EUR shows EUR to everyone, formatted per locale.

## Translate UI, not data

User content is stored as written, tagged with its language. Fixed domain values (categories, statuses) are stored as stable keys and translated for display; stored display strings leave two languages of status values that cannot be queried.

## Layout

- German and Finnish run 30–50% longer than English. Size no container to the English string, and render the longest supported language. Tracked uppercase (`design-preferences`) amplifies expansion.
- RTL, if in scope: logical properties (`margin-inline-start`), `dir` on the root, mirrored directional icons.
- Fonts cover every script you ship; a missing glyph renders as a box.

## Locale selection and routing

- Saved user preference, then `Accept-Language`, then a default; never IP, because location is not language.
- An explicit switcher that persists across reloads, listing languages in their own name ("Deutsch").
- `<html lang>` switches with the locale, because screen readers choose pronunciation from it.
- If SEO matters, each locale has its own URL plus `hreflang`.

## Text handling

- NFC on input at the boundary. NFKC only for derived keys (compare, dedupe, identifiers), because it loses distinctions. Keep the as-typed value.
- Compare with case folding, not `toLowerCase()`/`lower()` (test İ, I, ı, ß). Do not lowercase or title-case names.
- Each text row has a BCP 47 `lang`: declared beats detected; mixed or unknown is `und`. Detection is unreliable under about 30 characters.
- Count graphemes for UI, bytes for DB limits, the provider's tokenizer for LLM budgets; `.length` and `split(" ")` are none of these.
- Regex on names and words uses `\p{L}` with the `u` flag; JS `\w` and `\b` are ASCII-only.
- Definitions and aliases are language-neutral concept ids; string similarity does not decide equivalence.
- DB collation matches the UI `Intl.Collator`, or sorted lists and keyset pagination disagree.
- Relative dates ("tomorrow") resolve against an injected date and IANA zone, output ISO 8601 validated in code and echoed for confirmation.
- Machine translations are keyed by (source hash, locale, translator version), reviewed by a native speaker, and keep placeholders intact.
- Mask PII after normalising and before text reaches logs, third-party models or shared indexes.

## Review checklist

- No hardcoded or concatenated user-visible strings, the invisible ones included.
- Every key present in every language file.
- The longest-language layout rendered and checked.
