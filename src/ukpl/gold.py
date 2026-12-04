"""Gold: a small star schema plus ready-made aggregates for reporting.

Business questions this layer answers:
1. How have prices moved, month by month, in each district and property type?
2. Which districts grew fastest year on year?
3. How big is the new-build premium?

Price statistics use PPD category A only (standard market sales). Category B
holds repossessions, buy-to-lets and sales to companies, which would distort
"what does a house cost here" figures. fact_sales keeps both, flagged.
"""

from __future__ import annotations

from pyspark.sql import DataFrame, Window
from pyspark.sql import functions as F

from ukpl.schema import DURATIONS, PROPERTY_TYPES


def _map_expr(column: str, mapping: dict[str, str]):
    expr = F.create_map(*[F.lit(x) for kv in mapping.items() for x in kv])
    return expr[F.col(column)]


def build_fact_sales(silver: DataFrame) -> DataFrame:
    return silver.select(
        "transaction_id",
        F.date_format("transfer_date", "yyyyMMdd").cast("int").alias("date_key"),
        "transfer_date",
        F.col("price").alias("price_gbp"),
        "property_type",
        _map_expr("property_type", PROPERTY_TYPES).alias("property_type_desc"),
        (F.col("old_new") == "Y").alias("is_new_build"),
        _map_expr("duration", DURATIONS).alias("tenure"),
        (F.col("ppd_category") == "A").alias("is_standard_sale"),
        F.col("ppd_category"),
        "postcode",
        "postcode_area",
        "postcode_district",
        # address parts: the website's street-level "sold prices" lookup reads these
        "saon",
        "paon",
        "street",
        "locality",
        "town_city",
        "district",
        "county",
    )


def build_dim_date(fact: DataFrame) -> DataFrame:
    d = fact.select("transfer_date").distinct()
    return d.select(
        F.date_format("transfer_date", "yyyyMMdd").cast("int").alias("date_key"),
        F.col("transfer_date").alias("date"),
        F.year("transfer_date").alias("year"),
        F.quarter("transfer_date").alias("quarter"),
        F.month("transfer_date").alias("month"),
        F.trunc("transfer_date", "month").alias("month_start"),
        F.date_format("transfer_date", "MMM yyyy").alias("month_label"),
    )


def _standard_sales(fact: DataFrame) -> DataFrame:
    return fact.where("is_standard_sale")


def build_monthly_prices(fact: DataFrame) -> DataFrame:
    """Median and mean price per month, district and property type."""
    return (
        _standard_sales(fact)
        .withColumn("month_start", F.trunc("transfer_date", "month"))
        .groupBy("month_start", "county", "district", "property_type", "property_type_desc")
        .agg(
            F.count("*").alias("sales_count"),
            F.percentile_approx("price_gbp", 0.5, 10000).alias("median_price_gbp"),
            F.round(F.avg("price_gbp"), 0).cast("long").alias("mean_price_gbp"),
        )
    )


def build_district_yoy(fact: DataFrame) -> DataFrame:
    """Median price per district per year, and the % change on the previous year."""
    yearly = (
        _standard_sales(fact)
        .withColumn("year", F.year("transfer_date"))
        .groupBy("county", "district", "year")
        .agg(
            F.count("*").alias("sales_count"),
            F.percentile_approx("price_gbp", 0.5, 10000).alias("median_price_gbp"),
        )
    )
    w = Window.partitionBy("county", "district").orderBy("year")
    prev = F.lag("median_price_gbp").over(w)
    prev_year = F.lag("year").over(w)
    return yearly.withColumn(
        "yoy_change_pct",
        F.when(
            (prev_year == F.col("year") - 1) & (prev > 0),
            F.round((F.col("median_price_gbp") - prev) / prev * 100, 1),
        ),
    )


