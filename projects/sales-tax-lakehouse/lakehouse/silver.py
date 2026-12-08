"""Silver: typed, validated, de-duplicated invoice lines, enriched with the rate table.

Rules
* A line that cannot be typed (short line, unreadable date or amount, unknown store)
  goes to quarantine with the reason, never silently dropped.
  bronze rows = silver rows + quarantined rows + duplicates removed, and run.py checks it.
* The same invoice line exported twice (the March re-run) is kept once: the row from
  the regular export wins over the re-run.
* The rate table is joined as of the invoice date, so a mid-year rate change applies
  only to invoices after its effective date.
"""
from __future__ import annotations

from pyspark.sql import DataFrame, SparkSession, Window
from pyspark.sql import functions as F
from pyspark.sql import types as T

from .config import LINE_WIDTH, QUARANTINE, RAW_DIR, SILVER

MONEY = T.DecimalType(14, 2)
RATE = T.DecimalType(9, 5)


def _money(col: str):
    return F.when(F.col(col).rlike(r"^-?\d+\.\d{2}$"), F.col(col).try_cast(MONEY))


def type_lines(bronze: DataFrame) -> DataFrame:
    authority = F.col("tax_authority")
    return (
        bronze
        .withColumn("invoice_no", F.col("invoice_no").try_cast("long"))
        .withColumn("line_no", F.col("line_no").try_cast("int"))
        .withColumn("invoice_date", F.when(F.col("invoice_date").rlike(r"^\d{8}$"),
                                           F.try_to_timestamp("invoice_date", F.lit("yyyyMMdd")).cast("date")))
        .withColumn("store_id", F.col("store_id").try_cast("int"))
        .withColumn("customer_no", F.col("customer_no").try_cast("long"))
        .withColumn("jurisdiction_name",
                    F.nullif(F.regexp_replace(F.substring(authority, 1, 20), r"\*?\s*$", ""), F.lit("STATE ONLY")))
        .withColumn("erp_rate", F.when(F.substring(authority, 21, 8).rlike(r"^\s*\.\d{5}$"),
                                       F.concat(F.lit("0"), F.trim(F.substring(authority, 21, 8))).try_cast(RATE)))
        .withColumn("gross", _money("gross"))
        .withColumn("taxable", _money("taxable"))
        .withColumn("tax", _money("tax"))
    )


def quarantine_reason():
    """Return a column expression naming the first rule a line breaks, or null."""
    return (
        F.when(F.col("_line_length") < LINE_WIDTH, F.lit("short line"))
        .when(F.col("invoice_date").isNull(), F.lit("unreadable invoice date"))
        .when(F.col("gross").isNull() | F.col("taxable").isNull() | F.col("tax").isNull(), F.lit("unreadable amount"))
        .when(F.col("erp_rate").isNull(), F.lit("unreadable tax authority rate"))
        .when(F.col("_store_found").isNull(), F.lit("unknown store"))
    )


def as_of_rates(lines: DataFrame, rates: DataFrame) -> DataFrame:
    """Attach the table rate in force on each invoice date (an as-of range join)."""
    r = rates.select(
        F.col("jurisdiction_name").alias("_r_name"), "jurisdiction_code",
        F.col("rate").cast(RATE).alias("table_rate"),
        F.to_date("effective_from").alias("_from"), F.to_date("effective_to").alias("_to"),
    )
    cond = (
        (F.col("jurisdiction_name") == F.col("_r_name"))
        & (F.col("invoice_date") >= F.col("_from"))
        & (F.col("invoice_date") <= F.col("_to"))
    )
    return lines.join(F.broadcast(r), cond, "left").drop("_r_name", "_from", "_to")


def build_silver(spark: SparkSession, bronze: DataFrame, raw_dir=RAW_DIR,
                 out=SILVER, quarantine_out=QUARANTINE) -> dict:
    stores = spark.read.csv(str(raw_dir / "stores.csv"), header=True, inferSchema=True)
    rates = spark.read.csv(str(raw_dir / "rates.csv"), header=True, inferSchema=False)

    typed = type_lines(bronze).join(
        F.broadcast(stores.select(F.col("store_id"), F.col("state"), F.lit(True).alias("_store_found"))),
        "store_id", "left",
    )
    flagged = typed.withColumn("quarantine_reason", quarantine_reason()).cache()

    quarantined = flagged.where(F.col("quarantine_reason").isNotNull()).select(
        "_source_file", "_period", "_raw_line", "quarantine_reason", "_ingested_at")
    good = flagged.where(F.col("quarantine_reason").isNull())

    # One row per invoice line. The regular export beats the re-run; then the latest ingest.
    w = Window.partitionBy("invoice_no", "line_no").orderBy(F.col("_is_rerun").asc(), F.col("_ingested_at").desc())
    ranked = good.withColumn("_rank", F.row_number().over(w))
    deduped = ranked.where("_rank = 1").drop("_rank")
    duplicates = ranked.where("_rank > 1").count()

    silver = (
        as_of_rates(deduped, rates)
        .withColumn("period", F.date_format("invoice_date", "yyyy-MM"))
        .withColumn("is_unassigned", F.col("jurisdiction_name").isNull())
        .select("period", "invoice_no", "line_no", "invoice_date", "store_id", "state", "customer_no",
                "jurisdiction_code", "jurisdiction_name", "category", "gross", "taxable", "tax",
                "erp_rate", "table_rate", "is_unassigned", "_source_file")
    )
    silver.write.mode("overwrite").partitionBy("period").parquet(str(out))
    quarantined.write.mode("overwrite").parquet(str(quarantine_out))

    counts = {
        "bronze_rows": flagged.count(),
        "quarantined_rows": quarantined.count(),
        "duplicates_removed": duplicates,
    }
    flagged.unpersist()
    counts["silver_rows"] = spark.read.parquet(str(out)).count()
    return counts
