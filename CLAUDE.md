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
    risk.ts             Volatilidad, max drawdown, Sharpe y Sortino del periodo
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

Métricas de la tabla bajo el gráfico (pedidas por el usuario, 2026-12-14; la web original no las tiene):

- Retornos diarios del periodo, con todos los datos y no solo los puntos dibujados; 252 días/año.
- Volatilidad y max drawdown, iguales que `metrics.py` del backend. Sharpe y Sortino, **no**: aquí el
  retorno es la media aritmética × 252 y el Sortino usa la desviación a la baja estándar (los días
  sin pérdida cuentan como 0). Tipo libre de riesgo: 0 %.

## Despliegue (Firebase Hosting)

Proyecto de Google propio, en el plan gratuito y **sin facturación**: al pasarse de la cuota
(10 GB/mes) la web se para, pero no cobra. Dos sitios independientes:

| Sitio | Contenido | Quién lo publica |
| ----- | --------- | ---------------- |
| `fund-portfolio-bench-web` | `web/dist` | GitHub Actions desde `main`, con aprobación |
| `fund-portfolio-bench-datos` | Los JSON | A mano, desde `fund-portfolio-bench-transform` |

- Los datos aceptan peticiones desde cualquier web (CORS `*`), para que funcionen a la vez `web.app` y
  el dominio propio: Firebase solo permite un valor fijo. A cambio, otra web podría gastar la cuota.
- Dominio propio: registros DNS para apuntar aquí o volver a Cloud Run, en `DEPLOY.md` §8 de
  `fund-portfolio-bench`. Proceso y certificados: `notas/firebase-hosting.md` §9.
- Caché de una semana y no indefinida: las cabeceras se aplican también a los 404.
- El emulador de Firebase en Windows ignora `headers` (firebase-tools 15.39): no sirve para probar CORS.

No usar `firebase init` (sobrescribe la configuración) ni Firebase App Hosting (es otro
producto, con facturación). Paso a paso y relación con Google Cloud: `notas/firebase-hosting.md`.

## Estado (2026-12-15)

- [x] Cálculo, interfaz e importación. 700 tests; mismos resultados que la web original con
      datos reales.
- [x] Proyecto de Firebase y los dos sitios, probados con contenido de ejemplo.
- [x] `firebase.json` de los dos sitios, CI y despliegue con aprobación.
- [x] Acceso de GitHub a Firebase y environment `production`: `notas/firebase-hosting.md` §8.
- [x] Datos publicados (2026-12-14, 3.346 fondos).
- [x] Web publicada y probada en Chrome de escritorio (2026-12-14): fondos, carteras, plantilla e importación.
- [x] Vista de móvil: las tres pestañas caben en 360 px (publicada).
- [x] Tabla de métricas bajo el gráfico, en fondos y carteras (publicada).
- [ ] Probar en un móvil real, en otros navegadores y un día de partido (bloqueos de IP en España).
- [x] Dominio (decisión del usuario, 2026-12-14): `fundportfoliobench.com` y `www` apuntan aquí desde
      el 2026-12-15. Comprobados los dos: certificado de Firebase, fondos y datos con CORS.
- [ ] Tras unos días bien, decidir si se apaga Cloud Run. Sigue encendido, con sus domain mappings,
      por si hay que volver: apagarlo solo cuando el usuario lo pida.
