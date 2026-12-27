/**
 * Enlace a una comparación. Va detrás de `#`: así no se envía a ningún servidor.
 *
 *   #fondos=ISIN.ISIN&periodo=5a
 *   #cartera=Nombre_ISIN-60_ISIN-40&cartera=…&rebalanceo=anual&periodo=custom&desde=…&hasta=…
 *   …&aportes=i10000_p300-m-1_s2_x2020-03-20-5000        (un plan para todas)
 *   …&aportes=…&aportes=…                               (uno por cartera, en su orden)
 *
 * Plan de aportaciones, en piezas separadas por `_`:
 *   i<importe>                     inicial
 *   p<importe>-<cada>-<día>[-<mes>]  periódica: <cada> es s, m, t o a (semanal, mensual, trimestral,
 *                                  anual) o <n>d, <n>s, <n>m (cada n días, semanas o meses); <mes>,
 *                                  solo en trimestral (1-3) y anual (1-12) con un mes elegido
 *   d<fecha> h<fecha> s<%>         desde, hasta y subida anual de la periódica
 *   f<ISIN>-<importe>              importe por fondo de la periódica (en vez de según los pesos)
 *   x<fecha>-<importe>[-<ISIN>]    puntual
 */
import {
  DEFAULT_EVERY,
  monthCycle,
  type ContributionFrequency,
  type ContributionPlan,
  type IntervalUnit,
  type OneOffContribution,
  type PeriodicContribution,
} from "../services/contributions";
import type { PortfolioInput } from "../services/portfolio";
import { toDay, toIso } from "../services/periods";
import type { Period, RebalanceFrequency } from "../types";

export const MAX_FUNDS = 10;
export const MAX_PORTFOLIOS = 5;

/**
 * Periodo elegido. `from` solo se usa con fechas a mano (`custom`). `to`, con otro
 * periodo, adelanta el final para que todas las series acaben a la vez. "" = sin fijar.
 */
export interface PeriodChoice {
  period: Period;
  from: string;
  to: string;
}

export const DEFAULT_PERIOD: PeriodChoice = { period: "inicio_comun", from: "", to: "" };

/** Aportaciones de la comparación: un plan para todas o uno por serie, en su orden. */
export interface SharedContributions {
  perItem: boolean;
  plans: ContributionPlan[];
}

export type SharedView =
  | { tab: "funds"; isins: string[]; period: PeriodChoice; contributions?: SharedContributions }
  | {
      tab: "portfolios";
      portfolios: PortfolioInput[];
      rebalance: RebalanceFrequency;
      period: PeriodChoice;
      contributions?: SharedContributions;
    };

const PERIODS: Period[] = ["historico_completo", "inicio_comun", "ytd", "1a", "3a", "5a", "custom"];
const REBALANCES: RebalanceFrequency[] = ["anual", "buy_and_hold", "trimestral", "mensual", "diario"];
const ISIN = "[A-Z]{2}[A-Z0-9]{9}\\d";
const FUND = new RegExp(`^${ISIN}$`);
const PORTFOLIO = new RegExp(`^(.*?)((?:_${ISIN}-\\d+(?:\\.\\d+)?)+)$`, "s");

const FREQUENCIES: Record<string, ContributionFrequency> = {
  s: "semanal",
  m: "mensual",
  t: "trimestral",
  a: "anual",
};
const UNITS: Record<string, IntervalUnit> = { d: "dias", s: "semanas", m: "meses" };
const AMOUNT = "\\d+(?:\\.\\d+)?";
const DATE = "\\d{4}-\\d{2}-\\d{2}";

const amount = (value: number) => String(Number(value.toFixed(2)));

function frequencyCode({ frequency, every, unit }: PeriodicContribution): string {
  if (frequency !== "cada") {
    return Object.keys(FREQUENCIES).find((key) => FREQUENCIES[key] === frequency)!;
  }
  return `${every}${Object.keys(UNITS).find((key) => UNITS[key] === unit)}`;
}

export function writePlan({ initial, periodic, oneOffs }: ContributionPlan): string {
  const parts: string[] = [];
  if (initial > 0) parts.push(`i${amount(initial)}`);
  if (periodic) {
    const month = monthCycle(periodic) && periodic.month > 0 ? `-${periodic.month}` : "";
    parts.push(`p${amount(periodic.amount)}-${frequencyCode(periodic)}-${periodic.day}${month}`);
    if (periodic.from) parts.push(`d${periodic.from}`);
    if (periodic.to) parts.push(`h${periodic.to}`);
    if (periodic.increase) parts.push(`s${amount(periodic.increase)}`);
    for (const { isin, amount: part } of periodic.byFund ?? []) parts.push(`f${isin}-${amount(part)}`);
  }
  for (const { date, amount: value, isin } of oneOffs) {
    parts.push(`x${date}-${amount(value)}${isin ? `-${isin}` : ""}`);
  }
  return parts.join("_") || "0";
}

