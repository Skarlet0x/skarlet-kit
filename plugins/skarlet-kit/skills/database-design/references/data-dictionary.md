# Data dictionary: meaning, naming, vague predicates, provenance, duplicates

Sources: Alexopoulos ch2-4, 6-7, 9, 12-14 (primary); Barrasa ch2, 9, 11; Agentic GraphRAG ch3; DDIA ch12; Bruce ch1 (data types). Gates: Gates section of `SKILL.md`.

## Where definitions live
- In the schema: `comment on table/column`; CHECK constraints and views as machine-readable definitions (natural-language specs drift from code, Barrasa ch2). Undocumented list: query `pg_description`/`information_schema` for objects without comments; fail CI on new ones.
- Table comment form: "One row per <thing> identified by <key>." Column comment: unit/currency/timezone/inclusivity, what NULL means, allowed values, source.
- Glossary: one canonical term per concept; term ≠ meaning. Renaming a concept = rename in docs, UI, prompts, code, conversation; grep banned aliases.
- Definition checks: stands alone; not circular (name reused as definition); says what kind of row it describes (genus + difference); scope matches the name, neither broader nor narrower.
- Model only what a feature uses. Every table/column/enum value serves a named role; "just in case" generic root categories are cut (Alexopoulos ch5, 13).

## Naming tests (Alexopoulos ch6)
1. Read the name in isolation; list its plausible meanings. >1 → rename.
2. Name vs definition: broader or narrower → rename. Examples: `customer` holding only private persons → `private_customer`; `car` vs `car_model`; `cost` → `construction_cost`; `broader` → `has_broader`.
3. Relationship/FK/join names are verb phrases or roles with direction (`owner_user_id`, `has_parent`), not `parent`, `link`, `related`.
4. Units, currency, timezone, inclusivity in the name or comment (`amount_minor_eur`, `ends_at_exclusive`).
5. No synonyms for same column in different tables; no same name for different things.
6. Avoid `is_x`/`is_not_x` pairs; derive the negation.
7. Name by function when unsure of semantics (`search_expands_to`, not `synonym`).

## Vague predicates
(active, important, premium, recent, similar, adult, healthy)
- Define **once**, in one view or function. Store the measurable fact; derive the label (`last_seen_at`, not `is_active`).
- Record: dimension(s), threshold, **context** it was set for, who/what decided, whether other contexts differ. One point on a gradation: neighbours just under are not different in kind.
- A threshold that gates a decision about people (eligibility, pricing, ban, risk) is a DECISIONS entry naming who it can harm (Alexopoulos ch15).
- Boolean/enum encoding a vague judgement fed to ML/LLM teaches the model the labeller's reading; give the number (Alexopoulos ch6).
- Mark crisp terms as crisp when a nearby term is vague.
- Never equate by string similarity or embedding nearness: related, broader, narrower, synonym are different (Alexopoulos ch5, 7).
- Pairwise-valid synonym lists are not set-valid: validate aliases as a set; add each alias via before/after diff on fixed queries (see `search.md`).

## Simplifications and scope notes
- A deliberate simplification (one default meaning, single parent, label ≤ N words) records: what it simplifies, **accepted error rate**, invariant a newcomer must keep, context it is optimised for (Alexopoulos ch6).
- Don't remove a legacy oddity before searching DECISIONS and git history; it may be a deliberate decision under live constraints (Alexopoulos ch8).
- Quality-dimension stance per dataset: accuracy vs completeness (quarantine-and-miss vs load-and-flag); written down (Alexopoulos ch9).
- Reconciliation proves copy fidelity, not truth. Report which one was measured. Measure error rate by labelled random sample; outlier flags find suspects, they do not measure quality.

## Enums and vocabularies
- Value earns its place with a differing behaviour or query. Granularity: distinguish only what you can support and act on.
- Every value defined; retire with `deprecated_at`, `replaced_by`; never reuse (see schema-evolution.md).
- Stored keys are stable machine keys; display strings are i18n.
- Standards over invention: ISO country/currency/language codes, BCP 47 for language tags. Do not import external labels/relations wholesale; link by their id.
- Do not mix kinds in one enum (state and type and source). One axis per column.

