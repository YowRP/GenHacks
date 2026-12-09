const quickPlaceRadius = 0.0045;
const quickPlaceWalkMinutes = 12;
const quickPlaceDuration = 60;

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
  return { date, last, budget: Math.min(...people.map((person) => person.maxBudgetCents)),
    areas: areas.map((area) => ({ ...area, first: date === today ? area.firstToday : area.firstTomorrow })) };
}

function quickPlaceMatch(place, area, context, requestedTime) {
  const { latitude, longitude } = place.location ?? {};
  if (place.businessStatus !== "OPERATIONAL" || !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude - area.centre[0]) > quickPlaceRadius || Math.abs(longitude - area.centre[1]) > quickPlaceRadius) return null;
  const price = place.priceRange?.endPrice;
  const priceCents = Number(price?.units ?? 0) * 100 + (price?.nanos ?? 0) / 1e7;
  if (price?.currencyCode !== "SGD" || !Number.isFinite(priceCents) || priceCents <= 0) {
    return { reason: "Google Maps has no usable price range. Check with the restaurant." };
  }
  if (priceCents > context.budget) return { reason: "The listed price range exceeds the group’s budget." };
  if (!Array.isArray(place.currentOpeningHours?.periods ?? place.regularOpeningHours?.periods)) {
    return { reason: "Opening hours are unavailable for this restaurant." };
  }

  const allowedTime = requestedTime ? parseTimeMinutes(requestedTime) : undefined;
  for (const [open, close] of openingIntervals(place, context.date)) {
    const meeting = allowedTime ?? Math.ceil(Math.max(area.first, parseTimeMinutes(open) - quickPlaceWalkMinutes) / 15) * 15;
    const finish = meeting + quickPlaceDuration;
    if (meeting >= area.first && meeting <= context.last && meeting + quickPlaceWalkMinutes >= parseTimeMinutes(open) &&
        finish <= parseTimeMinutes(close)) {
      return { meetingTime: formatMinutesToHHMM(meeting), finishTime: formatMinutesToHHMM(finish), priceCents };
    }
  }
  return { reason: "The listed opening hours don’t overlap enough with the group’s schedule." };
}

async function searchQuickArea(key, area, context) {
  const [latitude, longitude] = area.centre;
  const result = await googlePlaceRequest(key, "places:searchText", googlePlaceFields.map((field) => "places." + field), {
    textQuery: `restaurants near ${area.name}, Singapore`, pageSize: 8, languageCode: "en", regionCode: "SG",
    locationRestriction: { rectangle: {
      low: { latitude: latitude - quickPlaceRadius, longitude: longitude - quickPlaceRadius },
      high: { latitude: latitude + quickPlaceRadius, longitude: longitude + quickPlaceRadius },
    } },
  });
  const places = Array.isArray(result.places) ? result.places : [];
  return places.flatMap((place) => {
    const item = publicGooglePlace(place);
    const match = item && quickPlaceMatch(place, area, context);
    return match ? [{ ...item, ...match }] : [];
  }).sort((first, second) => Number(Boolean(second.meetingTime)) - Number(Boolean(first.meetingTime)));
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
      const place = await googlePlaceRequest(key, "places/" + encodeURIComponent(placeId), googlePlaceFields);
      const match = place.id === placeId && quickPlaceMatch(place, area, context, meetingTime);
      if (!match?.meetingTime) return json({ status: "unavailable", message: match?.reason ??
        "This place is no longer available in the chosen area." });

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
    return json({ status: "ready", date: context.date, areas, ...(missingAreas > 0 && {
      message: "Some areas couldn’t load. Search again to retry.",
    }) });
  } catch (error) {
    logGooglePlacesFailure(details ? "confirmed place details" : "quick meetup selection", error);
    return json({ status: "unavailable", message: "Google Places couldn’t check this restaurant. Try again." });
  }
}
