import { spawn } from "node:child_process";
import type { Id } from "@/domain/types";

/** Set by `pnpm test:db`: the folder of a PostgreSQL that runs only for these tests. */
export const socket = process.env.DB_TEST_SOCKET;
/** One database for the tests in SQL, and one behind the stand-in for Supabase. */
type Database = "sql" | "http";

/** Runs SQL on its own connection, so parallel calls really race. Gives the last line of the answer. */
export function psql(database: Database, sql: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const options = ["-h", socket!, "-U", "postgres", "-d", database, "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"];
    const child = spawn("psql", options);
    let out = "";
    let error = "";
    child.stdout.setEncoding("utf8").on("data", (text: string) => (out += text));
    child.stderr.setEncoding("utf8").on("data", (text: string) => (error += text));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(out.trimEnd().split("\n").at(-1)!) : reject(new Error(error))));
    child.stdin.end(sql);
  });
}

/** How many rows each table has for this person. Asked of the database, so that a table made later is in it too. */
export async function rowsOf(database: Database, userId: Id): Promise<Record<string, number>> {
  const names = await psql(database, "select string_agg(table_name, ',') from information_schema.columns where table_schema = 'public' and column_name = 'user_id'");
  return Object.fromEntries(await Promise.all(names.split(",").map(async (table) =>
    [table, Number(await psql(database, `select count(*) from public.${table} where user_id = '${userId}'`))] as const)));
}
