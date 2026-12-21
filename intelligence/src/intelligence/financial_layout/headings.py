"""Printed column cues and optional institution-specific title rules."""

import re

from intelligence.financial_layout.geometry import Line

DEBITS = {"withdrawals", "withdrawal", "debit", "débit", "retraits", "retrait"}
CREDITS = {"deposits", "deposit", "credit", "crédit", "dépôts", "dépôt"}
AMOUNTS = (
    DEBITS
    | CREDITS
    | {"amount", "montant", "charges", "payments", "achats", "paiements"}
)
BALANCES = {"balance", "solde"}
POSTING = {
    "posting date",
    "posted date",
    "date de traitement",
    "date de comptabilisation",
}
DESCRIPTIONS = {
    "description",
    "libellé",
    "details",
    "détails",
    "opération",
    "transaction",
    "merchant",
}
ACCOUNTS = {
    "chequing": "chequing",
    "chèques": "chequing",
    "savings": "savings",
    "épargne": "savings",
    "visa": "card",
    "mastercard": "card",
    "card": "card",
    "carte": "card",
}


def profile(lines: list[Line], hint: str) -> tuple[str, str, bool]:
    """Use title evidence only. Never select a bank from a merchant name."""
    titles = []
    for line in lines[:4]:
        text = " ".join(word.reading.text for word in line)
        if re.search(r"\d{1,2}[-/]\d|\d[.,]\d{2}", text):
            break
        titles.append(text.casefold())
    tokens = set(re.findall(r"\w+", " ".join(titles)))
    accounts = {ACCOUNTS[t] for t in tokens if t in ACCOUNTS}
    printed = next(iter(accounts)) if len(accounts) == 1 else "unknown"
    conflict = len(accounts) > 1 or (
        hint != "unknown" and printed not in {"unknown", hint}
    )
    kind = "mobile" if "mobile" in tokens else printed
    layout = f"rbc-{kind}-v1" if "rbc" in tokens and kind != "unknown" else "generic-v1"
    return layout, printed if printed != "unknown" else hint, conflict


def column_header(line: Line) -> tuple[Line, int | None, bool] | None:
    """Locate money and posting columns only on a recognizable table heading."""
    labels = {c.reading.text.casefold() for c in line}
    if not labels & DESCRIPTIONS or not labels & (AMOUNTS | BALANCES):
        return None
    columns = tuple(c for c in line if c.reading.text.casefold() in AMOUNTS | BALANCES)
    posting_left = next(
        (c.reading.box[0] for c in line if c.reading.text.casefold() in POSTING), None
    )
    conflict = any(c.conflict for c in line) or len(
        {c.reading.box[0] for c in columns}
    ) != len(columns)
    return columns, posting_left, conflict
