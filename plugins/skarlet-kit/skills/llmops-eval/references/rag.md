# RAG: whether and how

Gates: `SKILL.md` RAG; security: `security-gate` → `references/llm.md`. Technique detail: `retrieval-techniques.md`. Recipes: `playbooks-rag.md`. HORP = Mendelevitch & Bao; AGR = Agentic GraphRAG.

## 1. Do you need RAG? Ladder (stop at lowest rung that passes your eval)
| Rung | Choose when | Climb when (evidence) |
|---|---|---|
| 0 no retrieval | general knowledge | eval shows missing/stale facts |
| 1 whole corpus in cached prompt | corpus fits, one audience, no per-user scope | size/cost/latency, or per-user scope |
| 2 SQL / named tool | exact or relational question | answer lives in prose |
| 3 lexical (BM25/FTS) | query wording ≈ doc wording; IDs, codes, names | vocabulary-mismatch misses |
| 4 dense | paraphrase/synonym queries | misses on exact tokens → hybrid; noisy top-k → rerank |
| 5 hybrid + rerank | mixed query types | a *named* query class still fails |
| 6 rewrite/decompose/route | follow-ups, comparisons, multi-part | measured failures on those classes |
| 7 graph / agentic | multi-hop, corpus-wide themes, constraint intersections that rung 5 fails in eval | never by default |

- Climb on own labelled queries only. HORP ch9: start vanilla, find failing queries, pilot heavy tool for those only.
- Always run a **no-retrieval baseline**. Bad retrieval can score below it (Pai ch8, ch12).
- Local models ≤~7B need retrieval far more than frontier models; for popular facts a strong model alone can beat naive RAG (Pai ch12).
- Fine-tuning for facts: no per-user segmentation, no un-learning, no citations. Use it for style/format only (HORP ch1).
- Multimodal ingestion (OCR/VLM/ASR): only after eval shows failures caused by non-text content; highest-value docs first (HORP ch8).
- Known answers → fixed-answer retrieval or slot flow before free generation (Vajjala ch6) *(derived)*.
- Corpus-wide "themes" questions are not vanilla-RAG questions; vector RAG is strong on lookup and weak on global synthesis (AGR ch1). Graph-summary indexes cost scales with corpus, suit stable corpora only, poor for verbatim citation (HORP ch9).

### Archetypes
| Use case | Default | First upgrades |
|---|---|---|
| Docs/help Q&A, one product | hybrid, small k, citations, abstain below cutoff | reranker; contextual prefix |
| Permissioned internal KB | owner/ACL column, filter in same SQL as ranking, two-user test | permission sync; audit of retrieved versions |
| Support over tickets+policies | hybrid, recency weight, entity-scoped retrieval | follow-up rewrite; feedback→eval set |
| Contracts/manuals/long PDFs | structure-aware chunks, tables as rows, parent-child | reranker; table summaries |
| Single-user notes | FTS; exact vector search | hybrid |
| Compare across entities | retrieve once per entity, compose | decomposition; SQL for aggregates |
| Agent "search KB" tool | RAG-as-tool returning chunk ids + citations | tool description stating what it does not cover |

## 2. Architecture
- **Index location:** same transactional DB when corpus ≤ low millions chunks and you need RLS, transactional delete, joins. Separate stores → dangling chunk ids, per-store ACL drift (HORP ch5, ch9; Learning LangChain ch2). One app = one chunks table/schema, own RLS, own `embedding_model_version`; share one permission-predicate helper; never mix two apps' chunks in one searched index *(derived)*.
- **Exact vs ANN:** exact until measured latency forces ANN; then measure ANN recall against exact on own queries, re-measure after growth. Filtered ANN may return < k; confirm filter applies before/during scan (HORP ch2; Alammar ch8).
- **Pipeline shape:** naive (embed→top-k→stuff) → advanced (rewrite→wide hybrid→rerank→trim→cite) → router → agentic. Take the leftmost that passes eval. Agentic costs latency 2s→30s-class and needs iteration + budget caps (HORP ch10).
- Run lexical and vector in parallel (latency = slower branch). Report p95 per stage.
- **RAG-as-agent-tool:** return chunk ids + source location, eval the tool alone, description states when not to use it; re-run tool-selection eval on model change (HORP ch7).
- **Federated retrieval** (data stays in source system): quality bounded by the source's own search; prefer a tool call into existing SQL over copying (HORP ch10).

## 3. Access control
- Authorise before text enters the prompt; model is not an access layer.
- Chunk carries owner/tenant/ACL copied at ingest + source pointer so ACL changes propagate.
- Predicate in the same statement as ranking. Pre-filter; post-filter returns < k and tempts "fetch more then drop".
- Query path uses caller's credential or role ≤ caller's rights. Never the service key.
- Derived artefacts inherit scope: caches (tenant in key), summaries, logs, eval fixtures, graph nodes/properties.
- ACL change = chunk ACL change in same run, or hide chunk until synced. State max staleness.
- Denied rows look absent, never "forbidden" (AGR ch8).
- Tests (CI, real retrieval fn): two-user test with rephrased/adversarial/near-duplicate queries; role sweep of standard workflows; revocation within staleness window; erasure by owner id leaves zero chunks/cache/derived rows.

