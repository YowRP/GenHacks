function outingVoteChoices(proposal) {
  return [{ label: "Best overall", plan: proposal.plan, travel: proposal.travel }, ...proposal.alternatives];
}

function outingVotingStatus(proposal, guests, self) {
  if (!proposal?.ballots) return undefined;
  const choices = outingVoteChoices(proposal);
  const voters = ["host", ...guests.map(({ slot }) => "guest" + slot)];
  const counts = choices.map(() => 0);
  let received = 0;
  for (const voter of voters) {
    const ballot = proposal.ballots[voter];
    if (Number.isInteger(ballot) && ballot >= 0 && ballot < counts.length) {
      counts[ballot] += 1;
      received += 1;
    }
  }
  const mostVotes = Math.max(...counts);
  return {
    counts, received, total: voters.length, mine: proposal.ballots[self] ?? null,
    leaders: received === voters.length ? counts.flatMap((count, index) => count === mostVotes ? [index] : []) : [],
  };
}

async function voteOnOuting(path, body, { db, outing, proposal, voting, key, isHost }) {
  if (!voting) return json({ error: "Voting has closed. Refresh to see the current outing." }, 409);
  const { choice } = body;
  if (!Number.isInteger(choice) || choice < 0 || choice >= voting.counts.length) {
    return json({ error: "Choose a plan from the current shortlist." }, 400);
  }

  if (path === "/api/shared/outing-vote") {
    const updated = await db.prepare(`UPDATE meetup_outings SET proposal=json_set(proposal,?,?)
      WHERE meetup_id=? AND version=? AND json_type(proposal,'$.ballots')='object'
        AND EXISTS (SELECT 1 FROM meetups WHERE id=? AND result IS NULL)`)
      .bind("$.ballots." + key, choice, body.id, outing.version, body.id).run();
    return updated.meta.changes ? json({ ok: true }) : json({ error: "Voting changed. Refresh before voting again." }, 409);
  }

  if (!isHost) return json({ error: "Only the host can publish the group’s choice." }, 403);
  if (!voting.leaders.length) return json({ error: "Wait until everyone has voted." }, 409);
  if (!voting.leaders.includes(choice)) return json({ error: "Choose one of the plans with the most votes." }, 409);

  const winner = outingVoteChoices(proposal)[choice];
  const plan = { ...winner.plan, revision: null, rainAlternative: winner.plan.sheltered ? null : proposal.plan.rainAlternative };
  return saveOutingDraft(db, body.id, outing.version, {
    plan, travel: winner.travel, hostReply: proposal.hostReply,
    voteDecision: { votes: voting.counts[choice], total: voting.total, tied: voting.leaders.length > 1 },
  }, null, outing.proposal);
}
