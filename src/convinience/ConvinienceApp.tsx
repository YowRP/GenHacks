import { lazy, Suspense, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, SlidersHorizontal, UserRound, Users } from "lucide-react";
import { PlanIcon } from "./OutingArt";
import { MeetupHeader } from "./MeetupHeader";
import { SharedMeetup } from "./SharedMeetup";
import { openTravel } from "./TravelOverview";
import { TravelPanel } from "./TravelPanel";
import { MrtDataCredit, StationField } from "./StationField";
import { BudgetField, meetupBudgets } from "./BudgetField";
import { INITIAL_PARTICIPANTS } from "./contract";
import type { ConfirmedMeetupView, ParticipantPrivateInput, PlanResponse } from "./contract";
import { defaultStations, stations, useMeetupFragment, validBudget, validTime } from "./meetupApi";

const Saturday = lazy(() => import("./Saturday"));

const companionLabels = {
  solo: "You",
  friends: "Friend",
  colleagues: "Colleague",
  groupmates: "Groupmate",
} as const;
type GroupType = keyof typeof companionLabels;
const maxCompanions = 5;

const profileKey = "convinience.personal.v1";

const samplePresets = [
  { href: "#sample/solo", label: "Solo trip", startingStations: ["one-north"] },
  {
    href: "#sample/five", label: "Five people",
    startingStations: ["one-north", "Serangoon", "Tampines", "Jurong East", "Punggol"],
    availability: { availabilityStart: "17:30", availabilityEnd: "21:00" },
  },
] as const;
type SamplePreset = typeof samplePresets[number];

function loadPeople(preset?: SamplePreset) {
  const people: ParticipantPrivateInput[] = Array.from({ length: maxCompanions + 1 }, (_, index) => {
    const sample = INITIAL_PARTICIPANTS[index % INITIAL_PARTICIPANTS.length];
    return {
      ...sample,
      ...(preset && "availability" in preset ? preset.availability : null),
      id: index === 0 ? sample.id : `companion-${index}`,
      name: index === 0 ? "You" : `Friend ${index}`,
      startingArea: preset?.startingStations[index] ?? defaultStations[index % defaultStations.length],
      requirements: [],
      preferences: [],
      shareLiveEta: true,
    };
  });
  if (preset) return people;
  try {
    const saved = JSON.parse(localStorage.getItem(profileKey) ?? "null");
    if (saved && stations.includes(saved.startingArea) && validTime.test(saved.availabilityStart) &&
      validTime.test(saved.availabilityEnd) && saved.availabilityStart < saved.availabilityEnd) {
      people[0] = { ...people[0], startingArea: saved.startingArea,
        availabilityStart: saved.availabilityStart, availabilityEnd: saved.availabilityEnd };
    }
  } catch {
    // The planner still works when local storage is unavailable.
  }
  return people;
}

function minutes(time: string) {
  const [hours, mins] = time.split(":").map(Number);
  return hours * 60 + mins;
}

function timeLabel(total: number) {
  return [Math.floor(total / 60), total % 60].map((part) => String(part).padStart(2, "0")).join(":");
}

async function post<T>(endpoint: string, body: object, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  const { computeMeetupPlan, computeConfirmedMeetup } = await import("../demo/engine.js");
  signal?.throwIfAborted();
  return (endpoint === "plan" ? computeMeetupPlan(body) : computeConfirmedMeetup(body)) as T;
}

export function ConvinienceApp() {
  const fragment = useMeetupFragment();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [fragment]);
  if (/^#demo(?:\/|$)/.test(fragment)) {
    return <Suspense fallback={<p role="status" className="cv-shell">Getting the group together…</p>}>
      <Saturday fragment={fragment} />
    </Suspense>;
  }
  const preset = samplePresets.find(({ href }) => href === fragment);
  return preset || fragment === "#sample"
    ? <SamplePlanner key={fragment} preset={preset} />
    : <SharedMeetup key={fragment} fragment={fragment} />;
}

