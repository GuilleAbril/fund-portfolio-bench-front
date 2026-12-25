/**
 * Lectura de los ficheros de datos exportados:
 *
 *   version.json                {"version": "<v>"}
 *   <v>/catalog.json            todos los fondos
 *   <v>/featured.json           ISIN destacados
 *   <v>/funds/<ISIN>.json       serie de un fondo
 *   <v>/plantilla_carteras.xlsx
 *
 * Al publicar datos nuevos desaparece la carpeta de la versión anterior. Si eso
 * pasa con la web abierta, un 404 hace releer `version.json` y reintentar una vez.
 */
import type { FundData } from "../services/comparison";
import { toDay, type Series } from "../services/periods";
import type { Fund } from "../types";

const BASE_URL = (import.meta.env.VITE_DATA_URL || "/data").replace(/\/+$/, "");

class NotFoundError extends Error {}

interface FundFile {
  isin: string;
  start: string;
  /** Días naturales desde la observación anterior (la primera, 0). */
  gaps: number[];
  tr: number[];
}

let version: string | null = null;
let readingVersion: Promise<string> | null = null;
/** Ficheros ya pedidos de la versión actual. */
const files = new Map<string, Promise<unknown>>();

async function request(path: string, cache: RequestCache = "default"): Promise<Response> {
  const response = await fetch(`${BASE_URL}/${path}`, { cache });
  if (response.status === 404) throw new NotFoundError(path);
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${path}`);
  return response;
}

async function readVersion(): Promise<string> {
  const response = await request("version.json", "no-cache");
  return ((await response.json()) as { version: string }).version;
}

async function currentVersion(refresh = false): Promise<string> {
  if (version !== null && !refresh) return version;
  readingVersion ??= readVersion().finally(() => (readingVersion = null));
  const latest = await readingVersion;
  if (latest !== version) {
    version = latest;
    files.clear();
  }
  return latest;
}

/** Ejecuta `load` con la versión actual y, si da 404 y hay otra nueva, con esa. */
async function withVersion<T>(load: (version: string) => Promise<T>): Promise<T> {
  const used = await currentVersion();
  try {
    return await load(used);
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
    const latest = await currentVersion(true);
    if (latest === used) throw error;
    return load(latest);
  }
}

function getJson<T>(path: string): Promise<T> {
  let file = files.get(path);
  if (!file) {
    file = request(path).then((response) => response.json());
    files.set(path, file);
    file.catch(() => files.delete(path));
  }
  return file as Promise<T>;
}

function parseSeries({ isin, start, gaps, tr }: FundFile): Series {
  if (gaps.length !== tr.length) throw new Error(`Serie dañada: ${isin}`);
  let day = toDay(start);
  return { days: gaps.map((gap) => (day += gap)), values: tr };
}

export function loadCatalog(): Promise<Fund[]> {
  return withVersion((v) => getJson<Fund[]>(`${v}/catalog.json`));
}

/** Como `loadCatalog`, pero comprobando antes si se han publicado datos nuevos. */
export async function refreshCatalog(): Promise<Fund[]> {
  await currentVersion(true);
  return loadCatalog();
}

/** Días sin datos nuevos a partir de los cuales un fondo deja de estar entre los destacados. */
const FEATURED_MAX_AGE_DAYS = 30;

/** Destacados, sin los que han dejado de tener datos (fondos fusionados o liquidados). */
export function loadFeatured(): Promise<Fund[]> {
  return withVersion(async (v) => {
    const [funds, isins] = await Promise.all([
      getJson<Fund[]>(`${v}/catalog.json`),
      getJson<string[]>(`${v}/featured.json`),
    ]);
    const byIsin = new Map(funds.map((fund) => [fund.isin, fund]));
    const lastDays = funds.flatMap(({ end_date }) => (end_date ? toDay(end_date) : []));
    const oldest = lastDays.reduce((a, b) => Math.max(a, b), 0) - FEATURED_MAX_AGE_DAYS;
    return isins
      .flatMap((isin) => byIsin.get(isin) ?? [])
      .filter(({ end_date }) => !end_date || toDay(end_date) >= oldest);
  });
}

/**
 * Fondos con su serie, todos de la misma versión de los datos. Los que ya no
 * están en el catálogo no salen.
 */
export function loadFunds(isins: string[]): Promise<Map<string, FundData>> {
  return withVersion(async (v) => {
    const wanted = new Set(isins);
    const catalog = await getJson<Fund[]>(`${v}/catalog.json`);
    const funds = await Promise.all(
      catalog
        .filter(({ isin }) => wanted.has(isin))
        .map(async ({ isin, name }) => {
          const file = await getJson<FundFile>(`${v}/funds/${isin}.json`);
          return { isin, name, ...parseSeries(file) };
        }),
    );
    return new Map(funds.map((fund) => [fund.isin, fund]));
  });
}

export function loadTemplate(): Promise<Blob> {
  return withVersion(async (v) => (await request(`${v}/plantilla_carteras.xlsx`)).blob());
}
