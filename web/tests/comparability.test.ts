import { describe, expect, test } from "vitest";

import { weeklyCorrelation } from "../src/services/comparability";
import { buildComparison, type FundData } from "../src/services/comparison";
import { toDay } from "../src/services/periods";
import { buildPortfolioComparison } from "../src/services/portfolio";
import type { Period } from "../src/types";

/** Fondo con dato cada día natural de `start` a `end`. */
function fund(isin: string, start: string, end: string, value = (i: number) => 100 + i): FundData {
  const first = toDay(start);
  const days = Array.from({ length: toDay(end) - first + 1 }, (_, i) => first + i);
  return { isin, name: `Fondo ${isin}`, days, values: days.map((_, i) => value(i)) };
}

const TODAY = "2026-12-24";
const live = fund("A", "2020-01-01", "2026-12-23");
const merged = fund("B", "2020-01-01", "2026-07-13");
const compare = (funds: FundData[], period: Period, to?: string) =>
  buildComparison(funds, { period, to, today: TODAY });

describe("series que no acaban a la vez", () => {
  test("avisa y propone la fecha común", () => {
    const result = compare([live, merged], "1a");
    expect(result.early_ends).toEqual([
      { name: "Fondo B", date: "2026-07-13", causes: [], excluded: false },
    ]);
    expect(result.common_end).toBe("2026-07-13");
  });

  test("con la fecha común todas abarcan lo mismo y no hay aviso", () => {
    const result = compare([live, merged], "1a", "2026-07-13");
    expect(result.early_ends).toEqual([]);
    expect(result.common_end).toBeNull();
    expect(result.series.map((s) => [s.period_from, s.period_to])).toEqual([
      ["2025-07-13", "2026-07-13"],
      ["2025-07-13", "2026-07-13"],
    ]);
  });

  test("unos días de diferencia son normales", () => {
    expect(compare([live, fund("C", "2020-01-01", "2026-12-16")], "1a").early_ends).toEqual([]);
    expect(compare([live, fund("C", "2020-01-01", "2026-12-15")], "1a").early_ends).toHaveLength(1);
  });

  test("dice cuál no sale por acabar antes del periodo", () => {
    const result = compare([live, fund("C", "2020-01-01", "2024-05-01")], "1a");
    expect(result.series).toHaveLength(1);
    expect(result.early_ends).toMatchObject([{ name: "Fondo C", excluded: true }]);
  });

  test("no propone una fecha anterior al inicio de otra", () => {
    const result = compare([fund("C", "2026-07-01", "2026-12-23"), merged], "historico_completo");
    expect(result.early_ends).toHaveLength(1);
    expect(result.common_end).toBeNull();
  });

  test("en una cartera, dice qué fondo la corta", () => {
    const data = new Map([live, merged].map((f) => [f.isin, f]));
    const holdings = [
      { isin: "A", weight: 60 },
      { isin: "B", weight: 40 },
    ];
    const result = buildPortfolioComparison(
      [
        { name: "Mixta", holdings },
        { name: "Al día", holdings: [{ isin: "A", weight: 100 }] },
      ],
      data,
      "anual",
      { period: "1a", today: TODAY },
    );
    expect(result.early_ends).toEqual([
      { name: "Mixta", date: "2026-07-13", causes: ["Fondo B"], excluded: false },
    ]);
  });
});

describe("correlación", () => {
  const all = { from: null, to: toDay("2100-01-01") };
  const wave = (i: number) => 100 + 10 * Math.sin(i / 9);
  const a = fund("A", "2024-01-01", "2025-01-01", wave);

  test("series iguales, contrarias y sin variación", () => {
    const double = fund("B", "2024-01-01", "2025-01-01", (i) => 2 * wave(i));
    const opposite = fund("C", "2024-01-01", "2025-01-01", (i) => 10_000 / wave(i));
    const flat = fund("D", "2024-01-01", "2025-01-01", () => 100);
    expect(weeklyCorrelation(a, double, all)).toBeCloseTo(1, 12);
    expect(weeklyCorrelation(a, opposite, all)).toBeLessThan(-0.99);
    expect(weeklyCorrelation(a, flat, all)).toBeNull();
  });

  test("un día de desfase al publicar apenas cambia", () => {
    const late = fund("B", "2024-01-01", "2025-01-01", (i) => wave(i - 1));
    expect(weeklyCorrelation(a, late, all)).toBeGreaterThan(0.95);
  });

  test("hacen falta 12 semanas en común", () => {
    const start = toDay("2024-01-01"); // lunes
    const until = (weeks: number) => ({ from: null, to: start + weeks * 7 });
    expect(weeklyCorrelation(a, a, until(11))).toBeNull();
    expect(weeklyCorrelation(a, a, until(12))).toBeCloseTo(1, 12);
  });

  test("la matriz sigue el orden de las series", () => {
    const { series, correlations } = compare([live, merged], "3a");
    expect(correlations).toHaveLength(series.length);
    expect(correlations[0][1]).toBe(correlations[1][0]);
    expect(correlations[0][0]).toBe(1);
  });

  test("los fondos de cada cartera, en las fechas de la cartera", () => {
    const b = fund("B", "2024-03-01", "2025-01-01", (i) => 200 - (i % 17));
    const data = new Map([a, b].map((f) => [f.isin, f]));
    const holdings = [
      { isin: "A", weight: 30 },
      { isin: "B", weight: 40 },
      { isin: "A", weight: 30 }, // repetido: se suma
    ];
    const { series } = buildPortfolioComparison(
      [
        { name: "Dos", holdings },
        { name: "Uno", holdings: [{ isin: "A", weight: 100 }] },
      ],
      data,
      "anual",
      { period: "historico_completo", today: "2025-01-01" },
    );
    expect(series[0].holdings.funds).toEqual([
      { name: "Fondo A", weight: 0.6 },
      { name: "Fondo B", weight: 0.4 },
    ]);
    const span = { from: toDay("2024-03-01"), to: toDay("2025-01-01") };
    const expected = weeklyCorrelation(a, b, span);
    expect(expected).not.toBeNull();
    expect(series[0].holdings.correlations).toEqual([
      [1, expected],
      [expected, 1],
    ]);
    expect(series[1].holdings.funds).toHaveLength(1);
  });
});
