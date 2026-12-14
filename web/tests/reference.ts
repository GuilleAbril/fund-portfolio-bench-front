import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";

import type { FundData } from "../src/services/comparison";
import { toDay } from "../src/services/periods";
import type { ComparedSeries, Period } from "../src/types";

const DIR = join(import.meta.dirname, "reference");

export function readReference<T>(name: string): T {
  return JSON.parse(readFileSync(join(DIR, name), "utf-8")) as T;
}

/** Fondos sintéticos con los que se generaron los resultados. */
export const FUNDS = new Map<string, FundData>(
  readdirSync(join(DIR, "funds")).map((file) => {
    const { isin, start, gaps, tr } = readReference<{
      isin: string;
      start: string;
      gaps: number[];
      tr: number[];
    }>(`funds/${file}`);
    let day = toDay(start);
    const days = gaps.map((gap) => (day += gap));
    return [isin, { isin, name: `Fondo ${isin}`, days, values: tr }];
  }),
);

export interface Case {
  request: { period: Period; from: string | null; to: string | null; today: string };
  expected: {
    resolved_from: string | null;
    resolved_to: string | null;
    series: (Omit<ComparedSeries, "points" | "metrics"> & {
      count: number;
      sum: number;
      points: [string, number][];
    })[];
  };
}

export const requestOf = ({ request }: Case) => ({
  period: request.period,
  from: request.from ?? undefined,
  to: request.to ?? undefined,
  today: request.today,
});

/** Comprueba una respuesta: fechas exactas y números con 1e-9 de margen. */
export function expectSame(
  actual: { resolved_from: string | null; resolved_to: string | null; series: ComparedSeries[] },
  expected: Case["expected"],
) {
  expect(actual).toMatchObject({
    resolved_from: expected.resolved_from,
    resolved_to: expected.resolved_to,
  });
  expect(actual.series).toHaveLength(expected.series.length);
  expected.series.forEach(({ points, count, sum, return_pct, ...rest }, i) => {
    const series = actual.series[i];
    expect(series).toMatchObject(rest);
    expect(Math.abs(series.return_pct - return_pct)).toBeLessThan(1e-9);
    expect(series.points).toHaveLength(count);
    expect(
      Math.abs(series.points.reduce((total, point) => total + point.value, 0) - sum),
    ).toBeLessThan(1e-9 * count * 100);
    const sampled = series.points.filter((_, k) => k % 50 === 0).concat(series.points.slice(-1));
    expect(sampled.map((point) => point.date)).toEqual(points.map(([date]) => date));
    sampled.forEach((point, k) => {
      expect(Math.abs(point.value - points[k][1])).toBeLessThan(1e-7);
    });
  });
}
