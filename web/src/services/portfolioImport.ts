/**
 * Importación de carteras desde un archivo (.xlsx / .csv) o desde celdas pegadas.
 *
 * Formato (el de la plantilla): hasta 5 bloques de 2 columnas seguidos, uno por
 * cartera:
 *
 *   | Cartera 1             |       | Cartera 2                |       |
 *   | Fondo (ISIN o nombre) | Peso% | Fondo (ISIN o nombre)    | Peso% |  <- opcional
 *   | IE00B03HD191          | 70    | IE00B03HD191             | 40    |
 *   | ES0148019005          | 30    | Cobas Internacional FI C | 60    |
 *
 * - La primera fila con datos tiene los nombres de las carteras; la tabla puede
 *   empezar en cualquier celda. Solo se lee la primera hoja.
 * - Fondo: ISIN (también vale "Nombre - ISIN", como lo muestra la web) o nombre
 *   exacto sin distinguir mayúsculas ni tildes.
 * - Peso en %: `30`, `30,5`, `30 %` o celda con formato de porcentaje. Si todos
 *   los pesos de una cartera suman 1 se interpretan como fracciones.
 *
 * Lo que no se puede leer se devuelve vacío (`null`) junto con un aviso: la web
 * rellena lo demás y el usuario completa a mano lo que falte.
 */
import type {
  Fund,
  ImportedPortfolio,
  ImportIssue,
  PortfolioImportResponse,
} from "../types";
import { round, formatNumber } from "./rounding";

const MAX_PORTFOLIOS = 5;
const MAX_BYTES = 1_000_000;
export const MAX_ROWS = 1000;
export const MAX_COLS = 40;
const MAX_FIELD = 131_072;
const WEIGHT_TOLERANCE = 0.01; // la misma que el formulario para "suma 100 %"

/** El archivo no se puede leer (formato no soportado, dañado...). */
export class ImportFileError extends Error {}

export interface Cell {
  value: string | number | null;
  /** Número con formato de porcentaje (0,3 => 30 %). */
  percent?: boolean;
}

export type Grid = Cell[][];

const EMPTY: Cell = { value: null };

export function textCell(text: string): Cell {
  return { value: text.trim() || null };
}

// --- Lectura del archivo a una rejilla de celdas ---

/** Convierte un .xlsx, un .csv o texto pegado en una rejilla. */
export async function readGrid(content: Blob | string): Promise<Grid> {
  const blob = typeof content === "string" ? new Blob([content]) : content;
  if (blob.size > MAX_BYTES) {
    throw new ImportFileError("El archivo es demasiado grande (máximo 1 MB).");
  }
  const data = new Uint8Array(await blob.arrayBuffer());
  const startsWith = (...bytes: number[]) => bytes.every((byte, i) => data[i] === byte);

  if (data.every((byte) => byte === 32 || (byte >= 9 && byte <= 13))) {
    throw new ImportFileError("El archivo está vacío.");
  }
  if (startsWith(0x50, 0x4b)) {
    const head = new TextDecoder("latin1").decode(data.subarray(0, 200));
    if (head.includes("application/vnd.oasis.opendocument")) {
      throw new ImportFileError(
        "Los archivos .ods no se admiten: guárdalo como .xlsx o .csv.",
      );
    }
    const { readXlsx } = await import("./xlsx");
    try {
      return readXlsx(data);
    } catch {
      throw new ImportFileError("No se ha podido leer el archivo como Excel (.xlsx).");
    }
  }
  if (startsWith(0xd0, 0xcf, 0x11, 0xe0)) {
    throw new ImportFileError("El formato .xls antiguo no se admite: guárdalo como .xlsx.");
  }
  return readText(decode(data));
}

function decode(data: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    text = new TextDecoder("windows-1252").decode(data);
  }
  const head = text.trimStart().slice(0, 500);
  if (head.startsWith("{") && (head.includes("doc_id") || head.includes("docs.google.com"))) {
    throw new ImportFileError(
      "Es un acceso directo de Google Sheets (.gsheet), no la hoja. En Sheets usa " +
        "Archivo → Descargar → Microsoft Excel (.xlsx), o copia las celdas y pégalas.",
    );
  }
  return text;
}

/** CSV (`;` o `,`) o TSV, que es lo que copian Excel y Google Sheets. */
function readText(text: string): Grid {
  const sample = text.slice(0, 5000);
  const delimiter = sample.includes("\t") ? "\t" : sample.includes(";") ? ";" : ",";
  return parseCsv(text, delimiter).map((row) => row.slice(0, MAX_COLS).map(textCell));
}

