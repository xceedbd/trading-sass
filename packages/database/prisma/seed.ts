/* eslint-disable no-console -- CLI script output */
import { config as loadEnv } from 'dotenv';
import { DatabaseClient } from '../src/database-client.js';
import { DatabaseSeeder } from '../src/seed/database-seeder.js';

loadEnv({ path: new URL('../../../.env', import.meta.url).pathname, quiet: true });

const prisma = DatabaseClient.create({
  url: process.env['DATABASE_URL'] ?? 'mysql://trading:trading@localhost:3306/trading_sass',
});

try {
  const result = await new DatabaseSeeder(prisma).run({
    adminEmail: process.env['SEED_ADMIN_EMAIL'] ?? 'admin@example.com',
    adminPassword: process.env['SEED_ADMIN_PASSWORD'],
  });
  console.log(
    `Seeded ${String(result.plans)} plans, ${String(result.symbols)} symbols, ` +
      `${String(result.engineConfigs)} engine configs, ${String(result.settings)} settings.`,
  );
  if (result.generatedAdminPassword !== undefined) {
    console.log(
      `Admin ${result.adminEmail} created. One-time password: ${result.generatedAdminPassword}`,
    );
    console.log('Change it after first login. It will not be shown again.');
  }
} finally {
  await prisma.$disconnect();
}
