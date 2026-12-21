import { readdir, readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

const migrations = new URL("../drizzle/", import.meta.url);
const sqlite = new DatabaseSync(":memory:");

for (const filename of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort()) {
  sqlite.exec(await readFile(new URL(filename, migrations), "utf8"));
}

// Run the built Worker and its migrations against a disposable local database.
export const DB = {
  prepare(sql) {
    const statement = sqlite.prepare(sql);
    return {
      bind(...values) {
        return {
          first: () => statement.get(...values) ?? null,
          all: () => ({ results: statement.all(...values) }),
          run: () => ({ meta: { changes: statement.run(...values).changes } }),
        };
      },
    };
  },
  batch(statements) {
    sqlite.exec("BEGIN");
    try {
      const results = statements.map((statement) => statement.run());
      sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      sqlite.exec("ROLLBACK");
      throw error;
    }
  },
};
