# PricePaid website

The public front end of the UK Property Lakehouse: a fully static Next.js site built from the
Databricks `web_export` volume. See the main [README](../README.md#website) for how data flows in.

```bash
npm install
UKPL_EXPORT_DIR=~/data/web_export npm run build   # fetch + build data, then next build -> out/
npx serve out
```

| Script | What it does |
| --- | --- |
| `scripts/fetch-data.mjs` | Gets the export: a local folder (`UKPL_EXPORT_DIR`) or the Databricks Files API (`DATABRICKS_HOST`, `DATABRICKS_TOKEN`, `UKPL_EXPORT_PATH`), cached in `.next/cache` |
| `scripts/build-data.mjs` | Writes `public/data/` (area pages, per-postcode-sector sales, street indexes, search index) and `public/downloads/` |
