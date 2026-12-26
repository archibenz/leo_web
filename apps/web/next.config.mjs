import createNextIntlPlugin from 'next-intl/plugin';
import {buildRelease} from './scripts/release.mjs';

const withNextIntl = createNextIntlPlugin('./i18n.ts');

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  // gzip отдаёт nginx — не держим zlib-буферы в Node и не дублируем Vary: Accept-Encoding.
  compress: false,
  // Увеличиваем лимит встроенного кеша Next (по умолчанию 50 MiB) с 8 до 32 MiB под текущий бюджет RAM.
  cacheMaxMemorySize: 32 * 1024 * 1024,
  // Релиз в отчётах об ошибках — sha коммита сборки (scripts/release.mjs).
  env: {NEXT_PUBLIC_RELEASE: buildRelease()},
  devIndicators: false,
  // Drop X-Powered-By: Next.js — leaks framework + version, gives no benefit.
  poweredByHeader: false,
  eslint: {
    // Lint runs as a separate CI step (`npm run lint`). Build is functional
    // only — warnings in legacy files shouldn't block production bundling.
    ignoreDuringBuilds: true,
  },
  typescript: {
    // Type-checking runs separately (`tsc --noEmit`, kept at 0 errors). Running
    // it again inline during `next build` is one of the heaviest memory phases —
    // it OOM-killed the full build (gradient + White) on the 2GB prod box. Skip
    // it at build time; correctness is still gated by the standalone tsc step.
    ignoreBuildErrors: true,
  },
  images: {
    // Keep this allow-list in sync with lib/imageHost.ts (ALLOWED_IMAGE_HOSTS).
    // next/image throws synchronously at render for a host that isn't listed
    // here, so the image resolvers guard admin-supplied srcs against the same
    // list and drop off-list hosts to a placeholder instead of crashing.
    remotePatterns: [
      {protocol: 'https', hostname: 'images.unsplash.com'},
      ...(process.env.NODE_ENV === 'development'
        ? [{protocol: 'http', hostname: 'localhost', port: '8080', pathname: '/uploads/**'}]
        : []),
      {protocol: 'https', hostname: 'reinasleo.com'},
      {protocol: 'https', hostname: 'www.reinasleo.com'},
    ],
    deviceSizes: [640, 828, 1080, 1440, 1920],
    imageSizes: [128, 256, 384],
    minimumCacheTTL: 2592000,
    formats: ['image/avif', 'image/webp'],
    // dangerouslyAllowSVG removed: SVG can carry CSS/foreignObject exfil and clickjacking
    // even with the per-image CSP sandbox. Brand SVGs are served as /public/*.svg (not via next/image).
  },
  experimental: {
    cpus: 2,
    memoryBasedWorkersCount: true,
    preloadEntriesOnStart: false,
    webpackMemoryOptimizations: true,
    imgOptConcurrency: 3,
    imgOptSequentialRead: true,
    optimizePackageImports: [
      '@icons-d2/react',
      'lucide-react',
      '@radix-ui/react-avatar',
      '@radix-ui/react-checkbox',
      '@radix-ui/react-collapsible',
      '@radix-ui/react-dialog',
      '@radix-ui/react-dropdown-menu',
      '@radix-ui/react-label',
      '@radix-ui/react-popover',
      '@radix-ui/react-scroll-area',
      '@radix-ui/react-select',
      '@radix-ui/react-separator',
      '@radix-ui/react-slot',
      '@radix-ui/react-switch',
      '@radix-ui/react-toggle',
      '@radix-ui/react-toggle-group',
      '@radix-ui/react-tooltip',
      'recharts',
    ],
  },
  // Shareable entry for the "White" preview variant. next.config redirects run
  // before next-intl middleware (localePrefix: 'always'), so /white-version is
  // sent to the locale-prefixed showcase before the matcher ever sees it.
  // Temporary (307) on purpose — White is a prototype; the entry may move/retire.
  async headers() {
    const assetCacheHeader = [
      {key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=2592000'},
    ];
    const iconCacheHeader = [
      {key: 'Cache-Control', value: 'public, max-age=2592000, stale-while-revalidate=604800'},
    ];
    return [
      ...['/images/:path*', '/videos/:path*', '/logos/:path*'].map((source) => ({
        source,
        headers: assetCacheHeader,
      })),
      {source: '/icons/:path*', headers: iconCacheHeader},
    ];
  },
  async redirects() {
    return [
      {source: '/white-version', destination: '/ru/white', permanent: false},
      {source: '/white-version/:path*', destination: '/ru/white/:path*', permanent: false},
    ];
  },
};

export default withNextIntl(nextConfig);
