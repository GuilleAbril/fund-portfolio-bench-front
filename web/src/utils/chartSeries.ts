import type { ChartSeries, ComparedSeries } from "../types";

/** Serie de la comparación, como la necesitan el gráfico y las tablas. */
export function toChartSeries(serie: ComparedSeries, id: string, label: string): ChartSeries {
  return {
    id,
    label,
    points: serie.points,
    totalReturn: serie.total_return,
    cagr: serie.annualized ? serie.return_pct : null,
    metrics: serie.metrics,
    years: serie.years,
  };
}
