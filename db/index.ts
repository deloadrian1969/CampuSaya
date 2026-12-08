import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

// Load .env and .env.local if present (without overriding already-set process env vars)
dotenv.config({ path: path.join(projectRoot, '.env') });
dotenv.config({ path: path.join(projectRoot, '.env.local') });

let pool: pg.Pool | null = null;
let dbConnected = false;

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL || process.env.PGHOST || process.env.PGDATABASE);
}

export function isDatabaseConnected(): boolean {
  return dbConnected && pool !== null;
}

function buildPoolConfig(): pg.PoolConfig {
  const connectionString = process.env.DATABASE_URL;
  const sslEnv = String(process.env.DATABASE_SSL || '').toLowerCase();
  const wantsSsl =
    sslEnv === 'true' ||
    sslEnv === '1' ||
    sslEnv === 'require' ||
    (connectionString ? /[?&]sslmode=(require|verify-ca|verify-full)/i.test(connectionString) : false);

  const config: pg.PoolConfig = {
    max: Number(process.env.PG_POOL_MAX || 20),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  };

  if (connectionString) {
    config.connectionString = connectionString;
  }

  if (wantsSsl) {
    config.ssl = {
      rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED === 'true',
    };
  }

  return config;
}

export function getPool(): pg.Pool | null {
  if (!isDatabaseConfigured()) {
    return null;
  }
  if (!pool) {
    pool = new Pool(buildPoolConfig());
    pool.on('error', (err) => {
      console.error('[PostgreSQL] Unexpected idle client error:', err.message);
    });
  }
  return pool;
}

export async function query<T extends pg.QueryResultRow = any>(
  text: string,
  params?: any[]
): Promise<pg.QueryResult<T>> {
  const activePool = getPool();
  if (!activePool) {
    throw new Error('PostgreSQL is not configured. Set DATABASE_URL in .env.');
  }
  return activePool.query<T>(text, params);
}

export async function runMigrations(): Promise<{ applied: string[]; skipped: string[] }> {
  const activePool = getPool();
  if (!activePool) {
    throw new Error('Cannot run migrations: DATABASE_URL is not configured.');
  }

  const migrationsDir = path.join(__dirname, 'migrations');
  if (!fs.existsSync(migrationsDir)) {
    return { applied: [], skipped: [] };
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const client = await activePool.connect();
  const applied: string[] = [];
  const skipped: string[] = [];

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(128) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const existingRes = await client.query<{ version: string }>('SELECT version FROM schema_migrations');
    const existingVersions = new Set(existingRes.rows.map((r) => r.version));

    for (const file of files) {
      if (existingVersions.has(file)) {
        skipped.push(file);
        continue;
      }

      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
        await client.query('COMMIT');
        applied.push(file);
        console.log(`[PostgreSQL] Applied migration: ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
  } finally {
    client.release();
  }

  return { applied, skipped };
}

export async function initDatabase(): Promise<boolean> {
  if (!isDatabaseConfigured()) {
    console.warn('[PostgreSQL] DATABASE_URL is not set. Running in in-memory fallback mode until DATABASE_URL is configured.');
    dbConnected = false;
    return false;
  }

  try {
    const activePool = getPool();
    if (!activePool) return false;
    await activePool.query('SELECT 1');
    dbConnected = true;
    const { applied, skipped } = await runMigrations();
    console.log(
      `[PostgreSQL] Connected and schema ready (applied: ${applied.length}, already applied: ${skipped.length}).`
    );
    return true;
  } catch (err: any) {
    dbConnected = false;
    console.error('[PostgreSQL] Connection or migration error:', err?.message || err);
    return false;
  }
}

export async function healthCheck(): Promise<{ connected: boolean; configured: boolean; latencyMs?: number; error?: string }> {
  const configured = isDatabaseConfigured();
  if (!configured) {
    return { connected: false, configured: false, error: 'DATABASE_URL not configured' };
  }
  const start = Date.now();
  try {
    await query('SELECT 1');
    dbConnected = true;
    return { connected: true, configured: true, latencyMs: Date.now() - start };
  } catch (err: any) {
    dbConnected = false;
    return { connected: false, configured: true, error: err?.message || 'Connection failed' };
  }
}

export async function closeDatabase(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
    dbConnected = false;
  }
}
