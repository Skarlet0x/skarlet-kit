# Text handling: Unicode, normalisation, case, segmentation, language, dates, PII

Gates: `SKILL.md` Text handling. Playbooks: `playbooks-text.md`. Search: `database-design` → `references/search.md`. Fixtures: `text-fixtures.md`.

## Core model
- Three layers per text field: **as-typed** (NFC, never otherwise altered), **derived keys** (match/sort/search; rebuildable), **metadata** (`lang` BCP 47, source, normaliser version). Derived key = function of (as-typed, key_version). Store `key_version` or rebuild by migration when the function changes.
- Three units, kept apart: **graphemes** (UI length, cursor, truncation for display), **bytes/code units** (DB limits, wire, index row limits), **tokens** (LLM budgets, provider tokenizer only). `.length`, `len()`, `substring`, `[:n]` are code-unit or code-point counts, not any of these.
- Task decides normalisation: fold case for IR/ASR/dedupe; avoid it for NER, sentiment, names display, MT (US vs us) (J&M ch2 §2.6). So derive per use, non-destructively.

## Normalisation forms
| Form | Use | Avoid for |
|---|---|---|
| NFC | storage, interchange, as-typed canonical form | n/a |
| NFD | accent stripping (decompose, drop Mn), per-mark processing | storage |
| NFKC | derived keys: compare, dedupe, identifiers, search keys | stored display value; arbitrary prose (loses sub/superscript, ligature, fullwidth, ² vs 2, ™ distinctions) |
| NFKD | NFKC + accent strip pipelines | storage |
- Normalise both sides before compare; compare binary after. Not closed under concatenation: renormalise after joining strings.
- Stable for assigned code points across versions; unassigned ones may change later. Rebuild keys if you must support brand-new scripts (UAX #15).
- NFC does not fix: homoglyphs (Cyrillic а vs Latin a), zero-width chars, bidi controls, variation selectors. Handle at identifier boundary: confusable check (UTS #39), reject/strip Cf chars (ZWSP U+200B, BOM U+FEFF, bidi overrides U+202A-202E, U+2066-2069) in names/usernames/slugs. Keep ZWJ/ZWNJ where scripts need them (Indic, Persian) and in emoji sequences.
- Normalise at the trust boundary (API input, import), once. Re-normalising on read hides bugs.
- Unicode scalar validity: reject lone surrogates and invalid UTF-8 at the boundary; U+0000 breaks some DBs (Postgres text rejects NUL) - strip or reject explicitly.

## Case and comparison
- `lower()`/`toLowerCase()` is wrong for comparison. Use **case folding** (full folding: ß→ss, ſ→s, ﬁ→fi). Locale-free fold for keys; locale-sensitive casing only for display (Turkish/Azeri İ↔i, I↔ı; Lithuanian; Greek final sigma).
- Fixture set: İ I ı i ß ẞ SS ς σ Σ ﬁ. Turkish: `"I".toLowerCase()` under tr gives ı; `"i".toUpperCase()` gives İ. Server locale leaking into casing = classic prod-only bug.
- Equality for names/emails: casefold(NFKC(trim(x))) as key; emails: domain case-insensitive, local part treated as case-sensitive by spec but folded in practice (decide, document; folding the local part must not reject a valid address).
- Sorting: locale collation (ICU/CLDR; `Intl.Collator`), not code-point order. Collator options matter: sensitivity (base/accent/case/variant), numeric (“item2” < “item10”), caseFirst, ignorePunctuation. DB collation and UI collator must match or sorted lists and keyset pagination disagree. On Postgres: ICU collations (nondeterministic ones allow accent/case-insensitive equality but disable some index/LIKE features); `C`/binary for machine keys; DB collation changes after OS/ICU upgrade corrupt btree order - `REINDEX` after collation version bump, check recorded collation version.
- Keyset pagination needs a total order: add unique tiebreaker (id) after the collated column.
- Locale-aware number parse: "1,5" = 1.5 in de/fr, 1500 or error in en. Parse by locale, validate with round-trip format; regex guessing such as `\d+[.,]\d+` misreads locales (J&M ch2).

## Segmentation
- Whitespace is not a word boundary: zh/ja/th/lo/km/my have none; clitics, apostrophes (O'Neil, l'homme), hyphens, hashtags, currency, abbreviations break naive tokenisers (J&M ch2; Vajjala ch2, ch8, ch10). Use `Intl.Segmenter` (grapheme/word/sentence, UAX #29, dictionary for CJK/Thai) or ICU BreakIterator. UAX #29 defaults still fail on "Mr. Jones" and tailoring; abbreviation list per language for sentence splits.
- Grapheme rules change by Unicode version (ZWJ emoji, Indic conjuncts): a count in one runtime may differ in another. Treat grapheme count as a UI limit; storage limits count bytes.
- Social/informal text: default tokenisers split @mentions/hashtags; 10-20% new tokens per month; map emoji to meaning for analysis rather than delete (Vajjala ch8). Keep emoji in as-typed.
- Order of preprocessing: lemmatise/POS before lowercasing/stop-word removal; no stop-word removal for extraction or phrase/title search (Vajjala ch2; J&M ch14).
- Regex: JS `\w`,`\b` ASCII-only; use `\p{L}\p{M}\p{N}` with `u` (or `v`) flag. Python `re` `\w` is Unicode but `\b` edge cases and no `\p{}` (use `regex` module). Case-insensitive `/i` with `u` uses simple folding. Write regex from positive and negative test cases (precision vs recall, J&M ch2.1.3).

## Length, truncation, limits
- UI max length: grapheme count via Segmenter. DB column/index limits: bytes (UTF-8: 1-4 B/char; `varchar(n)` in Postgres counts chars, btree row limit counts bytes). API/protocol limits: state unit in schema.
- Truncate on grapheme boundary, then append ellipsis; do not slice mid-surrogate/mid-ZWJ/mid-combining sequence; for byte limits cut at code-point boundary then back off to grapheme boundary. Truncation of RTL: add isolates (U+2068..2069) or `dir=auto` when interpolating user text into UI.
- LLM budgets: provider tokenizer (or its count endpoint). chars/4 is an English-only estimate; non-Latin and low-resource languages cost several times more tokens (Pai ch2/5; J&M ch13). Budget per language; cap per request; assert chunk ≤ embedder window (silent truncation, J&M ch14).

## Language identification and tagging
- `lang` column = BCP 47 (`pt-BR`, `zh-Hant`, `sr-Latn`), canonicalise on write. Precedence: **declared (user/UI/locale/content-language header) > detected > default**. Mixed or unknown = `und`, `mul` for known multi-language. Store `lang_source` (declared|detected|default) and score.
- Detectors fail on short strings (<~20-30 chars), code-switching, transliteration (Hinglish, romanised Arabic), names, URLs: confident wrong answers ("I love you too." → Slovak 0.86, Pai ch2). Avoid gating behaviour or routing on detection for short input; use script detection (Unicode script property) as a cheaper first signal; threshold + fallback to declared; detect on the longest field, not each fragment.
- Test set per language with real short strings; report confusion for close pairs (no/da/sv, es/pt/ca, hr/sr/bs, ms/id).
- `<html lang>`/`lang` attrs per user-content block when language differs from UI. Search config selection reads this column.

## Dates and times in text
- Extraction easy, normalisation hard (Vajjala ch5; J&M ch20 §20.7). Relative expressions ("tomorrow", "next Friday", "the weekend", "in 2 weeks") need an **anchor**: injected `now` instant + IANA zone (+ locale for day-first/week-start). Reading the clock inside the parser makes results untestable and zone-dependent.
- Output ISO 8601: dates `YYYY-MM-DD`, instants with offset or `Z` plus the zone id if wall-clock intent matters, durations `PnW`, intervals `start/end`. Store: UTC instant for happened/scheduled-once events; local date + zone id for future wall-clock intents (alarms, meetings: tz rules change); date-only for birthdays/deadlines.
- "Next Friday" is ambiguous (this week's vs following): decide a rule, document, test, and echo the resolved absolute date for user confirmation before side effects.
- False positives: "1984", "May", "Sunday Bloody Sunday", "March" as verb. Ambiguous numeric `03/04/05`: parse by locale or ask; a silent US default misreads other locales.
- Resolution method: dedicated parser (rules/modulo arithmetic) first; LLM only for hard cases, with anchor+zone in prompt, JSON schema output, then **validate in code** (parse, range, not-in-past if required) and confirm. Dates from LLM without anchor are wrong ~by construction.
- DST traps: nonexistent local times (spring gap) and repeated times (fall); "midnight" and "end of day" at zone boundaries; "9am daily" across DST = wall-clock recurrence, not +24h. Test at 23:59/00:01, DST transitions, month/year end, leap day, week start (Mon vs Sun), non-Gregorian calendars if in scope.
- Evaluate span+value: partial span match counts FP and FN (J&M ch11/17); report precision by sampling outputs, recall only vs labelled set (J&M ch20).

## PII in free text
- Detect → classify → act (mask | tokenise | drop). Order: normalise (NFKC key, strip zero-width) **before** detection or evasions (fullwidth digits, ZWSP inside numbers) slip through.
- Layers: (1) regex + checksum for structured IDs (card Luhn, IBAN mod-97, national IDs, phone via libphonenumber-style parse with region), (2) gazetteers/context rules, (3) NER model for names/addresses/orgs (span-level metrics), (4) human sample audit. Regex alone misses names; NER alone misses formats. Precision matters too: over-masking destroys utility ("Will" the name vs verb).
- Mask irreversibly for logs/analytics/training/hosted LLM prompts; reversible tokenisation (vault, placeholder `<PERSON_1>` with stable mapping per document) only when output must be re-hydrated. Keep mapping out of the prompt and logs. Same entity = same placeholder inside a document, different across tenants.
- Boundaries to mask at: before logging, before sending to a third-party model/API, before embedding/indexing into shared stores, before fixtures/exports. Retrieval chunks sent to hosted LLMs are PII egress too (J&M ch14.3.1).
- Free text field leaks: error messages echoing input, URLs/querystrings, file names, image EXIF, transcripts. Consent/retention for training text (J&M ch10, ch15).
- Measure: labelled set per entity type and per language; recall is the safety metric (missed PII), precision the utility metric; report per type and per language/script (non-English lags). Re-run after tokenizer/normaliser change.

## Machine-translated and multilingual content
- Cache key (source_hash, target_locale, translator_id+version, glossary_version). Translate ahead of time, since runtime translation is slow, unreviewed and unreproducible. Review state per row (machine|reviewed|approved).
- Review = native post-edit; score adequacy and fluency separately; track edit distance as the error signal (J&M ch13 §13.6). chrF for regression of one pipeline only; BLEU tokenisation-sensitive.
- Supply gender, formality, context note, glossary, max length, placeholder list in the prompt; neutral phrasing where source languages are gender-neutral (stereotype defaults, J&M ch13.7). Placeholders `{name}` and ICU plural syntax must survive: assert set equality of placeholders source vs target; no concatenation (see `SKILL.md`).
- High-stakes text (legal, medical): abstain/flag instead of auto-publish.
- Aliases/synonyms across languages: language-neutral concept id, per-language labels; equivalence is not decided by string similarity (Alexopoulos ch13). Add an alias only after before/after diff on fixed queries; disable rather than delete rejected aliases; cross-language translations of short or acronym terms are highest risk.

## Pitfalls (failure stories)
- Unique-username check in NFC-only: "ｅｘａｍｐｌｅ" and "example", or Cyrillic lookalike, both register. Key must be NFKC+casefold+confusable-skeleton.
- `lower()` email dedupe merged two Turkish users; or Turkish server locale lowercased "TITLE" to "tıtle" and broke lookups.
- Name field lowercased/title-cased on save: "McDonald", "van der Berg", "O'Neil", "ß" mangled and unrecoverable.
- Truncate to 140 `[:140]` cut a ZWJ family emoji and a combining accent: rendered tofu; DB then rejected invalid sequence.
- Postgres `varchar(50)` passed, btree index row too large on 3-byte CJK text.
- Filename with NFD from macOS vs NFC from API: file "not found" and duplicate uploads.
- Language detector routed one-word queries to wrong stemmer; search returned nothing.
- Relative date parsed in server UTC at 23:30 local: "tomorrow" off by one day.
- PII mask ran before NFKC: fullwidth card digits passed through to logs.
- Sorted list in UI by `Intl.Collator('sv')`, DB `ORDER BY` in `en_US`: keyset pagination duplicated/skipped rows.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| `toLowerCase`/`lower()`/`.upper()` used in equality, dedupe, unique index | grep `lower\(|toLowerCase\(|toLocaleLowerCase\(|casefold` near `==`, `WHERE`, `UNIQUE`, `CREATE UNIQUE INDEX` | locale/Unicode-wrong compare → derived key column with casefold(NFKC), unique on key |
| as-typed overwritten with derived value | schema has one text column filled from `normalize/lower/slug`; no separate `*_key` | lost original → add key column, backfill, restore from source/log if possible |
| no normalisation at input boundary | grep API handlers/forms for `normalize(`; test NFD "é" submitted equals NFC | add NFC at boundary (validator/schema transform) |
| `.length`/`len()`/`substr`/`[:n]` on user text for limits or truncation | grep `\.length|len\(|\.slice\(|\[:\d+\]|substring\(` in forms/UI/limits | wrong unit → Segmenter graphemes for UI, bytes for DB, tokenizer for LLM |
| `split(" ")`, `split(/\s+/)`, `\w+`, `\bword\b` on user text | grep those patterns; test with zh/th/ja string and "O'Neil" | ASCII/space assumptions → Intl.Segmenter or `\p{L}` + `u` flag |
| `\w` or `[a-z]` validators on names/cities | grep regexes in validators; submit "Łukasz", "李", "Zoë" | rejects real names → `\p{L}\p{M}` or no pattern, validate length/Cf only |
| Postgres `lower(col)` indexes/ILIKE for names | grep `lower\(` in migrations/queries; `EXPLAIN` | same as casefold issue; use key column or ICU nondeterministic collation (tested) |
| DB collation differs from UI collator | `SHOW lc_collate`/column collation vs `new Intl.Collator(locale)` options; compare sorted fixtures | mismatched order → align collation or sort in one place; keyset tiebreaker |
| language detection result used as source of truth or on short input | grep `franc|langdetect|cld|detect_lang`; look for min-length guard, `lang_source` | confident wrong lang → declared>detected>`und`, length/confidence guard |
| `lang` column free text, not BCP 47 | `SELECT DISTINCT lang` | `en_US`/`English` mix → canonicalise, CHECK or lookup table |
| date parsing uses `new Date()`/`now()` inside parser, no zone arg | grep parser/prompt for current-date source; run at 23:55 with zone ahead/behind | server-clock/UTC anchor → inject `now`+IANA zone; test midnight/DST |
| LLM date output stored unvalidated | grep schema for date strings without parse/range check | hallucinated date → code validation + user confirm echo |
| PII regex-only; mask after normalise missing | feed fullwidth/ZWSP-split numbers, names, non-English addresses to masker | evasions/misses → normalise first, add NER layer, measure recall per type/language |
| raw user text in logs/analytics/LLM prompt | grep log calls with request body, `console.log(req`, prompt builders with user fields | PII egress → mask at boundary helper; log ids not text |
| placeholders lost in translations | diff `{...}`/ICU variables source vs target per key | broken UI strings → CI check on placeholder sets |
| token budget by chars | grep `/ 4`, `length * 0.25`, `maxChars` for LLM limits | wrong for non-English → tokenizer count per language |
| filenames/paths compared as raw strings | test NFC vs NFD names | cross-platform mismatch → normalise key, keep original |

## Further depth
- J&M ch2 (§2.5 tokenisation, §2.6 normalisation, §2.7 sentences, §2.8 edit distance), ch13 §13.6-13.7 (MT eval, bias), ch14 §14.1 (stop lists), ch20 §20.7 (temporal).
- Vajjala ch2 (pipeline, language detection), ch5 (temporal IE, gazetteers), ch8 (informal text), ch10 (domain tokenisers).
- Pai ch2 (language ID unreliability, token parity). Alexopoulos ch13 (alias discipline).
- Web: UAX #15 (normalisation), UAX #29 (segmentation), UAX #31/UTS #39 (identifiers/confusables), Unicode CaseFolding.txt, CLDR collation, BCP 47.
