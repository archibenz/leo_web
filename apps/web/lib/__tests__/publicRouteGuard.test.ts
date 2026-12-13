import {describe, it, expect, vi, beforeEach} from 'vitest';
import {NextRequest} from 'next/server';
import {createBoundedRateLimiter, readJsonWithinLimit} from '../publicRouteGuard';

vi.mock('../../lib/resend', () => ({
  subscribeToNewsletter: vi.fn(async () => ({status: 'subscribed'})),
  sendPreorderRequest: vi.fn(async () => ({status: 'ok'})),
}));

import {POST as newsletterPost} from '../../app/newsletter/route';
import {POST as preorderPost} from '../../app/preorder/route';

function streamReq(url: string, chunks: string[], headers: Record<string, string> = {}): NextRequest {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(c));
      controller.close();
    },
  });
  return new NextRequest(url, {
    method: 'POST',
    headers: {'content-type': 'application/json', ...headers},
    body,
    duplex: 'half',
  } as unknown as ConstructorParameters<typeof NextRequest>[1]);
}

describe('createBoundedRateLimiter', () => {
  it('bounds bucket count at maxBuckets under unique-IP flood', () => {
    const limiter = createBoundedRateLimiter({limit: 2, windowMs: 60_000, maxBuckets: 3});
    const now = 1_000_000;
    expect(limiter.allow('1.1.1.1', now)).toBe(true);
    expect(limiter.allow('1.1.1.2', now + 1)).toBe(true);
    expect(limiter.allow('1.1.1.3', now + 2)).toBe(true);
    expect(limiter.size).toBe(3);

    expect(limiter.allow('1.1.1.4', now + 3)).toBe(true);
    expect(limiter.size).toBe(3);

    // Rate limit still applies to remaining tracked IPs
    expect(limiter.allow('1.1.1.4', now + 4)).toBe(true);
    expect(limiter.allow('1.1.1.4', now + 5)).toBe(false);
  });
});

describe('readJsonWithinLimit', () => {
  it('rejects streamed payload exceeding limit even without Content-Length', async () => {
    const req = streamReq('https://reinasleo.com/newsletter', ['{"email":"', 'a'.repeat(1100), '@x.ru"}']);
    const res = await readJsonWithinLimit(req, 1024);
    expect(res).toEqual({ok: false, status: 413});
  });

  it('accepts valid multi-chunk payload within limit', async () => {
    const req = streamReq('https://reinasleo.com/newsletter', ['{"email":', '"a@x.ru"}']);
    const res = await readJsonWithinLimit(req, 1024);
    expect(res).toEqual({ok: true, data: {email: 'a@x.ru'}});
  });
});

describe('public POST routes chunked body guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('/newsletter returns 413 on oversized chunked body without Content-Length', async () => {
    const req = streamReq(
      'https://reinasleo.com/newsletter',
      ['{"email":"', 'b'.repeat(1200), '@example.com"}'],
      {'x-real-ip': '198.51.100.10'},
    );
    const res = await newsletterPost(req);
    expect(res.status).toBe(413);
  });

  it('/preorder returns 413 on oversized chunked body without Content-Length', async () => {
    const req = streamReq(
      'https://reinasleo.com/preorder',
      ['{"email":"a@b.ru","product":"x","note":"', 'c'.repeat(2200), '"}'],
      {'x-real-ip': '198.51.100.11'},
    );
    const res = await preorderPost(req);
    expect(res.status).toBe(413);
  });
});
