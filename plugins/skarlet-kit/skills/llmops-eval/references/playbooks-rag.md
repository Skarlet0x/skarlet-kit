# RAG playbooks

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Each step: default choice, then check. Knowledge behind steps: `rag.md`, `retrieval-techniques.md`. Gates: `SKILL.md` RAG. HORP = Mendelevitch & Bao.

## P1. Decide whether RAG is needed
**Inputs:** 20+ real or realistic questions; corpus size in tokens; audiences/permissions; update frequency; model(s) in play (local ≤7B?).
1. Classify each question: exact/relational → SQL or tool; general knowledge; private/fresh/long-tail prose; corpus-wide synthesis.
2. Corpus tokens vs context: fits, single audience, rarely changes → cached prompt (rung 1). Check cost/latency per query.
3. Run the questions through the model with no retrieval; label right/wrong/abstain. This is the baseline.
4. If facts missing → build the cheapest rung that covers: FTS first (rung 3). Re-run same questions.
5. Climb one rung only for a named failing class (ladder in `rag.md` §1).
**Checks:** baseline score recorded; each rung beats the previous on the same set.
**Mistakes:** vector DB first (fix: FTS baseline); building before baseline; synthesis questions served by top-k (fix: precomputed summaries/graph, or say unsupported); fine-tuning for facts.
**Done when:** a DECISIONS entry names the rung, the eval numbers, and the upgrade trigger.

## P2. Build an ingestion pipeline
**Inputs:** source systems + listing API; file types; ACL model; embedding model; owner/tenant key; PII classes.
1. Schema first (`rag.md` §4 chunk row). Source pointer NOT NULL; owner column; `is_live`; versions. Add the unique/standing tests now.
2. Triage per file → parser (cheapest working). Build a harness of ~20 of your own docs per type; assert chars/doc > minimum, tables with >0 rows, no mojibake, ID strings intact.
3. Clean: boilerplate removal, encoding, hidden-text/instruction scan, typed PII masking.
4. Split (P3), enrich (prefix + scope statements), count tokens, assert ≤ limit.
5. Embed with the document mode/prefix; batch calls; record model_version, metric, prefix.
6. Write to staging; upsert on (source_id, content_hash); retire old versions in one transaction; sweep deletions vs current source listing.
7. Smoke tests on staging: 5–10 known queries retrievable; no doc with >1 live version; token limit; then promote.
8. Reconcile: source = ingested + skipped + rejected; alert on stalls, nonzero rejected, freshness beyond target. Job table: max attempts, `dead` status, alert on dead row.
**Checks:** rerun is a no-op; kill mid-run and resume; delete a source doc and see chunks go.
**Mistakes:** boolean "processed" flag (use enrichment_version); per-record embed calls; ack tied to indexing (decouple async); crash restarts from zero (checkpoint).
**Done when:** counts reconcile, harness passes, restart test passes, erasure by owner works.

## P3. Choose and tune chunking
**Inputs:** labelled retrieval set (P6, ≥20 queries); parsed corpus; embedder limit.
1. Baseline: recursive structure-first, ~300 tokens, ~10–15% overlap; title/section prefix.
2. Candidates (≤4): size 150/300/600; with/without parent-child; with/without prefix.
3. Hold embedder, k, reranker fixed. Score recall@k, MRR; not answer quality.
4. Slice by doc type; table and code docs get their own splitter.
5. Inspect 20 chunks per type by eye: no mid-sentence cut, no orphan fragments (<~30 tokens), abbreviations/decimals intact.
6. Pick smallest config within noise of the best; record chunker_version.
**Checks:** max token_count < limit; length histogram unimodal.
**Mistakes:** choosing by generation scores; huge grids on 20 queries (overfit); semantic splitting without min/max bounds.
**Done when:** chosen config + metrics table in DECISIONS; reindex needed? (yes) → P7.

## P4. Set up hybrid search
**Inputs:** eval incl. exact-token queries (IDs, codes, names); dense retrieval working.
1. Add lexical index over the same enriched text (prefix + identifiers). Language config deliberate; keep stop words for phrase/title fields.
2. Run both branches in parallel with the same metadata pre-filter and permission predicate.
3. Fuse with reciprocal rank fusion over top ~50 each. No score weights initially.
4. Evaluate lexical-only, dense-only, hybrid on exact vs semantic slices.
5. Keep hybrid only if it wins or ties on both slices.
**Checks:** exact-ID queries hit rank 1; p95 = slower branch; ACL test still passes.
**Mistakes:** adding after normalising scores badly; post-filtering; separate filters in branches (leak).
**Done when:** per-slice table recorded; fusion code has no raw-score arithmetic.

## P5. Add a reranker
**Inputs:** eval; candidate N ~50–100; latency budget.
1. Diagnose: recall@N (candidates) vs recall@k (final). Rerank only if @N ≫ @k.
2. Cross-encoder over (query, chunk text incl. prefix); cap N; run locally if data is sensitive.
3. Reduce k after reranking (try 3, 5, 8). Add recency/business weights after relevance.
4. Re-evaluate; also run wrong-entity near-duplicate cases (reranker may promote them).
5. Timeout + fallback to unranked order on reranker failure.
**Checks:** nDCG/MRR up, context precision up, p95 delta within budget.
**Mistakes:** reranking to fix low candidate recall; LLM numeric scores; no timeout.
**Done when:** before/after table; fallback tested.

