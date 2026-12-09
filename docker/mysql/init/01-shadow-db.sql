-- Prisma `migrate dev` needs a shadow database; also create a test database
-- for integration tests (F-009). Runs only on first start of an empty volume.
CREATE DATABASE IF NOT EXISTS trading_sass_shadow CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS trading_sass_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL PRIVILEGES ON trading_sass_shadow.* TO 'trading'@'%';
GRANT ALL PRIVILEGES ON trading_sass_test.* TO 'trading'@'%';
FLUSH PRIVILEGES;
