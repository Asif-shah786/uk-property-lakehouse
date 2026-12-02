from helpers import bronze_df, sale

from ukpl import quality, silver


def _checked(spark, rows):
    return {
        r.transaction_id: set(r._failed_rules)
        for r in quality.with_failed_rules(silver.conform(bronze_df(spark, rows))).collect()
    }


def test_good_row_passes_every_rule(spark):
    assert _checked(spark, [sale("{OK}")])["{OK}"] == set()


def test_each_broken_field_is_named(spark):
    result = _checked(
        spark,
        [
            sale("{ZERO}", price="0"),
            sale("{BADPC}", postcode="S10-2TN"),
            sale("{OLD}", transfer_date="1990-01-01 00:00"),
            sale("{TYPE}", property_type="X"),
        ],
    )
    assert result["{ZERO}"] == {"price_positive"}
    assert result["{BADPC}"] == {"postcode_format"}
    assert result["{OLD}"] == {"transfer_date_valid"}
    assert result["{TYPE}"] == {"property_type_valid"}


def test_malformed_price_and_date_are_rejected_not_crashing(spark):
    result = _checked(spark, [sale("{JUNK}", price="abc", transfer_date="not a date")])
    assert result["{JUNK}"] == {"price_positive", "transfer_date_valid"}


def test_missing_postcode_is_allowed(spark):
    assert _checked(spark, [sale("{NOPC}", postcode="")])["{NOPC}"] == set()


def test_delete_only_needs_an_id(spark):
    # A delete row with junk data elsewhere must still be applied, not rejected.
    result = _checked(spark, [sale("{DEL}", record_status="D", price="", postcode="??")])
    assert result["{DEL}"] == set()


def test_split_keeps_every_row(spark):
    rows = [sale("{OK}"), sale("{ZERO}", price="0"), sale("{DEL}", record_status="D")]
    valid, rejected = quality.split_valid_rejected(silver.conform(bronze_df(spark, rows)))
    assert valid.count() + rejected.count() == len(rows)
    assert {r.transaction_id for r in rejected.collect()} == {"{ZERO}"}
