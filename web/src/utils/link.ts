/**
 * Enlace a una comparación. Va detrás de `#`: así no se envía a ningún servidor.
 *
 *   #fondos=ISIN.ISIN&periodo=5a
 *   #cartera=Nombre_ISIN-60_ISIN-40&cartera=…&rebalanceo=anual&periodo=custom&desde=…&hasta=…
 */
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

export type SharedView =
  | { tab: "funds"; isins: string[]; period: PeriodChoice }
  | {
      tab: "portfolios";
      portfolios: PortfolioInput[];
      rebalance: RebalanceFrequency;
      period: PeriodChoice;
    };

const PERIODS: Period[] = ["historico_completo", "inicio_comun", "ytd", "1a", "3a", "5a", "custom"];
const REBALANCES: RebalanceFrequency[] = ["anual", "buy_and_hold", "trimestral", "mensual", "diario"];
const ISIN = "[A-Z]{2}[A-Z0-9]{9}\\d";
const FUND = new RegExp(`^${ISIN}$`);
const PORTFOLIO = new RegExp(`^(.*?)((?:_${ISIN}-\\d+(?:\\.\\d+)?)+)$`, "s");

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
    return {
      tab: "portfolios",
      portfolios: portfolios.slice(0, MAX_PORTFOLIOS),
      rebalance: REBALANCES.find((r) => r === params.get("rebalanceo")) ?? "anual",
      period,
    };
  }

  const isins = (params.get("fondos") ?? "").split(".").filter((isin) => FUND.test(isin));
  if (isins.length === 0) return null;
  return { tab: "funds", isins: [...new Set(isins)].slice(0, MAX_FUNDS), period };
}
