import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Self-contained server build for Docker (F-046).
  output: 'standalone',
  outputFileTracingRoot: new URL('../..', import.meta.url).pathname,
};

export default nextConfig;
