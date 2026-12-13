import react from "@vitejs/plugin-react";
import { createReadStream, existsSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";

/** Muestra que genera el proyecto hermano. Para otra carpeta, `DATA_DIR`. */
const SAMPLE = "../../fund-portfolio-bench-transform/data/web";
const TYPES: Record<string, string> = {
  ".json": "application/json",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/**
 * En local (`dev` y `preview`) sirve en `/data` la carpeta exportada, que queda
 * fuera de `web/`: los datos no se copian ni entran en `dist/`.
 */
function localData(dir: string): Plugin {
  function serve(req: IncomingMessage, res: ServerResponse) {
    const path = decodeURIComponent(new URL(req.url ?? "/", "http://local").pathname);
    const file = resolve(join(dir, path));
    if (!file.startsWith(dir + sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader("Content-Type", TYPES[extname(file)] ?? "application/octet-stream");
    res.setHeader("Cache-Control", "no-cache");
    createReadStream(file).pipe(res);
  }
  return {
    name: "local-data",
    configureServer(server) {
      server.middlewares.use("/data", serve);
    },
    configurePreviewServer(server) {
      server.middlewares.use("/data", serve);
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, import.meta.dirname, ["VITE_", "DATA_DIR"]);
  const dataDir = resolve(import.meta.dirname, env.DATA_DIR || SAMPLE);
  if (command === "build" && mode === "production" && !env.VITE_DATA_URL) {
    console.warn("VITE_DATA_URL sin definir: este build solo sirve para `npm run preview`.");
  }
  return {
    plugins: [react(), localData(dataDir)],
    server: { port: 5173 },
    test: { include: ["tests/**/*.test.ts"] },
  };
});
