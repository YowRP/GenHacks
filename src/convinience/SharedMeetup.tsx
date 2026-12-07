import { useCallback, useEffect, useState } from "react";
import { INITIAL_PARTICIPANTS, PREFERENCE_LABELS } from "./contract";
import type { ConfirmedMeetupView, ParticipantPrivateInput, ScenarioId } from "./contract";
import outingOptions from "./outingOptions.json";
import { openTravel } from "./TravelOverview";
import { TravelPanel } from "./TravelPanel";
import { OutingReview } from "./OutingReview";
import { QuickMeetupReview } from "./QuickMeetupReview";
import { BudgetField, meetupBudgets, outingBudgets } from "./BudgetField";
import { MrtDataCredit, StationField } from "./StationField";
import { ARRIVAL_BUFFER_MINUTES } from "./departure";
import {
  defaultStations, loadHost, meetupUrl, parseMeetupFragment, participant, sharedPost, stations, useMeetupStatus, validBudget, validReply,
} from "./meetupApi";
import type { MeetupLink, MeetupReply, MeetupResult } from "./meetupApi";

const guestTypes = { friends: "Friend", colleagues: "Colleague", groupmates: "Groupmate" } as const;
type GuestType = keyof typeof guestTypes;
const { availabilityStart, availabilityEnd } = INITIAL_PARTICIPANTS[0];
const initialReply: MeetupReply = {
  startingArea: defaultStations[0], availabilityStart, availabilityEnd, maxBudgetCents: 3000, preference: "",
};
const initialOutingReply: MeetupReply = { ...initialReply, maxBudgetCents: 5500, availabilityEnd: "21:15" };
type Planner = {
  DEMO_VENUES: ReadonlyArray<{ id: string; name: string }>;
  computeConfirmedMeetup: (input: object) => ConfirmedMeetupView;
};

async function loadPlanner() {
  return await import("../demo/engine.js") as unknown as Planner;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Try again.";
}

export function MeetupHeader({ sample = false, guest = false }: { sample?: boolean; guest?: boolean }) {
  return (
    <header className="cv-header">
      <h1 className="cv-brand">Count Me In</h1>
      {!guest && <a className="cv-header-link" href={sample ? "#" : "#sample"}>
        {sample ? "Plan a linked meetup" : "Try the sample planner"}
      </a>}
    </header>
  );
}

export function SharedMeetup({ fragment }: { fragment: string }) {
  const link = parseMeetupFragment(fragment);
  const isGuest = /^#guest(?:\/|$)/i.test(fragment);
  const isInvite = /^#(?:guest|host)(?:\/|$)/i.test(fragment);
  useEffect(() => {
    if (!link && location.pathname === "/travel") history.replaceState(null, "", "/" + location.search + location.hash);
  }, [link]);
  return (
    <div className={isInvite ? "cv-shell cv-slim" : "cv-shell cv-setup-shell"}>
      <MeetupHeader guest={isGuest} />
      <main className="cv-grid">
        {link ? (isGuest ? <GuestMeetup link={link} /> : <HostMeetup link={link} />)
          : isInvite
            ? <section className="cv-card"><h2>Invalid meetup link</h2><p>Open the full link you received.</p></section>
            : <CreateMeetup />}
      </main>
      {link && <MrtDataCredit />}
    </div>
  );
}

