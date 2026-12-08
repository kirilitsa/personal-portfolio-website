"""Shared settings: paths, the fixed-width report layout and reconciliation tolerances."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(os.environ.get("LAKEHOUSE_ROOT", Path(__file__).resolve().parents[1]))
RAW_DIR = ROOT / "data" / "raw"
LAKE_DIR = ROOT / "data" / "lake"
OUTPUT_DIR = ROOT / "output"

BRONZE = LAKE_DIR / "bronze" / "invoice_lines"
SILVER = LAKE_DIR / "silver" / "invoice_lines"
QUARANTINE = LAKE_DIR / "silver" / "quarantine"
GOLD = LAKE_DIR / "gold"


@dataclass(frozen=True)
class Field:
    name: str
    start: int  # 1-based, like the column ruler on an AS400 report
    length: int


# Layout of one detail line in the ERP's "Sales Tax Report from Invoice History" export.
# The tax authority field carries the jurisdiction name and, in its last 8 characters,
# the combined rate the ERP charged (for example "TULSA*              .08520").
INVOICE_LAYOUT: tuple[Field, ...] = (
    Field("invoice_no", 1, 8),
    Field("line_no", 9, 3),
    Field("invoice_date", 12, 8),   # YYYYMMDD
    Field("store_id", 20, 3),
    Field("customer_no", 23, 8),
    Field("tax_authority", 31, 28),  # 20 chars name + 8 chars rate
    Field("category", 59, 10),
    Field("gross", 69, 12),          # implied 2 decimals, right aligned
    Field("taxable", 81, 12),
    Field("tax", 93, 10),
)
LINE_WIDTH = INVOICE_LAYOUT[-1].start + INVOICE_LAYOUT[-1].length - 1  # 102

# A rate disagreement smaller than this (in rate units, 0.0001 = 0.01 percentage points)
# is rounding, not an error. Same tolerance the monthly returns use.
RATE_TOLERANCE = 0.0001
# A GL variance under a dollar is treated as rounding.
GL_TOLERANCE = 1.00
