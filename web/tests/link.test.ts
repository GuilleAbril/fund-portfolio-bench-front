import { expect, test } from "vitest";

import { DEFAULT_PERIOD, readLink, writeLink, type SharedView } from "../src/utils/link";

const A = "IE00B03HD191";
const B = "ES0173319031";

test.each<SharedView>([
  { tab: "funds", isins: [A, B], period: DEFAULT_PERIOD },
  { tab: "funds", isins: [A], period: { period: "1a", from: "", to: "2026-07-13" } },
  { tab: "funds", isins: [A], period: { period: "custom", from: "2020-01-01", to: "2021-01-01" } },
  {
    tab: "portfolios",
    portfolios: [
      { name: "60/40 & más_ñ #1 50 %", holdings: [{ isin: A, weight: 60 }, { isin: B, weight: 40 }] },
      { name: "", holdings: [{ isin: A, weight: 33.33 }, { isin: B, weight: 66.67 }] },
    ],
    rebalance: "buy_and_hold",
    period: DEFAULT_PERIOD,
  },
])("un enlace devuelve la misma comparación: %j", (view) => {
  expect(readLink(writeLink(view))).toEqual(view);
});

test("lo que no se entiende se ignora", () => {
  expect(readLink("")).toBeNull();
  expect(readLink("#otra-cosa")).toBeNull();
  expect(readLink("#fondos=hola.123")).toBeNull();
  expect(readLink(`#cartera=Sin fondos&fondos=`)).toBeNull();
  expect(readLink(`#fondos=${A}.${A}.<b>&periodo=siglo&hasta=2026-02-31`)).toEqual({
    tab: "funds",
    isins: [A],
    period: DEFAULT_PERIOD,
  });
});

test("respeta los máximos del formulario", () => {
  const isins = Array.from({ length: 15 }, (_, i) => `ES00000000${String(i).padStart(2, "0")}`);
  expect(readLink(`#fondos=${isins.join(".")}`)).toMatchObject({ isins: isins.slice(0, 10) });
  const many = `#${isins.map((isin) => `cartera=X_${isin}-100`).join("&")}`;
  expect((readLink(many) as { portfolios: unknown[] }).portfolios).toHaveLength(5);
});

test.each<SharedView>([
  {
    tab: "portfolios",
    portfolios: [
      { name: "A", holdings: [{ isin: A, weight: 100 }] },
      { name: "B", holdings: [{ isin: B, weight: 100 }] },
    ],
    rebalance: "anual",
    period: DEFAULT_PERIOD,
    contributions: {
      perItem: true,
      plans: [
        {
          initial: 10000,
          periodic: {
            amount: 300.5,
            frequency: "mensual",
            every: 15,
            unit: "dias",
            day: 5,
            month: 0,
            from: "2020-01-01",
            to: "2024-12-31",
            increase: 2.5,
            byFund: null,
          },
          oneOffs: [
            { date: "2020-03-20", amount: 5000, isin: null },
            { date: "2021-01-04", amount: 100, isin: B },
          ],
        },
        {
          initial: 0,
          periodic: {
            amount: 40,
            frequency: "cada",
            every: 4,
            unit: "meses",
            day: 1,
            month: 0,
            from: "",
            to: "",
            increase: 0,
            byFund: [
              { isin: A, amount: 10 },
              { isin: B, amount: 30 },
            ],
          },
          oneOffs: [],
        },
      ],
    },
  },
  {
    tab: "funds",
    isins: [A],
    period: DEFAULT_PERIOD,
    contributions: { perItem: false, plans: [{ initial: 0, periodic: null, oneOffs: [] }] },
  },
])("las aportaciones también van en el enlace: %j", (view) => {
  expect(readLink(writeLink(view))).toEqual(view);
});

test("un plan por cartera solo si hay uno para cada una", () => {
  const link = `#cartera=X_${A}-100&cartera=Y_${B}-100&aportes=i100&aportes=i200&aportes=i300`;
  expect(readLink(link)).toMatchObject({
    contributions: { perItem: false, plans: [{ initial: 100 }] },
  });
  expect(readLink(`#fondos=${A}&aportes=i5_p1-z-1_xhola_x2020-02-30-5`)).toMatchObject({
    contributions: { perItem: false, plans: [{ initial: 5, periodic: null, oneOffs: [] }] },
  });
});

test("frecuencias semanal y cada…", () => {
  for (const [code, frequency, every, unit] of [
    ["s", "semanal", 15, "dias"],
    ["15d", "cada", 15, "dias"],
    ["2s", "cada", 2, "semanas"],
    ["6m", "cada", 6, "meses"],
  ] as const) {
    expect(readLink(`#fondos=${A}&aportes=p50-${code}-3`)).toMatchObject({
      contributions: { plans: [{ periodic: { amount: 50, frequency, every, unit, day: 3 } }] },
    });
  }
});

test("mes de la periódica en trimestral y anual", () => {
  const view = (periodic: string) => readLink(`#fondos=${A}&aportes=${periodic}`);
  expect(view("p50-a-31-3")).toMatchObject({
    contributions: { plans: [{ periodic: { frequency: "anual", day: 31, month: 3 } }] },
  });
  expect(view("p50-t-15-2")).toMatchObject({
    contributions: { plans: [{ periodic: { frequency: "trimestral", day: 15, month: 2 } }] },
  });
  // Enlaces de antes, un mes fuera del ciclo o en mensual: el del inicio.
  for (const text of ["p50-a-1", "p50-t-1-4", "p50-m-1-3"]) {
    expect(view(text)).toMatchObject({ contributions: { plans: [{ periodic: { month: 0 } }] } });
  }
  const shared = readLink(`#fondos=${A}&aportes=p50-t-15-2`)!;
  expect(readLink(writeLink(shared))).toEqual(shared);
  expect(writeLink(readLink(`#fondos=${A}&aportes=p50-m-15-2`)!)).toContain("p50-m-15");
  expect(writeLink(readLink(`#fondos=${A}&aportes=p50-m-15-2`)!)).not.toContain("p50-m-15-2");
});
