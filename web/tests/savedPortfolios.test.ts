import { beforeEach, expect, test, vi } from "vitest";

import { deleteSaved, readSaved, savePortfolio } from "../src/data/savedPortfolios";

const holdings = [{ isin: "IE00B03HD191", weight: 100 }];
let stored: Map<string, string>;

beforeEach(() => {
  stored = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
});

test("guarda, sustituye por nombre y borra", () => {
  savePortfolio({ name: "A", holdings: [] });
  savePortfolio({ name: "B", holdings });
  savePortfolio({ name: "A", holdings });
  expect(readSaved()).toEqual([
    { name: "A", holdings },
    { name: "B", holdings },
  ]);
  deleteSaved("A");
  expect(readSaved().map(({ name }) => name)).toEqual(["B"]);
});

test("con datos dañados o sin permiso no falla", () => {
  stored.set("fpb.carteras", "{no es json");
  expect(readSaved()).toEqual([]);
  stored.set("fpb.carteras", JSON.stringify([null, { name: 1 }, { name: "A", holdings }]));
  expect(readSaved()).toEqual([{ name: "A", holdings }]);
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  });
  expect(savePortfolio({ name: "A", holdings })).toBe(false);
});
