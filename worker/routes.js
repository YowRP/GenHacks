const stations = Object.keys(mrtNetwork.stations);
const time = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
const lifetime = 7 * 24 * 60 * 60 * 1000;
const crowdReportLifetime = 30 * 60 * 1000;
const preferences = ["quiet_talk", "less_walking", "near_interchange", "river_or_atrium_vibe"];

const json = (body, status = 200) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store" },
});

async function readAreaCrowds(db, meetupId, memberId) {
  const { results } = await db.prepare(`SELECT area, member_id, level, observed_at AS observedAt FROM meetup_area_crowd_reports
    WHERE meetup_id=? AND observed_at>? ORDER BY observed_at DESC, member_id`)
    .bind(meetupId, Date.now() - crowdReportLifetime).all();
  const areaIds = [...Object.keys(crowdAreas.places), ...Object.keys(crowdAreas.planningAreas)];
  const areas = Object.fromEntries(areaIds.map((area) => [area, {
    counts: Object.fromEntries(Object.keys(crowdAreas.levels).map((level) => [level, 0])),
    latest: null, lastBusyAt: null, myLevel: null,
  }]));
  for (const { area, level, observedAt, member_id } of results) {
    if (!Object.hasOwn(areas, area)) continue;
    const reading = areas[area];
    reading.counts[level] += 1;
    reading.latest ??= { level, observedAt };
    if (level === "busy") reading.lastBusyAt ??= observedAt;
    if (member_id === memberId) reading.myLevel = level;
  }
  return areas;
}

async function areaCrowdReport(db, { id, area, level }, memberId) {
  if (typeof area !== "string" || !(Object.hasOwn(crowdAreas.places, area) || Object.hasOwn(crowdAreas.planningAreas, area)) ||
      (level !== undefined && level !== null && (typeof level !== "string" || !Object.hasOwn(crowdAreas.levels, level)))) {
    return json({ error: "Choose an area and a valid crowd level." }, 400);
  }
  const now = Date.now();
  if (level === null) {
    await db.prepare("DELETE FROM meetup_area_crowd_reports WHERE meetup_id=? AND area=? AND member_id=?")
      .bind(id, area, memberId).run();
  } else if (level !== undefined) {
    await db.prepare(`INSERT INTO meetup_area_crowd_reports (meetup_id,area,member_id,level,observed_at)
      VALUES (?,?,?,?,?) ON CONFLICT (meetup_id,area,member_id) DO UPDATE SET
      level=excluded.level, observed_at=excluded.observed_at`)
      .bind(id, area, memberId, level, now).run();
  }
  const readings = await readAreaCrowds(db, id, memberId);
  return json(readings[area]);
}

async function sharedTravelResult(db, id, meetup, outing, viewerSlot) {
  if (!meetup.result) return null;
  const result = JSON.parse(meetup.result);
  const { results } = await db.prepare(
    `SELECT origin.member_id AS id, COALESCE(guest.label, 'Host') AS name,
      origin.starting_area AS startingArea, guest.slot
    FROM meetup_map_origins AS origin
    LEFT JOIN meetup_guests AS guest
      ON guest.meetup_id = origin.meetup_id AND origin.member_id = 'guest-' || guest.slot
    WHERE origin.meetup_id = ?
    ORDER BY guest.slot`,
  ).bind(id).all();
  const canSeeDeparture = new Set([viewerSlot, ...results.map(({ slot }) => slot ?? -1)]);
  return {
    ...result,
    arrivals: outing || result.etaBasis === "leave_by" ? result.arrivals?.map(({ label, eta, leaveBy, departureBuffer }, index) => ({
      label, eta, ...(canSeeDeparture.has(index - 1) ? { leaveBy, departureBuffer } : {}),
    })) : result.arrivals,
    meetingDate: outing?.outing_date ?? result.meetingDate,
    finishTime: outing?.proposal ? JSON.parse(outing.proposal).plan?.finish : result.finishTime,
    sharedOrigins: results.map(({ slot, ...origin }) => ({
      ...origin, leaveBy: result.arrivals?.[(slot ?? -1) + 1]?.leaveBy ?? null,
    })),
  };
}

function validOutingDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

function outingDateOptions(outing) {
  return outing.date_options ? JSON.parse(outing.date_options) : [outing.outing_date];
}

function replyDeadline(value, dates, now) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !validOutingDate(value.slice(0, 10)) ||
      value[10] !== "T" || !time.test(value.slice(11))) return NaN;
  const deadline = Date.parse(value + ":00+08:00");
  return deadline > now && deadline <= Date.parse(dates[0] + "T23:59:00+08:00") ? deadline : NaN;
}

function datePoll(outing, hasPlan, env) {
  const dates = outingDateOptions(outing);
  return {
    dateOptions: dates,
    replyDeadline: outing.reply_deadline,
    repliesClosed: outing.reply_deadline != null && outing.reply_deadline <= Date.now(),
    meetingDate: hasPlan || dates.length === 1 ? outing.outing_date : undefined,
    calendarClientId: env?.GOOGLE_CALENDAR_CLIENT_ID?.trim() || undefined,
  };
}

export async function sharedMeetups(request, db, env) {
  const path = new URL(request.url).pathname;
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const raw = await request.text();
  if (raw.length > 12000) return json({ error: "Request too large" }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: "Invalid request" }, 400); }
  if (!body || typeof body !== "object") return json({ error: "Invalid request" }, 400);

  if (path === "/api/shared/create") {
    const { brief, labels, outingDate, outingDates } = body;
    if (typeof brief !== "string" || !brief.trim() || brief.length > 500 ||
      !Array.isArray(labels) || labels.length < 1 || labels.length > 5 ||
      !labels.every(label => typeof label === "string" && label.length <= 60)) {
      return json({ error: "Enter a brief and choose one to five guests." }, 400);
    }
    const requested = outingDates ?? (outingDate === undefined ? undefined : [outingDate]);
    if (requested !== undefined && (!Array.isArray(requested) || requested.length < 1 ||
        requested.length > outingOptions.maximumDateOptions ||
        !requested.every(validOutingDate) || new Set(requested).size !== requested.length)) {
      return json({ error: "Choose up to " + outingOptions.maximumDateOptions + " distinct outing dates." }, 400);
    }
    const dates = requested ? [...requested].sort() : undefined;
    const now = Date.now();
    const deadline = dates ? replyDeadline(body.replyDeadline, dates, now) : null;
    if (Number.isNaN(deadline)) return json({ error: "Choose a future deadline on or before the first outing date." }, 400);
    const expiry = Math.max(now + lifetime, dates ? Date.parse(dates.at(-1) + "T23:59:00+08:00") + 2 * 86400000 : 0);
    const id = crypto.randomUUID();
    const host = crypto.randomUUID();
    const tokens = labels.map(() => crypto.randomUUID());
    await db.batch([
      db.prepare("INSERT INTO meetups (id,owner_token,brief,expires_at) VALUES (?,?,?,?)")
        .bind(id, host, brief.trim(), expiry),
      ...labels.map((label, slot) => db.prepare("INSERT INTO meetup_guests (meetup_id,slot,token,label) VALUES (?,?,?,?)")
        .bind(id, slot, tokens[slot], label)),
      ...(dates ? [db.prepare("INSERT INTO meetup_outings(meetup_id,outing_date,date_options,reply_deadline) VALUES (?,?,?,?)")
        .bind(id, dates[0], dates.length > 1 ? JSON.stringify(dates) : null, deadline)] : []),
    ]);
    return json({ id, host, tokens });
  }

  if (typeof body.id !== "string" || typeof body.token !== "string") return json({ error: "Invalid link" }, 400);
  const meetup = await db.prepare("SELECT owner_token,brief,result,quick_review,quick_version FROM meetups WHERE id=? AND expires_at>?")
    .bind(body.id, Date.now()).first();
  if (!meetup) return json({ error: "This link has expired or is unavailable." }, 404);
  const outing = await db.prepare("SELECT * FROM meetup_outings WHERE meetup_id=?").bind(body.id).first();
  if (path.startsWith("/api/shared/outing")) {
    return outing ? outingReview(path, body, db, meetup, outing, env) : json({ error: "This meetup has no outing draft." }, 404);
  }

  if (path === "/api/shared/quick-review") {
    if (body.token !== meetup.owner_token) return json({ error: "Invalid host link" }, 403);
    if (outing) return json({ error: "Use the outing review for this plan." }, 409);
    return publishQuickReview(db, meetup, body, Boolean(env?.GOOGLE_PLACES_API_KEY?.trim()));
  }

  if (path === "/api/shared/host") {
    if (body.token !== meetup.owner_token) return json({ error: "Invalid host link" }, 403);
    const { results } = await db.prepare("SELECT slot,label,token,reply FROM meetup_guests WHERE meetup_id=? ORDER BY slot")
      .bind(body.id).all();
    const { saved, current } = quickReviewStatus(meetup);
    const draft = outing?.proposal ? JSON.parse(outing.proposal) : null;
    const plannedHostReply = outing ? draft?.hostReply : saved?.hostReply;
    const poll = outing ? datePoll(outing, draft?.plan, env) : undefined;
    const dateReplyCounts = poll?.dateOptions.length > 1 ? poll.dateOptions.map((date) => ({
      date, available: results.filter(({ reply }) => reply && JSON.parse(reply).availableDates?.includes(date)).length,
    })) : undefined;
    return json({ brief: meetup.brief, result: await sharedTravelResult(db, body.id, meetup, outing, -1),
      outing: Boolean(outing), ...poll, dateReplyCounts, plannedHostReply, quickReview: current?.review,
      quickPlacesConnected: !outing && Boolean(env?.GOOGLE_PLACES_API_KEY?.trim()),
      reviewNeedsUpdate: Boolean(saved && !current),
      guests: results.map(({ reply, ...guest }) => ({
        ...guest, replyReceived: Boolean(reply),
      })) });
  }

  if (path === "/api/shared/reply-deadline") {
    if (!outing || body.token !== meetup.owner_token) return json({ error: "Only the host can change the reply deadline." }, 403);
    const deadline = replyDeadline(body.deadline, outingDateOptions(outing), Date.now());
    if (Number.isNaN(deadline)) return json({ error: "Choose a future deadline on or before the first outing date." }, 400);
    const changed = await db.prepare(`UPDATE meetup_outings SET reply_deadline=? WHERE meetup_id=?
      AND EXISTS (SELECT 1 FROM meetups WHERE id=? AND result IS NULL)`).bind(deadline, body.id, body.id).run();
    return changed.meta.changes ? json({ ok: true }) : json({ error: "This outing is already confirmed." }, 409);
  }

  if (path === "/api/shared/confirm") {
    if (outing) return json({ error: "All participants must approve the current outing version." }, 409);
    if (body.token !== meetup.owner_token) return json({ error: "Invalid host link" }, 403);
    if (body.reviewVersion !== undefined || meetup.quick_review !== null) return confirmQuickReview(db, meetup, body);
    const { venue, venueId, meetingTime, station, etas, departures } = body;
    if (typeof venue !== "string" || venue.length > 120 || !time.test(meetingTime) ||
      typeof station !== "string" || station.length > 120 ||
      (venueId !== undefined && !DEMO_VENUES.some((entry) => entry.id === venueId && entry.mrtStation === station))) {
      return json({ error: "Invalid plan" }, 400);
    }
    let arrivals;
    if (etas !== undefined) {
      const { results: guests } = await db.prepare("SELECT label FROM meetup_guests WHERE meetup_id=? ORDER BY slot")
        .bind(body.id).all();
      if (!Array.isArray(etas) || etas.length !== guests.length + 1 ||
        !etas.every(eta => eta === null || (typeof eta === "string" && time.test(eta)))) {
        return json({ error: "Provide one estimated arrival for each participant." }, 400);
      }
      if (departures !== undefined && (!Array.isArray(departures) || departures.length !== etas.length ||
        !departures.every((entry) => entry &&
          ((entry.leaveBy === null && entry.departureBuffer === null) ||
            (typeof entry.leaveBy === "string" && time.test(entry.leaveBy) && entry.leaveBy <= meetingTime &&
              Number.isInteger(entry.departureBuffer) && entry.departureBuffer >= 0 && entry.departureBuffer <= 5))))) {
        return json({ error: "Provide one valid departure recommendation for each participant." }, 400);
      }
      arrivals = ["Host", ...guests.map(guest => guest.label)].map((label, index) => {
        const departure = departures?.[index];
        return { label, eta: etas[index], ...(departure && {
          leaveBy: departure.leaveBy, departureBuffer: departure.departureBuffer,
        }) };
      });
    }
    const result = await db.prepare(`UPDATE meetups SET result=? WHERE id=? AND result IS NULL AND quick_review IS NULL
      AND quick_version=? AND NOT EXISTS
      (SELECT 1 FROM meetup_guests WHERE meetup_id=? AND reply IS NULL)`)
      .bind(JSON.stringify({ venue, venueId, meetingTime, station, arrivals }), body.id, meetup.quick_version, body.id).run();
    if (!result.meta.changes) return json({ error: "Meetup already confirmed or still waiting for guest replies." }, 409);
    return json({ ok: true });
  }

  const isHost = body.token === meetup.owner_token;
  const guest = isHost ? null : await db.prepare("SELECT slot,label,reply FROM meetup_guests WHERE meetup_id=? AND token=?")
    .bind(body.id, body.token).first();

  if (path === "/api/shared/chat") {
    if (!isHost && !guest) return json({ error: "Invalid meetup link." }, 403);
    const sender = isHost ? -1 : guest.slot;
    if (body.message !== undefined) {
      const message = typeof body.message === "string" ? body.message.trim() : "";
      if (!message || message.length > 360 || /#(?:guest|host)\//i.test(message)) {
        return json({ error: "Use 1–360 characters and keep invite links private." }, 400);
      }
      const now = Date.now();
      const writes = await db.batch([
        db.prepare(`INSERT INTO meetup_messages(meetup_id,sender,message,sent_at)
          SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM meetup_messages
          WHERE meetup_id=? AND sender=? AND sent_at>?)`).bind(body.id,sender,message,now,body.id,sender,now-1000),
        db.prepare(`DELETE FROM meetup_messages WHERE meetup_id=? AND id <=
          (SELECT id FROM meetup_messages WHERE meetup_id=? ORDER BY id DESC LIMIT 1 OFFSET 60)`)
          .bind(body.id,body.id),
      ]);
      if (!writes[0].meta.changes) return json({ error: "Give it a second before sending again." },429);
    } else if (Number.isSafeInteger(body.remove)) {
      await db.prepare("DELETE FROM meetup_messages WHERE meetup_id=? AND id=? AND sender=?")
        .bind(body.id,body.remove,sender).run();
    }
    const {results} = await db.prepare(`SELECT m.id, m.message, m.sent_at AS sentAt,
      m.sender AS sender, COALESCE(g.label,'Host') AS name FROM meetup_messages AS m
      LEFT JOIN meetup_guests AS g ON g.meetup_id=m.meetup_id AND g.slot=m.sender
      WHERE m.meetup_id=? ORDER BY m.id`).bind(body.id).all();
    return json({messages: results.map(row => ({...row, mine: row.sender===sender}))});
  }

  if (["/api/shared/quick-places", "/api/shared/quick-confirm-place", "/api/shared/quick-place-details"].includes(path)) {
    if ((!isHost && !guest) || (path === "/api/shared/quick-confirm-place" && !isHost)) {
      return json({ error: "Only the host can confirm a meetup place." }, 403);
    }
    if (outing) return json({ error: "Use the outing review for this plan." }, 409);
    return quickPlaces(path, body, db, meetup, env);
  }

  if (path === "/api/shared/area-crowd" || path === "/api/shared/area-crowds") {
    if (!isHost && !guest) return json({ error: "Invalid meetup link." }, 403);
    if (!meetup.result) return json({ error: "Confirm the meetup before sharing crowd reports." }, 409);
    const memberId = guest ? "guest-" + guest.slot : "host";
    if (path === "/api/shared/area-crowds") return json({ areas: await readAreaCrowds(db, body.id, memberId) });
    return areaCrowdReport(db, body, memberId);
  }

  if (path === "/api/shared/map-share") {
    if (!isHost && !guest) return json({ error: "Invalid meetup link." }, 403);
    if (!meetup.result) return json({ error: "Confirm the meetup before sharing a station." }, 409);
    if (typeof body.share !== "boolean") return json({ error: "Choose whether to share your station." }, 400);
    const memberId = guest ? "guest-" + guest.slot : "host";
    if (!body.share) {
      await db.prepare("DELETE FROM meetup_map_origins WHERE meetup_id=? AND member_id=?")
        .bind(body.id, memberId).run();
      return json({ ok: true });
    }
    const startingArea = guest ? JSON.parse(guest.reply ?? "null")?.startingArea : body.startingArea;
    if (!stations.includes(startingArea)) return json({ error: "Choose a supported starting station." }, 400);
    await db.prepare(`INSERT INTO meetup_map_origins (meetup_id,member_id,starting_area) VALUES (?,?,?)
      ON CONFLICT (meetup_id,member_id) DO UPDATE SET starting_area=excluded.starting_area`)
      .bind(body.id, memberId, startingArea).run();
    return json({ ok: true });
  }

  if (!guest) return json({ error: "Invalid guest link." }, 403);
  if (path === "/api/shared/guest") {
    const { saved, current } = quickReviewStatus(meetup);
    const outingDraft = outing?.proposal ? JSON.parse(outing.proposal) : null;
    return json({
      slot: guest.slot, label: guest.label, brief: meetup.brief, outing: Boolean(outing),
      ...(outing ? datePoll(outing, outingDraft?.plan, env) : {}),
      outingReview: outingDraft || outing?.published_version > 0 ? {
        selfApproved: Boolean(JSON.parse(outing.approvals)["guest" + guest.slot]),
        needsUpdate: !outingDraft, blocked: Boolean(outingDraft?.blocker), voting: Boolean(outingDraft?.ballots),
      } : undefined,
      reply: guest.reply ? JSON.parse(guest.reply) : null,
      quickReview: current?.review, reviewNeedsUpdate: Boolean(saved && !current),
      quickPlacesConnected: !outing && Boolean(env?.GOOGLE_PLACES_API_KEY?.trim()),
      result: await sharedTravelResult(db, body.id, meetup, outing, guest.slot),
    });
  }
  if (path !== "/api/shared/reply") return json({ error: "Not found" }, 404);
  const { reply, error } = parseReply(body, outing ? outingDateOptions(outing) : undefined);
  if (error) return json({ error }, 400);
  const saved = await db.prepare(`UPDATE meetup_guests SET reply=? WHERE meetup_id=? AND token=? AND
    EXISTS (SELECT 1 FROM meetups WHERE id=? AND result IS NULL) AND NOT EXISTS (
      SELECT 1 FROM meetup_outings WHERE meetup_id=? AND reply_deadline <= ?)`)
    .bind(JSON.stringify(reply), body.id, body.token, body.id, body.id, Date.now()).run();
  if (!saved.meta.changes) return json({ error: "Replies are closed for this meetup." }, 409);
  return json({ ok: true });
}
