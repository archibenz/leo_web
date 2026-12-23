import {NextResponse} from 'next/server';
import {getStorefront} from '../../lib/catalogue/fetch';
import {toSearchItem} from '../../lib/catalogue/search';

// Compact search index for the storefront header/overlay search. Deliberately
// a sibling of /preorder and /newsletter outside /api: nginx routes /api/* to
// the Spring backend, so Next route handlers live outside that prefix.
export const dynamic = 'force-dynamic';

const CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=600',
};

const ERROR_HEADERS = {
  'Cache-Control': 'no-store',
};

export async function GET(): Promise<NextResponse> {
  try {
    const {products} = await getStorefront();
    const items = products.map(toSearchItem);
    return NextResponse.json({items}, {status: 200, headers: CACHE_HEADERS});
  } catch {
    return NextResponse.json({items: []}, {status: 503, headers: ERROR_HEADERS});
  }
}
