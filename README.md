# UK Property Lakehouse

An end-to-end Databricks Lakehouse for **every residential property sale in England and Wales since 1995**: HM Land Registry Price Paid Data, about 30 million rows, refreshed monthly.

The interesting part is not loading the data once, it is **keeping it correct every month**. Each monthly release contains new sales *and* corrections and withdrawals of earlier sales. This pipeline applies them with a Delta Lake `MERGE`, so the tables always match the official record: no duplicates, no withdrawn sales, and every row traceable to the file it came from.

![CI](https://github.com/Asif-shah786/uk-property-lakehouse/actions/workflows/ci.yml/badge.svg)

**Live website:** [PricePaid](https://pricepaid.vercel.app), the public front end built from this pipeline's Gold layer (see [Website](#website)).

## Business questions answered

1. How have house prices moved month by month in each district and property type?
2. Which districts grew fastest year on year?
3. How big is the new-build premium, and where?

## Architecture

```mermaid
flowchart LR
    LR[(HM Land Registry<br/>monthly + yearly CSV)] -->|download, SHA-256| V[/UC Volume<br/>landing/]
    V --> B[Bronze<br/>raw strings + audit columns<br/>append-only]
    B --> Q{Quality rules}
    Q -->|failed| R[Silver rejects<br/>with rule names]
    Q -->|passed| S[Silver<br/>typed, 1 row per sale<br/>MERGE on A/C/D]
    S --> F[Gold fact_sales]
    F --> D[gold_dim_date]
    F --> M[gold_monthly_prices]
    F --> Y[gold_district_yoy]
    F --> N[gold_new_build_premium]
    F --> AS[gold_area_stats]
    F --> AD[gold_area_dim]
    AS --> X[/UC Volume<br/>web_export/]
    AD --> X
    F --> X
    X -->|Files API, at build time| W[Website on Vercel]
```

| Layer | Table | What it holds |
| --- | --- | --- |
| Bronze | `bronze_price_paid` | Every row of every file exactly as received, all strings, plus `_source_file`, `_source_sha256`, `_release`, `_ingested_at` |
| Silver | `silver_price_paid` | One typed row per sale, with Land Registry corrections and deletions applied; clustered by `transaction_id` |
| Silver | `silver_price_paid_rejects` | Rows that failed a quality rule, with the rule names |
| Gold | `gold_fact_sales` | Star-schema fact: price, date key, decoded property type, tenure, new-build flag, location |
| Gold | `gold_dim_date` | Date dimension |
| Gold | `gold_monthly_prices` | Median and mean price by month × district × property type |
| Gold | `gold_district_yoy` | Yearly median and year-on-year % change per district |
| Gold | `gold_new_build_premium` | New-build vs existing-home median per district, year and type |
| Gold | `gold_area_stats` | Sales count, quartiles and mean per area (country, county, council, postcode district) × year or rolling 12 months × property type × new-build, in one `GROUPING SETS` pass |
| Gold | `gold_area_dim` | Every area with a display name and its parent council and county |
| Export | `web_export` volume | Gzipped CSV + `latest.json` manifest that the website build downloads |

## How the monthly corrections work

Every monthly row carries a Record Status:

| Status | Meaning | What Silver does |
| --- | --- | --- |
| `A` | new sale | insert |
| `C` | correction to an earlier sale | update that `transaction_id` |
| `D` | sale withdrawn | delete that `transaction_id` |

```python
silver.merge(changes, "t.transaction_id = s.transaction_id")
    .whenMatchedDelete("s.record_status = 'D'")
    .whenMatchedUpdateAll("s.record_status <> 'D'")
    .whenNotMatchedInsertAll("s.record_status <> 'D'")
```

The same rules are also written as plain PySpark (`silver.apply_changes`). Unit tests check the edge cases (a correction, a delete for an id never seen, the same id added and deleted in one batch, re-running a release), and a CI test checks the Delta `MERGE` gives the same result.

## Data quality

| Rule | Check |
| --- | --- |
| `transaction_id_present` | id is not null |
| `record_status_valid` | A, C or D |
| `price_positive` | price parses and is > 0 |
| `transfer_date_valid` | parses, between 1995-01-01 and today |
| `property_type_valid` | D, S, T, F or O |
| `postcode_format` | UK postcode format, or empty |

Bad rows never crash the job and are never silently dropped: they go to the rejects table with the names of the rules they failed, so `bronze rows = silver changes + rejects` always reconciles.

## Run it

**Locally (tests only):**

```bash
pip install -e ".[dev]"
pytest                    # unit tests on local Spark
UKPL_DELTA=1 pytest       # also the Delta MERGE test (downloads Delta jars)
```

**On Azure Databricks:**

1. Run `resources/setup.sql` once to create the catalog, schema and landing volume.
2. Put your workspace URL in `databricks.yml`, then:

```bash
pip install build
databricks auth login --host https://adb-<id>.azuredatabricks.net
databricks bundle deploy -t dev
databricks bundle run ukpl_backfill_year -t dev --params year=2025   # repeat per year
databricks bundle run ukpl_monthly -t dev
```

## Website

`web/` is a Next.js static site, **PricePaid**, that puts the Gold layer in front of the public: sold prices for every street, price trends and rankings for every county, council area and postcode district, a fair-price check, and CSV downloads.

How a monthly refresh reaches the site:

1. `ukpl_monthly` runs Bronze → Silver → Gold as before, then `web_export` writes the website files to the `web_export` volume (manifest written last, so a build never sees half an export).
2. `web_publish` calls a Vercel deploy hook (URL stored in the Databricks secret `ukpl/vercel_deploy_hook`).
3. Vercel's build runs `web/scripts/fetch-data.mjs`, which downloads the export with the Databricks Files API, then `build-data.mjs`, which writes ~2,800 area pages and one JSON file per postcode sector for the street lookup. The export is cached between builds, so the site still builds if the workspace is stopped.

Everything is generated at build time, so there is no server or database to pay for. Builds happen on Vercel because the street-level output is far larger than the 100 MB the Hobby plan accepts from a local upload.

**Run the site locally** from a local pipeline run:

```bash
python scripts/run_local.py ~/data/pp-2024.csv ~/data/pp-2025.csv --out ~/data/web_export
cd web && npm install
UKPL_EXPORT_DIR=~/data/web_export npm run build && npx serve out
```

**Vercel project settings:** root directory `web`; environment variables `DATABRICKS_HOST`, `DATABRICKS_TOKEN` (a service principal or PAT with READ VOLUME on `web_export`), `UKPL_EXPORT_PATH=/Volumes/ukpl_prod/property/web_export`, `NEXT_PUBLIC_SITE_URL`.

## Repository layout

```
src/ukpl/        ingest.py  bronze.py  quality.py  silver.py  gold.py  export.py  cli.py  schema.py
scripts/         run_local.py: the whole pipeline on local Spark + Delta
web/             the public website (Next.js, static export, Vercel)
tests/           unit tests + a sample of the real file format
resources/       Databricks job definitions + one-time SQL setup
databricks.yml   Databricks Asset Bundle (dev/prod targets)
docs/            design decisions and interview notes
```

## Design decisions

The reasons behind each choice, and the alternatives considered, are in [docs/decisions.md](docs/decisions.md).

## Roadmap

- [x] Bronze / Silver / Gold with monthly CDC MERGE and data-quality rejects
- [x] Unit tests + GitHub Actions CI
- [ ] Backfill 2020–2025 on Azure Databricks and record row counts and run times here
- [x] Public website on Vercel, rebuilt from the Gold layer every month
- [ ] Terraform for the Azure resources
- [ ] Data freshness alert if a monthly release is missed

## Data licence

Contains HM Land Registry data © Crown copyright and database right 2021. This data is licensed under the Open Government Licence v3.0.
