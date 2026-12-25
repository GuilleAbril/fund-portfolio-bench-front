import type { Comparability } from "../types";
import { formatDate } from "../utils/format";
import type { PeriodChoice } from "../utils/link";

interface Props {
  result: Comparability;
  period: PeriodChoice;
  onPeriod: (period: PeriodChoice) => void;
}

/** Avisa si las series no acaban a la vez y ofrece compararlas hasta una fecha común. */
export function EndNotice({ result, period, onPeriod }: Props) {
  const { early_ends, common_end } = result;
  const isCustom = period.period === "custom";

  if (early_ends.length === 0) {
    if (isCustom || !period.to) return null;
    return (
      <div className="banner notice">
        <span>Comparación hasta el {formatDate(period.to)}, para que todas acaben a la vez.</span>
        <button
          type="button"
          className="period-btn"
          onClick={() => onPeriod({ ...period, to: "" })}
        >
          Usar todos los datos
        </button>
      </div>
    );
  }

  // Con fechas a mano, "desde" no se mueve: cortar antes dejaría la comparación vacía.
  const canCut = common_end !== null && !(isCustom && common_end <= period.from);
  return (
    <div className="banner warn notice" role="status">
      <div>
        No todas acaban a la vez, así que sus resultados no son del todo comparables:
        <ul>
          {early_ends.map(({ name, date, causes, excluded }, index) => (
            <li key={index}>
              <strong>{name}</strong>{" "}
              {excluded
                ? `no sale: sus datos acaban el ${formatDate(date)}, antes de este periodo`
                : `acaba el ${formatDate(date)}`}
              {causes.length > 0 && ` (por ${causes.join(", ")})`}.
            </li>
          ))}
        </ul>
      </div>
      {canCut && (
        <button
          type="button"
          className="period-btn"
          onClick={() => onPeriod({ ...period, to: common_end })}
        >
          Comparar todas hasta el {formatDate(common_end)}
        </button>
      )}
    </div>
  );
}
