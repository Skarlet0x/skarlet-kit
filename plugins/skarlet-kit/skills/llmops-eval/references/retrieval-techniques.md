# Retrieval techniques: option space, defaults, failure signatures

Companion to `rag.md`. Entries: Use / Avoid / How / Pitfalls / Verify. Every technique is justified by your own labelled retrieval eval, not by leaderboards or generation scores.

## 1. Chunking
**Default:** recursive structure-first split (section → paragraph → sentence), ~200–500 tokens as a *starting* point, small overlap (≈10–15%) for prose, less for code/markdown with language-aware separators. No universal best size; strategies score near-equal on short-passage benchmarks, so evaluate on own corpus (HORP ch2; Huyen ch6; Learning LangChain ch2).
| Option | Best for | Risk | Upgrade trigger |
|---|---|---|---|
| fixed-size + overlap | uniform prose; baseline | cuts mid-sentence/table | eval shows boundary misses |
| recursive/structure-aware | docs with headings | needs clean parse | default |
| sentence-window / parent-child (embed small, return larger parent) | precise match but needs context | 2 stores, dedupe parents | answers lack surrounding context |
| semantic (split by embedding shift) | topic-shifting text | cost; unstable sizes; rarely beats fixed | only if eval wins |
| layout-aware (pages, tables, figures) | PDFs, forms | parser quality | table/figure failures |
| late chunking (embed whole, pool per chunk) | cross-chunk references | needs long-context embedder | pronoun/ref misses |
| one vector per doc | never for long docs | drops all but start, or averages to blur (Alammar ch8) | — |
- Constraints: chunk ≤ embedder input limit AND fits generator budget incl. output cap. Token-based chunking ties index to tokenizer → reindex on tokenizer change (Huyen ch6).
- Split sentences with abbreviation/decimal-aware segmenter, never on ".".
- Pick chunker by **retrieval metrics**, not answer quality: generation scores are confounded by evidence position (HORP ch2).
- Prepend title + section path + scope statements (units, as-of date, version) to embedded text (see §5).
- Sweep size × overlap on the eval; 3–4 configs, not a grid of 30.
**Verify:** recall@k, MRR across configs on the same labelled set; length histogram; zero chunks over limit.
**Detect:** section 13.

## 2. Embeddings
- Choose on **own recall@k** + latency + licence + tokenizer coverage, not leaderboards (top models near-indistinguishable on public benches, Pai ch11). Start small and well-known; measure; upgrade on evidence.
- Check tokenizer on your text: unknown-token rate, lowercasing, dropped newlines, CJK/emoji → [UNK] (Alammar ch2). Vocabulary coverage < ~80% on production text predicts poor results (Vajjala ch3).
- Use the metric the model was trained with (cosine vs dot); normalise so dot = cosine. Dot-trained models favour longer chunks (Pai ch11).
- Query/document asymmetry: use the model's query vs document mode or prefix on each side; store both with the index. Mixing is silent degradation (Alammar ch8).
- Embeddings blur negation and polarity ("did not announce" ≈ "announced") (Pai ch11): put negation/near-miss pairs in eval; mitigate with rerank and larger candidate k.
- Embeddings encode bias (J&M ch6): identity-swap test before using for ranking people-related content.
- Dimension truncation (Matryoshka-style) and quantisation: only above millions of vectors; measure recall loss.
- Domain mismatch: web-trained models degrade on legal/medical/code; test on own corpus first (Alammar ch8). Fine-tuning embeddings only after rerank + hybrid are exhausted *(derived)*.
- Batch embed calls. Store original text (embeddings are lossy).
- Each embedding model change = reindex (rag.md §4).
**Postgres:** pgvector `<=>` is **distance**; similarity = 1 − distance; ORDER BY ascending. Dimension caps for indexes exist; check current docs.

## 3. Lexical, dense, hybrid
- Lexical (BM25/FTS) is a strong, cheap, explainable baseline; real gains over it are hard (Huyen ch6; Pai ch12). Weak on synonyms, typos, CJK word boundaries.
- Dense covers vocabulary mismatch; fails on exact tokens (error codes, SKUs, names, acronyms).
- **Hybrid when** IDs/codes/names matter or query mix is both kinds. Fuse by **reciprocal rank fusion** (no score normalisation; start constant ≈60) or weighted sum (needs per-source score normalisation; scores incomparable across engines/models). Default RRF.
- Don't strip stop words by default for lexical keys: phrases/titles break and IDF already downweights (J&M ch14). Use language-specific config consciously; stemming over-generalises (J&M ch2).
- Pre-filter by metadata in both branches; run branches in parallel.
- Hand-weighted business signals (recency, rating, authority) before learned ranking; log queries + actions to learn later (Vajjala ch7).
- Store extracted identifiers (error codes, product names) as metadata/keywords so lexical hits them (Huyen ch6).
**Verify:** eval split by query type (exact-token vs semantic); hybrid should win on both slices or you add cost for nothing.
**Pitfall:** score-weight tuning on tiny eval overfits; RRF has few knobs, prefer it.

