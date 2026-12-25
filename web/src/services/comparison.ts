/** Comparación de fondos: rentabilidad acumulada y métrica por fondo. */
import type { ComparisonResponse } from "../types";
import { assessComparability } from "./comparability";
import { measure, resolveWindow, toIso, type PeriodRequest, type Series } from "./periods";

export interface FundData extends Series {
  isin: string;
  name: string;
}

export function buildComparison(funds: FundData[], request: PeriodRequest): ComparisonResponse {
  const { period } = request;
  const withData = funds.filter((fund) => fund.days.length > 0);
  if (withData.length === 0) {
    return {
      period,
      resolved_from: null,
      resolved_to: null,
      series: [],
      early_ends: [],
      common_end: null,
      correlations: [],
    };
  }
  const commonStart = Math.max(...withData.map((fund) => fund.days[0]));
  const window = resolveWindow(request, commonStart);
  return {
    period,
    resolved_from: window.from === null ? null : toIso(window.from),
    resolved_to: toIso(window.to),
    series: withData.flatMap((fund) => {
      const measured = measure(fund, window);
      return measured ? [{ isin: fund.isin, name: fund.name, ...measured }] : [];
    }),
    ...assessComparability(
      withData.map((fund) => ({ name: fund.name, series: fund })),
      window,
    ),
  };
}
