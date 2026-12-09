const googlePlacesBase = "https://places.googleapis.com/v1/";
const googlePlaceFields = [
  "id", "displayName", "formattedAddress", "location", "businessStatus", "priceRange",
  "currentOpeningHours", "regularOpeningHours", "servesVegetarianFood", "attributions",
];
const googlePlaceId = /^[a-zA-Z0-9_:-]{1,220}$/;

class GooglePlacesError extends Error {
  constructor(status, reason) {
    super("Google Places request failed.");
    this.status = status;
    this.reason = /^[A-Z0-9_]{1,80}$/.test(reason ?? "") ? reason : undefined;
  }
}

function logGooglePlacesFailure(action, error) {
  if (error instanceof GooglePlacesError) {
    console.warn("Google Places request", action, error.status, error.reason ?? "No provider error code");
    return;
  }
  const message = error instanceof Error ? error.message : "";
  const reason = /redirect/i.test(message) ? "redirect"
    : /network|connection|fetch failed|dns|resolve|tls/i.test(message) ? "network"
      : error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : "invalid response";
  console.warn("Google Places request", action, reason);
}

async function googlePlaceRequest(key, endpoint, fields, body) {
  const response = await fetch(googlePlacesBase + endpoint, {
    // Handle redirects as errors without forwarding the server-side key.
    method: body ? "POST" : "GET", redirect: "manual",
    headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": fields.join(","), Accept: "application/json",
      ...(body && { "Content-Type": "application/json" }) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const problem = (await response.json().catch(() => null))?.error;
    const details = Array.isArray(problem?.details) ? problem.details : [];
    throw new GooglePlacesError(response.status, details.find((item) => item?.reason)?.reason ?? problem?.status);
  }
  return response.json();
}

function googlePlaceUrl(id) {
  return "https://www.google.com/maps/search/?" + new URLSearchParams({ api: "1", query: "restaurant", query_place_id: id });
}

function publicGooglePlace(place) {
  if (!googlePlaceId.test(place.id ?? "") || typeof place.displayName?.text !== "string") return null;
  return {
    id: place.id, name: place.displayName.text, address: place.formattedAddress ?? "", url: googlePlaceUrl(place.id),
    credits: (Array.isArray(place.attributions) ? place.attributions : []).flatMap(({ provider, providerUri }) =>
      typeof provider === "string" ? [{ provider, url: /^https:\/\//i.test(providerUri ?? "") ? providerUri : undefined }] : []),
  };
}

function openingIntervals(place, date) {
  const day = new Date(date + "T00:00:00Z").getUTCDay();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Singapore" }).format(Date.now());
  const daysAhead = (Date.parse(date) - Date.parse(today)) / 86400000;
  const current = daysAhead >= 0 && daysAhead < 7 ? place.currentOpeningHours : undefined;
  const intervalMinutes = (point) => (point.hour ?? 0) * 60 + (point.minute ?? 0);
  const clock = (minutes) => minutes === 1440 ? "24:00" : formatMinutesToHHMM(minutes);
  const intervals = (current ?? place.regularOpeningHours)?.periods;
  const periods = Array.isArray(intervals) ? intervals : [];
  return periods.flatMap(({ open, close }) => {
    if (open?.day == null) return [];
    if (!close) return open.day === 0 && intervalMinutes(open) === 0 ? [["00:00", "24:00"]] : [];
    if (close.day == null) return [];
    const openOffset = (day - open.day + 7) % 7;
    const opening = intervalMinutes(open) - openOffset * 1440;
    let span = (close.day - open.day) * 1440 + intervalMinutes(close) - intervalMinutes(open);
    if (span < 0) span += 7 * 1440;
    const start = Math.max(0, opening);
    const finish = Math.min(1440, opening + span);
    return finish > start ? [[clock(start), clock(finish)]] : [];
  });
}

function googleMealOption(place, context) {
  const { people, date, area, centre, mealAllowance } = context;
  const requirements = new Set(people.flatMap((person) => person.requirements ?? []));
  const { latitude, longitude } = place.location ?? {};
  if (place.businessStatus !== "OPERATIONAL" || !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude - centre[0]) > 0.0045 || Math.abs(longitude - centre[1]) > 0.0045 ||
      requirements.has("halal_certified") || requirements.has("step_free_venues") ||
      (requirements.has("vegetarian_meal") && place.servesVegetarianFood !== true)) return null;
  const price = place.priceRange?.endPrice;
  const priceCents = Number(price?.units ?? 0) * 100 + (price?.nanos ?? 0) / 1e7;
  if (price?.currencyCode !== "SGD" || !Number.isFinite(priceCents) || priceCents <= 0 || priceCents > mealAllowance) return null;
  const transfer = Object.fromEntries(outingCatalogue.activities.filter((item) => item.area === area)
    .map((item) => [item.id, item.fromMeetup + 15]));
  const activityId = context.activityId;
  const availableTransfer = activityId && Object.hasOwn(transfer, activityId) ? { [activityId]: transfer[activityId] } : transfer;
  const meals = openingIntervals(place, date).map((hours) => ({
    id: "live-google-meal", googlePlaceId: place.id, area, name: "Selected restaurant", place: "Google Maps",
    source: googlePlaceUrl(place.id), cost: mealAllowance, minutes: 35, hours: [hours], transfer: availableTransfer,
    moods: [], interests: ["taste"], preferences: [], requirements: place.servesVegetarianFood ? ["vegetarian_meal"] : [],
    note: "Confirm the walking route, prices and opening hours for this date with the venue.",
  }));
  return meals.length ? findOuting(people, date, { mealsOverride: meals }) : null;
}

function googleOutingContext(outing, proposal, guests, dates) {
  if (!proposal?.hostReply || guests.some(({ reply }) => !reply)) return null;
  const people = [{ ...proposal.hostReply, name: "Host" }, ...guests.map(({ reply, label }) => ({ ...JSON.parse(reply), name: label }))];
  const common = dates.filter((date) => people.every((person) => !person.availableDates || person.availableDates.includes(date)));
  const date = proposal.plan ? outing.outing_date : common.includes(proposal.blocker?.date) ? proposal.blocker.date : common[0];
  if (!date) return null;
  const nearest = outingSearchArea(people);
  const venueId = proposal.travel?.venueId ?? nearest.venueId;
  const area = Object.keys(outingCatalogue.areas).find((id) => outingCatalogue.areas[id].venueId === venueId);
  const centre = journeyPoints[venueId];
  if (!area || !centre) return null;
  const halal = people.some((person) => person.requirements?.includes("halal_certified"));
  const late = proposal.blocker?.searchLate ?? /opening hours/i.test(proposal.blocker?.reason ?? "");
  const category = (late ? "late-night " : "") + (halal ? "halal restaurants" : "restaurants");
  return {
    people, date, area, centre, category, venue: proposal.travel?.station.split(" (")[0] ?? nearest.station,
    activityId: proposal.plan?.activity?.id,
    mealAllowance: proposal.plan?.dinner?.cost ?? 1500,
  };
}

async function outingPlaces(path, body, { db, meetup, outing, proposal, isHost, guests, dates, env }) {
  const key = env?.GOOGLE_PLACES_API_KEY?.trim();
  if (!key) return json({ status: "unavailable", message: "Google Places is not connected to this site yet." });
  if (body.version !== outing.version || meetup.result) return json({ error: "Refresh and review the current outing." }, 409);
  const currentPlaceId = proposal?.plan?.dinner?.googlePlaceId;
  if (path === "/api/shared/outing-place-details") {
    if (!currentPlaceId) return json({ error: "There is no selected Google Maps place." }, 404);
    try {
      const place = await googlePlaceRequest(key, "places/" + encodeURIComponent(currentPlaceId), googlePlaceFields);
      const item = publicGooglePlace(place);
      return item ? json({ status: "ready", item }) : json({ status: "unavailable", message: "The restaurant details are unavailable." });
    } catch (error) {
      logGooglePlacesFailure("details", error);
      return json({ status: "unavailable", message: "Google Maps couldn’t load the restaurant details." });
    }
  }

  const context = googleOutingContext(outing, proposal, guests, dates);
  if (!context) return json({ status: "unavailable", message: "Choose a date everyone can make before searching nearby." });
  if (path === "/api/shared/outing-use-place") {
    if (!isHost) return json({ error: "Only the host can publish a new itinerary." }, 403);
    if (typeof body.placeId !== "string" || !googlePlaceId.test(body.placeId)) return json({ error: "Choose a restaurant from the list." }, 400);
    try {
      const place = await googlePlaceRequest(key, "places/" + encodeURIComponent(body.placeId), googlePlaceFields);
      const choice = publicGooglePlace(place) && googleMealOption(place, context);
      if (!choice?.plan) return json({ status: "unavailable", message: "This restaurant’s hours, price, or essential requirements could not be verified for the plan." });
      const existing = proposal.plan ? [{ label: "Previous plan", plan: proposal.plan, travel: proposal.travel }] : [];
      const plan = { ...choice.plan, revision: null, rainAlternative: findOuting(context.people, context.date, { shelterOnly: true }).plan ?? null };
      const saved = await saveOutingDraft(db, body.id, body.version, {
        plan, travel: choice.travel, alternatives: existing, hostReply: proposal.hostReply,
      }, context.date);
      return saved.ok ? json({ status: "saved" }) : saved;
    } catch (error) {
      logGooglePlacesFailure("selection", error);
      return json({ status: "unavailable", message: "Google Maps couldn’t recheck this restaurant. Try again." });
    }
  }

  const [latitude, longitude] = context.centre;
  try {
    const result = await googlePlaceRequest(key, "places:searchText", googlePlaceFields.map((field) => "places." + field), {
      textQuery: `${context.category} near ${context.venue}, Singapore`, pageSize: 5, languageCode: "en", regionCode: "SG",
      locationRestriction: { rectangle: {
        low: { latitude: latitude - 0.0045, longitude: longitude - 0.0045 },
        high: { latitude: latitude + 0.0045, longitude: longitude + 0.0045 },
      } },
    });
    const places = Array.isArray(result.places) ? result.places : [];
    return json({ status: "ready", area: context.venue, items: places.flatMap((place) => {
      const item = publicGooglePlace(place);
      if (!item || place.id === currentPlaceId || place.businessStatus !== "OPERATIONAL") return [];
      const option = googleMealOption(place, context)?.plan;
      return [{ ...item, dinnerTime: option?.dinner.start, finish: option?.finish }];
    }) });
  } catch (error) {
    logGooglePlacesFailure("search", error);
    return json({ status: "unavailable", message: "Google Places couldn’t search this area. Try again later." });
  }
}
