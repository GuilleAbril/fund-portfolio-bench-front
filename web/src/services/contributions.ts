/**
 * Aportaciones: cómo habría evolucionado el dinero metido en una cartera (o un fondo) con un
 * plan de aportaciones, en euros.
 *
 * - El dinero empieza a entrar el primer día del periodo con datos de todos los fondos de la
 *   cartera: antes no hay nada invertido. Se reparte con los pesos de la cartera.
 * - Cada aportación compra participaciones al valor de ese día. Si cae en un día sin datos, se hace
 *   el siguiente que tenga; si no hay ninguno antes del final, no cuenta.
 * - El rebalanceo es el de la cartera: el día que cambia el mes, trimestre o año, después de su
 *   rendimiento, se vuelve a los pesos. Las aportaciones de ese día van después.
 * - Sin comisiones ni impuestos.
 * - Para comparar, `lump`: lo mismo aportado, todo el primer día del periodo y según los pesos.
 */
import type { RebalanceFrequency } from "../types";
import type { FundData } from "./comparison";
import {
  resolveWindow,
  sampledIndexes,
  toDay,
  toIso,
  windowBounds,
  type PeriodRequest,
  type Series,
  type Window,
} from "./periods";
import { alignDates, holdingWeights, rebalancePeriod, type PortfolioInput } from "./portfolio";

const DAYS_PER_YEAR = 365.25;

/** `cada`: cada `every` días, semanas o meses. */
export type ContributionFrequency = "semanal" | "mensual" | "trimestral" | "anual" | "cada";

export type IntervalUnit = "dias" | "semanas" | "meses";

/** Lo que sale en «Cada…» mientras no se elija otra cosa. */
export const DEFAULT_EVERY = { every: 15, unit: "dias" } as const;

/** Importe que va a un fondo concreto. */
export interface FundAmount {
  isin: string;
  amount: number;
}

export interface PeriodicContribution {
  /** Importe de cada aportación. Con `byFund`, la suma de sus importes. */
  amount: number;
  frequency: ContributionFrequency;
  /** Con `cada`: cuántos días, semanas o meses. */
  every: number;
  unit: IntervalUnit;
  /** Día del mes (1-31), cuando va por meses. En un mes más corto, su último día. */
  day: number;
  /**
   * Mes en el que va, en trimestral (1-3: 1.º, 2.º o 3.º de cada trimestre) y anual (1-12).
   * 0 = el del primero que toque desde el inicio.
   */
  month: number;
  /** YYYY-MM-DD; "" = desde el inicio del periodo. */
  from: string;
  /** YYYY-MM-DD; "" = hasta el final del periodo. */
  to: string;
  /** Subida del importe cada año, en % (3 = un 3 % más cada año). */
  increase: number;
  /** Importe por fondo en vez de repartir según los pesos. `null` = según los pesos. */
  byFund: FundAmount[] | null;
}

export interface OneOffContribution {
  /** YYYY-MM-DD. */
  date: string;
  amount: number;
  /** A un solo fondo de la cartera; `null` = según los pesos. */
  isin: string | null;
}

export interface ContributionPlan {
  /** El primer día del periodo. */
  initial: number;
  periodic: PeriodicContribution | null;
  oneOffs: OneOffContribution[];
}

export const EMPTY_PLAN: ContributionPlan = { initial: 0, periodic: null, oneOffs: [] };

/** Aportación ya puesta en fecha. */
export interface ScheduledContribution {
  day: number;
  amount: number;
  /** Importe por fondo; `null` = según los pesos. */
  split: FundAmount[] | null;
}

/** Hay algo que aportar. */
export function hasContributions(plan: ContributionPlan): boolean {
  const periodic = plan.periodic;
  return (
    plan.initial > 0 ||
    (periodic !== null && periodicAmount(periodic) > 0) ||
    plan.oneOffs.some(({ amount }) => amount > 0)
  );
}

