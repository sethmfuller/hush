/**
 * Whether `url` is matched by a Chrome match pattern such as `https://*.example.com/video/*`.
 * Covers the forms the manifest uses: a fixed scheme, an optional `*.` host prefix and a path with `*`.
 */
export function matchesPattern(pattern: string, url: string): boolean {
  const m = /^([a-z]+):\/\/([^/]+)(\/.*)$/.exec(pattern);
  if (!m) return false;
  const [, scheme, host, path] = m as unknown as [string, string, string, string];
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== `${scheme}:`) return false;
  const hostOk = host.startsWith('*.') ? u.hostname === host.slice(2) || u.hostname.endsWith(host.slice(1)) : u.hostname === host;
  if (!hostOk) return false;
  const re = new RegExp(`^${path.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
  return re.test(u.pathname + u.search);
}