function CreateMeetup() {
  const [brief, setBrief] = useState("");
  const [group, setGroup] = useState<GuestType>("friends");
  const [count, setCount] = useState(4);
  const [outing, setOuting] = useState(true);
  const [today] = useState(() => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Singapore" }).format(new Date()));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function create(form: HTMLFormElement) {
    const date = new FormData(form).get("outing-date");
    if (!brief.trim() || (outing && !date)) return;
    setPending(true);
    setError("");
    try {
      const guestLabel = outing ? "Friend" : guestTypes[group];
      const labels = Array.from({ length: count }, (_, index) => `${guestLabel} ${index + 1}`);
      const { id, host } = await sharedPost("create", { brief, labels, ...(outing ? { outingDate: date } : {}) });
      window.location.replace(meetupUrl("host", { id, token: host }));
    } catch (problem) {
      setError(errorMessage(problem));
      setPending(false);
    }
  }

  return (
    <div className="cv-outing-setup">
      <section className="cv-outing-intro" aria-labelledby="cv-create-heading">
        <h2 id="cv-create-heading">Plan a group outing</h2>
        <p>Find a plan everyone can say yes to.</p>
      </section>
      <form className="cv-shared-form cv-create-outing" aria-labelledby="cv-create-heading"
        onSubmit={(event) => { event.preventDefault(); void create(event.currentTarget); }}>
        <fieldset className="cv-plan-choices" disabled={pending}>
          <legend>What are you planning?</legend>
          <label className="cv-plan-choice">
            <input type="radio" name="plan-type" checked={outing} onChange={() => setOuting(true)} />
            <span><strong>Activity and meal</strong><small>One activity, one meal and group approval.</small></span>
          </label>
          <label className="cv-plan-choice">
            <input type="radio" name="plan-type" checked={!outing} onChange={() => setOuting(false)} />
            <span><strong>Quick meetup</strong><small>One place and time for the group.</small></span>
          </label>
        </fieldset>
        <div className="cv-create-details">
          <label className="cv-shared-field" hidden={!outing}>Outing date
            <input name="outing-date" type="date" required defaultValue={today} disabled={pending || !outing} />
          </label>
          {!outing && <label className="cv-shared-field">Who’s coming?
            <select value={group} disabled={pending} onChange={(event) => setGroup(event.target.value as GuestType)}>
              <option value="friends">Friends</option>
              <option value="colleagues">Colleagues</option>
              <option value="groupmates">Groupmates</option>
            </select>
          </label>}
          <label className="cv-shared-field">{outing ? "Friends to invite" : "Guests to invite"}
            <select value={count} disabled={pending} onChange={(event) => setCount(Number(event.target.value))}>
              {[1, 2, 3, 4, 5].map((number) => <option key={number} value={number}>{number}</option>)}
            </select>
            <small>{count + 1} people including you</small>
          </label>
        </div>
        <label className="cv-shared-field">Invitation note
          <textarea rows={2} required maxLength={500} placeholder="Anyone up for art and dinner?"
            disabled={pending} value={brief} onChange={(event) => setBrief(event.target.value)} />
          <small>Your friends will see this on their invitation.</small>
        </label>
        {error && <p className="cv-banner-error" role="alert">{error}</p>}
        <div className="cv-create-footer">
          <small>{outing ? "Each friend gets their own link to reply privately."
            : "Each guest gets their own link to reply to the host."}</small>
          <button className="cv-btn-primary cv-create-invites" disabled={pending || !brief.trim()}>
            {pending ? "Creating links…" : "Create invite links"}
          </button>
        </div>
      </form>
    </div>
  );
}

