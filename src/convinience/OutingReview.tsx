import { useCallback, useState } from "react";
import type { ReactNode } from "react";
import { Check, Clock3, MapPin, PiggyBank, Sparkles, Star, TrainFront, Wallet } from "lucide-react";
import { finishTimeNeedsDay, sharedPost, useMeetupStatus, validBudget, validReply } from "./meetupApi";
import type { MeetupLink, MeetupReply, OutingItinerary, OutingTimes, OutingVotingState } from "./meetupApi";
import outingOptions from "./outingOptions.json";
import { WeatherReport, isWet } from "./WeatherReport";
import { useTravelWeather } from "./useTravelWeather";
import { OutingTripCheck } from "./OutingTripCheck";
import { OutingPlaces, SelectedGoogleRestaurant } from "./OutingPlaces";

const money = new Intl.NumberFormat("en-SG", { style: "currency", currency: "SGD", currencyDisplay: "narrowSymbol" });
const dollars = (cents: number) => "S" + money.format(cents / 100);
const dateLabel = new Intl.DateTimeFormat("en-SG", { dateStyle: "long", timeZone: "Asia/Singapore" });
const labelDate = (date: string) => dateLabel.format(new Date(date + "T00:00:00+08:00"));

function tripRange({ shortestJourney, longestJourney }: NonNullable<OutingItinerary["comparison"]>) {
  return (shortestJourney === longestJourney ? longestJourney : `${shortestJourney}–${longestJourney}`) + " min";
}

function SearchNearby({ area, late = false }: { area: string; late?: boolean }) {
  const query = `${late ? "late-night restaurants" : "restaurants"} near ${area}, Singapore`;
  return <div className="cv-outing-nearby">
    <a className="cv-btn-secondary" href={"https://www.google.com/maps/search/?" + new URLSearchParams({ api: "1", query })}
      target="_blank" rel="noopener noreferrer">Search near {area} on Google Maps</a>
    <small>Check the hours for your outing date and confirm any essential requirements with the venue.</small>
  </div>;
}

function replySignature(reply: MeetupReply) {
  const { startingArea, availabilityStart, availabilityEnd, maxBudgetCents, preference, mood, interests, requirements } = reply;
  return JSON.stringify([startingArea, availabilityStart, availabilityEnd, Boolean(reply.availabilityEndNextDay), maxBudgetCents, preference, mood ?? "",
    [...interests ?? []].sort(), [...requirements ?? []].sort(), reply.availableDates && [...reply.availableDates].sort(),
    reply.calendarAvailability]);
}

function ItineraryStops({ itinerary, restaurant }: { itinerary: OutingItinerary; restaurant?: ReactNode }) {
  return <ol className="cv-outing-stops">
    {[itinerary.activity, itinerary.dinner].map((stop, index) => (
      <li key={stop.id ?? index}>
        <strong>{stop.start} · {stop.name}</strong>
        <span>{stop.place} · {dollars(stop.cost)} {stop.googlePlaceId ? "meal allowance" : "estimate"}
          {stop.walk ? ` · ${stop.walk} min estimated walk` : ""}</span>
        {stop.googlePlaceId && restaurant}
        {stop.note && <span>{stop.note}</span>}
        <div className="cv-outing-sources">
          <a href={stop.source} target="_blank" rel="noreferrer">{stop.googlePlaceId ? "Open selected restaurant" : "Venue information"}</a>
          {stop.detailsSource && <a href={stop.detailsSource} target="_blank" rel="noreferrer">Venue details</a>}
          {stop.menuSource && <a href={stop.menuSource} target="_blank" rel="noreferrer">Menu</a>}
          {stop.accessSource && <a href={stop.accessSource} target="_blank" rel="noreferrer">Access listing</a>}
        </div>
      </li>
    ))}
  </ol>;
}

