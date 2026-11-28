/**
 * Applies SQL migrations in ./drizzle to DATABASE_URL.
 * Safe to run concurrently (advisory lock) and repeatedly (already-applied migrations are skipped).
 */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required to run migrations.");
  process.exit(1);
}

const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  await sql`select pg_advisory_lock(727274)`;
  await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });
  const [row] = await sql`select count(*)::int as n from drizzle.__drizzle_migrations`;
  console.log(`Migrations up to date (${row?.n ?? 0} applied).`);
} catch (err) {
  console.error("Migration failed:", err);
  process.exitCode = 1;
} finally {
  await sql`select pg_advisory_unlock(727274)`.catch(() => {});
  await sql.end();
}