function ReplyFields({ value, disabled, onChange, legend, outing = false }: {
  value: MeetupReply;
  disabled: boolean;
  onChange: (reply: MeetupReply) => void;
  legend: string;
  outing?: boolean;
}) {
  return (
    <div className="cv-group-inputs">
      <fieldset disabled={disabled}>
        <legend>{legend}</legend>
        <div className="cv-reply-fields">
          <StationField value={value.startingArea} onChange={(startingArea) => onChange({ ...value, startingArea })} />
          <label>Can leave from (SGT)
            <input type="time" required value={value.availabilityStart}
              onChange={(event) => onChange({ ...value, availabilityStart: event.target.value })} />
          </label>
          <label>Need to finish by (SGT)
            <input type="time" required value={value.availabilityEnd}
              onChange={(event) => onChange({ ...value, availabilityEnd: event.target.value })} />
          </label>
          <label>Place preference
            <select value={value.preference}
              onChange={(event) => onChange({ ...value, preference: event.target.value as MeetupReply["preference"] })}>
              <option value="">No preference</option>
              {Object.entries(PREFERENCE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <BudgetField label="My budget cap" value={value.maxBudgetCents} presets={outing ? outingBudgets : meetupBudgets}
            onChange={(maxBudgetCents) => onChange({ ...value, maxBudgetCents })} />
          {outing && <label>Mood
            <select value={value.mood ?? ""}
              onChange={(event) => onChange({ ...value, mood: event.target.value as MeetupReply["mood"] })}>
              <option value="">No preference</option>
              {Object.entries(outingOptions.moods).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>}
        </div>
        {outing && <>
          <OutingChoices title="Interests (optional)" options={outingOptions.interests} selected={value.interests ?? []}
            onChange={(interests) => onChange({ ...value, interests })} />
          <OutingChoices title="Essential venue and meal requirements" options={outingOptions.requirements} selected={value.requirements ?? []}
            onChange={(requirements) => onChange({ ...value, requirements })} />
        </>}
      </fieldset>
    </div>
  );
}

function OutingChoices<Key extends string>({ title, options, selected, onChange }: {
  title: string;
  options: Record<Key, string>;
  selected: Key[];
  onChange: (values: Key[]) => void;
}) {
  return <fieldset className="cv-outing-options">
    <legend>{title}</legend>
    {(Object.keys(options) as Key[]).map((key) => (
      <label key={key}>
        <input type="checkbox" checked={selected.includes(key)} onChange={(event) => onChange(event.currentTarget.checked
          ? [...selected, key] : selected.filter((item) => item !== key))} />
        {options[key]}
      </label>
    ))}
  </fieldset>;
}

function InviteLink({ label, link }: { label: string; link: string }) {
  const [status, setStatus] = useState("");
  return (
    <div className="cv-invite">
      <input aria-label={`${label} link`} readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
      <button className="cv-btn-secondary" type="button" onClick={async () => {
        try {
          await navigator.clipboard.writeText(link);
          setStatus("Copied.");
        } catch {
          setStatus("Select the link and copy it manually.");
        }
      }}>Copy <span className="cv-visually-hidden">{label} </span>link</button>
      {typeof navigator.share === "function" && <button className="cv-btn-secondary" type="button" onClick={async () => {
        try {
          await navigator.share({ title: "Count Me In invitation", text: "Want to come along? Add your availability and preferences.", url: link });
        } catch (error) {
          if (!(error instanceof DOMException && error.name === "AbortError")) setStatus("Share is unavailable. Copy the link instead.");
        }
      }}>Share link</button>}
      <span role="status">{status}</span>
    </div>
  );
}

function readHostReply(storageKey: string): MeetupReply | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "null") as MeetupReply | null;
    if (saved && stations.includes(saved.startingArea) && validReply(saved) &&
      validBudget(saved.maxBudgetCents) &&
      (saved.preference === "" || Object.hasOwn(PREFERENCE_LABELS, saved.preference))) return saved;
  } catch {
    // The host can enter their details again if browser storage is unavailable.
  }
  return undefined;
}

function quickReplySignature({ startingArea, availabilityStart, availabilityEnd, preference, maxBudgetCents }: MeetupReply) {
  return JSON.stringify([startingArea, availabilityStart, availabilityEnd, preference, maxBudgetCents]);
}

