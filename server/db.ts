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

function getPool(): Pool {
  if (!pool) {
    pool = new Pool({
      connectionString: requireDatabaseUrl(),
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
