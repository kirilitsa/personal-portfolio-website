"""Gold: the tables a tax team actually files and reviews from.

* tax_summary        taxable sales and tax by period, state and jurisdiction
* rate_exceptions    three-way rate check: rate table vs the rate the ERP charged vs the
                     rate implied by tax / taxable sales
* unassigned_sales   invoices coded state-only, with the local tax they likely missed
* gl_tieout          report tax by state vs the month-end GL accrual for that state
"""
from __future__ import annotations

from pyspark.sql import DataFrame, SparkSession
from pyspark.sql import functions as F

from .config import GL_TOLERANCE, GOLD, RATE_TOLERANCE, RAW_DIR


def tax_summary(silver: DataFrame) -> DataFrame:
    return (
        silver.groupBy("period", "state", "jurisdiction_code", "jurisdiction_name")
        .agg(F.countDistinct("invoice_no").alias("invoices"),
             F.sum("gross").alias("gross_sales"),
             F.sum("taxable").alias("taxable_sales"),
             F.sum("tax").alias("tax"))
        .orderBy("period", "state", "jurisdiction_name")
    )


def rate_exceptions(silver: DataFrame, tolerance: float = RATE_TOLERANCE) -> DataFrame:
    assigned = silver.where(~F.col("is_unassigned") & (F.col("taxable") > 0))
    agg = assigned.groupBy("period", "state", "jurisdiction_code", "jurisdiction_name").agg(
        F.max("table_rate").alias("table_rate"),
        F.max("erp_rate").alias("erp_rate"),
        F.sum("taxable").alias("taxable_sales"),
        F.sum("tax").alias("tax"),
    )
    implied = F.round(F.col("tax") / F.col("taxable_sales"), 6)
    gap = F.col("implied_rate") - F.col("table_rate")
    return (
        agg.withColumn("implied_rate", implied)
        .withColumn("gap_pct_points", F.round(gap * 100, 4))
        .withColumn("tax_impact", F.round(gap * F.col("taxable_sales"), 2))
        .withColumn(
            "finding",
            F.when(F.col("table_rate").isNull(), F.lit("jurisdiction missing from rate table"))
            .when(F.abs(F.col("erp_rate") - F.col("table_rate")) > tolerance,
                  F.when(gap < 0, F.lit("ERP rate below table: under-collected"))
                  .otherwise(F.lit("ERP rate above table: over-collected")))
            .when(F.abs(gap) > tolerance, F.lit("tax does not match rate: check line-level rounding"))
        )
        .where(F.col("finding").isNotNull())
        .orderBy("period", "jurisdiction_name")
    )


def unassigned_sales(silver: DataFrame) -> DataFrame:
    """State-only invoices, with an estimate of the local tax at the state's average local rate."""
    assigned = silver.where(~F.col("is_unassigned") & (F.col("taxable") > 0))
    state_rate = silver.where(F.col("is_unassigned") & (F.col("taxable") > 0)).groupBy("state").agg(
        (F.sum("tax") / F.sum("taxable")).alias("_state_rate"))
    local = (
        assigned.groupBy("state").agg((F.sum("tax") / F.sum("taxable")).alias("_combined"))
        .join(state_rate, "state")
        .select("state", F.round(F.col("_combined") - F.col("_state_rate"), 5).alias("avg_local_rate"))
    )
    return (
        silver.where(F.col("is_unassigned"))
        .groupBy("period", "state")
        .agg(F.countDistinct("invoice_no").alias("invoices"), F.sum("taxable").alias("taxable_sales"))
        .join(local, "state", "left")
        .withColumn("est_local_tax_missed", F.round(F.col("taxable_sales") * F.col("avg_local_rate"), 2))
        .orderBy("period", "state")
    )


def gl_tieout(spark: SparkSession, silver: DataFrame, raw_dir=RAW_DIR, tolerance: float = GL_TOLERANCE) -> DataFrame:
    gl = spark.read.csv(str(raw_dir / "gl_trial_balance.csv"), header=True, inferSchema=False).select(
        "period", "state", "gl_account", F.col("ending_balance").cast("decimal(14,2)").alias("gl_balance"))
    report = silver.groupBy("period", "state").agg(F.sum("tax").alias("report_tax"))
    return (
        report.join(gl, ["period", "state"], "full_outer")
        .withColumn("variance", F.round(F.coalesce("gl_balance", F.lit(0)) - F.coalesce("report_tax", F.lit(0)), 2))
        .withColumn("status", F.when(F.abs("variance") <= tolerance, F.lit("ties")).otherwise(F.lit("variance")))
        .orderBy("period", "state")
    )


def build_gold(spark: SparkSession, silver: DataFrame, raw_dir=RAW_DIR, out=GOLD) -> dict[str, DataFrame]:
    tables = {
        "tax_summary": tax_summary(silver),
        "rate_exceptions": rate_exceptions(silver),
        "unassigned_sales": unassigned_sales(silver),
        "gl_tieout": gl_tieout(spark, silver, raw_dir),
    }
    for name, df in tables.items():
        df.write.mode("overwrite").parquet(str(out / name))
    return {name: spark.read.parquet(str(out / name)) for name in tables}
