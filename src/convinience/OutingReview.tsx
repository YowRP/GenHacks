import { useCallback, useState } from "react";
import { sharedPost, useMeetupStatus, validBudget, validReply } from "./meetupApi";
import type { MeetupLink, MeetupReply, OutingItinerary } from "./meetupApi";
import outingOptions from "./outingOptions.json";
import { useTravelWeather } from "./useTravelWeather";

const money = new Intl.NumberFormat("en-SG", { style: "currency", currency: "SGD", currencyDisplay: "narrowSymbol" });
const dollars = (cents: number) => "S" + money.format(cents / 100);

function replySignature(reply: MeetupReply) {
  const { startingArea, availabilityStart, availabilityEnd, maxBudgetCents, preference, mood, interests, requirements } = reply;
  return JSON.stringify([startingArea, availabilityStart, availabilityEnd, maxBudgetCents, preference, mood ?? "",
    [...interests ?? []].sort(), [...requirements ?? []].sort()]);
}

function ItineraryStops({ itinerary }: { itinerary: OutingItinerary }) {
  return <ol className="cv-outing-stops">
    {[itinerary.activity, itinerary.dinner].map((stop, index) => (
      <li key={stop.id ?? index}>
        <strong>{stop.start} · {stop.name}</strong>
        <span>{stop.place} · {dollars(stop.cost)} estimate{stop.walk ? ` · ${stop.walk} min estimated walk` : ""}</span>
        {stop.note && <span>{stop.note}</span>}
        <div className="cv-outing-sources">
          <a href={stop.source} target="_blank" rel="noreferrer">Venue information</a>
          {stop.detailsSource && <a href={stop.detailsSource} target="_blank" rel="noreferrer">Venue details</a>}
          {stop.menuSource && <a href={stop.menuSource} target="_blank" rel="noreferrer">Menu</a>}
          {stop.accessSource && <a href={stop.accessSource} target="_blank" rel="noreferrer">Access listing</a>}
        </div>
      </li>
    ))}
  </ol>;
}

