# Search: full-text, fuzzy, multilingual, ranking, autocomplete

Gates are in `SKILL.md`. On Postgres: the full-text, trigram and pgvector specifics below. Text rules: `i18n` → `references/text-handling.md`. Tasks: `i18n` → `references/playbooks-text.md`. RAG/embedding retrieval: `llmops-eval` → `references/rag.md`.

## Decide the retrieval tier first
| Need | Default | Upgrade trigger |
|---|---|---|
| Exact/prefix lookup of names, codes, emails | btree on derived key (`LIKE 'x%'` with `text_pattern_ops`/C collation, or range query) | typos or infix needed |
| Word search in prose, one or few languages | DB full-text (inverted index) | >~10^6-10^7 docs with heavy ranking, facets, per-language analysers, typo tolerance as core UX |
| Typos / infix / short fields (names, titles, SKUs) | trigram index + similarity | ranking quality complaints |
| Synonym/paraphrase/cross-language meaning | embeddings **added to** lexical, fused | lexical eval recall plateaued on real queries |
| Search is the product | dedicated engine (BM25, analysers, facets) | — |
- Start lexical. TF-IDF/BM25 baseline is strong, and tiny-data/short-text cases favour it (Vajjala ch3, ch7; J&M ch14 §14.1-14.2). Embeddings first = unexplained misses on exact IDs, names, codes.
- Don't build crawler/indexer; use an existing engine. Managed service if search is not core (Vajjala ch7).
- Hybrid = lexical first-pass + fuse (reciprocal rank fusion, k≈60 default, rank-based so no score normalisation) or rerank top-N with a cross-encoder (J&M ch14 §14.2). Reranker needs smaller N for latency; measure.

## Lexical full-text: decisions
- **Analyser per language**: stemmer + stop list + dictionary chosen by `lang`. Over-stemming (policy→police) and under-stemming both exist; lemmatisation better where available (J&M ch2). `simple` config (no stemming/stop words) = safe fallback for unknown/mixed (`und`) and for titles, names, codes.
- **Stop words: off by default** for titles/phrases/short queries: stop lists are mostly obsolete, IDF already downweights ("to be or not to be" vanishes) (J&M ch14). Stemming-only language configs may still drop them; check config.
- **Query config = index config.** A mismatch silently returns zero or odd rows. Per-row config (`regconfig` from `lang`) needs the query to be built per language: search each language present in the filtered set, or query with `simple`, or detect/declare query language. Short-query detection unreliable (text-handling).
- **Accents**: decide fold-or-not per language (é/e fine in fr; ö/o not in sv, ñ/n not in es, ı/i not in tr). Accent folding at both index and query (unaccent-style dictionary, tested). Offer folded match with exact-accent boost. Unaccent dictionary is not language-aware; test fixture queries.
- **Phrase and proximity**: phrase operators need positions; weights-only (`stripped`) vectors lose them. `websearch`-style parser for end-user input (never throws on user syntax); raw `to_tsquery` on user input = syntax errors/injection of operators.
- **CJK/Thai**: no whitespace → default parser tokenises poorly. Use bigram/trigram index (pg_trgm or n-gram analyser) or a dictionary segmenter extension/external engine. Verify by fixture: query a 2-char word in a long sentence.
- Weights: title A, summary/tags B, body C/D; defaults A=1.0,B=0.4,C=0.2,D=0.1 are a start. Hand-weight business signals (recency, popularity, rating, authority, `is_official`) as explicit terms before any learning (Vajjala ch7 book-store case: default exact-match rank puts junk above authoritative). Normalise rank for doc length (option 1/32-type normalisation) only when long docs dominate.
- Cover-density rank considers proximity but slower; rank is computed per matching doc (I/O heavy) → rank only after filtering, limit candidates (top-N by cheap filter, then rank).
- Filters/facets in the same SQL as the match (tenant, status, category); tenant filter is a security boundary, not a ranking input. RLS + FTS: policy cost multiplies; index-assisted filter first, test with `EXPLAIN`.
- Highlights/snippets: computed from original text, slow, XSS-prone: sanitise input or escape output; compute for page of results only.
- Synonyms: thesaurus/app-level expansion; add each via before/after diff on fixed query set and inspect only changed results; a synonym that moves hit rate sharply (e.g. 15%→40%) is ambiguous; riskiest: acronyms, shortened names, cross-language translations, single words, noun/verb homographs; disabled flag, not delete (Alexopoulos ch13). Synonym changes = reindex or query-side only: prefer query-side (no reindex).
- Index maintenance: generated column (stored) + inverted (GIN-type) index; text from `coalesce` per column (NULL poisons concatenation). Immutable config reference required (explicit config, not session default). Updates cost writes; batch bulk loads, then index (maintenance memory). GiST-type is lossy, smaller, slower to query; prefer inverted unless write-heavy and small. Large corpora: partition.
- On Postgres: `tsvector` generated column with `to_tsvector('config'::regconfig, ...)`; per-row config via `to_tsvector(lang::regconfig, ...)` (immutable cast needs care: wrap in an immutable function); query `websearch_to_tsquery`; `ts_rank`/`ts_rank_cd`; prefix `:*`. Supabase: extensions live in `extensions` schema, include in search_path for functions; expose search through RPC with `security invoker`, return limited columns.

