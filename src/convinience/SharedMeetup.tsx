import { useCallback, useEffect, useId, useRef, useState } from "react";
import { INITIAL_PARTICIPANTS, PREFERENCE_LABELS } from "./contract";
import type { ConfirmedMeetupView, ParticipantPrivateInput, ScenarioId } from "./contract";
import outingOptions from "./outingOptions.json";
import { jumpTo, openTravel } from "./TravelOverview";
import { TravelPanel } from "./TravelPanel";
import { AreaCrowding } from "./AreaCrowding";
import { OutingReview } from "./OutingReview";
import { QuickMeetupReview } from "./QuickMeetupReview";
import { ConfirmedQuickPlace } from "./QuickMeetupPlaces";
import { PlanActions } from "./PlanActions";
import { BudgetField, meetupBudgets, outingBudgets } from "./BudgetField";
import { MrtDataCredit, StationField } from "./StationField";
import { ARRIVAL_BUFFER_MINUTES } from "./departure";
import {
  defaultStations, finishTimeNeedsDay, loadHost, meetupUrl, parseMeetupFragment, participant, sharedPost, stations,
  useMeetupStatus, validBudget, validReply,
} from "./meetupApi";
import type { DatePollStatus, GuestStatus, MeetupLink, MeetupReply, MeetupResult } from "./meetupApi";

