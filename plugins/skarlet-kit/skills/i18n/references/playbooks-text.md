# Playbooks: text handling and search

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Knowledge: `text-handling.md`, `database-design` → `references/search.md`. Fixtures: `text-fixtures.md`. Ranked by frequency. Each: Goal / Inputs / Steps (default marked) / Checks / Mistakes / Done / Sources. Fixture list `F` = İ I ı i ß SS ς Σ ﬁ; "é" NFC vs NFD; "1,5" vs "1,500"; 李明 / ไทย (no spaces); 👨‍👩‍👧 ZWJ; RTL "שלום abc"; ZWSP-split "12​34"; fullwidth "１２３"; Cyrillic "а" in Latin word; "O'Neil", "van der Berg", "Zoë".

## 1. Normalise and store user text
**Goal:** keep what the user typed, derive everything else.
**Inputs:** field inventory (name, free text, identifier, slug, filename); which fields are compared/searched/sorted; languages in scope; existing data.
1. Classify each field: *display text* (keep as typed), *identifier* (restrict charset, NFKC+casefold, confusable check), *free prose* (keep).
2. (order matters) Boundary transform (API/form schema/import): validate UTF-8 and scalar validity → reject NUL, lone surrogates → NFC → trim ends (not inner) → for identifiers also reject Cf/bidi controls. Default: do not collapse inner whitespace in prose.
3. Schema: `x` (as typed, NFC), `x_key` (derived, `key_version`) only where compared/deduped; unique constraint on key not on x. Generated column or app function: one implementation shared by write, query and migration.
4. Do not lowercase or title-case names (the original is unrecoverable); keep name caps near 100 chars or more; avoid ASCII-only regex, which rejects real names.
5. Length limits: UI = graphemes; DB = bytes/column type; state which in schema/validation message.
6. (order matters) Backfill existing rows: dry-run, count collisions (rows whose new key equals another's), keep pre-image, write to new column, then swap; review collisions rather than auto-merging (`data-quality`).
7. Tests with `F`.
**Checks:** round-trip as-typed unchanged except NFC; NFD input equals NFC input in key; collisions listed; EXPLAIN shows key index used.
**Mistakes:** normalising on read only (fix: boundary); NFKC on stored value (fix: key column); filenames/paths compared raw (key them); different keys in app and SQL (single function).
**Done:** fixtures pass in unit + DB; key_version recorded; docs line in data dictionary.
**Sources:** UAX #15; J&M ch2 §2.6; Vajjala ch8.

## 2. Compare and dedupe names (people, companies, products)
**Goal:** candidate duplicates a human can confirm; no false merges.
**Inputs:** field set (name, email, phone, address, dob), volume, tolerated false-merge rate, languages/scripts.
1. Build match keys per signal: name = casefold(NFKC), strip punctuation/diacritics policy per language, token-sort, drop company suffixes (Ltd, GmbH) from a curated list; email = casefold domain, provider rules only if documented; phone = E.164 parse with region; address = normalised tokens.
2. Block to cut pairs: exact key buckets, shared token, trigram index, same postcode. No all-pairs.
3. Score pairs combining ≥2 signals (name similarity: trigram/Jaro-Winkler/token-set; plus email/phone/dob/address match); thresholds from a labelled pair set (50+ true, 50+ hard-negative pairs: "John Smith" different dobs, siblings, parent/child same name).
4. Three bands: auto-link only on strong deterministic id (same verified email/government id); review queue for mid band; ignore low. Auto-merging on a single signal produces false merges (Vajjala ch9).
5. Merge = link (`canonical_id`, `merged_into`), not delete; keep all source rows; log who/why. Store `not_duplicate(a,b)` rejections so reruns don't re-propose (Alexopoulos ch13).
6. Cross-script names (李明 / Li Ming / Lee Myung): no string similarity; use alias table, transliteration only as extra candidate generator, human confirm.
7. Idempotent rerun: same input → same candidates; dedup record in same transaction as merge (`data-quality`).
**Checks:** precision/recall on labelled pairs; review-queue size; false-merge rate from sample audit.
**Mistakes:** lowercasing for comparison with `lower()`; threshold tuned by eye; delete on merge; surname-only match; comparing "Müller" with "Mueller" only when German context known (offer as candidate, not auto).
**Done:** labelled-pair eval numbers recorded; rejections table; merge reversible.
**Sources:** Vajjala ch9 (entity matching), ch5 (gazetteers); Alexopoulos ch13; J&M ch2 §2.8.

## 3. Add multilingual full-text search
**Goal:** correct, indexed, regression-tested search across languages.
**Inputs:** languages present and per-row `lang` source; field weights; filters/tenancy; corpus size; CJK/Thai?; accent policy per language; existing queries/logs.
1. Ensure `lang` BCP 47 on every searchable row (backfill declared>detected>`und`).
2. Map `lang` → analyser config; fallback `simple` for `und`/unsupported. Titles/names: `simple` vector additionally (no stop words/stems) for exact-ish matches.
3. Stored generated vector: weighted fields (title A, tags B, body C), `coalesce` each, explicit config, inverted index. CJK/Thai: add trigram/bigram index on same text.
4. Query path: normalise (NFC/NFKC key as in index), parse with web-style parser, determine config (declared UI/search language → doc language filter → else search each present config or `simple`), filters + tenant in same statement, LIMIT, rank after filter.
5. Accent policy: tested fold dictionary both sides; exact-accent boost.
6. Snippets for page only; escape.
7. Log queries/results/actions (PII-redacted); zero-result log.
8. Build labelled set (≥30 queries, per language, include typos, accents, short, acronym), compute MRR + recall@k baseline; save as CI test.
9. Fixture test: two languages + `und`, assert (a) correct hits (b) `EXPLAIN` uses the index at realistic row count.
**Checks:** query config == index config (grep + test); zero-result rate; p95 latency at 10× expected rows.
**Mistakes:** default config reliance; NULL poisoning; stop words in titles; language per user applied to all docs; no ranking evaluation; collation drift.
**Done:** baseline metrics in repo, CI regression test, config mapping documented in DECISIONS.md.
**Sources:** Postgres docs text search; J&M ch14; Vajjala ch7.

## 4. Add fuzzy search / autocomplete
**Goal:** typo-tolerant, fast suggestions without hurting exact precision.
**Inputs:** what is searched (names, titles, SKUs), vocabulary size, languages, latency budget (p95 ≤100 ms server), device (mobile network), query log.
1. Tiers: exact/prefix on folded key → word-level FTS → fuzzy (trigram `%`/`<%`) only when higher tiers return < N. Merge with tier-priority ordering then score.
2. Candidate source for suggestions: curated entities + frequent queries (min frequency), tenant-filtered; not raw text.
3. Index: trigram index on folded key; prefix btree with pattern ops/C collation; threshold tuning on labelled typo pairs (start 0.3 whole / 0.6 word-sim); short strings (<4) use prefix + edit-distance 1 only.
4. Client: debounce 200 ms, min 2 chars (1 for CJK), abort in-flight, drop stale sequence ids, don't query during IME composition, cache per prefix, show max 8-10, keyboard/ARIA combobox.
5. Rank suggestions: prefix match > popularity > recency; boosts explicit.
6. Evaluate: typo set (insert/delete/transpose/keyboard-neighbour per language), MRR, % queries with ≥1 relevant in top 5, latency histogram at scale.
**Mistakes:** `similarity()` in WHERE (no index); fuzzy over all queries; suggestions leaking other tenants; no cancel; suggestions from PII-containing logs.
**Done:** typo-set MRR vs exact-only baseline, p95 latency, cancel/stale tests.
**Sources:** pg_trgm docs; J&M ch2 §2.8; Vajjala ch7.

## 5. Detect language
**Goal:** a `lang` with known reliability.
**Inputs:** input kind (UI prose, short queries, whole docs, chat), languages expected, declared signals available (user locale, `Content-Language`, page `lang`), consequence of error.
1. Prefer declared. Else script check (Unicode script counts) → narrows candidates (Han+Kana=ja; Hangul=ko; Cyrillic needs detector).
2. Detector only for text ≥ ~30 chars (tune); aggregate over the whole document/thread, not per sentence; restrict to expected language set (prior).
3. Output `lang`, `lang_source`, `confidence`; below threshold or mixed → `und` (or `mul`). Gating security, billing or routing on detection of short text is unreliable.
4. Evaluate on your own labelled strings per language, include short strings, names, code-switched, romanised; report confusion for close pairs.
5. For LLM features: give the model the declared locale; ask it to answer in the user's language rather than detecting separately.
**Mistakes:** treating 0.86 as truth; per-message detection flipping language; detector returning ISO 639-3 vs BCP 47 mix (canonicalise).
**Done:** accuracy by length bucket recorded; fallback tested.
**Sources:** Pai ch2; Vajjala ch2; J&M ch16 §16.7 (language ID).

## 6. Extract and resolve dates/times from text
**Goal:** correct absolute, validated, confirmed datetimes.
**Inputs:** user's IANA zone, locale (day-first? week start), `now` injected, kind (instant / wall-clock / date-only / duration / recurrence), side-effect (reminder, booking).
1. Choose extractor: deterministic rules/parser first (absolute + common relative); LLM for fuzzy phrasing with schema output `{kind, value ISO, zone, confidence, source_span}`.
2. Pass `now` and zone explicitly (parser arg; prompt text with both); a clock call inside the parser breaks tests and zone logic.
3. Define rules, document, test: "next Friday", "this weekend", "end of month", "in 3 days", "tonight", "midnight", "9am every weekday".
4. Resolve in the user's zone, convert: instants → UTC; wall-clock future → local date-time + zone id; date-only stays date.
5. Validate in code: parseable, in range, not in past if required, DST gap/overlap handled (pick documented policy, e.g. shift forward / first occurrence).
6. Echo the resolved absolute date/time in the user's locale and zone; require confirmation for side-effectful actions; ambiguous (03/04) → ask.
7. Eval: ≥30 phrases × anchors including 23:50, 00:10, DST day, year end, Feb 29; score value correctness and span (partial span = FP+FN).
**Mistakes:** server UTC anchor; LLM guessing "today"; storing local string; `+24h` for daily recurrence across DST; US date default.
**Done:** eval table recorded; confirm step tested; anchor injection grep-clean.
**Sources:** J&M ch20 §20.7; Vajjala ch5.

## 7. Measure and truncate text safely
**Goal:** limits in the right unit, no corrupted output.
1. Name the limit's owner: UI (graphemes), DB/protocol (bytes), model (tokens of that provider's tokenizer), SEO/snippet (chars approx).
2. Count: graphemes via Segmenter; bytes via UTF-8 encode; tokens via tokenizer/count endpoint, cached; budget per language.
3. Truncate: grapheme boundary (UI), code-point boundary then back off to grapheme (bytes), token or sentence/chunk boundary (LLM; prefer dropping whole chunks; keep head+tail for long docs).
4. Mark truncation (ellipsis, `truncated: true`); keep the full text; silent truncation into storage or embeddings loses data (assert chunk ≤ model window).
5. Isolate user text in bidi contexts.
6. Test `F`: ZWJ emoji at the cut, combining mark, surrogate pair, CJK 3-byte, RTL.
**Mistakes:** `[:n]`; chars/4 token estimate; counting bytes for the UI limit (CJK users get 1/3 length); different counters client vs server → validation disagreement (server authoritative, same rule).
**Done:** property test: truncate(s, n) always valid, NFC-stable, ≤ limit in stated unit.
**Sources:** UAX #29; Pai ch2/5; J&M ch13 §13.2.1, ch14 §14.2.

