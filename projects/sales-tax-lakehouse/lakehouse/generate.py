"""Generate a realistic, synthetic raw landing zone.

Writes what an ERP and an accounting team would actually hand a data engineer:

* data/raw/invoices/INVHIST_<period>.txt   fixed-width report exports, with page headers,
                                           footers, a few malformed lines and one re-run file
* data/raw/rates.csv                       jurisdiction rate table with effective dates
* data/raw/stores.csv                      store dimension
* data/raw/gl_trial_balance.csv            month-end accrued sales tax by state GL account

Known problems are planted on purpose so the pipeline has something to catch:
a jurisdiction whose ERP rate was never updated after an April rate change, a mistyped
ERP rate, invoices coded state-only (no local jurisdiction), duplicate lines from a
re-exported file, malformed lines and one manual GL entry that breaks a tie-out.
No real customer or company data is used.
"""
from __future__ import annotations

import csv
import random
from datetime import date, timedelta

from .config import INVOICE_LAYOUT, LINE_WIDTH, RAW_DIR

SEED = 20260701
PERIODS = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"]
LINES_PER_PERIOD = 20_000

STATE_RATE = {"WI": 0.05, "MO": 0.04225, "OK": 0.045, "AR": 0.065, "CO": 0.029, "IA": 0.06}
GL_ACCOUNT = {"WI": "23450", "MO": "23424", "OK": "23435", "AR": "23403", "CO": "23406", "IA": "23415"}

STORES = [
    (101, "Green Bay", "WI"), (102, "Appleton", "WI"),
    (201, "Kansas City", "MO"), (202, "Springfield", "MO"),
    (301, "Tulsa", "OK"), (302, "Oklahoma City", "OK"),
    (401, "Little Rock", "AR"), (402, "Fort Smith", "AR"),
    (501, "Denver", "CO"), (502, "Commerce City", "CO"),
    (601, "Des Moines", "IA"), (602, "Cedar Rapids", "IA"),
]

# (code, name, state, local rate, stores that sell into it)
JURISDICTIONS = [
    ("WI-BRN", "BROWN COUNTY", "WI", 0.005, [101]),
    ("WI-OUT", "OUTAGAMIE COUNTY", "WI", 0.005, [101, 102]),
    ("WI-WIN", "WINNEBAGO COUNTY", "WI", 0.005, [102]),
    ("MO-KC", "KANSAS CITY", "MO", 0.04625, [201]),
    ("MO-IND", "INDEPENDENCE", "MO", 0.04125, [201]),
    ("MO-SPR", "SPRINGFIELD", "MO", 0.03875, [202]),
    ("MO-NIX", "NIXA", "MO", 0.035, [202]),
    ("OK-TUL", "TULSA", "OK", 0.0402, [301]),
    ("OK-BA", "BROKEN ARROW", "OK", 0.0442, [301]),
    ("OK-OKC", "OKLAHOMA CITY", "OK", 0.04125, [302]),
    ("OK-NOR", "NORMAN", "OK", 0.04125, [302]),
    ("AR-LR", "LITTLE ROCK", "AR", 0.0263, [401]),
    ("AR-NLR", "NORTH LITTLE ROCK", "AR", 0.0325, [401]),
    ("AR-FS", "FORT SMITH", "AR", 0.03, [402]),
    ("CO-DEN", "DENVER", "CO", 0.05265, [501]),
    ("CO-AUR", "AURORA", "CO", 0.0555, [501]),
    ("CO-C3", "COMMERCE CITY", "CO", 0.0585, [502]),
    ("IA-DM", "DES MOINES", "IA", 0.01, [601]),
    ("IA-CR", "CEDAR RAPIDS", "IA", 0.01, [602]),
    ("IA-MAR", "MARION", "IA", 0.01, [602]),
]

# A quarterly rate change: these local rates go up on 2026-04-01.
RATE_CHANGES = {"OK-BA": 0.0467, "MO-SPR": 0.04125}
# Problems in the ERP's own rate setup.
ERP_NOT_UPDATED = {"OK-BA"}          # keeps charging the old rate after the change
ERP_TYPO = {"CO-AUR": 0.0010}        # charges 0.10 points too much all year
# One manual journal entry nobody reflected in the report.
GL_MANUAL_JE = {("2026-05", "MO"): 1_250.00}

