import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { comparePortfolios, type PortfolioInput } from "../api/client";
import { EXAMPLE_PORTFOLIOS } from "../data/examples";
import { deleteSaved, readSaved, savePortfolio, type SavedPortfolio } from "../data/savedPortfolios";
import type { Fund, PortfolioImportResponse, RebalanceFrequency } from "../types";
import { toChartSeries } from "../utils/chartSeries";
import { DEFAULT_PERIOD, MAX_PORTFOLIOS, writeLink, type SharedView } from "../utils/link";
import { ComparisonChart } from "./ComparisonChart";
import {
  ContributionsSection,
  INITIAL_CONTRIBUTIONS,
  isPerItem,
  plansFor,
  type ContributionItem,
  type ContributionsState,
} from "./ContributionsSection";
import { EndNotice } from "./EndNotice";
import { FundCombobox } from "./FundCombobox";
import { PeriodSelector } from "./PeriodSelector";
import { PortfolioImport } from "./PortfolioImport";
import { SavedPortfolios } from "./SavedPortfolios";

const INITIAL_PORTFOLIOS = 2;
const PORTFOLIO_COLORS = ["#6a9ad6", "#55b083", "#d0a050", "#d06a6a", "#9a82d0"];

const REBALANCE_OPTIONS: { value: RebalanceFrequency; label: string }[] = [
  { value: "anual", label: "Anual" },
  { value: "buy_and_hold", label: "Sin rebalanceo" },
  { value: "trimestral", label: "Trimestral" },
  { value: "mensual", label: "Mensual" },
  { value: "diario", label: "Diario" },
];

interface HoldingState {
  id: number;
  fund: Fund | null;
  weight: number;
  /** Problema de la importación en esta fila; se borra al editarla. */
  issue?: string;
}

interface Message {
  text: string;
  kind: "ok" | "warn";
}

interface PortfolioState {
  id: number;
  name: string;
  holdings: HoldingState[];
}

let lastId = 0;
const newHolding = (): HoldingState => ({
  id: ++lastId,
  fund: null,
  weight: 0,
});

/** Cartera vacía, con el primer «Cartera N» que no esté usado. */
function newPortfolio(others: PortfolioState[]): PortfolioState {
  let n = 1;
  while (others.some(({ name }) => name === `Cartera ${n}`)) n++;
  return { id: ++lastId, name: `Cartera ${n}`, holdings: [newHolding()] };
}

/** Añade carteras vacías hasta el mínimo que se enseña. */
function withInitial(portfolios: PortfolioState[]): PortfolioState[] {
  const result = [...portfolios];
  while (result.length < INITIAL_PORTFOLIOS) result.push(newPortfolio(result));
  return result;
}

/** Cartera del formulario a partir de una de un enlace, guardada o de ejemplo. */
function fromInput({ name, holdings }: PortfolioInput, catalog: Fund[] = []): PortfolioState {
  return {
    id: ++lastId,
    name,
    holdings: holdings.map(({ isin, weight }) => {
      const fund = catalog.find((f) => f.isin === isin) ?? null;
      return {
        id: ++lastId,
        fund,
        weight,
        issue: fund ? undefined : `${isin} ya no está disponible`,
      };
    }),
  };
}

/** Aviso si alguna cartera cargada tiene fondos que ya no están en el catálogo. */
function missingMessage(portfolios: PortfolioState[]): Message | null {
  const issues = portfolios.flatMap(({ name, holdings }) =>
    holdings.flatMap(({ issue }) => (issue ? `${name}: ${issue}` : [])),
  );
  return issues.length > 0 ? { text: `${issues.join(". ")}.`, kind: "warn" } : null;
}

const isEmpty = (portfolio: PortfolioState) => portfolio.holdings.every((h) => !h.fund);

/** Carteras del formulario a partir de una importación (sin fondo o peso donde no se pudo leer). */
function fromImport(result: PortfolioImportResponse): PortfolioState[] {
  const imported = result.portfolios.filter((portfolio) => portfolio.holdings.length > 0);
  return withInitial(
    imported.map(({ name, holdings }) => ({
      id: ++lastId,
      name,
      holdings: holdings.map((h) => ({
        id: ++lastId,
        fund: h.fund,
        weight: h.weight ?? 0,
        issue: h.issue ?? undefined,
      })),
    })),
  );
}

function weightSum(portfolio: PortfolioState): number {
  return portfolio.holdings
    .filter((h) => h.fund)
    .reduce((acc, h) => acc + h.weight, 0);
}

function isValid(portfolio: PortfolioState): boolean {
  const funded = portfolio.holdings.filter((h) => h.fund);
  return funded.length >= 1 && Math.abs(weightSum(portfolio) - 100) < 0.01;
}

