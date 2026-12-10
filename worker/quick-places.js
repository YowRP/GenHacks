const quickPlaceRadius = 0.0045;
const quickPlaceWalkMinutes = 12;
const quickPlaceDuration = 60;
const quickGoogleFields = [...googlePlaceFields, "types"];
const quickHalalDirectory = "https://halal.muis.gov.sg/halal/establishments";

function quickHalalCheckIsRecent(source, date) {
  const daysSinceCheck = (Date.parse(date) - Date.parse(source.halalCheckedOn)) / 86400000;
  return daysSinceCheck >= 0 && daysSinceCheck <= 14;
}

function quickOutletMatches(place, source) {
  const plainName = (name) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const placeName = plainName(place.displayName?.text ?? "");
  const sourceName = plainName(source.name);
  const address = place.formattedAddress ?? "";
  return (placeName === sourceName || placeName.startsWith(sourceName + " ")) &&
    address.match(/\b\d{6}\b/g)?.includes(source.postalCode) &&
    new RegExp(`(?:^|[^A-Z0-9])${source.unit}(?![A-Z0-9])`, "i").test(address);
}

function quickPlacesContext(people, requestedDate, now) {
  const singaporeTime = new Date(now + 8 * 3600000).toISOString();
  const today = singaporeTime.slice(0, 10);
  const tomorrow = new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10);
  if (requestedDate !== undefined && requestedDate !== today && requestedDate !== tomorrow) return null;

  const last = Math.min(1439, ...people.map(availabilityEndMinutes)) - quickPlaceDuration;
  const areas = JOURNEY_VENUES.map((venue) => {
    const journeys = people.map((person) => getJourneyForParticipant(venue, person).normalMinutes);
    const earliest = (from) => Math.ceil(Math.max(...people.map((person, index) =>
      Math.max(from, parseTimeMinutes(person.availabilityStart)) + journeys[index])) / 15) * 15;
    return {
      venue, journeys, firstToday: earliest(parseTimeMinutes(singaporeTime.slice(11, 16)) + 1),
      firstTomorrow: earliest(0), longestJourney: Math.max(...journeys),
      centre: journeyPoints[venue.id], name: venue.mrtStation.split(" (")[0],
    };
  }).sort((first, second) => first.longestJourney - second.longestJourney);
  const date = requestedDate ?? (areas.some((area) => area.firstToday <= last) ? today : tomorrow);
  const dietary = [...new Set(people.flatMap((person) => person.dietaryRequirements ?? []))];
  return { date, last, dietary, budget: Math.min(...people.map((person) => person.maxBudgetCents)),
    areas: areas.map((area) => ({ ...area, first: date === today ? area.firstToday : area.firstTomorrow })) };
}

function quickPlaceDietaryChecks(place, { dietary, date }) {
  const source = dietary.length > 0 ? quickDietarySources.find((entry) => quickOutletMatches(place, entry)) : undefined;
  const types = Array.isArray(place.types) ? place.types : [];
  const vegan = source?.menuRequirements?.includes("vegan") || types.includes("vegan_restaurant");
  const vegetarian = vegan || types.includes("vegetarian_restaurant") || place.servesVegetarianFood === true;
  if (dietary.includes("vegetarian") && !vegetarian && place.servesVegetarianFood === false) return null;
  const halalChecked = dietary.includes("halal") && Boolean(source && quickHalalCheckIsRecent(source, date));
  const matched = { vegetarian, vegan, halal: halalChecked, allergy: false };
  const evidence = [];
  if (dietary.includes("halal")) {
    if (halalChecked) evidence.push({ label: "Exact outlet checked in the MUIS directory", url: quickHalalDirectory, date: source.halalCheckedOn });
    else if (source?.halalClaim) evidence.push(source.halalClaim);
  }
  if (source?.menu && dietary.some((requirement) => source.menuRequirements.includes(requirement))) {
    evidence.push({ label: "Vegetarian and vegan options listed by the outlet directory", url: source.menu });
  } else if ((dietary.includes("vegetarian") && vegetarian) || (dietary.includes("vegan") && vegan)) {
    evidence.push({ label: "Dietary options listed by Google Maps" });
  }
  return { dietaryChecks: dietary.filter((requirement) => !matched[requirement]), dietaryEvidence: evidence,
    ...(halalChecked && { halalChecked: true }) };
}

