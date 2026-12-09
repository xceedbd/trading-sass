import { execSync } from 'node:child_process';

/**
 * When TEST_DATABASE_URL is set (local `pnpm services:up` or CI), reset that
 * apply the committed migrations to it (non-destructive `migrate deploy`).
 * Tests are written to be re-runnable on the same database.
 */
export default function setup(): void {
  const url = process.env['TEST_DATABASE_URL'];
  if (url === undefined || url === '') return;
  execSync('pnpm exec prisma migrate deploy', {
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: url },
  });
}
