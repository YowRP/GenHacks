import assert from "node:assert/strict";
import test from "node:test";
import network from "../src/convinience/mrtNetwork.json" with { type: "json" };
import { guideStops } from "../src/convinience/journeyGuide.ts";

test("Every overview route follows connected MRT stops to the chosen station", () => {
  const links = new Set();
  for (const service of Object.values(network.services)) {
    service.slice(1).forEach((stop, i) => {
      links.add(service[i] + "|" + stop);
      links.add(stop + "|" + service[i]);
    });
  }
  for (const end of ["Dhoby Ghaut", "Clarke Quay", "Bugis", "HarbourFront"]) {
    for (const origin of Object.keys(network.stations)) {
      const { train } = guideStops(origin, end, false);
      assert.equal(train[0], origin);
      assert.equal(train.at(-1), end);
      train.slice(1).forEach((stop, i) => assert.ok(links.has(train[i] + "|" + stop), origin + " to " + end));
    }
  }
});

test("The backup skips the disrupted Circle Line leg and uses the walk to Buona Vista", () => {
  for (const end of ["Dhoby Ghaut", "Clarke Quay"]) {
    const { walk, train } = guideStops("one-north", end, true);
    assert.deepEqual(walk, ["one-north", "Buona Vista"]);
    assert.equal(train[0], "Buona Vista");
    assert.ok(train.includes("Outram Park"));
    assert.equal(train.at(-1), end);
  }
});
