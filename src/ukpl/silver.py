"""Silver: one clean, typed row per sale, kept up to date with Land Registry corrections.

Every monthly release carries a Record Status per row:
  A = new sale, C = correction to an earlier sale, D = sale withdrawn.
Silver applies those with a Delta MERGE keyed on transaction_id, so the table
always matches the latest official position (no duplicates, no withdrawn sales).

The logic is split in two on purpose:
- `apply_changes` is pure PySpark: easy to unit-test without Delta.
- `merge_into_silver` runs the same logic as a Delta MERGE on Databricks.
Tests check that both give the same result.
"""

from __future__ import annotations

from pyspark.sql import DataFrame, SparkSession, Window
from pyspark.sql import functions as F

SILVER_COLUMNS = [
    "transaction_id",
    "price",
    "transfer_date",
    "postcode",
    "postcode_area",
    "postcode_district",
    "property_type",
    "old_new",
    "duration",
    "paon",
    "saon",
    "street",
    "locality",
    "town_city",
    "district",
    "county",
    "ppd_category",
    "record_status",
    "_release",
    "_source_file",
    "_ingested_at",
]

_TEXT_COLUMNS = [
    "transaction_id",
    "postcode",
    "property_type",
    "old_new",
    "duration",
    "paon",
    "saon",
    "street",
    "locality",
    "town_city",
    "district",
    "county",
    "ppd_category",
    "record_status",
]


def _clean(col: str):
    """Trim and turn empty strings into NULL."""
    trimmed = F.trim(F.col(col))
    return F.when(trimmed == "", None).otherwise(trimmed)


def conform(bronze: DataFrame) -> DataFrame:
    """Types, cleaning and derived columns. Input: Bronze rows (all strings)."""
    df = bronze
    for c in _TEXT_COLUMNS:
        df = df.withColumn(c, _clean(c))
    return (
        df.withColumn("postcode", F.upper("postcode"))
        # try_* turn malformed values into NULL instead of failing the whole job
        # (Spark 4 / Databricks run in ANSI mode, where a plain cast of "" raises an error).
        # The quality rules then send those rows to the rejects table.
        .withColumn("price", F.expr("try_cast(price AS BIGINT)"))
        # source format is "YYYY-MM-DD 00:00"; the time part is always midnight
        .withColumn(
            "transfer_date",
            F.expr("CAST(try_to_timestamp(substring(transfer_date, 1, 10), 'yyyy-MM-dd') AS DATE)"),
        )
        .withColumn("postcode_area", F.regexp_extract("postcode", r"^([A-Z]{1,2})[0-9]", 1))
        .withColumn("postcode_area", F.when(F.col("postcode_area") != "", F.col("postcode_area")))
        .withColumn("postcode_district", F.split("postcode", " ").getItem(0))
        .select(*SILVER_COLUMNS)
    )


def _status_rank():
    status = F.col("record_status")
    return F.when(status == "D", 3).when(status == "C", 2).otherwise(1)


def latest_change_per_id(changes: DataFrame) -> DataFrame:
    """Keep one change per transaction_id: the newest; on a tie, D beats C beats A."""
    w = Window.partitionBy("transaction_id").orderBy(
        F.col("_release").desc(), F.col("_ingested_at").desc(), _status_rank().desc()
    )
    return changes.withColumn("_rn", F.row_number().over(w)).where("_rn = 1").drop("_rn")


def apply_changes(current: DataFrame | None, changes: DataFrame) -> DataFrame:
    """Pure-Spark version of the Silver MERGE. Returns the new state of Silver."""
    changes = latest_change_per_id(changes)
    upserts = changes.where(F.col("record_status") != "D").select(*SILVER_COLUMNS)
    if current is None:
        return upserts
    untouched = current.join(changes.select("transaction_id"), "transaction_id", "left_anti")
    return untouched.select(*SILVER_COLUMNS).unionByName(upserts)


def ensure_silver_table(spark: SparkSession, table: str, like: DataFrame) -> None:
    from delta.tables import DeltaTable

    (
        DeltaTable.createIfNotExists(spark)
        .tableName(table)
        .addColumns(like.select(*SILVER_COLUMNS).schema)
        # Liquid clustering on the MERGE key lets Delta skip files when matching ids.
        .clusterBy("transaction_id")
        .execute()
    )


def merge_into_silver(spark: SparkSession, changes: DataFrame, table: str) -> None:
    from delta.tables import DeltaTable

    changes = latest_change_per_id(changes).select(*SILVER_COLUMNS)
    ensure_silver_table(spark, table, changes)
    (
        DeltaTable.forName(spark, table)
        .alias("t")
        .merge(changes.alias("s"), "t.transaction_id = s.transaction_id")
        .whenMatchedDelete(condition="s.record_status = 'D'")
        .whenMatchedUpdateAll(condition="s.record_status <> 'D'")
        .whenNotMatchedInsertAll(condition="s.record_status <> 'D'")
        .execute()
    )
