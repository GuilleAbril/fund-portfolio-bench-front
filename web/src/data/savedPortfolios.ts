/** Carteras guardadas por el usuario. Solo viven en su navegador (localStorage). */
import type { PortfolioInput } from "../services/portfolio";

const KEY = "fpb.carteras";

function isPortfolio(value: unknown): value is PortfolioInput {
  const { name, holdings } = (value ?? {}) as Partial<PortfolioInput>;
  return (
    typeof name === "string" &&
    Array.isArray(holdings) &&
    holdings.every((h) => typeof h?.isin === "string" && Number.isFinite(h?.weight))
  );
}

/** Vacío si no hay, si están dañadas o si el navegador no deja leerlas. */
export function readSaved(): PortfolioInput[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(value) ? value.filter(isPortfolio) : [];
  } catch {
    return [];
  }
}

/** `false` si el navegador no deja guardar (modo privado, sin espacio). */
function write(portfolios: PortfolioInput[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(portfolios));
    return true;
  } catch {
    return false;
  }
}

/** Guarda la cartera; si ya hay una con ese nombre, la sustituye. */
export function savePortfolio(portfolio: PortfolioInput): boolean {
  const saved = readSaved();
  const index = saved.findIndex(({ name }) => name === portfolio.name);
  if (index === -1) saved.push(portfolio);
  else saved[index] = portfolio;
  return write(saved);
}

export function deleteSaved(name: string): boolean {
  return write(readSaved().filter((portfolio) => portfolio.name !== name));
}