## Provenance and uncertainty
- Facts from an extractor/LLM are implicitly uncertain. Store: source, evidence passage, model + prompt version, extracted_at, `confidence`, review state. Keep in a **staging table** apart from asserted facts; promote on review/corroboration. Closed predicate vocabulary (Barrasa ch13; Agentic GraphRAG ch3).
- `confidence` (chance value is correct) is not `strength` (how strongly a vague predicate applies). An LLM's self-reported 0.8 is neither until calibrated on labelled data.
- Never use model-written labels as ground truth for the same labeller, or as eval truth (error amplification, Alexopoulos ch5).
- External reference data: link by their id; store `source`, `retrieved_at`, their version; copy only fields you verified; decide per field whether you follow upstream changes. Sample 20-50 rows across categories for systematic errors before trusting a feed; check it measures what you need (supply vs demand).
- Prefer per-source provenance column on every ingested row (`source`).
- Evidence thresholds: accepting a fact after k independent sightings cuts error, lowers recall of rare items.

## Duplicates and entity resolution
Pipeline (Barrasa ch9; Alexopoulos ch7, 13):
1. **Prepare:** keep raw; add normalized matching columns (case, trim, whitespace, unicode, canonical name order; real NULLs not the string "null"; derive year-of-birth not age). Blocking keys to avoid n² comparisons.
2. **Layered rules, separate steps** (traceable): strong-id exact match → auto-link; weak-id fuzzy match → *candidate* with score, never auto-merge; **conflicting strong id vetoes** fuzzy; nonidentifying features adjust score; below threshold drop. Score direction consistent (similarity, 0..1); distance/similarity inversions are a classic bug.
3. **Persist links**, not merges: per link store match type (exact / close / related), rule, evidence, score, run id, created_at. "Same" means every attribute of both applies; a "close" link must never be treated as identity.
4. **Master + references:** mint master id once, keep stable across runs; connected components can reshuffle ids, so components pick the surviving id and record others as references. Beats a `merged_into` chain. No cluster merges if two members hold different strong ids.
5. **Record rejected pairs** (`not_duplicate`) so re-runs do not re-propose them; likewise rejected tags/suggestions.
6. **Deltas:** source deletes and edits can split clusters; re-resolution must handle un-merge, not only add.
7. **Review as a set** not independent pairs; give reviewers definitions + examples. Record disagreement.
8. Assert cardinality invariants as tests (one phone per person; clusters == entities) and sample violations; surprises reveal households, fraud rings, ingestion bugs.
- A wrong link at a hub row corrupts every dependent; weight severity by fan-out.
- Intentional duplicates (trial abuse via throwaway emails) need ER on device/payment signals, not only email.

## Tabular type hygiene (Bruce ch1)
- Declare dtypes on ingest; auto-typing turns unseen values into NA or float. Sentinel zeros and mixed units are data bugs: investigate, don't delete. State percentile/median method when reporting; report robust stats for skewed data.

## Detect

| Symptom | Check | Likely cause → fix |
|---|---|---|
| Undocumented tables/columns | query for null `obj_description`/`col_description` | no definitions → add comments; CI guard |
| Column name broader/narrower than content | sample distinct values vs name | misnamed → rename via expand/contract + glossary |
| Boolean/enum answering "is X recent/active/important" | grep DDL for `is_*` vague adjectives; search code for hard-coded thresholds in several places | vague predicate with multiple definitions → one view; threshold in DECISIONS |
| Same threshold literal in 2+ files | grep numeric literals near the predicate name | duplicated rule → single function |
| Enum value with no code branch | grep value in code/queries | dead value → remove via deprecation |
| `type`/`kind` column driving different column sets, many NULLs | `count(*) filter (where col is null)` per kind | subtype missing or false subtype → table or drop the type |
| Fuzzy match auto-merged rows | merge job code: threshold only, no strong-id veto | missing veto → add rules 2-3 |
| Duplicates resurface after cleaning | no rejected-pair table | re-proposals → record negatives |
| Master ids change between runs | compare id sets across runs | derived from component id → mint once |
| LLM-extracted facts mixed with asserted facts | no `source`/`confidence`/status columns | no provenance → staging table |
| Two terms for one concept across UI, code, DB | grep glossary aliases | drift → rename everywhere |
| NULL meaning unclear | column comment missing "NULL means" | document: unknown / n/a / none |

## Further depth
Alexopoulos ch6 (bad descriptions), ch7 (bad semantics), ch12 (representation dilemmas), ch13-14 (content, evolution, skip-safe); Barrasa ch9 (entity resolution), ch11 (dependency invariants); Agentic GraphRAG ch3.