function periodicAmount({ amount, byFund }: PeriodicContribution): number {
  return byFund ? byFund.reduce((sum, { amount: a }) => sum + Math.max(0, a), 0) : amount;
}

/** Cada cuánto va una periódica: en meses (el día `day` de cada mes que toque) o en días. */
export function interval({ frequency, every, unit }: PeriodicContribution): {
  months?: number;
  days?: number;
} {
  const n = Math.max(1, Math.round(every) || 1);
  switch (frequency) {
    case "semanal":
      return { days: 7 };
    case "mensual":
      return { months: 1 };
    case "trimestral":
      return { months: 3 };
    case "anual":
      return { months: 12 };
    case "cada":
      return unit === "meses" ? { months: n } : { days: unit === "semanas" ? 7 * n : n };
  }
}

/** Cuántos meses tiene el ciclo en el que se elige mes: 3 en trimestral, 12 en anual. */
export function monthCycle({ frequency }: PeriodicContribution): number | null {
  return frequency === "trimestral" ? 3 : frequency === "anual" ? 12 : null;
}

/**
 * Día `day` del mes `month` (meses desde el año 0), en días desde 1970. Si el mes tiene menos
 * días, el último.
 */
function dayOfMonth(month: number, day: number): number {
  const year = Math.floor(month / 12);
  const last = new Date(Date.UTC(year, (month % 12) + 1, 0)).getUTCDate();
  return Date.UTC(year, month % 12, Math.min(day, last)) / 86_400_000;
}

/** Fechas e importes de las aportaciones entre `start` y `end` (incluidos). */
export function schedule(plan: ContributionPlan, start: number, end: number): ScheduledContribution[] {
  const result: ScheduledContribution[] = [];
  if (plan.initial > 0) result.push({ day: start, amount: plan.initial, split: null });

  const periodic = plan.periodic;
  if (periodic && periodicAmount(periodic) > 0) {
    const from = Math.max(start, periodic.from ? toDay(periodic.from) : start);
    const to = Math.min(end, periodic.to ? toDay(periodic.to) : end);
    const { months, days } = interval(periodic);
    // Fecha de la aportación `k` y años enteros desde la primera (para la subida).
    let at: (k: number) => [number, number];
    if (months) {
      const day = Math.min(31, Math.max(1, Math.round(periodic.day) || 1));
      const date = new Date(from * 86_400_000);
      let month = date.getUTCFullYear() * 12 + date.getUTCMonth();
      // Con un mes elegido, el primero de ese mes del ciclo desde el inicio; si no, el del inicio.
      const cycle = monthCycle(periodic);
      const chosen = Math.round(periodic.month) || 0;
      if (cycle && chosen >= 1 && chosen <= cycle) {
        month += (((chosen - 1 - month) % cycle) + cycle) % cycle;
        if (dayOfMonth(month, day) < from) month += cycle;
      } else if (dayOfMonth(month, day) < from) {
        month++;
      }
      at = (k) => [dayOfMonth(month + k * months, day), Math.floor((k * months) / 12)];
    } else {
      // Por días: la primera, el primer día; luego cada tantos días.
      at = (k) => [from + k * days!, Math.floor((k * days!) / DAYS_PER_YEAR + 1e-9)];
    }
    for (let k = 0; ; k++) {
      const [when, years] = at(k);
      if (when > to) break;
      const factor = (1 + periodic.increase / 100) ** years;
      const split = periodic.byFund
        ? periodic.byFund
            .filter(({ amount }) => amount > 0)
            .map(({ isin, amount }) => ({ isin, amount: amount * factor }))
        : null;
      result.push({ day: when, amount: periodicAmount(periodic) * factor, split });
    }
  }

  for (const { date, amount, isin } of plan.oneOffs) {
    if (!(amount > 0)) continue;
    let day: number;
    try {
      day = toDay(date);
    } catch {
      continue;
    }
    if (day < start || day > end) continue;
    result.push({ day, amount, split: isin ? [{ isin, amount }] : null });
  }
  return result.sort((a, b) => a.day - b.day);
}

