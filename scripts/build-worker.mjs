import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
const assets = {};
for (const filename of await readdir("dist/assets")) {
  const kind = filename.endsWith(".js") ? "text/javascript" : "text/css";
  assets["/assets/" + filename] = [kind, await readFile("dist/assets/" + filename, "utf8")];
}
assets["/"] = ["text/html; charset=utf-8", await readFile("dist/index.html", "utf8")];
assets["/travel"] = assets["/"];
const routes = (await readFile("worker/routes.js", "utf8")).replace("export async function", "async function");
const quickReview = await readFile("worker/quick-review.js", "utf8");
const quickPlacesSource = await readFile("worker/quick-places.js", "utf8");
const quickDietarySources = JSON.parse(await readFile("worker/quick-dietary-sources.json", "utf8"));
const travelConditions = await readFile("worker/travel-conditions.js", "utf8");
const outing = await readFile("worker/outing-review.js", "utf8");
const outingVoting = await readFile("worker/outing-voting.js", "utf8");
const outingPlanner = await readFile("worker/outing-planner.js", "utf8");
const outingPlacesSource = await readFile("worker/outing-places.js", "utf8");
const outingCatalogue = JSON.parse(await readFile("worker/outing-catalogue.json", "utf8"));
const outingOptions = JSON.parse(await readFile("src/convinience/outingOptions.json", "utf8"));
const crowdAreas = JSON.parse(await readFile("src/convinience/crowdAreas.json", "utf8"));
const engine = (await readFile("src/demo/engine.js", "utf8"))
  .replace(/^import .*;$/gm, "").replace(/^export (const|function) /gm, "$1 ");
const mrtEstimates = (await readFile("src/demo/mrt-estimates.js", "utf8"))
  .replace(/^import .*;$/gm, "").replace(/^export \{ typicalMrtJourney \};$/m, "");
const mrtNetwork = JSON.parse(await readFile("src/convinience/mrtNetwork.json", "utf8"));
const groupJourney = await readFile("worker/group-journey.js", "utf8");
const journeyPoints = JSON.parse(await readFile("src/convinience/journeyPoints.json", "utf8"));
await mkdir("dist/server", { recursive: true });
await writeFile("dist/server/index.js", [
  "const mrtNetwork = " + JSON.stringify(mrtNetwork) + ";",
  mrtEstimates, engine, routes, quickReview, outing, outingVoting, outingPlanner, outingPlacesSource, quickPlacesSource, travelConditions, groupJourney,
  "const outingCatalogue = " + JSON.stringify(outingCatalogue) + ";",
  "const outingOptions = " + JSON.stringify(outingOptions) + ";",
  "const quickDietarySources = " + JSON.stringify(quickDietarySources) + ";",
  "const crowdAreas = " + JSON.stringify(crowdAreas) + ";",
  "const journeyPoints = " + JSON.stringify(journeyPoints) + ";",
].join("\n") + "\nconst assets = " + JSON.stringify(assets) + `;
export default { async fetch(request, env) {
  const path = new URL(request.url).pathname;
  if (path === "/api/group-journey") return groupJourney(request, env);
  if (path === "/api/bus-191-arrivals") return bus191Arrivals(request, env);
  if (path === "/api/travel-conditions") return liveTravelConditions(request, env);
  if (path.startsWith("/api/shared/")) {
    try { return await sharedMeetups(request, env.DB, env); }
    catch { return json({error:"Shared meetup service is temporarily unavailable."},503); }
  }
  const asset = assets[path];
  if (!Array.isArray(asset)) return new Response("Not found", {status:404});
  const headers = { "Content-Type": asset[0], "Referrer-Policy": "no-referrer" };
  if (asset[0].startsWith("text/html")) headers["Cache-Control"] = "no-store";
  return new Response(asset[1], { headers });
}};
`);
