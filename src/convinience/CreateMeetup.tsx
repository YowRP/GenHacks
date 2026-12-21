import { useState } from "react";
import { ArrowRight, CalendarDays, Check, ChevronDown, Dices, LoaderCircle, LockKeyhole, Minus, Plus, Users } from "lucide-react";
import { deadlineError, meetupUrl, sharedPost } from "./meetupApi";
import { Introduction, PlanIcon, Smiley } from "./OutingArt";
import outingOptions from "./outingOptions.json";

const guestTypes = { friends: "Friend", colleagues: "Colleague", groupmates: "Groupmate" } as const;
type GuestType = keyof typeof guestTypes;
const lastSupportedDate = "9999-12-31";
const millisecondsPerDay = 86_400_000;

export function CreateMeetup() {
  const [brief, setBrief] = useState("");
  const [group, setGroup] = useState<GuestType>("friends");
  const [count, setCount] = useState(4);
  const [guestNames, setGuestNames] = useState<Record<number, string>>({});
  const [outing, setOuting] = useState(true);
  const [dateRange, setDateRange] = useState(false);
  const [today] = useState(() => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Singapore" }).format(new Date()));
  const [firstDate, setFirstDate] = useState(today);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const namedGuests = Object.entries(guestNames).filter(([index, name]) => Number(index) < count && name.trim()).length;
  const rangeStart = firstDate.length === 10 ? firstDate : undefined;
  const lastRangeDate = rangeStart ? new Date(Math.min(Date.parse(lastSupportedDate),
    Date.parse(rangeStart) + (outingOptions.maximumDateOptions - 1) * millisecondsPerDay)).toISOString().slice(0, 10) : lastSupportedDate;

  async function create(form: HTMLFormElement) {
    const formData = new FormData(form);
    let dates = formData.getAll("outing-date").filter((value): value is string => typeof value === "string" && Boolean(value)).sort();
    const deadline = String(formData.get("reply-deadline") ?? "");
    if (!brief.trim() || (outing && !dates.length)) return;
    if (outing && dateRange) {
      const start = Date.parse(dates[0]);
      const days = (Date.parse(String(formData.get("outing-range-end"))) - start) / millisecondsPerDay + 1;
      if (!Number.isInteger(days) || days < 1 || days > outingOptions.maximumDateOptions) {
        setError(`Choose an end date within ${outingOptions.maximumDateOptions} days of the first date, counting both dates.`);
        return;
      }
      dates = Array.from({ length: days }, (_, index) => new Date(start + index * millisecondsPerDay).toISOString().slice(0, 10));
    }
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
      setError(problem instanceof Error ? problem.message : "Couldn’t create invite links. Try again.");
      setPending(false);
    }
  }

  return (
    <div className="cv-setup">
      <Introduction />
      <form className="cv-planner" aria-labelledby="cv-create-heading"
        onChange={() => { if (error) setError(""); }}
        onInvalid={(event) => {
          const disclosure = event.target instanceof HTMLElement && event.target.closest("details");
          if (disclosure) disclosure.open = true;
        }}
        onSubmit={(event) => { event.preventDefault(); void create(event.currentTarget); }}>
        <Smiley />
        <h2 id="cv-create-heading">Plan an outing</h2>
        <fieldset className="cv-plan-choices" disabled={pending}>
          <legend className="cv-visually-hidden">What are you planning?</legend>
          {[true, false].map((type) => (
            <label className="cv-plan-choice" key={String(type)}>
              <input type="radio" name="plan-type" checked={outing === type} onChange={() => {
                const ideaIndex = (outing ? outingIdeas : meetupIdeas).indexOf(brief);
                if (ideaIndex >= 0) setBrief((type ? outingIdeas : meetupIdeas)[ideaIndex]);
                setOuting(type);
              }} />
              <span className="cv-choice-tick"><Check size={13} strokeWidth={3.4} aria-hidden="true" /></span>
              <PlanIcon outing={type} />
              <strong>{type ? "Activity & meal" : "Quick meetup"}</strong>
              <small>{type ? "Two stops, group vote" : "One place, one time"}</small>
            </label>
          ))}
        </fieldset>
        <div className="cv-create-details">
          <label className="cv-planner-field" hidden={!outing}>
            {dateRange ? "First outing date" : "Outing date"}
            <span className="cv-picker">
              <CalendarDays size={18} aria-hidden="true" />
              <input name="outing-date" type="date" required max={lastSupportedDate} defaultValue={today}
                disabled={pending || !outing} onChange={(event) => setFirstDate(event.currentTarget.value)} />
              <span aria-hidden="true">{rangeStart ? shortDate.format(new Date(rangeStart)) : "Select date"}</span>
              <ChevronDown size={16} aria-hidden="true" />
            </span>
          </label>
          {!outing && <label className="cv-planner-field">Who’s coming?
            <span className="cv-picker">
              <Users size={18} aria-hidden="true" />
              <select value={group} disabled={pending} onChange={(event) => setGroup(event.target.value as GuestType)}>
                <option value="friends">Friends</option>
                <option value="colleagues">Colleagues</option>
                <option value="groupmates">Groupmates</option>
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </span>
          </label>}
          <div className="cv-planner-field" role="group" aria-labelledby="cv-guest-label">
            <span id="cv-guest-label">{outing ? "Friends to invite" : "Guests to invite"}</span>
            <div className="cv-stepper">
              <button type="button" aria-label="Remove a guest" disabled={pending || count === 1} onClick={() => setCount(count - 1)}>
                <Minus size={18} aria-hidden="true" />
              </button>
              <output aria-label="Guest count">
                <span key={count}>{count}</span>
                <span className="cv-visually-hidden"> {count === 1 ? "guest" : "guests"}, {count + 1} people including you</span>
              </output>
              <button type="button" aria-label="Add a guest" disabled={pending || count === 5} onClick={() => setCount(count + 1)}>
                <Plus size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
        <details hidden={!outing} className="cv-date-options">
          <summary><Plus size={16} strokeWidth={2.5} aria-hidden="true" /> More dates & deadline</summary>
          <fieldset className="cv-extra-dates" disabled={!outing || pending}>
            <label className="cv-date-range-toggle">
              <input type="checkbox" checked={dateRange} onChange={(event) => setDateRange(event.currentTarget.checked)} />
              Let guests choose from a date range
            </label>
            <div className="cv-create-details">
              {dateRange ? <label key="end" className="cv-planner-field">Last outing date
                <input name="outing-range-end" type="date" required min={rangeStart} max={lastRangeDate} />
                <small>Offer up to {outingOptions.maximumDateOptions} dates in a row.</small>
              </label> : <>
                <label className="cv-planner-field">Second date
                  <input name="outing-date" type="date" max={lastSupportedDate} />
                </label>
                <label className="cv-planner-field">Third date
                  <input name="outing-date" type="date" max={lastSupportedDate} />
                </label>
              </>}
              <label className="cv-planner-field cv-deadline-field">Reply deadline (SGT)
                <input name="reply-deadline" type="datetime-local" max={(rangeStart ?? lastSupportedDate) + "T23:59"} />
              </label>
            </div>
            <small>Guests can pick all the dates that work for them. Leave the deadline blank to keep replies open.</small>
          </fieldset>
        </details>
        <InvitationNote brief={brief} setBrief={setBrief} outing={outing} pending={pending} />
        <details className="cv-guest-names">
          <summary>
            <Users size={18} aria-hidden="true" /> Name your guests
            <span>{namedGuests ? `(${namedGuests} of ${count})` : "(optional)"}</span>
            <ChevronDown size={17} aria-hidden="true" />
          </summary>
          <div className="cv-create-details">
            {Array.from({ length: count }, (_, index) => {
              const label = `${outing ? "Friend" : guestTypes[group]} ${index + 1}`;
              return <label key={index} className="cv-planner-field">{label}
                <input type="text" maxLength={60} disabled={pending} value={guestNames[index] ?? ""} onChange={(event) => {
                  const value = event.currentTarget.value;
                  setGuestNames((previous) => ({ ...previous, [index]: value }));
                }} />
              </label>;
            })}
          </div>
        </details>
        {error && <p className="cv-banner-error" role="alert">{error}</p>}
        <button className="cv-btn-primary cv-create-invites" disabled={pending}>
          {pending ? <>Creating links… <LoaderCircle className="cv-spin" size={20} aria-hidden="true" /></>
            : <>Create invite links <ArrowRight size={21} strokeWidth={2.4} aria-hidden="true" /></>}
        </button>
        <small className="cv-private"><LockKeyhole size={14} aria-hidden="true" /> Each guest gets a private link to reply.</small>
      </form>
    </div>
  );
}

const shortDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

const outingIdeas = [
  "Who’s up for a craft workshop and dinner?",
  "Let’s explore the city and find a new dinner spot!",
  "Art, good food and a proper catch-up. Who’s in?",
];
const meetupIdeas = [
  "Anyone free for a quick coffee and a catch-up?",
  "Let’s grab a bite after work!",
  "Bubble tea and a catch-up, anyone?",
];

function InvitationNote({ brief, setBrief, outing, pending }: {
  brief: string; setBrief: (value: string) => void; outing: boolean; pending: boolean;
}) {
  const ideas = outing ? outingIdeas : meetupIdeas;
  const canSuggest = !brief.trim() || outingIdeas.includes(brief) || meetupIdeas.includes(brief);
  return <div className="cv-planner-field cv-note">
    <div>
      <label htmlFor="cv-brief">Invitation note</label>
      {canSuggest ? <button type="button" className="cv-suggest" disabled={pending}
        onClick={() => setBrief(ideas[(ideas.indexOf(brief) + 1) % ideas.length])}>
        <Dices size={16} aria-hidden="true" /> {brief.trim() ? "Another idea" : "Inspire me"}
      </button> : <small>{brief.length} / 500</small>}
    </div>
    <textarea id="cv-brief" rows={2} required maxLength={500}
      placeholder={outing ? "Anyone up for art and dinner?" : "Coffee and a catch-up, anyone?"}
      disabled={pending} value={brief} ref={(field) => field?.setCustomValidity(!brief || brief.trim() ? "" : "Add a note for your guests.")}
      onChange={(event) => setBrief(event.target.value)} />
    <span className="cv-visually-hidden" role="status">{canSuggest && brief}</span>
  </div>;
}
