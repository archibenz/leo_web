/** Fixed peers only. State/verifier live in signed HttpOnly server cookies. */
const PEERS = {
  analytics: 'https://reinasleo.com/api/auth/sso/authorize',
  site: 'https://reinas.team/analytics-api/api/v1/auth/sso/authorize',
} as const;
const OPAQUE = /^[A-Za-z0-9_-]{43}$/;
const TICKET = /^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/;

export function peerRedirect(value: unknown, target: keyof typeof PEERS): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('sso_invalid_response');
  const q = value as Record<string, unknown>;
  if (q.status === 'already_signed_in' && Object.keys(q).length === 1) return null;
  if (q.status !== 'redirect' || typeof q.url !== 'string' || Object.keys(q).sort().join(',') !== 'status,url') throw new Error('sso_invalid_response');
  const url = new URL(q.url);
  if (url.origin + url.pathname !== PEERS[target] || url.username || url.password || url.hash ||
      [...url.searchParams.keys()].sort().join(',') !== 'challenge,state' ||
      !OPAQUE.test(url.searchParams.get('state') ?? '') || !OPAQUE.test(url.searchParams.get('challenge') ?? '')) throw new Error('sso_invalid_response');
  return url.toString();
}

export function callbackCode(params: URLSearchParams): {code: string; state: string} | null {
  if ([...params.keys()].sort().join(',') !== 'code,state') return null;
  const code = params.get('code') ?? '', state = params.get('state') ?? '';
  return TICKET.test(code) && OPAQUE.test(state) ? {code, state} : null;
}

export function oncePerVisit(key: string): boolean {
  try {
    const now = Date.now(), last = Number(sessionStorage.getItem(key));
    if (Number.isFinite(last) && last > 0 && now - last < 120_000) return false;
    sessionStorage.setItem(key, String(now));
    return true;
  } catch { return false; } // Explicit sign-in remains available without storage.
}
