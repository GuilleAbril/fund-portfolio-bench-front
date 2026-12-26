import { describe, expect, test } from "vitest";

import {
  buildWealthComparison,
  irr,
  schedule,
  simulateWealth,
  type ContributionPlan,
  type PeriodicContribution,
} from "../src/services/contributions";
import { toDay, toIso } from "../src/services/periods";
import { simulatePortfolio } from "../src/services/portfolio";
import type { RebalanceFrequency } from "../src/types";
import { FUNDS } from "./reference";

const series = (points: [string, number][]) => ({
  days: points.map(([date]) => toDay(date)),
  values: points.map(([, value]) => value),
});

const periodic = (overrides: Partial<PeriodicContribution>): PeriodicContribution => ({
  amount: 100,
  frequency: "mensual",
  every: 15,
  unit: "dias",
  day: 1,
  from: "",
  to: "",
  increase: 0,
  byFund: null,
  ...overrides,
});

const plan = (overrides: Partial<ContributionPlan>): ContributionPlan => ({
  initial: 0,
  periodic: null,
  oneOffs: [],
  ...overrides,
});

const dates = (items: { day: number }[]) => items.map(({ day }) => toIso(day));

describe("calendario", () => {
  test("mensual desde el primer día del mes que toque", () => {
    const items = schedule(
      plan({ initial: 1000, periodic: periodic({ day: 5 }) }),
      toDay("2024-01-10"),
      toDay("2024-04-30"),
    );
    expect(dates(items)).toEqual(["2024-01-10", "2024-02-05", "2024-03-05", "2024-04-05"]);
    expect(items.map(({ amount }) => amount)).toEqual([1000, 100, 100, 100]);
  });

  test("trimestral y anual, entre sus fechas", () => {
    const quarterly = schedule(
      plan({ periodic: periodic({ frequency: "trimestral", from: "2024-02-01", to: "2024-12-31" }) }),
      toDay("2020-01-01"),
      toDay("2030-01-01"),
    );
    expect(dates(quarterly)).toEqual(["2024-02-01", "2024-05-01", "2024-08-01", "2024-11-01"]);
    const yearly = schedule(
      plan({ periodic: periodic({ frequency: "anual", day: 15 }) }),
      toDay("2020-06-20"),
      toDay("2023-06-15"),
    );
    expect(dates(yearly)).toEqual(["2020-07-15", "2021-07-15", "2022-07-15"]);
  });

  test("el día se queda entre 1 y 28", () => {
    const items = schedule(plan({ periodic: periodic({ day: 31 }) }), toDay("2024-01-01"), toDay("2024-03-31"));
    expect(dates(items)).toEqual(["2024-01-28", "2024-02-28", "2024-03-28"]);
  });

  test("la subida se aplica cada doce meses", () => {
    const items = schedule(
      plan({ periodic: periodic({ frequency: "trimestral", increase: 10 }) }),
      toDay("2024-01-01"),
      toDay("2025-12-31"),
    );
    expect(items.map(({ amount }) => Number(amount.toFixed(6)))).toEqual([
      100, 100, 100, 100, 110, 110, 110, 110,
    ]);
  });

  test("puntuales del periodo, ordenadas; las de fuera no cuentan", () => {
    const items = schedule(
      plan({
        oneOffs: [
          { date: "2024-06-01", amount: 50, isin: "X" },
          { date: "2019-01-01", amount: 50, isin: null },
          { date: "2024-03-01", amount: 20, isin: null },
          { date: "no", amount: 20, isin: null },
          { date: "2024-04-01", amount: 0, isin: null },
        ],
      }),
      toDay("2024-01-01"),
      toDay("2024-12-31"),
    );
    expect(items).toEqual([
      { day: toDay("2024-03-01"), amount: 20, split: null },
      { day: toDay("2024-06-01"), amount: 50, split: [{ isin: "X", amount: 50 }] },
    ]);
  });
});

