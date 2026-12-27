import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { simulateContributions, type PortfolioInput } from "../api/client";
import {
  DEFAULT_EVERY,
  hasContributions,
  interval,
  monthCycle,
  type ContributionFrequency,
  type IntervalUnit,
  type ContributionPlan,
  type PeriodicContribution,
  type WealthSeries,
} from "../services/contributions";
import { parseOneOffs } from "../services/contributionsImport";
import type { RebalanceFrequency } from "../types";
import { SERIES_COLORS } from "../utils/colors";
import { formatDate, formatEuros, formatEurosShort, formatPct } from "../utils/format";
import type { PeriodChoice } from "../utils/link";
import { formatTimeTick, timeTicks } from "../utils/timeAxis";

/** Aportaciones de la pestaña: un plan para todas las series o uno por cada una. */
export interface ContributionsState {
  /** Hay un plan: va en el enlace y se guarda con la cartera, aunque el cuadro esté plegado. */
  enabled: boolean;
  /** Cuadro desplegado. */
  open: boolean;
  /** Un plan por serie (solo en carteras). */
  perItem: boolean;
  common: ContributionPlan;
  /** Por `key` de la serie. Una sin plan propio usa el común. */
  own: Record<string, ContributionPlan>;
}

export const DEFAULT_PLAN: ContributionPlan = {
  initial: 10000,
  periodic: {
    amount: 300,
    frequency: "mensual",
    ...DEFAULT_EVERY,
    day: 1,
    month: 0,
    from: "",
    to: "",
    increase: 0,
    byFund: null,
  },
  oneOffs: [],
};

export const INITIAL_CONTRIBUTIONS: ContributionsState = {
  enabled: false,
  open: false,
  perItem: false,
  common: DEFAULT_PLAN,
  own: {},
};

/** Hay un plan por serie: hace falta que se pueda y que haya más de una. */
export function isPerItem(state: ContributionsState, keys: string[], allowPerItem: boolean): boolean {
  return allowPerItem && state.perItem && keys.length > 1;
}

/** Plan de cada serie, en su orden. */
export function plansFor(
  state: ContributionsState,
  keys: string[],
  allowPerItem: boolean,
): ContributionPlan[] {
  const perItem = isPerItem(state, keys, allowPerItem);
  return keys.map((key) => (perItem ? (state.own[key] ?? state.common) : state.common));
}

/** Fondo de una serie: una cartera tiene varios; un fondo, solo él. */
export interface ItemFund {
  isin: string;
  name: string;
  /** Peso en %. */
  weight: number;
}

export interface ContributionItem {
  key: string;
  name: string;
  funds: ItemFund[];
}

const FREQUENCIES: { value: ContributionFrequency | null; label: string }[] = [
  { value: null, label: "Ninguna" },
  { value: "semanal", label: "Semanal" },
  { value: "mensual", label: "Mensual" },
  { value: "trimestral", label: "Trimestral" },
  { value: "anual", label: "Anual" },
  { value: "cada", label: "Cada…" },
];

const UNITS: { value: IntervalUnit; one: string; many: string }[] = [
  { value: "dias", one: "día", many: "días" },
  { value: "semanas", one: "semana", many: "semanas" },
  { value: "meses", one: "mes", many: "meses" },
];

const MONTH_NAMES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

/** Días de cada mes; febrero, los de un año normal. */
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Meses de cada trimestre: 1.º, 2.º y 3.º. */
const QUARTER_MONTHS = [
  "enero, abril, julio u octubre",
  "febrero, mayo, agosto o noviembre",
  "marzo, junio, septiembre o diciembre",
];

const QUARTER_OPTIONS = ["1.º (ene, abr, jul, oct)", "2.º (feb, may, ago, nov)", "3.º (mar, jun, sep, dic)"];

