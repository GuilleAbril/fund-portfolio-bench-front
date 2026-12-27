/** Carteras guardadas por el usuario. Solo viven en su navegador (localStorage). */
import { DEFAULT_EVERY, type ContributionPlan } from "../services/contributions";
import type { PortfolioInput } from "../services/portfolio";

const KEY = "fpb.carteras";

/** Cartera guardada; con su plan de aportaciones si se guardó con uno. */
export interface SavedPortfolio extends PortfolioInput {
  plan?: ContributionPlan;
}

function isPortfolio(value: unknown): value is PortfolioInput {
  const { name, holdings } = (value ?? {}) as Partial<PortfolioInput>;
  return (
    typeof name === "string" &&
    Array.isArray(holdings) &&
    holdings.every((h) => typeof h?.isin === "string" && Number.isFinite(h?.weight))
  );
}

const isAmount = (value: unknown) => typeof value === "number" && Number.isFinite(value);
const isDate = (value: unknown) => value === "" || (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value));

function isPlan(value: unknown): value is ContributionPlan {
  const { initial, periodic, oneOffs } = (value ?? {}) as Partial<ContributionPlan>;
  return (
    isAmount(initial) &&
    (periodic === null ||
      (typeof periodic === "object" &&
        isAmount(periodic?.amount) &&
        ["semanal", "mensual", "trimestral", "anual", "cada"].includes(periodic.frequency) &&
        (periodic.every === undefined || isAmount(periodic.every)) &&
        (periodic.unit === undefined || ["dias", "semanas", "meses"].includes(periodic.unit)) &&
        isAmount(periodic.day) &&
        (periodic.month === undefined || isAmount(periodic.month)) &&
        isDate(periodic.from) &&
        isDate(periodic.to) &&
        isAmount(periodic.increase) &&
        (periodic.byFund === null ||
          (Array.isArray(periodic.byFund) &&
            periodic.byFund.every((f) => typeof f?.isin === "string" && isAmount(f?.amount)))))) &&
    Array.isArray(oneOffs) &&
    oneOffs.every(
      (o) => isDate(o?.date) && isAmount(o?.amount) && (o.isin === null || typeof o.isin === "string"),
    )
  );
}

/** Un plan dañado se quita y la cartera se queda. Uno de antes de «cada…» o del mes se completa. */
function clean(portfolio: SavedPortfolio): SavedPortfolio {
  const { plan, ...rest } = portfolio;
  if (plan === undefined || !isPlan(plan)) return rest;
  const periodic = plan.periodic && { ...plan.periodic, every: plan.periodic.every ?? DEFAULT_EVERY.every, unit: plan.periodic.unit ?? DEFAULT_EVERY.unit, month: plan.periodic.month ?? 0 };
  return { ...rest, plan: { ...plan, periodic } };
}

/** Vacío si no hay, si están dañadas o si el navegador no deja leerlas. */
export function readSaved(): SavedPortfolio[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(value) ? value.filter(isPortfolio).map(clean) : [];
  } catch {
    return [];
  }
}

/** `false` si el navegador no deja guardar (modo privado, sin espacio). */
function write(portfolios: SavedPortfolio[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(portfolios));
    return true;
  } catch {
    return false;
  }
}

/** Guarda la cartera; si ya hay una con ese nombre, la sustituye. */
export function savePortfolio(portfolio: SavedPortfolio): boolean {
  const saved = readSaved();
  const index = saved.findIndex(({ name }) => name === portfolio.name);
  if (index === -1) saved.push(portfolio);
  else saved[index] = portfolio;
  return write(saved);
}

export function deleteSaved(name: string): boolean {
  return write(readSaved().filter((portfolio) => portfolio.name !== name));
}
