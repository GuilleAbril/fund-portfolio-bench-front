/** Con coma decimal y sin "-0,00". */
const decimals = (value: number, digits = 2) =>
  value.toFixed(digits).replace(/^-(0\.0+)$/, "$1").replace(".", ",");

/** Formatea una fracción (0.0101) como porcentaje en español ("1,01 %"); sin dato, "—". */
export function formatPct(fraction: number | null, digits = 2): string {
  if (fraction === null) return "—";
  return `${decimals(fraction * 100, digits)} %`;
}

/** Formatea un ratio con dos decimales ("0,85"); sin dato, "—". */
export function formatRatio(value: number | null): string {
  return value === null ? "—" : decimals(value);
}

/** Formatea un valor ya expresado en porcentaje ("8,34 %"). */
export function formatPctValue(value: number): string {
  return `${decimals(value)} %`;
}

/** "2026-07-13" -> "13/07/2026". */
export function formatDate(iso: string): string {
  return iso.split("-").reverse().join("/");
}

/** Peso en una cartera, sin decimales de más: 0.4 -> "40 %", 0.3333 -> "33,33 %". */
export function formatWeight(fraction: number): string {
  return `${String(Number((fraction * 100).toFixed(2))).replace(".", ",")} %`;
}
