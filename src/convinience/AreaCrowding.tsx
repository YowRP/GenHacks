import { useCallback, useEffect, useId, useRef, useState } from "react";
import crowdAreas from "./crowdAreas.json";
import { nearbyCrowdEvent, singaporeDay } from "./crowdEvents";
import { sharedPost, useMeetupStatus } from "./meetupApi";
import type { CrowdArea, CrowdLevel, CrowdReportCounts, MeetupLink } from "./meetupApi";

type CrowdPlace = { name: string; mapPlace?: string; sampleCounts?: CrowdReportCounts; sampleBusyTime?: string | null; busyTip?: string };
const featuredAreas = Object.keys(crowdAreas.places) as CrowdArea[];
const areaPlaces = {
  ...Object.fromEntries(Object.entries(crowdAreas.planningAreas).map(([id, name]) => [id, { name }])),
  ...crowdAreas.places,
} as Record<CrowdArea, CrowdPlace>;
const areaIds = (Object.keys(areaPlaces) as CrowdArea[]).sort((a, b) => areaPlaces[a].name.localeCompare(areaPlaces[b].name, "en-SG"));
const searchKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "");
const levels = Object.keys(crowdAreas.levels) as CrowdLevel[];
const reportTime = new Intl.DateTimeFormat("en-SG", {
  timeZone: "Asia/Singapore", hour: "numeric", minute: "2-digit",
});
const simulatedCounts: CrowdReportCounts = { quiet: 0, moderate: 0, busy: 1 };

function crowdSummary(counts?: CrowdReportCounts) {
  if (!counts) return;
  const total = levels.reduce((sum, level) => sum + counts[level], 0);
  if (!total) return;
  const level = levels.find((level) => counts[level] > total / 2);
  const label = level === "busy" ? "Crowded" : level ? crowdAreas.levels[level].label : "Mixed reports";
  return { level, label, total };
}

