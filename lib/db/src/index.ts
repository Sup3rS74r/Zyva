import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

function resolveSslConfig(): pg.PoolConfig["ssl"] {
  const mode = process.env.DATABASE_SSL?.trim().toLowerCase();
  if (mode === "false" || mode === "0" || mode === "disable") return false;
  if (mode === "no-verify") return { rejectUnauthorized: false };
  if (mode === "true" || mode === "1" || mode === "require") return { rejectUnauthorized: true };
  return undefined;
}

const poolMax = Number(process.env.DB_POOL_MAX ?? "5");

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: resolveSslConfig(),
  max: Number.isFinite(poolMax) && poolMax > 0 ? poolMax : 5,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});
export const db = drizzle(pool, { schema });

export * from "./schema";
