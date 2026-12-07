function plannedArrival(person, meeting, duration) {
  const earliest = parseTimeMinutes(person.availabilityStart);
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
    || first.longestJourney - second.longestJourney
    || first.totalJourney - second.totalJourney
    || first.activity.fromMeetup + first.walk - second.activity.fromMeetup - second.walk
    || first.total - second.total
    || first.start - second.start;
}

function findOuting(people, date, { lockedPlan, shelterOnly = false } = {}) {
  const { activities, meals, areas, transport } = outingCatalogue;
  const day = new Date(date + "T12:00:00Z").getUTCDay();
  const budget = Math.min(...people.map((person) => person.maxBudgetCents));
  const finishBy = Math.min(...people.map((person) => parseTimeMinutes(person.availabilityEnd)));
  const requirements = new Set(people.flatMap((person) => person.requirements ?? []));
  const interests = new Set(people.flatMap((person) => person.interests ?? []));
  const candidates = [];
  let verifiedRequirements = false;
  let withinBudget = false;
  const lockedId = lockedPlan?.activity.id ?? (lockedPlan?.activity.name === "Guided art jamming" ? "dhoby-art" : undefined);

  for (const activity of activities) {
    if (lockedPlan && activity.id !== lockedId) continue;
    const area = areas[activity.area];
    if (shelterOnly && (!area.shelteredMeetup || !activity.sheltered)) continue;
    if (!shelterOnly && activity.rainOnly && !lockedPlan) continue;
    if (activity.requiredInterest && !interests.has(activity.requiredInterest)) continue;
    const venue = DEMO_VENUES.find((entry) => entry.id === area.venueId);
    const activityCost = activity.roomCost === undefined ? activity.cost : Math.ceil(activity.roomCost / people.length);
    const trips = people.map((person) => ({
      duration: getJourneyForParticipant(venue, person).normalMinutes,
      earliest: parseTimeMinutes(person.availabilityStart),
    }));
    const firstArrival = Math.max(...trips.map((trip) => trip.earliest + trip.duration));
    const [opens, closes] = hoursOn(activity, day);
    if (requirements.has("step_free_venues") && !activity.requirements.includes("step_free_venues")) continue;

    for (const meal of meals) {
      if (meal.area !== activity.area || (lockedPlan && meal.cost >= lockedPlan.dinner.cost)) continue;
      if (activity.sheltered && !meal.sheltered) continue;
      if ([...requirements].some((tag) => !meal.requirements.includes(tag))) continue;
      const walk = meal.transfer[activity.id];
      if (!Number.isFinite(walk)) continue;
      verifiedRequirements = true;

      const total = activityCost + meal.cost + transport;
      if (total > budget) continue;
      withinBudget = true;
      const [mealOpens, mealCloses] = hoursOn(meal, day);
      const firstStart = Math.max(firstArrival + activity.fromMeetup, opens, mealOpens - activity.minutes - walk);
      const start = lockedPlan ? parseTimeMinutes(lockedPlan.activity.start) : Math.ceil(firstStart / 15) * 15;
      const dinner = start + activity.minutes + walk;
      const finish = dinner + meal.minutes;
      if (start < firstStart || start > closes - (activity.lastEntry ?? 0) || start + activity.minutes > closes ||
        dinner < mealOpens || finish > Math.min(finishBy, mealCloses) || finish >= 1440) continue;

      const supported = new Set([...activity.moods, ...meal.moods, ...activity.interests, ...meal.interests,
        ...activity.preferences, ...meal.preferences]);
      const matches = people.flatMap((person) => {
        const desired = [person.mood, person.preference, ...(person.interests ?? [])].filter(Boolean);
        if (!desired.length) return [];
        return [desired.filter((tag) => supported.has(tag)).length / desired.length];
      });
      candidates.push({
        activity, activityCost, meal, area, venue, trips, walk, start, dinner, finish, total,
        preferenceCoverage: matches.filter((value) => value > 0).length,
        preferenceFit: matches.reduce((sum, value) => sum + value, 0),
        longestJourney: Math.max(...trips.map((trip) => trip.duration)),
        totalJourney: trips.reduce((sum, trip) => sum + trip.duration, 0),
      });
    }
  }

  candidates.sort((first, second) =>
    (lockedPlan ? first.total - second.total : 0) || compareOutingCandidates(first, second));
  const best = candidates[0];
  if (!best) {
    const reason = lockedPlan
      ? "No cheaper meal in the catalogue fits the current plan’s timing and group limits."
      : !verifiedRequirements ? "The catalogue has no combination with all required venue or meal details verified."
      : !withinBudget ? "No matching combination fits the group’s spending limits."
      : "None of the matching venues fit the group’s availability and the listed opening hours.";
    return { reason, suggestion: lockedPlan ? "The current itinerary is still available to review."
      : "Check another date or ask everyone to review their own reply." };
  }

  const { activity, activityCost, meal, area, venue, trips, walk, start, dinner, finish, total } = best;
  const meeting = start - activity.fromMeetup;
  const meetingTime = formatMinutesToHHMM(meeting);
  const sheltered = Boolean(activity.sheltered && meal.sheltered);
  const meetup = sheltered ? area.shelteredMeetup : area.meetup;
  const matchedSenses = [...interests].filter((sense) => activity.interests.includes(sense) || meal.interests.includes(sense));
  return {
    plan: {
      activity: { ...publicOutingStop(activity, start, activityCost), walk: activity.fromMeetup },
      dinner: { ...publicOutingStop(meal, dinner), walk },
      venue: meetup, meetingTime, sheltered, matchedSenses,
      rainNote: sheltered ? "Meet inside the mall via the Basement 2 MRT link. Both stops are in the same building." : area.rainNote,
      finish: formatMinutesToHHMM(finish), total, transport,
      reason: (best.preferenceCoverage ? "The plan matches some of the group’s interests or preferences. " : "") +
        (requirements.size ? "Both stops fit the group’s submitted venue and meal requirements. " : "") +
        `The estimated longest trip to the meetup is ${best.longestJourney} minutes. The schedule fits the submitted time windows and estimated budgets.`,
    },
    travel: {
      venue: meetup, venueId: area.venueId, meetingTime, station: venue.mrtStation, etaBasis: "leave_by",
      arrivals: people.map((person, index) => plannedArrival(person, meeting, trips[index].duration)),
    },
  };
}
