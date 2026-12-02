# Design decisions

Each entry: what was decided, why, and what was considered instead.

## 1. Bronze keeps every column as a string

**Why:** if the source sends one malformed value, a typed schema would fail the whole load or silently turn it into NULL. As strings, Bronze always loads and keeps exactly what was received, which makes it possible to replay Silver at any time.
**Instead:** typed Bronze (rejected: one bad row stops the pipeline).

## 2. Files are fingerprinted with SHA-256 before loading

**Why:** the monthly file has the same name every month. The hash tells us whether *this exact content* is already in Bronze, so re-running the job never double-loads.
**Instead:** trusting the file name or the run date (rejected: not safe on re-runs).

## 3. Silver uses MERGE on `transaction_id`, driven by Record Status

**Why:** Land Registry sends corrections (C) and withdrawals (D) of earlier sales. Appending would create duplicates and keep withdrawn sales; overwriting the whole table every month would mean reloading ~30M rows to apply a few thousand changes. MERGE changes only the affected rows, atomically.
**Instead:** monthly full reload from the 5 GB complete file (simpler, but slow and costly), or append-only with "latest row" views (shifts the complexity to every reader).

## 4. Logic written twice: pure PySpark and Delta MERGE

**Why:** the pure version (`apply_changes`) runs in fast unit tests without Delta. A separate test proves the MERGE gives the same answer, so the tested logic is the deployed logic.

## 5. Within one batch, a delete beats a change beats an add

**Why:** if an id appears more than once in a release, the safest final state is the most "final" action. Tested in `test_same_id_twice_in_one_batch_delete_wins`.

## 6. Releases are applied oldest first, and each release only once

**Why:** a correction in March must not be undone by re-applying January. A small log table records which releases Silver has processed.

## 7. Bad rows go to a rejects table, never dropped

**Why:** silent drops make numbers impossible to reconcile. Rejects carry the names of the failed rules, so a data issue can be explained, not just counted. Deletes only need an id, so a withdrawal with junk in other columns is still applied.

## 8. `try_cast` instead of `cast`

**Why:** Databricks and Spark 4 run in ANSI mode, where `CAST('' AS BIGINT)` raises an error and fails the job. `try_cast` gives NULL, and the quality rule rejects the row. A unit test caught this.

## 9. Liquid clustering on `transaction_id` for Silver

**Why:** MERGE looks rows up by id; clustering on the key lets Delta skip files that cannot contain the incoming ids.
**Instead:** partitioning by year (rejected: corrections arrive for any year, so every MERGE would touch many partitions).

## 10. Gold price statistics use PPD category A only

**Why:** category B is repossessions, buy-to-lets and sales to companies; mixing them in would distort "what does a home cost here". `gold_fact_sales` keeps both, flagged with `is_standard_sale`.

## 11. Median, not mean, as the headline price

**Why:** house prices are right-skewed: a few very expensive sales pull the mean up. The median is what a typical buyer paid. The mean is still published for comparison.

## 12. Gold is rebuilt in full each month

**Why:** Gold is derived entirely from Silver and is cheap to rebuild once a month. A full rebuild can never drift from Silver.
**Next step if it grows:** incremental Gold using Delta Change Data Feed from Silver.

## 13. Databricks Asset Bundle + Python wheel

**Why:** code, job definition and environments are versioned together in Git and deployed with one command to dev or prod. Logic lives in a tested Python package, not in notebooks.