## Fuzzy and similarity
- Trigram similarity: threshold default 0.3 for whole string; word-similarity 0.6; strict 0.5. Tune on labelled pairs; short strings (<4 chars) give few trigrams → low recall, noisy scores. Use `%`/`<%` operators so the index is used (not `similarity(a,b) > x` in WHERE). Order by distance with LIMIT works with the GiST-type index; the GIN-type is faster for filters, not KNN.
- Trigrams ignore non-alphanumerics and case; test non-ASCII/CJK behaviour on your DB build (docs silent); fold accents on both sides if wanted.
- Edit distance (Levenshtein/Damerau) for typo ≤1-2 edits on short vocab (J&M ch2 §2.8); cost O(nm): use only after candidate narrowing (trigram or prefix, or length bucket). Phonetic keys (soundex/metaphone) English-centric; avoid for multilingual names.
- Fuzzy ≠ default. Exact-prefix and exact-word matches rank above fuzzy; fuzzy runs when the exact tier returns < N rows ("did you mean" pattern) to keep latency and precision.
- Name matching and dedupe: playbook. Never auto-merge on one signal; candidate list + human confirm; record rejections so re-runs don't re-propose (Alexopoulos ch13; Vajjala ch9).

## Autocomplete / typeahead
- Source of candidates: curated titles/entities + popular queries (logged), not raw document text. Prefix index (btree on folded key with pattern ops, or `:*` prefix tsquery, or edge n-grams) + popularity prior; add typo fallback only after ≥3 chars.
- Debounce ~150-300 ms client side, cancel stale requests (AbortController), ignore out-of-order responses (sequence id), min 1-2 chars (Latin) / 1 char (CJK); cache by normalised prefix; hard LIMIT ≤10; budget p95 < ~100 ms server.
- Same normalisation as index (NFKC+casefold+accent policy). IME composition: don't fire on intermediate composition events (`compositionend`).
- Never show suggestions the user is not authorised to see; filter by tenant before ranking. Suggestions from logs need PII/abuse filter and min-frequency threshold.
- Accessibility: combobox/listbox ARIA pattern, `aria-activedescendant`, announce count.

## Ranking and evaluation
- Log from day one: (query, filters, results shown, clicked/acted, dwell/zero-result) → seeds labelled set and ranking learning later (Vajjala ch7). Log zero-result and reformulated queries; redact PII in query logs.
- Build 30-100 labelled queries from real logs + known-item queries + hard cases (typos, accents, each language, short, long, acronyms). Label relevant docs per query; recall is only "against labelled answers" (J&M ch14.1.4 caveat).
- Metrics: MRR for known-item/one right answer; recall@k (k = results actually shown/consumed); nDCG when graded relevance; MAP rarely. Add zero-result rate and abandonment online. Compare variants on the same set; paired bootstrap resampling queries (the independent unit), not results.
- Slice by language, query length, field. Report the worst slice (J&M ch10 worst-group).
- Change one thing at a time: config, weights, synonyms, fuzzy threshold. Re-run set in CI as a regression test. A/B on business metrics (click/conversion) for ranking changes (Vajjala ch9).
- Embedding retrieval: check model coverage of your languages and domain vocabulary on real text (<80% vocabulary overlap = expect weak) and run the same labelled set per language (Vajjala ch3, ch8; J&M ch6 bias). Chunks ≤ encoder window; vocabulary-mismatch is what dense fixes, exact identifiers are what it breaks.

## Archetypes
| Case | Default | First upgrades |
|---|---|---|
| App-internal list filter (≤10^4 rows) | client or `ILIKE` on key | derived key + trigram |
| User/contact/product name lookup | folded key + trigram + prefix | alias table, phonetic only if one language |
| Notes/docs in 1-2 languages | stored tsvector per `lang`, websearch, weights | synonyms, hybrid with embeddings |
| Many languages, mixed content | per-row config + `simple` fallback + trigram for CJK | dedicated engine/analysers |
| Catalogue + filters | FTS + facets in SQL + boosts | engine; learn-to-rank from logs |
| RAG corpus | hybrid BM25 + vectors + rerank | per-language eval |

