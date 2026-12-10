import type { NextConfig } from 'next';

/**
 * Security headers on every page (F-044). No script/style CSP yet: Next
 * inlines bootstrap scripts, so a strict CSP needs nonces (see
 * docs/SECURITY_REVIEW.md). These directives are safe without them.
 */
const securityHeaders = [
  {
    key: 'Content-Security-Policy',
    value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
  },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Self-contained server build for Docker (F-046).
  output: 'standalone',
  outputFileTracingRoot: new URL('../..', import.meta.url).pathname,
  headers() {
    return Promise.resolve([{ source: '/:path*', headers: securityHeaders }]);
  },
};

export default nextConfig;
