#!/usr/bin/env node
/**
 * Warm the Next.js / nginx image optimization cache from the live storefront API.
 * Uses only Node built-in APIs so it can run directly alongside standalone builds.
 *
 * Usage:
 *   node scripts/warm-image-cache.mjs \
 *     [--base https://reinasleo.com] \
 *     [--api http://127.0.0.1:8080] \
 *     [--concurrency 4] \
 *     [--timeout-ms 15000] \
 *     [--dry-run]
 */

const ALLOWED_HOSTS = new Set([
  'images.unsplash.com',
  'reinasleo.com',
  'www.reinasleo.com',
]);

const SKIP_EXT_RE = /\.(mp4|webm|mov|m4v|svg)$/i;
const PRIMARY_WIDTHS = [256, 384, 640, 828, 1080];
const SECONDARY_WIDTHS = [640, 828, 1080];
const WEBP_PASS_WIDTHS = [384, 640, 828];
const DEFAULT_QUALITY = 75;

const ACCEPT_AVIF = 'image/avif,image/webp,*/*';
const ACCEPT_WEBP = 'image/webp,*/*';

function parsePositiveInt(raw, flag) {
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value <= 0 || String(value) !== String(raw).trim()) {
    throw new Error(`Invalid value for ${flag}: ${raw}`);
  }
  return value;
}

