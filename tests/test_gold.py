from helpers import bronze_df, sale

from ukpl import gold, silver


def _fact(spark, rows):
    return gold.build_fact_sales(silver.apply_changes(None, silver.conform(bronze_df(spark, rows))))


def test_fact_decodes_codes_and_builds_date_key(spark):
    row = _fact(spark, [sale("{A}", property_type="T", old_new="Y", duration="L")]).first()
    assert row.date_key == 20250630
    assert row.property_type_desc == "Terraced"
    assert row.is_new_build is True
    assert row.tenure == "Leasehold"
    assert row.is_standard_sale is True


def test_monthly_prices_use_standard_sales_only(spark):
    rows = [
        sale("{A}", price="200000"),
        sale("{B}", price="300000"),
        sale("{C}", price="250000"),
        sale("{REPO}", price="50000", ppd_category="B"),  # repossession: excluded
    ]
    m = gold.build_monthly_prices(_fact(spark, rows)).first()
    assert m.sales_count == 3
    assert m.median_price_gbp == 250000
    assert m.mean_price_gbp == 250000


def test_district_yoy_change(spark):
    rows = [
        sale("{A}", transfer_date="2024-03-01 00:00", price="200000"),
        sale("{B}", transfer_date="2025-03-01 00:00", price="210000"),
    ]
    by_year = {r.year: r for r in gold.build_district_yoy(_fact(spark, rows)).collect()}
    assert by_year[2024].yoy_change_pct is None  # no previous year
    assert by_year[2025].yoy_change_pct == 5.0


def test_yoy_is_blank_when_a_year_is_missing(spark):
    rows = [
        sale("{A}", transfer_date="2022-03-01 00:00", price="200000"),
        sale("{B}", transfer_date="2025-03-01 00:00", price="260000"),
    ]
    by_year = {r.year: r for r in gold.build_district_yoy(_fact(spark, rows)).collect()}
    assert by_year[2025].yoy_change_pct is None  # 2022 -> 2025 is not "year on year"


def test_new_build_premium(spark):
    rows = [
        sale("{NEW}", old_new="Y", price="330000"),
        sale("{OLD}", old_new="N", price="300000"),
    ]
    r = gold.build_new_build_premium(_fact(spark, rows)).first()
    assert r.median_new_build_gbp == 330000
    assert r.median_existing_gbp == 300000
    assert r.new_build_premium_pct == 10.0


def test_dim_date(spark):
    d = gold.build_dim_date(_fact(spark, [sale("{A}")])).first()
    assert (d.date_key, d.year, d.quarter, d.month, d.month_label) == (
        20250630,
        2025,
        2,
        6,
        "Jun 2025",
    )
