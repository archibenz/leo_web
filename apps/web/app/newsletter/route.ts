import {NextResponse, type NextRequest} from 'next/server';
import {isValidEmail} from '../../lib/validation';
import {subscribeToNewsletter} from '../../lib/resend';
import {
  NO_STORE_HEADERS,
  clientIp,
  createBoundedRateLimiter,
  readJsonWithinLimit,
} from '../../lib/publicRouteGuard';

const MAX_BODY_BYTES = 1024;
const limiter = createBoundedRateLimiter({
  limit: 5,
  windowMs: 60 * 60 * 1000,
  maxBuckets: 10_000,
});

interface SubscribeBody {
  email?: unknown;
  [key: string]: unknown;
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const ip = clientIp(req);
  if (!limiter.allow(ip)) {
    return NextResponse.json({status: 'rate_limited'}, {status: 429, headers: NO_STORE_HEADERS});
  }

  const parsed = await readJsonWithinLimit<SubscribeBody>(req, MAX_BODY_BYTES);
  if (!parsed.ok) {
    return NextResponse.json(
      {status: parsed.status === 413 ? 'too_large' : 'invalid'},
      {status: parsed.status, headers: NO_STORE_HEADERS},
    );
  }

  const rawEmail = typeof parsed.data.email === 'string' ? parsed.data.email.trim() : '';
  if (!rawEmail || !isValidEmail(rawEmail)) {
    return NextResponse.json({status: 'invalid'}, {status: 400, headers: NO_STORE_HEADERS});
  }

  const result = await subscribeToNewsletter(rawEmail);

  if (result.status === 'unconfigured') {
    return NextResponse.json({status: 'unavailable'}, {status: 503, headers: NO_STORE_HEADERS});
  }
  if (result.status === 'error') {
    return NextResponse.json({status: 'error'}, {status: 502, headers: NO_STORE_HEADERS});
  }
  return NextResponse.json({status: result.status}, {status: 200, headers: NO_STORE_HEADERS});
}