function quickPlaceMatch(place, area, context, requestedTime) {
  const { latitude, longitude } = place.location ?? {};
  if (place.businessStatus !== "OPERATIONAL" || !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude - area.centre[0]) > quickPlaceRadius || Math.abs(longitude - area.centre[1]) > quickPlaceRadius) return null;
  const diet = quickPlaceDietaryChecks(place, context);
  if (!diet) return null;
  const price = (money) => {
    const cents = Number(money?.units ?? 0) * 100 + (money?.nanos ?? 0) / 1e7;
    return money?.currencyCode === "SGD" && Number.isFinite(cents) && cents >= 0 ? cents : undefined;
  };
  const priceCents = price(place.priceRange?.endPrice);
  const lowerPrice = price(place.priceRange?.startPrice);
  if (!priceCents) {
    return { ...diet, reason: "Google Maps has no usable price range. Check with the restaurant." };
  }
  const priceStartCents = lowerPrice !== undefined && lowerPrice <= priceCents ? lowerPrice : undefined;
  const pricing = { priceCents, priceStartCents };
  if (priceCents > context.budget) return {
    ...pricing, ...diet,
    reason: priceStartCents > context.budget
      ? "Even the low end is above at least one person’s budget cap."
      : "The high end is above at least one person’s budget cap. Some orders may still cost less.",
  };
  if (!Array.isArray(place.currentOpeningHours?.periods ?? place.regularOpeningHours?.periods)) {
    return { ...pricing, ...diet, reason: "Opening hours are unavailable for this restaurant." };
  }

  const allowedTime = requestedTime ? parseTimeMinutes(requestedTime) : undefined;
  for (const [open, close] of openingIntervals(place, context.date)) {
    const meeting = allowedTime ?? Math.ceil(Math.max(area.first, parseTimeMinutes(open) - quickPlaceWalkMinutes) / 15) * 15;
    const finish = meeting + quickPlaceDuration;
    if (meeting >= area.first && meeting <= context.last && meeting + quickPlaceWalkMinutes >= parseTimeMinutes(open) &&
        finish <= parseTimeMinutes(close)) {
      return { meetingTime: formatMinutesToHHMM(meeting), finishTime: formatMinutesToHHMM(finish), ...pricing, ...diet };
    }
  }
  return { ...pricing, ...diet, reason: "The listed opening hours don’t overlap enough with the group’s schedule." };
}

async function searchQuickArea(key, area, context) {
  const [latitude, longitude] = area.centre;
  const diet = context.dietary;
  const restriction = diet.includes("vegan") ? " with vegan options" : diet.includes("vegetarian") ? " with vegetarian options" : "";
  const category = diet.includes("halal") ? "halal restaurants" : "restaurants";
  const search = (textQuery, pageSize) => googlePlaceRequest(key, "places:searchText", quickGoogleFields.map((field) => "places." + field), {
    textQuery, pageSize, languageCode: "en", regionCode: "SG", locationRestriction: { rectangle: {
      low: { latitude: latitude - quickPlaceRadius, longitude: longitude - quickPlaceRadius },
      high: { latitude: latitude + quickPlaceRadius, longitude: longitude + quickPlaceRadius },
    } },
  });
  const checked = quickDietarySources.filter((entry) => entry.venueId === area.venue.id &&
    ((diet.includes("halal") && quickHalalCheckIsRecent(entry, context.date)) ||
     entry.menuRequirements?.some((requirement) => diet.includes(requirement))));
  const affordability = context.budget <= 2500 ? "affordable " : "";
  const [broad, ...specific] = await Promise.allSettled([
    search(`${affordability}${category}${restriction} near ${area.name}, Singapore`, 12),
    ...checked.map((entry) => search(`${entry.name} ${entry.outlet} Singapore ${entry.postalCode}`, 1)),
  ]);
  const selected = specific.flatMap((result, index) => result.status === "fulfilled" && Array.isArray(result.value.places)
    ? result.value.places.filter((place) => quickOutletMatches(place, checked[index])) : []);
  if (broad.status === "rejected" && !selected.length) throw broad.reason;
  const broadPlaces = broad.status === "fulfilled" && Array.isArray(broad.value.places) ? broad.value.places : [];
  const places = [...new Map([...selected, ...broadPlaces].map((place) => [place.id, place])).values()];
  return places.flatMap((place) => {
    const item = publicGooglePlace(place);
    const match = item && quickPlaceMatch(place, area, context);
    return match ? [{ ...item, ...match }] : [];
  }).sort((first, second) => Number(Boolean(second.halalChecked)) - Number(Boolean(first.halalChecked)) ||
    Number(Boolean(second.meetingTime)) - Number(Boolean(first.meetingTime)) ||
    (first.dietaryChecks?.length ?? 0) - (second.dietaryChecks?.length ?? 0));
}

