import { Pool } from 'pg';

/**
 * Thin database access layer.
 *
 * Everything server-side reads and writes through this module so the whole app
 * can run against:
 *  - a real Postgres (Supabase in production) via DATABASE_URL, or
 *  - an injected executor (scripts/verify-data.ts runs the same SQL on pglite).
 *
 * There is deliberately no in-memory fallback: state that only lives in the
 * process does not survive a restart or a second instance, and that was the
 * source of the original bugs (Meta sessions and webhook events were lost).
 */

export interface QueryResult<T> {
  rows: T[];
  rowCount: number;
}

export interface DbExecutor {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<QueryResult<T>>;
}

let injectedExecutor: DbExecutor | null = null;

export function setDbExecutor(executor: DbExecutor | null): void {
  injectedExecutor = executor;
}

let pool: Pool | null = null;

function requireDatabaseUrl(): string {
  const url = process.env['DATABASE_URL'];
  if (!url) {
    throw new Error(
      'MISSING_DATABASE_URL: set DATABASE_URL (Postgres connection string, include sslmode=require for Supabase).'
    );
  }
  return url;
}

export function isDbConfigured(): boolean {
  return Boolean(injectedExecutor) || Boolean(process.env['DATABASE_URL']);
}

/**
 * Managed Postgres hands out URLs with `sslmode=require`. pg 8.x maps `require`
 * to libpq's `verify-full`, so the pooler's certificate chain is rejected with
 * SELF_SIGNED_CERT_IN_CHAIN before a single query runs. In a connection string
 * `require` means "this connection is encrypted", not "pin the CA", so the TLS
 * stays and the pinning goes; an explicit `verify-full`/`verify-ca` is honored.
 */
function connectionSettings(rawUrl: string): {
  connectionString: string;
  ssl?: { rejectUnauthorized: boolean };
} {
  const match = rawUrl.match(/[?&]sslmode=([^&]*)/i);
  const mode = (match?.[1] ?? '').toLowerCase();
  if (!mode || mode === 'verify-full' || mode === 'verify-ca') {
    return { connectionString: rawUrl };
  }
  const stripped = rawUrl
    .replace(/([?&])sslmode=[^&]*/i, '$1')
    .replace(/\?&/, '?')
    .replace(/[?&]$/, '');
  return { connectionString: stripped, ssl: { rejectUnauthorized: false } };
}

function getPool(): Pool {
  if (!pool) {
    const { connectionString, ssl } = connectionSettings(requireDatabaseUrl());
    pool = new Pool({
      connectionString,
      ssl,
      max: Number(process.env['DATABASE_POOL_MAX']) || 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
    pool.on('error', (err) => {
      console.error('Unexpected Postgres pool error:', err.message);
    });
  }
  return pool;
}

/**
 * Opens one connection the way production does (a pool on the connection
 * string) and runs a trivial query.
 *
 * `npm run db:verify` calls this: the pglite executor proves the SQL and the
 * routes, but it cannot prove the connection. A TLS, DNS or credential failure
 * on the real database used to surface only on the live panel, where a rejected
 * async route answered nothing at all.
 */
export async function verifyLiveConnection(rawUrl?: string): Promise<{ ms: number }> {
  const { connectionString, ssl } = connectionSettings(rawUrl ?? requireDatabaseUrl());
  const probe = new Pool({
    connectionString,
    ssl,
    max: 1,
    idleTimeoutMillis: 1_000,
    connectionTimeoutMillis: 10_000,
  });
  const startedAt = Date.now();
  try {
    await probe.query('select 1 as ok');
    return { ms: Date.now() - startedAt };
  } finally {
    await probe.end().catch(() => undefined);
  }
}

export function getDb(): DbExecutor {
  if (injectedExecutor) return injectedExecutor;
  const activePool = getPool();
  return {
    async query<T>(sql: string, params?: unknown[]): Promise<QueryResult<T>> {
      const result = await activePool.query(sql, params as unknown[] | undefined);
      return {
        rows: result.rows as T[],
        rowCount: result.rowCount ?? 0,
      };
    },
  };
}

export async function query<T = Record<string, unknown>>(
  sql: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  return getDb().query<T>(sql, params);
}

export async function many<T = Record<string, unknown>>(
  sql: string,
  params?: unknown[]
): Promise<T[]> {
  const result = await getDb().query<T>(sql, params);
  return result.rows;
}

export async function one<T = Record<string, unknown>>(
  sql: string,
  params?: unknown[]
): Promise<T | null> {
  const result = await getDb().query<T>(sql, params);
  return result.rows[0] ?? null;
}

/**
 * Runs the callback inside a transaction. With an injected executor (pglite,
 * tests) the callback simply runs on that single connection.
 */
export async function withTransaction<T>(
  run: (exec: DbExecutor) => Promise<T>
): Promise<T> {
  if (injectedExecutor) return run(injectedExecutor);

  const client = await getPool().connect();
  const exec: DbExecutor = {
    async query<R>(sql: string, params?: unknown[]): Promise<QueryResult<R>> {
      const result = await client.query(sql, params as unknown[] | undefined);
      return { rows: result.rows as R[], rowCount: result.rowCount ?? 0 };
    },
  };
  try {
    await client.query('begin');
    const result = await run(exec);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Throws a readable error if the database is unreachable. Called at boot. */
export async function assertDatabaseReady(): Promise<void> {
  const row = await one<{ ok: number }>('select 1 as ok');
  if (!row || row.ok !== 1) {
    throw new Error('Database did not answer the readiness probe.');
  }
}