## 4. Reranking
**Use when:** eval shows the answer is in the top-N candidates (N≈50–200) but not top-k. Diagnose first: if candidate recall is low, fix the first stage (reranker cannot recover) (HORP ch3).
- Cross-encoder over (query, chunk) pairs: default. LLM-as-reranker: pointwise yes/no acceptable; numeric scores unreliable; pairwise best but O(N²); latency and cost (Pai ch12; HORP ch3).
- Chain: relevance → diversity (MMR, λ tuned) → business logic (recency, in-stock, authority) (HORP ch3; Huyen ch6).
- After rerank use smaller k: irrelevant context induces hallucination (Pai ch8; Learning LangChain ch3). Reranker + small k often beats bigger generator.
- Recency weighting for time-sensitive corpora; combine with keyword weight.
- Cap candidates (latency scales linearly); run reranker locally if data-sensitive.
**Verify:** nDCG/MRR@k before/after on same set; p95 latency delta; context precision.
**Pitfall:** better reranker can *increase* confident errors when candidates include wrong-entity near-duplicates (AGR ch5) → scope first.

## 5. Contextual and enriched chunks
- Prepend 50–100 tokens situating the chunk in its document (generated or templated: title, section path, doc date, subject entity) before embedding AND lexical indexing (Huyen ch6). Templated is free and deterministic: try it first; generated context costs one LLM call per chunk and must be re-run when the doc changes *(derived)*.
- Add hypothetical questions the chunk answers (document-side query expansion, cuts query-time latency) and exact identifiers.
- Scope statements (units, currency, as-of, jurisdiction) as prefix (Pai ch11).
- Store the generation version; enrichment is versioned, not boolean.
**Pitfall:** generated context hallucinating facts into the index; sample-read 30 before bulk run; context text is not shown as the quote.

## 6. Query-side techniques
| Technique | Use when | Cost / risk |
|---|---|---|
| Follow-up → standalone rewrite | multi-turn chat | extra sequential LLM call; if referent unresolved, ask, don't guess |
| Strip command from query ("write a poem about X" → X); split semantic part vs metadata filter | LLM-facing UIs | filter extraction errors → validate filter against known values |
| Expansion (synonyms, multi-query) | vocabulary mismatch | recall up, precision down; fuse with RRF |
| Hypothetical-document (HyDE-style) | short/vague queries, dense only | topic drift; test vs plain |
| Decomposition (sub-questions) | multi-part, multi-hop | latency; sub-answers need per-entity retrieval |
| Per-entity retrieval for comparisons | "A vs B" | one query per entity, then compose |
| Routing | SQL vs KB vs none | misroute rate; eval router alone |
| Entity scoping | queries about a customer/plan/version | SQL predicate before similarity |
- Rewriter may decide "no search needed"; log it.
- Alias/synonym lists stay only if the eval improves; `unique(alias, scope)`.
- Min-similarity cutoff per embedding model from no-answer queries; scores not comparable across models.
- Ordering in prompt: best chunk adjacent to restated task; ordering matters mostly beyond ~5K tokens of context (Pai ch12; Berryman ch6). Book variants differ on query-before vs after context; test on your model.
**Verify:** per-technique A/B on the labelled set sliced by the query class it targets.

## 7. Structured and tabular retrieval
- Exact/relational questions → SQL or parameterised named query; least powerful tier that answers the class (AGR ch5).
- Model-written SQL/graph query: read-only role, views, statement timeout, bounded retries, schema in prompt (HORP ch9; Pai ch10) *(derived for SQL)*. Prefer parameterised RPCs.
- Retrieval tiers: lookup → parameterised template → composed query → text-to-query (max flexibility, least guarantee).

## 8. Graph and agentic retrieval
**Entry gate:** nameable failing query class on a hybrid+rerank baseline, 4 of 6 on HORP ch9 checklist (recurring multi-hop/time-bound/constraint queries failing; need deterministic grounding; existing ontology; value in relationships; long-term owner; ROI).
- Cheap first: metadata/date filters and SQL joins fix many "time-bound"/"intersection" cases (HORP ch9). Recursive CTE over an edges table before a graph DB (AGR ch1, ch3).
- Graph uses, cheapest first: (a) chunk enrichment: after vector hit, look up neighbours by chunk id; (b) entity-keyed retrieval (name+type, link by external id, hierarchy expansion: query "NoSQL" finds docs mentioning a child term) (Barrasa ch12); (c) LLM-written graph queries (invalid syntax, slow joins, timeouts); (d) corpus-wide summary graphs (expensive, stable corpora only).
- Costs: build effort, multi-hop latency, lost qualifiers, schema evolution, entity explosion/linking is the hard part, node/property RBAC (AGR ch1; HORP ch9).
- Entity resolution: evidence + score per link; strong-id vs possible match, never auto-merge possible; same name ≠ same entity; threshold by cost of wrong merge; validate by context (AGR ch3).
- Facts expire: tombstone with status, queries filter active.
- Agentic retrieval: loop of search → read → search with iteration cap, token budget, partial-result exit; only after eval shows single-pass failing; 1 agent first (AGR ch5; HORP ch10).
**Verify:** wins on the failing class without regressing lookup slice; build cost/latency reported.

