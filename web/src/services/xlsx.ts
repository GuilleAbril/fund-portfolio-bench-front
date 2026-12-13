/**
 * Lector mínimo de .xlsx: valores de la primera hoja y si su formato es de
 * porcentaje. Se carga solo al importar un Excel.
 *
 * El archivo no es de confianza: se limita lo que puede ocupar descomprimido
 * (un .zip pequeño puede expandirse a gigas) y no se admiten DTD ni entidades.
 */
import { unzipSync } from "fflate";

import { MAX_COLS, MAX_ROWS, textCell, type Cell, type Grid } from "./portfolioImport";

const MAX_UNZIPPED_BYTES = 20_000_000;
const MS_PER_DAY = 86_400_000;

/** Formatos que Excel no escribe en el archivo, solo su número. */
const PERCENT_FORMATS = [9, 10];
const DATE_FORMATS = [14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47];

type Format = "percent" | "date" | null;

function createPackage(data: Uint8Array) {
  let unzipped = 0;

  /** XML de una parte del paquete, o `null` si no está. */
  function read(path: string): Document | null {
    const parts = unzipSync(data, {
      filter: ({ name, originalSize }) => {
        if (name !== path) return false;
        unzipped += originalSize;
        if (unzipped > MAX_UNZIPPED_BYTES) throw new Error("Demasiado grande al descomprimir");
        return true;
      },
    });
    if (!parts[path]) return null;
    const xml = new TextDecoder().decode(parts[path]);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("XML con DTD");
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    if (parsed.getElementsByTagName("parsererror").length > 0) throw new Error("XML dañado");
    return parsed;
  }

  function readRequired(path: string): Document {
    const parsed = read(path);
    if (!parsed) throw new Error(`Falta ${path}`);
    return parsed;
  }

  return { read, readRequired };
}

const elements = (parent: Document | Element, name: string): Element[] =>
  Array.from(parent.getElementsByTagNameNS("*", name));

const child = (parent: Element, name: string): Element | undefined =>
  Array.from(parent.children).find((element) => element.localName === name);

/** Texto de `<si>` / `<is>`: directo o por trozos con formato, sin la fonética. */
function richText(parent: Element): string {
  return Array.from(parent.children)
    .map((element) => (element.localName === "r" ? child(element, "t") : element))
    .filter((element) => element?.localName === "t")
    .map((element) => element!.textContent)
    .join("");
}

interface Relationship {
  id: string | null;
  type: string;
  path: string;
}

/** Partes a las que apunta un `.rels`; `base` es la carpeta de quien las cita. */
function readRelationships(rels: Document, base: string): Relationship[] {
  return elements(rels, "Relationship").map((rel) => ({
    id: rel.getAttribute("Id"),
    type: rel.getAttribute("Type")?.split("/").pop() ?? "",
    path: new URL(rel.getAttribute("Target") ?? "", `file:///${base}`).pathname.slice(1),
  }));
}

/** Ruta de la primera hoja de cálculo del libro. */
function firstSheetPath(workbook: Document, rels: Relationship[]): string {
  for (const sheet of elements(workbook, "sheet")) {
    const id = Array.from(sheet.attributes).find(
      (attribute) => attribute.localName === "id" && attribute.prefix,
    );
    const rel = rels.find((r) => r.type === "worksheet" && r.id === id?.value);
    if (rel) return rel.path;
  }
  throw new Error("El libro no tiene hojas");
}

/** Formato de cada estilo de celda (`s="n"` en la hoja). */
function readFormats(styles: Document | null): Format[] {
  if (!styles) return [];
  const custom = new Map(
    elements(styles, "numFmt").map((format) => [
      Number(format.getAttribute("numFmtId")),
      format.getAttribute("formatCode") ?? "",
    ]),
  );
  const [cellFormats] = elements(styles, "cellXfs");
  return Array.from(cellFormats?.children ?? []).map((style) => {
    const id = Number(style.getAttribute("numFmtId"));
    const code = custom.get(id);
    if (code === undefined) {
      return PERCENT_FORMATS.includes(id) ? "percent" : DATE_FORMATS.includes(id) ? "date" : null;
    }
    // Sin textos entre comillas ni colores: lo que queda con d/m/y/h/s es una fecha.
    const positive = code
      .split(";")[0]
      .replace(/".*?"|\[(?!hh?\]|mm?\]|ss?\])[^\]]*\]/g, "");
    if (/(?<![_\\])[dmhys]/i.test(positive)) return "date";
    return code.includes("%") ? "percent" : null;
  });
}