function toPayload(portfolio: PortfolioState): PortfolioInput {
  return {
    name: portfolio.name,
    holdings: portfolio.holdings
      .filter((h): h is HoldingState & { fund: Fund } => h.fund !== null)
      .map((h) => ({ isin: h.fund.isin, weight: h.weight })),
  };
}

/**
 * Al cargar una cartera guardada con plan: si no se simulaban aportaciones, ese pasa a ser el
 * plan; si había otro común, se pasa a un plan por cartera para no perder ninguno.
 */
function withLoadedPlan(
  state: ContributionsState,
  portfolios: PortfolioState[],
  id: number,
  plan: ContributionsState["common"],
): ContributionsState {
  const own = { ...state.own, [String(id)]: plan };
  if (!state.enabled) return { ...state, enabled: true, perItem: false, common: plan, own };
  if (!state.perItem && samePlan(state.common, plan)) return state;
  for (const p of portfolios) own[String(p.id)] ??= state.common;
  return { ...state, perItem: true, own };
}

interface Props {
  /** Comparación del enlace con el que se ha entrado. */
  shared: Extract<SharedView, { tab: "portfolios" }> | null;
  /** Ya cargado si hay `shared`. */
  catalog: Fund[] | undefined;
  onLink: (link: string) => void;
}

/** Aportaciones del enlace, con cada plan en la cartera que le toca. */
function sharedContributions(
  shared: Props["shared"],
  portfolios: PortfolioState[],
): ContributionsState {
  const contributions = shared?.contributions;
  if (!contributions) return INITIAL_CONTRIBUTIONS;
  const [first] = contributions.plans;
  return {
    // Un enlace con aportaciones las enseña.
    enabled: true,
    open: true,
    perItem: contributions.perItem,
    common: first,
    own: contributions.perItem
      ? Object.fromEntries(
          portfolios.flatMap((p, i) =>
            contributions.plans[i] ? [[String(p.id), contributions.plans[i]]] : [],
          ),
        )
      : {},
  };
}

