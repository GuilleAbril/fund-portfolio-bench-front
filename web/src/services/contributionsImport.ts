/**
 * Aportaciones puntuales pegadas desde Excel / Sheets (o escritas): una por fila,
 *
 *   fecha        importe     fondo (opcional)
 *   15/03/2020   5.000       IE00B03HD191
 *   2021-01-04   1000,50
 *
 * - Fecha: DD/MM/AAAA (también con `-` o `.`) o AAAA-MM-DD.
 * - Importe: `5000`, `5.000`, `5.000,50`, `1000.5` o con `€`.
 * - Fondo: ISIN o nombre de un fondo de la cartera. Vacío = según los pesos.
 * - Columnas separadas por tabuladores (lo que copia una hoja de cálculo), `;` o espacios.
 * - Una primera fila que no sea una aportación se toma como cabecera y se salta.
 */
import type { Fund } from "../types";
import type { OneOffContribution } from "./contributions";
import { toDay, toIso } from "./periods";

export interface OneOffImport {
  items: OneOffContribution[];
  /** Filas que no se han podido leer, con el motivo. */
  issues: string[];
}

const MAX_LINES = 1000;

const normalize = (text: string) =>
  text.normalize("NFKD").replace(/\p{Mn}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");

export function parseDate(text: string): string | null {
  const value = text.trim();
  let iso: string | null = null;
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
  if (dmy) iso = `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  else if (/^\d{4}-\d{2}-\d{2}$/.test(value)) iso = value;
  if (!iso) return null;
  try {
    return toIso(toDay(iso)) === iso ? iso : null;
  } catch {
    return null;
  }
}

/** Importe en euros; `null` si no es un número. */
export function parseAmount(text: string): number | null {
  let compact = text.replace(/[\s  €]/g, "").replace(/eur$/i, "");
  if (compact.includes(",")) {
    // Coma decimal: los puntos son de miles.
    compact = compact.replaceAll(".", "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(compact)) {
    compact = compact.replaceAll(".", "");
  }
  if (!/^\d+(\.\d+)?$/.test(compact)) return null;
  const amount = Number(compact);
  return Number.isFinite(amount) ? amount : null;
}

function splitLine(line: string): string[] {
  if (line.includes("\t")) return line.split("\t");
  if (line.includes(";")) return line.split(";");
  const [date = "", amount = "", ...rest] = line.trim().split(/\s+/);
  return [date, amount, rest.join(" ")];
}

/** `funds`: los de la cartera; vacío si las aportaciones solo pueden ir según los pesos. */
export function parseOneOffs(text: string, funds: Pick<Fund, "isin" | "name">[]): OneOffImport {
  const items: OneOffContribution[] = [];
  const issues: string[] = [];
  const lines = text.split(/\r?\n/).slice(0, MAX_LINES);
  let seen = false;
  lines.forEach((line, index) => {
    if (!line.trim()) return;
    const [dateText = "", amountText = "", fundText = ""] = splitLine(line).map((cell) => cell.trim());
    const date = parseDate(dateText);
    const amount = parseAmount(amountText);
    const first = !seen;
    seen = true;
    if (!date || amount === null) {
      // Cabecera.
      if (first && !date) return;
      issues.push(
        `Fila ${index + 1}: ${!date ? `la fecha «${dateText}» no se entiende` : `el importe «${amountText}» no es un número`}`,
      );
      return;
    }
    if (amount <= 0) {
      issues.push(`Fila ${index + 1}: el importe tiene que ser mayor que 0`);
      return;
    }
    let isin: string | null = null;
    if (fundText) {
      const fund = findFund(fundText, funds);
      if (fund) isin = fund.isin;
      else
        issues.push(
          funds.length === 0
            ? `Fila ${index + 1}: con el mismo plan para todas, cada aportación va según los pesos`
            : `Fila ${index + 1}: «${fundText}» no es un fondo de la cartera; va según los pesos`,
        );
    }
    items.push({ date, amount, isin });
  });
  return { items, issues };
}

function findFund<F extends Pick<Fund, "isin" | "name">>(text: string, funds: F[]): F | null {
  const upper = text.toUpperCase();
  const byIsin = funds.find(({ isin }) => upper.includes(isin.toUpperCase()));
  if (byIsin) return byIsin;
  const name = normalize(text);
  const byName = funds.filter((fund) => normalize(fund.name) === name);
  return byName.length === 1 ? byName[0] : null;
}
