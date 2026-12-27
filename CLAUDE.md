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
- Sin añadir funciones que el usuario no haya pedido. Coste ≈ 0 €.
- Documentación en español y corta; tutoriales y detalle, en `notas/` (gitignored).

## Estructura

```
web/src/
  data/store.ts         Lee los ficheros de datos. Si se publica otra versión con la web abierta,
                        un 404 hace releer version.json y reintentar una vez
  data/savedPortfolios.ts  Carteras guardadas en localStorage
  data/examples.ts      Fondos y carteras de «Ver ejemplo»
  api/client.ts         Lo que usan los componentes: datos + cálculo
  services/             Funciones puras, sin React
    periods.ts          Periodos, rentabilidad (CAGR / periodo) y reducción de puntos
    risk.ts             Volatilidad, max drawdown, Sharpe y Sortino del periodo
    years.ts            Rentabilidad por años naturales
    comparability.ts    Series que no acaban a la vez, fecha común y correlación
    comparison.ts       Comparación de fondos
    portfolio.ts        Simulación de carteras con rebalanceo
    contributions.ts    Aportaciones: calendario, simulación en euros, TIR y «todo al principio»
    contributionsImport.ts  Aportaciones puntuales pegadas desde una hoja
    portfolioImport.ts  Importar carteras (.xlsx, .csv o pegado)
    xlsx.ts             Lector mínimo de .xlsx (fflate + DOMParser); se carga solo al importar
    rounding.ts         Redondeo igual al de Python
  utils/link.ts         Enlace a una comparación (`#fondos=…` / `#cartera=…`, `&aportes=…`): leer y escribir
  components/ContributionsSection.tsx  Editor del plan de aportaciones, gráfica en euros y tabla
  components/, utils/   Interfaz
web/public/             Imagen de vista previa al compartir (Open Graph, en index.html)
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

Añadidos sobre la web original (pedidos por el usuario, 2026-12-25):

- **Final común:** aviso si una serie acaba más de 7 días antes que las demás, con botón para
  comparar todas hasta esa fecha. El corte es `to` con el periodo de siempre: «1A» pasa a ser el año
  que acaba en el corte. **No** se avisa de inicios distintos ni se marcan en el buscador los fondos
  sin datos recientes (decisión del usuario).
- **Dos columnas:** acumulada y anualizada; esta, solo a partir de un año. La leyenda del gráfico
  sigue con «CAGR / Rentabilidad periodo», como la web original (decisión del usuario, 2026-12-26).
- **Años** (`YearsChart`): barras agrupadas por año, con el número debajo de cada una. Cada año parte
  del último dato del anterior; con `*` si está incompleto. Si no caben, se desplaza y empieza en los
  más recientes.
- **Correlación** (`CorrelationSection`): plegada de entrada. En carteras, un apartado con los fondos de
  cada una (en las fechas que abarca la cartera) y otro entre carteras. Semanal y no diaria, porque
  hay fondos que publican con un día de desfase.
- **Destacados:** `loadFeatured` quita los que llevan más de 30 días sin datos (fusionados).
- **Enlace:** va en el `#` y se actualiza con `replaceState`; pegar otro con la web abierta entra por
  `hashchange` y vuelve a montar las pestañas. Cambiar el formato rompe los enlaces ya compartidos.
- **Pie:** no decir de dónde salen los datos ni quién hace la web (decisión del usuario, por ahora).

Añadidos del 2026-12-26 (pedidos por el usuario):

- **Pestañas fijas** arriba al bajar (`sticky`). Cada pestaña recuerda su scroll al cambiar; una
  que no se ha abierto empieza justo debajo de las pestañas (`App.tsx`).
- **Contraste:** textos secundarios y de color más claros (≥ 7:1 sobre el fondo). El rediseño
  completo de la interfaz queda para más adelante.
