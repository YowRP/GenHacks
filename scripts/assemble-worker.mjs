import { readFile } from "node:fs/promises";
const source = name => readFile(new URL("../" + name, import.meta.url), "utf8");

export default async function assembleWorker(assets) {
  const routes = (await source("worker/routes.js")).replace("export async function", "async function");
  const quickReview = await source("worker/quick-review.js");
  const quickPlacesSource = await source("worker/quick-places.js");
  const quickDietarySources = JSON.parse(await source("worker/quick-dietary-sources.json"));
  const travelConditions = await source("worker/travel-conditions.js");
  const outing = await source("worker/outing-review.js");
  const outingVoting = await source("worker/outing-voting.js");
  const outingPlanner = await source("worker/outing-planner.js");
  const outingPlacesSource = await source("worker/outing-places.js");
  const outingCatalogue = JSON.parse(await source("worker/outing-catalogue.json"));
  const outingOptions = JSON.parse(await source("src/convinience/outingOptions.json"));
  const crowdAreas = JSON.parse(await source("src/convinience/crowdAreas.json"));
  const engine = (await source("src/demo/engine.js"))
    .replace(/^import .*;$/gm, "").replace(/^export (const|function) /gm, "$1 ");
  const mrtEstimates = (await source("src/demo/mrt-estimates.js"))
    .replace(/^import .*;$/gm, "").replace(/^export \{ typicalMrtJourney \};$/m, "");
  const mrtNetwork = JSON.parse(await source("src/convinience/mrtNetwork.json"));
  const groupJourney = await source("worker/group-journey.js");
  const journeyPoints = JSON.parse(await source("src/convinience/journeyPoints.json"));
  return [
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
    else headers["Cache-Control"] = "public, max-age=31536000, immutable";
    const body = asset[0] === "image/webp" ? Uint8Array.from(atob(asset[1]), c => c.charCodeAt(0)) : asset[1];
    return new Response(body, { headers });
  }};
  `;
}
