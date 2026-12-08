from datetime import date
from decimal import Decimal

from pyspark.sql import functions as F

from lakehouse.bronze import detail_lines, parse_fixed_width
from lakehouse.config import LINE_WIDTH
from lakehouse.generate import format_line
from lakehouse.gold import gl_tieout, rate_exceptions
from lakehouse.silver import quarantine_reason, type_lines


def _record(**over):
    rec = {
        "invoice_no": 1000123, "line_no": 2, "invoice_date": date(2026, 4, 9), "store_id": 301,
        "customer_no": 55021, "jurisdiction_name": "BROKEN ARROW", "erp_rate": 0.0892,
        "category": "TIRES", "gross": 412.50, "taxable": 412.50, "tax": 36.80,
    }
    rec.update(over)
    return rec


def _bronze(spark, lines):
    df = spark.createDataFrame([(ln,) for ln in lines], ["value"])
    return parse_fixed_width(detail_lines(df)).withColumn("_line_length", F.length("value"))


def test_format_and_parse_round_trip(spark):
    line = format_line(_record())
    assert len(line) == LINE_WIDTH
    row = type_lines(_bronze(spark, [line])).first()
    assert row.invoice_no == 1000123 and row.line_no == 2
    assert row.invoice_date == date(2026, 4, 9)
    assert row.jurisdiction_name == "BROKEN ARROW"
    assert row.erp_rate == Decimal("0.08920")
    assert row.tax == Decimal("36.80")


def test_report_furniture_is_skipped(spark):
    lines = [
        "PAGE     1   SALES TAX REPORT FROM INVOICE HISTORY   PERIOD 2026-04",
        "-" * LINE_WIDTH,
        format_line(_record()),
        "*** END OF REPORT  1 DETAIL LINES ***",
    ]
    assert _bronze(spark, lines).count() == 1


def test_state_only_lines_have_no_jurisdiction(spark):
    row = type_lines(_bronze(spark, [format_line(_record(jurisdiction_name=None, erp_rate=0.045))])).first()
    assert row.jurisdiction_name is None


def test_bad_lines_get_a_reason_instead_of_an_error(spark):
    good = format_line(_record())
    lines = [good, good[:60], good[:11] + "2026XX15" + good[19:], good[:68] + "    12,34O.00" [-12:] + good[80:]]
    typed = type_lines(_bronze(spark, lines)).withColumn("_store_found", F.lit(True))
    reasons = [r.reason for r in typed.select(quarantine_reason().alias("reason")).collect()]
    assert reasons == [None, "short line", "unreadable invoice date", "unreadable amount"]


def test_rate_check_flags_only_real_disagreements(spark):
    rows = [
        # period, state, code, name, taxable, tax, erp_rate, table_rate, unassigned
        ("2026-04", "OK", "OK-TUL", "TULSA", 1000.0, 85.20, 0.0852, 0.0852, False),
        ("2026-04", "OK", "OK-BA", "BROKEN ARROW", 1000.0, 89.20, 0.0892, 0.0917, False),
        ("2026-04", "OK", None, None, 500.0, 22.50, 0.045, None, True),
    ]
    df = spark.createDataFrame(rows, "period string, state string, jurisdiction_code string, "
                                     "jurisdiction_name string, taxable double, tax double, erp_rate double, "
                                     "table_rate double, is_unassigned boolean")
    out = rate_exceptions(df).collect()
    assert [r.jurisdiction_name for r in out] == ["BROKEN ARROW"]
    assert out[0].finding == "ERP rate below table: under-collected"
    assert round(out[0].tax_impact, 2) == -2.50


def test_gl_tieout_reports_the_variance(spark, tmp_path):
    (tmp_path / "gl_trial_balance.csv").write_text(
        "period,gl_account,state,ending_balance\n2026-05,23424,MO,1250.00\n2026-05,23435,OK,100.00\n")
    silver = spark.createDataFrame([("2026-05", "MO", 0.0), ("2026-05", "OK", 100.0)], "period string, state string, tax double")
    out = {r.state: r for r in gl_tieout(spark, silver, raw_dir=tmp_path).collect()}
    assert out["OK"].status == "ties"
    assert out["MO"].status == "variance" and float(out["MO"].variance) == 1250.0
