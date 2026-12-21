import mrtNetwork from "../convinience/mrtNetwork.json" with { type: "json" };

const mrtLineNames = {
  NS: "North–South Line",
  EW: "East–West Line",
  CG: "East–West Line (airport branch)",
  NE: "North East Line",
  CC: "Circle Line",
  "CC-shuttle": "Circle Line (Dhoby Ghaut service)",
  DT: "Downtown Line",
  TE: "Thomson–East Coast Line",
};

const mrtPlatformId = (station, service) => station + "|" + service;
const estimatesByDestination = new Map();
let mrtPlatformGraph;

function buildMrtPlatformGraph() {
  const platforms = new Map();
  const platformsByStation = new Map();
  for (const [service, stops] of Object.entries(mrtNetwork.services)) {
    const line = stops.map((station) => {
      const id = mrtPlatformId(station, service);
      if (!platforms.has(id)) {
        platforms.set(id, { station, service, links: [] });
        const groups = platformsByStation.get(station) ?? [];
        groups.push(id);
        platformsByStation.set(station, groups);
      }
      return id;
    });
    for (let index = 1; index < line.length; index += 1) {
      const before = line[index - 1];
      const after = line[index];
      const origin = mrtNetwork.stations[stops[index - 1]].point;
      const destination = mrtNetwork.stations[stops[index]].point;
      // At Singapore's latitude, 111 km per degree is sufficient for a rough distance estimate.
      const kilometres = Math.hypot(origin[0] - destination[0], origin[1] - destination[1]) * 111;
      const minutes = Math.max(2, Math.round(1.25 + kilometres * 1.45));
      platforms.get(before).links.push({ id: after, minutes });
      platforms.get(after).links.push({ id: before, minutes });
    }
  }
  for (const group of platformsByStation.values()) {
    for (const from of group) {
      for (const to of group) {
        if (from !== to) platforms.get(from).links.push({ id: to, minutes: 5 });
      }
    }
  }
  return { platforms, platformsByStation };
}

// Estimate the fastest path to each meetup station using train hops, transfer time and an initial wait.
// Use the same estimates in the planner and personal travel view.
function typicalMrtJourney(origin, destination, stops) {
  mrtPlatformGraph ??= buildMrtPlatformGraph();
  const { platforms, platformsByStation } = mrtPlatformGraph;
  const starts = platformsByStation.get(origin);
  if (!starts) return null;
  stops?.push(origin);
  if (origin === destination) return { normalMinutes: 5, lineSummary: "Already at " + destination + " MRT. Walk to the meetup." };

  if (!estimatesByDestination.has(destination)) {
    const minutes = new Map();
    const next = new Map();
    const pending = new Set(platformsByStation.get(destination));
    for (const id of pending) minutes.set(id, 0);
    while (pending.size) {
      let nearest;
      for (const id of pending) {
        if (nearest === undefined || minutes.get(id) < minutes.get(nearest)) nearest = id;
      }
      pending.delete(nearest);
      for (const link of platforms.get(nearest).links) {
        const time = minutes.get(nearest) + link.minutes;
        if (time >= (minutes.get(link.id) ?? Infinity)) continue;
        minutes.set(link.id, time);
        next.set(link.id, nearest);
        pending.add(link.id);
      }
    }
    estimatesByDestination.set(destination, { minutes, next });
  }
  const { minutes, next } = estimatesByDestination.get(destination);
  const first = starts.reduce((best, id) => (minutes.get(id) ?? Infinity) < (minutes.get(best) ?? Infinity) ? id : best);
  if (!minutes.has(first)) return null;

  const legs = [];
  for (let id = first; next.has(id); id = next.get(id)) {
    const from = platforms.get(id);
    const to = platforms.get(next.get(id));
    if (from.service !== to.service) continue;
    stops?.push(to.station);
    const current = legs.at(-1);
    if (current?.service === from.service) current.destination = to.station;
    else legs.push({ service: from.service, destination: to.station });
  }
  return {
    normalMinutes: minutes.get(first) + 6,
    lineSummary: legs.map((leg) => mrtLineNames[leg.service] + " to " + leg.destination).join(" → "),
  };
}

export { typicalMrtJourney };
