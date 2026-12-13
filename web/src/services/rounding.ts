/** Redondeo a `decimals` decimales; los empates exactos, al par (0,125 -> 0,12). */
export function round(value: number, decimals: number): number {
  const rounded = Number(value.toFixed(decimals));
  if (Math.abs(value) >= 1e21) return value;
  // `toFixed(100)` da el valor binario exacto: solo hay empate si tras el 5 no hay nada.
  const exact = value.toFixed(100);
  const cut = exact.indexOf(".") + 1 + decimals;
  if (!/^50*$/.test(exact.slice(cut))) return rounded;
  const truncated = exact.slice(0, cut);
  const lastDigit = Number(truncated.replace(".", "").slice(-1));
  return lastDigit % 2 === 0 ? Number(truncated) : rounded;
}

/** Número para los avisos: 2 decimales, 6 cifras como mucho y coma decimal. */
export function formatNumber(value: number): string {
  return String(Number(round(value, 2).toPrecision(6))).replace(".", ",");
}
