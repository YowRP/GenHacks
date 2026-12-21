function quickReviewStatus(meetup) {
  const saved = meetup.quick_review ? JSON.parse(meetup.quick_review) : null;
  if (saved) {
    saved.review.issues = saved.review.issues.filter(({ kind }) => kind === "time");
    if (saved.review.proposal?.estimatedSpendCents !== 0) {
      saved.review.proposal = null;
      saved.travel = null;
    }
  }
  return {
    saved,
    current: saved?.review.version === meetup.quick_version ? saved : null,
  };
}

async function quickReviewPeople(db, id, hostReply) {
  const { results: guests } = await db.prepare(
    "SELECT label,reply FROM meetup_guests WHERE meetup_id=? ORDER BY slot",
  ).bind(id).all();
  if (!guests.length || guests.some(({ reply }) => !reply)) return null;
  return [{ ...hostReply, name: "Host" }, ...guests.map(({ label, reply }) => ({
    ...JSON.parse(reply), name: label,
  }))].map((person) => ({
    ...person, requirements: [], preferences: person.preference ? [person.preference] : [],
  }));
}

async function publishQuickReview(db, meetup, body, placesConnected) {
  if (meetup.result) return json({ error: "This meetup was already confirmed." }, 409);
  const { reply: hostReply, error } = parseReply(body.reply ?? {});
  if (error) return json({ error }, 400);
  const people = await quickReviewPeople(db, body.id, hostReply);
  if (!people) return json({ error: "Wait for everyone’s reply before sharing a review." }, 409);
  // Only live Places results and the free meeting point can be confirmed.
  const plan = computeQuickMeetup({ occasion: meetup.brief, participants: people, freeOnly: !placesConnected });
  const issues = [];
  if (plan.outcome === "time") issues.push({ kind: "time" });
  const option = plan.option?.estimatedSpendCents === 0 ? plan.option : null;
  const proposal = option ? {
    venue: option.venueName,
    station: option.mrtStation,
    meetingTime: option.meetingTime,
    estimatedSpendCents: option.estimatedSpendCents,
    coordinates: journeyPoints[option.venueId],
  } : null;
  let travel = null;
  if (proposal) {
    const venue = DEMO_VENUES.find(({ id }) => id === option.venueId);
    const meeting = parseTimeMinutes(proposal.meetingTime);
    const { venue: name, station, meetingTime } = proposal;
    travel = {
      venue: name, station, meetingTime, venueId: venue.id, etaBasis: "leave_by",
      arrivals: people.map((person) => plannedArrival(person, meeting, getJourneyForParticipant(venue, person).normalMinutes)),
    };
  }
  const version = meetup.quick_version + 1;
  const review = { version, issues, proposal };
  const updated = await db.prepare(
    "UPDATE meetups SET quick_version=?,quick_review=? WHERE id=? AND quick_version=? AND result IS NULL",
  ).bind(version, JSON.stringify({ review, hostReply, travel }), body.id, meetup.quick_version).run();
  if (!updated.meta.changes) return json({ error: "A reply changed. Refresh before sharing again." }, 409);
  return json({ review });
}

async function confirmQuickReview(db, meetup, body) {
  const { current } = quickReviewStatus(meetup);
  if (!current?.travel || body.reviewVersion !== current.review.version || meetup.result) {
    return json({ error: "This review has changed. Refresh before confirming." }, 409);
  }
  return saveConfirmedQuickMeetup(db, body.id, current.review.version, current.travel);
}

async function saveConfirmedQuickMeetup(db, id, version, travel) {
  const updated = await db.prepare("UPDATE meetups SET result=? WHERE id=? AND quick_version=? AND result IS NULL")
    .bind(JSON.stringify(travel), id, version).run();
  if (!updated.meta.changes) return json({ error: "This review has changed. Refresh before confirming." }, 409);
  return json({ ok: true });
}