const samePlan = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function ComparePortfoliosTab({ shared, catalog, onLink }: Props) {
  const [portfolios, setPortfolios] = useState<PortfolioState[]>(() =>
    withInitial(shared?.portfolios.map((p) => fromInput(p, catalog)) ?? []),
  );
  const [compared, setCompared] = useState<PortfolioInput[] | null>(() => {
    const valid = shared ? portfolios.filter(isValid).map(toPayload) : [];
    return valid.length > 0 ? valid : null;
  });
  /** Qué cartera del formulario es cada una de `compared`: para darle su plan de aportaciones. */
  const [comparedIds, setComparedIds] = useState<number[]>(() =>
    shared ? portfolios.filter(isValid).map(({ id }) => id) : [],
  );
  const [contributions, setContributions] = useState<ContributionsState>(() =>
    sharedContributions(shared, portfolios),
  );
  const [period, setPeriod] = useState(shared?.period ?? DEFAULT_PERIOD);
  const [rebalance, setRebalance] = useState<RebalanceFrequency>(shared?.rebalance ?? "anual");
  const [saved, setSaved] = useState(readSaved);
  /** Resultado de guardar o cargar carteras. */
  const [message, setMessage] = useState<Message | null>(() => missingMessage(portfolios));

  const payload: PortfolioInput[] = portfolios.filter(isValid).map(toPayload);

  const hasChanges =
    JSON.stringify(payload) !== JSON.stringify(compared ?? null);
  const canCompare = payload.length >= 1 && hasChanges;

  const query = useQuery({
    queryKey: ["compare-portfolios", compared, period, rebalance],
    queryFn: () =>
      comparePortfolios({
        portfolios: compared as PortfolioInput[],
        period: period.period,
        rebalance,
        date_from: period.from || undefined,
        date_to: period.to || undefined,
      }),
    enabled: compared !== null && compared.length >= 1,
    placeholderData: keepPreviousData,
  });

  const comparedKeys = comparedIds.map(String);
  const link = compared
    ? writeLink({
        tab: "portfolios",
        portfolios: compared,
        rebalance,
        period,
        ...(contributions.enabled && {
          contributions: {
            perItem: isPerItem(contributions, comparedKeys, true),
            plans: plansFor(contributions, comparedKeys, true),
          },
        }),
      })
    : "";
  useEffect(() => onLink(link), [link, onLink]);

  function compare(valid: PortfolioState[]) {
    const next = valid.map(toPayload);
    setCompared(next);
    setComparedIds(valid.map(({ id }) => id));
    // El final adelantado era por las carteras de antes.
    if (period.period !== "custom") setPeriod({ ...period, to: "" });
  }

  function showExample() {
    const example = EXAMPLE_PORTFOLIOS.map((p) => fromInput(p, catalog));
    setPortfolios(example);
    compare(example.filter(isValid));
  }

  /** Plan de aportaciones de una cartera del formulario; `undefined` si no se simulan. */
  function planOf({ id }: PortfolioState) {
    if (!contributions.enabled) return undefined;
    return contributions.perItem
      ? (contributions.own[String(id)] ?? contributions.common)
      : contributions.common;
  }

  function save(portfolio: PortfolioState) {
    const plan = planOf(portfolio);
    const input: SavedPortfolio = { ...toPayload(portfolio), ...(plan && { plan }) };
    const previous = readSaved().find(({ name }) => name === input.name);
    if (
      previous &&
      JSON.stringify(previous) !== JSON.stringify(input) &&
      !window.confirm(`Ya tienes guardada «${input.name}». ¿Sustituirla?`)
    ) {
      return;
    }
    const ok = savePortfolio(input);
    setSaved(readSaved());
    setMessage(
      ok
        ? {
            text: `«${input.name}» guardada en este navegador${plan ? ", con su plan de aportaciones" : ""}.`,
            kind: "ok",
          }
        : { text: "Tu navegador no deja guardar datos de esta página.", kind: "warn" },
    );
  }

  /** La pone en la primera cartera vacía o, si no hay, en una nueva. */
  function load(input: SavedPortfolio) {
    const loaded = fromInput(input, catalog);
    const free = portfolios.findIndex(isEmpty);
    if (free === -1 && portfolios.length >= MAX_PORTFOLIOS) {
      setMessage({
        text: `Ya hay ${MAX_PORTFOLIOS} carteras: quita una para cargar «${input.name}».`,
        kind: "warn",
      });
      return;
    }
    setMessage(missingMessage([loaded]));
    const next =
      free === -1 ? [...portfolios, loaded] : portfolios.map((p, i) => (i === free ? loaded : p));
    setPortfolios(next);
    const { plan } = input;
    if (plan) setContributions((prev) => withLoadedPlan(prev, next, loaded.id, plan));
  }

  function forget({ name }: PortfolioInput) {
    if (!window.confirm(`¿Borrar «${name}» de tus carteras guardadas?`)) return;
    deleteSaved(name);
    setSaved(readSaved());
    setMessage(null);
  }

  function update(index: number, updater: (p: PortfolioState) => PortfolioState) {
    setPortfolios((prev) => prev.map((p, i) => (i === index ? updater(p) : p)));
  }

  const contributionItems = useMemo(
    (): ContributionItem[] =>
      (compared ?? []).map((input, index) => ({
        key: String(comparedIds[index]),
        name: input.name,
        funds: input.holdings.map(({ isin, weight }) => ({
          isin,
          weight,
          name: catalog?.find((fund) => fund.isin === isin)?.name ?? isin,
        })),
      })),
    [compared, comparedIds, catalog],
  );

  const chartSeries = useMemo(() => {
    const series = query.data?.series ?? [];
    return series.map((serie, index) => {
      // Dos carteras se pueden llamar igual: se distinguen por su orden.
      const repeated = series.slice(0, index).filter(({ name }) => name === serie.name).length;
      return toChartSeries(serie, `${serie.name}#${repeated}`, serie.name);
    });
  }, [query.data]);

  return (
    <div>
      <PortfolioImport
        hasData={!portfolios.every(isEmpty)}
        onImport={(result) => setPortfolios(fromImport(result))}
      />

      <SavedPortfolios saved={saved} onLoad={load} onDelete={forget} />
      {message && <div className={`banner ${message.kind} banner--top`}>{message.text}</div>}

      <div className="portfolio-grid">
        {portfolios.map((portfolio, pIndex) => {
          const sum = weightSum(portfolio);
          const valid = isValid(portfolio);
          const color = PORTFOLIO_COLORS[pIndex];
          return (
            <div key={portfolio.id} className="portfolio-col">
              <span className="field-label">Nombre</span>
              <input
                className="portfolio-name-input"
                value={portfolio.name}
                onChange={(event) =>
                  update(pIndex, (p) => ({ ...p, name: event.target.value }))
                }
              />

              <div className="portfolio-card" style={{ borderColor: color }}>
                <div className="portfolio-card-header">
                  <span className="portfolio-card-title" style={{ color }}>
                    {portfolio.name}
                  </span>
                  <button
                    type="button"
                    className="card-action"
                    disabled={isEmpty(portfolio) || !portfolio.name.trim()}
                    title="Guardar en este navegador"
                    onClick={() => save(portfolio)}
                  >
                    Guardar
                  </button>
                  {portfolios.length > 1 && (
                    <button
                      type="button"
                      className="card-action"
                      title="Quitar esta cartera"
                      onClick={() => setPortfolios(portfolios.filter((p) => p !== portfolio))}
                    >
                      Quitar
                    </button>
                  )}
                </div>

                {portfolio.holdings.map((holding, hIndex) => (
                  <div
                    key={holding.id}
                    className={`holding-row ${holding.issue ? "has-issue" : ""}`}
                    title={holding.issue}
                  >
                    <FundCombobox
                      value={holding.fund}
                      hideClear
                      onChange={(fund) =>
                        update(pIndex, (p) => ({
                          ...p,
                          holdings: p.holdings.map((h, i) =>
                            i === hIndex ? { ...h, fund, issue: undefined } : h,
                          ),
                        }))
                      }
                    />
                    <input
                      className="weight-input"
                      type="number"
                      min={0}
                      max={100}
                      step={0.01}
                      value={holding.weight === 0 ? "" : holding.weight}
                      placeholder="0"
                      onFocus={(e) => e.target.select()}
                      onChange={(event) => {
                        const val = parseFloat(event.target.value);
                        update(pIndex, (p) => ({
                          ...p,
                          holdings: p.holdings.map((h, i) =>
                            i === hIndex
                              ? { ...h, weight: isNaN(val) ? 0 : val, issue: undefined }
                              : h,
                          ),
                        }));
                      }}
                    />
                    <button
                      type="button"
                      className="holding-remove"
                      title="Quitar fondo"
                      onClick={() =>
                        update(pIndex, (p) => ({
                          ...p,
                          holdings:
                            p.holdings.length > 1
                              ? p.holdings.filter((_, i) => i !== hIndex)
                              : [newHolding()],
                        }))
                      }
                    >
                      ✕
                    </button>
                  </div>
                ))}

                <button
                  type="button"
                  className="add-fund-btn"
                  onClick={() =>
                    update(pIndex, (p) => ({
                      ...p,
                      holdings: [...p.holdings, newHolding()],
                    }))
                  }
                >
                  + Añadir fondo
                </button>

                <span
                  className={`weight-sum ${
                    portfolio.holdings.some((h) => h.fund)
                      ? valid
                        ? "ok"
                        : "bad"
                      : ""
                  }`}
                >
                  Pesos: {sum % 1 === 0 ? sum : sum.toFixed(2)} %{" "}
                  {valid ? "✓" : "(debe sumar 100 %)"}
                </span>
              </div>
            </div>
          );
        })}
      </div>
      {portfolios.length < MAX_PORTFOLIOS && (
        <button
          type="button"
          className="add-fund-btn add-portfolio-btn"
          onClick={() => setPortfolios([...portfolios, newPortfolio(portfolios)])}
        >
          + Añadir cartera
        </button>
      )}

      <div className="period" style={{ marginTop: "1.6rem" }}>
        <div className="period-label">Frecuencia de rebalanceo:</div>
        <div className="period-buttons">
          {REBALANCE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`period-btn ${rebalance === option.value ? "active" : ""}`}
              onClick={() => setRebalance(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {compared === null && payload.length === 0 && (
        <div className="banner notice">
          <span>
            Añade al menos una cartera con fondos y pesos (que sumen 100 %) para
            ver la comparación.
          </span>
          {catalog && portfolios.every(isEmpty) && (
            <button type="button" className="period-btn" onClick={showExample}>
              Ver ejemplo
            </button>
          )}
        </div>
      )}
      {compared === null && payload.length >= 1 && (
        <div className="banner">
          Presiona &apos;Comparar carteras&apos; para ver la comparación.
        </div>
      )}
      {compared !== null && canCompare && (
        <div className="banner">
          Hay cambios sin aplicar — presiona &apos;Comparar carteras&apos; para
          actualizar.
        </div>
      )}
      {query.isError && (
        <div className="banner error">
          Error al obtener la comparación. Comprueba tu conexión y recarga la página.
        </div>
      )}

      <button
        type="button"
        className="primary-btn"
        disabled={!canCompare}
        onClick={() => compare(portfolios.filter(isValid))}
      >
        Comparar carteras
      </button>

      {compared !== null && (
        <>
          <PeriodSelector
            value={period}
            onChange={setPeriod}
            resolvedFrom={query.data?.resolved_from ?? null}
            resolvedTo={query.data?.resolved_to ?? null}
          />

          {query.isFetching && <div className="banner">Actualizando…</div>}
          {query.data && (
            <>
              <EndNotice result={query.data} period={period} onPeriod={setPeriod} />
              <ComparisonChart
                series={chartSeries}
                correlations={query.data.correlations}
                holdings={query.data.series.map((serie) => serie.holdings)}
                link={link}
                title={
                  query.data.resolved_from
                    ? `Comparativa de carteras desde ${query.data.resolved_from}`
                    : "Comparativa de carteras — histórico completo"
                }
              />
              <ContributionsSection
                items={contributionItems}
                portfolios={compared}
                rebalance={rebalance}
                period={period}
                state={contributions}
                onChange={setContributions}
                allowPerItem
                noun="cartera"
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
