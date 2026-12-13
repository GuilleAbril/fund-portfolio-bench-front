"""Genera los resultados de referencia con el backend de fund-portfolio-bench.

Los datos son sintéticos. Desde la carpeta ``web/``, con el otro repositorio al lado:

    uv run --project ../../fund-portfolio-bench/backend \
        python tests/reference/generate.py ../../fund-portfolio-bench/backend

Solo hace falta repetirlo si cambian los cálculos o la importación del backend.
"""

from __future__ import annotations

import base64
import io
import json
import math
import random
import sys
from datetime import date, timedelta
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(sys.argv[1]).resolve()))

import polars as pl  # noqa: E402
from openpyxl import Workbook  # noqa: E402

from app.data import catalog  # noqa: E402
from app.schemas.comparison import Holding, Period, PortfolioSpec, RebalanceFrequency  # noqa: E402
from app.schemas.funds import Fund  # noqa: E402
from app.services import comparison, portfolio, portfolio_import  # noqa: E402

OUT = Path(__file__).resolve().parent
A, B, C, D, E, F = (f"ZZ000000000{i}" for i in range(1, 7))
UNKNOWN = "ZZ9999999999"


def dump(path: Path, value: object) -> None:
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    path.write_text(text + "\n", encoding="utf-8", newline="\n")


# --- Series ---


def make_series(seed: int, start: date, end: date, level: float, vol: float, keep: float = 1.0):
    """Días hábiles con huecos al azar (``keep`` = proporción de días que se conservan)."""
    rng = random.Random(seed)
    rows: list[tuple[date, float]] = []
    day = start
    while day <= end:
        if day.weekday() < 5:
            if rng.random() < keep or not rows:
                rows.append((day, float(f"{level:.8g}")))
            level *= math.exp(rng.gauss(0.0002, vol))
        day += timedelta(days=1)
    return rows


SERIES = {
    A: make_series(1, date(2016, 2, 29), date(2024, 3, 8), 100.0, 0.010),
    B: make_series(2, date(2018, 7, 2), date(2024, 3, 8), 0.14, 0.004, keep=0.93),
    C: make_series(3, date(2020, 2, 28), date(2024, 3, 6), 176000.0, 0.015, keep=0.97),
    D: make_series(4, date(2023, 11, 15), date(2024, 3, 8), 10.0, 0.002),
    E: make_series(5, date(2024, 3, 7), date(2024, 3, 7), 10.0, 0.002),  # un solo dato
    F: make_series(6, date(2016, 1, 4), date(2017, 6, 30), 50.0, 0.010),  # ya no cotiza
}
FRAME = pl.DataFrame(
    [(isin, d, v) for isin, rows in SERIES.items() for d, v in rows],
    schema={"isin": pl.String, "date": pl.Date, "total_return": pl.Float64},
    orient="row",
)


def write_funds() -> None:
    for isin, rows in SERIES.items():
        days = [d for d, _ in rows]
        gaps = [0] + [(b - a).days for a, b in zip(days, days[1:], strict=False)]
        fund = {"isin": isin, "start": str(days[0]), "gaps": gaps, "tr": [v for _, v in rows]}
        dump(OUT / "funds" / f"{isin}.json", fund)


# --- Comparaciones ---

TODAY = date(2024, 3, 11)
#        (periodo, desde, hasta, hoy)
WINDOWS = [
    *((p, None, None, TODAY) for p in Period),
    *((p, None, None, date(2024, 2, 29)) for p in (Period.y1, Period.y3, Period.y5, Period.ytd)),
    *((p, None, date(2021, 1, 4), TODAY) for p in Period),
    (Period.custom, date(2020, 2, 29), date(2021, 2, 28), TODAY),  # 365 días: sin anualizar
    (Period.custom, date(2020, 2, 28), date(2021, 2, 28), TODAY),  # 366 días: anualizado
    (Period.custom, date(2016, 5, 1), None, TODAY),
    (Period.custom, date(2024, 3, 8), None, TODAY),  # una observación
    (Period.custom, date(2023, 1, 1), date(2022, 1, 1), TODAY),  # al revés
    (Period.custom, date(2000, 1, 1), date(2010, 1, 1), TODAY),  # antes de los datos
]

FUND_SETS = [[A], [C, A, B], [D, B], [A, E], [F, D], [UNKNOWN, A], [UNKNOWN]]


def spec(name: str, *holdings: tuple[str, float]) -> PortfolioSpec:
    return PortfolioSpec(name=name, holdings=[Holding(isin=i, weight=w) for i, w in holdings])