async function quickPlaces(path, body, db, meetup, env) {
  const key = env?.GOOGLE_PLACES_API_KEY?.trim();
  if (!key) return json({ status: "unavailable", message: "Google Places is not connected to this site." });
  const details = path === "/api/shared/quick-place-details";
  const confirm = path === "/api/shared/quick-confirm-place";
  try {
    if (details) {
      const placeId = meetup.result && JSON.parse(meetup.result).googlePlaceId;
      if (!placeId) return json({ error: "There is no confirmed Google Maps place." }, 404);
      const place = await googlePlaceRequest(key, "places/" + encodeURIComponent(placeId), googlePlaceFields);
      const item = publicGooglePlace(place);
      return item ? json({ status: "ready", item }) : json({ status: "unavailable" });
    }
    const { current } = quickReviewStatus(meetup);
    if (!current || meetup.result || body.version !== current.review.version) {
      return json({ error: "This review has changed. Refresh before choosing a place." }, 409);
    }
    const people = await quickReviewPeople(db, body.id, current.hostReply);
    if (!people) return json({ error: "Wait for everyone’s reply before searching." }, 409);
    const context = quickPlacesContext(people, confirm ? body.date : undefined, Date.now());

    if (confirm) {
      const { placeId, areaId, meetingTime } = body;
      const area = context?.areas.find((entry) => entry.venue.id === areaId && entry.first <= context.last);
      if (!area || body.date !== context.date || typeof placeId !== "string" || !googlePlaceId.test(placeId) ||
          typeof meetingTime !== "string" || !time.test(meetingTime)) {
        return json({ status: "unavailable", message: "This option has expired. Search again for a current time." });
      }
      const place = await googlePlaceRequest(key, "places/" + encodeURIComponent(placeId), quickGoogleFields);
      const match = place.id === placeId && quickPlaceMatch(place, area, context, meetingTime);
      if (!match?.meetingTime) return json({ status: "unavailable", message: match?.reason ??
        "This place no longer matches the group’s requirements for this area." });
      const verified = body.verifiedDietaryChecks ?? [];
      if (!validOutingTags(verified, outingOptions.quickDietaryRequirements) ||
          !match.dietaryChecks.every((requirement) => verified.includes(requirement))) {
        return json({ status: "unavailable", message: "Check the outstanding dietary requirements before confirming this place." });
      }

      const meeting = parseTimeMinutes(match.meetingTime);
      const saved = await saveConfirmedQuickMeetup(db, body.id, current.review.version, {
        venue: area.name, station: area.venue.mrtStation, meetingTime: match.meetingTime,
        meetingDate: context.date, finishTime: match.finishTime, venueId: area.venue.id,
        googlePlaceId: placeId, etaBasis: "leave_by",
        arrivals: people.map((person, index) => plannedArrival(person, meeting, area.journeys[index])),
      });
      return saved.ok ? json({ status: "saved" }) : saved;
    }

    const eligible = context.areas.filter((area) => area.first <= context.last);
    if (!eligible.length) return json({ status: "unavailable", message: "There’s no shared hour after travel. Update the group’s availability to search." });
    const responses = await Promise.allSettled(eligible.map((area) => searchQuickArea(key, area, context)));
    const seen = new Set();
    const areas = responses.flatMap((response, index) => {
      if (response.status === "rejected") {
        logGooglePlacesFailure("quick meetup search", response.reason);
        return [];
      }
      const area = eligible[index];
      const items = response.value.filter((item) => !seen.has(item.id)).slice(0, 5);
      for (const { id } of items) seen.add(id);
      return [{ id: area.venue.id, name: area.name, longestJourney: area.longestJourney, items }];
    }).sort((first, second) => Number(second.items.some((item) => item.meetingTime)) -
      Number(first.items.some((item) => item.meetingTime)));
    const missingAreas = eligible.length - areas.length;
    if (!areas.length) return json({ status: "unavailable", message: "Google Places couldn’t load restaurant options. Try again." });
    return json({ status: "ready", date: context.date, dietaryRequirements: context.dietary, areas, ...(missingAreas > 0 && {
      message: "Some areas couldn’t load. Search again to retry.",
    }) });
  } catch (error) {
    logGooglePlacesFailure(details ? "confirmed place details" : "quick meetup selection", error);
    return json({ status: "unavailable", message: "Google Places couldn’t check this restaurant. Try again." });
  }
}