def build_new_build_premium(fact: DataFrame) -> DataFrame:
    """Median new-build price vs median existing-home price, per district, year and type."""
    yearly = (
        _standard_sales(fact)
        .withColumn("year", F.year("transfer_date"))
        .groupBy("county", "district", "year", "property_type")
        .pivot("is_new_build", [True, False])
        .agg(F.percentile_approx("price_gbp", 0.5, 10000))
        .withColumnRenamed("true", "median_new_build_gbp")
        .withColumnRenamed("false", "median_existing_gbp")
    )
    return yearly.withColumn(
        "new_build_premium_pct",
        F.when(
            F.col("median_existing_gbp") > 0,
            F.round(
                (F.col("median_new_build_gbp") - F.col("median_existing_gbp"))
                / F.col("median_existing_gbp")
                * 100,
                1,
            ),
        ),
    )


# --- Area statistics for the public website -------------------------------------------------
#
# One row per area x period x property type x new-build flag, so any page can show a price
# trend, a "last 12 months" summary, a type breakdown and the new-build premium from one table.
#
#   area_type   country | county | district | postcode_district
#   period      a calendar year ("2024"), or L12M / P12M: the latest 12 months of data and
#               the 12 months before them (used for a like-for-like annual change)
#   property_type / new_build   a code, or "ALL" for the total (GROUPING SETS)

AREA_TYPES = ["country", "county", "district", "postcode_district"]
COUNTRY_CODE = "EW"  # Price Paid Data covers England and Wales only
COUNTRY_NAME = "England and Wales"


def _latest_month(fact: DataFrame):
    return fact.agg(F.max(F.trunc("transfer_date", "month")).alias("m")).first()["m"]


def _sales_by_area_and_period(fact: DataFrame) -> DataFrame:
    """Each standard sale once per area level it belongs to and per period it falls in."""
    latest = _latest_month(fact)
    month = F.trunc("transfer_date", "month")
    l12_start = F.add_months(F.lit(latest), -11)
    p12_start = F.add_months(F.lit(latest), -23)
    rolling = F.when(month >= l12_start, F.lit("L12M")).when(month >= p12_start, F.lit("P12M"))

    areas = F.array(
        F.struct(F.lit("country").alias("area_type"), F.lit(COUNTRY_CODE).alias("area_code")),
        F.struct(F.lit("county").alias("area_type"), F.col("county").alias("area_code")),
        F.struct(F.lit("district").alias("area_type"), F.col("district").alias("area_code")),
        F.struct(
            F.lit("postcode_district").alias("area_type"),
            F.col("postcode_district").alias("area_code"),
        ),
    )
    return (
        _standard_sales(fact)
        .select(
            F.explode(areas).alias("a"),
            F.array(F.year("transfer_date").cast("string"), rolling).alias("periods"),
            "price_gbp",
            "property_type",
            F.when(F.col("is_new_build"), "Y").otherwise("N").alias("new_build"),
        )
        # one generator per select: older Spark runtimes reject two explodes in one clause
        .select("*", F.explode("periods").alias("period"))
        .where(F.col("period").isNotNull() & F.col("a.area_code").isNotNull())
        .select("a.area_type", "a.area_code", "period", "price_gbp", "property_type", "new_build")
    )