CATEGORIES = [("TIRES", 0.48), ("LABOR", 0.20), ("PARTS", 0.14), ("RETREAD", 0.10),
              ("TIRE FEE", 0.05), ("WARRANTY", 0.03)]


def _fit(value: str, length: int, align: str = "left") -> str:
    value = value[:length]
    return value.ljust(length) if align == "left" else value.rjust(length)


def _money(amount: float, length: int) -> str:
    return _fit(f"{amount:.2f}", length, "right")


def format_line(rec: dict) -> str:
    """Render one invoice line exactly as the ERP export lays it out."""
    name = rec["jurisdiction_name"] or "STATE ONLY"
    authority = _fit(name + "*", 20) + _fit(f"{rec['erp_rate']:.5f}".lstrip("0"), 8, "right")
    values = {
        "invoice_no": _fit(str(rec["invoice_no"]), 8, "right"),
        "line_no": _fit(str(rec["line_no"]), 3, "right"),
        "invoice_date": rec["invoice_date"].strftime("%Y%m%d"),
        "store_id": _fit(str(rec["store_id"]), 3, "right"),
        "customer_no": _fit(str(rec["customer_no"]), 8, "right"),
        "tax_authority": authority,
        "category": _fit(rec["category"], 10),
        "gross": _money(rec["gross"], 12),
        "taxable": _money(rec["taxable"], 12),
        "tax": _money(rec["tax"], 10),
    }
    line = "".join(values[f.name] for f in INVOICE_LAYOUT)
    assert len(line) == LINE_WIDTH, (len(line), line)
    return line


def table_rate(code: str, day: date) -> float:
    state, local = next((j[2], j[3]) for j in JURISDICTIONS if j[0] == code)
    if code in RATE_CHANGES and day >= date(2026, 4, 1):
        local = RATE_CHANGES[code]
    return round(STATE_RATE[state] + local, 5)


def erp_rate(code: str, day: date) -> float:
    if code in ERP_NOT_UPDATED:
        state, local = next((j[2], j[3]) for j in JURISDICTIONS if j[0] == code)
        rate = STATE_RATE[state] + local
    else:
        rate = table_rate(code, day)
    return round(rate + ERP_TYPO.get(code, 0.0), 5)


def _pick_category(rng: random.Random) -> str:
    u, acc = rng.random(), 0.0
    for name, weight in CATEGORIES:
        acc += weight
        if u <= acc:
            return name
    return CATEGORIES[0][0]


def build_period(period: str, rng: random.Random, start_invoice: int) -> list[dict]:
    year, month = map(int, period.split("-"))
    first = date(year, month, 1)
    days = ((first.replace(day=28) + timedelta(days=4)).replace(day=1) - first).days
    store_states = {s[0]: s[2] for s in STORES}
    by_store = {s[0]: [j for j in JURISDICTIONS if s[0] in j[4]] for s in STORES}
    records, invoice_no, line_no = [], start_invoice, 0
    while len(records) < LINES_PER_PERIOD:
        if line_no == 0 or rng.random() < 0.55:
            invoice_no += 1
            line_no = 0
            store = rng.choice(STORES)[0]
            day = first + timedelta(days=rng.randrange(days))
            customer = rng.randrange(10_000, 99_999)
            unassigned = rng.random() < 0.015
            jur = None if unassigned else rng.choice(by_store[store])
            exempt = rng.random() < 0.08
        line_no += 1
        category = _pick_category(rng)
        if category == "TIRE FEE":
            gross = 1.0 * rng.randint(1, 6)
        else:
            gross = round(rng.lognormvariate(5.0, 0.9) + 15, 2)
        taxable = 0.0 if (exempt or category in {"LABOR", "TIRE FEE", "WARRANTY"}) else gross
        state = store_states[store]
        rate = erp_rate(jur[0], day) if jur else STATE_RATE[state]
        records.append({
            "invoice_no": invoice_no, "line_no": line_no, "invoice_date": day, "store_id": store,
            "customer_no": customer, "jurisdiction_name": jur[1] if jur else None,
            "erp_rate": rate, "category": category, "gross": gross, "taxable": taxable,
            "tax": round(taxable * rate, 2), "state": state,
        })
    return records


