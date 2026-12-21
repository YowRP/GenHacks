function validCalendarAvailability(calendar, dates, reply) {
  if (!calendar || typeof calendar !== "object" || Array.isArray(calendar) ||
      Object.keys(calendar).length !== dates.length) return false;
  const earliest = parseTimeMinutes(reply.availabilityStart);
  const latest = availabilityEndMinutes(reply);
  return dates.every((date) => {
    const windows = calendar[date];
    return Array.isArray(windows) && windows.length <= 48 && windows.every((window, index) =>
      Array.isArray(window) && window.length === 2 && window.every(Number.isInteger) &&
      window[0] >= earliest && window[1] <= latest && window[1] - window[0] >= 30 &&
      (index === 0 || windows[index - 1][1] < window[0]));
  });
}

function parseReply(body, dates) {
  const { startingArea, availabilityStart, availabilityEnd, availabilityEndNextDay = false, preference, maxBudgetCents } = body;
  if (!stations.includes(startingArea)) return { error: "Choose your starting MRT station from the list." };
  if (typeof availabilityStart !== "string" || typeof availabilityEnd !== "string" ||
      !time.test(availabilityStart) || !time.test(availabilityEnd)) return { error: "Enter both availability times in SGT." };
  if (typeof availabilityEndNextDay !== "boolean" || (availabilityStart >= availabilityEnd && !availabilityEndNextDay)) {
    return { error: "Confirm that your finish time is the next day, or choose a later finish time." };
  }
  if (!["", ...preferences].includes(preference)) return { error: "Choose a place preference from the list." };
  if (!Number.isInteger(maxBudgetCents) || maxBudgetCents < 0 || maxBudgetCents > outingOptions.maximumBudgetCents) {
    return { error: "Choose a budget cap or enter a valid custom amount." };
  }
  const reply = { startingArea, availabilityStart, availabilityEnd, preference, maxBudgetCents,
    ...(availabilityEndNextDay ? { availabilityEndNextDay } : {}) };
  if (!dates) {
    const { dietaryRequirements = [] } = body;
    if (!validOutingTags(dietaryRequirements, outingOptions.quickDietaryRequirements)) {
      return { error: "Choose your dietary requirements from the list." };
    }
    return { reply: { ...reply, ...(dietaryRequirements.length > 0 && {
      dietaryRequirements: [...new Set(dietaryRequirements)].sort(),
    }) } };
  }

  const { mood = "", interests = [], requirements = [], availableDates, calendarAvailability } = body;
  if (dates.length > 1 && (!Array.isArray(availableDates) || availableDates.length > dates.length ||
      !availableDates.every((date) => dates.includes(date)) || new Set(availableDates).size !== availableDates.length)) {
    return { error: "Select the outing dates that work for you, or choose “None of these dates work”. Refresh the invitation if the date choices are missing." };
  }
  if (typeof mood !== "string" || (mood !== "" && !Object.hasOwn(outingOptions.moods, mood))) {
    return { error: "Choose a mood from the list." };
  }
  if (!validOutingTags(interests, outingOptions.interests)) return { error: "Choose interests from the list." };
  if (!validOutingTags(requirements, outingOptions.requirements)) return { error: "Choose venue and meal requirements from the list." };
  if (calendarAvailability !== undefined && !validCalendarAvailability(calendarAvailability, dates, reply)) {
    return { error: "Calendar availability doesn’t fit the proposed dates and times. Check your calendar again, or remove the calendar check." };
  }
  return { reply: { ...reply, mood, interests: [...new Set(interests)].sort(), requirements: [...new Set(requirements)].sort(),
    ...(calendarAvailability && { calendarAvailability }),
    ...(dates.length > 1 ? { availableDates: [...availableDates].sort() } : {}) } };
}

function cleanReply(body, dates) {
  return parseReply(body, dates).reply ?? null;
}

function validOutingTags(values, available) {
  return Array.isArray(values) && values.length <= Object.keys(available).length &&
    values.every((value) => typeof value === "string" && Object.hasOwn(available, value));
}

function outingPeople(host, guests) {
  return [{ ...host, name: "Host" }, ...guests.map(({ reply, label }) => ({ ...JSON.parse(reply), name: label }))];
}

function canAttendDate(person, date) {
  return !person.availableDates || person.availableDates.includes(date);
}

