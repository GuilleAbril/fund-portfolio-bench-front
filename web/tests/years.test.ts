import { expect, test } from "vitest";

import { measure, toDay } from "../src/services/periods";
import { FUNDS } from "./reference";

const series = (points: [string, number][]) => ({
  days: points.map(([date]) => toDay(date)),
  values: points.map(([, value]) => value),
});

test("cada año parte del último dato del anterior", () => {
  const { years } = measure(
    series([
      ["2022-06-01", 100],
      ["2022-12-30", 110],
      ["2023-01-02", 112],
      ["2023-12-29", 121],
      ["2024-03-01", 108.9],
    ]),
    { from: null, to: toDay("2024-12-31") },
  )!;
  expect(years.map(({ year, partial }) => [year, partial])).toEqual([
    [2022, true],
    [2023, false],
    [2024, true],
  ]);
  expect(years.map(({ value }) => value)).toEqual([
    expect.closeTo(0.1, 12),
    expect.closeTo(0.1, 12),
    expect.closeTo(-0.1, 12),
  ]);
});

test("un año que empieza en el último dato del anterior está entero", () => {
  const { years } = measure(
    series([
      ["2022-12-30", 100],
      ["2023-12-28", 105],
    ]),
    { from: null, to: toDay("2024-01-01") },
  )!;
  expect(years).toEqual([{ year: 2023, value: expect.closeTo(0.05, 12), partial: false }]);
});

test("los años multiplicados dan la rentabilidad acumulada", () => {
  for (const fund of FUNDS.values()) {
    const measured = measure(fund, { from: null, to: toDay("2100-01-01") });
    if (!measured) continue;
    const product = measured.years.reduce((total, { value }) => total * (1 + value), 1);
    expect(product - 1).toBeCloseTo(measured.total_return, 9);
  }
});
