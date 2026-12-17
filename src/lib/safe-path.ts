// Solo rutas internas. "//otro.com" y "/\otro.com" los toma el navegador como
// otro sitio, y también si llevan tabs o saltos de línea en medio.
export function safeInternalPath(path: string | null | undefined): string {
  return path && /^\/(?![/\\])/.test(path) && !/[\t\r\n]/.test(path) ? path : "/";
}
