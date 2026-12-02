# Interview notes: explaining this project

## The 60-second version

> "I built a Lakehouse on Azure Databricks for HM Land Registry's Price Paid Data: every house sale in England and Wales since 1995, about 30 million rows. The hard part is that each monthly release doesn't just add new sales; it also corrects and withdraws old ones. So I land each file into a Unity Catalog volume, fingerprint it so re-runs are safe, and keep it raw in Bronze. Silver types and validates it, sends bad rows to a rejects table with the reason, and applies the adds, changes and deletes with a Delta MERGE on the transaction id. Gold is a small star schema with monthly median prices, year-on-year growth by district and the new-build premium. It's a Python package deployed as a Databricks Asset Bundle, with unit tests and CI on GitHub Actions."

## Questions you'll probably be asked

**Why not just reload the whole file every month?**
The complete file is ~5 GB / 30M rows; a month's changes are tens of thousands. MERGE touches only those rows, is atomic, and keeps Delta history (time travel) so a bad load can be rolled back.

**What happens if the job runs twice?**
Bronze: the file's SHA-256 is already there, so it's skipped. Silver: the release is in the processed-releases log, so it's skipped. And applying the same changes twice gives the same result anyway (there's a test for that).

**What if a delete arrives for a sale you never loaded?**
The MERGE finds no match and does nothing. Tested.

**How do you handle bad data?**
Six rules (id, status, price, date, property type, postcode). Failing rows go to `silver_price_paid_rejects` with the rule names; nothing is dropped silently, so Bronze = Silver changes + rejects.

**Why is Bronze all strings?**
So a single malformed value can never fail ingestion, and I can always rebuild Silver from Bronze.

**Why median price?**
House prices are skewed by a few very expensive sales; the median reflects a typical sale.

**Why exclude category B?**
Repossessions, buy-to-lets and company purchases aren't normal market sales and would distort price figures.

**How would you scale it / what's next?**
Incremental Gold with Change Data Feed, Terraform for the Azure resources, a freshness alert if a release is missed, and a dashboard.

**Something that went wrong while building it?**
A unit test failed because Spark 4 / Databricks use ANSI mode: casting an empty price string to a number throws an error and would have crashed the monthly job. I switched to `try_cast`, so bad values become NULL and the quality rule rejects them.

## Things to be able to draw on a whiteboard

1. Bronze → quality → Silver/rejects → Gold, with what each layer guarantees.
2. The MERGE: incoming row with A/C/D on the left, Silver on the right, and the three outcomes.
3. The star schema: `fact_sales` in the middle, `dim_date` and the location/property attributes.
