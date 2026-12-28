import type pg from "pg";
import type { Db } from "./deps";

type Runner = (sql: string, values?: unknown[]) => Promise<{ rows: unknown[] }>;

/** Wraps a pool, or one client that is already in a transaction. Values always travel as parameters. */
function bind(run: Runner, begin: (work: (db: Db) => Promise<unknown>) => Promise<unknown>): Db {
  const db: Db = {
    async query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<T[]> {
      const result = await run(sql, values);
      return result.rows as T[];
    },
    tx<T>(work: (db: Db) => Promise<T>): Promise<T> {
      return begin(work) as Promise<T>;
    },
  };
  return db;
}

/** A database over `pg`. `tx` takes one connection, commits when `work` returns and rolls back when it throws. */
export function createDb(pool: pg.Pool): Db {
  const transaction = async (work: (db: Db) => Promise<unknown>): Promise<unknown> => {
    const client = await pool.connect();
    try {
      await client.query("begin");
      const result = await work(clientDb(client));
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  };
  return bind((sql, values) => pool.query(sql, values), transaction);
}

function clientDb(client: pg.PoolClient): Db {
  let depth = 0;
  // Inside a transaction a nested `tx` becomes a savepoint, so a failed part rolls back alone.
  const nested = async (work: (db: Db) => Promise<unknown>): Promise<unknown> => {
    const name = `sp${++depth}`;
    await client.query(`savepoint ${name}`);
    try {
      const result = await work(self);
      await client.query(`release savepoint ${name}`);
      return result;
    } catch (error) {
      await client.query(`rollback to savepoint ${name}`);
      throw error;
    }
  };
  const self: Db = bind((sql, values) => client.query(sql, values), nested);
  return self;
}
