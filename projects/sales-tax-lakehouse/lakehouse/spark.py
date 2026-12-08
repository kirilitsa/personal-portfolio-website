"""One place to build the Spark session, so local runs and tests behave the same."""
from __future__ import annotations

from pyspark.sql import SparkSession


def get_spark(app: str = "sales-tax-lakehouse", partitions: int = 8) -> SparkSession:
    spark = (
        SparkSession.builder.master("local[*]")
        .appName(app)
        .config("spark.sql.shuffle.partitions", str(partitions))
        .config("spark.sql.adaptive.enabled", "true")
        .config("spark.sql.session.timeZone", "UTC")
        .config("spark.ui.showConsoleProgress", "false")
        .getOrCreate()
    )
    spark.sparkContext.setLogLevel("ERROR")
    return spark
