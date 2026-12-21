function plannedArrival(person, meeting, { earliest, duration }) {
  const leave = Math.max(earliest, meeting - duration - 5);
  return { label: person.name, eta: formatMinutesToHHMM(leave + duration),
    leaveBy: formatMinutesToHHMM(leave), departureBuffer: meeting - duration - leave };
}

function hoursOn(stop, day) {
  return (stop.hours[day] ?? stop.hours[0]).map(parseTimeMinutes);
}

function publicOutingStop(stop, start, cost = stop.cost) {
  const { name, place, minutes, note, source, detailsSource, menuSource, accessSource } = stop;
  return { id: stop.id, name, place, minutes, cost, note, source, detailsSource, menuSource, accessSource,
    start: formatMinutesToHHMM(start) };
}

function compareOutingCandidates(first, second) {
  return second.preferenceCoverage - first.preferenceCoverage
    || second.preferenceFit - first.preferenceFit
    || compareOutingTravel(first, second)
    || first.activity.fromMeetup + first.walk - second.activity.fromMeetup - second.walk
    || first.total - second.total
    || first.start - second.start;
}

function compareOutingTravel(first, second) {
  return first.longestJourney - second.longestJourney || first.totalJourney - second.totalJourney;
}

function outingRoutePoint(venueId, sheltered) {
  return venueId === "venue-plaza-sing" && !sheltered ? "dhoby-exit-a" : venueId;
}

function outingSearchArea(people) {
  const nearby = JOURNEY_VENUES.map((venue) => ({
    venueId: venue.id,
    station: venue.mrtStation.split(" (")[0],
    longest: Math.max(...people.map((person) => getJourneyForParticipant(venue, person).normalMinutes)),
  }));
  return nearby.sort((first, second) => first.longest - second.longest)[0];
}

function applyCalendarWindows(ranges, windows, beforeActivity, afterActivity) {
  return ranges.flatMap(([start, end]) => windows.flatMap(([freeFrom, freeUntil]) => {
    const first = Math.max(start, freeFrom + beforeActivity);
    const last = Math.min(end, freeUntil - afterActivity);
    return first <= last ? [[first, last]] : [];
  }));
}

