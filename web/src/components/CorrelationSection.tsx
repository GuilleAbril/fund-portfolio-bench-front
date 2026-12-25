import type { ReactNode } from "react";

import type { ChartSeries, HoldingsCorrelation } from "../types";
import { formatRatio, formatWeight } from "../utils/format";

interface MatrixItem {
  label: string;
  /** Color en el gráfico; los fondos de una cartera no tienen. */
  color?: string;
}

interface MatrixProps {
  items: MatrixItem[];
  /** En el orden de `items`. */
  correlations: (number | null)[][];
}

/** Las columnas van numeradas para que quepan. */
function Matrix({ items, correlations }: MatrixProps) {
  const swatch = (color?: string) =>
    color && <span className="legend-swatch" style={{ background: color }} />;
  return (
    <div className="table-scroll">
      <table className="matrix-table">
        <thead>
          <tr>
            <th scope="col">Nombre</th>
            {items.map(({ label, color }, index) => (
              <th key={index} scope="col" title={label}>
                {swatch(color)}
                {index + 1}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map(({ label, color }, row) => (
            <tr key={row}>
              <th scope="row">
                {swatch(color)}
                {row + 1}. {label}
              </th>
              {correlations[row].map((value, column) => (
                <td
                  key={column}
                  style={
                    value === null || row === column
                      ? undefined
                      : {
                          background: `rgba(${value < 0 ? "201, 160, 96" : "72, 120, 184"}, ${Math.abs(value) * 0.45})`,
                        }
                  }
                >
                  {formatRatio(value)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Collapsible({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="collapsible">
      <summary>{title}</summary>
      <div className="collapsible-body">{children}</div>
    </details>
  );
}

interface Props {
  series: ChartSeries[];
  colors: string[];
  /** Entre las series, en su mismo orden. */
  correlations: (number | null)[][];
  /** Solo en carteras: los fondos de cada una, en el orden de `series`. */
  holdings?: HoldingsCorrelation[];
}

/** Correlación, plegada de entrada. En carteras, con un apartado por cada una. */
export function CorrelationSection({ series, colors, correlations, holdings }: Props) {
  const between = series.length > 1 && (
    <Matrix
      items={series.map(({ label }, i) => ({ label, color: colors[i % colors.length] }))}
      correlations={correlations}
    />
  );
  // Con un solo fondo no hay nada que comparar.
  const inside = (holdings ?? []).flatMap((holding, i) =>
    holding.funds.length > 1 ? [{ ...holding, serie: series[i] }] : [],
  );
  if (!between && inside.length === 0) return null;

  return (
    <section className="analysis">
      <Collapsible title="Correlación">
        {inside.map(({ serie, funds, correlations: matrix }) => (
          <Collapsible key={serie.id ?? serie.label} title={`Fondos de «${serie.label}»`}>
            <Matrix
              items={funds.map(({ name, weight }) => ({
                label: `${name} (${formatWeight(weight)})`,
              }))}
              correlations={matrix}
            />
          </Collapsible>
        ))}
        {between && (holdings ? <Collapsible title="Entre carteras">{between}</Collapsible> : between)}
        <p className="metrics-note">
          1 = se mueven igual; 0 = sin relación; -1 = al contrario. Con rentabilidades semanales de
          las fechas que tienen en común dentro del periodo.
        </p>
      </Collapsible>
    </section>
  );
}