## 4. Ingestion and index lifecycle
Order: acquire → triage by file type → parse → clean → split → enrich → embed → **staging index** → smoke tests → promote.
- Cheapest parser that works; VLM parsing only fallback for high-value docs (hallucinates, per-page cost) (HORP ch2).
- Strip repeated header/footer boilerplate; fix mojibake; sample-check OCR confusions in IDs (O/0, l/1) (HORP ch3).
- Tables: structured rows with headers repeated; stitch multi-page tables; summary chunk points to full table; assert no zero-row table (HORP ch8).
- Scope statements (units, currency, as-of date, jurisdiction, version) travel with every chunk (Pai ch11).
- Keep meaning-bearing structure (speaker, section path, page, timestamp) as filterable metadata.
- Idempotent on (source id, content hash); restartable with checkpoints; reconcile source = ingested + skipped + rejected; surface stalled docs and silently dropped records (HORP ch3, ch5).
- Enrichment markers are versions, not booleans.
- Scan for hidden text (zero-width, bidi, white-on-white) and instruction-like strings at ingest.
- PII: typed placeholders ([PERSON]), not blanks; images scanned separately (HORP ch4, ch8).
- LLM-extracted facts → staging table with confidence, model+prompt version; promote after linking; re-extraction never overwrites canonical rows (AGR ch3).

**Chunk row:** opaque id; source_doc_id + location (page/section/timestamp) NOT NULL; doc_version + is_live; owner/ACL; content_hash; text + raw-object ref; embedding + model_version + metric + query/doc prefix; chunker_version; token_count; ingested_at, source_updated_at.

| Event | Required |
|---|---|
| doc edited | new version in, old chunks off, same transaction |
| doc deleted at source | full sweep of index vs source listing (incremental sync misses vanished docs) |
| ACL change | chunk ACL + cache invalidation |
| new embedding model / chunker / parser | new versioned index → eval → switch → keep old for rollback; never mix models in one column |
| subject erasure | one delete by owner id: chunks, caches, logs, eval fixtures |

Caches invalidate on ingestion events, not TTL only.

## 5. Evaluation map
- Per stage then end to end: ingestion (counts, freshness), retrieval (recall@k vs labelled answers, MRR/nDCG, **candidate-stage recall separate from final precision**: reranker cannot recover a missed chunk), context precision, generation (faithfulness, answer relevance, context utilisation, citation recall and precision).
- Triage order: in corpus and current? → retrieved? → used faithfully? Faithful-but-wrong = stale/wrong source; unfaithful = generation (HORP ch6; AGR ch7 sufficiency first).
- Label by source doc + span, never chunk id. Include no-answer, paraphrase, negation, near-miss, wrong-entity near-duplicates. Real queries; promote production failures.
- Slice by document type. Validate automated metric against thumbs (HORP ch6).
- Absence ≠ falsity: empty retrieval → "not found in these sources", not "no" (AGR ch3).
- Cost: generation tokens dominate; cap k and context before downgrading model. Query volume peaking then decaying in weeks = users not finding it useful (HORP ch4).
- Trace per query: rewritten query, candidates+scores, rerank order, final context ids+versions, citations. Keep raw parse output.

## 6. Detect (Symptom → Check → Cause → Fix)
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Long chunks never retrieved | token_count > embedder limit: `select count(*) from chunks where token_count > :limit`; grep ingest for limit assert | silent truncation → assert at ingest, re-chunk |
| Contradicting answers about a policy | `select source_doc_id from chunks where is_live group by 1 having count(distinct doc_version)>1` | re-ingest didn't retire old chunks → replace in one txn |
| Numbers without labels in answers | sample table chunks; grep for table→plain-text flattening | headless tables → structured rows |
| Poor recall on table-heavy docs only | eval sliced by doc type; parser output size per doc | empty/misaligned parse → harness, other parser |
| User A sees B's content | two-user test; grep retrieval code for service-role client, `limit` then filter in app code, cache key without tenant | post-filter/service key/shared cache → filter in SQL, caller role, tenant in key |
| Right entity wrong plan/customer/year | eval has wrong-entity near-duplicates? retrieval SQL lacks entity predicate | distracting effect → scope by entity key before ranking |
| Scores meaningless after migration | `select distinct embedding_model_version from chunks` returns >1 | mixed models → versioned index per model |
| Answer invented when nothing relevant | run no-answer queries; grep for similarity cutoff | top-k always returns → per-model cutoff + abstention |
| Chunk can't be cited/deleted | `source_doc_id`/location nullable; no owner column | orphan chunks → NOT NULL, owner id |
| Golden eval silently flat | labels reference chunk ids | rot on re-ingest → relabel by doc+span |
| Index lags source | newest `ingested_at` vs source; count source vs index | partial ingest → reconcile counts, alert |
| Deleted source still answers | index ids not ⊆ source ids | no full sweep → add sweep |
| Semantic cache cross-answers | cache key columns; wrong-hit rate | query-only key → tenant+version in key |
| Different results same query | embedding prefix/mode mismatch between index and query code | doc vs query mode → store prefixes with index |
| ANN results differ from exact | recall of ANN vs exact on eval queries | approximate loss → raise search params or go exact |
| Mean latency fine, tails bad | p95 per stage | sequential vector then lexical, reranker over too many candidates → parallelise, cap candidates |

## Further depth
HORP ch2-4, ch6, ch8-10; Pai ch11-12; Alammar ch8; Learning LangChain ch2-3; Huyen ch6; AGR ch1, ch3, ch5, ch8; Barrasa ch12; J&M ch14.