describe("TIR", () => {
  test("una aportación", () => {
    const start = toDay("2023-01-01");
    expect(irr([{ day: start, amount: 1000 }], start + 365.25, 1100)).toBeCloseTo(0.1, 9);
  });

  test("dos aportaciones, comprobada a la inversa", () => {
    const flows = [
      { day: toDay("2020-01-01"), amount: 1000 },
      { day: toDay("2021-07-01"), amount: 500 },
    ];
    const end = toDay("2023-01-01");
    const rate = irr(flows, end, 1900)!;
    const grown = flows.reduce((sum, { day, amount }) => sum + amount * (1 + rate) ** ((end - day) / 365.25), 0);
    expect(grown).toBeCloseTo(1900, 6);
  });

  test("pérdidas", () => {
    const start = toDay("2023-01-01");
    expect(irr([{ day: start, amount: 1000 }], start + 365.25, 800)).toBeCloseTo(-0.2, 9);
  });
});

describe("simulación", () => {
  const a = series([
    ["2024-01-01", 10],
    ["2024-01-02", 11],
    ["2024-01-04", 12],
    ["2024-02-01", 12],
    ["2024-02-02", 15],
  ]);
  const b = series([
    ["2024-01-01", 20],
    ["2024-01-02", 20],
    ["2024-01-04", 18],
    ["2024-02-01", 18],
    ["2024-02-02", 18],
  ]);
  const data = new Map([
    ["A", a],
    ["B", b],
  ]);
  const portfolio = { name: "P", holdings: [{ isin: "A", weight: 50 }, { isin: "B", weight: 50 }] };
  const all = { from: null, to: toDay("2024-12-31") };

  test("un día sin datos pasa al siguiente; después del último no cuenta", () => {
    const result = simulateWealth(
      portfolio,
      data,
      "buy_and_hold",
      plan({
        initial: 1000,
        oneOffs: [
          { date: "2024-01-03", amount: 100, isin: "A" },
          { date: "2024-03-01", amount: 100, isin: null },
        ],
      }),
      all,
    )!;
    // 500/10 + 100/12 participaciones de A y 500/20 de B.
    const unitsA = 50 + 100 / 12;
    expect(result.value).toBeCloseTo(unitsA * 15 + 25 * 18, 9);
    expect(result.invested).toBe(1100);
    expect(result.count).toBe(2);
    expect(result.skipped).toBe(1);
    expect(result.points.map(({ invested }) => invested)).toEqual([1000, 1000, 1100, 1100, 1100]);
  });

  test("rebalancea antes de aportar el día que cambia el periodo", () => {
    const result = simulateWealth(
      portfolio,
      data,
      "mensual",
      plan({ initial: 1000, oneOffs: [{ date: "2024-02-01", amount: 120, isin: "A" }] }),
      all,
    )!;
    // El 1 de febrero vale 50·12 + 25·18 = 1050: 525 € en cada uno; luego 120 € más a A.
    const unitsA = 525 / 12 + 10;
    const unitsB = 525 / 18;
    expect(result.value).toBeCloseTo(unitsA * 15 + unitsB * 18, 9);
  });

  test("importe por fondo en la periódica", () => {
    const result = simulateWealth(
      portfolio,
      data,
      "buy_and_hold",
      plan({
        periodic: periodic({
          amount: 40,
          day: 1,
          byFund: [
            { isin: "A", amount: 10 },
            { isin: "B", amount: 30 },
          ],
        }),
      }),
      all,
    )!;
    // Enero, a 10 y 20; febrero, a 12 y 18.
    const unitsA = 10 / 10 + 10 / 12;
    const unitsB = 30 / 20 + 30 / 18;
    expect(result.invested).toBe(80);
    expect(result.value).toBeCloseTo(unitsA * 15 + unitsB * 18, 9);
  });

  test("solo inicial: lo mismo que la rentabilidad de la cartera", () => {
    const isins = [...FUNDS.keys()].slice(0, 3);
    const input = { name: "R", holdings: isins.map((isin, i) => ({ isin, weight: [50, 30, 20][i] })) };
    for (const frequency of ["diario", "mensual", "anual", "buy_and_hold"] as RebalanceFrequency[]) {
      const index = simulatePortfolio(input, FUNDS, frequency)!;
      const result = simulateWealth(input, FUNDS, frequency, plan({ initial: 1000 }), {
        from: null,
        to: toDay("2100-01-01"),
      })!;
      const growth = index.values[index.values.length - 1] / index.values[0];
      expect(result.value / 1000).toBeCloseTo(growth, 9);
      expect(result.period_from).toBe(toIso(index.days[0]));
    }
  });

  test("todas las carteras desde la misma fecha", () => {
    const [x, y] = [...FUNDS.keys()];
    const result = buildWealthComparison(
      [
        { name: "X", holdings: [{ isin: x, weight: 100 }] },
        { name: "Y", holdings: [{ isin: y, weight: 100 }] },
      ],
      FUNDS,
      "anual",
      { period: "inicio_comun", today: "2100-01-01" },
      [plan({ initial: 100 }), plan({ periodic: periodic({}) })],
    );
    expect(result.series).toHaveLength(2);
    expect(result.series[0].period_from).toBe(result.resolved_from);
    expect(result.series[0].invested).toBe(100);
    expect(result.series[1].count).toBeGreaterThan(1);
  });
});

