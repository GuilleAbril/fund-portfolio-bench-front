# Fund Portfolio Bench — solo frontend

Uso, variables y formato de los datos: `README.md`.

## Proyectos relacionados (carpetas hermanas)

| Repo | Papel |
| ---- | ----- |
| `fund-portfolio-bench-transform` | Genera los JSON que lee esta web y publica el sitio de datos |
| `fund-portfolio-bench` | Web original, con backend en Cloud Run. Referencia de los cálculos. No se toca desde aquí |

## Reglas

- Repo **público**: nada de datos, secretos, rutas personales ni cómo se obtienen los datos.
- Ramas: se trabaja en `develop`; `main` será producción y desplegará la web. Commit, push,
  merge y despliegues, solo si el usuario lo pide.
- Mismas funciones que la web original: sin añadir otras que no haya pedido. Coste ≈ 0 €.
- Documentación en español y corta; tutoriales y detalle, en `notas/` (gitignored).

## Estructura

```
web/src/
  data/store.ts         Lee los ficheros de datos. Si se publica otra versión con la web abierta,
                        un 404 hace releer version.json y reintentar una vez
  api/client.ts         Lo que usan los componentes: datos + cálculo
  services/             Funciones puras, sin React
    periods.ts          Periodos, rentabilidad (CAGR / periodo) y reducción de puntos
    comparison.ts       Comparación de fondos
    portfolio.ts        Simulación de carteras con rebalanceo
    portfolioImport.ts  Importar carteras (.xlsx, .csv o pegado)
    xlsx.ts             Lector mínimo de .xlsx (fflate + DOMParser); se carga solo al importar
    rounding.ts         Redondeo igual al de Python
  components/, utils/   Interfaz, igual que en la web original
web/tests/reference/    Resultados de referencia del backend (datos sintéticos) y su generador
firebase.json           Sitio de la web y caché
.github/workflows/      ci.yml (tests y build) y deploy.yml (publica desde main, con aprobación)
```

## Cálculo

Debe dar lo mismo que el backend de `fund-portfolio-bench`. Lo que es fácil romper:

- Sin «hasta», el periodo acaba **hoy** (UTC), no en el último dato.
- La base es la primera observación dentro del periodo.
- Las carteras usan solo las fechas comunes a todos sus fondos y se simulan con **todo** su
  histórico; después se recortan al periodo.
- El rebalanceo se aplica después del rendimiento del día en que cambia el mes, trimestre o año.
- Un fondo repetido en una cartera suma sus pesos (el backend daba error).

## Despliegue (Firebase Hosting)

Proyecto de Google propio, en el plan gratuito y **sin facturación**: al pasarse de la cuota
(10 GB/mes) la web se para, pero no cobra. Dos sitios independientes:

| Sitio | Contenido | Quién lo publica |
| ----- | --------- | ---------------- |
| `fund-portfolio-bench-web` | `web/dist` | GitHub Actions desde `main`, con aprobación |
| `fund-portfolio-bench-datos` | Los JSON | A mano, desde `fund-portfolio-bench-transform` |

- Los datos solo aceptan peticiones desde `https://fund-portfolio-bench-web.web.app` (CORS). Con otro
  dominio, cambiarlo en el `firebase.json` de `transform` y en `SITE_URL` de `deploy.yml`.
- Caché de una semana y no indefinida: las cabeceras se aplican también a los 404.
- El emulador de Firebase en Windows ignora `headers` (firebase-tools 15.39): no sirve para probar CORS.

No usar `firebase init` (sobrescribe la configuración) ni Firebase App Hosting (es otro
producto, con facturación). Paso a paso y relación con Google Cloud: `notas/firebase-hosting.md`.

## Estado (2026-12-14)

- [x] Cálculo, interfaz e importación. 693 tests; mismos resultados que la web original con
      datos reales.
- [x] Proyecto de Firebase y los dos sitios, probados con contenido de ejemplo.
- [x] `firebase.json` de los dos sitios y workflows (2026-12-14). CI probado; `deploy.yml`, aún sin ejecutar.
- [x] Acceso de GitHub a Firebase y environment `production`: `notas/firebase-hosting.md` §8.
- [x] Datos publicados (2026-12-14, 3.346 fondos).
- [ ] Publicar la web: merge `develop` -> `main` y aprobar.
- [ ] Probar ya publicada: datos desde el otro sitio, descarga de la plantilla, móvil, otros
      navegadores y un día de partido (bloqueos de IP en España).
- [ ] Dominio: `fundportfoliobench.com` sigue en Cloud Run. No cambiarlo sin que el usuario lo pida.
