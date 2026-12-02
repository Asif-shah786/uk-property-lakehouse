"""The heart of the project: applying Land Registry Add / Change / Delete records."""

import datetime as dt

import pytest
from helpers import bronze_df, sale

from ukpl import silver


def _state(df):
    return {r.transaction_id: r for r in df.collect()}


@pytest.fixture
def initial(spark):
    """Silver after the 2025 yearly backfill: three sales."""
    rows = [sale("{A}"), sale("{B}", price="300000"), sale("{C}", postcode="S11 8YA")]
    return silver.apply_changes(None, silver.conform(bronze_df(spark, rows)))


def test_conform_types_and_derives_postcode_parts(spark):
    row = silver.conform(bronze_df(spark, [sale("{X}", postcode=" s10 2tn ")])).first()
    assert row.price == 250000
    assert row.transfer_date == dt.date(2025, 6, 30)
    assert row.postcode == "S10 2TN"
    assert row.postcode_area == "S"
    assert row.postcode_district == "S10"
    assert row.saon is None  # empty string -> NULL


def test_monthly_add_change_delete(spark, initial):
    monthly = [
        sale("{B}", release="2026-11", record_status="C", price="310000"),  # correction
        sale("{C}", release="2026-11", record_status="D"),  # withdrawn
        sale("{D}", release="2026-11", record_status="A", price="199995"),  # new sale
    ]
    after = _state(silver.apply_changes(initial, silver.conform(bronze_df(spark, monthly))))

    assert set(after) == {"{A}", "{B}", "{D}"}
    assert after["{B}"].price == 310000  # corrected, not duplicated
    assert after["{A}"].price == 250000  # untouched
    assert after["{D}"].price == 199995


def test_delete_for_unknown_id_is_harmless(spark, initial):
    monthly = [sale("{NEVER-SEEN}", release="2026-11", record_status="D")]
    after = _state(silver.apply_changes(initial, silver.conform(bronze_df(spark, monthly))))
    assert set(after) == {"{A}", "{B}", "{C}"}


def test_same_id_twice_in_one_batch_delete_wins(spark, initial):
    monthly = [
        sale("{E}", release="2026-11", record_status="A"),
        sale("{E}", release="2026-11", record_status="D"),
    ]
    after = _state(silver.apply_changes(initial, silver.conform(bronze_df(spark, monthly))))
    assert "{E}" not in after


def test_rerunning_the_same_release_changes_nothing(spark, initial):
    monthly = silver.conform(
        bronze_df(spark, [sale("{B}", release="2026-11", record_status="C", price="310000")])
    )
    once = silver.apply_changes(initial, monthly)
    twice = silver.apply_changes(once, monthly)
    assert sorted(map(tuple, once.collect())) == sorted(map(tuple, twice.collect()))


@pytest.mark.delta
def test_delta_merge_matches_pure_spark_logic(spark, tmp_path):
    table = "silver_merge_test"
    spark.sql(f"DROP TABLE IF EXISTS {table}")
    backfill = silver.conform(
        bronze_df(spark, [sale("{A}"), sale("{B}", price="300000"), sale("{C}")])
    )
    monthly = silver.conform(
        bronze_df(
            spark,
            [
                sale("{B}", release="2026-11", record_status="C", price="310000"),
                sale("{C}", release="2026-11", record_status="D"),
                sale("{D}", release="2026-11", record_status="A"),
            ],
        )
    )
    silver.merge_into_silver(spark, backfill, table)
    silver.merge_into_silver(spark, monthly, table)

    expected = silver.apply_changes(silver.apply_changes(None, backfill), monthly)
    got = spark.table(table)
    assert _state(got).keys() == _state(expected).keys()
    assert _state(got)["{B}"].price == 310000
