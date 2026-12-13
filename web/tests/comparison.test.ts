import { expect, test } from "vitest";

import { buildComparison } from "../src/services/comparison";
import { toDay, toIso } from "../src/services/periods";
import { buildPortfolioComparison, type PortfolioInput } from "../src/services/portfolio";
import type { RebalanceFrequency } from "../src/types";
import { expectSame, FUNDS, readReference, requestOf, type Case } from "./reference";

const label = ({ request: r }: Case) => `${r.period} ${r.from ?? ""}..${r.to ?? ""} hoy ${r.today}`;

const comparisons = readReference<(Case & { isins: string[] })[]>("comparisons.json");
test.each(comparisons.map((c) => [`${c.isins} ${label(c)}`, c] as const))("fondos %s", (_, c) => {
  const funds = c.isins.flatMap((isin) => FUNDS.get(isin) ?? []);
  expectSame(buildComparison(funds, requestOf(c)), c.expected);
});

const portfolios = readReference<
  (Case & { portfolios: PortfolioInput[]; rebalance: RebalanceFrequency })[]
>("portfolios.json");
test.each(
  portfolios.map(
    (c) => [`${c.portfolios.map((p) => p.name)} ${c.rebalance} ${label(c)}`, c] as const,
  ),
)("carteras %s", (_, c) => {
  expectSame(
    buildPortfolioComparison(c.portfolios, FUNDS, c.rebalance, requestOf(c)),
    c.expected,
  );
});

test("fechas no válidas", () => {
  expect(toIso(toDay("2024-02-29"))).toBe("2024-02-29");
  expect(() => toDay("20240-01-01")).toThrow(RangeError);
  expect(() => toDay("")).toThrow(RangeError);
});
