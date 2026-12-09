import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from './generated/prisma/client.js';

export interface DatabaseClientOptions {
  /** `mysql://user:pass@host:port/db` */
  url: string;
  /** Max pooled connections (default 10). */
  connectionLimit?: number;
  /** Log every SQL query (development only). */
  logQueries?: boolean;
}

/**
 * Builds the Prisma client with the MySQL/MariaDB driver adapter (Prisma 7
 * requires an adapter). Create one per process and register it in the DI
 * container; call `disconnect` on shutdown.
 */
export class DatabaseClient {
  static create(options: DatabaseClientOptions): PrismaClient {
    const adapter = new PrismaMariaDb(DatabaseClient.toPoolConfig(options));
    return new PrismaClient({
      adapter,
      ...(options.logQueries === true ? { log: ['query', 'warn', 'error'] as const } : {}),
    });
  }

  /**
   * Converts a `mysql://` URL into mariadb pool settings (UTC).
   *
   * MySQL 8 authenticates with `caching_sha2_password`. Without TLS, the
   * first login after a server restart needs the server's RSA key, so
   * `allowPublicKeyRetrieval` is on unless the URL asks for TLS
   * (`?ssl=true`, recommended in production), where it isn't needed.
   */
  static toPoolConfig(options: DatabaseClientOptions): {
    host: string;
    port: number;
    user: string;
    password: string;
    database: string;
    connectionLimit: number;
    timezone: string;
    ssl: boolean;
    allowPublicKeyRetrieval: boolean;
  } {
    const url = new URL(options.url);
    if (url.protocol !== 'mysql:' && url.protocol !== 'mariadb:') {
      throw new Error(`Unsupported database URL protocol: ${url.protocol}`);
    }
    const ssl = url.searchParams.get('ssl') === 'true';
    return {
      host: url.hostname,
      port: url.port === '' ? 3306 : Number(url.port),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: url.pathname.replace(/^\//, ''),
      connectionLimit: options.connectionLimit ?? 10,
      timezone: 'Z',
      ssl,
      allowPublicKeyRetrieval: !ssl,
    };
  }
}
