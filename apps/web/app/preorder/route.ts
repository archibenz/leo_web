import {NextResponse, type NextRequest} from 'next/server';
import {isValidEmail} from '../../lib/validation';
import {sendPreorderRequest} from '../../lib/resend';
import {
  NO_STORE_HEADERS,
  clientIp,
  createBoundedRateLimiter,
  readJsonWithinLimit,
} from '../../lib/publicRouteGuard';

// Pre-orders for garments that are nowhere to be bought. Deliberately a sibling
// of /newsletter rather than a route under /api: nginx sends /api/ to Spring,
// so anything Next has to answer itself lives outside that prefix.

const MAX_BODY_BYTES = 2048;
const MAX_NOTE = 500;
const MAX_PRODUCT = 120;
const MAX_SIZE = 8;

const limiter = createBoundedRateLimiter({
  limit: 3,
  windowMs: 60 * 60 * 1000,
  maxBuckets: 10_000,
});

// Header injection guard: these values are pasted into a subject line and a
// reply-to, so a newline would let a caller append headers of their own.
function clean(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n]+/g, ' ').trim().slice(0, max);
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const ip = clientIp(req);
  if (!limiter.allow(ip)) {
    return NextResponse.json({status: 'rate_limited'}, {status: 429, headers: NO_STORE_HEADERS});
  }

  const parsed = await readJsonWithinLimit(req, MAX_BODY_BYTES);
  if (!parsed.ok) {
    return NextResponse.json(
      {status: parsed.status === 413 ? 'too_large' : 'invalid'},
      {status: parsed.status, headers: NO_STORE_HEADERS},
    );
  }

  const email = clean(parsed.data['email'], 200);
  const product = clean(parsed.data['product'], MAX_PRODUCT);
  if (!email || !isValidEmail(email) || !product) {
    return NextResponse.json({status: 'invalid'}, {status: 400, headers: NO_STORE_HEADERS});
  }

  const result = await sendPreorderRequest({
    email,
    product,
    size: clean(parsed.data['size'], MAX_SIZE) || undefined,
    note: clean(parsed.data['note'], MAX_NOTE) || undefined,
  });

  if (result.status === 'unconfigured') {
    return NextResponse.json({status: 'unavailable'}, {status: 503, headers: NO_STORE_HEADERS});
  }
  if (result.status === 'error') {
    return NextResponse.json({status: 'error'}, {status: 502, headers: NO_STORE_HEADERS});
  }
  return NextResponse.json({status: 'ok'}, {status: 200, headers: NO_STORE_HEADERS});
}
