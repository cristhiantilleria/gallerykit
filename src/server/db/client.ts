import "server-only";
import { drizzle as drizzlePg } from "drizzle-orm/postgres-js";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import postgres from "postgres";
import { env } from "../env";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
/** Anything that can run queries: the pool or an open transaction. */
export type Executor = Db | Tx;

const globalForDb = globalThis as unknown as { __gkDb?: Db; __gkSql?: postgres.Sql };

export function db(): Db {
  if (!globalForDb.__gkDb) {
    const e = env();
    const sql = postgres(e.DATABASE_URL, { max: e.DATABASE_POOL_MAX, onnotice: () => {} });
    globalForDb.__gkSql = sql;
    globalForDb.__gkDb = drizzlePg(sql, { schema }) as unknown as Db;
  }
  return globalForDb.__gkDb;
}

/** Inject a database (tests use PGlite). */
export function setDb(instance: Db) {
  globalForDb.__gkDb = instance;
}

export async function closeDb() {
  await globalForDb.__gkSql?.end({ timeout: 5 });
  globalForDb.__gkSql = undefined;
  globalForDb.__gkDb = undefined;
}
