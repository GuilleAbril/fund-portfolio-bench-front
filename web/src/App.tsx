import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import { fundsQuery } from "./api/client";
import { AvailableFundsTab } from "./components/AvailableFundsTab";
import { CompareFundsTab } from "./components/CompareFundsTab";
import { ComparePortfoliosTab } from "./components/ComparePortfoliosTab";
import { Footer } from "./components/Footer";
import { readLink } from "./utils/link";

type Tab = "funds" | "portfolios" | "available";

const TABS: { id: Tab; label: string }[] = [
  { id: "funds", label: "Comparar Fondos" },
  { id: "portfolios", label: "Comparar Carteras" },
  { id: "available", label: "Fondos Disponibles" },
];

/** Lo que pide el enlace con el que se ha entrado. `id` cambia con cada enlace. */
const openLink = (id: number) => ({ id, view: readLink(location.hash) });

export default function App() {
  const [opened, setOpened] = useState(() => openLink(0));
  const [tab, setTab] = useState<Tab>(opened.view?.tab ?? "funds");
  /** Enlace (`#…`) a la comparación de cada pestaña; vacío si no hay ninguna. */
  const [fundsLink, setFundsLink] = useState("");
  const [portfoliosLink, setPortfoliosLink] = useState("");
  const catalog = useQuery(fundsQuery);

  // Un enlace trae solo ISIN: hace falta el catálogo para saber qué fondos son.
  const { view } = opened;
  const ready = view === null || catalog.data !== undefined;

  // Pegar otro enlace con la web ya abierta no recarga la página.
  useEffect(() => {
    function onHashChange() {
      const next = readLink(location.hash);
      if (!next) return;
      setOpened(({ id }) => ({ id: id + 1, view: next }));
      setTab(next.tab);
    }
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  // La dirección es siempre la de la comparación que se ve. `replaceState` no
  // dispara `hashchange` ni llena el historial.
  const link = tab === "funds" ? fundsLink : tab === "portfolios" ? portfoliosLink : "";
  useEffect(() => {
    if (ready) history.replaceState(null, "", link || location.pathname + location.search);
  }, [ready, link, opened]);

  const onFundsLink = useCallback((next: string) => setFundsLink(next), []);
  const onPortfoliosLink = useCallback((next: string) => setPortfoliosLink(next), []);

  return (
    <div className="app">
      <header className="app-header">
        <h1>Fund Portfolio Bench</h1>
        <p className="subtitle">
          Compara fondos y carteras de fondos de inversión
        </p>
      </header>

      <nav className="tabs">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`tab ${tab === item.id ? "active" : ""}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {/* Las tres pestañas se mantienen montadas: cambiar de pestaña conserva
          la comparación y el estado de cada una. */}
      {ready ? (
        <main key={opened.id}>
          <div hidden={tab !== "funds"}>
            <CompareFundsTab
              shared={view?.tab === "funds" ? view : null}
              catalog={catalog.data}
              onLink={onFundsLink}
            />
          </div>
          <div hidden={tab !== "portfolios"}>
            <ComparePortfoliosTab
              shared={view?.tab === "portfolios" ? view : null}
              catalog={catalog.data}
              onLink={onPortfoliosLink}
            />
          </div>
          <div hidden={tab !== "available"}>
            <AvailableFundsTab />
          </div>
        </main>
      ) : catalog.isError ? (
        <div className="banner error">
          No se ha podido abrir la comparación del enlace. Comprueba tu conexión y recarga la
          página.
        </div>
      ) : (
        <div className="banner">Abriendo la comparación…</div>
      )}

      <Footer funds={catalog.data} />
    </div>
  );
}
