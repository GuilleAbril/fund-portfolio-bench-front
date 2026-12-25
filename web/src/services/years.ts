/** Rentabilidad de cada año natural dentro del periodo. */
import type { YearReturn } from "../types";
import type { Series } from "./periods";

const MS_PER_DAY = 86_400_000;
/** Un año cuenta como entero si su último dato es de los últimos días de diciembre. */
const LAST_DAYS_OF_YEAR = 5;

const yearOf = (day: number) => new Date(day * MS_PER_DAY).getUTCFullYear();

/**
 * De `first` a `last` (ambas incluidas). Cada año parte del último dato del anterior,
 * así que multiplicados dan la rentabilidad acumulada del periodo. El primero parte
 * del primer dato del periodo y por eso siempre es parcial.
 */
export function yearlyReturns({ days, values }: Series, first: number, last: number): YearReturn[] {
  const years: YearReturn[] = [];
  let base = first;
  for (let i = first; i <= last; i++) {
    const year = yearOf(days[i]);
    if (i < last && yearOf(days[i + 1]) === year) continue;
    // `i` es el último dato de su año.
    if (i > base) {
      const yearEnd = Date.UTC(year, 11, 31) / MS_PER_DAY;
      years.push({
        year,
        value: values[i] / values[base] - 1,
        partial: yearOf(days[base]) === year || days[i] <= yearEnd - LAST_DAYS_OF_YEAR,
      });
    }
    base = i;
  }
  return years;
}
