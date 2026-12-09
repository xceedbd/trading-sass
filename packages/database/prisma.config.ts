import { config as loadEnv } from 'dotenv';
import { defineConfig } from 'prisma/config';

// Load the repo-root .env (Prisma 7 no longer loads env files itself).
loadEnv({ path: new URL('../../.env', import.meta.url).pathname, quiet: true });

const LOCAL_URL = 'mysql://trading:trading@localhost:3306/trading_sass';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    // `prisma generate` doesn't connect, so a local default keeps it working without .env.
    url: process.env['DATABASE_URL'] ?? LOCAL_URL,
    shadowDatabaseUrl:
      process.env['SHADOW_DATABASE_URL'] ??
      'mysql://trading:trading@localhost:3306/trading_sass_shadow',
  },
});
