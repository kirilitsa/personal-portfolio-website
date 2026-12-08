"""Run the whole pipeline: generate raw data, then bronze, silver and gold.

    python -m lakehouse.run            # generate data if missing, then run every layer
    python -m lakehouse.run --fresh    # regenerate the raw landing zone first

Prints a short report and writes output/run_summary.json plus a CSV of each gold table.
"""
from __future__ import annotations

import argparse
import json
import shutil
import time
from decimal import Decimal

from .bronze import build_bronze
from .config import LAKE_DIR, OUTPUT_DIR, RAW_DIR
from .generate import generate
from .gold import build_gold
from .silver import build_silver
from .spark import get_spark


def _plain(value):
    if isinstance(value, Decimal):
        return float(value)
    return value


def main(argv=None) -> dict:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--fresh", action="store_true", help="regenerate the raw landing zone")
    args = parser.parse_args(argv)

    if args.fresh and RAW_DIR.exists():
        shutil.rmtree(RAW_DIR)
    if not (RAW_DIR / "invoices").exists():
        print("generating raw data ...", generate())
    if LAKE_DIR.exists():
        shutil.rmtree(LAKE_DIR)

    spark = get_spark()
    started = time.perf_counter()
    try:
        t = time.perf_counter()
        bronze = build_bronze(spark)
        timings = {"bronze_s": round(time.perf_counter() - t, 1)}

        t = time.perf_counter()
        counts = build_silver(spark, bronze)
        timings["silver_s"] = round(time.perf_counter() - t, 1)

        # Row-count reconciliation: nothing may disappear between layers.
        accounted = counts["silver_rows"] + counts["quarantined_rows"] + counts["duplicates_removed"]
        counts["reconciles"] = accounted == counts["bronze_rows"]
        if not counts["reconciles"]:
            raise SystemExit(f"row counts do not reconcile: {counts}")

        t = time.perf_counter()
        silver = spark.read.parquet(str(LAKE_DIR / "silver" / "invoice_lines"))
        gold = build_gold(spark, silver)
        timings["gold_s"] = round(time.perf_counter() - t, 1)
        timings["total_s"] = round(time.perf_counter() - started, 1)

        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        results = {}
        for name, df in gold.items():
            pdf = [{k: _plain(v) for k, v in row.asDict().items()} for row in df.collect()]
            results[name] = pdf
            if pdf:
                with open(OUTPUT_DIR / f"{name}.csv", "w") as fh:
                    cols = list(pdf[0].keys())
                    fh.write(",".join(cols) + "\n")
                    for r in pdf:
                        fh.write(",".join("" if r[c] is None else str(r[c]) for c in cols) + "\n")

        quarantine = (
            spark.read.parquet(str(LAKE_DIR / "silver" / "quarantine"))
            .groupBy("quarantine_reason").count().orderBy("quarantine_reason").collect()
        )
        tieout = results["gl_tieout"]
        summary = {
            "spark_version": spark.version,
            "layers": counts,
            "quarantine_by_reason": {r["quarantine_reason"]: r["count"] for r in quarantine},
            "periods": sorted({r["period"] for r in results["tax_summary"]}),
            "jurisdictions": len({r["jurisdiction_code"] for r in results["tax_summary"] if r["jurisdiction_code"]}),
            "taxable_sales": round(sum(r["taxable_sales"] or 0 for r in results["tax_summary"]), 2),
            "tax": round(sum(r["tax"] or 0 for r in results["tax_summary"]), 2),
            "rate_exceptions": results["rate_exceptions"],
            "unassigned_taxable_sales": round(sum(r["taxable_sales"] or 0 for r in results["unassigned_sales"]), 2),
            "unassigned_est_local_tax": round(sum(r["est_local_tax_missed"] or 0 for r in results["unassigned_sales"]), 2),
            "gl_months_checked": len(tieout),
            "gl_variances": [r for r in tieout if r["status"] != "ties"],
            "timings": timings,
        }
        with open(OUTPUT_DIR / "run_summary.json", "w") as fh:
            json.dump(summary, fh, indent=2, default=str)

        print("\nlayers       ", counts)
        print("quarantine   ", summary["quarantine_by_reason"])
        print("rate checks  ", len(summary["rate_exceptions"]), "exceptions")
        for r in summary["rate_exceptions"]:
            print(f"   {r['period']}  {r['jurisdiction_name']:<14} table {r['table_rate']}  erp {r['erp_rate']}"
                  f"  implied {r['implied_rate']}  impact {r['tax_impact']:>9}  {r['finding']}")
        print("unassigned   ", summary["unassigned_taxable_sales"], "taxable,", summary["unassigned_est_local_tax"], "est. local tax")
        print("GL tie-out   ", summary["gl_months_checked"], "state-months,", len(summary["gl_variances"]), "variance(s)")
        for r in summary["gl_variances"]:
            print(f"   {r['period']}  {r['state']}  GL {r['gl_balance']}  report {r['report_tax']}  variance {r['variance']}")
        print("timings      ", timings)
        return summary
    finally:
        spark.stop()


if __name__ == "__main__":
    main()
