# Decisions, documentation, trade-offs, risk

Where the docs live and which repos need them: `repo-structure` → `references/docs-matrix.md`; starting templates: `project-bootstrap` → `templates/docs/` (ARCHITECTURE.md, DECISIONS.md). This file: judgment, plus the fields an entry needs.

## Does it need a decision entry?
Yes if costly to change, or each option has significant trade-offs (R&F ch2, 21, 27). Architecturally significant: structure, characteristics, dependencies, interfaces (contracts, versioning, deprecation), construction techniques. Always: new store/service/queue/framework-level dependency, shared store, async hop, auth model. No: special-purpose library, reversible trivia. Design effort proportional to irreversibility (Reilly ch5).
- Boring by default: each genuinely new technology = entry; flag >2 new per project (Reilly ch7). Not deciding is a decision: say what you wait for.
- Last responsible moment: decide when cost of waiting exceeds risk of deciding; validate with implementers. A "postpone" decision requires "waiting for" and a re-decide date (Reilly ch3; R&F ch21).
- Before removing an odd legacy structure: search DECISIONS and git history; assume inherited decisions had reasons.

## Writing the entry (what is non-obvious)
- Affirmative voice ("We will"). Status closed set: proposed/accepted/superseded (+rejected, +implementing/on hold optional); proposed = awaiting owner's yes.
- Context lists 2-3 concrete scenarios (change X, add Y, fail Z) and ends in one business question (Ford ch15).
- Each option states its downside, not only benefits. Include do-nothing.
- **Weighted comparison:** rows ordered by the top-3 driving characteristics; no raw +/- tally (R&F ch27 "out of context"). Driving characteristics must be measurable; decompose composites ("agile" = modularity + deployability + testability).
- Rationale has both a technical and a business justification; no business value => reconsider (Groundhog Day: undocumented rationale gets re-litigated).
- Consequences: what we accept, reversibility, **revisit-when** trigger (metric/threshold), **Compliance** line: the fitness function/CI check, or `manual: <cadence>` (a check that never runs validates nothing).
- Supersede, never edit history; two-way links; IDs never reused. One system of record; link rather than copy (email-driven architecture antipattern).
- Never write "best practice" as justification; state context.
- Design it twice (Ousterhout ch11): two radically different options for each new interface/schema before choosing.
- Trade-off statement form: "X vs Y: which matters more for the business?"
- Workaround that trades one characteristic for another (cache for speed): re-check against the top characteristic and record (R&F ch26).

## Characteristics worksheet
1. Translate domain concerns into candidate characteristics; decompose composites.
2. Add implicit ones from domain knowledge (e.g. registration closes in 10 minutes => burst).
3. Keep <=3 drivers; name the least important (cull test).
4. State availability as downtime budget per area (minutes/year), not "nines" or "zero downtime"; scalable = growth over time, elastic = burst; give numbers.
5. Percentiles (p50/p95/p99) not averages; performance budgets.
6. Goals contain no implementation; a goal naming a tool is a smuggled decision.

## ARCHITECTURE.md judgment
- Opens with purpose, users, scope, non-goals, quality goals, constraints. Component table: one-sentence responsibility without "and". Must-run-before orderings (temporal coupling) listed in workflows. Layers open/closed with reasons if layered. Allowed module edges listed.
- Every box traces to a requirement or characteristic (accidental vs essential complexity).
- Each external dependency: SLA or "none", rate cap, degraded behaviour. Sync dependency on a failing service removes fault isolation: say so.
- Security/data/operations lines: "none, because ..." rather than blank (Reilly ch5). Operations: who runs, monitors, restores, is paged (solo: you + channel).
- Status line with dates; doc updated in the same change as behaviour.

## Diagrams (R&F ch23)
- Name the level (context / container / component). Show whole before zooming in. One big simple picture beats many.
- Title and label every node and edge. Arrow = data direction. Solid = synchronous, dashed = asynchronous. Key if shapes ambiguous. Not colour alone. Consistent shapes. Layer: topology first, details second.
- Low fidelity first; no attachment to the pretty version.

## Risk (R&F ch22)
- Impact (1-3) x likelihood (1-3): 1-2 low, 3-4 medium, 6-9 high. Rate impact first. Unknown likelihood = 3; unknown/unproven technology = 9.
- Criteria = critical characteristics; context = domain areas (not services). Track direction (trend), not just level.
- Solo risk storming: one criterion at a time, one table in ARCHITECTURE; weigh mitigation cost vs business value.
- Check third-party SLA against need (99.9% ~8.8 h/yr; 99.99% ~52 min/yr).
- Rate real vs perceived risk (frozen caveman).
- Build and verify rollback before a risky refactor.

## Reilly review pitfalls (design review)
Domain harder than it looks (money, time, scheduling, permissions)? Hard case deferred? Small problem made big? Really a rewrite? "Might need it later"? Operable at 3 am? Plan relies on "every user just needs to ..."? Serves the next 3 years? Success metric = fewer things to run, deploy, monitor, delete. Be most sceptical of self-started projects. Findings labelled blocking / optional / preference; approach-level issues before details (Reilly ch5, 7, 8).

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| New dependency/service/queue in diff, no DECISIONS entry | diff manifests, infra files vs DECISIONS | undocumented decision -> write entry |
| Entry lacks status/context/decision/consequences/compliance | script over DECISIONS.md headings | incomplete -> fill |
| Row "superseded by N" without N saying "supersedes" | script over index | broken history -> link both ways |
| Options table with no downsides or equal weights | read entry | unweighted tally -> weight by top-3 |
| Decision with no revisit trigger or manual cadence | read Consequences | rot -> add trigger/cadence |
| Goal names a technology ("serverless API") | read Goals | smuggled decision -> move to Design |
| "Best practice"/"industry standard" as rationale | grep | no trade-off -> redo analysis |
| ARCHITECTURE component table != directories | diff table vs `ls src` | drift -> update |
| Mermaid edge without label; no key | regex for `-->` edges lacking a label | ambiguous diagram -> label |
| Availability stated as "99.9" or "always up" | grep quality goals | unmeasured -> minutes/year per area |
| Dependency without SLA/degraded behaviour | read dependency list | unmanaged risk -> record |
| Unknown tech rated low risk | read risk table | optimism -> 9 until spiked |
| Doc says X, code does Y | read both; trace one workflow | drift -> fix doc or code in same change |

## Pitfalls
- ADRs written after the fact with no alternatives: they record history, not reasoning.
- Option tables that omit do-nothing.
- Decision file as dumping ground for meeting notes/logs.
- Diagram of intended design never reconciled with code.

## Further depth
R&F ch1-2, 4-5, 21-23, 27; Ford ch1, 15; Reilly ch3, 5, 7; Ousterhout ch11.