function GroupVote({ choices, voting, isHost, disabled, onVote, onPublish }: {
  choices: { label: string; plan: OutingItinerary }[];
  voting: OutingVotingState;
  isHost: boolean;
  disabled: boolean;
  onVote: (choice: number) => void;
  onPublish: (choice: number) => void;
}) {
  return <section className="cv-outing-ballot" aria-label="Group voting">
    <h3>Vote on a plan</h3>
    <p>Pick one plan. Everyone sees the totals. You can change your vote until the host publishes the result.</p>
    <p role="status"><strong>{voting.received} of {voting.total} voted</strong>
      {voting.leaders.length > 1 && " · Tied for first. The host can choose from the tied plans."}
      {voting.leaders.length === 1 && " · The host can publish the winning plan for approval."}</p>
    <div className="cv-outing-options-grid">
      {choices.map(({ label, plan }, index) => {
        const selected = voting.mine === index;
        const count = voting.counts[index];
        const Icon = index === 0 ? Star : label === "Lower cost" ? PiggyBank
          : label === "Shorter longest journey" ? TrainFront : Sparkles;
        return <section key={label} data-selected={selected}>
          <h4><Icon aria-hidden="true" size={19} />{label}</h4>
          <p className="cv-vote-stops"><strong>{plan.activity.name}</strong><br />{plan.dinner.name}</p>
          <p className="cv-vote-fact"><MapPin aria-hidden="true" size={17} />{plan.venue}</p>
          <p className="cv-vote-fact"><Clock3 aria-hidden="true" size={17} />{plan.meetingTime}–{plan.finish} SGT</p>
          <p className="cv-vote-fact"><Wallet aria-hidden="true" size={17} />{dollars(plan.total)} est. per person</p>
          {plan.comparison && <p className="cv-vote-fact"><TrainFront aria-hidden="true" size={17} />{tripRange(plan.comparison)} travel</p>}
          <details>
            <summary>See itinerary</summary>
            <ItineraryStops itinerary={plan} />
            <p>{plan.reason}</p>
          </details>
          <div className="cv-votes">
            <progress max={voting.total} value={count} aria-label={`Votes for ${label}`} />
            <strong>{count} {count === 1 ? "vote" : "votes"}</strong>
          </div>
          <button type="button" className="cv-btn-secondary" disabled={disabled} aria-pressed={selected}
            aria-label={`Vote for ${label}`} onClick={() => onVote(index)}>
            {selected ? <><Check size={16} aria-hidden="true" /> Your vote</> : "Vote for this plan"}
          </button>
          {isHost && voting.leaders.includes(index) && <button type="button" className="cv-btn-primary"
            disabled={disabled} aria-label={`Publish ${label} for approval`} onClick={() => onPublish(index)}>
            Publish for approval
          </button>}
        </section>;
      })}
    </div>
  </section>;
}