/**
 * TIR anual (rentabilidad que tiene en cuenta cuándo entra cada euro): la tasa con la que lo
 * aportado, capitalizado hasta `endDay`, da `finalValue`. `null` si no se puede calcular.
 */
export function irr(flows: { day: number; amount: number }[], endDay: number, finalValue: number): number | null {
  if (flows.length === 0 || !(finalValue > 0)) return null;
  // Lo aportado capitalizado al final menos el valor final: decrece con la tasa, una sola raíz.
  const excess = (rate: number) =>
    flows.reduce(
      (sum, { day, amount }) => sum + amount * (1 + rate) ** ((endDay - day) / DAYS_PER_YEAR),
      0,
    ) - finalValue;
  let low = -0.9999;
  let high = 1;
  while (excess(high) < 0 && high < 1e6) high *= 2;
  if (excess(low) > 0 || excess(high) < 0) return null;
  for (let i = 0; i < 200 && high - low > 1e-12; i++) {
    const mid = (low + high) / 2;
    if (excess(mid) > 0) high = mid;
    else low = mid;
  }
  return (low + high) / 2;
}

export interface WealthPoint {
  date: string;
  /** Valor de la cartera, en euros. */
  value: number;
  /** Dinero aportado hasta ese día. */
  invested: number;
}

export interface WealthSeries {
  name: string;
  points: WealthPoint[];
  period_from: string;
  period_to: string;
  invested: number;
  value: number;
  /** Ganancia sobre lo aportado, en fracción. `null` si no se ha aportado nada. */
  gain_pct: number | null;
  /** TIR anual; solo si desde la primera aportación hasta el final hay un año o más. */
  irr: number | null;
  /** Aportaciones hechas. */
  count: number;
  /** Aportaciones del plan que caen después del último dato y no cuentan. */
  skipped: number;
  /** Lo mismo aportado, todo el primer día del periodo y según los pesos. `null` sin aportado. */
  lump: LumpSum | null;
}

/** Todo lo aportado, metido de una vez el primer día. */
export interface LumpSum {
  points: { date: string; value: number }[];
  value: number;
  gain_pct: number | null;
  irr: number | null;
}

/**
 * Simula el plan en la cartera dentro de `window`. `null` si la cartera no tiene datos en el
 * periodo.
 */
