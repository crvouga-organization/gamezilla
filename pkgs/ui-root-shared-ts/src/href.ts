export type Href = string;

export type HrefObject = {
  readonly pathname: string;
  readonly params?: Record<string, string | undefined>;
};

function applyParamsToPath(
  pathname: string,
  params: Record<string, string | undefined> | undefined
): string {
  let path = pathname;
  const unused: Record<string, string> = {};
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === undefined) continue;
    const token = `[${key}]`;
    if (path.includes(token)) {
      path = path.split(token).join(encodeURIComponent(value));
    } else {
      unused[key] = value;
    }
  }
  const qs = Object.entries(unused)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  if (qs.length === 0) return path;
  return path.includes('?') ? `${path}&${qs}` : `${path}?${qs}`;
}

export function hrefToPath(href: Href | HrefObject): string {
  if (typeof href === 'string') return href;
  return applyParamsToPath(href.pathname, href.params);
}

function withoutTrailingSlashes(path: string): string {
  for (let end = path.length; end > 0; end -= 1)
    if (path[end - 1] !== '/') return path.slice(0, end);
  return '';
}

export function normalizePath(address: string): string {
  const suffixAt = address.search(/[?#]/);
  const pathEnd = suffixAt === -1 ? address.length : suffixAt;
  const path = withoutTrailingSlashes(address.slice(0, pathEnd));
  const rooted = path.startsWith('/') ? path : `/${path}`;
  return `${rooted}${address.slice(pathEnd)}`;
}
