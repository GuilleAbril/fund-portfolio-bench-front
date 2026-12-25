import type { Fund } from "../types";
import { formatDate } from "../utils/format";

/** Fecha de los datos y avisos. */
export function Footer({ funds }: { funds: Fund[] | undefined }) {
  const latest = funds?.reduce((max, { end_date }) => (end_date && end_date > max ? end_date : max), "");
  return (
    <footer className="app-footer">
      {latest && (
        <p>
          Último dato: {formatDate(latest)}. La fecha de cada fondo está en «Fondos Disponibles».
        </p>
      )}
      <p>Datos recopilados de fuentes públicas; pueden contener errores.</p>
      <p>
        Las rentabilidades ya descuentan las comisiones de gestión y depósito, pero no las de
        suscripción o reembolso. Rentabilidades pasadas no garantizan rentabilidades futuras.
      </p>
    </footer>
  );
}