test("solo se avisa de lo que una serie pierde frente a las demás", () => {
  const long = series([
    ["2024-01-01", 10],
    ["2024-02-01", 10],
    ["2024-03-01", 10],
  ]);
  const short = series([
    ["2024-01-01", 10],
    ["2024-02-01", 10],
  ]);
  const data = new Map([
    ["L", { ...long, isin: "L", name: "L" }],
    ["S", { ...short, isin: "S", name: "S" }],
  ]);
  const result = buildWealthComparison(
    [
      { name: "L", holdings: [{ isin: "L", weight: 100 }] },
      { name: "S", holdings: [{ isin: "S", weight: 100 }] },
    ],
    data,
    "anual",
    { period: "historico_completo", today: "2024-12-31" },
    [plan({ periodic: periodic({}) }), plan({ periodic: periodic({}) })],
  );
  expect(result.series.map(({ count, skipped }) => [count, skipped])).toEqual([
    [3, 0],
    [2, 1],
  ]);
});

describe("semanal y cada…", () => {
  const start = toDay("2024-01-03");
  const end = toDay("2024-03-01");

  test("semanal: desde el primer día, cada 7", () => {
    const items = schedule(plan({ periodic: periodic({ frequency: "semanal" }) }), start, toDay("2024-01-31"));
    expect(dates(items)).toEqual(["2024-01-03", "2024-01-10", "2024-01-17", "2024-01-24", "2024-01-31"]);
  });

  test("cada n días, semanas o meses", () => {
    const every = (n: number, unit: "dias" | "semanas" | "meses") =>
      dates(schedule(plan({ periodic: periodic({ frequency: "cada", every: n, unit, day: 10 }) }), start, end));
    expect(every(15, "dias")).toEqual(["2024-01-03", "2024-01-18", "2024-02-02", "2024-02-17"]);
    expect(every(2, "semanas")).toEqual(["2024-01-03", "2024-01-17", "2024-01-31", "2024-02-14", "2024-02-28"]);
    expect(
      dates(
        schedule(
          plan({ periodic: periodic({ frequency: "cada", every: 4, unit: "meses", day: 10 }) }),
          start,
          toDay("2025-01-31"),
        ),
      ),
    ).toEqual(["2024-01-10", "2024-05-10", "2024-09-10", "2025-01-10"]);
  });

  test("la subida, por años desde la primera", () => {
    const items = schedule(
      plan({ periodic: periodic({ frequency: "cada", every: 6, unit: "meses", increase: 10 }) }),
      toDay("2024-01-01"),
      toDay("2025-12-31"),
    );
    expect(items.map(({ amount }) => Number(amount.toFixed(6)))).toEqual([100, 100, 110, 110]);
    const weekly = schedule(
      plan({ periodic: periodic({ frequency: "semanal", increase: 10 }) }),
      toDay("2024-01-01"),
      toDay("2025-01-10"),
    );
    // La subida llega al cumplirse el año: 52 semanas son 364 días, así que es la 54.ª (371 días).
    expect(weekly.slice(51, 54).map(({ amount }) => Number(amount.toFixed(6)))).toEqual([100, 100, 110]);
  });
});
