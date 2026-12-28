import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";

/** The migration that every test database gets: the file that is deployed, not a copy. */
export const MIGRATION_SQL = readFileSync(
  resolve(process.cwd(), "supabase/migrations/20261228160000_class_release.sql"),
  "utf8",
);

export interface TestDb { name: string; url: string; pool: pg.Pool; close(): Promise<void> }

interface Cluster { port: number; server: EmbeddedPostgres }
let cluster: Promise<Cluster> | undefined;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

/** One Postgres 17 cluster per test file, started on first use. Each test file gets its own databases. */
function startCluster(): Promise<Cluster> {
  cluster ??= (async () => {
    const port = await freePort();
    const server = new EmbeddedPostgres({
      databaseDir: mkdtempSync(join(tmpdir(), "codedojo-pg-")),
      port, user: "postgres", password: "postgres", authMethod: "password", persistent: false,
      onLog: () => {}, onError: () => {},
    });
    await server.initialise();
    await server.start();
    return { port, server };
  })();
  return cluster;
}

/** An empty database. Call `migrate` to apply the class release migration. */
export async function newTestDb(): Promise<TestDb> {
  const { port, server } = await startCluster();
  const name = `t_${randomBytes(6).toString("hex")}`;
  await server.createDatabase(name);
  const url = `postgres://postgres:postgres@127.0.0.1:${port}/${name}`;
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  return { name, url, pool, close: () => pool.end() };
}

/** Supabase has these two roles. The migration must work when they exist. */
export async function createBrowserRoles(pool: pg.Pool): Promise<void> {
  await pool.query(`
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    end $$;
  `);
}

export async function migrate(pool: pg.Pool): Promise<void> {
  await pool.query(MIGRATION_SQL);
}
