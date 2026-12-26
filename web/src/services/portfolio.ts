/**
 * Comparación de carteras: simula cada cartera con sus pesos y la frecuencia de
 * rebalanceo. Sin rebalanceo, los pesos iniciales se dejan derivar.
 */
import type {
  HoldingsCorrelation,
  PortfolioComparisonResponse,
  RebalanceFrequency,
} from "../types";
import { assessComparability, correlationMatrix } from "./comparability";
import type { FundData } from "./comparison";
import { measure, resolveWindow, toDay, toIso, type PeriodRequest, type Series, type Window } from "./periods";

export interface PortfolioInput {
  name: string;
  holdings: { isin: string; weight: number }[];
}

/** Número que cambia cuando toca rebalancear; `null` = nunca. */
export function rebalancePeriod(day: number, frequency: RebalanceFrequency): number | null {
  if (frequency === "buy_and_hold") return null;
  if (frequency === "diario") return day;
  const date = new Date(day * 86_400_000);
  const year = date.getUTCFullYear();
  if (frequency === "anual") return year;
  const month = year * 12 + date.getUTCMonth();
  return frequency === "mensual" ? month : Math.floor(month / 3);
}

/** Fechas comunes a todos los fondos y la posición de cada una en cada serie. */
export function alignDates(series: Series[]): { days: number[]; positions: number[][] } {
  const days: number[] = [];
  const positions: number[][] = series.map(() => []);
  const cursor = series.map(() => 0);
  const [first] = series;
  for (let i = 0; i < first.days.length; i++) {
    const day = first.days[i];
    const inAll = series.every(({ days: own }, k) => {
      while (cursor[k] < own.length && own[cursor[k]] < day) cursor[k]++;
      return own[cursor[k]] === day;
    });
    if (!inAll) continue;
    days.push(day);
    cursor.forEach((position, k) => positions[k].push(position));
  }
  return { days, positions };
}

/** Peso de cada fondo con datos. Uno repetido cuenta como uno solo con la suma de sus pesos. */
export function holdingWeights(
  { holdings }: PortfolioInput,
  data: ReadonlyMap<string, Series>,
): Map<string, number> {
  const weights = new Map<string, number>();
  for (const { isin, weight } of holdings) {
    if (weight > 0 && data.get(isin)?.days.length) {
      weights.set(isin, (weights.get(isin) ?? 0) + weight);
    }
  }
  return weights;
}

/**
 * Índice de la cartera (base 1) sobre todo su histórico: recortar al periodo va
 * después, así que los pesos derivan desde el inicio de la cartera.
 * `null` si no hay datos suficientes.
 */
export function simulatePortfolio(
  portfolio: PortfolioInput,
  data: ReadonlyMap<string, Series>,
  frequency: RebalanceFrequency,
): Series | null {
  const weights = holdingWeights(portfolio, data);
  if (weights.size === 0) return null;

  const series = [...weights.keys()].map((isin) => data.get(isin)!);
  const { days, positions } = alignDates(series);
  if (days.length < 2) return null;

  const total = [...weights.values()].reduce((sum, weight) => sum + weight, 0);
  const target = [...weights.values()].map((weight) => weight / total);
  const index = new Float64Array(days.length);
  index[0] = 1;
  let current = [...target];
  let period = rebalancePeriod(days[0], frequency);
  for (let t = 1; t < days.length; t++) {
    const grown = current.map((weight, k) => {
      const { values } = series[k];
      return weight * (values[positions[k][t]] / values[positions[k][t - 1]]);
    });
    const gross = grown.reduce((sum, weight) => sum + weight, 0);
    index[t] = index[t - 1] * gross;
    const next = rebalancePeriod(days[t], frequency);
    current = next === period ? grown.map((weight) => weight / gross) : [...target];
    period = next;
  }
  return { days, values: index };
}

/** Fondos cuyos datos se acaban antes: los que marcan el último dato de la cartera. */
function endingFirst(portfolio: PortfolioInput, data: ReadonlyMap<string, FundData>): string[] {
  const funds = [...holdingWeights(portfolio, data).keys()].map((isin) => data.get(isin)!);
  const lastDay = ({ days }: FundData) => days[days.length - 1];
  const earliest = Math.min(...funds.map(lastDay));
  return funds.filter((fund) => lastDay(fund) === earliest).map((fund) => fund.name);
}

function holdingsCorrelation(
  portfolio: PortfolioInput,
  data: ReadonlyMap<string, FundData>,
  window: Window,
): HoldingsCorrelation {
  const weights = [...holdingWeights(portfolio, data)];
  const total = weights.reduce((sum, [, weight]) => sum + weight, 0);
  const funds = weights.map(([isin]) => data.get(isin)!);
  return {
    funds: weights.map(([, weight], i) => ({ name: funds[i].name, weight: weight / total })),
    correlations: correlationMatrix(funds, window),
  };
}

export function buildPortfolioComparison(
  portfolios: PortfolioInput[],
  data: ReadonlyMap<string, FundData>,
  rebalance: RebalanceFrequency,
  request: PeriodRequest,
): PortfolioComparisonResponse {
  const { period } = request;
  const simulated = portfolios.flatMap((portfolio) => {
    const series = simulatePortfolio(portfolio, data, rebalance);
    return series
      ? [{ name: portfolio.name, portfolio, series, causes: endingFirst(portfolio, data) }]
      : [];
  });
  if (simulated.length === 0) {
    return {
      period,
      resolved_from: null,
      resolved_to: null,
      rebalance,
      series: [],
      early_ends: [],
      common_end: null,
      correlations: [],
    };
  }
  const commonStart = Math.max(...simulated.map(({ series }) => series.days[0]));
  const window = resolveWindow(request, commonStart);
  return {
    period,
    resolved_from: window.from === null ? null : toIso(window.from),
    resolved_to: toIso(window.to),
    rebalance,
    series: simulated.flatMap(({ name, portfolio, series }) => {
      const measured = measure(series, window);
      if (!measured) return [];
      // Lo que abarca la cartera, para que todos sus fondos se comparen en las mismas fechas.
      const span = { from: toDay(measured.period_from), to: toDay(measured.period_to) };
      return [{ name, ...measured, holdings: holdingsCorrelation(portfolio, data, span) }];
    }),
    ...assessComparability(simulated, window),
  };
}