/** Fecha de Excel (días desde 1899-12-30, o 1904-01-01) como texto. */
function dateText(serial: number, since1904: boolean): string {
  const epoch = since1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const day = !since1904 && serial >= 1 && serial < 60 ? serial + 1 : serial;
  const date = new Date(epoch + Math.round(day * MS_PER_DAY));
  if (Number.isNaN(date.getTime())) return "#VALUE!";
  const [dayText, time] = date.toISOString().split("T");
  return serial >= 0 && serial < 1 ? time.slice(0, 8) : `${dayText} ${time.slice(0, 8)}`;
}

/** "AB12" -> columna 27 (desde 0). */
function columnIndex(reference: string): number {
  let column = 0;
  for (const letter of /^[A-Z]+/i.exec(reference)?.[0].toUpperCase() ?? "") {
    column = column * 26 + letter.charCodeAt(0) - 64;
  }
  return column - 1;
}

export function readXlsx(data: Uint8Array): Grid {
  const { read, readRequired } = createPackage(data);
  const root = readRelationships(readRequired("_rels/.rels"), "");
  const workbookPath = root.find(({ type }) => type === "officeDocument")?.path ?? "";
  const workbook = readRequired(workbookPath);
  const [, folder, file] = /^(.*\/)?([^/]*)$/.exec(workbookPath)!;
  const base = folder ?? "";
  const rels = readRelationships(readRequired(`${base}_rels/${file}.rels`), base);
  const readPart = (type: string) => {
    const rel = rels.find((r) => r.type === type);
    return rel ? read(rel.path) : null;
  };

  const sheet = readRequired(firstSheetPath(workbook, rels));
  const strings = readPart("sharedStrings");
  const sharedStrings = strings ? elements(strings, "si").map(richText) : [];
  const formats = readFormats(readPart("styles"));
  const since1904 = ["1", "true"].includes(
    elements(workbook, "workbookPr")[0]?.getAttribute("date1904") ?? "",
  );

  function readCell(cell: Element): Cell {
    const type = cell.getAttribute("t") ?? "n";
    if (type === "inlineStr") {
      const inline = child(cell, "is");
      return textCell(inline ? richText(inline) : "");
    }
    const raw = child(cell, "v")?.textContent;
    if (!raw) return { value: null };
    if (type === "s") {
      const text = sharedStrings[Number(raw)];
      if (text === undefined) throw new Error("Texto compartido inexistente");
      return textCell(text);
    }
    if (type === "b") return { value: raw === "1" ? "True" : "False" };
    if (type !== "n") return textCell(raw);
    const value = Number(raw);
    if (Number.isNaN(value)) throw new Error(`Número no válido: ${raw}`);
    const format = formats[Number(cell.getAttribute("s") ?? 0)] ?? null;
    if (format === "date") return { value: dateText(value, since1904) };
    return { value, percent: format === "percent" };
  }

  const grid: Grid = [];
  let rowNumber = 0;
  for (const row of elements(sheet, "row")) {
    rowNumber = Number(row.getAttribute("r") ?? rowNumber + 1);
    if (!(rowNumber >= 1 && rowNumber <= MAX_ROWS)) break;
    const cells: Cell[] = [];
    let column = -1;
    for (const cell of Array.from(row.children)) {
      const reference = cell.getAttribute("r");
      column = reference ? columnIndex(reference) : column + 1;
      if (column >= 0 && column < MAX_COLS) cells[column] = readCell(cell);
    }
    while (grid.length < rowNumber) grid.push([]);
    grid[rowNumber - 1] = Array.from(cells, (cell) => cell ?? { value: null });
  }
  return grid;
}