- **Aportaciones** (`ContributionsSection`, debajo del gráfico en fondos y carteras): inicial,
  periódica y puntuales (a mano o pegadas). La periódica: semanal, mensual, trimestral, anual o
  «Cada…» n días, semanas o meses; con desde/hasta y subida anual. Plegado de entrada; desplegarlo
  activa un plan de ejemplo, que sigue en el enlace aunque se pliegue («con plan»). Un enlace con
  aportaciones lo abre desplegado. Lo que da:
  - Participaciones compradas al valor del día; un día sin datos pasa al siguiente. El dinero
    empieza a entrar el primer día del periodo, con los pesos de la cartera (no con los que traía
    derivados de antes). Solo con inicial y empezando con la cartera, da lo mismo que su rentabilidad
    (test con cada rebalanceo).
  - Rebalanceo el de la cartera; el día que toca, primero se rebalancea y luego se aporta.
  - Por meses, la periódica va el día del mes elegido (1-31; en un mes más corto, su último día),
    empezando por el primero desde el inicio. En trimestral se puede elegir el mes del trimestre
    (1.º, 2.º o 3.º) y en anual el mes; por defecto, «el del inicio» (lo de antes). Por días o
    semanas, empieza el primer día y sigue cada tantos días. La subida llega al cumplirse cada año
    desde la primera.
  - Lo que cae después del último dato de todas las series no se simula; se avisa solo si una
    serie se queda sin una aportación que otra sí tiene.
  - TIR solo si desde la primera aportación hay un año o más. Sin comisiones ni impuestos.
  - En carteras: el mismo plan para todas o uno por cartera. Con uno propio (o una sola cartera),
    la periódica puede ir con importe por fondo y una puntual a un solo fondo.
  - Va en el enlace (`aportes`, un parámetro por plan) y se guarda con la cartera.

Añadidos del 2026-12-27 (pedidos por el usuario):

- La sección se llama **«Plan de aportaciones»** y la periódica, «Aportación periódica (DCA)», con
  la explicación de DCA al pasar el ratón.
- **Mes y día:** mensual y «cada n meses», «Día del mes» 1-31; trimestral, «Mes del trimestre» +
  «Día»; anual, «Mes» + «Día». El mes va en el enlace solo si se elige (`p300-a-15-3`); los
  enlaces de antes siguen dando lo mismo.
- **Todo al principio:** botón «Comparar con invertirlo todo el primer día» (no va en el enlace).
  Por serie, lo mismo aportado metido entero el primer día del periodo y según los pesos: línea del
  mismo color más tenue y una fila más en la tabla. No sale si solo hay aportación inicial.
- **Leyenda** en la gráfica de euros, como la de arriba: pinchar una serie la oculta junto con su
  «todo al principio» y su aportado (el aportado común, solo si se ocultan todas). La tabla no cambia.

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

## Estado (2026-12-25)

- [x] Cálculo, interfaz e importación. Mismos resultados que la web original con
      datos reales.
- [x] Proyecto de Firebase y los dos sitios, probados con contenido de ejemplo.
- [x] `firebase.json` de los dos sitios, CI y despliegue con aprobación.
- [x] Acceso de GitHub a Firebase y environment `production`: `notas/firebase-hosting.md` §8.
- [x] Datos publicados (2026-12-14, 3.346 fondos).
- [x] Web publicada y probada en Chrome de escritorio (2026-12-14): fondos, carteras, plantilla e importación.
- [x] Vista de móvil: las tres pestañas caben en 360 px (publicada).
- [x] Tabla de métricas bajo el gráfico, en fondos y carteras (publicada).
- [x] Mejoras del 2026-12-25 (final común, dos columnas, pie, enlaces, carteras guardadas, vista previa,
      ejemplo, años y correlación): hechas y probadas en local antes de publicarlas.
- [ ] Índices de referencia: primero hay que tener sus datos. TER: igual, sin datos.
- [ ] Probar en un móvil real, en otros navegadores y un día de partido (bloqueos de IP en España).
- [x] Dominio (decisión del usuario, 2026-12-14): `fundportfoliobench.com` y `www` apuntan aquí desde
      el 2026-12-15. Comprobados los dos: certificado de Firebase, fondos y datos con CORS.
- [ ] Tras unos días bien, decidir si se apaga Cloud Run. Sigue encendido, con sus domain mappings,
      por si hay que volver: apagarlo solo cuando el usuario lo pida.
