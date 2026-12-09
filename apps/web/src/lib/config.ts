/** Public runtime config (inlined at build time by Next.js). */
export const publicConfig = {
  apiUrl: process.env['NEXT_PUBLIC_API_URL'] ?? 'http://localhost:4000/api/v1',
  appName: 'Trading SaaS',
} as const;
