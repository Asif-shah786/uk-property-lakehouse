"""Run the whole pipeline on this machine (local Spark + Delta), for website development.

Production runs on Databricks (see resources/ukpl_job.yml). This script calls the same
functions on real Land Registry files, so the website can be built and tested locally:

    python scripts/run_local.py ~/ukpl-data/pp-2025.csv --out ~/ukpl-data/web_export
    cd web && UKPL_EXPORT_DIR=~/ukpl-data/web_export npm run build
"""

from __future__ import annotations

import argparse
import logging
import os
import time

from delta import configure_spark_with_delta_pip
from pyspark.sql import SparkSession
from pyspark.sql import functions as F

from ukpl import bronze, export, gold, ingest, quality, silver

log = logging.getLogger("ukpl.local")


def spark_session(warehouse: str) -> SparkSession:
    builder = (
        SparkSession.builder.master("local[*]")
        .appName("ukpl-local")
        .config("spark.driver.memory", "8g")
        .config("spark.sql.session.timeZone", "UTC")
        .config("spark.sql.shuffle.partitions", "32")
        .config("spark.sql.warehouse.dir", warehouse)
        .config("spark.sql.extensions", "io.delta.sql.DeltaSparkSessionExtension")
        .config(
            "spark.sql.catalog.spark_catalog", "org.apache.spark.sql.delta.catalog.DeltaCatalog"
        )
    )
    return configure_spark_with_delta_pip(builder).enableHiveSupport().getOrCreate()


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("csv", nargs="+", help="Land Registry CSV files, oldest first")
    p.add_argument("--out", required=True, help="export directory")
    p.add_argument("--warehouse", default=os.path.expanduser("~/ukpl-data/warehouse"))
    a = p.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")

    spark = spark_session(a.warehouse)
    spark.sparkContext.setLogLevel("WARN")
    db = "ukpl_local"
    spark.sql(f"CREATE DATABASE IF NOT EXISTS {db}")
    t = {k: f"{db}.{k}" for k in ("bronze", "silver", "rejects", "fact", "area_stats", "area_dim")}

    started = time.time()
    for path in a.csv:
        path = os.path.abspath(os.path.expanduser(path))
        release = os.path.basename(path).removeprefix("pp-").removesuffix(".csv")
        sha = ingest.sha256_of(path)
        if bronze.already_ingested(spark, t["bronze"], sha):
            log.info("Bronze: %s already loaded, skipping", path)
            continue
        raw = bronze.add_audit_columns(bronze.read_raw_csv(spark, path), path, sha, release)
        bronze.append_to_bronze(raw, t["bronze"])
        changes = silver.conform(spark.table(t["bronze"]).where(F.col("_release") == release))
        valid, rejected = quality.split_valid_rejected(changes)
        rejected.write.format("delta").mode("append").saveAsTable(t["rejects"])
        silver.merge_into_silver(spark, valid, t["silver"])
        log.info("Silver: merged %s", release)

    def save(df, name):
        df.write.format("delta").mode("overwrite").option("overwriteSchema", "true").saveAsTable(
            t[name]
        )
        return spark.table(t[name])

    fact = save(gold.build_fact_sales(spark.table(t["silver"])), "fact")
    area_stats = save(gold.build_area_stats(fact), "area_stats")
    area_dim = save(gold.build_area_dim(fact), "area_dim")
    log.info("Gold: built")

    os.makedirs(a.out, exist_ok=True)
    manifest = export.export(area_dim, area_stats, fact, a.out, sales_parts=16)
    log.info(
        "Export: %s, %d silver rows, %d rejects, %.0fs",
        manifest["run_id"],
        fact.count(),
        spark.table(t["rejects"]).count(),
        time.time() - started,
    )


if __name__ == "__main__":
    main()