def write_report(path, period: str, lines: list[str], rng: random.Random) -> None:
    """Wrap detail lines in page headers and footers, and break a few on purpose."""
    with open(path, "w", newline="\n") as fh:
        for i, line in enumerate(lines):
            if i % 55 == 0:
                page = i // 55 + 1
                fh.write(f"PAGE {page:>5}   SALES TAX REPORT FROM INVOICE HISTORY   PERIOD {period}\n")
                fh.write("INVOICE LN DATE    STR CUSTOMER TAX AUTHORITY               CATEGORY        GROSS     TAXABLE       TAX\n")
                fh.write("-" * 102 + "\n")
            # Only non-taxable lines get damaged, so the GL still ties out except for the planted JE.
            roll = rng.random() if line[-10:].strip() == "0.00" else 1.0
            if roll < 0.0012:
                line = line[: rng.randint(30, 80)]                     # truncated by the export
            elif roll < 0.0024:
                line = line[:11] + "2026XX15" + line[19:]               # unreadable date
            elif roll < 0.0036:
                line = line[:68] + _fit("12,34O.00", 12, "right") + line[80:]  # letter O in an amount
            fh.write(line + "\n")
        fh.write(f"*** END OF REPORT  {len(lines):,} DETAIL LINES ***\n")


def generate(raw_dir=RAW_DIR, seed: int = SEED) -> dict:
    rng = random.Random(seed)
    inv_dir = raw_dir / "invoices"
    inv_dir.mkdir(parents=True, exist_ok=True)
    totals: dict[tuple[str, str], float] = {}
    next_invoice, line_count = 1_000_000, 0
    march_lines: list[str] = []
    for period in PERIODS:
        records = build_period(period, rng, next_invoice)
        next_invoice = max(r["invoice_no"] for r in records) + 1
        lines = [format_line(r) for r in records]
        if period == "2026-03":
            march_lines = lines
        write_report(inv_dir / f"INVHIST_{period.replace('-', '')}.txt", period, lines, rng)
        line_count += len(lines)
        for r in records:
            key = (period, r["state"])
            totals[key] = totals.get(key, 0.0) + r["tax"]
    # Someone re-ran the March export for one store range and dropped it in the landing zone too.
    rerun = [ln for ln in march_lines if ln[19:22] in {"201", "202"}][:900]
    write_report(inv_dir / "INVHIST_202603_RERUN.txt", "2026-03", rerun, random.Random(seed + 1))

    with open(raw_dir / "stores.csv", "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["store_id", "city", "state"])
        w.writerows(STORES)

    with open(raw_dir / "rates.csv", "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["jurisdiction_code", "jurisdiction_name", "state", "rate", "effective_from", "effective_to"])
        for code, name, state, local, _ in JURISDICTIONS:
            if code in RATE_CHANGES:
                w.writerow([code, name, state, f"{STATE_RATE[state] + local:.5f}", "2026-01-01", "2026-03-31"])
                w.writerow([code, name, state, f"{STATE_RATE[state] + RATE_CHANGES[code]:.5f}", "2026-04-01", "9999-12-31"])
            else:
                w.writerow([code, name, state, f"{STATE_RATE[state] + local:.5f}", "2026-01-01", "9999-12-31"])

    with open(raw_dir / "gl_trial_balance.csv", "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["period", "gl_account", "state", "ending_balance"])
        for (period, state), amount in sorted(totals.items()):
            amount += GL_MANUAL_JE.get((period, state), 0.0)
            w.writerow([period, GL_ACCOUNT[state], state, f"{amount:.2f}"])

    return {"periods": len(PERIODS), "detail_lines": line_count, "rerun_lines": len(rerun)}


if __name__ == "__main__":
    print(generate())