## 9. Long context vs RAG
- Corpus fits (rule of thumb: roughly under a couple hundred thousand tokens, treat as stale-prone) and one audience → prompt cache, no retrieval (Huyen ch6).
- Long context doesn't remove RAG: cost and latency per token, positional loss, corpus rarely fits, per-user ACL (HORP ch10).
- Hybrid: retrieve wide, put more context but still rerank and trim.
- Retrieved chunk count is cost: tokens × volume. Measure quality at k = 3, 5, 10; choose the knee.
**Verify:** same eval at long-context vs retrieval; cost and p95 compared.

## 10. Citations and abstention
- Chunks sent with stable ids; answer cites ids; structured output (answer, claims, citation ids, location), not a string (HORP ch8).
- **Mechanical check:** every cited id ∈ retrieved set; page/timestamp resolves.
- **Citation recall** = claims fully supported by citations; **citation precision** = citations that support their claim (Alammar ch8). Two separate binary judge questions; spot-check against human labels.
- Numbers and named entities in the answer must appear in cited text (string match) (Pai ch8).
- Faithfulness: decompose answer into atomic claims, verify each against context (NLI classifier cheaper than LLM judge) (Huyen ch4). Add "claims beyond context" check: models pad with speculation even when told to be concise (Alammar ch8).
- Abstention path: (1) retrieval cutoff, (2) prompt instruction + allowed "not in sources" output, (3) judge on no-answer eval queries. Chain-of-note (per-chunk note: answers / context only / irrelevant) enables "I don't know" at cost of tokens (Pai ch12).
- Do not use model self-confidence as the abstain signal. Show retrieved sources to user; store thumbs with context (HORP ch3).
- Faithful-but-wrong → fix source; unfaithful → generation.
**Verify:** no-answer eval abstention rate vs false-abstention rate on answerable queries; report both.

## 11. Evaluation metrics (when which)
- recall@k (was it retrieved; vs labelled answers only: unlabelled relevant docs unknown), MRR (one chunk answers), nDCG (graded relevance; overkill when top 3–5 used), context precision. First-stage recall@N separate from final precision.
- Eval set: 20–50 real queries to start; include no-answer, paraphrase, negation, wrong-entity near-duplicates; label by doc+span. Synthetic only to supplement (HORP ch6).
- Compare vs no-retrieval baseline. Pairwise judging > pointwise for stability; judge versioned, validated on human labels.
- HORP's printed recall@k formula duplicates precision; do not copy it.

## 12. Pitfalls (stories)
1. Reranker added, quality unchanged: first stage never retrieved the chunk (candidate recall 40%).
2. Hybrid added, quality worse: weighted sum with unnormalised scores; BM25 scale dominated. RRF fixed it.
3. Chunker chosen by answer quality; ordering effect, not chunking, drove the gain.
4. Semantic chunker produced 30-token and 2000-token chunks; the long ones truncated at embed.
5. Query rewriter drifted topic on follow-ups ("and for last year?" lost the entity).
6. HyDE helped short queries, hurt exact-ID queries.
7. Graph built, never beat hybrid on lookup traffic; build cost permanent.
8. Citation IDs resolved but did not support the sentence (mechanical pass, semantic fail).

## 13. Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Recall@N low, rerank adds nothing | measure recall at candidate stage | first stage misses → widen N, hybrid, fix chunking |
| Exact IDs/codes not found | eval slice of exact-token queries; is there a lexical branch? | dense only → add FTS + RRF |
| Hybrid worse than either branch | fusion code: raw score sum? | unnormalised → RRF |
| Chunk length histogram bimodal | `select width_bucket(token_count…)` | semantic splitter/ no min-max → enforce bounds |
| Tail text of chunks unsearchable | search for a phrase from chunk end | truncation → limit assert |
| Query docs embedded with different call than queries | grep embed calls for mode/prefix param | asymmetry ignored → set modes |
| Similarity "0.9" for unrelated | no-answer query scores | dense always returns top-k → cutoff |
| Pgvector order reversed | grep `<=>` with `ORDER BY ... DESC` or `> threshold` | distance read as similarity → flip |
| Rewrite changes entity | log original vs rewritten | drift → keep entity slot, validate |
| Citations resolve but unsupported | judge sample on cited chunk vs sentence | mechanical-only check → add citation precision judge |
| Answer ignores a retrieved relevant chunk | context utilisation sample | chunk order/size → reorder, trim, smaller k |
| Latency from reranker | p95 stage trace | candidates too many → cap N, local cross-encoder |
| Graph queries timeout/invalid | error log of generated queries | free-form text-to-query → templates + read-only role |

## Further depth
HORP ch2-3, ch6, ch8-9; Pai ch11-12; Alammar ch8; Huyen ch6; Learning LangChain ch2-3; AGR ch1, ch3, ch5; Barrasa ch12; Vajjala ch7; J&M ch14.
