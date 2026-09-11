# Ship gate — data pipelines and warehouses

Practice standards live in the `data-quality` skill. This is the release dimension only.

## Before the run

- Migrations and model changes replayed against a **copy of production data**, not an empty dev warehouse.
- The change is backward compatible with whatever currently reads these tables. A renamed column breaks a dashboard you do not own and will hear about from a person, not a monitor.
- Downstream consumers identified: dashboards, reverse-ETL syncs, exports, other teams' models. Renaming or dropping anything without that list is how reporting silently breaks.
- New indexes created concurrently where the engine supports it; a plain index build locks the table.
- Cost estimated for the first full run. A change to a partition filter or a join key can turn a cheap query into an expensive one, and warehouses bill for the mistake immediately.

## The run

- Idempotent: re-running produces the same result, not duplicates. Verify by running it twice against a copy.
- Bounded and resumable. A long unresumable backfill will fail near the end.
- Row counts compared against source and against the previous run, with a stated tolerance.
- Reconciliation query passes: a total in the output matches the same total computed from the source.
- Bad rows quarantined with a reason and counted, not silently dropped.

## After

- Freshness monitor updated for any new table, so a pipeline that stops running raises an alert instead of looking like a quiet week.
- Tests exist for the new model: uniqueness on the key, not-null on required columns, accepted values on enums.
- Grain documented. Most "the numbers don't match" incidents are two models at different grains being joined.
- Retention and personal-data handling applied to derived tables and extracts, not only the source.
- Rollback stated. For an additive change that is dropping the new table; for a destructive one it is the snapshot you took first — confirm you took it.