/** Cuándo va la primera periódica. */
function firstText(periodic: PeriodicContribution): string {
  if (!interval(periodic).months) return "La primera, el primer día del periodo (o el de «Desde»)";
  const cycle = monthCycle(periodic);
  const month = cycle && periodic.month >= 1 && periodic.month <= cycle ? periodic.month : 0;
  // En anual con mes, se sabe cuántos días tiene (febrero, 28 o 29: con más, siempre el último).
  const fixed = cycle === 12 && month > 0;
  const longest = fixed ? MONTH_DAYS[month - 1] : 31;
  const when = !month
    ? `el primer día ${periodic.day}`
    : fixed
      ? periodic.day > longest
        ? `el último día de ${MONTH_NAMES[month - 1]}`
        : `el primer ${periodic.day} de ${MONTH_NAMES[month - 1]}`
      : `el primer ${periodic.day} de ${QUARTER_MONTHS[month - 1]}`;
  const short = periodic.day > 28 && !fixed ? " (en los meses más cortos, su último día)" : "";
  return `La primera, ${when}${short} desde el inicio del periodo (o desde la fecha «Desde»)`;
}

/** «mes», «3 meses», «15 días»… */
function everyText(periodic: PeriodicContribution): string {
  const { months, days } = interval(periodic);
  if (months) return months === 1 ? "mes" : months === 12 ? "año" : `${months} meses`;
  if (periodic.frequency === "cada" && periodic.unit === "semanas") {
    const weeks = days! / 7;
    return weeks === 1 ? "semana" : `${weeks} semanas`;
  }
  return days === 1 ? "día" : days === 7 ? "semana" : `${days} días`;
}

