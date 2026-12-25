import type { Period } from "../types";
import type { PeriodChoice } from "../utils/link";

interface Props {
  value: PeriodChoice;
  onChange: (value: PeriodChoice) => void;
  resolvedFrom: string | null;
  resolvedTo: string | null;
}

const PERIODS: { value: Period; label: string }[] = [
  { value: "historico_completo", label: "Histórico completo" },
  { value: "inicio_comun", label: "Usar fecha de inicio común" },
  { value: "ytd", label: "YTD" },
  { value: "1a", label: "1A" },
  { value: "3a", label: "3A" },
  { value: "5a", label: "5A" },
];

/** Botones de periodo + rango de fechas personalizado. */
export function PeriodSelector({ value, onChange, resolvedFrom, resolvedTo }: Props) {
  const { period } = value;
  const isCustom = period === "custom";
  const from = isCustom ? value.from : (resolvedFrom ?? "");
  const to = isCustom ? value.to : (resolvedTo ?? "");

  return (
    <div className="period">
      <div className="period-label">Periodo de comparación:</div>
      <div className="period-buttons">
        {PERIODS.map((item) => (
          <button
            key={item.value}
            type="button"
            className={`period-btn ${period === item.value ? "active" : ""}`}
            // Un final adelantado se mantiene al cambiar de periodo; unas fechas a mano, no.
            onClick={() =>
              onChange({ period: item.value, from: "", to: isCustom ? "" : value.to })
            }
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="period-dates">
        <label>
          Fecha desde
          <input
            type="date"
            value={from}
            onChange={(event) =>
              onChange({ period: "custom", from: event.target.value, to: to || resolvedTo || "" })
            }
          />
        </label>
        <label>
          Fecha hasta
          <input
            type="date"
            value={to}
            onChange={(event) =>
              onChange({
                period: "custom",
                from: from || resolvedFrom || "",
                to: event.target.value,
              })
            }
          />
        </label>
      </div>
    </div>
  );
}
