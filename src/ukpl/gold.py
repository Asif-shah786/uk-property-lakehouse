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
        "postcode",
        "postcode_area",
        "postcode_district",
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