export function simulateWealth(
  portfolio: PortfolioInput,
  data: ReadonlyMap<string, Series>,
  frequency: RebalanceFrequency,
  plan: ContributionPlan,
  window: Window,
): Omit<WealthSeries, "name" | "lump"> | null {
  const weights = holdingWeights(portfolio, data);
  if (weights.size === 0) return null;
  const isins = [...weights.keys()];
  const series = isins.map((isin) => data.get(isin)!);
  const { days, positions } = alignDates(series);
  const bounds = windowBounds(days, window);
  if (!bounds) return null;
  const [first, last] = bounds;

  const total = [...weights.values()].reduce((sum, weight) => sum + weight, 0);
  const target = [...weights.values()].map((weight) => weight / total);
  const price = (k: number, t: number) => series[k].values[positions[k][t]];

  // Aportaciones del plan en el periodo pedido; luego se mueven al siguiente día con datos.
  const planned = schedule(plan, days[first], window.to);
  const units = new Float64Array(isins.length);
  const value = new Float64Array(last + 1);
  const investedAt = new Float64Array(last + 1);
  const flows: { day: number; amount: number }[] = [];
  let invested = 0;
  let next = 0;
  let period = rebalancePeriod(days[first], frequency);

  for (let t = first; t <= last; t++) {
    if (t > first) {
      const current = rebalancePeriod(days[t], frequency);
      if (current !== period) {
        const worth = isins.reduce((sum, _, k) => sum + units[k] * price(k, t), 0);
        target.forEach((weight, k) => (units[k] = (worth * weight) / price(k, t)));
      }
      period = current;
    }
    while (next < planned.length && planned[next].day <= days[t]) {
      const { amount, split } = planned[next++];
      // Un fondo que ya no está en la cartera: según los pesos.
      const known = split?.filter(({ isin }) => weights.has(isin));
      if (known && known.length > 0) {
        for (const { isin, amount: part } of known) {
          const k = isins.indexOf(isin);
          units[k] += part / price(k, t);
        }
      } else {
        target.forEach((weight, k) => (units[k] += (amount * weight) / price(k, t)));
      }
      invested += amount;
      flows.push({ day: days[t], amount });
    }
    value[t] = isins.reduce((sum, _, k) => sum + units[k] * price(k, t), 0);
    investedAt[t] = invested;
  }

  const final = value[last];
  const years = flows.length ? (days[last] - flows[0].day) / DAYS_PER_YEAR : 0;
  return {
    points: sampledIndexes(first, last).map((t) => ({
      date: toIso(days[t]),
      value: value[t],
      invested: investedAt[t],
    })),
    period_from: toIso(days[first]),
    period_to: toIso(days[last]),
    invested,
    value: final,
    gain_pct: invested > 0 ? final / invested - 1 : null,
    irr: years >= 1 ? irr(flows, days[last], final) : null,
    count: flows.length,
    skipped: planned.length - next,
  };
}

/** `invested` euros metidos el primer día de `window`. */
export function lumpSum(
  portfolio: PortfolioInput,
  data: ReadonlyMap<string, Series>,
  frequency: RebalanceFrequency,
  invested: number,
  window: Window,
): LumpSum | null {
  if (!(invested > 0)) return null;
  const result = simulateWealth(portfolio, data, frequency, { ...EMPTY_PLAN, initial: invested }, window);
  if (!result) return null;
  const { points, value, gain_pct, irr: rate } = result;
  return { points: points.map(({ date, value: v }) => ({ date, value: v })), value, gain_pct, irr: rate };
}

export interface WealthComparison {
  resolved_from: string | null;
  resolved_to: string;
  series: WealthSeries[];
}

/**
 * Cada cartera con su plan (`plans[i]` para `portfolios[i]`), en el mismo periodo que la
 * comparación de rentabilidad.
 */
export function buildWealthComparison(
  portfolios: PortfolioInput[],
  data: ReadonlyMap<string, FundData>,
  rebalance: RebalanceFrequency,
  request: PeriodRequest,
  plans: ContributionPlan[],
): WealthComparison {
  const spans = portfolios.flatMap((portfolio) => {
    const weights = holdingWeights(portfolio, data);
    if (weights.size === 0) return [];
    const { days } = alignDates([...weights.keys()].map((isin) => data.get(isin)!));
    return days.length > 1 ? [[days[0], days[days.length - 1]]] : [];
  });
  const window = resolveWindow(request, spans.length ? Math.max(...spans.map(([start]) => start)) : 0);
  // Lo que cae después del último dato de todas no se puede simular en ninguna: no se cuenta como
  // perdido. Sí lo es en una serie que acaba antes que otra.
  const latest = spans.length ? Math.max(...spans.map(([, end]) => end)) : window.to;
  const simulated = { ...window, to: Math.min(window.to, latest) };
  return {
    resolved_from: window.from === null ? null : toIso(window.from),
    resolved_to: toIso(window.to),
    series: portfolios.flatMap((portfolio, i) => {
      const result = simulateWealth(portfolio, data, rebalance, plans[i] ?? EMPTY_PLAN, simulated);
      if (!result) return [];
      return [{ name: portfolio.name, ...result, lump: lumpSum(portfolio, data, rebalance, result.invested, simulated) }];
    }),
  };
}
