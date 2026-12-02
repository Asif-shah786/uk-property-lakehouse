import os

import pytest
from pyspark.sql import SparkSession

USE_DELTA = os.environ.get("UKPL_DELTA") == "1"


@pytest.fixture(scope="session")
def spark(tmp_path_factory):
    builder = (
        SparkSession.builder.master("local[2]")
        .appName("ukpl-tests")
        .config("spark.ui.enabled", "false")
        .config("spark.sql.shuffle.partitions", "2")
        .config("spark.sql.session.timeZone", "UTC")
        .config("spark.sql.warehouse.dir", str(tmp_path_factory.mktemp("warehouse")))
    )
    if USE_DELTA:
        from delta import configure_spark_with_delta_pip

        builder = builder.config(
            "spark.sql.extensions", "io.delta.sql.DeltaSparkSessionExtension"
        ).config(
            "spark.sql.catalog.spark_catalog", "org.apache.spark.sql.delta.catalog.DeltaCatalog"
        )
        builder = configure_spark_with_delta_pip(builder)
    session = builder.getOrCreate()
    yield session
    session.stop()


def pytest_collection_modifyitems(config, items):
    if USE_DELTA:
        return
    skip = pytest.mark.skip(reason="Delta jars not available: set UKPL_DELTA=1 (CI does)")
    for item in items:
        if "delta" in item.keywords:
            item.add_marker(skip)
