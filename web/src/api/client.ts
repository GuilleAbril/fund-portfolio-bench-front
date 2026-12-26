import { queryOptions } from "@tanstack/react-query";

import { loadCatalog, loadFeatured, loadFunds, loadTemplate, refreshCatalog } from "../data/store";
import { buildComparison } from "../services/comparison";
import {
  buildWealthComparison,
  type ContributionPlan,
  type WealthComparison,
} from "../services/contributions";
import { toIso } from "../services/periods";
import { buildPortfolioComparison, type PortfolioInput } from "../services/portfolio";
import { ImportFileError, parsePortfolios, readGrid } from "../services/portfolioImport";
import type {
  ComparisonResponse,
  Fund,
  Period,
  PortfolioComparisonResponse,
  PortfolioImportResponse,
  RebalanceFrequency,
} from "../types";

export type { PortfolioInput };

/** Lo que usan los componentes: descarga los datos que hagan falta y calcula aquí. */

const today = () => toIso(Math.floor(Date.now() / 86_400_000));

/**
 * Catálogo completo, compartido por todos los buscadores de fondos. Sin
 * `staleTime` se volvería a comprobar al montar cada selector.
 */
export const fundsQuery = queryOptions({
  queryKey: ["funds"],
  queryFn: refreshCatalog,
  staleTime: 60 * 60 * 1000,
});

/** Fondos destacados (vista por defecto de "Fondos disponibles"). */
export function fetchFeaturedFunds(): Promise<Fund[]> {
  return loadFeatured();
}

interface PeriodParams {
  period: Period;
  date_from?: string;
  date_to?: string;
}

export interface CompareFundsParams extends PeriodParams {
  isins: string[];
}

const periodRequest = ({ period, date_from, date_to }: PeriodParams) => ({
  period,
  from: date_from,
  to: date_to,
  today: today(),
});

export async function compareFunds(params: CompareFundsParams): Promise<ComparisonResponse> {
  const data = await loadFunds(params.isins);
  const funds = params.isins.flatMap((isin) => data.get(isin) ?? []);
  return buildComparison(funds, periodRequest(params));
}

export interface ComparePortfoliosParams extends PeriodParams {
  portfolios: PortfolioInput[];
  rebalance: RebalanceFrequency;
}

export async function comparePortfolios(
  params: ComparePortfoliosParams,
): Promise<PortfolioComparisonResponse> {
  const isins = params.portfolios.flatMap((p) =>
    p.holdings.filter((h) => h.weight > 0).map((h) => h.isin),
  );
  const data = await loadFunds(isins);
  return buildPortfolioComparison(
    params.portfolios,
    data,
    params.rebalance,
    periodRequest(params),
  );
}

export interface SimulateContributionsParams extends PeriodParams {
  portfolios: PortfolioInput[];
  rebalance: RebalanceFrequency;
  /** En el orden de `portfolios`. */
  plans: ContributionPlan[];
}

/** Patrimonio de cada cartera con su plan de aportaciones. Un fondo es una cartera al 100 %. */
export async function simulateContributions(
  params: SimulateContributionsParams,
): Promise<WealthComparison> {
  const isins = params.portfolios.flatMap((p) =>
    p.holdings.filter((h) => h.weight > 0).map((h) => h.isin),
  );
  const data = await loadFunds(isins);
  return buildWealthComparison(
    params.portfolios,
    data,
    params.rebalance,
    periodRequest(params),
    params.plans,
  );
}

/** Descarga la plantilla .xlsx. `download` no vale en un enlace a otro origen. */
export async function downloadTemplate(): Promise<void> {
  const url = URL.createObjectURL(await loadTemplate());
  const link = document.createElement("a");
  link.href = url;
  link.download = "plantilla_carteras.xlsx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Importa carteras de un .xlsx / .csv (File) o de celdas pegadas (texto con
 * tabuladores). El archivo se lee en el navegador: no se envía a ningún sitio.
 */
export async function importPortfolios(
  content: File | string,
): Promise<PortfolioImportResponse> {
  const grid = await readGrid(content);
  return parsePortfolios(grid, await loadCatalog());
}

/** Mensaje de un archivo que no se puede leer, o uno genérico. */
export function importErrorMessage(error: unknown, fallback: string): string {
  return error instanceof ImportFileError ? error.message : fallback;
}
