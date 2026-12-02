"""Data-quality rules applied on the way into Silver.

Bad rows are not dropped silently: they go to a rejects table with the names of
the rules they failed, so every row from Bronze ends up either in Silver or in
rejects, and the counts can be reconciled.
"""

from __future__ import annotations

from pyspark.sql import DataFrame
from pyspark.sql import functions as F

POSTCODE_PATTERN = r"^[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2}$"

# rule name -> SQL condition that must be TRUE for a good row
RULES: dict[str, str] = {
    "transaction_id_present": "transaction_id IS NOT NULL",
    "record_status_valid": "record_status IN ('A', 'C', 'D')",
    "price_positive": "price IS NOT NULL AND price > 0",
    "transfer_date_valid": (
        "transfer_date IS NOT NULL AND transfer_date >= DATE'1995-01-01' "
        "AND transfer_date <= current_date()"
    ),
    "property_type_valid": "property_type IN ('D', 'S', 'T', 'F', 'O')",
    # Postcode can be legitimately missing (e.g. new builds), but if present it must be valid.
    "postcode_format": f"postcode IS NULL OR postcode RLIKE '{POSTCODE_PATTERN}'",
}

# A delete only needs to identify the row it removes.
RULES_FOR_DELETES = {"transaction_id_present", "record_status_valid"}


def with_failed_rules(df: DataFrame) -> DataFrame:
    """Add `_failed_rules`: an array with the name of every rule the row breaks."""
    checks = []
    for name, condition in RULES.items():
        passed = F.coalesce(F.expr(condition), F.lit(False))
        if name not in RULES_FOR_DELETES:
            passed = passed | (F.col("record_status") == F.lit("D"))
        checks.append(F.when(~passed, F.lit(name)))
    return df.withColumn("_failed_rules", F.filter(F.array(*checks), lambda x: x.isNotNull()))


def split_valid_rejected(df: DataFrame) -> tuple[DataFrame, DataFrame]:
    checked = with_failed_rules(df).cache()
    valid = checked.where(F.size("_failed_rules") == 0).drop("_failed_rules")
    rejected = checked.where(F.size("_failed_rules") > 0)
    return valid, rejected
