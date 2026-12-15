import type { Document } from "mongodb";

export function normalizeRoutePattern(value: string): string {
  const pattern = value.trim();
  if (!pattern.startsWith("/") || pattern.includes("?") || pattern.includes("#") ||
      pattern.includes("//") || /[\s\\]/.test(pattern)) {
    throw new Error("Indica una ruta válida que empiece por /");
  }
  const wildcard = pattern.endsWith("/*");
  const path = wildcard ? pattern.slice(0, -2) : pattern;
  if (path.includes("*") || (!wildcard && pattern.includes("*"))) {
    throw new Error("Solo se admite el comodín /* al final de la ruta");
  }
  if (wildcard) return `${path}/*`;
  return pattern.length > 1 ? pattern.replace(/\/+$/, "") : "/";
}

export function matchRoute(pathname: string, routes: Document[]): Document | undefined {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : "/";
  const matches = routes.flatMap((route) => {
    if (typeof route.path !== "string") return [];
    let pattern: string;
    try {
      pattern = normalizeRoutePattern(route.path);
    } catch {
      console.error("Ruta configurada inválida:", String(route._id));
      return [];
    }
    if (pattern === path) return [{ route, exact: true, length: pattern.length }];
    if (!pattern.endsWith("/*")) return [];
    const prefix = pattern.slice(0, -2);
    return !prefix || path === prefix || path.startsWith(`${prefix}/`)
      ? [{ route, exact: false, length: prefix.length }] : [];
  });
  matches.sort((a, b) => Number(b.exact) - Number(a.exact) || b.length - a.length ||
    String(a.route._id).localeCompare(String(b.route._id)));
  return matches[0]?.route;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}

export function inheritConfig(base: Document, override: Document, root = true): Document {
  const result = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (root && ["_id", "default", "from", "created", "name"].includes(key)) continue;
    if (value === undefined || value === null || value === "") continue;
    result[key] = isPlainObject(value) && isPlainObject(result[key])
      ? inheritConfig(result[key], value, false) : value;
  }
  return result;
}
