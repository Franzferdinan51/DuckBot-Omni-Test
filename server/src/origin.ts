const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Same-origin browser requests must always work, including when the app is
 * reached through a reverse proxy or Tailscale Serve hostname that the local
 * allowlist doesn't know about. The Host header is set by that proxy and
 * matches the Origin header of the page, so this still blocks cross-origin
 * requests from other sites.
 */
export function isSameOrigin(
  origin: string | undefined,
  host: string | undefined
): boolean {
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** HTTP and same-origin guard used for both the Express app and WebSocket upgrades. */
export function isAllowedRequestOrigin(
  origin: string | undefined,
  host: string | undefined,
  extraAllowedOrigins: ReadonlySet<string> = new Set()
): boolean {
  return !origin || isAllowedOrigin(origin, extraAllowedOrigins) || isSameOrigin(origin, host);
}

export function isAllowedOrigin(
  origin: string,
  extraAllowedOrigins: ReadonlySet<string> = new Set()
): boolean {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return false;
  }

  if (LOCAL_HOSTNAMES.has(url.hostname)) {
    return true;
  }

  const normalized = `${url.protocol}//${url.host}`;
  return extraAllowedOrigins.has(normalized);
}