function parseArgs(argv) {
  const opts = {
    base: 'https://reinasleo.com',
    api: 'http://127.0.0.1:8080',
    concurrency: 4,
    timeoutMs: 15000,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      opts.dryRun = true;
      continue;
    }

    const eqIdx = arg.indexOf('=');
    const flag = eqIdx === -1 ? arg : arg.slice(0, eqIdx);
    const inlineValue = eqIdx === -1 ? undefined : arg.slice(eqIdx + 1);
    const readValue = () => {
      if (inlineValue !== undefined) return inlineValue;
      const next = argv[i + 1];
      if (next === undefined) {
        throw new Error(`Missing value for ${flag}`);
      }
      i += 1;
      return next;
    };

    switch (flag) {
      case '--base':
        opts.base = readValue().replace(/\/+$/, '');
        break;
      case '--api':
        opts.api = readValue().replace(/\/+$/, '');
        break;
      case '--concurrency':
        opts.concurrency = parsePositiveInt(readValue(), '--concurrency');
        break;
      case '--timeout-ms':
        opts.timeoutMs = parsePositiveInt(readValue(), '--timeout-ms');
        break;
      case '--help':
      case '-h':
        console.log(
          'Usage: warm-image-cache.mjs [--base <url>] [--api <url>] [--concurrency <n>] [--timeout-ms <n>] [--dry-run]',
        );
        process.exit(0);
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return opts;
}

function normalizeImageSrc(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;

  if (s.startsWith('/') && !s.startsWith('//')) {
    const pathPart = s.split(/[?#]/, 1)[0].toLowerCase();
    if (pathPart.startsWith('/videos/') || SKIP_EXT_RE.test(pathPart)) {
      return null;
    }
    return s;
  }

  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
    return null;
  }
  const pathPart = parsed.pathname.toLowerCase();
  if (pathPart.startsWith('/videos/') || SKIP_EXT_RE.test(pathPart)) {
    return null;
  }
  return parsed.toString();
}

function addWidths(map, rawSrc, widths) {
  const src = normalizeImageSrc(rawSrc);
  if (!src) return;
  let set = map.get(src);
  if (!set) {
    set = new Set();
    map.set(src, set);
  }
  for (const w of widths) {
    set.add(w);
  }
}

function collectTargets(storefront) {
  const primarySet = new Set();
  const widthMap = new Map();

  const markPrimary = (rawSrc) => {
    const src = normalizeImageSrc(rawSrc);
    if (!src) return;
    primarySet.add(src);
    addWidths(widthMap, src, PRIMARY_WIDTHS);
  };

  const markSecondary = (rawSrc) => {
    addWidths(widthMap, rawSrc, SECONDARY_WIDTHS);
  };

  const products = Array.isArray(storefront?.products) ? storefront.products : [];
  for (const product of products) {
    markPrimary(product?.image);
    const gallery = Array.isArray(product?.gallery) ? product.gallery : [];
    for (let i = 0; i < gallery.length; i += 1) {
      if (i < 2) {
        markPrimary(gallery[i]);
      } else {
        markSecondary(gallery[i]);
      }
    }
    const colors = Array.isArray(product?.colors) ? product.colors : [];
    for (const color of colors) {
      markPrimary(color?.image);
      const colorGallery = Array.isArray(color?.gallery) ? color.gallery : [];
      for (const img of colorGallery) {
        markSecondary(img);
      }
    }
  }

  const sets = Array.isArray(storefront?.sets) ? storefront.sets : [];
  for (const set of sets) {
    markPrimary(set?.image);
  }

  const sections = Array.isArray(storefront?.sections) ? storefront.sections : [];
  for (const section of sections) {
    markPrimary(section?.posterUrl);
    markPrimary(section?.posterDesktopUrl);
  }

  const pass1 = [];
  for (const [src, widths] of widthMap.entries()) {
    for (const w of widths) {
      pass1.push({src, w, accept: ACCEPT_AVIF, pass: 1});
    }
  }

  const pass2 = [];
  for (const src of primarySet) {
    for (const w of WEBP_PASS_WIDTHS) {
      pass2.push({src, w, accept: ACCEPT_WEBP, pass: 2});
    }
  }

  return {
    uniqueImages: widthMap.size,
    primaryImages: primarySet.size,
    pass1,
    pass2,
  };
}

async function fetchStorefront(apiBase, siteBase, timeoutMs) {
  const candidates = [`${apiBase}/api/catalog/storefront`];
  const fallback = `${siteBase}/api/catalog/storefront`;
  if (fallback !== candidates[0]) {
    candidates.push(fallback);
  }

  let lastError;
  for (const url of candidates) {
    try {
      const res = await fetch(url, {
        headers: {accept: 'application/json'},
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} from ${url}`);
      }
      return {data: await res.json(), source: url};
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError ?? new Error('Failed to fetch storefront catalog');
}

function buildOptimizerUrl(base, src, width) {
  const url = new URL('/_next/image', `${base}/`);
  url.searchParams.set('url', src);
  url.searchParams.set('w', String(width));
  url.searchParams.set('q', String(DEFAULT_QUALITY));
  return url.toString();
}

async function warmOne(base, task, timeoutMs) {
  const url = buildOptimizerUrl(base, task.src, task.w);
  let lastError;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: {accept: task.accept},
        signal: AbortSignal.timeout(timeoutMs),
      });
      // Drain the full response body so reverse-proxy caches commit the entry.
      await res.arrayBuffer();

      if (res.status >= 500 && attempt === 0) {
        lastError = new Error(`HTTP ${res.status}`);
        continue;
      }

      const nginxCache = (res.headers.get('x-image-cache') || '').toUpperCase();
      const nextCache = (res.headers.get('x-nextjs-cache') || '').toUpperCase();
      return {
        ok: res.ok,
        status: res.status,
        nginxCache,
        nextCache,
      };
    } catch (err) {
      lastError = err;
      if (attempt === 0) {
        continue;
      }
    }
  }

  return {
    ok: false,
    status: 0,
    nginxCache: '',
    nextCache: '',
    error: lastError instanceof Error ? lastError.message : String(lastError),
  };
}

async function runPool(items, concurrency, worker) {
  let index = 0;
  const results = new Array(items.length);
  const runnerCount = Math.min(concurrency, items.length);

  async function next() {
    while (index < items.length) {
      const current = index;
      index += 1;
      results[current] = await worker(items[current]);
    }
  }

  await Promise.all(Array.from({length: runnerCount}, () => next()));
  return results;
}

function summarizePass(results, stats) {
  for (const r of results) {
    stats.total += 1;
    if (r.ok) {
      stats.ok += 1;
    } else {
      stats.failed += 1;
    }
    if (r.nginxCache === 'HIT') stats.nginxHit += 1;
    else if (r.nginxCache === 'MISS') stats.nginxMiss += 1;

    if (r.nextCache === 'HIT') stats.nextHit += 1;
    else if (r.nextCache === 'MISS') stats.nextMiss += 1;
  }
}

async function main() {
  const startedAt = Date.now();
  const opts = parseArgs(process.argv.slice(2));
  const {data, source} = await fetchStorefront(opts.api, opts.base, opts.timeoutMs);
  const {uniqueImages, primaryImages, pass1, pass2} = collectTargets(data);

  if (opts.dryRun) {
    const sample = pass1.slice(0, 5).map((t) => buildOptimizerUrl(opts.base, t.src, t.w));
    const summary = {
      dryRun: true,
      source,
      uniqueImages,
      primaryImages,
      pass1Requests: pass1.length,
      pass2Requests: pass2.length,
      total: pass1.length + pass2.length,
      sample,
      elapsedMs: Date.now() - startedAt,
    };
    console.log(
      `[warm-image-cache] dry-run: ${uniqueImages} images (${primaryImages} primary), pass1=${pass1.length}, pass2=${pass2.length}, total=${summary.total}`,
    );
    console.log(JSON.stringify(summary));
    return;
  }

  const stats = {
    total: 0,
    ok: 0,
    nginxHit: 0,
    nginxMiss: 0,
    nextHit: 0,
    nextMiss: 0,
    failed: 0,
    elapsedMs: 0,
  };

  if (pass1.length > 0) {
    const res1 = await runPool(pass1, opts.concurrency, (task) =>
      warmOne(opts.base, task, opts.timeoutMs),
    );
    summarizePass(res1, stats);
  }

  if (pass2.length > 0) {
    const res2 = await runPool(pass2, opts.concurrency, (task) =>
      warmOne(opts.base, task, opts.timeoutMs),
    );
    summarizePass(res2, stats);
  }

  stats.elapsedMs = Date.now() - startedAt;

  console.log(
    `[warm-image-cache] source=${source} total=${stats.total} ok=${stats.ok} failed=${stats.failed} nginxHit=${stats.nginxHit} nginxMiss=${stats.nginxMiss} nextHit=${stats.nextHit} nextMiss=${stats.nextMiss} elapsedMs=${stats.elapsedMs}`,
  );
  console.log(JSON.stringify(stats));

  const healthy = stats.ok > 0 && stats.total > 0 && stats.failed / stats.total <= 0.05;
  process.exit(healthy ? 0 : 1);
}

main().catch((err) => {
  console.error(`[warm-image-cache] fatal: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