## 8. Mask PII in free text
**Goal:** measured, layered masking before text leaves its trust zone.
**Inputs:** PII types in scope (by jurisdiction), destinations (logs, analytics, hosted LLM, training, exports), need to re-hydrate?, languages.
1. Inventory sources and sinks; put masking at the **single egress helper** per sink (logger wrapper, LLM client wrapper, export job).
2. (order matters) Normalise copy for detection (NFKC, strip Cf, digits to ASCII) — mask the original spans by offset map.
3. Detect: checksum-validated regex for structured (card Luhn, IBAN, national id, email, phone with region), URL/query params, then NER for names/addresses/orgs, allow-lists (public company names, own staff), context cues.
4. Replace: irreversible type placeholder `<EMAIL>` for logs/training; stable per-document pseudonym `<PERSON_1>` for LLM round-trips; keep mapping in a vault, not in prompt/log; re-hydrate output after response.
5. Fail closed: detection error → drop field or block send; fail-open only for non-sensitive sinks.
6. Eval: labelled sample (real-like, synthetic for secrets) per type and language; recall target (e.g. ≥0.95 for structured, state NER number measured), precision check on over-masking; sample-audit production output monthly.
7. Don't send raw retrieved chunks with PII to a hosted API without consent/terms; retention/consent per J&M ch10/15.
**Mistakes:** regex-only; masking after tokenisation; logs of prompts; mapping stored beside masked text; English-only test set.
**Done:** per-type recall/precision table; egress helper is the only path (grep clean); re-run after normaliser/model change.
**Sources:** J&M ch10, ch14.3.1, ch15.5; Vajjala ch2, ch10; Pai ch2.

## Detect (for review agents)
| Symptom | Check | Cause → fix |
|---|---|---|
| Direct `logger.*(req.body|user.text)` or prompt built from raw user fields | grep logger/LLM client call sites | no egress helper → playbook 8 |
| Unique index on lowered/raw text for names/emails/usernames | `\d table` / migrations `CREATE UNIQUE INDEX ... lower(` | playbook 1/2 |
| Date parser/LLM call without zone+now | grep prompts/parsers for `now`, `timezone` args | playbook 6 |
| `varchar(n)`/maxlength used as grapheme limit or vice versa | compare validation vs DB; submit CJK/emoji at limit | playbook 7 |
| Suggest endpoint no limit/cancel/tenant filter | read handler + client; load test | playbook 4 |
| Search with no eval set | look for labelled queries file + CI job | playbook 3 |
