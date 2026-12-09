import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DatabaseSync } from "node:sqlite";
import worker from "../dist/server/index.js";

const migrations = new URL("../drizzle/", import.meta.url);
const sqlite = new DatabaseSync(":memory:");

for (const filename of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort()) {
  sqlite.exec(await readFile(new URL(filename, migrations), "utf8"));
}

// Run the built Worker and its migrations against a disposable local database.
const DB = {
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

const port = Number(process.env.COUNT_ME_IN_PORT ?? "3301");
const env = {
  DB,
  ONEMAP_ROUTING_TOKEN: process.env.ONEMAP_ROUTING_TOKEN,
  ONEMAP_API_EMAIL: process.env.ONEMAP_API_EMAIL,
  ONEMAP_API_PASSWORD: process.env.ONEMAP_API_PASSWORD,
  LTA_DATAMALL_ACCOUNT_KEY: process.env.LTA_DATAMALL_ACCOUNT_KEY,
  GOOGLE_PLACES_API_KEY: process.env.GOOGLE_PLACES_API_KEY,
};

const server = createServer(async (incoming, outgoing) => {
  try {
    const method = incoming.method ?? "GET";
    const payload = ["GET", "HEAD"].includes(method) ? {} : { body: incoming, duplex: "half" };
    const request = new Request(new URL(incoming.url ?? "/", `http://127.0.0.1:${port}`), {
      method, headers: incoming.headers, ...payload,
    });
    const response = await worker.fetch(request, env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body && method !== "HEAD") await pipeline(Readable.fromWeb(response.body), outgoing);
    else outgoing.end();
  } catch (error) {
    console.error(error);
    if (!outgoing.headersSent) outgoing.writeHead(500);
    if (!outgoing.destroyed) outgoing.end();
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Count Me In is running at http://127.0.0.1:${server.address().port}`);
});