function findOutingTimes(people, dates) {
  const findTime = (date, meetingFrom = 0) => {
    const original = findOuting(people, date, { meetingFrom });
    const { plan } = original.plan ? original : findOuting(people, date, { meetingFrom, shelterOnly: true });
    if (!plan) return null;
    const { meetingTime, finish, comparison } = plan;
    return { date, meetingTime, finish, comparison };
  };
  const eligible = dates.filter((date) => people.every((person) => canAttendDate(person, date)));
  const possibilities = eligible.map((date) => findTime(date)).filter(Boolean);
  possibilities.sort((a, b) => b.comparison.matchedGuests - a.comparison.matchedGuests ||
    a.comparison.longestJourney - b.comparison.longestJourney || a.date.localeCompare(b.date));
  const chosen = possibilities.slice(0, 3);
  for (let i = 0; i < chosen.length && chosen.length < 3; i += 1) {
    const { date, meetingTime } = chosen[i];
    const next = findTime(date, parseTimeMinutes(meetingTime) + 30);
    if (next) chosen.push(next);
  }
  const times = chosen.map(({ date, meetingTime, finish }) => ({ date, meetingTime, finish }));
  const total = people.length;
  if (times.length) return { times, total, closest: [] };

  const closest = dates.flatMap((date) => {
    const windows = people.filter((person) => canAttendDate(person, date)).map((person) =>
      person.calendarAvailability?.[date] ?? [[parseTimeMinutes(person.availabilityStart), availabilityEndMinutes(person)]]);
    // The number of available people can only rise at the start of a window.
    const starts = [...new Set(windows.flatMap((blocks) => blocks.map(([start]) => start)))].sort((a, b) => a - b);
    let best;
    for (const start of starts) {
      const end = start + 60;
      if (end >= 1440) continue;
      const available = windows.filter((blocks) => blocks.some(([from, to]) => from <= start && to >= end)).length;
      if (available > (best?.available ?? 0)) best = {
        date, available, meetingTime: formatMinutesToHHMM(start), finish: formatMinutesToHHMM(end),
      };
    }
    return best ? [best] : [];
  }).sort((a, b) => b.available - a.available).slice(0, 3);
  return { times, total, closest };
}

function isCheaperMealRequest(request) {
  if (typeof request !== "string" || request.length > 200) return false;
  const cleaned = request.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
  return /^(?:please )?(?:make (?:the )?(?:dinner|meal) cheaper|(?:find|try|pick) a cheaper (?:dinner|meal))(?: (?:but |and )?keep (?:the )?(?:craft|activity)(?: and (?:the )?start time)?)?$/.test(cleaned);
}

function laterStartMinutes(request) {
  if (typeof request !== "string" || request.length > 200) return 0;
  const match = /^(?:please )?start (15|30|45|60) minutes later[.!]?$/i.exec(request.trim());
  return Number(match?.[1] ?? 0);
}

async function saveOutingDraft(db, id, version, draft, date = null, expectedProposal = null) {
  const updated = await db.prepare(`UPDATE meetup_outings SET version=version+1,
    published_version=published_version+?,proposal=?,approvals='{}',outing_date=COALESCE(?,outing_date)
    WHERE meetup_id=? AND version=? AND (? IS NULL OR proposal=?)
      AND EXISTS (SELECT 1 FROM meetups WHERE id=? AND result IS NULL)`)
    .bind(draft.plan ? 1 : 0, JSON.stringify(draft), date, id, version, expectedProposal, expectedProposal, id).run();
  return updated.meta.changes ? json({ ok: true }) : json({ error: "The group’s responses changed. Refresh before trying again." }, 409);
}

