import { useEffect, useState } from "react";

/** Copia el enlace a la comparación que se está viendo. */
export function CopyLink({ hash }: { hash: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => setCopied(false), [hash]);

  async function copy() {
    const url = `${location.origin}${location.pathname}${hash}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("Copia el enlace:", url);
    }
  }

  return (
    <button type="button" className="period-btn copy-link" onClick={() => void copy()}>
      {copied ? "✓ Enlace copiado" : "Copiar enlace"}
    </button>
  );
}
