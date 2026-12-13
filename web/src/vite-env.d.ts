/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL base de los datos exportados, sin barra final. Sin definir: `/data`. */
  readonly VITE_DATA_URL?: string;
}
