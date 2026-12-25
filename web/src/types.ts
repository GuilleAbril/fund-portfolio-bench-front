/** Tipos compartidos por los cálculos, los datos y la interfaz. */

export interface Fund {
  isin: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
}

export type Period =
  | "historico_completo"
  | "inicio_comun"
  | "ytd"
  | "1a"
  | "3a"
  | "5a"
  | "custom";

export type RebalanceFrequency =
  | "mensual"
  | "trimestral"
  | "anual"
  | "buy_and_hold"
  | "diario";

export interface SeriesPoint {
  date: string;
  value: number;
}

/** Riesgo en el periodo, en fracción (0,1 = 10 %). `null` = no se puede calcular. */
export interface RiskMetrics {
  volatility: number | null;
  max_drawdown: number;
  sharpe: number | null;
  sortino: number | null;
}

/** Rentabilidad de un año natural, en fracción. */
export interface YearReturn {
  year: number;
  value: number;
  /** El periodo o los datos no abarcan el año entero. */
  partial: boolean;
}

export interface ComparedSeries {
  points: SeriesPoint[];
  /** CAGR si `annualized`; si no, igual que `total_return`. */
  return_pct: number;
  /** Rentabilidad acumulada en el periodo. */
  total_return: number;
  annualized: boolean;
  period_from: string;
  period_to: string;
  metrics: RiskMetrics;
  /** De más antiguo a más reciente. */
  years: YearReturn[];
}

/** Serie cuyos datos se acaban bastante antes que los de las demás. */
export interface EarlyEnd {
  name: string;
  /** Último dato. */
  date: string;
  /** En una cartera, los fondos que la cortan. */
  causes: string[];
  /** Se acaba antes de que empiece el periodo: no sale en la comparación. */
  excluded: boolean;
}

/** Común a la comparación de fondos y a la de carteras. */
export interface Comparability {
  early_ends: EarlyEnd[];
  /** Hasta qué fecha comparar para que todas acaben a la vez. `null` = no hace falta o no se puede. */
  common_end: string | null;
  /** Matriz en el orden de `series`. `null` = pocos datos en común. */
  correlations: (number | null)[][];
}

export interface FundSeries extends ComparedSeries {
  isin: string;
  name: string;
}

export interface ComparisonResponse extends Comparability {
  period: Period;
  resolved_from: string | null;
  resolved_to: string | null;
  series: FundSeries[];
}

/** Correlación entre los fondos de una cartera. */
export interface HoldingsCorrelation {
  /** `weight`: en fracción de la cartera. */
  funds: { name: string; weight: number }[];
  /** En el orden de `funds`. */
  correlations: (number | null)[][];
}

export interface PortfolioSeries extends ComparedSeries {
  name: string;
  holdings: HoldingsCorrelation;
}

export interface PortfolioComparisonResponse extends Comparability {
  period: Period;
  resolved_from: string | null;
  resolved_to: string | null;
  rebalance: RebalanceFrequency;
  series: PortfolioSeries[];
}

/** Serie normalizada que consume el componente de gráfico. */
export interface ChartSeries {
  /** Identificador estable (ISIN o nombre de cartera) para recordar si está oculta. */
  id?: string;
  label: string;
  points: SeriesPoint[];
  totalReturn: number;
  /** Rentabilidad anualizada; `null` si el periodo no llega a un año. */
  cagr: number | null;
  metrics: RiskMetrics;
  years: YearReturn[];
}

/** Importación de carteras desde .xlsx / .csv o celdas pegadas. */
export interface ImportedHolding {
  /** null: fondo no encontrado, ambiguo, repetido o vacío. */
  fund: Fund | null;
  /** Peso en %; null: vacío o no válido. */
  weight: number | null;
  issue: string | null;
}

export interface ImportedPortfolio {
  name: string;
  /** Vacía => la cartera queda sin rellenar. */
  holdings: ImportedHolding[];
}

export interface ImportIssue {
  /** null => problema general del archivo. */
  portfolio: string | null;
  message: string;
}

export interface PortfolioImportResponse {
  /** Siempre 5 carteras, por posición. */
  portfolios: ImportedPortfolio[];
  issues: ImportIssue[];
}
