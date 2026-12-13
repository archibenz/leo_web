import type {NextRequest} from 'next/server';

export const NO_STORE_HEADERS = {'Cache-Control': 'no-store, max-age=0'} as const;

export interface RateLimiterOptions {
  limit: number;
  windowMs: number;
  maxBuckets: number;
  pruneIntervalMs?: number;
}

export interface BoundedRateLimiter {
  allow(ip: string, now?: number): boolean;
  readonly size: number;
}

/**
 * In-memory per-IP token counter with hard upper bound on bucket count.
 * Evicts expired buckets first and falls back to FIFO eviction so hostile
 * traffic from >maxBuckets unique IPs cannot grow memory unboundedly.
 */
export function createBoundedRateLimiter(options: RateLimiterOptions): BoundedRateLimiter {
  const buckets = new Map<string, {count: number; resetAt: number}>();
  const pruneIntervalMs =
    options.pruneIntervalMs ?? Math.min(Math.max(1_000, Math.floor(options.windowMs / 4)), 10_000);
  let lastPruneAt = -Infinity;

  const pruneExpired = (now: number): void => {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt < now) buckets.delete(key);
    }
  };

  return {
    allow(ip: string, now = Date.now()): boolean {
      const existing = buckets.get(ip);
      if (existing && existing.resetAt >= now) {
        if (existing.count >= options.limit) return false;
        buckets.set(ip, {count: existing.count + 1, resetAt: existing.resetAt});
        return true;
      }
      if (existing) {
        buckets.delete(ip);
      }

      if (buckets.size >= options.maxBuckets && now - lastPruneAt >= pruneIntervalMs) {
        pruneExpired(now);
        lastPruneAt = now;
      }
      if (buckets.size >= options.maxBuckets) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey !== undefined) buckets.delete(oldestKey);
      }

      buckets.set(ip, {count: 1, resetAt: now + options.windowMs});
      return true;
    },
    get size(): number {
      return buckets.size;
    },
  };
}

/**
 * Extract the client IP appended by our nginx proxy (never trust earlier XFF hops).
 */
export function clientIp(req: Pick<Request, 'headers'>): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const parts = forwarded.split(',');
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i]?.trim();
      if (part) return part;
    }
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  return realIp || 'unknown';
}

export type BoundedJsonResult<T> =
  | {ok: true; data: T}
  | {ok: false; status: 400 | 413};

/**
 * Stream-bounded JSON body reader that defeats Transfer-Encoding: chunked
 * bypasses where Content-Length is omitted or spoofed.
 */
export async function readJsonWithinLimit<T extends Record<string, unknown> = Record<string, unknown>>(
  req: NextRequest,
  maxBytes: number,
): Promise<BoundedJsonResult<T>> {
  const contentLength = req.headers.get('content-length');
  if (contentLength) {
    const declared = Number.parseInt(contentLength, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {ok: false, status: 413};
    }
  }

  let rawText: string;
  if (req.body) {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return {ok: false, status: 413};
        }
        chunks.push(value);
      }
    } catch {
      return {ok: false, status: 400};
    }
    const combined = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    rawText = new TextDecoder().decode(combined);
  } else {
    try {
      rawText = await req.text();
    } catch {
      return {ok: false, status: 400};
    }
    if (new TextEncoder().encode(rawText).byteLength > maxBytes) {
      return {ok: false, status: 413};
    }
  }

  try {
    const parsed: unknown = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {ok: false, status: 400};
    }
    return {ok: true, data: parsed as T};
  } catch {
    return {ok: false, status: 400};
  }
}