/** Lo que no se entienda se ignora. */
export function readPlan(text: string): ContributionPlan {
  const plan: ContributionPlan = { initial: 0, periodic: null, oneOffs: [] };
  const extras: string[] = [];
  for (const part of text.split("_")) {
    let match: RegExpExecArray | null;
    if ((match = new RegExp(`^i(${AMOUNT})$`).exec(part))) {
      plan.initial = Number(match[1]);
    } else if ((match = new RegExp(`^p(${AMOUNT})-([smta]|\\d{1,3}[dsm])-(\\d{1,2})(?:-(\\d{1,2}))?$`).exec(part))) {
      const code = match[2];
      const custom = /^(\d+)([dsm])$/.exec(code);
      plan.periodic = {
        amount: Number(match[1]),
        frequency: custom ? "cada" : FREQUENCIES[code],
        every: custom ? Math.max(1, Number(custom[1])) : DEFAULT_EVERY.every,
        unit: custom ? UNITS[custom[2]] : DEFAULT_EVERY.unit,
        day: Math.min(31, Math.max(1, Number(match[3]))),
        month: 0,
        from: "",
        to: "",
        increase: 0,
        byFund: null,
      };
      const cycle = monthCycle(plan.periodic);
      const month = Number(match[4] ?? 0);
      if (cycle && month >= 1 && month <= cycle) plan.periodic.month = month;
    } else if ((match = new RegExp(`^x(${DATE})-(${AMOUNT})(?:-(${ISIN}))?$`).exec(part))) {
      const date = readDate(match[1]);
      const oneOff: OneOffContribution = { date, amount: Number(match[2]), isin: match[3] ?? null };
      if (date) plan.oneOffs.push(oneOff);
    } else {
      extras.push(part);
    }
  }
  const periodic = plan.periodic;
  if (periodic) {
    for (const part of extras) {
      let match: RegExpExecArray | null;
      if ((match = new RegExp(`^([dh])(${DATE})$`).exec(part))) {
        periodic[match[1] === "d" ? "from" : "to"] = readDate(match[2]);
      } else if ((match = new RegExp(`^s(${AMOUNT})$`).exec(part))) {
        periodic.increase = Number(match[1]);
      } else if ((match = new RegExp(`^f(${ISIN})-(${AMOUNT})$`).exec(part))) {
        (periodic.byFund ??= []).push({ isin: match[1], amount: Number(match[2]) });
      }
    }
    if (periodic.byFund) {
      periodic.amount = Number(
        periodic.byFund.reduce((sum, { amount: part }) => sum + part, 0).toFixed(2),
      );
    }
  }
  return plan;
}

function writeContributions(params: URLSearchParams, contributions?: SharedContributions) {
  if (!contributions) return;
  const plans = contributions.perItem ? contributions.plans : contributions.plans.slice(0, 1);
  for (const plan of plans) params.append("aportes", writePlan(plan));
}

/** `items`: cuántas series hay. Con un plan por serie, tiene que haber uno para cada una. */
function readContributions(params: URLSearchParams, items: number): SharedContributions | null {
  const plans = params.getAll("aportes").map(readPlan);
  if (plans.length === 0) return null;
  return plans.length > 1 && plans.length === items
    ? { perItem: true, plans }
    : { perItem: false, plans: [plans[0]] };
}

function writePeriod(params: URLSearchParams, { period, from, to }: PeriodChoice) {
  params.set("periodo", period);
  if (period === "custom" && from) params.set("desde", from);
  if (to) params.set("hasta", to);
}

function readDate(text: string | null): string {
  try {
    return text && toIso(toDay(text)) === text ? text : "";
  } catch {
    return "";
  }
}

function readPeriod(params: URLSearchParams): PeriodChoice {
  const period = PERIODS.find((p) => p === params.get("periodo")) ?? DEFAULT_PERIOD.period;
  return {
    period,
    from: period === "custom" ? readDate(params.get("desde")) : "",
    to: readDate(params.get("hasta")),
  };
}

export function writeLink(view: SharedView): string {
  const params = new URLSearchParams();
  if (view.tab === "funds") {
    params.set("fondos", view.isins.join("."));
  } else {
    for (const { name, holdings } of view.portfolios) {
      const funds = holdings.map((h) => `_${h.isin}-${Number(h.weight.toFixed(4))}`);
      params.append("cartera", name + funds.join(""));
    }
    params.set("rebalanceo", view.rebalance);
  }
  writePeriod(params, view.period);
  writeContributions(params, view.contributions);
  return `#${params}`;
}

/** `null` si no es un enlace a una comparación. Lo que no se entienda se ignora. */
export function readLink(hash: string): SharedView | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const period = readPeriod(params);

  const portfolios = params.getAll("cartera").flatMap((text): PortfolioInput[] => {
    const match = PORTFOLIO.exec(text);
    if (!match) return [];
    const holdings = match[2]
      .slice(1)
      .split("_")
      .map((holding) => ({ isin: holding.slice(0, 12), weight: Number(holding.slice(13)) }));
    return [{ name: match[1], holdings }];
  });
  if (portfolios.length > 0) {
    const kept = portfolios.slice(0, MAX_PORTFOLIOS);
    const contributions = readContributions(params, kept.length);
    return {
      tab: "portfolios",
      portfolios: kept,
      rebalance: REBALANCES.find((r) => r === params.get("rebalanceo")) ?? "anual",
      period,
      ...(contributions && { contributions }),
    };
  }

  const isins = (params.get("fondos") ?? "").split(".").filter((isin) => FUND.test(isin));
  if (isins.length === 0) return null;
  const contributions = readContributions(params, 0);
  return {
    tab: "funds",
    isins: [...new Set(isins)].slice(0, MAX_FUNDS),
    period,
    ...(contributions && { contributions }),
  };
}
