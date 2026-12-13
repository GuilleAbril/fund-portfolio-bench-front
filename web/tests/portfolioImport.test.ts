// @vitest-environment jsdom
import { strToU8, zipSync } from "fflate";
import { describe, expect, test } from "vitest";

import { ImportFileError, parsePortfolios, readGrid } from "../src/services/portfolioImport";
import { formatNumber, round } from "../src/services/rounding";
import type { Fund, PortfolioImportResponse } from "../src/types";
import { readReference } from "./reference";

const { funds, cases } = readReference<{
  funds: Fund[];
  cases: { name: string; base64: string; expected: PortfolioImportResponse | { error: string } }[];
}>("imports.json");

async function importFile(data: Uint8Array): Promise<PortfolioImportResponse | { error: string }> {
  // El `Blob` de jsdom no tiene `arrayBuffer()`.
  const blob = { size: data.length, arrayBuffer: async () => data.slice().buffer } as Blob;
  try {
    return parsePortfolios(await readGrid(blob), funds);
  } catch (error) {
    if (error instanceof ImportFileError) return { error: error.message };
    throw error;
  }
}

test.each(cases)("$name", async ({ base64, expected }) => {
  expect(await importFile(Uint8Array.from(Buffer.from(base64, "base64")))).toEqual(expected);
});

const XLSX_ERROR = { error: "No se ha podido leer el archivo como Excel (.xlsx)." };
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const rels = (type: string, target: string) =>
  `<Relationships><Relationship Id="r1" Type="${REL}/${type}" Target="${target}"/></Relationships>`;

/** Libro mínimo con rutas distintas de las habituales. */
function book(sheetData: string, prolog = ""): Record<string, Uint8Array> {
  return {
    "_rels/.rels": strToU8(rels("officeDocument", "xl/workbook2.xml")),
    "xl/workbook2.xml": strToU8(
      `<workbook xmlns:r="${REL}"><sheets><sheet name="H" sheetId="1" r:id="r1"/></sheets></workbook>`,
    ),
    "xl/_rels/workbook2.xml.rels": strToU8(rels("worksheet", "/xl/worksheets/hoja.xml")),
    "xl/worksheets/hoja.xml": strToU8(
      `${prolog}<worksheet><sheetData>${sheetData}</sheetData></worksheet>`,
    ),
  };
}
const ROWS =
  '<row><c t="str"><v>Uno</v></c></row>' +
  `<row><c t="inlineStr"><is><r><t>${funds[0].isin}</t></r></is></c><c><v>100</v></c></row>`;

describe("xlsx no confiables", () => {
  test("libro mínimo, sin posiciones ni estilos", async () => {
    expect(await importFile(zipSync(book(ROWS)))).toMatchObject({
      portfolios: [{ name: "Uno", holdings: [{ fund: funds[0], weight: 100 }] }, {}, {}, {}, {}],
      issues: [],
    });
  });

  test("DTD y entidades", async () => {
    const dtd = '<!DOCTYPE x [<!ENTITY a "b">]>';
    expect(await importFile(zipSync(book(ROWS, dtd)))).toEqual(XLSX_ERROR);
  });

  test("bomba de descompresión, también con el tamaño falseado", async () => {
    const bomb = zipSync(book(`${ROWS}${" ".repeat(30_000_000)}`));
    expect(bomb.length).toBeLessThan(1_000_000);
    expect(await importFile(bomb)).toEqual(XLSX_ERROR);

    // Cabecera central (PK\x01\x02): tamaño descomprimido en el byte 24.
    const view = new DataView(bomb.buffer, bomb.byteOffset);
    for (let i = 0; i < bomb.length - 4; i++) {
      if (view.getUint32(i) === 0x504b0102 && view.getUint32(i + 24, true) > 1_000_000) {
        view.setUint32(i + 24, 5000, true);
      }
    }
    expect(await importFile(bomb)).toEqual(XLSX_ERROR);
  });

  test("más de 1 MB", async () => {
    expect(await importFile(new Uint8Array(1_000_001).fill(97))).toEqual({
      error: "El archivo es demasiado grande (máximo 1 MB).",
    });
  });
});

test("redondeo como el de referencia: empates exactos al par", () => {
  expect([0.125, 0.375, 2.675, 100, -0.125].map((x) => round(x, 2))).toEqual([
    0.12, 0.38, 2.67, 100, -0.12,
  ]);
  expect([30, 30.5, 99.99, 1234.5678].map(formatNumber)).toEqual(["30", "30,5", "99,99", "1234,57"]);
});
