import type { PortfolioInput } from "../services/portfolio";

interface Props {
  saved: PortfolioInput[];
  onLoad: (portfolio: PortfolioInput) => void;
  onDelete: (portfolio: PortfolioInput) => void;
}

/** Carteras guardadas en este navegador: clic para cargarlas en el formulario. */
export function SavedPortfolios({ saved, onLoad, onDelete }: Props) {
  if (saved.length === 0) return null;
  return (
    <div className="saved-bar">
      <span className="import-label">Mis carteras:</span>
      {saved.map((portfolio) => (
        <span key={portfolio.name} className="saved-item">
          <button
            type="button"
            className="period-btn"
            title="Cargar esta cartera"
            onClick={() => onLoad(portfolio)}
          >
            {portfolio.name || "(sin nombre)"}
          </button>
          <button
            type="button"
            className="holding-remove"
            title={`Borrar «${portfolio.name}» de las guardadas`}
            aria-label={`Borrar «${portfolio.name}» de las guardadas`}
            onClick={() => onDelete(portfolio)}
          >
            ✕
          </button>
        </span>
      ))}
      <span className="import-hint">Solo están en este navegador.</span>
    </div>
  );
}