const guestTypes = { friends: "Friend", colleagues: "Colleague", groupmates: "Groupmate" } as const;
type GuestType = keyof typeof guestTypes;
const { availabilityStart, availabilityEnd } = INITIAL_PARTICIPANTS[0];
const initialReply: MeetupReply = {
  startingArea: defaultStations[0], availabilityStart, availabilityEnd, maxBudgetCents: 3000, preference: "",
};
const initialOutingReply: MeetupReply = { ...initialReply, maxBudgetCents: 5500, availabilityEnd: "21:15" };
const meetupDateLabel = new Intl.DateTimeFormat("en-SG", { dateStyle: "full", timeZone: "Asia/Singapore" });
const deadlineLabel = new Intl.DateTimeFormat("en-SG", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Singapore" });
const dateLabel = (date: string) => meetupDateLabel.format(new Date(date + "T00:00:00+08:00"));
const deadlineValue = (deadline: number) => new Date(deadline + 8 * 60 * 60 * 1000).toISOString().slice(0, 16);
const needsDateReply = (dates: string[] | undefined, reply: MeetupReply) => Boolean(dates && dates.length > 1 && !reply.availableDates);

function deadlineError(deadline: string, firstDate: string) {
  return deadline && (Date.parse(deadline + ":00+08:00") <= Date.now() || deadline.slice(0, 10) > firstDate)
    ? "Choose a future deadline on or before the first outing date." : "";
}
type Planner = {
  JOURNEY_VENUES: ReadonlyArray<{ id: string; name: string }>;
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
        {link ? (isGuest ? <GuestMeetup key={link.token} link={link} /> : <HostMeetup link={link} />)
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
  const [guestNames, setGuestNames] = useState<Record<number, string>>({});
  const [outing, setOuting] = useState(true);
  const [today] = useState(() => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Singapore" }).format(new Date()));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function create(form: HTMLFormElement) {
    const formData = new FormData(form);
    const dates = formData.getAll("outing-date").filter((value): value is string => typeof value === "string" && Boolean(value)).sort();
    const deadline = String(formData.get("reply-deadline") ?? "");
    if (!brief.trim() || (outing && !dates.length)) return;
    if (new Set(dates).size !== dates.length) {
      setError("Choose a different date for each option.");
      return;
    }
    const invalidDeadline = outing && deadlineError(deadline, dates[0]);
    if (invalidDeadline) {
      setError(invalidDeadline);
      return;
    }
    setPending(true);
    setError("");
    try {
      const guestLabel = outing ? "Friend" : guestTypes[group];
      const labels = Array.from({ length: count }, (_, index) => guestNames[index]?.trim() || `${guestLabel} ${index + 1}`);
      const { id, host } = await sharedPost("create", { brief, labels, ...(outing ? { outingDates: dates, replyDeadline: deadline } : {}) });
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
        <p>Invite your group, collect private replies and find a plan that fits.</p>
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
        {outing && <details className="cv-guest-names">
          <summary>Add date options or a reply deadline</summary>
          <div className="cv-create-details">
            <label className="cv-shared-field">Second date
              <input name="outing-date" type="date" disabled={pending} />
            </label>
            <label className="cv-shared-field">Third date
              <input name="outing-date" type="date" disabled={pending} />
            </label>
            <label className="cv-shared-field">Reply deadline (SGT)
              <input name="reply-deadline" type="datetime-local" disabled={pending} />
            </label>
          </div>
          <small>Guests choose all the dates that work. Add a deadline if you want replies to close at a set time.</small>
        </details>}
        <label className="cv-shared-field">Invitation note
          <textarea rows={2} required maxLength={500} placeholder="Anyone up for art and dinner?"
            disabled={pending} value={brief} onChange={(event) => setBrief(event.target.value)} />
          <small>Your guests will see this on their invitation.</small>
        </label>
        <details className="cv-guest-names">
          <summary>Name your guests <span>(optional)</span></summary>
          <div className="cv-create-details">
            {Array.from({ length: count }, (_, index) => {
              const label = `${outing ? "Friend" : guestTypes[group]} ${index + 1}`;
              return <label key={index} className="cv-shared-field">{label}
                <input type="text" maxLength={60} disabled={pending} value={guestNames[index] ?? ""} onChange={(event) => {
                  const value = event.currentTarget.value;
                  setGuestNames((previous) => ({ ...previous, [index]: value }));
                }} />
              </label>;
            })}
          </div>
        </details>
        {error && <p className="cv-banner-error" role="alert">{error}</p>}
        <div className="cv-create-footer">
          <small>Each guest gets their own link to reply privately.</small>
          <button className="cv-btn-primary cv-create-invites" disabled={pending || !brief.trim()}>
            {pending ? "Creating links…" : "Create invite links"}
          </button>
        </div>
      </form>
    </div>
  );
}

function ReplyFields({ value, disabled, onChange, legend, outing = false, dates, dateSectionId }: {
  value: MeetupReply;
  disabled: boolean;
  onChange: (reply: MeetupReply) => void;
  legend: string;
  outing?: boolean;
  dates?: string[];
  dateSectionId?: string;
}) {
  const askFinishDay = finishTimeNeedsDay(value);

  function updateTime(key: "availabilityStart" | "availabilityEnd", time: string) {
    const next = { ...value, [key]: time };
    onChange(finishTimeNeedsDay(next) ? next : { ...next, availabilityEndNextDay: undefined });
  }

  return (
    <div className="cv-group-inputs">
      <fieldset disabled={disabled}>
        <legend>{legend}</legend>
        {dates && dates.length > 1 && <fieldset className="cv-reply-dates" id={dateSectionId} tabIndex={dateSectionId ? -1 : undefined}>
          <legend>Which dates work for you?</legend>
          {dates.map((date) => <label key={date}>
            <input type="checkbox" checked={value.availableDates?.includes(date) ?? false} onChange={(event) => {
              const selected = value.availableDates ?? [];
              onChange({ ...value, availableDates: event.currentTarget.checked ? [...selected, date] : selected.filter((day) => day !== date) });
            }} />
            {dateLabel(date)}
          </label>)}
          <label>
            <input type="checkbox" checked={value.availableDates?.length === 0}
              onChange={(event) => onChange({ ...value, availableDates: event.currentTarget.checked ? [] : undefined })} />
            None of these dates work
          </label>
          <small>Use the time window below for all the dates you select.</small>
        </fieldset>}
        <div className="cv-reply-fields">
          <StationField value={value.startingArea} onChange={(startingArea) => onChange({ ...value, startingArea })} />
          <label>Can leave from (SGT)
            <input type="time" required value={value.availabilityStart}
              onChange={(event) => updateTime("availabilityStart", event.target.value)} />
          </label>
          <div>
            <label>Need to finish by (SGT)
              <input type="time" required value={value.availabilityEnd}
                onChange={(event) => updateTime("availabilityEnd", event.target.value)} />
            </label>
            {askFinishDay && <div className="cv-finish-day">
              <p>Is this the next day?</p>
              <label>
                <input type="checkbox" checked={Boolean(value.availabilityEndNextDay)}
                  onChange={(event) => onChange({ ...value, availabilityEndNextDay: event.currentTarget.checked || undefined })} />
                Yes, finish the next day
              </label>
            </div>}
          </div>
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
        {outing ? <>
          <OutingChoices title="Interests (optional)" options={outingOptions.interests} selected={value.interests ?? []}
            onChange={(interests) => onChange({ ...value, interests })} />
          <OutingChoices title="Your essential venue and meal requirements" options={outingOptions.requirements} selected={value.requirements ?? []}
            description="Select only what you personally need. The group’s plan will respect every selected requirement."
            onChange={(requirements) => onChange({ ...value, requirements })} />
        </> : <OutingChoices title="Dietary requirements (optional)" options={outingOptions.quickDietaryRequirements}
          description="Select what you personally need. The group sees the combined filters."
          selected={value.dietaryRequirements ?? []}
          onChange={(dietaryRequirements) => onChange({ ...value, dietaryRequirements })} />}
      </fieldset>
    </div>
  );
}

function OutingChoices<Key extends string>({ title, description, options, selected, onChange }: {
  title: string;
  description?: string;
  options: Record<Key, string>;
  selected: Key[];
  onChange: (values: Key[]) => void;
}) {
  return <fieldset className="cv-outing-options">
    <legend>{title}</legend>
    {description && <p className="cv-outing-choices-note">{description}</p>}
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
  const [showLink, setShowLink] = useState(false);
  const linkId = useId();
  const linkInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (showLink) linkInput.current?.focus();
  }, [showLink]);

  return (
    <div className="cv-invite">
      <div className="cv-invite-actions">
        <button className="cv-btn-secondary" type="button" aria-label={`Copy ${label} link`} onClick={async () => {
          try {
            await navigator.clipboard.writeText(link);
            setStatus("Invite link copied.");
          } catch {
            setShowLink(true);
            linkInput.current?.focus();
            setStatus("Select and copy the link below.");
          }
        }}>Copy invite</button>
        <a className="cv-invite-direct" href={link} target="_blank" rel="noopener noreferrer" aria-label={`Open ${label}’s guest view`}>
          Open guest view
        </a>
        {typeof navigator.share === "function" && <button className="cv-journey-text-button" type="button" onClick={async () => {
          try {
            await navigator.share({ title: "Count Me In invitation", text: "Want to come along? Add your availability and preferences.", url: link });
          } catch (error) {
            if (!(error instanceof DOMException && error.name === "AbortError")) setStatus("Share is unavailable. You can copy the invite link.");
          }
        }}>Share link</button>}
        <button className="cv-journey-text-button" type="button" aria-expanded={showLink} aria-controls={linkId}
          onClick={() => { setShowLink(!showLink); setStatus(""); }}>{showLink ? "Hide link" : "Show link"}</button>
      </div>
      <input id={linkId} ref={linkInput} aria-label={`${label} link`} readOnly value={link} hidden={!showLink}
        onFocus={(event) => event.currentTarget.select()} />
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

function quickReplySignature({ startingArea, availabilityStart, availabilityEnd, availabilityEndNextDay, preference, maxBudgetCents,
  dietaryRequirements = [] }: MeetupReply) {
  return JSON.stringify([startingArea, availabilityStart, availabilityEnd, Boolean(availabilityEndNextDay), preference, maxBudgetCents,
    [...dietaryRequirements].sort()]);
}

function ReplyDeadline({ deadline, closed }: { deadline?: number | null; closed?: boolean }) {
  return deadline != null ? <p className="cv-deadline-status">
    <strong>{closed ? "Replies closed" : "Replies close"}</strong>{" "}
    <time dateTime={new Date(deadline).toISOString()}>{deadlineLabel.format(deadline)} SGT</time>
  </p> : null;
}

function HostDeadline({ link, poll, refresh }: { link: MeetupLink; poll: DatePollStatus; refresh: () => void }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const first = poll.dateOptions?.[0];
  if (!first) return null;

  async function save(value: string | null) {
    if (!first) return;
    const validation = deadlineError(value ?? "", first);
    if (validation) {
      setMessage(validation);
      return;
    }
    setPending(true);
    setMessage("");
    try {
      await sharedPost("reply-deadline", { ...link, deadline: value });
      setMessage(value ? "Deadline saved." : "Replies are open.");
      refresh();
    } catch (problem) {
      setMessage(errorMessage(problem));
    } finally {
      setPending(false);
    }
  }

  return <div className="cv-host-deadline">
    <ReplyDeadline deadline={poll.replyDeadline} closed={poll.repliesClosed} />
    <details>
      <summary>{poll.replyDeadline ? "Change reply deadline" : "Set a reply deadline"}</summary>
      <form key={poll.replyDeadline ?? "open"} className="cv-host-deadline-form" onSubmit={(event) => {
        event.preventDefault();
        void save(String(new FormData(event.currentTarget).get("deadline") ?? ""));
      }}>
        <label className="cv-shared-field">Reply deadline (SGT)
          <input name="deadline" type="datetime-local" required disabled={pending}
            defaultValue={poll.replyDeadline ? deadlineValue(poll.replyDeadline) : ""} />
        </label>
        <button className="cv-btn-secondary" disabled={pending}>Save deadline</button>
        {poll.replyDeadline != null && <button type="button" className="cv-journey-text-button"
          disabled={pending} onClick={() => void save(null)}>Remove deadline</button>}
      </form>
    </details>
    {message && <p role="status">{message}</p>}
  </div>;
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
  const meetingDate = result?.meetingDate ?? status.data?.meetingDate;
  const outing = Boolean(status.data?.outing);
  const planned = status.data?.plannedHostReply;
  const mine = (result && planned) || savedMine || planned || (outing ? initialOutingReply : initialReply);
  const budgetValid = validBudget(mine.maxBudgetCents);
  const review = status.data?.quickReview;
  const showReviewVersion = useRef<number>(undefined);
  useEffect(() => {
    if (!review || review.version !== showReviewVersion.current) return;
    showReviewVersion.current = undefined;
    const section = document.getElementById("cv-host-review");
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: "start" });
  }, [review]);
  const hostEdits = Boolean(review && planned && quickReplySignature(mine) !== quickReplySignature(planned));
  const myParticipant = participant("host", "You", mine);
  const hasReview = outing ? Boolean(planned) : Boolean(review && !hostEdits && !status.data?.reviewNeedsUpdate);
  const nextStep = !ready
    ? { target: "cv-host-invites", label: "View guest invites", hint: "Send each guest their own link to collect replies." }
    : hasReview
      ? { target: "cv-host-review", label: "Open plan review", hint: outing ? "Choose and approve a plan with your group." : "Review the group’s recommendation and any blockers." }
      : { target: "cv-host-preferences", label: "Set your preferences", hint: "All guest replies are in. Check your details, then find a plan." };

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
      const next = await sharedPost("quick-review", { ...link, reply: mine });
      showReviewVersion.current = next.review.version;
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
      {status.data ? <section className="cv-host-overview" aria-labelledby="cv-host-heading">
        <div>
          <p className="cv-meetup-kind">{result ? "Confirmed" : outing ? "Activity and meal" : "Quick meetup"}
            {meetingDate && <> · <time dateTime={meetingDate}>
              {dateLabel(meetingDate)}
            </time></>}
          </p>
          <h2 id="cv-host-heading">Host your meetup</h2>
          <p className="cv-shared-brief">{status.data.brief}</p>
        </div>
        <div className="cv-host-next">
          <strong role="status">{replyCount} of {guests.length} guests replied</strong>
          <progress aria-label="Guest reply progress" value={replyCount} max={guests.length || 1} />
          {!result && <>
            <p>{nextStep.hint}</p>
            <a className="cv-btn-primary" href={`#${nextStep.target}`} onClick={jumpTo}>{nextStep.label}</a>
          </>}
        </div>
      </section> : <section className="cv-card">
        <div className="cv-card-head"><h2>Host your meetup</h2></div>
        {!status.error && <p role="status">Loading meetup…</p>}
        {status.error && <button className="cv-btn-secondary" onClick={status.refresh}>Refresh meetup</button>}
      </section>}
      {status.error && <p className="cv-banner-error" role="alert">{status.error}</p>}
      {status.data && !result && <section id="cv-host-invites" tabIndex={-1} className="cv-card cv-host-invitations">
        <div className="cv-card-head">
          <h2>Guest invitations</h2>
          <button className="cv-btn-secondary" disabled={pending} onClick={status.refresh}>Refresh replies</button>
        </div>
        <p>Bookmark this host page to come back to their replies.</p>
        {outing && <HostDeadline link={link} poll={status.data} refresh={status.refresh} />}
        {status.data.dateReplyCounts && <dl className="cv-date-reply-counts" aria-label="Availability by date">
          {status.data.dateReplyCounts.map(({ date, available }) => <div key={date}>
            <dt><time dateTime={date}>{dateLabel(date)}</time></dt>
            <dd>{available} of {replyCount} replies available</dd>
          </div>)}
        </dl>}
        <ul className="cv-guest-list">
          {guests.map((guest) => (
            <li key={guest.slot}>
              <div className="cv-guest-row-heading">
                <strong>{guest.label}</strong>
                <span className="cv-guest-reply-state" data-replied={guest.replyReceived}>{guest.replyReceived ? "Replied" : "Waiting for reply"}</span>
              </div>
              <InviteLink label={guest.label} link={meetupUrl("guest", { id, token: guest.token })} />
            </li>
          ))}
        </ul>
      </section>}
      {outing && !result && <section id="cv-host-preferences" tabIndex={-1} className="cv-card">
        <div className="cv-card-head"><h2>Your preferences</h2></div>
        <ReplyFields legend="Your outing availability and preferences" value={mine} disabled={pending}
          onChange={saveMine} outing dates={status.data?.dateOptions} />
        <p>Your budget stays private. You can choose to share your starting station after approval.</p>
      </section>}
      {outing && <OutingReview link={link} hostReply={mine} sectionId="cv-host-review" confirmed={Boolean(result)} />}
      {status.data && !outing && !result && (
        <section id="cv-host-preferences" tabIndex={-1} className="cv-card">
          <div className="cv-card-head"><h2>Pick a place and time</h2></div>
          <div className="cv-shared-form">
            <ReplyFields legend="Your availability and preferences" value={mine} disabled={pending} onChange={saveMine} />
            {!ready && <p role="status">You can find a recommendation after every guest replies.</p>}
            <button className="cv-btn-primary" disabled={!ready || !validReply(mine) || !budgetValid || pending || Boolean(status.error)}
              onClick={() => void recommend()}>
              {review || status.data.reviewNeedsUpdate ? "Update recommendations" : "Find meetup recommendations"}
            </button>
            {hostEdits && <p role="status">Share an updated recommendation to include your edits.</p>}
            {error && <p className="cv-banner-error" role="alert">{error}</p>}
          </div>
        </section>
      )}
      {status.data && !outing && !result?.googlePlaceId && <QuickMeetupReview sectionId="cv-host-review" review={review} link={link}
        needsUpdate={status.data.reviewNeedsUpdate} confirmed={Boolean(result)} placesConnected={status.data.quickPlacesConnected}
        isHost placesDisabled={!ready || pending || hostEdits || Boolean(status.error)} onPlaceConfirmed={status.refresh}>
        {review?.proposal && !result && <button className="cv-btn-primary"
          disabled={pending || hostEdits || Boolean(status.error)} onClick={() => void confirm()}>
          Confirm free meetup
        </button>}
      </QuickMeetupReview>}
      {result && <>
        <GroupArrivals result={result} isHost />
      </>}
    </>
  );
}

