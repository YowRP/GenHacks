function cleanReply(body, outing = false) {
  const { startingArea, availabilityStart, availabilityEnd, preference, maxBudgetCents } = body;
  if (!stations.includes(startingArea) || typeof availabilityStart !== "string" ||
    typeof availabilityEnd !== "string" || !time.test(availabilityStart) || !time.test(availabilityEnd) ||
    availabilityStart >= availabilityEnd || !["", ...preferences].includes(preference) ||
    !Number.isInteger(maxBudgetCents) || maxBudgetCents < 0 || maxBudgetCents > outingOptions.maximumBudgetCents) return null;

  const reply = { startingArea, availabilityStart, availabilityEnd, preference, maxBudgetCents };
  if (!outing) return reply;

  const { mood = "", interests = [], requirements = [] } = body;
  if (typeof mood !== "string" || (mood !== "" && !Object.hasOwn(outingOptions.moods, mood)) ||
    !validOutingTags(interests, outingOptions.interests) || !validOutingTags(requirements, outingOptions.requirements)) return null;
  return { ...reply, mood, interests: [...new Set(interests)].sort(), requirements: [...new Set(requirements)].sort() };
}

function validOutingTags(values, available) {
  return Array.isArray(values) && values.length <= Object.keys(available).length &&
    values.every((value) => typeof value === "string" && Object.hasOwn(available, value));
}

function isCheaperMealRequest(request) {
  if (typeof request !== "string" || request.length > 200) return false;
  const cleaned = request.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
  return /^(?:please )?(?:make (?:the )?(?:dinner|meal) cheaper|(?:find|try|pick) a cheaper (?:dinner|meal))(?: (?:but |and )?keep (?:the )?(?:craft|activity)(?: and (?:the )?start time)?)?$/.test(cleaned);
}

async function outingReview(path, body, db, meetup, outing) {
  const isHost = body.token === meetup.owner_token;
  const { results: guests } = await db.prepare("SELECT slot,label,token,reply FROM meetup_guests WHERE meetup_id=? ORDER BY slot")
    .bind(body.id).all();
  const self = isHost ? "host" : guests.find((guest) => guest.token === body.token);
  if (!self) return json({ error: "Invalid meetup link." }, 403);
  const key = isHost ? "host" : "guest" + self.slot;
  const proposal = outing.proposal ? JSON.parse(outing.proposal) : null;
  const votes = JSON.parse(outing.approvals);
  if (path === "/api/shared/outing") {
    return json({ date: outing.outing_date, version: outing.version, publishedVersion: outing.published_version, proposal: proposal?.plan ?? null,
      approvals: ["Host", ...guests.map((guest) => guest.label)].map((label, index) => ({
        label, approved: Boolean(votes[index === 0 ? "host" : "guest" + guests[index - 1].slot]),
      })),
      selfApproved: Boolean(votes[key]), canRevise: Boolean(proposal?.hostReply),
      ...(isHost && proposal?.hostReply ? { plannedHostReply: proposal.hostReply } : {}), everyoneReplied: guests.every((guest) => guest.reply),
      result: Boolean(meetup.result) });
  }
  if (meetup.result || !Number.isSafeInteger(body.version) || body.version !== outing.version) {
    return json({ error: "The plan changed. Refresh before reviewing it." }, 409);
  }
  if (path === "/api/shared/outing-propose" || path === "/api/shared/outing-revise" || path === "/api/shared/outing-use-rain-plan") {
    const fromRequest = path === "/api/shared/outing-revise";
    const switching = path === "/api/shared/outing-use-rain-plan";
    if (!fromRequest && !switching && !isHost) return json({ error: "Only the host can publish a draft for review." }, 403);
    if (!fromRequest && !switching && body.mode !== "original" && body.mode !== "cheaper") {
      return json({ error: "Unsupported revision." }, 400);
    }
    if (fromRequest && !isCheaperMealRequest(body.request)) {
      return json({ ok: true, blocked: {
        reason: "This version can only find a cheaper meal while keeping the activity and start time.",
        suggestion: "Try “Make dinner cheaper, but keep the activity.”",
      } });
    }
    const revising = fromRequest || (!switching && body.mode === "cheaper");
    const changing = revising || switching;
    if (changing && !proposal) return json({ error: "No current proposal." }, 409);
    if (switching && !proposal.plan.rainAlternative) return json({ error: "No current rain alternative." }, 409);
    const host = cleanReply((changing && proposal?.hostReply) || (isHost && body.reply) || {}, true);
    if (!host || guests.some((guest) => !guest.reply)) return json({ error: "Wait for every participant’s reply." }, 400);
    const people = [{ ...host, name: "Host" }, ...guests.map((guest) => ({
      ...JSON.parse(guest.reply), name: guest.label,
    }))];
    let option = findOuting(people, outing.outing_date, {
      lockedPlan: revising ? proposal.plan : undefined,
      shelterOnly: switching || (revising && proposal.plan.sheltered),
    });
    if (!option.plan && !changing) {
      const sheltered = findOuting(people, outing.outing_date, { shelterOnly: true });
      if (sheltered.plan) option = sheltered;
    }
    if (!option.plan) return json({ ok: true, blocked: option });
    const rainAlternative = option.plan.sheltered ? null : findOuting(people, outing.outing_date, { shelterOnly: true }).plan ?? null;
    const nextPlan = { ...option.plan, rainAlternative, revision: revising ? {
      beforeDinner: proposal.plan.dinner.name, beforeTime: proposal.plan.dinner.start, beforeTotal: proposal.plan.total,
    } : null };
    const updated = await db.prepare(`UPDATE meetup_outings SET version=version+1,published_version=published_version+1,proposal=?,approvals='{}'
      WHERE meetup_id=? AND version=? AND EXISTS (SELECT 1 FROM meetups WHERE id=? AND result IS NULL)`)
      .bind(JSON.stringify({ plan: nextPlan, travel: option.travel, hostReply: host }), body.id, body.version, body.id).run();
    if (!updated.meta.changes) return json({ error: "A reply changed. Refresh before proposing again." }, 409);
    return json({ ok: true });
  }
  if (path !== "/api/shared/outing-approve" || !proposal) return json({ error: "No current proposal." }, 409);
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