export function AreaCrowding({ venueId, link, simulated, meetingDate }: {
  venueId?: string; link?: MeetupLink; simulated: boolean; meetingDate?: string;
}) {
  const defaultArea = venueId === "venue-plaza-sing" ? "plaza-singapura"
    : venueId === "venue-clarke-quay" ? "clarke-quay" : venueId === "venue-harbourfront" ? "harbourfront" : undefined;
  const [area, setArea] = useState<CrowdArea>();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [today, setToday] = useState(() => singaporeDay());
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [areaQuery, setAreaQuery] = useState("");
  const detailsId = useId();
  const directoryButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const meetupId = link?.id;
  const token = link?.token;
  const live = Boolean(link && !simulated);
  const load = useCallback((signal: AbortSignal) => sharedPost("area-crowds", { id: meetupId, token }, signal), [meetupId, token]);
  const status = useMeetupStatus(load, !live || saving);
  const readings = status.error ? undefined : status.data?.areas;
  const place = area && areaPlaces[area];
  const nearbyEvent = area && nearbyCrowdEvent(area, today, meetingDate);
  const mapPlace = place && (place.mapPlace ?? place.name);
  const mapUrl = mapPlace && "https://www.google.com/maps/search/?" + new URLSearchParams({ api: "1", query: `${mapPlace}, Singapore` });

  useEffect(() => {
    const timer = window.setInterval(() => setToday(singaporeDay()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (directoryOpen) searchInput.current?.focus();
  }, [directoryOpen]);

  function countsFor(areaId: CrowdArea) {
    const sampleCounts = areaPlaces[areaId].sampleCounts;
    if (simulated) return sampleCounts && simulatedCounts;
    return live ? readings?.[areaId]?.counts : sampleCounts;
  }

  const crowdReports = simulated ? [] : areaIds.flatMap((id) => {
    const counts = countsFor(id);
    const summary = crowdSummary(counts);
    if (!counts || summary?.level !== "busy") return [];
    const { name, sampleBusyTime } = areaPlaces[id];
    const reportedAt = live ? readings?.[id]?.lastBusyAt
      : sampleBusyTime && Date.parse(`${meetingDate ?? today}T${sampleBusyTime}:00+08:00`);
    if (typeof reportedAt !== "number" || !Number.isFinite(reportedAt)) return [];
    return [{ id, name, reportedAt, busyCount: counts.busy, total: summary.total }];
  }).sort((a, b) => b.reportedAt - a.reportedAt);

  const counts = area && countsFor(area);
  const summary = crowdSummary(counts);
  const observedAt = live && area ? readings?.[area]?.latest?.observedAt : undefined;
  const myLevel = area && status.data?.areas[area]?.myLevel;
  const missingLabel = !live ? "No sample reports"
    : status.error ? "Reports unavailable" : readings ? "No recent reports" : "Checking reports…";
  const name = place?.name;
  const headlines = {
    busy: `${name} is crowded`,
    quiet: `${name} is quiet`,
    moderate: `Moderate foot traffic at ${name}`,
  };
  const title = summary?.level ? headlines[summary.level] : summary ? `Mixed reports for ${name}` : name;
  const explanation = summary?.level ? crowdAreas.levels[summary.level].guide
    : summary ? "Group members reported different crowd levels here." : missingLabel;
  const reportedLevels = levels.filter((level) => counts && counts[level] > 0);
  const query = searchKey(areaQuery);
  const matchingAreas = query ? areaIds.filter((id) => searchKey(areaPlaces[id].name).includes(query) ||
    searchKey(areaPlaces[id].mapPlace ?? "").includes(query))
    : [...featuredAreas, ...areaIds.filter((id) => !featuredAreas.includes(id))];

  function selectArea(id: CrowdArea) {
    setArea(id);
    setSaveError("");
    if (directoryOpen) directoryButton.current?.focus();
    setDirectoryOpen(false);
    setAreaQuery("");
  }

  function areaOption(id: CrowdArea) {
    const reading = crowdSummary(countsFor(id));
    return <li key={id}>
      <button type="button" aria-pressed={area === id} aria-controls={detailsId} disabled={saving} onClick={() => selectArea(id)}>
        <strong>{areaPlaces[id].name}</strong>
        <span className="cv-crowd-area-level" data-level={reading?.level}>{reading?.label ?? missingLabel}</span>
        {nearbyCrowdEvent(id, today)?.todayListed && <small className="cv-crowd-event-flag">Event scheduled today</small>}
      </button>
    </li>;
  }

  async function report(level: CrowdLevel | null) {
    if (!link || !area) return;
    setSaving(true);
    setSaveError("");
    try {
      await sharedPost("area-crowd", { ...link, area, level });
      status.refresh();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Couldn’t save your report. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return <article className="cv-condition cv-condition-area" aria-label="Area crowds">
    <div className="cv-area-heading">
      <h4>Area crowds</h4>
      <small>{simulated ? "Simulated crowd levels" : live ? "Group reports from the last 30 minutes" : "Sample reports"}</small>
    </div>
    <div className="cv-current-crowds" aria-live="polite">
      {crowdReports.length > 0 && <>
        <h5>Recently reported crowds</h5>
        <ul>
          {crowdReports.map(({ id, name, reportedAt, busyCount, total }) => (
            <li key={id}>
              <button type="button" aria-controls={detailsId} disabled={saving} onClick={() => selectArea(id)}>
                <strong>Crowd reported at {name}</strong>
                <small>{live ? "Last reported at " : "Sample report at "}
                  <time dateTime={new Date(reportedAt).toISOString()}>{reportTime.format(reportedAt)} SGT</time>
                  {` · ${total === 1 ? "1 report" : `${busyCount} of ${total} reports say busy`}`}
                </small>
              </button>
            </li>
          ))}
        </ul>
      </>}
    </div>
    <div className="cv-crowd-lookup">
      <button type="button" ref={directoryButton} className="cv-journey-text-button"
        aria-expanded={directoryOpen} aria-controls={detailsId + "-directory"} disabled={saving}
        onClick={() => setDirectoryOpen(!directoryOpen)}>{directoryOpen ? "Close area search" : live ? "Find or report an area" : "Find an area"}</button>
      {defaultArea && !area && !directoryOpen && <button type="button" className="cv-journey-text-button"
        aria-controls={detailsId} disabled={saving} onClick={() => selectArea(defaultArea)}>Check {areaPlaces[defaultArea].name}</button>}
    </div>
    <div className="cv-crowd-directory" id={detailsId + "-directory"} hidden={!directoryOpen}>
      {directoryOpen && <>
        <label htmlFor={detailsId + "-search"}>Search {areaIds.length} areas and places</label>
        <input id={detailsId + "-search"} ref={searchInput} type="search" value={areaQuery}
          placeholder="Search by name" onChange={(event) => setAreaQuery(event.target.value)} />
        {matchingAreas.length > 0
          ? <ul className="cv-crowd-areas" aria-label="Matching areas">{matchingAreas.map(areaOption)}</ul>
          : <p role="status">No matching areas.</p>}
        <small>Planning areas from <a href={crowdAreas.planningAreaSource} target="_blank" rel="noopener noreferrer">URA’s Master Plan 2025</a> · <a href="https://data.gov.sg/open-data-licence" target="_blank" rel="noopener noreferrer">Singapore Open Data Licence</a></small>
      </>}
    </div>
    <div id={detailsId} className="cv-crowd-area-detail" hidden={!place}>
      {place && <>
        <div aria-live="polite">
          <h5>{summary && !live && (simulated ? "Simulated · " : "Sample · ")}{title}</h5>
          <p>{explanation}</p>
          {!summary && readings && <small>Ask someone there to share what they see.</small>}
          {summary?.level === "busy" && place.busyTip && <p>{place.busyTip}</p>}
          {counts && summary && !simulated && <small>
            {summary.total} {summary.total === 1 ? "report" : "reports"}
            {reportedLevels.length > 1 && " · " + reportedLevels
              .map((level) => `${counts[level]} ${crowdAreas.levels[level].label.toLowerCase()}`).join(" · ")}
            {observedAt !== undefined && ` · Last reported at ${reportTime.format(observedAt)} SGT`}
          </small>}
        </div>
        {live && <details key={area} className="cv-crowd-report">
          <summary>Report crowding</summary>
          <small>Share what you see at {place.name}. Each person’s latest report counts for 30 minutes.</small>
          <div className="cv-crowd-actions" role="group" aria-label="Report crowd level">
            {levels.map((level) => <button key={level} type="button" className="cv-btn-secondary cv-crowd-choice" disabled={saving}
              aria-pressed={myLevel === level} onClick={() => void report(level)}>
              <span>{crowdAreas.levels[level].label}</span>
              <small>{crowdAreas.levels[level].guide}</small>
            </button>)}
          </div>
          {myLevel && <button type="button" className="cv-journey-text-button" disabled={saving}
            onClick={() => void report(null)}>Clear my report</button>}
          {saveError && <p role="alert">{saveError}</p>}
        </details>}
        <div className="cv-crowd-context">
          <section aria-label="Live and usual crowd levels">
            <h6>Live and usual crowd levels</h6>
            <p>Use <strong>Live</strong> for a current reading when available. <strong>Popular times</strong> shows typical busy hours.</p>
            <a className="cv-area-map-link" href={mapUrl} target="_blank" rel="noopener noreferrer">Check {mapPlace} on Google Maps</a>
          </section>
          {nearbyEvent && <section aria-label="Nearby event">
            <h6>Nearby event</h6>
            <small>{nearbyEvent.timing} · {nearbyEvent.dates}</small>
            <p><strong>{nearbyEvent.name}</strong> at {nearbyEvent.venue}. {nearbyEvent.schedule}</p>
            <small>Extra foot traffic is possible during the event.</small>
            <a className="cv-area-map-link" href={nearbyEvent.source} target="_blank" rel="noopener noreferrer">Organiser’s schedule</a>
          </section>}
        </div>
      </>}
    </div>
  </article>;
}