/** Primeras `MAX_ROWS` filas. Las comillas solo cuentan al principio del campo. */
function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  while (i < text.length && rows.length < MAX_ROWS) {
    let field = "";
    if (text[i] === '"') {
      i++;
      while (i < text.length) {
        const quote = text.indexOf('"', i);
        if (quote === -1) {
          field += text.slice(i);
          i = text.length;
        } else if (text[quote + 1] === '"') {
          field += text.slice(i, quote + 1);
          i = quote + 2;
        } else {
          field += text.slice(i, quote);
          i = quote + 1;
          break;
        }
      }
    }
    const start = i;
    while (i < text.length && !(text[i] === delimiter || text[i] === "\n" || text[i] === "\r")) i++;
    field += text.slice(start, i);
    if (field.length > MAX_FIELD) {
      throw new ImportFileError("No se ha podido leer el texto como tabla.");
    }
    row.push(field);
    if (text[i] === delimiter) {
      i++;
      if (i < text.length) continue;
      row.push("");
    } else {
      if (text[i] === "\r") i++;
      if (text[i] === "\n") i++;
    }
    rows.push(row);
    row = [];
  }
  return rows;
}

// --- Interpretación de la rejilla ---

/** Minúsculas, sin tildes y con espacios simples (para comparar nombres). */
function normalize(text: string): string {
  return text.normalize("NFKD").replace(/\p{Mn}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
}

function cellText({ value }: Cell): string | null {
  return typeof value === "number" ? formatNumber(value) : value;
}

/** Búsqueda de fondos del catálogo por ISIN o nombre normalizado. */
class FundIndex {
  private readonly byIsin: Map<string, Fund>;
  private readonly byName = new Map<string, Fund[]>();

  constructor(funds: Fund[]) {
    this.byIsin = new Map(funds.map((fund) => [fund.isin.toUpperCase(), fund]));
    for (const fund of funds) {
      const name = normalize(fund.name);
      const same = this.byName.get(name);
      if (same) same.push(fund);
      else this.byName.set(name, [fund]);
    }
  }

  /** El fondo, o el problema por el que no se puede saber cuál es. */
  resolve(text: string): Fund | string {
    const isins =
      text
        .toUpperCase()
        .match(/(?<![\p{L}\p{N}_])[A-Z]{2}[A-Z0-9]{9}[0-9](?![\p{L}\p{N}_])/gu) ?? [];
    for (const isin of isins) {
      const fund = this.byIsin.get(isin);
      if (fund) return fund;
    }
    const matches = this.byName.get(normalize(text)) ?? [];
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) {
      const options = matches.slice(0, 4).map((fund) => fund.isin);
      return `hay varios fondos llamados «${text}» (${options.join(", ")}): usa el ISIN`;
    }
    if (isins.length > 0) return `el ISIN ${isins[0]} no está en los fondos disponibles`;
    const suggestions = this.suggest(text).map((fund) => `${fund.name} - ${fund.isin}`);
    return (
      `no se encuentra el fondo «${text}» en los fondos disponibles` +
      (suggestions.length > 0 ? ` (¿quizás ${suggestions.join("; ")}?)` : "")
    );
  }

  private suggest(text: string): Fund[] {
    const words = normalize(text).split(" ").filter(Boolean);
    if (words.length === 0) return [];
    return [...this.byName]
      .filter(([name]) => words.every((word) => name.includes(word)))
      .flatMap(([, funds]) => funds)
      .slice(0, 3);
  }
}

interface Weight {
  weight: number | null;
  problem?: string;
  /** Escrito sin "%": permite leer fracciones. */
  plain: boolean;
}

function parseWeight({ value, percent }: Cell): Weight {
  if (typeof value === "number") {
    return percent ? { weight: value * 100, plain: false } : { weight: value, plain: true };
  }
  const text = value ?? "";
  let compact = text.replace(/[  ]/g, "");
  const hasPercent = compact.endsWith("%");
  compact = compact.replace(/%+$/, "");
  // Coma decimal española (los pesos no llevan miles).
  if (compact.includes(",")) compact = compact.replaceAll(".", "").replaceAll(",", ".");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(compact) || !Number.isFinite(Number(compact))) {
    return { weight: null, problem: `el peso «${text}» no es un número`, plain: false };
  }
  return { weight: Number(compact), plain: !hasPercent };
}

interface Row extends Weight {
  rowNumber: number;
  fund: Fund | null;
  problems: string[];
}