function guestNextStep(data: GuestStatus, replied: boolean) {
  if (data.result) return {
    title: data.outing ? "Your group approved the outing" : "Your host confirmed the meetup",
    action: "Open journey map", section: "cv-guest-journey",
  };
  if (data.repliesClosed && !replied) return {
    title: "The reply deadline passed", hint: "Your host can reopen replies if the group is still planning.",
  };
  if (!replied) return {
    title: "Your reply is needed", hint: "Add your availability, starting station and budget.",
    action: "Add my preferences", section: "cv-guest-reply",
  };
  if (data.outingReview?.needsUpdate || data.reviewNeedsUpdate) return {
    title: "Waiting for an updated plan", hint: "A reply changed. Your host can share a new recommendation.",
    action: "View plan status", section: "cv-guest-review",
  };
  if (data.outingReview?.blocked) return {
    title: "The group’s plan is blocked", hint: "See what’s preventing an outing and what the group can try next.",
    action: "See what’s blocking the plan", section: "cv-guest-review",
  };
  if (data.outingReview?.voting) return {
    title: "Group voting is open", hint: "Compare the plans and vote for your favourite.",
    action: "See the shortlist", section: "cv-guest-review",
  };
  if (data.outingReview?.selfApproved) return {
    title: "You approved this plan", hint: "The outing is confirmed once everyone approves.",
    action: "View outing plan", section: "cv-guest-review",
  };
  if (data.outingReview) return {
    title: "Outing ready for your review", hint: "Read the itinerary and approve it if it works for you.",
    action: "Review the outing", section: "cv-guest-review",
  };
  if (data.quickReview?.proposal) return {
    title: "Meeting point proposed", hint: "Check the place and time before the host confirms.",
    action: "Review the meetup", section: "cv-guest-review",
  };
  if (data.quickReview) return {
    title: "The plan needs an update", hint: "Check what’s blocking the plan and edit your reply if you can.",
    action: "See what’s blocking the plan", section: "cv-guest-review",
  };
  return { title: "Reply sent", hint: "Your host will share the plan here when it’s ready." };
}