async function outingReview(path, body, db, meetup, outing, env) {
  const isHost = body.token === meetup.owner_token;
  const { results: guests } = await db.prepare("SELECT slot,label,token,reply FROM meetup_guests WHERE meetup_id=? ORDER BY slot")
    .bind(body.id).all();
  const self = isHost ? "host" : guests.find((guest) => guest.token === body.token);
  if (!self) return json({ error: "Invalid meetup link." }, 403);
  const key = isHost ? "host" : "guest" + self.slot;
  const proposal = outing.proposal ? JSON.parse(outing.proposal) : null;
  const approvals = JSON.parse(outing.approvals);
  const voting = outingVotingStatus(proposal, guests, key);
  const dates = outingDateOptions(outing);
  if (path === "/api/shared/outing") {
    const blocker = proposal?.blocker;
    const searchArea = blocker?.searchArea ?? (blocker && proposal.hostReply ? outingSearchArea([
      proposal.hostReply, ...guests.flatMap(({ reply }) => reply ? [JSON.parse(reply)] : []),
    ]).station : undefined);
    return json({ date: outing.outing_date, version: outing.version, publishedVersion: outing.published_version, proposal: proposal?.plan ?? null,
      dateOptions: dates,
      placesConnected: Boolean(env?.GOOGLE_PLACES_API_KEY?.trim()),
      blocker: blocker ? { ...blocker, searchArea } : undefined,
      alternatives: (proposal?.alternatives ?? []).map(({ label, plan }) => ({ label, plan })),
      voting, voteDecision: proposal?.voteDecision,
      myTrip: proposal?.travel ? {
        departure: proposal.travel.arrivals?.[isHost ? 0 : self.slot + 1]?.leaveBy,
        venue: proposal.travel.venue, venueId: proposal.travel.venueId, meetingTime: proposal.travel.meetingTime,
      } : undefined,
      approvals: ["Host", ...guests.map((guest) => guest.label)].map((label, index) => ({
        label, approved: Boolean(approvals[index === 0 ? "host" : "guest" + guests[index - 1].slot]),
      })),
      selfApproved: Boolean(approvals[key]), canRevise: Boolean(proposal?.plan && proposal.hostReply), needsUpdate: !proposal && outing.published_version > 0,
      ...(isHost && proposal?.hostReply ? { plannedHostReply: proposal.hostReply } : {}), everyoneReplied: guests.every((guest) => guest.reply),
      result: Boolean(meetup.result) });
  }
  if (voting && path === "/api/shared/outing-use-place") {
    return json({ error: "Publish the group’s choice before replacing the restaurant." }, 409);
  }
  if (path === "/api/shared/outing-places" || path === "/api/shared/outing-use-place" || path === "/api/shared/outing-place-details") {
    return outingPlaces(path, body, { db, meetup, outing, proposal, isHost, guests, dates, env });
  }
  if (meetup.result || !Number.isSafeInteger(body.version) || body.version !== outing.version) {
    return json({ error: "The plan changed. Refresh before reviewing it." }, 409);
  }
  if (path === "/api/shared/outing-times") {
    if (!isHost) return json({ error: "Only the host can look up group times." }, 403);
    const { reply: host, error } = parseReply(body.reply ?? {}, dates);
    if (error) return json({ error }, 400);
    if (guests.some((guest) => !guest.reply)) return json({ error: "Wait for everyone’s reply to check group times." }, 409);
    if (body.preferredDate && !dates.includes(body.preferredDate)) {
      return json({ error: "Choose one of the proposed dates." }, 400);
    }
    return json(findOutingTimes(outingPeople(host, guests), body.preferredDate ? [body.preferredDate] : dates));
  }
  if (path === "/api/shared/outing-vote" || path === "/api/shared/outing-publish-vote") {
    return voteOnOuting(path, body, { db, outing, proposal, voting, key, isHost });
  }
  if (voting && (path !== "/api/shared/outing-propose" || body.mode !== "original")) {
    return json({ error: "Publish the group’s choice before reviewing the itinerary." }, 409);
  }
  if (path === "/api/shared/outing-propose" || path === "/api/shared/outing-revise" ||
      path === "/api/shared/outing-use-rain-plan" || path === "/api/shared/outing-select") {
    const fromRequest = path === "/api/shared/outing-revise";
    const switching = path === "/api/shared/outing-use-rain-plan";
    const selecting = path === "/api/shared/outing-select";
    if (!fromRequest && !switching && !isHost) return json({ error: "Only the host can publish a draft for review." }, 403);
    if (!fromRequest && !switching && !selecting && body.mode !== "original" && body.mode !== "cheaper") {
      return json({ error: "Unsupported revision." }, 400);
    }
    const delayMinutes = fromRequest ? laterStartMinutes(body.request) : 0;
    if (fromRequest && !delayMinutes && !isCheaperMealRequest(body.request)) {
      return json({ ok: true, blocked: {
        reason: "Choose a cheaper meal or a later start for the existing stops.",
        suggestion: "Try “Make dinner cheaper” or “Start 15 minutes later”.",
      } });
    }
    const revising = fromRequest || (!switching && !selecting && body.mode === "cheaper");
    const changing = revising || switching || selecting;
    if (changing && !proposal?.plan) return json({ error: "No current proposal." }, 409);
    if (switching && !proposal.plan.rainAlternative) return json({ error: "No current rain alternative." }, 409);
    const choice = selecting && Number.isSafeInteger(body.choice) ? proposal.alternatives?.[body.choice] : undefined;
    if (selecting && !choice) return json({ error: "Choose an available alternative." }, 400);
    const host = cleanReply((changing && proposal?.hostReply) || (isHost && body.reply) || {}, dates);
    if (!host || guests.some((guest) => !guest.reply)) return json({ error: "Wait for every participant’s reply." }, 400);
    const people = outingPeople(host, guests);
    const commonDates = dates.filter((date) => people.every((person) => canAttendDate(person, date)));
    if (!changing && body.preferredDate && !dates.includes(body.preferredDate)) {
      return json({ error: "Choose one of the proposed dates." }, 400);
    }
    const eligibleDates = !changing && body.preferredDate ? commonDates.filter((date) => date === body.preferredDate) : commonDates;
    if (!changing && body.preferredMeetingTime !== undefined &&
        (!body.preferredDate || typeof body.preferredMeetingTime !== "string" || !time.test(body.preferredMeetingTime))) {
      return json({ error: "Choose a suggested date and meetup time." }, 400);
    }
    const meetingAt = !changing && body.preferredMeetingTime !== undefined ? parseTimeMinutes(body.preferredMeetingTime) : undefined;
    if (!changing && !eligibleDates.length) {
      const blocker = {
        reason: body.preferredDate ? "At least one person can’t make the selected date." : "There’s no date everyone can make.",
        suggestion: body.preferredDate ? "Try another date or let the planner pick any common date."
          : "Ask guests to review the dates they selected. If none fit, create an outing with a new set of dates.",
      };
      if (meetingAt !== undefined) return json({ ok: true, blocked: blocker });
      return saveOutingDraft(db, body.id, body.version, { hostReply: host, blocker });
    }
    let selectedDate = changing ? outing.outing_date : eligibleDates[0];
    let option = choice ?? findOuting(people, selectedDate, {
      lockedPlan: revising ? proposal.plan : undefined,
      delayMinutes,
      shelterOnly: switching || (revising && proposal.plan.sheltered),
      compareOptions: !changing,
      meetingAt: switching ? parseTimeMinutes(proposal.plan.rainAlternative.meetingTime) : meetingAt,
    });
    if (!changing) {
      for (const date of eligibleDates) {
        const original = date === selectedDate ? option : findOuting(people, date, { compareOptions: true, meetingAt });
        const candidate = original.plan ? original : findOuting(people, date, { shelterOnly: true, compareOptions: true, meetingAt });
        if (candidate.plan) {
          selectedDate = date;
          option = await rankOutingByRealTravel(people, date, candidate, env, !original.plan, meetingAt);
          break;
        }
      }
    }
    if (!option.plan && meetingAt !== undefined) return json({ ok: true, blocked: {
      reason: option.reason,
      suggestion: "Check for group times again or choose a different suggested time.",
    } });
    if (!option.plan) return changing ? json({ ok: true, blocked: option })
      : saveOutingDraft(db, body.id, body.version, {
        blocker: { ...option, searchArea: outingSearchArea(people).station, date: selectedDate }, hostReply: host,
      });
    const rainAlternative = option.plan.sheltered ? null : findOuting(people, selectedDate, { shelterOnly: true, meetingAt }).plan ?? null;
    const nextPlan = { ...option.plan, rainAlternative, revision: revising ? {
      beforeDinner: proposal.plan.dinner.name, beforeTime: proposal.plan.dinner.start, beforeTotal: proposal.plan.total,
      ...(delayMinutes && { beforeStart: proposal.plan.activity.start, beforeFinish: proposal.plan.finish }),
    } : null };
    const alternatives = selecting ? [
      { label: "Previous plan", plan: proposal.plan, travel: proposal.travel },
      ...proposal.alternatives.filter((_, index) => index !== body.choice).map((alternative) => ({
        ...alternative, label: alternative.plan.total < nextPlan.total ? "Lower cost" : "Another eligible plan",
      })),
    ] : option.alternatives ?? [];
    return saveOutingDraft(db, body.id, body.version, {
      plan: nextPlan, travel: option.travel, alternatives, hostReply: host,
      ...(!changing && alternatives.length > 0 && { ballots: {} }),
    }, selectedDate);
  }
  if (path !== "/api/shared/outing-approve" || !proposal?.plan) return json({ error: "No current proposal." }, 409);
  const [approved] = await db.batch([
    db.prepare(`UPDATE meetup_outings SET approvals=json_set(approvals,?,1)
      WHERE meetup_id=? AND version=? AND proposal IS NOT NULL AND EXISTS (SELECT 1 FROM meetups WHERE id=? AND result IS NULL)`)
      .bind("$." + key, body.id, body.version, body.id),
    db.prepare(`UPDATE meetups SET result=?
      WHERE id=? AND result IS NULL AND EXISTS (
        SELECT 1 FROM meetup_outings WHERE meetup_id=? AND version=?
        AND (SELECT COUNT(*) FROM json_each(approvals))=?)`)
      .bind(JSON.stringify(proposal.travel), body.id, body.id, body.version, guests.length + 1),
  ]);
  if (!approved.meta.changes) return json({ error: "The plan changed. Refresh before approving it." }, 409);
  return json({ ok: true });
}