function findOuting(people, date, {
  lockedPlan, delayMinutes = 0, shelterOnly = false, compareOptions = false, checkedJourneys, mealsOverride,
  meetingAt, meetingFrom = 0,
} = {}) {
  const { activities, meals, areas, transport } = outingCatalogue;
  const day = new Date(date + "T12:00:00Z").getUTCDay();
  const budget = Math.min(...people.map((person) => person.maxBudgetCents));
  const finishBy = Math.min(...people.map(availabilityEndMinutes));
  const requirements = new Set(people.flatMap((person) => person.requirements ?? []));
  const interests = new Set(people.flatMap((person) => person.interests ?? []));
  const candidates = [];
  let verifiedRequirements = false;
  let withinBudget = false;
  let hoursFit = false;
  let calendarBlocked = false;
  const lockedId = lockedPlan?.activity.id ?? (lockedPlan?.activity.name === "Guided art jamming" ? "dhoby-art" : undefined);

  for (const activity of activities) {
    if (lockedPlan && activity.id !== lockedId) continue;
    const area = areas[activity.area];
    if (shelterOnly && (!area.shelteredMeetup || !activity.sheltered)) continue;
    if (!shelterOnly && activity.rainOnly && !lockedPlan) continue;
    if (activity.requiredInterest && !interests.has(activity.requiredInterest)) continue;
    const venue = JOURNEY_VENUES.find((entry) => entry.id === area.venueId);
    const activityCost = activity.roomCost === undefined ? activity.cost : Math.ceil(activity.roomCost / people.length);
    const estimatedTrips = people.map((person) => ({
      duration: getJourneyForParticipant(venue, person).normalMinutes,
      earliest: parseTimeMinutes(person.availabilityStart),
      calendar: person.calendarAvailability?.[date],
    }));
    const [opens, closes] = hoursOn(activity, day);
    if (requirements.has("step_free_venues") && !activity.requirements.includes("step_free_venues")) continue;

    for (const meal of mealsOverride ?? meals) {
      if (meal.area !== activity.area) continue;
      if (lockedPlan && (delayMinutes ? meal.id !== lockedPlan.dinner.id : meal.cost >= lockedPlan.dinner.cost)) continue;
      if (activity.sheltered && !meal.sheltered) continue;
      if ([...requirements].some((tag) => !meal.requirements.includes(tag))) continue;
      const walk = meal.transfer[activity.id];
      if (!Number.isFinite(walk)) continue;
      verifiedRequirements = true;

      const total = activityCost + meal.cost + transport;
      if (total > budget) continue;
      withinBudget = true;
      const destination = outingRoutePoint(venue.id, Boolean(activity.sheltered && meal.sheltered));
      const checked = checkedJourneys?.get(destination);
      if (checkedJourneys && !checked) continue;
      const trips = checked ? estimatedTrips.map((trip, index) => ({ ...trip, duration: checked[index] })) : estimatedTrips;
      const firstArrival = Math.max(...trips.map((trip) => trip.earliest + trip.duration));
      const [mealOpens, mealCloses] = hoursOn(meal, day);
      const outingLength = activity.minutes + walk + meal.minutes;
      const firstStart = Math.max(firstArrival + activity.fromMeetup, opens, mealOpens - activity.minutes - walk,
        meetingFrom + activity.fromMeetup);
      const lastStart = Math.min(closes - Math.max(activity.lastEntry ?? 0, activity.minutes), mealCloses - outingLength,
        1439 - outingLength);
      const fixedStart = lockedPlan ? parseTimeMinutes(lockedPlan.activity.start) + delayMinutes
        : meetingAt === undefined ? undefined : meetingAt + activity.fromMeetup;
      const firstSlot = fixedStart ?? Math.ceil(firstStart / 15) * 15;
      if (firstSlot < firstStart || firstSlot > lastStart) continue;
      hoursFit = true;
      if (firstSlot + outingLength > finishBy) continue;

      let ranges = [[firstSlot, fixedStart ?? Math.min(lastStart, finishBy - outingLength)]];
      for (const trip of trips) {
        if (trip.calendar) ranges = applyCalendarWindows(ranges, trip.calendar, trip.duration + activity.fromMeetup, outingLength);
      }
      const start = ranges.map(([first, last]) => {
        const slot = fixedStart ?? Math.ceil(first / 15) * 15;
        return slot <= last ? slot : Infinity;
      }).find(Number.isFinite);
      if (start === undefined) {
        calendarBlocked = true;
        continue;
      }
      const dinner = start + activity.minutes + walk;
      const finish = dinner + meal.minutes;
      const meeting = start - activity.fromMeetup;
      const scheduledTrips = trips.map((trip) => {
        const freeWindow = trip.calendar?.find(([first, last]) => first <= meeting - trip.duration && last >= finish);
        return { ...trip, earliest: freeWindow?.[0] ?? trip.earliest };
      });

      const supported = new Set([...activity.moods, ...meal.moods, ...activity.interests, ...meal.interests,
        ...activity.preferences, ...meal.preferences]);
      const matches = people.flatMap((person) => {
        const desired = [person.mood, person.preference, ...(person.interests ?? [])].filter(Boolean);
        if (!desired.length) return [];
        return [desired.filter((tag) => supported.has(tag)).length / desired.length];
      });
      candidates.push({
        activity, activityCost, meal, area, venue, destination, trips: scheduledTrips, walk, start, dinner, finish, total,
        guestsWithPreferences: matches.length,
        preferenceCoverage: matches.filter((value) => value > 0).length,
        preferenceFit: matches.reduce((sum, value) => sum + value, 0),
        longestJourney: Math.max(...trips.map((trip) => trip.duration)),
        totalJourney: trips.reduce((sum, trip) => sum + trip.duration, 0),
      });
    }
  }

  candidates.sort((first, second) => (lockedPlan ? first.total - second.total : 0) ||
    (checkedJourneys ? second.preferenceCoverage - first.preferenceCoverage || compareOutingTravel(first, second) : 0) ||
    compareOutingCandidates(first, second));
  const best = candidates[0];
  if (!best) {
    const reason = delayMinutes ? "That later start would miss someone’s availability or a venue’s listed hours."
      : lockedPlan
      ? "No cheaper meal in the catalogue fits the current plan’s timing and group limits."
      : !verifiedRequirements ? "The catalogue has no combination with all required venue or meal details verified."
      : !withinBudget ? "No matching combination fits the group’s spending limits."
      : calendarBlocked ? "A calendar conflict leaves too little shared time for the travel, activity and meal."
      : !hoursFit ? "After allowing for travel, the activity and meal can’t both fit within the listed venue hours."
      : "The group has too little shared time for the activity and meal after everyone arrives.";
    return { reason, searchLate: !lockedPlan && withinBudget && !hoursFit,
      suggestion: delayMinutes ? "Try a smaller time change. The current itinerary is still available."
      : lockedPlan ? "The current itinerary is still available to review."
        : !verifiedRequirements ? "Keep essential requirements in place and check whether another venue or area can meet them."
          : !withinBudget ? "Try a lower-cost activity or meal. Guests can privately review their own spending limits."
            : calendarBlocked ? "Try another date or ask the group to refresh their calendar availability."
            : !hoursFit ? "Try an earlier time or check nearby venues with later hours on the outing date."
            : "Ask everyone to check when they can leave and when they need to finish, or try another date." };
  }

  const describe = (candidate) => describeOuting(candidate, people, interests, requirements, transport, checkedJourneys?.size);
  const result = describe(best);
  if (!compareOptions) return result;

  const others = candidates.slice(1);
  const lowerCost = others.filter((candidate) => candidate.total < best.total)
    .sort((a, b) => a.total - b.total || compareOutingCandidates(a, b))[0];
  const alternatives = lowerCost ? [{ label: "Lower cost", candidate: lowerCost }] : [];
  const shorter = others.filter((candidate) => candidate !== lowerCost && candidate.longestJourney < best.longestJourney)
    .sort((a, b) => a.longestJourney - b.longestJourney || compareOutingCandidates(a, b))[0];
  if (shorter) alternatives.push({ label: "Shorter longest journey", candidate: shorter });
  const different = others.find((candidate) => candidate !== lowerCost && candidate !== shorter &&
    candidate.destination !== best.destination) ??
    others.find((candidate) => candidate !== lowerCost && candidate !== shorter && candidate.activity.id !== best.activity.id);
  if (alternatives.length < 2 && different) alternatives.push({ label: "Different activity", candidate: different });
  const shortlist = new Map();
  if (!checkedJourneys) {
    for (const candidate of candidates) {
      if (shortlist.has(candidate.destination)) continue;
      const meeting = candidate.start - candidate.activity.fromMeetup;
      shortlist.set(candidate.destination, candidate.trips.map(({ earliest, duration }) =>
        formatMinutesToHHMM(Math.max(earliest, meeting - duration - 5))));
    }
  }
  return { ...result, shortlist, alternatives: alternatives.map(({ label, candidate }) => ({ label, ...describe(candidate) })) };
}

