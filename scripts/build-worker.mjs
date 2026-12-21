import assembleWorker from "./assemble-worker.mjs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
const assets = {};
for (const filename of await readdir("dist/assets")) {
  const kind = filename.endsWith(".js") ? "text/javascript" : filename.endsWith(".css") ? "text/css"
    : filename.endsWith(".webp") ? "image/webp" : filename.endsWith(".svg") ? "image/svg+xml" : null;
  if (!kind) throw new Error("Unknown asset type: " + filename);
  assets["/assets/" + filename] = [kind, await readFile("dist/assets/" + filename, kind === "image/webp" ? "base64" : "utf8")];
}
assets["/"] = ["text/html; charset=utf-8", await readFile("dist/index.html", "utf8")];
assets["/travel"] = assets["/"];
await mkdir("dist/server", { recursive: true });
await writeFile("dist/server/index.js", await assembleWorker(assets));
