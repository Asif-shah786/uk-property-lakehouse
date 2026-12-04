import gzip
import json
import os

from helpers import bronze_df, sale

from ukpl import export, gold, silver


def _fact(spark, rows):
    return gold.build_fact_sales(silver.apply_changes(None, silver.conform(bronze_df(spark, rows))))


def _stats(spark, rows):
    out = {}
    for r in gold.build_area_stats(_fact(spark, rows)).collect():
        out[(r.area_type, r.area_code, r.period, r.property_type, r.new_build)] = r
    return out


def test_fact_keeps_address_for_street_lookup(spark):
    row = _fact(spark, [sale("{A}", paon="12", saon="FLAT 1", street="EXAMPLE ROAD")]).first()
    assert (row.paon, row.saon, row.street) == ("12", "FLAT 1", "EXAMPLE ROAD")


def test_area_stats_cover_every_area_level_and_total(spark):
    rows = [
        sale("{A}", price="100000", property_type="T"),
        sale("{B}", price="200000", property_type="S"),
        sale("{C}", price="300000", property_type="S", old_new="Y"),
    ]
    s = _stats(spark, rows)
    for area_type, code in [
        ("country", "EW"),
        ("county", "SOUTH YORKSHIRE"),
        ("district", "SHEFFIELD"),
        ("postcode_district", "S10"),
    ]:
        total = s[(area_type, code, "2025", "ALL", "ALL")]
        assert total.sales_count == 3
        assert total.median_price_gbp == 200000
    assert s[("district", "SHEFFIELD", "2025", "S", "ALL")].sales_count == 2
    assert s[("district", "SHEFFIELD", "2025", "ALL", "Y")].median_price_gbp == 300000
    assert s[("district", "SHEFFIELD", "2025", "S", "N")].median_price_gbp == 200000


def test_area_stats_exclude_category_b(spark):
    rows = [sale("{A}", price="200000"), sale("{REPO}", price="50000", ppd_category="B")]
    assert _stats(spark, rows)[("country", "EW", "2025", "ALL", "ALL")].sales_count == 1


def test_rolling_12_month_periods_follow_latest_month(spark):
    rows = [
        sale("{NOW}", transfer_date="2025-06-30 00:00", price="300000"),
        sale("{YEAR_AGO}", transfer_date="2024-06-01 00:00", price="200000"),  # P12M
        sale("{EARLY}", transfer_date="2024-07-01 00:00", price="250000"),  # L12M
        sale("{OLD}", transfer_date="2023-05-31 00:00", price="100000"),  # neither
    ]
    s = _stats(spark, rows)
    l12 = s[("country", "EW", "L12M", "ALL", "ALL")]
    p12 = s[("country", "EW", "P12M", "ALL", "ALL")]
    assert l12.sales_count == 2
    assert (str(l12.period_start), str(l12.period_end)) == ("2024-07-01", "2025-06-30")
    assert p12.sales_count == 1
    assert (str(p12.period_start), str(p12.period_end)) == ("2023-07-01", "2024-06-30")


def test_area_dim_names_postcode_district_after_most_common_town(spark):
    rows = [
        sale("{A}", postcode="S10 1AA", town_city="SHEFFIELD"),
        sale("{B}", postcode="S10 1AB", town_city="SHEFFIELD"),
        sale("{C}", postcode="S10 1AC", town_city="CROSSPOOL"),
    ]
    dim = {(r.area_type, r.area_code): r for r in gold.build_area_dim(_fact(spark, rows)).collect()}
    s10 = dim[("postcode_district", "S10")]
    assert (s10.main_town, s10.parent_district, s10.parent_county) == (
        "SHEFFIELD",
        "SHEFFIELD",
        "SOUTH YORKSHIRE",
    )
    assert dim[("district", "SHEFFIELD")].parent_county == "SOUTH YORKSHIRE"
    assert dim[("country", "EW")].area_name == "England and Wales"


def test_export_writes_files_then_manifest(spark, tmp_path):
    rows = [
        sale("{A}", postcode="S10 2TN", price="250000"),
        sale("{B}", postcode="S6 3AB", price="180500", saon='FLAT "A", 2'),
        sale("{NOPC}", postcode="", price="99000"),  # no postcode: not in street lookup
    ]
    fact = _fact(spark, rows)
    out = str(tmp_path / "web")
    os.makedirs(out)
    manifest = export.export(
        gold.build_area_dim(fact), gold.build_area_stats(fact), fact, out, "run1", sales_parts=2
    )

    with open(os.path.join(out, "latest.json")) as fh:
        assert json.load(fh) == manifest
    assert manifest["last_sale_date"] == "2025-06-30"
    assert manifest["latest_12_months"] == {"start": "2024-07-01", "end": "2025-06-30"}

    lines = []
    for rel in manifest["files"]["sales"]:
        with gzip.open(os.path.join(out, rel), "rt") as fh:
            lines += fh.read().splitlines()
    header = [h.strip('"') for h in lines[0].split(",")]
    assert header == export.SALES_COLUMNS
    data = [ln for ln in lines if not ln.startswith('"postcode"')]
    assert len(data) == 2
    assert any('"FLAT ""A"", 2"' in ln for ln in data)  # quotes are escaped CSV-style


def test_export_keeps_only_recent_runs(spark, tmp_path):
    fact = _fact(spark, [sale("{A}")])
    out = str(tmp_path / "web")
    os.makedirs(out)
    dim, stats = gold.build_area_dim(fact), gold.build_area_stats(fact)
    for run in ("r1", "r2", "r3"):
        export.export(dim, stats, fact, out, run, sales_parts=1)
    assert sorted(os.listdir(os.path.join(out, "runs"))) == ["r2", "r3"]
