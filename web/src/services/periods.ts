/** Periodos, rentabilidad y muestreo: común a la comparación de fondos y de carteras. */
import type { ComparedSeries, Period } from "../types";
import { riskMetrics } from "./risk";
import { yearlyReturns } from "./years";

const MS_PER_DAY = 86_400_000;
const DAYS_PER_YEAR = 365.25;
/** Máximo de puntos por serie que se dibujan (la rentabilidad usa todos los datos). */
const MAX_POINTS = 600;

/** Serie de niveles. Las fechas son días desde 1970-01-01 (UTC), en orden creciente. */
export interface Series {
  days: ArrayLike<number>;
  values: ArrayLike<number>;
}

/** Periodo pedido. `from` y `to` (YYYY-MM-DD) son opcionales. */
export interface PeriodRequest {
  period: Period;
  from?: string;
  to?: string;
  /** Fecha de hoy (YYYY-MM-DD): fin del periodo si no hay `to`. */
  today: string;
}

/** Inicio `null` = cada serie desde su propio inicio (histórico completo). */
export interface Window {
  from: number | null;
  to: number;
}

export function toDay(iso: string): number {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? Date.parse(iso) : NaN;
  if (Number.isNaN(ms)) throw new RangeError(`Fecha no válida: ${iso}`);
  return ms / MS_PER_DAY;
}

export function toIso(day: number): string {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Resta años a una fecha; el 29 de febrero pasa a 28 si el año no es bisiesto. */
function minusYears(day: number, years: number): number {
  const date = new Date(day * MS_PER_DAY);
  const month = date.getUTCMonth();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  if (date.getUTCMonth() !== month) date.setUTCDate(0);
  return date.getTime() / MS_PER_DAY;
}

/** `commonStart`: el inicio más tardío entre las series completas. */
export function resolveWindow(request: PeriodRequest, commonStart: number): Window {
  const to = toDay(request.to || request.today);
  switch (request.period) {
    case "historico_completo":
      return { from: null, to };
    case "inicio_comun":
      return { from: commonStart, to };
    case "ytd":
      return { from: toDay(`${toIso(to).slice(0, 4)}-01-01`), to };
    case "1a":
      return { from: minusYears(to, 1), to };
    case "3a":
      return { from: minusYears(to, 3), to };
    case "5a":
      return { from: minusYears(to, 5), to };
    case "custom":
      return { from: request.from ? toDay(request.from) : commonStart, to };
  }
}

/** Posiciones que se dibujan: una de cada `n` y siempre la última. */
export function sampledIndexes(first: number, last: number): number[] {
  const step = Math.max(1, Math.ceil((last - first + 1) / MAX_POINTS));
  const indexes: number[] = [];
  for (let i = first; i <= last; i += step) indexes.push(i);
  if (indexes[indexes.length - 1] !== last) indexes.push(last);
  return indexes;
}

/** Primera y última posición de la serie dentro del periodo; `null` si hay menos de 2. */
export function windowBounds(days: ArrayLike<number>, window: Window): [number, number] | null {
  let first = 0;
  let last = days.length - 1;
  if (window.from !== null) while (first <= last && days[first] < window.from) first++;
  while (last >= first && days[last] > window.to) last--;
  return last - first < 1 ? null : [first, last];
}

/**
 * Recorta la serie al periodo y calcula su riesgo y su rentabilidad sobre la primera
 * observación: CAGR si abarca un año o más; si no, la simple del periodo.
 * `null` si quedan menos de 2 observaciones.
 */
export function measure({ days, values }: Series, window: Window): ComparedSeries | null {
  const bounds = windowBounds(days, window);
  if (!bounds) return null;
  const [first, last] = bounds;

  const base = values[first];
  const growth = values[last] / base;
  const years = (days[last] - days[first]) / DAYS_PER_YEAR;
  const annualized = years >= 1;
  return {
    points: sampledIndexes(first, last).map((i) => ({
      date: toIso(days[i]),
      value: (values[i] / base - 1) * 100,
    })),
    return_pct: (annualized ? growth ** (1 / years) : growth) - 1,
    total_return: growth - 1,
    annualized,
    period_from: toIso(days[first]),
    period_to: toIso(days[last]),
    metrics: riskMetrics(values, first, last),
    years: yearlyReturns({ days, values }, first, last),
  };
}
