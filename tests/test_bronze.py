from pathlib import Path

from ukpl import bronze
from ukpl.schema import COLUMN_NAMES

SAMPLE = str(Path(__file__).parent / "data" / "sample_monthly.csv")


def test_reads_headerless_csv_with_all_16_columns_as_strings(spark):
    df = bronze.read_raw_csv(spark, SAMPLE)
    assert df.columns == COLUMN_NAMES
    assert all(t == "string" for _, t in df.dtypes)
    assert df.count() == 4


def test_keeps_commas_inside_quoted_fields(spark):
    row = bronze.read_raw_csv(spark, SAMPLE).where("transaction_id = '{TEST-0003}'").first()
    assert row.paon == "WOODHOUSE COURT, 7"
    assert row.saon == "FLAT 3"


def test_audit_columns_record_where_each_row_came_from(spark):
    df = bronze.add_audit_columns(
        bronze.read_raw_csv(spark, SAMPLE), "/landing/monthly/pp-2026-11.csv", "abc123", "2026-11"
    )
    for col in bronze.AUDIT_COLUMNS:
        assert col in df.columns
    row = df.first()
    assert row._release == "2026-11"
    assert row._source_sha256 == "abc123"
    assert row._ingested_at is not None