export function OutingReview({ link, hostReply }: { link: MeetupLink; hostReply?: MeetupReply }) {
  const { id, token } = link;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState<{ reason: string; suggestion: string; version: number }>();
  const [request, setRequest] = useState("");
  const load = useCallback((signal: AbortSignal) => sharedPost("outing", { id, token }, signal), [id, token]);
  const status = useMeetupStatus(load, pending);
  const data = status.data;
  const plan = data?.proposal;
  const rain = plan?.rainAlternative;
  const { weather, loading: weatherLoading } = useTravelWeather(plan?.meetingTime, data?.date);
  const wetForecast = Boolean(weather && /rain|shower|thunder/i.test(weather.text));
  const hostValid = Boolean(hostReply && validReply(hostReply) && validBudget(hostReply.maxBudgetCents));
  const hostChanged = Boolean(hostReply && data?.plannedHostReply &&
    replySignature(hostReply) !== replySignature(data.plannedHostReply));

  async function changePlan(kind: "draft" | "revision" | "rain") {
    if (!data || pending || (kind === "draft" && !hostValid)) return;
    setPending(true);
    setError("");
    setBlocked(undefined);
    try {
      const review = { ...link, version: data.version };
      const outcome = kind === "draft"
        ? await sharedPost("outing-propose", { ...review, mode: "original", reply: hostReply })
        : kind === "rain"
          ? await sharedPost("outing-use-rain-plan", review)
          : await sharedPost("outing-revise", { ...review, request });
      if (outcome.blocked) setBlocked({ ...outcome.blocked, version: data.version });
      else setRequest("");
      status.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t update the draft.");
    } finally {
      setPending(false);
    }
  }

  async function approve() {
    if (!data || !plan || hostChanged || pending) return;
    setPending(true);
    setError("");
    try {
      await sharedPost("outing-approve", { ...link, version: data.version });
      status.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t save your approval.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="cv-card cv-outing-review">
      <div className="cv-card-head"><h2>{data?.result ? "Approved outing" : "Outing review"}</h2></div>
      {data && <p>{data.date} · Singapore time{plan && ` · Version ${data.publishedVersion}`}</p>}
      {!data && !status.error && <p role="status">Loading the outing…</p>}
      {data && !plan && (
        <p>{!data.everyoneReplied ? "Waiting for everyone’s private replies." : "Everyone has replied. The host can draft the outing."}</p>
      )}
      {hostReply && data?.everyoneReplied && !data.result && (!plan || hostChanged || !data.canRevise) && (
        <button className="cv-btn-primary" disabled={pending || !hostValid} onClick={() => void changePlan("draft")}>
          {plan ? "Update recommendation" : "Find an outing"}
        </button>
      )}
      {hostReply && !validReply(hostReply) && !data?.result && <p role="status">Choose a start time before your finish time.</p>}
      {hostChanged && !data?.result && <p role="status">Update the recommendation to include your edited reply.</p>}
      {blocked && data && blocked.version === data.version && (
        <aside className="cv-slim-result" role="status">
          <p>{blocked.reason} {blocked.suggestion}</p>
        </aside>
      )}
      {plan && data && <>
        {plan.venue && <p><strong>Meet at {plan.venue}</strong> · {plan.meetingTime} SGT</p>}
        <ItineraryStops itinerary={plan} />
        <p><strong>{dollars(plan.total)} estimated per person</strong>, including {dollars(plan.transport)} for transport. Finish around {plan.finish}.</p>
        <p>{plan.reason}</p>
        {Boolean(plan.matchedSenses?.length) && <p>Shared sensory interests matched · {
          plan.matchedSenses?.map((sense) => outingOptions.interests[sense]).join(", ")
        }</p>}
        {plan.rainNote && <p>{plan.rainNote}</p>}
        <p className="cv-muted" role="status">{weather ? `NEA at meetup time · ${weather.text} · until ${weather.validUntil} SGT`
          : weatherLoading ? "Checking the NEA forecast…" : "NEA forecast unavailable for this date and time."}</p>
        {rain && <section className={`cv-weather-alternative${wetForecast ? " cv-weather-alternative-wet" : ""}`} aria-labelledby="cv-rain-heading">
          <h3 id="cv-rain-heading">{wetForecast ? "Wet weather forecast" : "Rain alternative"}</h3>
          <p>{wetForecast ? "Rain or thunderstorms are forecast. Here’s a sheltered option that fits the group’s limits."
            : "A sheltered option within the group’s submitted budgets, availability and requirements."}</p>
          <p><strong>{rain.venue}</strong> · {rain.meetingTime} SGT</p>
          <details>
            <summary>See the sheltered itinerary</summary>
            <ItineraryStops itinerary={rain} />
          </details>
          <p><strong>{dollars(rain.total)} estimated per person</strong> · Finish around {rain.finish}</p>
          <p><a href="https://www.capitaland.com/sg/malls/plazasingapura/en/concierge.html"
            target="_blank" rel="noreferrer">Directions to the sheltered MRT link</a></p>
          {data.result ? <small>The confirmed meeting point is shown above. Agree with the group before using the rain alternative.</small>
            : <button className="cv-btn-secondary" disabled={pending || hostChanged || !data.canRevise}
                onClick={() => void changePlan("rain")}>Use this rain plan for a new vote</button>}
        </section>}
        {!plan.sheltered && plan.rainAlternative === null && <p>No fully sheltered option fits the current group limits.</p>}
        <p className="cv-muted">Travel, walking and prices are estimates. Check current hours, access and availability with the venues. Booking is separate.</p>
        {plan.revision && <aside className="cv-slim-result">
          <strong>Activity and start time kept</strong>
          <p>Dinner changed from {plan.revision.beforeDinner} at {plan.revision.beforeTime} to {plan.dinner.name} at {plan.dinner.start}.</p>
          <p>Estimated total changed from {dollars(plan.revision.beforeTotal)} to {dollars(plan.total)} per person.</p>
        </aside>}
        {data.canRevise && !data.result && (
          <form className="cv-shared-form cv-outing-revision" onSubmit={(event) => { event.preventDefault(); void changePlan("revision"); }}>
            <label className="cv-shared-field">Request a change
              <textarea rows={2} maxLength={200} required value={request}
                placeholder="Make dinner cheaper, but keep the activity."
                onChange={(event) => setRequest(event.target.value)} disabled={pending || hostChanged} />
              <small>Try a cheaper meal while keeping the activity and start time. A successful revision starts a new approval round.</small>
            </label>
            <button className="cv-btn-secondary" disabled={pending || hostChanged || !request.trim()}>Revise the plan</button>
          </form>
        )}
        <h3>Approval for version {data.publishedVersion}</h3>
        <p role="status">{data.approvals.filter((person) => person.approved).length} of {data.approvals.length} approved</p>
        <ul className="cv-travel-arrivals cv-group-arrivals">{data.approvals.map((person) => (
          <li key={person.label}><strong>{person.label}</strong><span>{person.approved ? "Approved" : "Awaiting approval"}</span></li>
        ))}</ul>
        {!data.result && <button className="cv-btn-primary" disabled={pending || hostChanged || data.selfApproved} onClick={() => void approve()}>
          {data.selfApproved ? "You approved this version" : `Approve version ${data.publishedVersion}`}
        </button>}
        {data.result && <p role="status"><strong>Everyone approved.</strong> Your travel view is ready.</p>}
      </>}
      {(error || status.error) && <p className="cv-banner-error" role="alert">{error || status.error}</p>}
    </section>
  );
}
