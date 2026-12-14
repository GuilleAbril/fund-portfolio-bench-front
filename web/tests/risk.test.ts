import { describe, expect, test } from "vitest";

import { buildPortfolioComparison } from "../src/services/portfolio";
import { measure } from "../src/services/periods";
import { riskMetrics } from "../src/services/risk";
import type { Period, RebalanceFrequency } from "../src/types";
import { FUNDS } from "./reference";

const of = (...values: number[]) => riskMetrics(values, 0, values.length - 1);

describe("riskMetrics", () => {
  test("valores calculados a mano", () => {
    // Retornos: +10 %, -10 %, +20 %. Media 1/15; desviación típica (n-1) 0,152753.
    const m = of(100, 110, 99, 118.8);
    expect(m.volatility).toBeCloseTo(0.1527525232 * Math.sqrt(252), 8);
    expect(m.max_drawdown).toBeCloseTo(-0.1, 12);
    expect(m.sharpe).toBeCloseTo((1 / 15 / 0.1527525232) * Math.sqrt(252), 7);
    // Desviación a la baja: raíz de (0,1² / 3).
    expect(m.sortino).toBeCloseTo((1 / 15 / Math.sqrt(0.01 / 3)) * Math.sqrt(252), 9);
  });

  test("la caída se mide desde el máximo anterior", () => {
    expect(of(100, 120, 90, 110, 130, 117).max_drawdown).toBeCloseTo(90 / 120 - 1, 12);
  });

  test("sin variación no hay ratios", () => {
    expect(of(100, 100, 100)).toEqual({
      volatility: 0,
      max_drawdown: 0,
      sharpe: null,
      sortino: null,
    });
  });

  test("sin caídas no hay Sortino", () => {
    const m = of(100, 101, 103);
    expect(m.sharpe).toBeGreaterThan(0);
    expect(m.sortino).toBeNull();
  });

  test("un solo retorno no basta para la volatilidad", () => {
    expect(of(100, 90)).toMatchObject({ volatility: null, sharpe: null, sortino: null });
  });
});

test("solo cuenta lo que cae dentro del periodo", () => {
  // La caída del 50 % es anterior al inicio del periodo.
  const series = { days: [0, 1, 2, 3, 4], values: [200, 100, 110, 99, 120] };
  expect(measure(series, { from: 1, to: 4 })!.metrics).toEqual(of(100, 110, 99, 120));
});

describe("carteras", () => {
  const compare = (rebalance: RebalanceFrequency, period: Period) =>
    buildPortfolioComparison(
      [
        {
          name: "Mixta",
          holdings: [
            { isin: "ZZ0000000001", weight: 60 },
            { isin: "ZZ0000000002", weight: 40 },
          ],
        },
      ],
      FUNDS,
      rebalance,
      { period, today: "2024-03-11" },
    ).series[0].metrics;

  test("cambian con el rebalanceo y con el periodo", () => {
    const base = compare("anual", "3a");
    expect(compare("buy_and_hold", "3a").volatility).not.toBe(base.volatility);
    expect(compare("anual", "1a").volatility).not.toBe(base.volatility);
  });
});
