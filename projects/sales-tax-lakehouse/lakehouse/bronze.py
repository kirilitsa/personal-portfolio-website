"""Bronze: land every detail line of the fixed-width exports as strings, untouched.

Nothing is cast or dropped here except report furniture (page headers, column rulers,
footers). Each row keeps its source file and the raw line itself, so any
number downstream can be traced back to the export it came from.
"""
from __future__ import annotations

from pyspark.sql import DataFrame, SparkSession
from pyspark.sql import functions as F

from .config import BRONZE, INVOICE_LAYOUT, RAW_DIR


def parse_fixed_width(lines: DataFrame, col: str = "value") -> DataFrame:
    """Slice a column of raw text into the report's fields (all strings, trimmed)."""
    fields = [F.trim(F.substring(F.col(col), f.start, f.length)).alias(f.name) for f in INVOICE_LAYOUT]
    return lines.select("*", *fields)


def detail_lines(raw: DataFrame) -> DataFrame:
    """Keep detail lines only: the first 8 characters of every invoice line are digits."""
    return raw.where(F.col("value").rlike(r"^\s*\d{4,8}\s"))


def build_bronze(spark: SparkSession, raw_dir=RAW_DIR, out=BRONZE) -> DataFrame:
    raw = (
        spark.read.text(str(raw_dir / "invoices" / "*.txt"))
        .withColumn("_source_file", F.element_at(F.split(F.input_file_name(), "/"), -1))
        .withColumn("_ingested_at", F.current_timestamp())
    )
    detail = detail_lines(raw)
    bronze = (
        parse_fixed_width(detail)
        .withColumn("_line_length", F.length("value"))
        .withColumn("_period", F.regexp_replace(
            F.regexp_extract("_source_file", r"INVHIST_(\d{6})", 1), r"^(\d{4})(\d{2})$", "$1-$2"))
        .withColumn("_is_rerun", F.col("_source_file").contains("RERUN"))
        .withColumnRenamed("value", "_raw_line")
    )
    bronze.write.mode("overwrite").partitionBy("_period").parquet(str(out))
    return spark.read.parquet(str(out))
