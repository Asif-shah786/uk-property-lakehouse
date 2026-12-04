"""Entry points used by the Databricks job (see resources/ukpl_job.yml).

ukpl-bronze --catalog ukpl_dev --schema property --source monthly
ukpl-bronze --catalog ukpl_dev --schema property --source yearly --year 2025
ukpl-silver --catalog ukpl_dev --schema property
ukpl-gold   --catalog ukpl_dev --schema property
ukpl-export --catalog ukpl_dev --schema property
ukpl-publish --secret-scope ukpl --secret-key vercel_deploy_hook
"""

from __future__ import annotations

import argparse
import logging
import os
import urllib.request

from pyspark.sql import SparkSession
from pyspark.sql import functions as F

from ukpl import bronze, export, gold, ingest, quality, schema, silver

log = logging.getLogger("ukpl")


def _args(extra=None) -> argparse.Namespace:
    p = argparse.ArgumentParser()
    p.add_argument("--catalog", required=True)
    p.add_argument("--schema", required=True)
    if extra:
        extra(p)
    return p.parse_args()


def _tables(a: argparse.Namespace) -> dict[str, str]:
    fq = f"{a.catalog}.{a.schema}"
    return {
        "bronze": f"{fq}.bronze_price_paid",
        "silver": f"{fq}.silver_price_paid",
        "rejects": f"{fq}.silver_price_paid_rejects",
        "silver_log": f"{fq}._silver_processed_releases",
        "fact": f"{fq}.gold_fact_sales",
        "dim_date": f"{fq}.gold_dim_date",
        "monthly": f"{fq}.gold_monthly_prices",
        "yoy": f"{fq}.gold_district_yoy",
        "new_build": f"{fq}.gold_new_build_premium",
        "area_stats": f"{fq}.gold_area_stats",
        "area_dim": f"{fq}.gold_area_dim",
    }


def bronze_main() -> None:
    def extra(p):
        p.add_argument("--source", choices=["monthly", "yearly"], default="monthly")
        p.add_argument("--year", type=int)
        p.add_argument("--release", help="override the release label, e.g. 2026-11")

    a = _args(extra)
    spark = SparkSession.builder.getOrCreate()
    t = _tables(a)
    volume_root = f"/Volumes/{a.catalog}/{a.schema}/landing"

    if a.source == "yearly":
        if not a.year:
            raise SystemExit("--year is required with --source yearly")
        landed = ingest.land(schema.yearly_url(a.year), volume_root, "yearly", str(a.year))
    else:
        landed = ingest.land(schema.MONTHLY_UPDATE_URL, volume_root, "monthly", a.release)

    if bronze.already_ingested(spark, t["bronze"], landed.sha256):
        log.warning("Skipping %s: this exact file is already in Bronze", landed.path)
        return

    raw = bronze.read_raw_csv(spark, landed.path)
    audited = bronze.add_audit_columns(raw, landed.path, landed.sha256, landed.release)
    bronze.append_to_bronze(audited, t["bronze"])
    log.warning("Bronze: appended release %s from %s", landed.release, landed.path)


def silver_main() -> None:
    a = _args()
    spark = SparkSession.builder.getOrCreate()
    t = _tables(a)

    spark.sql(
        f"CREATE TABLE IF NOT EXISTS {t['silver_log']} (release STRING, processed_at TIMESTAMP)"
    )
    done = {r.release for r in spark.table(t["silver_log"]).select("release").collect()}
    pending = sorted(
        r._release
        for r in spark.table(t["bronze"]).select("_release").distinct().collect()
        if r._release not in done
    )

    for release in pending:  # oldest first, so later corrections win
        changes = silver.conform(spark.table(t["bronze"]).where(F.col("_release") == release))
        valid, rejected = quality.split_valid_rejected(changes)
        rejected.write.format("delta").mode("append").saveAsTable(t["rejects"])
        silver.merge_into_silver(spark, valid, t["silver"])
        spark.createDataFrame([(release,)], "release STRING").withColumn(
            "processed_at", F.current_timestamp()
        ).write.mode("append").saveAsTable(t["silver_log"])
        log.warning("Silver: merged release %s", release)


def gold_main() -> None:
    a = _args()
    spark = SparkSession.builder.getOrCreate()
    t = _tables(a)

    fact = gold.build_fact_sales(spark.table(t["silver"]))
    fact.write.format("delta").mode("overwrite").option("overwriteSchema", "true").saveAsTable(
        t["fact"]
    )
    fact = spark.table(t["fact"])  # read back: later aggregates reuse the stored table
    outputs = {
        "dim_date": gold.build_dim_date(fact),
        "monthly": gold.build_monthly_prices(fact),
        "yoy": gold.build_district_yoy(fact),
        "new_build": gold.build_new_build_premium(fact),
        "area_stats": gold.build_area_stats(fact),
        "area_dim": gold.build_area_dim(fact),
    }
    for key, df in outputs.items():
        df.write.format("delta").mode("overwrite").option("overwriteSchema", "true").saveAsTable(
            t[key]
        )
        log.warning("Gold: rebuilt %s", t[key])


def export_main() -> None:
    """Write the website's data files from Gold to a Volume (see ukpl/export.py)."""

    def extra(p):
        p.add_argument("--out", help="default: /Volumes/<catalog>/<schema>/web_export")

    a = _args(extra)
    spark = SparkSession.builder.getOrCreate()
    t = _tables(a)
    out = a.out or f"/Volumes/{a.catalog}/{a.schema}/web_export"
    manifest = export.export(
        spark.table(t["area_dim"]), spark.table(t["area_stats"]), spark.table(t["fact"]), out
    )
    log.warning(
        "Export: run %s written to %s (%d sales files)",
        manifest["run_id"],
        out,
        len(manifest["files"]["sales"]),
    )


def _secret(scope: str, key: str) -> str | None:
    try:
        from pyspark.dbutils import DBUtils  # only on Databricks

        return DBUtils(SparkSession.builder.getOrCreate()).secrets.get(scope, key)
    except Exception as exc:  # noqa: BLE001 - missing scope/key or not on Databricks
        log.warning("Could not read secret %s/%s: %s", scope, key, exc)
        return None


def publish_main() -> None:
    """Ask Vercel to rebuild the website, which pulls the new export from the Volume.

    The deploy hook URL is a secret (anyone with it can trigger builds), so it is read from a
    Databricks secret scope, or from VERCEL_DEPLOY_HOOK when run elsewhere.
    """
    p = argparse.ArgumentParser()
    p.add_argument("--secret-scope", default="ukpl")
    p.add_argument("--secret-key", default="vercel_deploy_hook")
    a = p.parse_args()

    hook = os.environ.get("VERCEL_DEPLOY_HOOK") or _secret(a.secret_scope, a.secret_key)
    if not hook:
        log.warning("No Vercel deploy hook configured: skipping website rebuild")
        return
    req = urllib.request.Request(hook, method="POST")
    with urllib.request.urlopen(req, timeout=60) as resp:
        log.warning("Vercel deploy hook answered %s", resp.status)