function GuestMeetup({ link }: { link: MeetupLink }) {
  const { id, token } = link;
  const [draft, setDraft] = useState<MeetupReply>();
  const [saved, setSaved] = useState<MeetupReply>();
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const guestStatus = useRef<HTMLElement>(null);
  const replyHeading = useRef<HTMLHeadingElement>(null);
  const load = useCallback((signal: AbortSignal) => sharedPost("guest", { id, token }, signal), [id, token]);
  const status = useMeetupStatus(load, pending);
  const { data } = status;
  const reply = draft ?? data?.reply ?? saved ?? (data?.outing ? initialOutingReply : initialReply);
  const confirmedReply = data?.reply ?? saved;
  const budgetValid = validBudget(reply.maxBudgetCents);
  const missingDates = needsDateReply(data?.dateOptions, reply);
  const nextStep = data && guestNextStep(data, Boolean(confirmedReply));

  useEffect(() => {
    if (editing) replyHeading.current?.focus();
  }, [editing]);

  async function submit() {
    if (!validReply(reply) || !budgetValid || !data || data.result || data.repliesClosed || missingDates) return;
    setPending(true);
    setError("");
    try {
      await sharedPost("reply", { ...link, ...reply });
      setSaved(reply);
      setDraft(undefined);
      setEditing(false);
      guestStatus.current?.focus();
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
      {data && nextStep ? <section className="cv-guest-overview" aria-labelledby="cv-guest-heading">
        <div>
          <p className="cv-meetup-kind">{data.outing ? "Activity and meal" : "Quick meetup"} · {data.label}
            {data.meetingDate && <> · <time dateTime={data.meetingDate}>
              {dateLabel(data.meetingDate)}
            </time></>}
          </p>
          <h2 id="cv-guest-heading">{data.result ? data.result.venue : "You’re invited"}</h2>
          {data.result && <p className="cv-guest-meeting-time">
            <strong>{data.result.meetingTime} SGT</strong> · {data.result.station}
          </p>}
          <p className="cv-shared-brief">{data.brief}</p>
          {!data.result && <ReplyDeadline deadline={data.replyDeadline} closed={data.repliesClosed} />}
        </div>
        <div className="cv-guest-next">
          <strong role="status" ref={guestStatus} tabIndex={-1}>{nextStep.title}</strong>
          {nextStep.hint && <p>{nextStep.hint}</p>}
          {nextStep.action && <a className="cv-btn-primary" href={`#${nextStep.section}`} onClick={jumpTo}>{nextStep.action}</a>}
          {!data.result && <div className="cv-guest-next-actions">
            {confirmedReply && !editing && !data.repliesClosed && <button type="button" className="cv-journey-text-button"
              onClick={() => setEditing(true)}>Edit my reply</button>}
            <button type="button" className="cv-journey-text-button" disabled={pending} onClick={status.refresh}>Refresh meetup</button>
          </div>}
        </div>
      </section> : <section className="cv-card">
        <div className="cv-card-head"><h2>Your meetup invitation</h2></div>
        {status.error ? <button className="cv-btn-secondary" onClick={status.refresh}>Refresh meetup</button>
          : <p role="status">Loading invitation…</p>}
      </section>}
      {status.error && <p className="cv-banner-error" role="alert">{status.error}</p>}
      {data?.result && <div id="cv-guest-journey" tabIndex={-1}>
        <SharedTravel result={data.result}
          people={confirmedReply ? [participant(`guest-${data.slot}`, "You", confirmedReply)] : []}
          link={link} refresh={status.refresh} />
      </div>}
      {data && !data.outing && !data.result?.googlePlaceId && <QuickMeetupReview review={data.quickReview} sectionId="cv-guest-review"
        link={link} placesConnected={data.quickPlacesConnected} needsUpdate={data.reviewNeedsUpdate} confirmed={Boolean(data.result)} />}
      {data?.outing && (data.outingReview || data.result) &&
        <OutingReview link={link} guestStation={confirmedReply?.startingArea} sectionId="cv-guest-review"
          onReviewChange={status.refresh} confirmed={Boolean(data.result)} />}
      {data && !data.result && !data.repliesClosed && (!confirmedReply || editing) && <section className="cv-card" id="cv-guest-reply" tabIndex={-1}>
        <div className="cv-card-head">
          <h2 ref={replyHeading} tabIndex={-1}>{confirmedReply ? "Edit your reply" : "Your preferences"}</h2>
        </div>
        <form className="cv-shared-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <p>Your reply is private. After confirmation, the group can see estimated arrivals, and you can choose to share your route.</p>
          <ReplyFields legend="Your availability and preferences" disabled={pending} value={reply} onChange={setDraft}
            outing={data.outing} dates={data.dateOptions} dateSectionId="cv-guest-dates" />
          {missingDates && <p>Select your <a href="#cv-guest-dates" onClick={jumpTo}>outing dates</a> or choose “None of these dates work” to send your reply.</p>}
          <div className="cv-guest-form-actions">
            <button className="cv-btn-primary" disabled={pending || !validReply(reply) || !budgetValid || missingDates}>
              {pending ? "Saving…" : confirmedReply ? "Update reply" : "Send reply"}
            </button>
            {confirmedReply && <button type="button" className="cv-btn-secondary" disabled={pending} onClick={() => {
              setDraft(undefined);
              setEditing(false);
              setError("");
              guestStatus.current?.focus();
            }}>Cancel</button>}
          </div>
          {error && <p className="cv-banner-error" role="alert">{error}</p>}
        </form>
      </section>}
      {data?.result && <GroupArrivals result={data.result} />}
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
        {" "}Leave-by times use {result.travelSource === "onemap" ? "OneMap travel estimates" : "MRT network estimates"} and aim for a {ARRIVAL_BUFFER_MINUTES}-minute buffer.</p>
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
    loadPlanner().then(({ JOURNEY_VENUES, computeConfirmedMeetup }) => {
      if (!active) return;
      const destination = JOURNEY_VENUES.find((entry) => venueId ? entry.id === venueId : entry.name === venue);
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

  const restaurant = result.googlePlaceId && <ConfirmedQuickPlace result={result} link={link} />;
  if (travel?.venueName === venue && travel.meetingTime === meetingTime) return <>
    {restaurant}
    <TravelPanel travel={travel} participants={people} pending={pending}
      mapParticipants={mapPeople} meetingDate={result.meetingDate} meetupLink={link}
      planActions={<PlanActions id={link.id} result={result} />}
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
  return <>
    {restaurant}
    <section className="cv-card">
      <div className="cv-card-head"><h2>Get to your meetup</h2></div>
      <p><strong>{venue}</strong> · {meetingTime} SGT · {station}</p>
      <a href={`https://www.google.com/maps/dir/?${params}`} target="_blank" rel="noopener noreferrer">Open transit directions</a>
      <PlanActions id={link.id} result={result} />
      {error && <p className="cv-banner-error" role="alert">{error}</p>}
    </section>
    {!pending && <AreaCrowding key={venue} venueId={venueId} link={link} simulated={false} meetingDate={result.meetingDate} />}
  </>;
}