function describeOuting(best, people, interests, requirements, transport, checkedMeetupPoints) {
  const { activity, activityCost, meal, area, venue, trips, walk, start, dinner, finish, total } = best;
  const meeting = start - activity.fromMeetup;
  const meetingTime = formatMinutesToHHMM(meeting);
  const sheltered = Boolean(activity.sheltered && meal.sheltered);
  const meetup = sheltered ? area.shelteredMeetup : area.meetup;
  const matchedSenses = [...interests].filter((sense) => activity.interests.includes(sense) || meal.interests.includes(sense));
  return {
    plan: {
      activity: { ...publicOutingStop(activity, start, activityCost), walk: activity.fromMeetup },
      dinner: { ...publicOutingStop(meal, dinner), walk, ...(meal.googlePlaceId && { googlePlaceId: meal.googlePlaceId }) },
      venue: meetup, meetingTime, sheltered, matchedSenses,
      rainNote: sheltered ? area.shelteredNote ?? "Meet inside the mall via the Basement 2 MRT link. Both stops are in the same building." : area.rainNote,
      finish: formatMinutesToHHMM(finish), total, transport,
      comparison: {
        shortestJourney: Math.min(...trips.map(({ duration }) => duration)),
        longestJourney: best.longestJourney,
        matchedGuests: best.preferenceCoverage, guestsWithPreferences: best.guestsWithPreferences,
        ...(checkedMeetupPoints && { checkedMeetupPoints }),
      },
      reason: (best.preferenceCoverage ? "The plan matches some of the group’s interests or preferences. " : "") +
        (requirements.size ? "Both stops fit the group’s submitted venue and meal requirements. " : "") +
        "The schedule fits the submitted time windows and estimated budgets.",
    },
    travel: {
      venue: meetup, venueId: area.venueId, meetingTime, station: venue.mrtStation, etaBasis: "leave_by",
      ...(checkedMeetupPoints && { travelSource: "onemap" }),
      arrivals: people.map((person, index) => plannedArrival(person, meeting, trips[index])),
    },
  };
}

async function rankOutingByRealTravel(people, date, draft, env, shelterOnly, meetingAt) {
  if (!draft.shortlist?.size || (!env?.ONEMAP_ROUTING_TOKEN?.trim() && !hasOneMapAccount(env ?? {}))) return draft;
  const token = await oneMapToken(env).catch(() => null);
  if (!token) return draft;
  const signal = AbortSignal.timeout(8000);
  const checked = await checkOutingJourneys(people, date, draft.shortlist, env, token, signal);
  if (checked.size < Math.min(2, draft.shortlist.size)) return draft;
  const ranked = findOuting(people, date, { checkedJourneys: checked, shelterOnly, compareOptions: true, meetingAt });
  if (ranked.plan) return ranked;
  return checked.size === draft.shortlist.size ? {
    reason: "The checked journeys leave too little time for the group and the venues’ listed hours.",
    suggestion: "Try another proposed date or ask everyone to review when they can leave.",
    searchLate: true,
  } : draft;
}
