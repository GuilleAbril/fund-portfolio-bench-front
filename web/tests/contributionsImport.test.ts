import { expect, test } from "vitest";

import { parseAmount, parseDate, parseOneOffs } from "../src/services/contributionsImport";

const FUND = { isin: "IE00B03HD191", name: "Vanguard Global", start_date: null, end_date: null };

test("fechas", () => {
  expect(parseDate("15/03/2020")).toBe("2020-03-15");
  expect(parseDate("1-2-2021")).toBe("2021-02-01");
  expect(parseDate("2021-02-01")).toBe("2021-02-01");
  expect(parseDate("31/02/2021")).toBeNull();
  expect(parseDate("marzo")).toBeNull();
});

test("importes", () => {
  expect(parseAmount("5.000")).toBe(5000);
  expect(parseAmount("5.000,50 €")).toBe(5000.5);
  expect(parseAmount("1000.5")).toBe(1000.5);
  expect(parseAmount("1 000")).toBe(1000);
  expect(parseAmount("-5")).toBeNull();
  expect(parseAmount("mil")).toBeNull();
});

test("filas pegadas de una hoja, con cabecera y fondo opcional", () => {
  const text = [
    "Fecha\tImporte\tFondo",
    "15/03/2020\t5.000\tIE00B03HD191",
    "2021-01-04\t1000,50\t",
    "04/01/2022\t200\tvanguard global",
    "05/01/2022\t200\tOtro",
    "06/01/2022\tmucho",
    "",
  ].join("\n");
  expect(parseOneOffs(text, [FUND])).toEqual({
    items: [
      { date: "2020-03-15", amount: 5000, isin: FUND.isin },
      { date: "2021-01-04", amount: 1000.5, isin: null },
      { date: "2022-01-04", amount: 200, isin: FUND.isin },
      { date: "2022-01-05", amount: 200, isin: null },
    ],
    issues: [
      "Fila 5: «Otro» no es un fondo de la cartera; va según los pesos",
      "Fila 6: el importe «mucho» no es un número",
    ],
  });
});

test("separadas por espacios o punto y coma", () => {
  expect(parseOneOffs("15/03/2020 5000\n16/03/2020;100", []).items).toEqual([
    { date: "2020-03-15", amount: 5000, isin: null },
    { date: "2020-03-16", amount: 100, isin: null },
  ]);
});