def build_area_stats(fact: DataFrame) -> DataFrame:
    """Price distribution per area, period, property type and new-build flag."""
    spark = fact.sparkSession
    latest = _latest_month(fact)
    if latest is None:  # empty fact table
        latest_expr = "CAST(NULL AS DATE)"
    else:
        latest_expr = f"DATE'{latest.isoformat()}'"
    _sales_by_area_and_period(fact).createOrReplaceTempView("_ukpl_area_sales")
    return spark.sql(
        f"""
        SELECT
          area_type,
          area_code,
          period,
          CASE period
            WHEN 'L12M' THEN add_months({latest_expr}, -11)
            WHEN 'P12M' THEN add_months({latest_expr}, -23)
            ELSE make_date(CAST(period AS INT), 1, 1)
          END AS period_start,
          CASE period
            WHEN 'L12M' THEN last_day({latest_expr})
            WHEN 'P12M' THEN last_day(add_months({latest_expr}, -12))
            ELSE make_date(CAST(period AS INT), 12, 31)
          END AS period_end,
          coalesce(property_type, 'ALL') AS property_type,
          coalesce(new_build, 'ALL') AS new_build,
          count(*) AS sales_count,
          percentile_approx(price_gbp, array(0.25, 0.5, 0.75), 10000) AS q,
          CAST(round(avg(price_gbp), 0) AS BIGINT) AS mean_price_gbp
        FROM _ukpl_area_sales
        GROUP BY area_type, area_code, period, property_type, new_build
        GROUPING SETS (
          (area_type, area_code, period, property_type, new_build),
          (area_type, area_code, period, property_type),
          (area_type, area_code, period, new_build),
          (area_type, area_code, period)
        )
        """
    ).select(
        "area_type",
        "area_code",
        "period",
        "period_start",
        "period_end",
        "property_type",
        "new_build",
        "sales_count",
        F.col("q")[0].alias("p25_price_gbp"),
        F.col("q")[1].alias("median_price_gbp"),
        F.col("q")[2].alias("p75_price_gbp"),
        "mean_price_gbp",
    )


def _most_common(df: DataFrame, key: str, value: str, alias: str) -> DataFrame:
    """For each key, the value that appears most often (ties: alphabetical)."""
    counts = df.where(F.col(value).isNotNull()).groupBy(key, value).count()
    w = Window.partitionBy(key).orderBy(F.col("count").desc(), F.col(value))
    return (
        counts.withColumn("_rn", F.row_number().over(w))
        .where("_rn = 1")
        .select(key, F.col(value).alias(alias))
    )


def build_area_dim(fact: DataFrame) -> DataFrame:
    """Every area the website has a page for, with a display name and its parent areas.

    Land Registry gives names, not codes, so the area code for a county or district is its
    name. A postcode district (e.g. S10) is named after its most common town, and belongs to
    the council district and county most of its sales fall in.
    """
    sales = fact.select("county", "district", "postcode_district", "town_city")

    country = fact.sparkSession.createDataFrame(
        [("country", COUNTRY_CODE, COUNTRY_NAME, None, None, None)],
        "area_type STRING, area_code STRING, area_name STRING, parent_district STRING, "
        "parent_county STRING, main_town STRING",
    )
    counties = (
        sales.where(F.col("county").isNotNull())
        .select("county")
        .distinct()
        .join(_most_common(sales, "county", "town_city", "main_town"), "county", "left")
        .select(
            F.lit("county").alias("area_type"),
            F.col("county").alias("area_code"),
            F.col("county").alias("area_name"),
            F.lit(None).cast("string").alias("parent_district"),
            F.lit(None).cast("string").alias("parent_county"),
            "main_town",
        )
    )
    districts = (
        sales.where(F.col("district").isNotNull())
        .select("district")
        .distinct()
        .join(_most_common(sales, "district", "county", "parent_county"), "district", "left")
        .join(_most_common(sales, "district", "town_city", "main_town"), "district", "left")
        .select(
            F.lit("district").alias("area_type"),
            F.col("district").alias("area_code"),
            F.col("district").alias("area_name"),
            F.lit(None).cast("string").alias("parent_district"),
            "parent_county",
            "main_town",
        )
    )
    pcd = "postcode_district"
    postcode_districts = (
        sales.where(F.col(pcd).isNotNull())
        .select(pcd)
        .distinct()
        .join(_most_common(sales, pcd, "town_city", "main_town"), pcd, "left")
        .join(_most_common(sales, pcd, "district", "parent_district"), pcd, "left")
        .join(_most_common(sales, pcd, "county", "parent_county"), pcd, "left")
        .select(
            F.lit("postcode_district").alias("area_type"),
            F.col(pcd).alias("area_code"),
            F.col(pcd).alias("area_name"),
            "parent_district",
            "parent_county",
            "main_town",
        )
    )
    return country.unionByName(counties).unionByName(districts).unionByName(postcode_districts)