## Pitfalls
- Index built with config X, query with Y (or default config `show default_text_search_config` differs between roles): zero results in prod only.
- `to_tsvector(col)` without config in index expression: planner rejects/non-immutable, or index silently not used.
- NULL column makes whole concatenated vector NULL: row unsearchable.
- WHERE uses `to_tsvector(...) @@ q` expression that differs by a cast/coalesce from the indexed expression: seq scan.
- LIKE '%x%' without trigram index on a big table; or `lower(col) LIKE` with btree.
- Trigram `similarity() > 0.3` in WHERE: no index use.
- Stop words removed from title search: "The Who", "IT", "To Kill..." unfindable.
- Language per user used for query but docs in other languages: no hits for cross-language content; fall back to `simple`.
- Synonym added for an acronym blew up hit rate; no diff review.
- Ranking tuned on 5 queries by eye; regression elsewhere unseen.
- Autocomplete issued per keystroke without cancel: stale results overwrite fresh.
- Highlight HTML rendered unsanitised.
- Search exposes rows past RLS via RPC running as definer.
- Tenant filter applied after ranking → cross-tenant leakage through rank/count/snippets.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| FTS query returns nothing in prod, works in dev | compare config in `to_tsvector` (index) vs query; `show default_text_search_config` per role | config mismatch → explicit regconfig both sides |
| Search slow, seq scan | `EXPLAIN (ANALYZE)` on real query, two-language fixture; look for Seq Scan on big table | expression mismatch, missing index, LIKE infix → generated column + matching expr; trigram index |
| `to_tsvector(` in index/where without second arg | grep migrations/queries `to_tsvector\(\s*[a-z_]+\s*\)` | implicit config → explicit |
| Missing coalesce | grep `to_tsvector\(.*\|\|` without `coalesce`; rows with NULL column absent from results | NULL poisoning → coalesce each part |
| Raw user input into `to_tsquery` / string-built tsquery | grep `to_tsquery\(` with user param; query with `&`, `'`, `:`, `(` | syntax error/operator injection → websearch/plain parser, parametrise |
| Accented query misses | fixtures "cafe"/"café", "Muller"/"Müller"; run both | no folding or wrong policy → unaccent dictionary on both sides, tested |
| CJK/Thai query misses | fixture 2-char word in sentence | whitespace tokeniser → trigram/bigram or segmenter |
| Stop-word dropping changes meaning | query "the who", "it", "to be or not to be" | language config stop list → `simple` or title field on simple |
| `similarity(` or `levenshtein(` in WHERE on big table | grep; EXPLAIN | no index use → `%`/`<%` operators, narrow candidates first |
| No labelled query set / no query log | look for tests, `search_logs` table | blind tuning → log (query,results,action), build 30+ set, MRR/recall@k in CI |
| Zero-result queries not tracked | grep for event on empty result | missed synonyms/typos → log and review weekly |
| Weights/synonyms changed without eval | git history of search config w/o fixture diff | regressions → before/after diff on fixed queries |
| Autocomplete without cancel/debounce/sequence guard | grep input handlers for fetch per keystroke; throttle test | race/stale → debounce, abort, ignore stale ids |
| Tenant/RLS bypass via search function | grep `security definer` on search RPC; query as other tenant | leakage → invoker, tenant filter in WHERE before rank |
| Snippets/highlight rendered as HTML | grep `ts_headline`, `dangerouslySetInnerHTML`/`innerHTML` | XSS → escape and re-insert markers, or sanitise |
| DB collation ≠ UI collator | compare ORDER BY output with Intl.Collator on fixtures | pagination/sort drift → align (text-handling) |
| Embedding search used alone for IDs/names | query exact SKU/name | dense misses exact tokens → hybrid fusion |
| Language per row missing | `SELECT count(*) WHERE lang IS NULL` | config falls to default → backfill declared/detected, `und`→`simple` |

## Further depth
- J&M ch14 (§14.1 tf-idf/BM25, §14.2 dense/hybrid/rerank, §14.4 MRR/MAP), ch2 (§2.8 edit distance), ch6 (§6.5 tf-idf, §6.11 embedding bias).
- Vajjala ch7 (search pipeline, hand-weighted ranking), ch9 (faceted search, dedupe, attribute extraction), ch3 (vocabulary overlap), ch5 (gazetteers).
- Alexopoulos ch13 (synonym/alias discipline).
- Web: PostgreSQL docs "Text Search" (controls, indexes) and `pg_trgm`; ICU/CLDR collation.