PORTFOLIO_SETS = [
    [spec("Larga", (A, 60), (B, 40)), spec("Tres", (C, 33.33), (A, 33.33), (B, 33.34))],
    [
        spec("Peso cero", (A, 100), (D, 0)),
        spec("Repetido", (B, 20), (A, 50), (B, 30)),
        spec("Sin normalizar", (A, 1), (B, 3)),
        spec("Desconocido", (A, 50), (UNKNOWN, 50)),
        spec("Vacía"),
    ],
    [spec("Sin fechas comunes", (F, 50), (D, 50)), spec("Corta", (D, 70), (A, 30))],
    [spec("Nada", (A, 0))],
]


def summary(series) -> dict:
    """Todo menos los puntos, que van resumidos: cuántos, su suma y uno de cada 50."""
    data = series.model_dump(mode="json")
    points = data.pop("points")
    kept = points[::50] + points[-1:]
    return {
        **data,
        "count": len(points),
        "sum": math.fsum(p["value"] for p in points),
        "points": [[p["date"], p["value"]] for p in kept],
    }


def at(today: date) -> type[date]:
    return type("FakeDate", (date,), {"today": classmethod(lambda cls: today)})


def result(module, build, window, *args) -> dict:
    period, date_from, date_to, today = window
    module.date = at(today)
    response = build(args[0], period, date_from, date_to, *args[1:])
    return {
        "request": {
            "period": period,
            "from": date_from and str(date_from),
            "to": date_to and str(date_to),
            "today": str(today),
        },
        "expected": {
            **response.model_dump(mode="json", exclude={"series"}),
            "series": [summary(s) for s in response.series],
        },
    }


def write_comparisons() -> None:
    catalog.get_total_returns = lambda isins: FRAME.filter(pl.col("isin").is_in(isins))
    catalog.get_fund_map = lambda isins: {
        i: Fund(isin=i, name=f"Fondo {i}") for i in isins if i in SERIES
    }
    funds = [
        {"isins": isins, **result(comparison, comparison.build_comparison, window, isins)}
        for isins in FUND_SETS
        for window in WINDOWS
    ]
    dump(OUT / "comparisons.json", funds)
    portfolios = [
        {
            "portfolios": [p.model_dump() for p in specs],
            "rebalance": freq,
            **result(portfolio, portfolio.build_portfolio_comparison, window, specs, freq),
        }
        for specs in PORTFOLIO_SETS
        for freq in RebalanceFrequency
        for window in WINDOWS
    ]
    dump(OUT / "portfolios.json", portfolios)


# --- Importación ---

