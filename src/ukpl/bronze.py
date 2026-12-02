"""Bronze: the raw data exactly as received, plus audit columns.

Rules for this layer:
- every column is a string (see schema.RAW_SCHEMA), so nothing is lost or rejected here
- rows are only ever appended
- each row records where and when it came from, so any Silver/Gold row can be traced back
"""

from __future__ import annotations

from pyspark.sql import DataFrame, SparkSession
from pyspark.sql import functions as F

from ukpl.schema import RAW_SCHEMA

AUDIT_COLUMNS = ["_source_file", "_source_sha256", "_release", "_ingested_at"]


def read_raw_csv(spark: SparkSession, path: str) -> DataFrame:
    return (
        spark.read.format("csv")
        .schema(RAW_SCHEMA)
        .option("header", "false")
        .option("quote", '"')
        .option("escape", '"')
        .option("mode", "PERMISSIVE")
        .load(path)
    )


def add_audit_columns(df: DataFrame, source_file: str, sha256: str, release: str) -> DataFrame:
    return (
        df.withColumn("_source_file", F.lit(source_file))
        .withColumn("_source_sha256", F.lit(sha256))
        .withColumn("_release", F.lit(release))
        .withColumn("_ingested_at", F.current_timestamp())
    )


def already_ingested(spark: SparkSession, bronze_table: str, sha256: str) -> bool:
    if not spark.catalog.tableExists(bronze_table):
        return False
    return spark.table(bronze_table).where(F.col("_source_sha256") == sha256).limit(1).count() > 0


def append_to_bronze(df: DataFrame, bronze_table: str) -> None:
    df.write.format("delta").mode("append").option("mergeSchema", "false").saveAsTable(bronze_table)