function HostMeetup({ link }: { link: MeetupLink }) {
  const { id, token } = link;
  const storageKey = `convinience.host-inputs.${id}`;
  const [savedMine, setMine] = useState(() => readHostReply(storageKey));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback((signal: AbortSignal) => loadHost({ id, token }, signal), [id, token]);
  const status = useMeetupStatus(load, pending);
  const guests = status.data?.guests ?? [];
  const replyCount = guests.filter((guest) => guest.replyReceived).length;
  const ready = Boolean(guests.length && replyCount === guests.length);
  const result = status.data?.result;
  const outing = Boolean(status.data?.outing);
  const planned = status.data?.plannedHostReply;
  const mine = (result && planned) || savedMine || planned || (outing ? initialOutingReply : initialReply);
  const budgetValid = validBudget(mine.maxBudgetCents);
  const review = status.data?.quickReview;
  const hostEdits = Boolean(review && planned && quickReplySignature(mine) !== quickReplySignature(planned));
  const myParticipant = participant("host", "You", mine);

  function saveMine(next: MeetupReply) {
    setMine(next);
    if (!validReply(next) || !validBudget(next.maxBudgetCents)) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // A host can still recommend a meetup with browser storage disabled.
    }
  }

  async function recommend() {
    if (!ready || result || !validReply(mine) || !budgetValid) return;
    setPending(true);
    setError("");
    try {
      await sharedPost("quick-review", { ...link, reply: mine });
      status.refresh();
    } catch {
      setError("Couldn’t calculate a recommendation. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function confirm() {
    if (!ready || result || !review?.proposal || hostEdits) return;
    setPending(true);
    setError("");
    try {
      await sharedPost("confirm", { ...link, reviewVersion: review.version });
      status.refresh();
    } catch (problem) {
      setError(errorMessage(problem));
      status.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {result && <SharedTravel result={result} people={[myParticipant]}
        link={link} refresh={status.refresh} />}
      <section className="cv-card">
        <div className="cv-card-head"><h2>Host your meetup</h2></div>
        {status.data ? <>
          <p className="cv-shared-brief">{status.data.brief}</p>
          {!result && <p>Send a different link to each guest. Bookmark this host page to come back to their replies.</p>}
          <p role="status">{replyCount} of {guests.length} guests replied</p>
          {!result && <ul className="cv-travel-arrivals">
            {guests.map((guest) => <li key={guest.slot}>
              <strong>{guest.label}</strong> · {guest.replyReceived ? "Replied" : "Waiting for reply"}
              <InviteLink label={guest.label} link={meetupUrl("guest", { id, token: guest.token })} />
            </li>)}
          </ul>}
        </> : !status.error && <p role="status">Loading meetup…</p>}
        {(!result || status.error) && <button className="cv-btn-secondary" disabled={pending}
          onClick={status.refresh}>Refresh replies</button>}
        {status.error && <p className="cv-banner-error" role="alert">{status.error}</p>}
      </section>
      {outing && !result && <section className="cv-card">
        <ReplyFields legend="Your outing availability and preferences" value={mine} disabled={pending} onChange={saveMine} outing />
        <p>Your budget stays private. You can choose to share your starting station after approval.</p>
      </section>}
      {outing && <OutingReview link={link} hostReply={mine} />}
      {status.data && !outing && !result && (
        <section className="cv-card">
          <div className="cv-card-head"><h2>Pick a place and time</h2></div>
          <div className="cv-shared-form">
            <ReplyFields legend="Your availability and preferences" value={mine} disabled={pending} onChange={saveMine} />
            {!validReply(mine) && <p role="status">Choose a start time before your finish time.</p>}
            {!ready && <p role="status">You can find a recommendation after every guest replies.</p>}
            <button className="cv-btn-primary" disabled={!ready || !validReply(mine) || !budgetValid || pending || Boolean(status.error)}
              onClick={() => void recommend()}>
              {review || status.data.reviewNeedsUpdate ? "Share updated recommendation" : "Find and share a recommendation"}
            </button>
            {hostEdits && <p role="status">Share an updated recommendation to include your edits.</p>}
            {error && <p className="cv-banner-error" role="alert">{error}</p>}
          </div>
        </section>
      )}
      {status.data && !outing && <QuickMeetupReview review={review}
        needsUpdate={status.data.reviewNeedsUpdate} confirmed={Boolean(result)}>
        {review?.proposal && !result && <button className="cv-btn-primary"
          disabled={pending || hostEdits || Boolean(status.error)} onClick={() => void confirm()}>
          {review.proposal.estimatedSpendCents === 0 ? "Confirm free meetup" : "Confirm meetup"}
        </button>}
      </QuickMeetupReview>}
      {result && <>
        <GroupArrivals result={result} isHost />
      </>}
    </>
  );
}

function GuestMeetup({ link }: { link: MeetupLink }) {
  const { id, token } = link;
  const [draft, setDraft] = useState<MeetupReply>();
  const [saved, setSaved] = useState<MeetupReply>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback((signal: AbortSignal) => sharedPost("guest", { id, token }, signal), [id, token]);
  const status = useMeetupStatus(load, pending);
  const { data } = status;
  const reply = draft ?? data?.reply ?? saved ?? (data?.outing ? initialOutingReply : initialReply);
  const confirmedReply = data?.reply ?? saved;
  const budgetValid = validBudget(reply.maxBudgetCents);

  async function submit() {
    if (!validReply(reply) || !budgetValid || !data || data.result) return;
    setPending(true);
    setError("");
    try {
      await sharedPost("reply", { ...link, ...reply });
      setSaved(reply);
      status.refresh();
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {data?.result && <SharedTravel result={data.result}
        people={confirmedReply ? [participant(`guest-${data.slot}`, "You", confirmedReply)] : []}
        link={link} refresh={status.refresh} />}
      {data && !data.outing && <QuickMeetupReview review={data.quickReview}
        needsUpdate={data.reviewNeedsUpdate} confirmed={Boolean(data.result)} />}
      <section className="cv-card">
        <div className="cv-card-head"><h2>Your meetup invitation</h2></div>
        {data ? <>
          <p><strong>{data.label}</strong>{data.meetingDate && <> · {data.meetingDate}</>}</p>
          <p className="cv-shared-brief">{data.brief}</p>
          {data.result ? <p role="status">{data.outing ? "The group approved this outing." : "Your host confirmed the meetup."}</p> : (
            <form className="cv-shared-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
              <p>{data.outing ? "Your reply stays private. After approval, friends see your estimated arrival, and you can choose to share your station and route."
                : "Your reply stays private. Everyone can review the proposed plan. Estimated arrivals appear after confirmation."}</p>
              <ReplyFields legend="Your availability and preferences" disabled={pending} value={reply} onChange={setDraft} outing={data.outing} />
              {!validReply(reply) && <p role="status">Choose a start time before your finish time.</p>}
              <button className="cv-btn-primary" disabled={pending || !validReply(reply) || !budgetValid}>
                {pending ? "Saving…" : confirmedReply ? "Update reply" : "Send reply"}
              </button>
              {confirmedReply && <p role="status">Reply saved.</p>}
            </form>
          )}
        </> : !status.error && <p role="status">Loading invitation…</p>}
        {!data?.result && <button className="cv-btn-secondary cv-shared-refresh" disabled={pending}
          onClick={status.refresh}>Refresh meetup</button>}
        {status.error && <p className="cv-banner-error" role="alert">{status.error}</p>}
        {error && !data?.result && <p className="cv-banner-error" role="alert">{error}</p>}
      </section>
      {data?.outing && <OutingReview link={link} />}
      {data?.result && <>
        <GroupArrivals result={data.result} />
      </>}
    </>
  );
}

function GroupArrivals({ result, isHost = false }: { result: MeetupResult; isHost?: boolean }) {
  if (!result.arrivals?.length) return null;
  return (
    <section className="cv-card" aria-labelledby="cv-group-arrivals-heading">
      <div className="cv-card-head"><h2 id="cv-group-arrivals-heading">Group arrivals</h2></div>
      <p>Meetup at <strong>{result.meetingTime} SGT</strong>. {result.etaBasis === "leave_by"
        ? "ETAs use recommended departure times. Your leave-by time is only shown to you unless you share your route."
        : "ETAs assume everyone leaves at their earliest available time."}
        {" "}Leave-by times use sample routes and aim for a {ARRIVAL_BUFFER_MINUTES}-minute buffer.</p>
      <ul className="cv-travel-arrivals cv-group-arrivals">
        {result.arrivals.map(({ label, eta, leaveBy, departureBuffer }, index) => (
          <li key={index}>
            <strong>{isHost && index === 0 ? "You (host)" : label}</strong>
            <span>
              {leaveBy && <><strong>Leave by {leaveBy} SGT</strong>{departureBuffer != null && departureBuffer < ARRIVAL_BUFFER_MINUTES && ` · ${departureBuffer} min buffer`}<br /></>}
              {eta ? `ETA ${eta} SGT · ${eta <= result.meetingTime ? "On time" : "Estimated late"}` : "ETA unavailable"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SharedTravel({ result, people, link, refresh }: {
  result: MeetupResult; people: ParticipantPrivateInput[];
  link: MeetupLink; refresh: () => void;
}) {
  useEffect(() => openTravel(true), []);
  const [travel, setTravel] = useState<ConfirmedMeetupView>();
  const [scenario, setScenario] = useState<{ id: ScenarioId; backup: boolean }>({ id: "normal_evening", backup: false });
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  const [sharing, setSharing] = useState<boolean>();
  const [shareError, setShareError] = useState("");
  const { venue, station, meetingTime, venueId } = result;
  const viewer = people[0];
  const viewerSlot = viewer?.id === "host" ? 0 : Number(viewer?.id.replace("guest-", "")) + 1;
  const privateDeparture = result.arrivals?.[viewerSlot]?.leaveBy;
  const sharedOrigins = result.sharedOrigins ?? [];
  const shared = sharedOrigins.find((person) => person.id === viewer?.id);
  const isShared = sharing ?? Boolean(shared);
  const mapPeople = [
    ...people.map((person) => ({ ...person, startingArea: shared?.startingArea ?? person.startingArea, leaveBy: shared?.leaveBy ?? privateDeparture })),
    ...sharedOrigins.filter((person) => person.id !== viewer?.id),
  ];
  const personal = JSON.stringify(people);
  const { id, backup } = scenario;

  useEffect(() => {
    if (sharing === Boolean(shared)) setSharing(undefined);
  }, [shared, sharing]);

  async function shareStation() {
    if (!viewer || sharing !== undefined) return;
    const next = !isShared;
    setSharing(next);
    setShareError("");
    try {
      await sharedPost("map-share", { ...link, share: next, startingArea: viewer.startingArea });
      refresh();
    } catch (problem) {
      setSharing(undefined);
      setShareError(errorMessage(problem));
    }
  }

  useEffect(() => {
    let active = true;
    setPending(true);
    loadPlanner().then(({ DEMO_VENUES, computeConfirmedMeetup }) => {
      if (!active) return;
      const destination = DEMO_VENUES.find((entry) => venueId ? entry.id === venueId : entry.name === venue);
      if (destination) {
        const calculated = computeConfirmedMeetup({
          venueId: destination.id, meetingTime, participants: JSON.parse(personal), scenarioId: id, useBackupRoute: backup,
        });
        setTravel({ ...calculated, venueName: venue });
      }
      setError("");
    }).catch(() => {
      if (active) setError("Couldn’t load the sample routes.");
    }).finally(() => {
      if (active) setPending(false);
    });
    return () => { active = false; };
  }, [venue, venueId, meetingTime, personal, id, backup]);

  if (travel?.venueName === venue && travel.meetingTime === meetingTime) return <>
    <TravelPanel travel={travel} participants={people} pending={pending}
      mapParticipants={mapPeople} meetingDate={result.meetingDate}
      updateTravel={async (next, useBackup = false) => setScenario({ id: next, backup: useBackup })}>
      {viewer && <div className="cv-map-sharing">
        <span role="status">{isShared ? `${shared?.startingArea ?? viewer.startingArea} is shared with the group.`
          : `${viewer.startingArea} is visible only to you on this map.`}</span>
        <button className="cv-btn-secondary" disabled={sharing !== undefined} onClick={() => void shareStation()}>
          {isShared ? "Stop sharing my station" : "Share my station with the group"}
        </button>
        {shareError && <p className="cv-banner-error" role="alert">{shareError}</p>}
      </div>}
    </TravelPanel>
    {error && <p className="cv-banner-error" role="alert">{error}</p>}
  </>;

  const params = new URLSearchParams({
    api: "1", destination: `${station}, Singapore`, travelmode: "transit",
  });
  const origin = people[0]?.startingArea;
  if (origin) params.set("origin", `${origin} MRT Station, Singapore`);
  return <section className="cv-card">
    <div className="cv-card-head"><h2>Get to your meetup</h2></div>
    <p><strong>{venue}</strong> · {meetingTime} SGT · {station}</p>
    <a href={`https://www.google.com/maps/dir/?${params}`} target="_blank" rel="noopener noreferrer">Open transit directions</a>
    {error && <p className="cv-banner-error" role="alert">{error}</p>}
  </section>;
}
