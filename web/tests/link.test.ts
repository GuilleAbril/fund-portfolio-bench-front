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
