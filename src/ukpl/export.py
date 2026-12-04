"""Export: the serving layer for the public website.

Gold tables stay the source of truth. Once a month this stage writes the subset the website
needs to a Unity Catalog Volume, as gzipped CSV part files plus a small manifest:

    <out>/runs/<run_id>/areas/part-*.csv.gz        gold_area_dim
    <out>/runs/<run_id>/area_stats/part-*.csv.gz   gold_area_stats
    <out>/runs/<run_id>/sales/part-*.csv.gz        one row per sale, sorted by postcode
    <out>/latest.json                              manifest: which run is current + file list

The manifest is written last, so the website build never sees a half-written export.
The website build (web/scripts/fetch-data.mjs) downloads the files with the Databricks
Files API and turns them into static pages and per-postcode-sector JSON.
"""

from __future__ import annotations

import json
import os
import shutil
from datetime import datetime, timezone

from pyspark.sql import DataFrame
from pyspark.sql import functions as F

MANIFEST = "latest.json"
SCHEMA_VERSION = 1
RUNS_TO_KEEP = 2

SALES_COLUMNS = [
    "postcode",
    "saon",
    "paon",
    "street",
    "locality",
    "town_city",
    "transfer_date",
    "price_gbp",
    "property_type",
    "is_new_build",
    "tenure",
    "ppd_category",
]


def sales_for_web(fact: DataFrame) -> DataFrame:
    """Every sale with a postcode, in the compact shape the street lookup needs.

    Both PPD categories are kept: category B (repossessions, buy-to-let, company sales) is a
    real sale of that home, so it belongs in its history. The website labels it.
    """
    return (
        fact.where(F.col("postcode").isNotNull())
        .select(
            *[c for c in SALES_COLUMNS if c not in ("is_new_build", "tenure", "transfer_date")],
            F.date_format("transfer_date", "yyyy-MM-dd").alias("transfer_date"),
            F.when(F.col("is_new_build"), "Y").otherwise("N").alias("is_new_build"),
            F.substring("tenure", 1, 1).alias("tenure"),
        )
        .select(*SALES_COLUMNS)
    )


def _write_csv(df: DataFrame, path: str) -> None:
    (
        df.write.mode("overwrite")
        .option("header", "true")
        .option("compression", "gzip")
        .option("quoteAll", "true")
        .option("escape", '"')
        .option("emptyValue", "")
        .option("nullValue", "")
        .csv(path)
    )


def _part_files(directory: str) -> list[str]:
    return sorted(f for f in os.listdir(directory) if f.startswith("part-") and f.endswith(".gz"))


def export(
    area_dim: DataFrame,
    area_stats: DataFrame,
    fact: DataFrame,
    out: str,
    run_id: str | None = None,
    sales_parts: int = 64,
) -> dict:
    """Write one export run under `out` and point the manifest at it. Returns the manifest."""
    run_id = run_id or datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    run_dir = os.path.join(out, "runs", run_id)

    _write_csv(area_dim.coalesce(1), os.path.join(run_dir, "areas"))
    _write_csv(
        area_stats.orderBy("area_type", "area_code", "period").coalesce(4),
        os.path.join(run_dir, "area_stats"),
    )
    # Range-partitioned and sorted by postcode: each part file covers one contiguous block of
    # postcodes, so the website build can stream them in order with little memory.
    sales = sales_for_web(fact)
    _write_csv(
        sales.repartitionByRange(sales_parts, "postcode").sortWithinPartitions(
            "postcode", "street", "paon", "saon", "transfer_date"
        ),
        os.path.join(run_dir, "sales"),
    )

    stats_period = (
        area_stats.where("period = 'L12M'")
        .agg(F.min("period_start").alias("s"), F.max("period_end").alias("e"))
        .first()
    )
    date_range = fact.agg(F.min("transfer_date").alias("a"), F.max("transfer_date").alias("b"))
    first_sale, last_sale = date_range.first()

    manifest = {
        "schema_version": SCHEMA_VERSION,
        "run_id": run_id,
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "first_sale_date": first_sale.isoformat() if first_sale else None,
        "last_sale_date": last_sale.isoformat() if last_sale else None,
        "latest_12_months": {
            "start": stats_period["s"].isoformat() if stats_period["s"] else None,
            "end": stats_period["e"].isoformat() if stats_period["e"] else None,
        },
        "files": {
            name: [f"runs/{run_id}/{name}/{f}" for f in _part_files(os.path.join(run_dir, name))]
            for name in ("areas", "area_stats", "sales")
        },
    }
    _write_manifest(out, manifest)

    _prune_old_runs(out, keep=RUNS_TO_KEEP)
    return manifest


def _write_manifest(out: str, manifest: dict) -> None:
    target = os.path.join(out, MANIFEST)
    tmp = target + ".tmp"
    with open(tmp, "w") as fh:
        json.dump(manifest, fh, indent=2)
    try:
        os.replace(tmp, target)  # atomic on a local disk
    except OSError:  # some FUSE mounts do not support rename-over: copy instead
        shutil.copyfile(tmp, target)
        os.remove(tmp)


def _prune_old_runs(out: str, keep: int) -> None:
    runs_dir = os.path.join(out, "runs")
    runs = sorted(os.listdir(runs_dir))
    for old in runs[:-keep]:
        shutil.rmtree(os.path.join(runs_dir, old), ignore_errors=True)