/** Importe en euros; vacío = 0. */
function AmountInput({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
}) {
  return (
    <span className="amount-input">
      <input
        type="number"
        min={0}
        step="any"
        inputMode="decimal"
        aria-label={label}
        value={value === 0 ? "" : value}
        placeholder="0"
        onFocus={(event) => event.target.select()}
        onChange={(event) => {
          const parsed = parseFloat(event.target.value);
          onChange(Number.isFinite(parsed) && parsed > 0 ? parsed : 0);
        }}
      />
      €
    </span>
  );
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

interface EditorProps {
  plan: ContributionPlan;
  onChange: (plan: ContributionPlan) => void;
  /** Fondos a los que se puede mandar una aportación; vacío = solo según los pesos. */
  funds: ItemFund[];
}

function PlanEditor({ plan, onChange, funds }: EditorProps) {
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const { periodic } = plan;

  function setPeriodic(changes: Partial<PeriodicContribution> | null) {
    if (changes === null) return onChange({ ...plan, periodic: null });
    const base = periodic ?? DEFAULT_PLAN.periodic!;
    const next = { ...base, ...changes };
    // El mes elegido es del ciclo de cada frecuencia: al cambiarla, vuelve a «el del inicio».
    if (changes.frequency && changes.frequency !== base.frequency) next.month = 0;
    if (next.byFund) next.amount = sum(next.byFund.map(({ amount }) => amount));
    onChange({ ...plan, periodic: next });
  }

  /** Al pasar a importe por fondo, se parte de lo que daban los pesos. */
  function splitByFund(on: boolean) {
    if (!periodic) return;
    const total = sum(funds.map(({ weight }) => weight)) || 1;
    setPeriodic({
      byFund: on
        ? funds.map(({ isin, weight }) => ({
            isin,
            amount: Number(((periodic.amount * weight) / total).toFixed(2)),
          }))
        : null,
    });
  }

  const fundAmount = (isin: string) =>
    periodic?.byFund?.find((item) => item.isin === isin)?.amount ?? 0;

  function setFundAmount(isin: string, amount: number) {
    setPeriodic({
      byFund: funds.map((fund) => ({
        isin: fund.isin,
        amount: fund.isin === isin ? amount : fundAmount(fund.isin),
      })),
    });
  }

  const setOneOff = (index: number, changes: Partial<ContributionPlan["oneOffs"][number]>) =>
    onChange({
      ...plan,
      oneOffs: plan.oneOffs.map((item, i) => (i === index ? { ...item, ...changes } : item)),
    });

  function addPasted() {
    const result = parseOneOffs(pasted, funds);
    setIssues(result.issues);
    if (result.items.length === 0) {
      if (result.issues.length === 0) setIssues(["No hay ninguna fila con fecha e importe."]);
      return;
    }
    onChange({ ...plan, oneOffs: [...plan.oneOffs, ...result.items] });
    setPasted("");
    setPasting(result.issues.length > 0);
  }

  return (
    <div className="plan-editor">
      <div className="plan-block">
        <span className="period-label">Aportación inicial</span>
        <div className="plan-row">
          <AmountInput
            label="Aportación inicial"
            value={plan.initial}
            onChange={(initial) => onChange({ ...plan, initial })}
          />
          <span className="plan-help">El primer día del periodo.</span>
        </div>
      </div>

      <div className="plan-block">
        <span className="period-label">
          Aportación periódica (
          <abbr title="Dollar-cost averaging: invertir la misma cantidad cada cierto tiempo, sin mirar el precio.">
            DCA
          </abbr>
          )
        </span>
        <div className="period-buttons">
          {FREQUENCIES.map(({ value, label }) => (
            <button
              key={label}
              type="button"
              className={`period-btn ${(periodic?.frequency ?? null) === value ? "active" : ""}`}
              onClick={() => setPeriodic(value === null ? null : { frequency: value })}
            >
              {label}
            </button>
          ))}
        </div>
        {periodic && (
          <>
            <div className="plan-row">
              {!periodic.byFund && (
                <label className="plan-field">
                  Importe
                  <AmountInput
                    label="Importe de cada aportación"
                    value={periodic.amount}
                    onChange={(amount) => setPeriodic({ amount })}
                  />
                </label>
              )}
              {periodic.frequency === "cada" && (
                <label className="plan-field">
                  Cada
                  <span className="amount-input">
                    <input
                      className="plan-small"
                      type="number"
                      min={1}
                      max={999}
                      aria-label="Cada cuántos"
                      value={periodic.every}
                      onChange={(event) => {
                        const every = Math.round(Number(event.target.value));
                        setPeriodic({ every: Math.min(999, Math.max(1, every || 1)) });
                      }}
                    />
                    <select
                      aria-label="Unidad"
                      value={periodic.unit}
                      onChange={(event) => setPeriodic({ unit: event.target.value as IntervalUnit })}
                    >
                      {UNITS.map(({ value, one, many }) => (
                        <option key={value} value={value}>
                          {periodic.every === 1 ? one : many}
                        </option>
                      ))}
                    </select>
                  </span>
                </label>
              )}
              {monthCycle(periodic) && (
                <label className="plan-field">
                  {monthCycle(periodic) === 12 ? "Mes" : "Mes del trimestre"}
                  <select
                    value={periodic.month}
                    onChange={(event) => setPeriodic({ month: Number(event.target.value) })}
                  >
                    <option value={0}>El del inicio</option>
                    {(monthCycle(periodic) === 12 ? MONTH_NAMES : QUARTER_OPTIONS).map((label, i) => (
                      <option key={label} value={i + 1}>
                        {monthCycle(periodic) === 12 ? label[0].toUpperCase() + label.slice(1) : label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {interval(periodic).months && (
                <label className="plan-field">
                  {monthCycle(periodic) ? "Día" : "Día del mes"}
                  <input
                    className="plan-small"
                    type="number"
                    min={1}
                    max={31}
                    title="Del 1 al 31. En un mes más corto, su último día."
                    value={periodic.day}
                    onChange={(event) => {
                      const day = Math.round(Number(event.target.value));
                      setPeriodic({ day: Math.min(31, Math.max(1, day || 1)) });
                    }}
                  />
                </label>
              )}
              <label className="plan-field">
                Desde
                <input
                  type="date"
                  value={periodic.from}
                  onChange={(event) => setPeriodic({ from: event.target.value })}
                />
              </label>
              <label className="plan-field">
                Hasta
                <input
                  type="date"
                  value={periodic.to}
                  onChange={(event) => setPeriodic({ to: event.target.value })}
                />
              </label>
              <label className="plan-field">
                Subida anual
                <span className="amount-input">
                  <input
                    className="plan-small"
                    type="number"
                    min={0}
                    step="any"
                    value={periodic.increase === 0 ? "" : periodic.increase}
                    placeholder="0"
                    onChange={(event) => {
                      const parsed = parseFloat(event.target.value);
                      setPeriodic({ increase: Number.isFinite(parsed) && parsed > 0 ? parsed : 0 });
                    }}
                  />
                  %
                </span>
              </label>
            </div>
            <span className="plan-help">
              {firstText(periodic)}; luego, cada {everyText(periodic)}. Sin fechas, durante todo el periodo. Si cae en un
              día sin datos, se hace el siguiente que tenga.
            </span>

            {funds.length > 1 && (
              <div className="plan-row">
                <span className="plan-help">Reparto:</span>
                <div className="period-buttons">
                  <button
                    type="button"
                    className={`period-btn ${periodic.byFund ? "" : "active"}`}
                    onClick={() => splitByFund(false)}
                  >
                    Según los pesos
                  </button>
                  <button
                    type="button"
                    className={`period-btn ${periodic.byFund ? "active" : ""}`}
                    onClick={() => splitByFund(true)}
                  >
                    Importe por fondo
                  </button>
                </div>
              </div>
            )}
            {periodic.byFund && funds.length > 1 && (
              <div className="plan-funds">
                {funds.map((fund) => (
                  <label key={fund.isin} className="plan-fund">
                    <span className="plan-fund-name">{fund.name}</span>
                    <AmountInput
                      label={`Importe para ${fund.name}`}
                      value={fundAmount(fund.isin)}
                      onChange={(amount) => setFundAmount(fund.isin, amount)}
                    />
                  </label>
                ))}
                <span className="plan-help">
                  Total: {formatEuros(periodic.amount)} cada vez. Con rebalanceo, el reparto dura hasta
                  el siguiente.
                </span>
              </div>
            )}
          </>
        )}
      </div>

      <div className="plan-block">
        <span className="period-label">Aportaciones puntuales</span>
        {plan.oneOffs.map((item, index) => (
          <div key={index} className="plan-row plan-oneoff">
            <input
              type="date"
              aria-label="Fecha"
              value={item.date}
              onChange={(event) => setOneOff(index, { date: event.target.value })}
            />
            <AmountInput
              label="Importe"
              value={item.amount}
              onChange={(amount) => setOneOff(index, { amount })}
            />
            {funds.length > 1 && (
              <select
                aria-label="A qué fondo"
                value={item.isin ?? ""}
                onChange={(event) => setOneOff(index, { isin: event.target.value || null })}
              >
                <option value="">Según los pesos</option>
                {funds.map((fund) => (
                  <option key={fund.isin} value={fund.isin}>
                    {fund.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className="holding-remove"
              title="Quitar esta aportación"
              aria-label="Quitar esta aportación"
              onClick={() => onChange({ ...plan, oneOffs: plan.oneOffs.filter((_, i) => i !== index) })}
            >
              ✕
            </button>
          </div>
        ))}
        <div className="plan-row">
          <button
            type="button"
            className="period-btn"
            onClick={() =>
              onChange({ ...plan, oneOffs: [...plan.oneOffs, { date: "", amount: 0, isin: null }] })
            }
          >
            + Añadir aportación
          </button>
          <button
            type="button"
            className="period-btn"
            onClick={() => {
              setPasting(!pasting);
              setIssues([]);
            }}
          >
            Pegar desde Excel / Sheets
          </button>
        </div>
        {pasting && (
          <div className="paste-panel">
            <p className="import-help">
              Una fila por aportación: fecha, importe y, si quieres, el fondo (ISIN o nombre)
              {funds.length > 1 ? "" : " — aquí todas van según los pesos"}. Por ejemplo:
              «15/03/2020 → 5.000».
            </p>
            <textarea
              className="paste-area"
              rows={5}
              value={pasted}
              placeholder={"15/03/2020\t5000\n04/01/2021\t1000"}
              onChange={(event) => setPasted(event.target.value)}
            />
            <div className="paste-actions">
              <button type="button" className="period-btn" disabled={!pasted.trim()} onClick={addPasted}>
                Añadir
              </button>
            </div>
          </div>
        )}
        {issues.length > 0 && (
          <div className="banner warn">
            <ul className="plan-issues">
              {issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

interface Row {
  t: number;
  [key: string]: number;
}

const LUMP = "todo al principio";

function WealthChart({
  series,
  sharedInvested,
  showLump,
}: {
  series: WealthSeries[];
  sharedInvested: boolean;
  /** Con la línea de meterlo todo el primer día. */
  showLump: boolean;
}) {
  // Series ocultas (clic en la leyenda), por nombre: se ocultan con su «todo al principio» y su
  // aportado, y siguen ocultas al cambiar el plan o el periodo.
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const toggle = (name: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  const rows = useMemo(() => {
    const byTime = new Map<number, Row>();
    series.forEach((serie, index) => {
      for (const point of serie.points) {
        const t = Date.parse(point.date);
        let row = byTime.get(t);
        if (!row) byTime.set(t, (row = { t }));
        row[`v${index}`] = point.value;
        row[`a${index}`] = point.invested;
      }
      for (const point of serie.lump?.points ?? []) {
        const t = Date.parse(point.date);
        let row = byTime.get(t);
        if (!row) byTime.set(t, (row = { t }));
        row[`l${index}`] = point.value;
      }
    });
    return [...byTime.values()].sort((a, b) => a.t - b.t);
  }, [series]);
  const ticks = useMemo(
    () => (rows.length ? timeTicks(rows[0].t, rows[rows.length - 1].t) : []),
    [rows],
  );

  return (
    <>
      <div className="chart-legend">
        {series.map((serie, index) => {
          const isHidden = hidden.has(serie.name);
          return (
            <button
              type="button"
              key={index}
              className={`legend-item${isHidden ? " legend-item--hidden" : ""}`}
              onClick={() => toggle(serie.name)}
              aria-pressed={!isHidden}
              title={isHidden ? "Mostrar en el gráfico" : "Ocultar del gráfico"}
            >
              <span
                className="legend-swatch"
                style={{ background: SERIES_COLORS[index % SERIES_COLORS.length] }}
              />
              {serie.name}
            </button>
          );
        })}
      </div>
      {series.length > 1 && (
        <p className="chart-hint">
          Pulsa en la leyenda para ocultar o mostrar una serie
          {showLump ? " (con su «todo al principio»)" : ""}.
        </p>
      )}
      <ResponsiveContainer width="100%" height={380}>
        <LineChart data={rows} margin={{ top: 8, right: 28, bottom: 4, left: 4 }}>
          <CartesianGrid stroke="#323c55" strokeDasharray="3 3" />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            ticks={ticks}
            tickFormatter={formatTimeTick}
            interval="preserveStartEnd"
            minTickGap={16}
            stroke="#c8cedb"
          />
          <YAxis stroke="#c8cedb" tickFormatter={formatEurosShort} width={64} />
          <Tooltip
            contentStyle={{ background: "#1b2333", border: "1px solid #323c55", borderRadius: 8 }}
            labelFormatter={(t) =>
              new Date(t as number).toLocaleDateString("es-ES", { timeZone: "UTC" })
            }
            formatter={(value: number, name: string) => [formatEuros(value), name]}
          />
          {series.map((serie, index) => (
            <Line
              key={`v${index}`}
              type="monotone"
              dataKey={`v${index}`}
              name={serie.name}
              stroke={SERIES_COLORS[index % SERIES_COLORS.length]}
              strokeWidth={2}
              dot={false}
              connectNulls
              hide={hidden.has(serie.name)}
              isAnimationActive={false}
            />
          ))}
          {showLump &&
            series.map((serie, index) =>
              serie.lump ? (
                <Line
                  key={`l${index}`}
                  type="monotone"
                  dataKey={`l${index}`}
                  name={`${serie.name} · ${LUMP}`}
                  stroke={SERIES_COLORS[index % SERIES_COLORS.length]}
                  strokeWidth={1.5}
                  strokeOpacity={0.45}
                  dot={false}
                  connectNulls
                  hide={hidden.has(serie.name)}
                  isAnimationActive={false}
                />
              ) : null,
            )}
          {series.map((serie, index) =>
            sharedInvested && index > 0 ? null : (
              <Line
                key={`a${index}`}
                type="stepAfter"
                dataKey={`a${index}`}
                name={sharedInvested ? "Aportado" : `Aportado · ${serie.name}`}
                stroke={sharedInvested ? "#c8cedb" : SERIES_COLORS[index % SERIES_COLORS.length]}
                strokeWidth={1.5}
                strokeDasharray="5 4"
                strokeOpacity={sharedInvested ? 0.9 : 0.7}
                dot={false}
                connectNulls
                // El aportado común es de todas: solo se oculta con todas.
                hide={sharedInvested ? series.every(({ name }) => hidden.has(name)) : hidden.has(serie.name)}
                isAnimationActive={false}
              />
            ),
          )}
        </LineChart>
      </ResponsiveContainer>
    </>
  );
}

const COLUMNS: { label: string; help: string; value: (s: WealthSeries) => string }[] = [
  { label: "Aportado", help: "Dinero metido en el periodo.", value: (s) => formatEuros(s.invested) },
  { label: "Valor final", help: "Lo que vale al final del periodo.", value: (s) => formatEuros(s.value) },
  {
    label: "Ganancia",
    help: "Valor final menos lo aportado.",
    value: (s) => formatEuros(s.value - s.invested),
  },
  {
    label: "Sobre lo aportado",
    help: "Ganancia entre lo aportado.",
    value: (s) => formatPct(s.gain_pct),
  },
  {
    label: "TIR anual",
    help:
      "Rentabilidad anual que tiene en cuenta cuándo entra cada euro. Solo si desde la primera aportación hay un año o más.",
    value: (s) => formatPct(s.irr),
  },
  { label: "Aportaciones", help: "Cuántas se han hecho.", value: (s) => String(s.count) },
];

/** La serie como si todo se hubiera metido el primer día, para la tabla. */
function lumpRow(serie: WealthSeries, lump: NonNullable<WealthSeries["lump"]>): WealthSeries {
  return { ...serie, value: lump.value, gain_pct: lump.gain_pct, irr: lump.irr, count: 1 };
}

interface ResultProps {
  portfolios: PortfolioInput[];
  rebalance: RebalanceFrequency;
  period: PeriodChoice;
  plans: ContributionPlan[];
  perItem: boolean;
}

function WealthResult({ portfolios, rebalance, period, plans, perItem }: ResultProps) {
  const [showLump, setShowLump] = useState(false);
  const active = plans.some(hasContributions);
  const query = useQuery({
    queryKey: ["contributions", portfolios, rebalance, period, plans],
    queryFn: () =>
      simulateContributions({
        portfolios,
        rebalance,
        plans,
        period: period.period,
        date_from: period.from || undefined,
        date_to: period.to || undefined,
      }),
    enabled: active,
    placeholderData: keepPreviousData,
  });

  if (!active) return <div className="banner">Añade alguna aportación para ver la simulación.</div>;
  if (query.isError) {
    return (
      <div className="banner error">
        Error al calcular las aportaciones. Comprueba tu conexión y recarga la página.
      </div>
    );
  }
  const data = query.data;
  if (!data) return <div className="banner">Calculando…</div>;
  if (data.series.length === 0) {
    return <div className="banner">No hay datos para el periodo seleccionado.</div>;
  }

  const { series } = data;
  const sharedInvested =
    !perItem &&
    series.every(
      (serie) => serie.invested === series[0].invested && serie.count === series[0].count,
    );
  const skipped = series.filter(({ skipped: n }) => n > 0);
  // Solo con inicial, ya es todo al principio: no hay nada que comparar.
  const canCompare = series.some(({ count, lump }) => lump && count > 1);
  const lumpShown = showLump && canCompare;

  return (
    <>
      <p className="plan-help">
        Del {formatDate(series.map(({ period_from: d }) => d).sort()[0])} al{" "}
        {formatDate(series.map(({ period_to: d }) => d).sort().reverse()[0])}.
      </p>
      {skipped.length > 0 && (
        <div className="banner warn">
          {skipped
            .map(
              ({ name, skipped: n, period_to }) =>
                `«${name}»: ${n} ${n === 1 ? "aportación cae" : "aportaciones caen"} después de su último dato (${formatDate(period_to)}) y no ${n === 1 ? "cuenta" : "cuentan"}.`,
            )
            .join(" ")}
        </div>
      )}
      {canCompare && (
        <div className="plan-row">
          <button
            type="button"
            className={`period-btn ${lumpShown ? "active" : ""}`}
            aria-pressed={lumpShown}
            title="Mismo dinero que el plan, metido entero el primer día del periodo y según los pesos"
            onClick={() => setShowLump(!showLump)}
          >
            Comparar con invertirlo todo el primer día
          </button>
          {lumpShown && (
            <span className="plan-help">Línea más tenue: el mismo dinero, todo el primer día.</span>
          )}
        </div>
      )}
      <WealthChart series={series} sharedInvested={sharedInvested} showLump={lumpShown} />
      <div className="metrics">
        <table className="metrics-table">
          <thead>
            <tr>
              <th scope="col">Nombre</th>
              {COLUMNS.map(({ label, help }) => (
                <th key={label} scope="col" title={help}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {series.flatMap((serie, index) => {
              const color = SERIES_COLORS[index % SERIES_COLORS.length];
              const rows = [
                <tr key={index}>
                  <th scope="row">
                    <span className="legend-swatch" style={{ background: color }} />
                    {serie.name}
                  </th>
                  {COLUMNS.map(({ label, value }) => (
                    <td key={label} data-label={label}>
                      {value(serie)}
                    </td>
                  ))}
                </tr>,
              ];
              if (lumpShown && serie.lump) {
                const lump = lumpRow(serie, serie.lump);
                rows.push(
                  <tr key={`${index}-lump`} className="metrics-lump">
                    <th scope="row">
                      <span className="legend-swatch" style={{ background: color, opacity: 0.45 }} />
                      {serie.name} · {LUMP}
                    </th>
                    {COLUMNS.map(({ label, value }) => (
                      <td key={label} data-label={label}>
                        {value(lump)}
                      </td>
                    ))}
                  </tr>,
                );
              }
              return rows;
            })}
          </tbody>
        </table>
        <p className="metrics-note">
          Cada aportación compra participaciones al valor de ese día; si es un día sin datos, al del
          siguiente.{" "}
          {portfolios.some(({ holdings }) => holdings.length > 1) &&
            "Se reparte según los pesos (salvo que se diga otra cosa) y el rebalanceo es el elegido arriba. "}
          Sin comisiones ni impuestos. La TIR solo sale a partir de un año.
          {lumpShown &&
            " «Todo al principio» es lo mismo aportado, metido entero el primer día del periodo y según los pesos."}
        </p>
      </div>
    </>
  );
}

interface Props {
  /** Series comparadas, en el orden de `portfolios`. */
  items: ContributionItem[];
  portfolios: PortfolioInput[];
  rebalance: RebalanceFrequency;
  period: PeriodChoice;
  state: ContributionsState;
  onChange: (state: ContributionsState) => void;
  /** Se puede dar un plan a cada serie (carteras). */
  allowPerItem: boolean;
  /** «cartera» o «fondo». */
  noun: string;
}

/** Simulación con aportaciones: el editor del plan y su resultado en euros. */
export function ContributionsSection({
  items,
  portfolios,
  rebalance,
  period,
  state,
  onChange,
  allowPerItem,
  noun,
}: Props) {
  const [editing, setEditing] = useState(0);
  const keys = items.map(({ key }) => key);
  const plans = plansFor(state, keys, allowPerItem);
  const perItem = isPerItem(state, keys, allowPerItem);
  const current = Math.min(editing, items.length - 1);

  function setPerItem(on: boolean) {
    if (!on) return onChange({ ...state, perItem: false });
    // Cada una parte del plan común.
    const own = { ...state.own };
    for (const key of keys) own[key] = state.own[key] ?? state.common;
    onChange({ ...state, perItem: true, own });
  }

  function copyToAll() {
    const plan = plans[current];
    onChange({ ...state, own: Object.fromEntries(keys.map((key) => [key, plan])) });
  }

  return (
    <section className="chart-card contributions">
      <div className="chart-header">
        <h3 className="chart-title">
          {/* Desplegar es empezar a simular: con un plan de ejemplo si aún no hay ninguno. */}
          <button
            type="button"
            className="section-toggle"
            aria-expanded={state.open}
            onClick={() => onChange({ ...state, open: !state.open, enabled: true })}
          >
            <span className="section-toggle-arrow" aria-hidden="true">
              {state.open ? "▾" : "▸"}
            </span>
            Plan de aportaciones
            {!state.open && state.enabled && <span className="section-toggle-note">con plan</span>}
          </button>
        </h3>
        {state.open && (
          <button
            type="button"
            className="card-action"
            title="Quita el plan del enlace y de lo que se guarde"
            onClick={() => onChange({ ...state, enabled: false, open: false })}
          >
            Quitar plan
          </button>
        )}
      </div>

      {!state.open ? (
        <span className="plan-help">
          Cuánto tendrías metiendo dinero en distintos momentos: una cantidad al principio, cada
          semana, mes, trimestre o año, o en fechas sueltas.
        </span>
      ) : (
        <>
          {allowPerItem && items.length > 1 && (
            <div className="plan-row">
              <div className="period-buttons">
                <button
                  type="button"
                  className={`period-btn ${perItem ? "" : "active"}`}
                  onClick={() => setPerItem(false)}
                >
                  Mismo plan para todas
                </button>
                <button
                  type="button"
                  className={`period-btn ${perItem ? "active" : ""}`}
                  onClick={() => setPerItem(true)}
                >
                  Un plan por {noun}
                </button>
              </div>
            </div>
          )}
          {perItem && (
            <div className="plan-row plan-tabs">
              {items.map((item, index) => (
                <button
                  key={item.key}
                  type="button"
                  className={`period-btn ${index === current ? "active" : ""}`}
                  onClick={() => setEditing(index)}
                >
                  <span
                    className="legend-swatch"
                    style={{ background: SERIES_COLORS[index % SERIES_COLORS.length] }}
                  />
                  {item.name || `(sin nombre)`}
                </button>
              ))}
              <button type="button" className="card-action" onClick={copyToAll}>
                Copiar este plan a las demás
              </button>
            </div>
          )}

          <PlanEditor
            key={perItem ? keys[current] : "common"}
            plan={perItem ? plans[current] : state.common}
            // Con una sola serie, el plan común es solo suyo y puede ir a sus fondos.
            funds={perItem ? items[current].funds : items.length === 1 ? items[0].funds : []}
            onChange={(plan) =>
              onChange(
                perItem
                  ? { ...state, own: { ...state.own, [keys[current]]: plan } }
                  : { ...state, common: plan },
              )
            }
          />

          <WealthResult
            portfolios={portfolios}
            rebalance={rebalance}
            period={period}
            plans={plans}
            perItem={perItem}
          />
        </>
      )}
    </section>
  );
}
