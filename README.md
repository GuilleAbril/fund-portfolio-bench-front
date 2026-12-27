# Fund Portfolio Bench — solo frontend

**Web publicada:** <https://fundportfoliobench.com> (también en <https://fund-portfolio-bench-web.web.app>)

Web estática para comparar fondos de inversión y carteras de fondos. No hay servidor: el
navegador descarga los datos de los fondos elegidos, calcula y dibuja.

Parte de [fund-portfolio-bench](https://github.com/GuilleAbril/fund-portfolio-bench), que hace
los cálculos en un backend, y añade la rentabilidad por años, la correlación, el aviso cuando
las series no acaban a la vez, los enlaces a una comparación, las carteras guardadas y la
simulación de aportaciones.

- **Plan de aportaciones:** cuánto valdría el dinero metido en un fondo o una cartera con una
  aportación inicial, periódica o DCA (semanal, mensual, trimestral, anual o cada tantos días,
  semanas o meses) o en fechas sueltas, en euros y con su TIR. Se puede comparar con meter todo
  ese dinero el primer día.
- **Enlaces:** la dirección lleva detrás de `#` los fondos o carteras, el periodo, el
  rebalanceo y las aportaciones. Esa parte no se envía al servidor.
- **Mis carteras:** se guardan solo en el navegador (`localStorage`), con su plan de aportaciones
  si lo tienen.

## En local

Requisito: Node 24. Los datos se preparan antes con
[fund-portfolio-bench-transform](https://github.com/GuilleAbril/fund-portfolio-bench-transform),
clonado al lado de este repo.

```bash
cd web
npm install       # la primera vez
npm run dev       # http://localhost:5173
npm test
npm run build     # comprueba tipos y genera dist/
```

### Qué datos usa

| Datos | Cómo |
| ----- | ---- |
| Muestra (por defecto) | `../fund-portfolio-bench-transform/data/web` |
| Todos los fondos | Copiar `web/.env.example` a `web/.env.local` y descomentar `DATA_DIR` |

| Variable (`web/`) | Para qué |
| ----------------- | -------- |
| `DATA_DIR` | Carpeta que se sirve en local en `/data`, relativa a `web/` |
| `VITE_DATA_URL` | URL de los datos publicados. Obligatoria en el build que se publique |

Los datos no van a git ni entran en `dist/`: se publican aparte.

## Formato de los datos

```
version.json                  {"version": "<v>"}
<v>/catalog.json              [{"isin", "name", "start_date", "end_date"}, …], por nombre
<v>/featured.json             ISIN destacados, en orden
<v>/funds/<ISIN>.json         {"isin", "start": "YYYY-MM-DD", "gaps": [0, 1, 3, …], "tr": […]}
<v>/plantilla_carteras.xlsx
```

`gaps` son los días naturales desde la observación anterior; `tr`, un índice de
rentabilidad total (no un retorno diario).

## Publicar

Firebase Hosting, en dos sitios: uno para la web y otro para los datos.

- **Web:** cada push a `main` pasa los tests y, tras la aprobación en GitHub, la publica
  (`.github/workflows/deploy.yml`).
- **Datos:** desde `fund-portfolio-bench-transform`. Publicarlos antes que la web.

## Tests

Comparan los cálculos y la importación con resultados del backend de `fund-portfolio-bench`
sobre datos sintéticos. Cómo regenerarlos: `web/tests/reference/generate.py`.
