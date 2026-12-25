import { beforeEach, expect, test, vi } from "vitest";

const ISIN = "ZZ0000000001";
const OTHER = "ZZ0000000002";

/** Servidor de datos simulado: ruta -> contenido. */
let files: Record<string, unknown>;
let requests: string[];

function publish(version: string, level: number, isins = [ISIN, OTHER]) {
  files = {
    "/data/version.json": { version },
    [`/data/${version}/catalog.json`]: isins.map((isin) => ({ isin, name: `${isin} ${version}` })),
    [`/data/${version}/featured.json`]: [...isins].reverse(),
  };
  for (const isin of isins) {
    files[`/data/${version}/funds/${isin}.json`] = {
      isin,
      start: "2024-02-28",
      gaps: [0, 1, 1],
      tr: [level, level, level],
    };
  }
}

async function freshStore() {
  vi.resetModules();
  return import("../src/data/store");
}

beforeEach(() => {
  requests = [];
  vi.stubGlobal("fetch", async (url: string) => {
    requests.push(url);
    return url in files ? Response.json(files[url]) : new Response(null, { status: 404 });
  });
});

test("descarga cada fichero una sola vez", async () => {
  publish("v1", 10);
  const store = await freshStore();
  await Promise.all([store.refreshCatalog(), store.loadFeatured()]);
  const funds = await store.loadFunds([ISIN, ISIN]);
  await store.loadFunds([ISIN]);
  expect([...funds.keys()]).toEqual([ISIN]);
  expect(funds.get(ISIN)).toMatchObject({ days: [19781, 19782, 19783], values: [10, 10, 10] });
  expect((await store.loadFeatured()).map((fund) => fund.isin)).toEqual([OTHER, ISIN]);
  expect(requests.sort()).toEqual([
    "/data/v1/catalog.json",
    "/data/v1/featured.json",
    `/data/v1/funds/${ISIN}.json`,
    "/data/version.json",
  ]);
});

test("si se publican datos con la web abierta, no mezcla versiones", async () => {
  publish("v1", 10);
  const store = await freshStore();
  await store.loadFunds([ISIN]);
  publish("v2", 20);
  const funds = await store.loadFunds([ISIN, OTHER]); // ISIN ya estaba en memoria
  expect([...funds.values()].map((fund) => fund.values[0])).toEqual([20, 20]);
});

test("un fondo retirado no sale", async () => {
  publish("v1", 10);
  const store = await freshStore();
  await store.refreshCatalog();
  publish("v2", 20, [OTHER]);
  expect([...(await store.loadFunds([ISIN, OTHER])).keys()]).toEqual([OTHER]);
});

test("un fichero que falta da error y se puede reintentar", async () => {
  publish("v1", 10);
  const path = `/data/v1/funds/${ISIN}.json`;
  const { [path]: fund, ...rest } = files;
  files = rest;
  const store = await freshStore();
  await expect(store.loadFunds([ISIN])).rejects.toThrow();
  files = { ...rest, [path]: fund };
  expect((await store.loadFunds([ISIN])).size).toBe(1);
});

test("un destacado que ya no recibe datos no sale", async () => {
  publish("v1", 10);
  files["/data/v1/catalog.json"] = [
    { isin: ISIN, name: "Al día", end_date: "2026-12-23" },
    { isin: OTHER, name: "Fusionado", end_date: "2026-07-13" },
  ];
  const store = await freshStore();
  expect((await store.loadFeatured()).map((fund) => fund.isin)).toEqual([ISIN]);
});
