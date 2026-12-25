/** Lo que carga "Ver ejemplo". Son fondos conocidos y con años de datos. */
import type { PortfolioInput } from "../services/portfolio";

const WORLD = "IE00B03HD191";
const EMERGING = "IE0031786696";
const EURO_BONDS = "ES0173319031";

export const EXAMPLE_FUNDS = [WORLD, EMERGING, EURO_BONDS];

export const EXAMPLE_PORTFOLIOS: PortfolioInput[] = [
  {
    name: "Ejemplo 60/40",
    holdings: [
      { isin: WORLD, weight: 60 },
      { isin: EURO_BONDS, weight: 40 },
    ],
  },
  {
    name: "Ejemplo 100 % bolsa",
    holdings: [
      { isin: WORLD, weight: 90 },
      { isin: EMERGING, weight: 10 },
    ],
  },
];