function SamplePlanner({ preset }: { preset?: SamplePreset }) {
  const [people, setPeople] = useState(() => loadPeople(preset));
  const [size, setSize] = useState<number>(preset?.startingStations.length ?? 1);
  const [groupType, setGroupType] = useState<GroupType>(size === 1 ? "solo" : "friends");
  const [meetingDate] = useState(() => preset && new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Singapore" })
    .format(new Date(Date.now() + 86_400_000)));
  const [occasion, setOccasion] = useState("Casual meetup");
  const [place, setPlace] = useState("Any venue");
  const [budget, setBudget] = useState(3000);
  const [participants, setParticipants] = useState(() => people.slice(0, size));
  const [plan, setPlan] = useState<PlanResponse>();
  // A sample uses only this tab's history. No trip data goes into the shared URL.
  const [travel, setTravel] = useState<ConfirmedMeetupView | undefined>(() => {
    const saved = history.state?.sample;
    return location.pathname === "/travel" && saved?.key === location.hash ? saved.travel : undefined;
  });
  const [showTravel, setShowTravel] = useState(Boolean(travel));
  useEffect(() => {
    if (location.pathname !== "/travel") return;
    if (!travel && !preset) history.replaceState(null, "", "/" + location.search + location.hash);
    if (travel && history.state?.sample?.participants) {
      const restored = history.state.sample.participants;
      setPeople(all => [...restored, ...all.slice(restored.length)]);
      setParticipants(restored);
      setSize(restored.length);
      setGroupType(restored.length === 1 ? "solo" : "friends");
    }
  }, []);
  useEffect(() => {
    const sync = () => setShowTravel(location.pathname === "/travel");
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const latestStart = Math.max(...participants.map((person) => minutes(person.availabilityStart)));
  const earliestEnd = Math.min(...participants.map((person) => minutes(person.availabilityEnd)));
  const firstSlot = Math.ceil(latestStart / 15) * 15;
  const lastSlot = earliestEnd - 60;
  const budgetValid = validBudget(budget);
  const canSearch = budgetValid && participants.every((person) => person.availabilityStart && person.availabilityEnd &&
    person.availabilityStart < person.availabilityEnd) && firstSlot <= lastSlot;

  function updateInputs(next: ParticipantPrivateInput[], nextSize: number) {
    setPlan(undefined);
    setTravel(undefined);
    setShowTravel(false);
    setError("");
    setPeople(next);
    setSize(nextSize);
    setParticipants(next.slice(0, nextSize));
  }

  function updatePerson(id: string, changes: Partial<ParticipantPrivateInput>) {
    updateInputs(people.map((person) => person.id === id ? { ...person, ...changes } : person), size);
  }

  useEffect(() => {
    if (preset) return;
    const { startingArea, availabilityStart, availabilityEnd } = people[0];
    if (!validTime.test(availabilityStart) || !validTime.test(availabilityEnd) ||
      availabilityStart >= availabilityEnd) return;
    try {
      localStorage.setItem(profileKey, JSON.stringify({ startingArea, availabilityStart, availabilityEnd }));
    } catch {
      // Saving is optional when browser storage is unavailable.
    }
  }, [people, preset]);

  useEffect(() => {
    if (!canSearch) return;
    const controller = new AbortController();
    post<PlanResponse>("plan", {
      occasion,
      place,
      participants: participants.map((person) => ({
        ...person,
        maxBudgetCents: budget,
        preferences: occasion === "Work catch-up" ? ["quiet_talk"] : [],
      })),
      windowStart: timeLabel(firstSlot),
      windowEnd: timeLabel(lastSlot),
      modifier: place === "Short walk" ? "less_walking" : "default",
    }, controller.signal).then(setPlan).catch(() => {
      if (!controller.signal.aborted) setError("Couldn’t find a meetup plan. Refresh to try again.");
    });
    return () => controller.abort();
  }, [participants, occasion, place, budget, canSearch, firstSlot, lastSlot]);

  const recommendation = plan?.recommended;
  const worksForEveryone = recommendation &&
    recommendation.onTimeCount === recommendation.totalParticipants &&
    recommendation.meetsAllRequirements && recommendation.withinEveryonesBudget;
  useEffect(() => {
    if (preset && !travel && recommendation && worksForEveryone && location.pathname === "/travel") {
      void updateTravel("normal_evening");
    }
  }, [recommendation]);

  async function updateTravel(scenarioId: "normal_evening" | "rain_mrt_disruption", useBackupRoute = false) {
    if (!recommendation) return;
    setPending(true);
    setError("");
    try {
      const next = await post<ConfirmedMeetupView>("confirm", {
        venueId: recommendation.venueId,
        meetingTime: recommendation.meetingTime,
        scenarioId,
        useBackupRoute,
        participants,
      });
      setTravel(next);
      if (!showTravel) {
        openTravel();
        setShowTravel(true);
        window.scrollTo(0,0);
      }
      history.replaceState({sample:{key:location.hash, travel:next, participants}}, "");
    } catch {
      setError("Couldn’t load the route. Try again.");
    } finally {
      setPending(false);
    }
  }

  const recommendationPanel = recommendation ? (
    <div className="cv-rec-primary cv-sample-result">
      <div aria-live="polite" aria-atomic="true">
        <h3>{recommendation.venueName}</h3>
        <p className="cv-slim-time">{recommendation.meetingTime} SGT</p>
        <p>{recommendation.mrtStation} · {recommendation.longestJourneyMinutes} min longest trip</p>
        <p>{worksForEveryone ? (size === 1 ? "You can get there on time and have an hour at the venue." : "Everyone can arrive on time and has an hour together.") : "No option in this window works for everyone."}</p>
      </div>
      <button className="cv-btn-primary" disabled={pending || !worksForEveryone}
        onClick={() => void updateTravel("normal_evening")}>
        {preset ? "Open sample map" : "Confirm meetup"} <ArrowRight size={16} aria-hidden="true" />
      </button>
    </div>
  ) : !error && budgetValid && <p role="status">{canSearch ? "Finding a place and time…" : "There’s no shared one-hour window. Check the group’s availability."}</p>;

  return (
    <div className="cv-shell cv-slim">
      <MeetupHeader sample />
      <div className="cv-sample-head">
        <div><h1>Sample planner</h1><a href="/#demo">Try the group outing demo</a></div>
        <nav className="cv-sample-nav" aria-label="Meetup samples">
          <a href="#sample" aria-current={!preset ? "page" : undefined}>
            <SlidersHorizontal size={17} aria-hidden="true" /> Custom
          </a>
          {samplePresets.map(({ href, label }, index) => (
            <a key={href} href={href} aria-current={preset?.href === href ? "page" : undefined}>
              {index ? <Users size={17} aria-hidden="true" /> : <UserRound size={17} aria-hidden="true" />}{label}
            </a>
          ))}
        </nav>
      </div>
      {error && <p className="cv-banner-error" role="alert">{error}</p>}
      <main className="cv-grid">
        {travel && showTravel ? <>
          <button className="cv-btn-secondary cv-back" disabled={pending} onClick={() => {
            history.replaceState(null, "", "/" + location.search + location.hash);
            setShowTravel(false);
          }}><ArrowLeft size={17} aria-hidden="true" /> Back to meetup planner</button>
          <TravelPanel travel={travel} participants={participants} pending={pending} updateTravel={updateTravel} meetingDate={meetingDate} />
        </> : <section className="cv-card cv-sample-form">
          <div className="cv-card-head"><PlanIcon outing={false} /><h2>Pick a place and time</h2></div>
          <p>Change the stations, times or budget to see your recommendation update. Travel times are estimates.</p>
          {recommendationPanel}
          <div className="cv-group-inputs">
            <fieldset disabled={pending}>
              <legend>Who’s going?</legend>
              <select aria-label="Group type" value={groupType} onChange={(event) => {
                const nextType = event.target.value as GroupType;
                setGroupType(nextType);
                updateInputs(people.map((person, index) => index === 0 ? person : {
                  ...person, name: `${companionLabels[nextType]} ${index}`,
                }), nextType === "solo" ? 1 : Math.max(2, size));
              }}>
                <option value="solo">Just me</option>
                <option value="friends">Friends</option>
                <option value="colleagues">Colleagues</option>
                <option value="groupmates">Groupmates</option>
              </select>
            </fieldset>
            {groupType !== "solo" && (
              <fieldset disabled={pending}>
                <legend>How many {groupType}?</legend>
                <select aria-label={`How many ${groupType}, excluding you?`} value={size - 1}
                  onChange={(event) => updateInputs(people, Number(event.target.value) + 1)}>
                  {Array.from({ length: maxCompanions }, (_, index) => (
                    <option key={index + 1} value={index + 1}>{index + 1}</option>
                  ))}
                </select>
                <small>Excluding you</small>
              </fieldset>
            )}
          </div>
          <div className="cv-group-inputs cv-meetup-filters">
            <fieldset disabled={pending}>
              <legend>Occasion</legend>
              <select aria-label="Occasion" value={occasion} onChange={(event) => { setOccasion(event.target.value); updateInputs(people, size); }}>
                <option>Casual meetup</option><option>Work catch-up</option><option>Family meal</option>
              </select>
            </fieldset>
            <fieldset disabled={pending}>
              <legend>Place preference</legend>
              <select aria-label="Place preference" value={place} onChange={(event) => { setPlace(event.target.value); updateInputs(people, size); }}>
                <option>Any venue</option><option>Riverside</option><option>Short walk</option>
              </select>
            </fieldset>
            <fieldset disabled={pending}>
              <legend className="cv-visually-hidden">Budget</legend>
              <BudgetField label="Budget per person" value={budget} presets={meetupBudgets} onChange={(cents) => {
                setBudget(cents);
                updateInputs(people, size);
              }} />
            </fieldset>
          </div>
          {!preset && <p>Your station and availability are remembered on this browser.</p>}
          <div className="cv-group-inputs cv-sample-people">
            {participants.map((person) => (
              <fieldset key={person.id} disabled={pending}>
                <legend>{person.name}</legend>
                <StationField value={person.startingArea} onChange={(startingArea) => updatePerson(person.id, { startingArea })} />
                <label>Can leave from
                  <input type="time" required value={person.availabilityStart}
                    onChange={(event) => updatePerson(person.id, { availabilityStart: event.target.value })} />
                </label>
                <label>Need to finish by
                  <input type="time" required value={person.availabilityEnd}
                    onChange={(event) => updatePerson(person.id, { availabilityEnd: event.target.value })} />
                </label>
              </fieldset>
            ))}
          </div>
        </section>}
      </main>
      <MrtDataCredit />
    </div>
  );
}