FUNDS = [
    Fund(isin=A, name="Índice Global Acumulación FI"),
    Fund(isin=B, name="Bonos & Letras Corto Plazo, FI"),
    Fund(isin=C, name="Mismo Nombre FI"),
    Fund(isin=D, name="Mismo  nombre FI"),
    Fund(isin=E, name="Índice Europa FI"),
    Fund(isin=F, name="Trésorerie Ñandú FI"),
]
TEXTS = {
    "pegado": f"Uno\t\tDos\t\nFondo\tPeso %\tFondo\tPeso %\n{A}\t60\t{B}\t25,5\n{E}\t40\t{F}\t74,5",
    "crlf y filas vacías": f"\r\n\r\nUno;\r\n{A};50\r\n\r\n{B};50\r\n",
    "desplazado": f"\t\t\n\tUno\t\n\t{A}\t100",
    "nombres": "Uno\t\nindice global acumulacion fi\t30\nTRÉSORERIE  ñandú FI\t30\n"
    f"Índice Europa FI - {E}\t40",
    "isin dentro de texto": f"Uno\t\n({A})\t50\nñ{B}\t50\n{B}x\t1\n{UNKNOWN} {B}\t2",
    "ambiguo y sugerencias": "Uno\t\nmismo nombre fi\t50\nindice fi\t20\nnada de nada\t30",
    "isin desconocido": f"Uno\t\n{UNKNOWN}\t100",
    "repetido": f"Uno\t\n{A}\t50\n{A}\t50\n{A}\t",
    "pesos": f"Uno\t\n{A}\t30 %\n{B}\t1.030,5\n{C}\tabc\n{D}\t-5\n{E}\t\n\t12\n{F}\t+1e1",
    "pesos raros": f"Uno\t\n{A}\tinf\n{B}\tnan\n{C}\t%\n{D}\t1.2.3\n{E}\t.5\n{F}\t5.",
    "fracciones": f"Uno;;Dos;\n{A};0,6;{A};0,6 %\n{B};0,4;{B};0,4\n",
    "fracciones aproximadas": f"Uno\t\n{A}\t0.33333\n{B}\t0.33333\n{E}\t0.33333",
    "uno por ciento": f"Uno\t\n{A}\t1",
    "casi 100": f"Uno\t\tDos\t\n{A}\t33.33\t{A}\t33,3\n{B}\t33.33\t{B}\t33,3\n{E}\t33.33\t{E}\t33,3",
    "redondeos": f"Uno\t\n{A}\t0.12345\n{B}\t0.03125\n{C}\t100.125\n{D}\t1234.5678",
    "relleno": "Uno\t\tDos\t\nisin / nombre\tpeso %\t\t\n...\t\t–\t\n-\t-",
    "seis carteras": "\t".join(f"C{i}\t" for i in range(6)) + "\n" + "\t".join([f"{A}\t100"] * 6),
    "nombre en la segunda columna": f"\tUno\n{A}\t100",
    "sin nombre": f"Uno\t\t\t\n{A}\t100\t{B}\t100",
    "solo nombres": "Uno\t\tDos",
    "comillas": f'"Uno; ""el"" primero";\n"{A}";"60"\n{B};"4"0\n"sin\ncerrar;5',
    "coma": f"Uno,\n{A},60\n{B},40",
    "acceso directo": '{"url": "https://docs.google.com/x", "doc_id": "abc"}',
    "blancos": "  \n\t ",
    "solo separadores": ";;;\n;;",
}
BYTES = {
    "utf-8 con bom": f"﻿Sueño;\n{A};100".encode(),
    "cp1252": f"Año €;\nÍndice Europa FI;100\n{A};".encode("cp1252"),
    "xls": b"\xd0\xcf\x11\xe0" + bytes(50),
    "ods": b"PK\x03\x04" + bytes(26) + b"mimetypeapplication/vnd.oasis.opendocument.spreadsheet",
    "zip roto": b"PK\x03\x04 roto",
    "vacío": b"",
}


def workbook(fill) -> bytes:
    book = Workbook()
    fill(book, book.active)
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


def percent_cells(_, ws) -> None:
    ws["B2"], ws["D2"], ws["F2"] = "Global", "Defensiva", 2024
    ws.merge_cells("B2:C2")
    ws["B3"], ws["C3"] = "Fondo", "Peso %"
    ws["B4"], ws["C4"], ws["D4"], ws["E4"] = A, 60, "tresorerie nandu fi", 0.755
    ws["B5"], ws["C5"], ws["D5"], ws["E5"] = B, 40, E, 0.245
    ws["E4"].number_format, ws["E5"].number_format = "0%", '0.00" "%'
    ws["F4"], ws["G4"], ws["F5"], ws["G5"] = A, 0.25, B, 0.75


def odd_cells(book, ws) -> None:
    ws["A1"], ws["C1"], ws["E1"] = date(2024, 2, 29), True, 12.5
    ws["A3"], ws["B3"], ws["C3"], ws["D3"] = A, date(2024, 1, 1), 123, "30,5 %"
    ws["A4"], ws["B4"], ws["C4"], ws["D4"] = B, False, B, "=10+5"
    ws["A5"], ws["B5"], ws["E5"], ws["F5"] = C, 0.5, A, 1e-7
    ws["B5"].number_format = '"día" 0.0%'
    ws["E1005"], ws["AP2"] = "fuera", "fuera"
    book.create_sheet("Otra", 1)["A1"] = "no se lee"


XLSX = {
    "xlsx con porcentajes": workbook(percent_cells),
    "xlsx con celdas raras": workbook(odd_cells),
    "xlsx vacío": workbook(lambda *_: None),
    "plantilla": portfolio_import.build_template([FUNDS[i] for i in (0, 1, 4, 5)], FUNDS),
}


def write_imports() -> None:
    cases = []
    for name, data in {**{k: v.encode() for k, v in TEXTS.items()}, **BYTES, **XLSX}.items():
        try:
            grid = portfolio_import.read_grid(data)
            expected = portfolio_import.parse_portfolios(grid, FUNDS).model_dump(mode="json")
        except portfolio_import.ImportFileError as exc:
            expected = {"error": str(exc)}
        cases.append(
            {"name": name, "base64": base64.b64encode(data).decode(), "expected": expected}
        )
    funds = [f.model_dump(mode="json") for f in FUNDS]
    dump(OUT / "imports.json", {"funds": funds, "cases": cases})


if __name__ == "__main__":
    write_funds()
    write_comparisons()
    write_imports()
