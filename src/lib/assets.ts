/**
 * Retorna o caminho absoluto do asset considerando o subpath de deploy (NEXT_PUBLIC_BASE_PATH).
 * Exemplo: getAssetPath('/images/products/abacaxi.jpg') -> '/rainhadaspolpas/images/products/abacaxi.jpg'
 */
export function getAssetPath(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  if (!basePath) {
    return normalizedPath;
  }
  const cleanBasePath = basePath.endsWith("/") ? basePath.slice(0, -1) : basePath;
  return `${cleanBasePath}${normalizedPath}`;
}
