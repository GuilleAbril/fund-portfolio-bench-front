/** Lo que hace comparables (o no) varias series: dónde acaba cada una y su correlación. */
import type { Comparability, EarlyEnd } from "../types";
import { toIso, windowBounds, type Series, type Window } from "./periods";

/** Días de diferencia normales entre fondos: festivos y retraso al publicar el valor. */
const END_MARGIN_DAYS = 7;
/** Retornos semanales en común para dar una correlación. */
const MIN_WEEKS = 12;

export interface ComparedItem {
  name: string;
  series: Series;
  /** En una cartera, los fondos que marcan su último dato. */
  causes?: string[];
}

/** Semana (lunes a domingo) de un día; el 1970-01-01 fue jueves. */
const weekOf = (day: number) => Math.floor((day + 3) / 7);

/**
 * Correlación de los retornos semanales, con las fechas que tienen ambas series. No
 * diaria: hay fondos que publican su valor con un día de desfase, y parecerían
 * mucho menos relacionados de lo que están.
 */
export function weeklyCorrelation(a: Series, b: Series, window: Window): number | null {
  const boundsA = windowBounds(a.days, window);
  const boundsB = windowBounds(b.days, window);
  if (!boundsA || !boundsB) return null;

  // Última fecha común de cada semana: [semana, valor en a, valor en b].
  const weeks: [number, number, number][] = [];
  let [i, j] = [boundsA[0], boundsB[0]];
  while (i <= boundsA[1] && j <= boundsB[1]) {
    if (a.days[i] < b.days[j]) i++;
    else if (a.days[i] > b.days[j]) j++;
    else {
      const week = weekOf(a.days[i]);
      if (weeks.length && weeks[weeks.length - 1][0] === week) weeks.pop();
      weeks.push([week, a.values[i++], b.values[j++]]);
    }
  }
  const count = weeks.length - 1;
  if (count < MIN_WEEKS) return null;

  const returns = weeks
    .slice(1)
    .map(([, x, y], k) => [x / weeks[k][1] - 1, y / weeks[k][2] - 1]);
  const meanX = returns.reduce((sum, [x]) => sum + x, 0) / count;
  const meanY = returns.reduce((sum, [, y]) => sum + y, 0) / count;
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (const [x, y] of returns) {
    xx += (x - meanX) ** 2;
    yy += (y - meanY) ** 2;
    xy += (x - meanX) * (y - meanY);
  }
  return xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : null;
}

/** Matriz de correlaciones, en el orden de `series`. */
export function correlationMatrix(series: Series[], window: Window): (number | null)[][] {
  const matrix = series.map(() => new Array<number | null>(series.length).fill(1));
  series.forEach((a, i) => {
    for (let j = i + 1; j < series.length; j++) {
      const value = weeklyCorrelation(a, series[j], window);
      matrix[i][j] = value;
      matrix[j][i] = value;
    }
  });
  return matrix;
}

/** `items`: todas las series pedidas, también las que no tienen datos en el periodo. */
export function assessComparability(items: ComparedItem[], window: Window): Comparability {
  const withData = items.filter(({ series }) => series.days.length > 0);
  const ends = withData.map(({ series }) =>
    Math.min(series.days[series.days.length - 1], window.to),
  );
  const latest = Math.max(...ends);
  const early_ends = withData.flatMap(({ name, causes = [] }, i): EarlyEnd[] =>
    latest - ends[i] > END_MARGIN_DAYS
      ? [
          {
            name,
            date: toIso(ends[i]),
            causes,
            excluded: window.from !== null && ends[i] < window.from,
          },
        ]
      : [],
  );

  // Solo se ofrece cortar si a esa fecha todas llevan ya un tiempo con datos.
  const earliest = Math.min(...ends);
  const latestStart = Math.max(...withData.map(({ series }) => series.days[0]));
  const common_end =
    early_ends.length > 0 && earliest - latestStart >= 30 ? toIso(earliest) : null;

  const shown = withData.flatMap(({ series }) => (windowBounds(series.days, window) ? series : []));
  return { early_ends, common_end, correlations: correlationMatrix(shown, window) };
}
