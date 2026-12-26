// Minimal warm SVG blur placeholder matching .wv-ph (#f5f2ed -> #e8e2d9).
// Next.js wraps blurDataURL in an <feGaussianBlur stdDeviation="20"/> filter,
// turning the two-tone 2:3 diagonal split into a soft warm gradient (< 220 B).
// Decoded SVG:
// <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 3"><path fill="#f5f2ed" d="M0 0h2v3H0z"/><path fill="#e8e2d9" d="M0 2L2 1v2H0z"/></svg>
export const WARM_BLUR_DATA_URL =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyIDMiPjxwYXRoIGZpbGw9IiNmNWYyZWQiIGQ9Ik0wIDBoMnYzSDB6Ii8+PHBhdGggZmlsbD0iI2U4ZTJkOSIgZD0iTTAgMkwyIDF2MkgweiIvPjwvc3ZnPg==';
