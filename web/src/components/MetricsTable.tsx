import type { ChartSeries } from "../types";
import { formatPct, formatRatio } from "../utils/format";

interface Props {
  series: ChartSeries[];
  /** Color de cada serie en el gráfico. */
  colors: string[];
}

const COLUMNS = [
  {
    label: "Rentab. acumulada",
    help: "Rentabilidad total de todo el periodo.",
    value: (s: ChartSeries) => formatPct(s.totalReturn),
  },
  {
    label: "Anualizada (CAGR)",
    help: "Rentabilidad media por año. Solo si el periodo abarca un año o más.",
    value: (s: ChartSeries) => formatPct(s.cagr),
  },
  {
    label: "Volatilidad",
    help: "Desviación típica de los retornos diarios, anualizada.",
    value: (s: ChartSeries) => formatPct(s.metrics.volatility),
  },
  {
    label: "Max drawdown",
    help: "Mayor caída desde un máximo anterior dentro del periodo.",
    value: (s: ChartSeries) => formatPct(s.metrics.max_drawdown),
  },
  {
    label: "Ratio Sharpe",
    help: "Retorno medio anualizado entre la volatilidad.",
    value: (s: ChartSeries) => formatRatio(s.metrics.sharpe),
  },
  {
    label: "Ratio Sortino",
    help: "Como el Sharpe, pero solo penaliza las caídas.",
    value: (s: ChartSeries) => formatRatio(s.metrics.sortino),
  },
];

/** Rentabilidad y riesgo de cada fondo o cartera en el periodo elegido. */
export function MetricsTable({ series, colors }: Props) {
  return (
    <div className="metrics">
      <table className="metrics-table">
        <thead>
          <tr>
            <th scope="col">Nombre</th>
            {COLUMNS.map(({ label, help }) => (
              <th key={label} scope="col" title={help}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {series.map((serie, index) => (
            <tr key={serie.id ?? serie.label}>
              <th scope="row">
                <span
                  className="legend-swatch"
                  style={{ background: colors[index % colors.length] }}
                />
                {serie.label}
              </th>
              {COLUMNS.map(({ label, value }) => (
                <td key={label} data-label={label}>
                  {value(serie)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="metrics-note">
        Con datos diarios del periodo elegido. La anualizada solo sale a partir de un año. Volatilidad y ratios anualizados; tipo libre de
        riesgo: 0 %.
      </p>
    </div>
  );
}