## P6. Build a retrieval eval set
**Inputs:** real queries (logs, support tickets, owner's own); corpus snapshot.
1. Collect 30–50 real queries; stratify: exact-token, paraphrase, multi-part, follow-up, comparison, no-answer (≥20%).
2. Label each with source doc id + span (heading or quote anchor), never chunk id. Write a mapper to current chunk ids at run time.
3. Add near-miss pairs: negation, wrong-entity near-duplicates, older version of same doc.
4. Metrics: recall@k and candidate recall@N, MRR (or nDCG for graded), abstention rate on no-answer queries, false-abstention on answerable.
5. Add no-retrieval baseline run.
6. Version the set with code; promote failed production queries; keep a hold-out untouched by tuning.
7. Wire as CI check: no-regression on recall and p95.
**Checks:** re-ingest then rerun: mapper still resolves all labels.
**Mistakes:** synthetic-only sets; chunk-id labels; no no-answer queries; tuning on all data.
**Done when:** set in repo, run script one command, baseline numbers committed.

## P7. Reindex to a new embedding model (or chunker/parser)
**Inputs:** P6 set; new model's metric, prefixes, dimension, token limit, licence.
1. Check tokenizer coverage on own text; token limit vs chunk sizes (re-chunk if smaller).
2. (order matters) Create new versioned index (new table/column/schema); old stays live.
3. Re-embed in resumable batches; reconcile counts old vs new.
4. Run eval on both: recall@k, MRR, abstention cutoff **recalibrated** from no-answer queries (scores shift), latency.
5. Shadow query traffic or canary if traffic matters.
6. (order matters) Switch pointer after step 4 passes; keep old index through rollback window; then drop.
7. Update caches (invalidate) and embedding_model_version.
**Checks:** only one model version queried per request; rollback tested.
**Mistakes:** mixing models in one column; reusing old cutoff; forgetting query prefix change; deleting old index at once.
**Done when:** eval table + cutoff + rollback date in DECISIONS.

## P8. Debug "it hallucinated"
**Inputs:** the query, answer, trace (rewritten query, candidates, final context ids+versions); index version.
1. Reproduce with same index version; capture trace.
2. Source question: does the correct fact exist in corpus, current? No → ingestion/data fix (add doc; stale version?).
3. Parse question: view the parsed text of that doc (tables, OCR). Bad → parser fix.
4. Retrieval: is the right chunk in candidates? In top-k after rerank? No → chunking, hybrid, rewrite, scope by entity, cutoff.
5. Distractors: wrong-entity/old-version chunk in context? → entity pre-filter, version filter.
6. Generation: right chunk present and answer contradicts or adds beyond it → faithfulness issue: prompt (answer only from context, "not in sources"), fewer chunks, reorder, judge.
7. Faithful-but-wrong → the source or version is wrong, fix data.
8. Abstention: if nothing relevant existed, why no refusal? cutoff + no-answer instruction.
9. Add the case to the eval set as a regression; fix the class, not the instance.
**Mistakes:** prompt-tweaking first; blaming the model before the sufficiency check; fixing only the one query.
**Done when:** layer named, fix shipped, regression case in set, before/after numbers.

## P9. Enforce per-user access in retrieval
**Inputs:** permission model (owner, team, doc ACL); data flow incl. caches/logs.
1. Add owner/ACL on chunks at ingest; ACL sync job from source.
2. Predicate in same SQL/filter as ranking in every branch (lexical, dense, rerank candidate fetch, parent fetch).
3. Query path uses caller identity (RLS) or role ≤ caller; grep for service-role usage on query path.
4. Tenant (and permission-set hash) in every cache key; invalidate on ACL events.
5. Derived stores (summaries, graph, memory, logs, eval fixtures) carry owner id.
6. Tests in CI: two-user test (rephrased, adversarial, near-duplicate), role sweep, revocation within window, erasure by owner id, denied = absent.
7. Reranker/rewriter models only ever see already-filtered candidates.
**Mistakes:** post-filter; admin-built index queried without filter; shared semantic cache; parent-chunk fetch bypassing filter.
**Done when:** tests green against real retrieval fn; staleness window documented.

## P10. Add citations and abstention
**Inputs:** working retrieval; eval with no-answer queries.
1. Send chunks with stable ids + source title + location. Output schema: answer, claims[], each with citation ids; refusal field.
2. Validate in code: every cited id ∈ retrieved ids; location resolves; numbers/entities in answer found in cited text.
3. UI links citation to source location (page/timestamp).
4. Calibrate similarity cutoff per embedding model: choose threshold from no-answer vs answerable score distributions; log scores.
5. Prompt: answer only from sources; permit "not in the provided sources"; no padding.
6. Judges (binary, validated on human labels): citation recall, citation precision, faithfulness incl. "adds claims beyond context".
7. Eval: abstention on no-answer, false-abstention on answerable; report both.
**Checks:** forged citation id rejected; empty retrieval → refusal, not "no".
**Mistakes:** model confidence as abstain signal; citing in free text; mechanical check only.
**Done when:** both abstention rates + citation recall/precision recorded.

## Further depth
HORP ch3-4, ch6, ch8; Pai ch8, ch11-12; Alammar ch8; Huyen ch6; AGR ch5; Learning LangChain ch2-3.
