import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { compareFunds, type PortfolioInput } from "../api/client";
import { EXAMPLE_FUNDS } from "../data/examples";
import type { Fund } from "../types";
import { toChartSeries } from "../utils/chartSeries";
import { sameStringSet } from "../utils/equality";
import { DEFAULT_PERIOD, MAX_FUNDS, writeLink, type SharedView } from "../utils/link";
import { ComparisonChart } from "./ComparisonChart";
import {
  ContributionsSection,
  INITIAL_CONTRIBUTIONS,
  type ContributionItem,
  type ContributionsState,
} from "./ContributionsSection";
import { EndNotice } from "./EndNotice";
import { FundCombobox } from "./FundCombobox";
import { PeriodSelector } from "./PeriodSelector";

const INITIAL_SLOTS = 3;

interface Props {
  /** Comparación del enlace con el que se ha entrado. */
  shared: Extract<SharedView, { tab: "funds" }> | null;
  /** Ya cargado si hay `shared`. */
  catalog: Fund[] | undefined;
  onLink: (link: string) => void;
}

function findFunds(isins: string[], catalog: Fund[] = []): Fund[] {
  return isins.flatMap((isin) => catalog.find((fund) => fund.isin === isin) ?? []);
}

function toSlots(funds: Fund[]): (Fund | null)[] {
  const empty = Math.max(0, INITIAL_SLOTS - funds.length);
  return [...funds, ...Array<null>(empty).fill(null)];
}

export function CompareFundsTab({ shared, catalog, onLink }: Props) {
  const [initial] = useState(() => findFunds(shared?.isins ?? [], catalog));
  const [slots, setSlots] = useState(() => toSlots(initial));
  // `compared` = instantánea de los ISINs de la última comparación lanzada.
  const [compared, setCompared] = useState<string[] | null>(
    initial.length > 0 ? initial.map((fund) => fund.isin) : null,
  );
  const [period, setPeriod] = useState(shared?.period ?? DEFAULT_PERIOD);
  const [contributions, setContributions] = useState<ContributionsState>(() => {
    const plan = shared?.contributions?.plans[0];
    return plan ? { ...INITIAL_CONTRIBUTIONS, enabled: true, open: true, common: plan } : INITIAL_CONTRIBUTIONS;
  });
  const [missing] = useState(() =>
    (shared?.isins ?? []).filter((isin) => !initial.some((fund) => fund.isin === isin)),
  );

  const selectedIsins = slots
    .filter((fund): fund is Fund => fund !== null)
    .map((fund) => fund.isin);

  // El botón se activa solo si la selección actual difiere de la comparada.
  const hasChanges = !sameStringSet(selectedIsins, compared);
  const canCompare = selectedIsins.length >= 1 && hasChanges;

  // La query depende de `compared` (no de la selección viva): añadir o quitar
  // fondos no relanza la comparación; cambiar el periodo o las fechas sí.
  const query = useQuery({
    queryKey: ["compare", compared, period],
    queryFn: () =>
      compareFunds({
        isins: compared as string[],
        period: period.period,
        date_from: period.from || undefined,
        date_to: period.to || undefined,
      }),
    enabled: compared !== null && compared.length >= 1,
    placeholderData: keepPreviousData,
  });

  const link = compared
    ? writeLink({
        tab: "funds",
        isins: compared,
        period,
        ...(contributions.enabled && {
          contributions: { perItem: false, plans: [contributions.common] },
        }),
      })
    : "";
  useEffect(() => onLink(link), [link, onLink]);

  function setSlot(index: number, fund: Fund | null) {
    setSlots((prev) => prev.map((s, i) => (i === index ? fund : s)));
  }

  function compare(isins: string[]) {
    setCompared(isins);
    // El final adelantado era por los fondos de antes.
    if (period.period !== "custom") setPeriod({ ...period, to: "" });
  }

  const example = findFunds(EXAMPLE_FUNDS, catalog);

  function showExample() {
    setSlots(toSlots(example));
    compare(example.map((fund) => fund.isin));
  }

  // Para las aportaciones, cada fondo es una cartera con solo él.
  const asPortfolios = useMemo(
    (): { items: ContributionItem[]; portfolios: PortfolioInput[] } => {
      const funds = findFunds(compared ?? [], catalog);
      return {
        items: funds.map(({ isin, name }) => ({ key: isin, name, funds: [{ isin, name, weight: 100 }] })),
        portfolios: funds.map(({ isin, name }) => ({ name, holdings: [{ isin, weight: 100 }] })),
      };
    },
    [compared, catalog],
  );

  const chartSeries = useMemo(
    () => query.data?.series.map((serie) => toChartSeries(serie, serie.isin, serie.name)) ?? [],
    [query.data],
  );

  return (
    <div>
      {missing.length > 0 && (
        <div className="banner warn banner--top">
          El enlace incluye fondos que ya no están disponibles: {missing.join(", ")}.
        </div>
      )}

      <div className="fund-grid">
        {slots.map((fund, index) => (
          <div key={index}>
            <span className="field-label">Fondo {index + 1}</span>
            <FundCombobox
              value={fund}
              onChange={(next) => setSlot(index, next)}
            />
          </div>
        ))}
        {slots.length < MAX_FUNDS && (
          <div>
            <span className="field-label" aria-hidden="true">&nbsp;</span>
            <button
              type="button"
              className="add-fund-btn add-fund-btn--slot"
              onClick={() => setSlots((prev) => [...prev, null])}
            >
              + Añadir fondo
            </button>
          </div>
        )}
      </div>

      {compared === null && selectedIsins.length === 0 && (
        <div className="banner notice">
          <span>Añade al menos un fondo para ver la comparación.</span>
          {example.length > 0 && (
            <button type="button" className="period-btn" onClick={showExample}>
              Ver ejemplo
            </button>
          )}
        </div>
      )}
      {compared === null && selectedIsins.length >= 1 && (
        <div className="banner">
          Presiona &apos;Comparar fondos&apos; para ver la comparación.
        </div>
      )}
      {compared !== null && canCompare && (
        <div className="banner">
          Hay cambios sin aplicar — presiona &apos;Comparar fondos&apos; para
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
        onClick={() => compare([...selectedIsins])}
      >
        Comparar fondos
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
                link={link}
                title={
                  query.data.resolved_from
                    ? `Comparativa desde ${query.data.resolved_from}`
                    : "Comparativa — histórico completo"
                }
              />
              <ContributionsSection
                items={asPortfolios.items}
                portfolios={asPortfolios.portfolios}
                rebalance="buy_and_hold"
                period={period}
                state={contributions}
                onChange={setContributions}
                allowPerItem={false}
                noun="fondo"
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
