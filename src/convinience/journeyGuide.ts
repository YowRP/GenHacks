import network from "./mrtNetwork.json" with { type: "json" };
import { typicalMrtJourney } from "../demo/mrt-estimates.js";

type Point = [number, number];
export const mrtOrigins = new Map<string, Point>(Object.entries(network.stations)
  .map(([name, { point: [lat, lng] }]) => [name.toLowerCase(), [lat, lng]]));

function between(line: string[], start: string, end: string) {
  const a = line.indexOf(start), b = line.indexOf(end);
  return a < b ? line.slice(a, b + 1) : line.slice(b, a + 1).reverse();
}

// The two demo venues use hand-picked transfers for three starting stations.
// Follow the same legs as their written instructions, including the simulated walk.
export function guideStops(origin: string, destination: string, backup: boolean) {
  const { EW, NS, NE, DT } = network.services;
  if (destination === "Clarke Quay" || destination === "Dhoby Ghaut") {
    if (origin === "one-north") {
      const via = destination === "Dhoby Ghaut" && !backup ? "City Hall" : "Outram Park";
      const train = between(EW, "Buona Vista", via).concat(between(via === "City Hall" ? NS : NE, via, destination).slice(1));
      return backup ? { train, walk: [origin, "Buona Vista"] } : { train: [origin, ...train] };
    }
    if (origin === "Telok Ayer") {
      return { train: between(DT, origin, "Chinatown").concat(between(NE, "Chinatown", destination).slice(1)) };
    }
    if (origin === "Serangoon") return { train: between(NE, origin, destination) };
  }
  const train: string[] = [];
  if (!typicalMrtJourney(origin, destination, train)) return null;
  return { train };
}

export function stationGuide(origin: string, destination: string, backup: boolean) {
  const stops = guideStops(origin, destination, backup);
  if (!stops || stops.train.length < 2) return;
  const coordinates = (names: string[]) => names.map((name) => mrtOrigins.get(name.toLowerCase())!);
  const train = coordinates(stops.train);
  return stops.walk
    ? { paths: [coordinates(stops.walk), train], pathModes: ["Walk", "Train"] }
    : { paths: [train], pathModes: ["Train"] };
}