export function OutingReview({ link, hostReply, guestStation, sectionId, onReviewChange, confirmed }: {
  link: MeetupLink; hostReply?: MeetupReply; guestStation?: string; sectionId?: string; onReviewChange?: () => void; confirmed?: boolean;
}) {
  const { id, token } = link;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState<{ reason: string; suggestion: string; version: number }>();
  const [request, setRequest] = useState("");
  const [preferredDate, setPreferredDate] = useState("");
  const [groupTimes, setGroupTimes] = useState<{ key: string; results: OutingTimes }>();
  const load = useCallback((signal: AbortSignal) => sharedPost("outing", { id, token }, signal), [id, token]);
  const status = useMeetupStatus(load, pending);
  const data = status.data;
  const plan = data?.proposal;
  const voting = data?.voting;
  const rain = plan?.rainAlternative;
  const { weather, loading: weatherLoading } = useTravelWeather(plan?.meetingTime, data?.date);
  const wetForecast = Boolean(weather?.atMeetup && isWet(weather.text));
  const multiDate = Boolean(data?.dateOptions && data.dateOptions.length > 1);
  const hostValid = Boolean(hostReply && validReply(hostReply) && validBudget(hostReply.maxBudgetCents) && (!multiDate || hostReply.availableDates));
  const hostChanged = Boolean(hostReply && data?.plannedHostReply &&
    replySignature(hostReply) !== replySignature(data.plannedHostReply));
  const timesKey = JSON.stringify([id, data?.version, preferredDate, hostReply && replySignature(hostReply)]);
  const suggested = groupTimes?.key === timesKey ? groupTimes.results : undefined;
  const canDraft = Boolean(hostReply && data?.everyoneReplied && !data.result);
  const origin = guestStation ?? data?.plannedHostReply?.startingArea;
  const refreshReview = () => { status.refresh(); onReviewChange?.(); };

  async function submitVote(choice: number, publish: boolean) {
    if (!data || !voting || pending || hostChanged || (!publish && voting.mine === choice)) return;
    setPending(true);
    setError("");
    try {
      await sharedPost(publish ? "outing-publish-vote" : "outing-vote", { ...link, version: data.version, choice });
      refreshReview();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t update the vote.");
      status.refresh();
    } finally {
      setPending(false);
    }
  }

  async function checkTimes() {
    if (!data || !hostValid || pending) return;
    setPending(true);
    setError("");
    setBlocked(undefined);
    try {
      const results = await sharedPost("outing-times", { ...link, version: data.version, reply: hostReply, preferredDate });
      setGroupTimes({ key: timesKey, results });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t check group times.");
      status.refresh();
    } finally {
      setPending(false);
    }
  }

  async function changePlan(kind: "draft" | "revision" | "rain" | "choice", choice?: number,
    selectedTime?: { date: string; meetingTime: string }) {
    if (!data || pending || (kind === "draft" && !hostValid)) return;
    setPending(true);
    setError("");
    setBlocked(undefined);
    try {
      const review = { ...link, version: data.version };
      const outcome = kind === "draft"
        ? await sharedPost("outing-propose", { ...review, mode: "original", reply: hostReply,
          preferredDate: selectedTime?.date ?? preferredDate, preferredMeetingTime: selectedTime?.meetingTime })
        : kind === "rain"
          ? await sharedPost("outing-use-rain-plan", review)
          : kind === "choice"
            ? await sharedPost("outing-select", { ...review, choice })
            : await sharedPost("outing-revise", { ...review, request });
      if (outcome.blocked) setBlocked({ ...outcome.blocked, version: data.version });
      else {
        setRequest("");
        setGroupTimes(undefined);
        onReviewChange?.();
      }
      status.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t update the draft.");
    } finally {
      setPending(false);
    }
  }

  async function approve() {
    if (!data || !plan || voting || hostChanged || pending) return;
    setPending(true);
    setError("");
    try {
      await sharedPost("outing-approve", { ...link, version: data.version });
      status.refresh();
      onReviewChange?.();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t save your approval.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="cv-card cv-outing-review" id={sectionId} tabIndex={sectionId ? -1 : undefined}>
      <div className="cv-card-head"><h2>{data?.result ? "Approved outing" : "Outing review"}</h2></div>
      {data && (plan || !multiDate) && <p><time dateTime={data.date}>{labelDate(data.date)}</time>
        {" · Singapore time"}{plan && !voting && ` · Version ${data.publishedVersion}`}</p>}
      {!data && !status.error && <p role="status">Loading the outing…</p>}
      {data && !plan && !data.blocker && (
        <p role="status">{data.needsUpdate ? "A guest updated their reply. The host can now share a new itinerary for everyone to review."
          : !data.everyoneReplied ? "Waiting for everyone’s private replies." : "Everyone has replied. The host can draft the outing."}</p>
      )}
      {data?.blocker && <aside className="cv-slim-result" role="status">
        <h3>What’s blocking the outing</h3>
        <p>{data.blocker.reason}</p>
        <p>{data.blocker.suggestion}</p>
        {data.blocker.searchArea && <SearchNearby area={data.blocker.searchArea}
          late={data.blocker.searchLate ?? /opening hours/i.test(data.blocker.reason)} />}
      </aside>}
      {canDraft && multiDate && <label className="cv-shared-field cv-outing-date-choice">
        Date to plan
        <select value={preferredDate} disabled={pending} onChange={(event) => setPreferredDate(event.currentTarget.value)}>
          <option value="">Any date everyone can make</option>
          {data?.dateOptions?.map((date) => <option key={date} value={date}>
            {labelDate(date)}
          </option>)}
        </select>
      </label>}
      {canDraft && data && <div className="cv-calendar-actions" aria-busy={pending}>
        {(!plan || hostChanged || !data.canRevise || multiDate) && <button className="cv-btn-primary"
          disabled={pending || !hostValid} onClick={() => void changePlan("draft")}>
          {plan || data.needsUpdate || data.blocker ? "Update recommendation" : "Find an outing"}
        </button>}
        <button className="cv-btn-secondary" disabled={pending || !hostValid} onClick={() => void checkTimes()}>
          {suggested ? "Refresh group times" : "Find group times"}
        </button>
      </div>}
      {suggested && <div className="cv-time-results" aria-live="polite">
        <h3>{suggested.times.length ? "Times that fit the group" : "No outing time fits the group"}</h3>
        {suggested.times.length ? <>
          <p>Each option fits the submitted availability and venue hours, using estimated travel times.</p>
          <ul>{suggested.times.map((slot) => <li key={slot.date + slot.meetingTime}>
            <div><strong>{labelDate(slot.date)}</strong><br />{slot.meetingTime}–{slot.finish} SGT · {suggested.total} of {suggested.total} available</div>
            <button className="cv-btn-secondary" disabled={pending} onClick={() => void changePlan("draft", undefined, slot)}>
              Use {slot.meetingTime}
            </button>
          </li>)}</ul>
        </> : suggested.closest.length ? <>
          <p>These one-hour windows have the most people free. Travel and venues still need to fit.</p>
          <ul>{suggested.closest.map((slot) => <li key={slot.date}>
            <div><strong>{labelDate(slot.date)}</strong><br />{slot.meetingTime}–{slot.finish} SGT</div>
            <span>{slot.available} of {suggested.total} available</span>
          </li>)}</ul>
        </> : <p>Ask your group to check their replies or try another date.</p>}
      </div>}
      {hostReply && multiDate && !hostReply.availableDates && !data?.result &&
        <p role="status">Select your dates in Your preferences before looking for an outing.</p>}
      {hostReply && !validReply(hostReply) && !data?.result && <p role="status">{finishTimeNeedsDay(hostReply)
        ? "Confirm whether your finish time is the next day." : "Enter both availability times."}</p>}
      {hostChanged && !data?.result && <p role="status">Update the recommendation to include your edited reply.</p>}
      {blocked && data && blocked.version === data.version && (
        <aside className="cv-slim-result" role="status">
          <p>{blocked.reason} {blocked.suggestion}</p>
        </aside>
      )}
      {plan && voting && <GroupVote choices={[{ label: "Best overall", plan }, ...data.alternatives ?? []]}
        voting={voting} isHost={Boolean(hostReply)} disabled={pending || hostChanged}
        onVote={(choice) => void submitVote(choice, false)} onPublish={(choice) => void submitVote(choice, true)} />}
      {plan && data && !voting && <>
        {data.voteDecision && <p role="status"><strong>Selected by the group</strong> · {data.voteDecision.votes} of {data.voteDecision.total} votes
          {data.voteDecision.tied && " · Host broke the tie"}</p>}
        <dl className="cv-itinerary-summary">
          {plan.venue && <div><dt><MapPin size={17} aria-hidden="true" /> Meet at</dt><dd>{plan.venue}</dd></div>}
          <div><dt><Clock3 size={17} aria-hidden="true" /> Time (SGT)</dt><dd>{plan.meetingTime}–{plan.finish}</dd></div>
          <div><dt><Wallet size={17} aria-hidden="true" /> Estimate per person</dt><dd>{dollars(plan.total)}</dd></div>
        </dl>
        <ItineraryStops itinerary={plan} restaurant={!confirmed && !data.result && plan.dinner.googlePlaceId && data.placesConnected &&
          <SelectedGoogleRestaurant key={data.version} link={link} version={data.version} />} />
        <p className="cv-muted">The estimate includes {dollars(plan.transport)} for transport. Finish around {plan.finish}.</p>
        <details className="cv-fit-details">
          <summary>Why this plan fits your group</summary>
          <p>{plan.reason}</p>
          {plan.comparison && <div className="cv-outing-fit">
            <p><strong>{tripRange(plan.comparison)}</strong> estimated public transport journey to the meetup</p>
            <p>{plan.comparison.checkedMeetupPoints
              ? <>OneMap checked everyone’s trip for {plan.comparison.checkedMeetupPoints} {plan.comparison.checkedMeetupPoints === 1 ? "meeting point" : "meeting points"}.
                {plan.comparison.checkedMeetupPoints > 1 && " Among plans with equal preference coverage, we favoured a shorter longest trip."}</>
              : "Based on MRT network estimates."}</p>
            {plan.comparison.guestsWithPreferences > 0 && <p><strong>{plan.comparison.matchedGuests} of {plan.comparison.guestsWithPreferences}</strong>
              {" "}people who chose preferences have at least one match</p>}
          </div>}
          {Boolean(plan.matchedSenses?.length) && <p>Shared sensory interests matched · {
            plan.matchedSenses?.map((sense) => outingOptions.interests[sense]).join(", ")
          }</p>}
        </details>
        {!data.result && origin && data.myTrip && <OutingTripCheck
          key={`${data.version}:${origin}`} date={data.date} start={origin} trip={data.myTrip} />}
        {plan.rainNote && <p>{plan.rainNote}</p>}
        <WeatherReport weather={weather} loading={weatherLoading} />
        {rain && <details className={`cv-weather-alternative${wetForecast ? " cv-weather-alternative-wet" : ""}`} open={wetForecast || undefined}>
          <summary>{wetForecast ? "Wet weather forecast" : "Rain alternative"} · {rain.venue}</summary>
          <p>{wetForecast ? "Rain or thunderstorms are forecast. Here’s a sheltered option that fits the group’s limits."
            : "A sheltered option within the group’s submitted budgets, availability and requirements."}</p>
          <p><strong>{rain.venue}</strong> · {rain.meetingTime} SGT</p>
          <details>
            <summary>See the sheltered itinerary</summary>
            <ItineraryStops itinerary={rain} />
          </details>
          <p><strong>{dollars(rain.total)} estimated per person</strong> · Finish around {rain.finish}</p>
          <p><a href={"https://www.google.com/maps/search/?" + new URLSearchParams({ api: "1", query: `${rain.venue}, Singapore` })}
            target="_blank" rel="noreferrer">Directions to the sheltered meetup</a></p>
          {data.result ? <small>The confirmed meeting point is shown above. Agree with the group before using the rain alternative.</small>
            : <button className="cv-btn-secondary" disabled={pending || hostChanged || !data.canRevise}
                onClick={() => void changePlan("rain")}>Use this rain plan for a new vote</button>}
        </details>}
        {!plan.sheltered && plan.rainAlternative === null && <p>No fully sheltered option fits the current group limits.</p>}
        <p className="cv-muted">Travel, walking and prices are estimates. Check current hours, access and availability with the venues. Booking is separate.</p>
        {plan.revision && <aside className="cv-slim-result">
          {plan.revision.beforeStart ? <>
            <strong>Both stops kept</strong>
            <p>The activity moved from {plan.revision.beforeStart} to {plan.activity.start}. The outing now finishes around {plan.finish} instead of {plan.revision.beforeFinish}.</p>
          </> : <>
            <strong>Activity and start time kept</strong>
            <p>Dinner changed from {plan.revision.beforeDinner} at {plan.revision.beforeTime} to {plan.dinner.name} at {plan.dinner.start}.</p>
            <p>Estimated total changed from {dollars(plan.revision.beforeTotal)} to {dollars(plan.total)} per person.</p>
          </>}
        </aside>}
        {!data.result && Boolean(data.alternatives?.length) && <details className="cv-outing-alternatives">
          <summary>Compare other options</summary>
          <div className="cv-outing-options-grid">
            {data.alternatives?.map(({ label, plan: alternative }, index) => <section key={label}>
              <h3>{label}</h3>
              <p><strong>{alternative.activity.name}</strong> followed by {alternative.dinner.name}</p>
              <p>{alternative.venue} · {alternative.meetingTime} SGT</p>
              <p><strong>{dollars(alternative.total)}</strong> estimated per person
                {alternative.comparison && ` · ${tripRange(alternative.comparison)} ${alternative.comparison.checkedMeetupPoints ? "OneMap travel estimate" : "estimated travel"}`}</p>
              {hostReply && <button type="button" className="cv-btn-secondary" disabled={pending || hostChanged}
                onClick={() => void changePlan("choice", index)}>Review this option</button>}
            </section>)}
          </div>
          <small>Switching plans starts a new approval round.</small>
        </details>}
        {data.canRevise && !data.result && !plan.dinner.googlePlaceId && (
          <form className="cv-shared-form cv-outing-revision" onSubmit={(event) => { event.preventDefault(); void changePlan("revision"); }}>
            <label className="cv-shared-field">Request a change
              <textarea rows={2} maxLength={200} required value={request}
                placeholder="Make dinner cheaper, but keep the activity."
                onChange={(event) => setRequest(event.target.value)} disabled={pending || hostChanged} />
              <small>Try a cheaper meal or a later start. A successful revision starts a new approval round.</small>
            </label>
            <div className="cv-outing-revision-actions">
              <button type="button" className="cv-journey-text-button" disabled={pending || hostChanged}
                onClick={() => setRequest("Make dinner cheaper, but keep the activity.")}>Suggest a cheaper meal</button>
              <button type="button" className="cv-journey-text-button" disabled={pending || hostChanged}
                onClick={() => setRequest("Start 15 minutes later")}>Suggest starting 15 minutes later</button>
            </div>
            <button className="cv-btn-secondary" disabled={pending || hostChanged || !request.trim()}>Revise the plan</button>
          </form>
        )}
        <div className="cv-approvals">
          <h3>Approval for version {data.publishedVersion}</h3>
          <p role="status">{data.approvals.filter((person) => person.approved).length} of {data.approvals.length} approved</p>
          <ul className="cv-travel-arrivals cv-group-arrivals">{data.approvals.map((person, index) => (
            <li key={index}><strong>{person.label}</strong><span data-approved={person.approved}>{person.approved ? "Approved" : "Awaiting approval"}</span></li>
          ))}</ul>
          {!data.result && <button className="cv-btn-primary" disabled={pending || hostChanged || data.selfApproved} onClick={() => void approve()}>
            {data.selfApproved ? "You approved this version" : `Approve version ${data.publishedVersion}`}
          </button>}
          {data.result && <p role="status"><strong>Everyone approved.</strong> Your travel view is ready.</p>}
        </div>
        {!data.result && plan.venue && <SearchNearby area={plan.venue} />}
      </>}
      {data && !voting && !confirmed && !data.result && (plan || data.blocker) && <OutingPlaces key={data.version}
        link={link} version={data.version} connected={Boolean(data.placesConnected)} isHost={Boolean(hostReply)}
        disabled={pending || hostChanged} onChange={refreshReview} />}
      {(error || status.error) && <p className="cv-banner-error" role="alert">{error || status.error}</p>}
    </section>
  );
}
