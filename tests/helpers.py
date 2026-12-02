"""Builders for small, readable test data in the exact Bronze shape."""

from __future__ import annotations

from datetime import datetime

from pyspark.sql import DataFrame, SparkSession
from pyspark.sql.types import StringType, StructField, StructType, TimestampType

from ukpl.schema import COLUMN_NAMES

BRONZE_SCHEMA = StructType(
    [StructField(c, StringType(), True) for c in COLUMN_NAMES]
    + [
        StructField("_source_file", StringType(), True),
        StructField("_source_sha256", StringType(), True),
        StructField("_release", StringType(), True),
        StructField("_ingested_at", TimestampType(), True),
    ]
)

DEFAULTS = {
    "price": "250000",
    "transfer_date": "2025-06-30 00:00",
    "postcode": "S10 2TN",
    "property_type": "S",
    "old_new": "N",
    "duration": "F",
    "paon": "12",
    "saon": "",
    "street": "EXAMPLE ROAD",
    "locality": "",
    "town_city": "SHEFFIELD",
    "district": "SHEFFIELD",
    "county": "SOUTH YORKSHIRE",
    "ppd_category": "A",
    "record_status": "A",
}


def sale(transaction_id: str, release: str = "2025", **overrides) -> dict:
    row = {"transaction_id": transaction_id, **DEFAULTS, **overrides}
    row.update(
        _source_file=f"/landing/pp-{release}.csv",
        _source_sha256=f"sha-{release}",
        _release=release,
        _ingested_at=datetime(2026, 1, 1) if len(release) == 4 else datetime(2026, 12, 1),
    )
    return row


def bronze_df(spark: SparkSession, rows: list[dict]) -> DataFrame:
    return spark.createDataFrame(
        [tuple(r.get(f.name) for f in BRONZE_SCHEMA.fields) for r in rows], BRONZE_SCHEMA
    )