function parseRows(grid: Grid, header: number, col: number, index: FundIndex): Row[] {
  const rows: Row[] = [];
  const seen = new Map<string, number>();
  for (let i = header + 1; i < grid.length; i++) {
    const fundCell = grid[i][col] ?? EMPTY;
    const weightCell = grid[i][col + 1] ?? EMPTY;
    let fundText = cellText(fundCell);
    if (fundText !== null && /^[\s.\-_*…–—]*$/.test(fundText)) fundText = null; // relleno: "..."
    if (fundText === null && weightCell.value === null) continue;
    // Fila de cabecera "Fondo | Peso %".
    if (typeof weightCell.value === "string" && normalize(weightCell.value).includes("peso")) {
      continue;
    }

    const rowNumber = i + 1;
    const problems: string[] = [];
    let fund: Fund | null = null;
    if (fundText === null) {
      problems.push("hay un peso sin fondo");
    } else {
      const found = index.resolve(fundText);
      if (typeof found === "string") {
        problems.push(found);
      } else if (seen.has(found.isin)) {
        problems.push(`el fondo ${found.isin} ya aparece en la fila ${seen.get(found.isin)}`);
      } else {
        seen.set(found.isin, rowNumber);
        fund = found;
      }
    }
    const weight: Weight =
      weightCell.value === null
        ? { weight: null, problem: "falta el peso", plain: false }
        : parseWeight(weightCell);
    if (weight.problem) problems.push(weight.problem);
    rows.push({ rowNumber, fund, problems, ...weight });
  }
  return rows;
}

const sumWeights = (rows: Row[]) => rows.reduce((sum, row) => sum + (row.weight ?? 0), 0);

function parseBlock(
  grid: Grid,
  header: number,
  col: number,
  slot: number,
  index: FundIndex,
  issues: ImportIssue[],
): ImportedPortfolio {
  const name =
    cellText(grid[header][col] ?? EMPTY) ||
    cellText(grid[header][col + 1] ?? EMPTY) ||
    `Cartera ${slot + 1}`;
  const rows = parseRows(grid, header, col, index);

  const weighted = rows.filter((row) => row.weight !== null);
  // 0,6 / 0,4 sin formato de porcentaje => fracciones: 60 / 40.
  const fractions =
    weighted.length > 0 &&
    weighted.every((row) => row.plain && row.weight! >= 0 && row.weight! <= 1) &&
    Math.abs(sumWeights(weighted) - 1) <= 1e-4;
  for (const row of weighted) {
    const weight = fractions ? row.weight! * 100 : row.weight!;
    if (weight >= 0 && weight <= 100) {
      row.weight = round(weight, 4);
    } else {
      row.problems.push(`el peso ${formatNumber(weight)} % está fuera del rango 0-100`);
      row.weight = null;
    }
  }

  const holdings = rows.map((row) => {
    const issue = row.problems.join("; ") || null;
    if (issue) issues.push({ portfolio: name, message: `Fila ${row.rowNumber}: ${issue}.` });
    return { fund: row.fund, weight: row.weight, issue };
  });

  if (rows.length > 0 && rows.every((row) => row.weight !== null)) {
    const total = sumWeights(rows);
    if (Math.abs(total - 100) > WEIGHT_TOLERANCE) {
      issues.push({
        portfolio: name,
        message: `Los pesos suman ${formatNumber(total)} % (deben sumar 100 %).`,
      });
    }
  }
  return { name, holdings };
}

/** Interpreta la rejilla en formato de bloques y la cruza con el catálogo. */
export function parsePortfolios(grid: Grid, funds: Fund[]): PortfolioImportResponse {
  const issues: ImportIssue[] = [];
  const portfolios: ImportedPortfolio[] = Array.from({ length: MAX_PORTFOLIOS }, (_, i) => ({
    name: `Cartera ${i + 1}`,
    holdings: [],
  }));

  const used = grid.flatMap((row, i) =>
    row.flatMap((cell, col) => (cell.value !== null ? [{ i, col }] : [])),
  );
  if (used.length === 0) {
    issues.push({ portfolio: null, message: "El archivo está vacío." });
    return { portfolios, issues };
  }
  const header = used[0].i;
  const columns = used.map(({ col }) => col);
  const firstCol = Math.min(...columns);
  const blocks = Math.floor((Math.max(...columns) - firstCol) / 2) + 1;
  if (blocks > MAX_PORTFOLIOS) {
    issues.push({
      portfolio: null,
      message: `El archivo tiene ${blocks} carteras: solo se cargan las ${MAX_PORTFOLIOS} primeras.`,
    });
  }
  const index = new FundIndex(funds);
  for (let slot = 0; slot < Math.min(blocks, MAX_PORTFOLIOS); slot++) {
    portfolios[slot] = parseBlock(grid, header, firstCol + 2 * slot, slot, index, issues);
  }

  if (portfolios.every((portfolio) => portfolio.holdings.length === 0)) {
    issues.push({
      portfolio: null,
      message:
        "No se ha encontrado ningún fondo. Revisa que siga el formato de la " +
        "plantilla: nombre de la cartera arriba y, debajo, pares fondo | peso.",
    });
  }
  return { portfolios, issues };
}
