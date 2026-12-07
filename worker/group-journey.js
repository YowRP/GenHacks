const mrtOriginPoints = new Map(Object.entries(mrtNetwork.stations)
  .map(([name, station]) => [name.toLowerCase(), station.point]));
const oneMapBase = "https://www.onemap.gov.sg";
const singaporeJourneyClock = new Intl.DateTimeFormat("en-SG", {
  hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Singapore",
});
let oneMapSession;

function hasOneMapAccount(env) {
  return Boolean(env.ONEMAP_API_EMAIL?.trim() && env.ONEMAP_API_PASSWORD);
}

async function oneMapToken(env, refresh = false) {
  const email = env.ONEMAP_API_EMAIL?.trim();
  const cached = oneMapSession;
  if (!refresh && cached?.email === email && cached.expiresAt > Date.now() + 60_000) return cached.token;
  if (!refresh && env.ONEMAP_ROUTING_TOKEN?.trim()) return env.ONEMAP_ROUTING_TOKEN.trim();
  if (!hasOneMapAccount(env)) return null;

  const response = await fetch(oneMapBase + "/api/auth/post/getToken", {
    method: "POST", redirect: "error", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: env.ONEMAP_API_PASSWORD }), signal: AbortSignal.timeout(6500),
  });
  if (!response.ok) return null;
  const data = await response.json();
  const token = typeof data.access_token === "string" ? data.access_token.trim() : "";
  const expiresAt = Number(data.expiry_timestamp) * 1000;
  if (!token || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;
  oneMapSession = { email, token, expiresAt };
  return token;
}

function decodeJourneyPath(encoded) {
  if (typeof encoded !== "string" || !encoded || encoded.length > 25000) return [];
  const coordinates = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  function part() {
    let value = 0;
    let shift = 0;
    while (index < encoded.length && shift < 30) {
      const bit = encoded.charCodeAt(index++) - 63;
      if (bit < 0 || bit > 63) break;
      value |= (bit & 31) << shift;
      if (bit < 32) return value & 1 ? ~(value >> 1) : value >> 1;
      shift += 5;
    }
    throw new Error("Invalid route path");
  }
  try {
    while (index < encoded.length) {
      lat += part();
      lng += part();
      const point = [lat / 1e5, lng / 1e5];
      if (point[0] < 1.1 || point[0] > 1.55 || point[1] < 103.5 || point[1] > 104.1) return [];
      coordinates.push(point);
    }
    return coordinates.length > 1 ? coordinates : [];
  } catch {
    return [];
  }
}

async function groupJourney(request, env) {
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  const { searchParams } = new URL(request.url);
  const [start, end, date, departure] = ["start", "end", "date", "departure"].map((param) => searchParams.get(param));
  const origin = mrtOriginPoints.get(start);
  const day = new Date(date + "T00:00:00Z");
  if (!origin || !Object.hasOwn(journeyPoints, end) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date ?? "") || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(departure ?? "") ||
      !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date) {
    return Response.json({ journey: null }, { status: 400 });
  }
  const unavailable = (reason) => Response.json({ journey: null, reason }, { headers: { "Cache-Control": "no-store" } });
  if (!env.ONEMAP_ROUTING_TOKEN?.trim() && !hasOneMapAccount(env)) return unavailable("not_configured");
  const [year, month, dateOfMonth] = date.split("-");
  const params = new URLSearchParams({
    start: origin.join(","), end: journeyPoints[end].join(","),
    routeType: "pt", date: [month, dateOfMonth, year].join("-"), time: departure + ":00",
    mode: "TRANSIT", maxWalkDistance: "1000", numItineraries: "1",
  });
  const requestRoute = (token) => fetch(oneMapBase + "/api/public/routingsvc/route?" + params, {
    headers: { Authorization: token }, redirect: "error", signal: AbortSignal.timeout(7000),
  });
  try {
    const token = await oneMapToken(env);
    if (!token) return unavailable("auth_failed");
    let response = await requestRoute(token);
    if ([401, 403].includes(response.status) && hasOneMapAccount(env)) {
      const renewed = await oneMapToken(env, true);
      if (renewed) response = await requestRoute(renewed);
    }
    if ([401, 403].includes(response.status)) return unavailable("auth_failed");
    if (response.status === 404) return unavailable("no_route");
    if (!response.ok) return unavailable("provider_unavailable");
    const data = await response.json();
    const itinerary = data.plan?.itineraries?.[0];
    if (!itinerary || !Number.isFinite(itinerary.duration) || itinerary.duration < 0 ||
      !Array.isArray(itinerary.legs) || !itinerary.legs.length) {
      return unavailable("no_route");
    }
    const segments = itinerary.legs.map((leg) => {
      const mode = ({ WALK: "Walk", BUS: "Bus", SUBWAY: "MRT", RAIL: "MRT", TRAM: "LRT" })[leg.mode] ?? "Transit";
      const service = leg.routeShortName || leg.route;
      const destination = leg.to?.name;
      return {
        mode,
        instruction: [service, typeof destination === "string" ? "to " + destination : ""].filter(Boolean).join(" "),
        minutes: Number.isFinite(leg.duration) ? Math.ceil(leg.duration / 60) : null,
        path: decodeJourneyPath(leg.legGeometry?.points),
      };
    });
    const mapped = segments.filter(({ path }) => path.length >= 2);
    const fare = typeof itinerary.fare === "string" && itinerary.fare.trim() === "" ? null : itinerary.fare;
    const arrivesAt = Number(itinerary.endTime);
    return Response.json({ journey: {
      paths: mapped.map(({ path }) => path), pathModes: mapped.map(({ mode }) => mode),
      connections: segments.map(({ mode, instruction }) => [mode, instruction].filter(Boolean).join(" ")),
      legs: segments.map(({ mode, instruction, minutes }) => ({ mode, instruction, minutes })),
      minutes: Math.ceil(itinerary.duration / 60),
      fare: (typeof fare === "string" || typeof fare === "number") && Number.isFinite(Number(fare)) && Number(fare) >= 0 ? Number(fare) : null,
      arrival: Number.isFinite(arrivesAt) && arrivesAt > 0 ? singaporeJourneyClock.format(arrivesAt) : null,
    } }, { headers: { "Cache-Control": "private, max-age=120" } });
  } catch {
    return unavailable("provider_unavailable");
  }
}
