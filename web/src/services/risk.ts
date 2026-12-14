/** Métricas de riesgo de una serie dentro del periodo, con todos sus datos diarios. */
import type { RiskMetrics } from "../types";

/** Para anualizar, como en el backend. */
const TRADING_DAYS_PER_YEAR = 252;

/**
 * Sobre los retornos simples entre observaciones consecutivas de `first` a `last`
 * (ambas incluidas). Los ratios usan la media aritmética anualizada y un tipo libre
 * de riesgo del 0 %. `null` = no se puede calcular (pocos datos o sin variación).
 */
export function riskMetrics(values: ArrayLike<number>, first: number, last: number): RiskMetrics {
  const count = last - first;
  let sum = 0;
  let downside = 0;
  let peak = values[first];
  let maxDrawdown = 0;
  for (let i = first + 1; i <= last; i++) {
    const change = values[i] / values[i - 1] - 1;
    sum += change;
    if (change < 0) downside += change * change;
    peak = Math.max(peak, values[i]);
    maxDrawdown = Math.min(maxDrawdown, values[i] / peak - 1);
  }
  const mean = sum / count;
  let squares = 0;
  for (let i = first + 1; i <= last; i++) {
    squares += (values[i] / values[i - 1] - 1 - mean) ** 2;
  }

  const annualReturn = mean * TRADING_DAYS_PER_YEAR;
  const volatility =
    count > 1 ? Math.sqrt((squares / (count - 1)) * TRADING_DAYS_PER_YEAR) : null;
  // Desviación a la baja: los días sin pérdida cuentan como 0.
  const downsideDeviation = Math.sqrt((downside / count) * TRADING_DAYS_PER_YEAR);
  return {
    volatility,
    max_drawdown: maxDrawdown,
    sharpe: volatility ? annualReturn / volatility : null,
    sortino: volatility && downsideDeviation ? annualReturn / downsideDeviation : null,
  };
}
