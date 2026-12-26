import { useLayoutEffect, useMemo, useRef } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { ChartSeries, YearReturn } from "../types";
import { formatPct } from "../utils/format";

/** Ancho mínimo por barra: lo que ocupa su número ("-12,9 %*"). */
const BAR_WIDTH = 46;
const YEAR_GAP = 26;

interface Props {
  /** Series visibles, con el color que tienen en el gráfico. */
  items: { serie: ChartSeries; color: string }[];
}

interface Row {
  year: number;
  /** Año de cada serie, en el orden de `items`. */
  entries: (YearReturn | undefined)[];
}

interface LabelProps {
  x?: number | string;
  y?: number | string;
  width?: number | string;
  height?: number | string;
  index?: number;
}

/** Rentabilidad de cada serie por años naturales, en barras agrupadas por año. */
export function YearsChart({ items }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const rows = useMemo<Row[]>(() => {
    const byYear = items.map(({ serie }) => new Map(serie.years.map((y) => [y.year, y])));
    const years = new Set(items.flatMap(({ serie }) => serie.years.map((y) => y.year)));
    return [...years]
      .sort((a, b) => a - b)
      .map((year) => ({ year, entries: byYear.map((map) => map.get(year)) }));
  }, [items]);

  // Si no caben todos los años, se empieza viendo los más recientes.
  const minWidth = rows.length * (items.length * BAR_WIDTH + YEAR_GAP);
  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (box) box.scrollLeft = box.scrollWidth;
  }, [minWidth]);

  if (rows.length === 0) return null;
  const hasPartial = rows.some(({ entries }) => entries.some((entry) => entry?.partial));

  /** Número debajo de la barra: bajo el 0 si es positiva y bajo la punta si es negativa. */
  function label(serieIndex: number) {
    return ({ x, y, width, height, index }: LabelProps) => {
      const entry = index === undefined ? undefined : rows[index]?.entries[serieIndex];
      if (!entry) return null;
      const top = Number(y);
      return (
        <text
          x={Number(x) + Number(width) / 2}
          y={Math.max(top, top + Number(height)) + 13}
          textAnchor="middle"
          className="bar-label"
        >
          {formatPct(entry.value, 1)}
          {entry.partial && "*"}
        </text>
      );
    };
  }

  return (
    <section className="analysis">
      <h4 className="analysis-title">Rentabilidad por años</h4>
      <div className="table-scroll years-scroll" ref={scrollRef}>
        <div style={{ minWidth }}>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart
              data={rows}
              margin={{ top: 4, right: 0, bottom: 0, left: 0 }}
              barGap={2}
              barCategoryGap={YEAR_GAP / 2}
            >
              <CartesianGrid stroke="#323c55" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="year" stroke="#c8cedb" interval={0} tickLine={false} />
              {/* Sin eje a la vista: cada barra lleva su número. El margen de abajo es para él. */}
              <YAxis
                hide
                domain={[(min: number) => Math.min(0, min), (max: number) => Math.max(0, max)]}
                padding={{ bottom: 22 }}
              />
              <ReferenceLine y={0} stroke="#c8cedb" />
              <Tooltip
                cursor={{ fill: "rgba(255, 255, 255, 0.04)" }}
                contentStyle={{
                  background: "#1b2333",
                  border: "1px solid #323c55",
                  borderRadius: 8,
                  padding: "0.4rem 0.6rem",
                  fontSize: 12,
                }}
                itemStyle={{ padding: 0, lineHeight: 1.5 }}
                formatter={(value: number, name: string) => [formatPct(value), name]}
              />
              {items.map(({ serie, color }, index) => (
                <Bar
                  key={serie.id ?? serie.label}
                  dataKey={(row: Row) => row.entries[index]?.value}
                  name={serie.label}
                  fill={color}
                  maxBarSize={64}
                  isAnimationActive={false}
                >
                  <LabelList content={label(index)} />
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      {hasPartial && (
        <p className="metrics-note">* Año incompleto: solo los meses dentro del periodo o con datos.</p>
      )}
    </section>
  );
}
