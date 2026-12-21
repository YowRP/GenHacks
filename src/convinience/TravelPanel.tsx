import { lazy, Suspense, useEffect, useState } from "react";
import { TrainFront, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { TravelOverview, jumpTo } from "./TravelOverview";
import { SingaporeRailMapLink } from "./RailDisruptionMap";
import { SampleWeather } from "./WeatherReport";
import { LiveTravel } from "./LiveTravel";
import { routeToMeetingPoint, stationExit } from "./rendezvous";
import type { MeetupLink } from "./meetupApi";
import type { ConfirmedMeetupView, MapParticipant, ParticipantLiveCard, ParticipantPrivateInput, ScenarioId } from "./contract";

const GroupJourneyMap = lazy(() => import("./GroupJourneyMap").then(({ GroupJourneyMap }) => ({ default: GroupJourneyMap })));

function delayedEta(backupEta: string, savings: number) {
  const [hours, minutes] = backupEta.split(":").map(Number);
  const total = hours * 60 + minutes + savings;
  return [Math.floor(total / 60), total % 60].map((value) => String(value).padStart(2, "0")).join(":");
}

function RouteComparison({ person, meetingTime, exit }: {
  person: ParticipantLiveCard; meetingTime: string; exit: ReturnType<typeof stationExit>;
}) {
  const backupEta = person.shareLiveEta ? person.backupEta : null;
  const currentEta = person.usingBackupRoute && backupEta ? delayedEta(backupEta, person.backupSavesMinutes) : person.eta;
  return (
    <li>
      <strong>{person.name}</strong>
      <div className="cv-route-comparison">
        <span><strong>{person.usingBackupRoute ? "Disrupted ETA" : "Current ETA"}</strong>
          {currentEta ? `${currentEta} SGT · ${currentEta <= meetingTime ? "On time" : "Late risk"}` : "ETA private"}
        </span>
        <span><strong>{person.usingBackupRoute ? "Selected backup ETA" : "Backup ETA"}</strong>
          {backupEta ? `${backupEta} SGT · ${backupEta <= meetingTime ? "On time" : "Late risk"}`
            : person.backupRouteSummary ? "ETA private" : "No backup available"}
        </span>
      </div>
      {person.backupRouteSummary && <p>
        {routeToMeetingPoint(person.backupRouteSummary, exit)}
        {person.backupSavesMinutes > 0 && <> · Saves <strong>{person.backupSavesMinutes} min</strong></>}
      </p>}
    </li>
  );
}

export function TravelPanel({ travel, participants, pending, updateTravel, overviewParticipants = participants,
  mapParticipants, meetingDate, meetupLink, planActions, children }: {
  travel: ConfirmedMeetupView;
  participants: ParticipantPrivateInput[];
  pending: boolean;
  overviewParticipants?: ParticipantPrivateInput[];
  mapParticipants?: MapParticipant[];
  meetingDate?: string;
  meetupLink?: MeetupLink;
  planActions?: ReactNode;
  children?: ReactNode;
  updateTravel: (scenario: ScenarioId, useBackupRoute?: boolean) => Promise<void>;
}) {
  const affected = travel.participantCards.filter((person) => person.isDisrupted);
  const canSelectBackup = affected.some((person) => person.backupRouteSummary && !person.usingBackupRoute);
  const route = affected.find((person) => person.backupRouteSummary);
  const disruption = travel.disruptionAlert;
  const exit = stationExit(travel);
  const [overview, setOverview] = useState(travel);
  useEffect(() => {
    let active = true;
    if (overviewParticipants === participants) {
      setOverview(travel);
    } else {
      void import("../demo/engine.js").then(({ computeConfirmedMeetup }) => {
        if (active) setOverview({ ...computeConfirmedMeetup({
          venueId: travel.venueId, meetingTime: travel.meetingTime, participants: overviewParticipants,
          scenarioId: travel.scenarioId, useBackupRoute: travel.participantCards.some((person) => person.usingBackupRoute),
        }) as ConfirmedMeetupView, venueName: travel.venueName });
      });
    }
    return () => { active = false; };
  }, [travel, participants, overviewParticipants]);

  return (
    <div className="cv-travel-panel">
      <section className={"cv-simulation" + (disruption.active ? " is-active" : "")} aria-label="MRT simulation">
        <TrainFront size={27} aria-hidden="true"/>
        <div role="status">
          <strong>{!disruption.active ? "What if a train is delayed?" : route?.usingBackupRoute ? "Backup selected · simulation" : "Simulated Circle Line delay"}</strong>
          <p>{!disruption.active ? "Try an 18-minute delay without changing the meetup."
            : !route ? "No change to these journeys in this example."
              : <>{route.name} · {route.usingBackupRoute ? "Saving" : "Save"} {route.backupSavesMinutes} min via Buona Vista.
                {route.shareLiveEta && route.backupEta && <> Backup ETA <b>{route.backupEta} SGT</b>.</>}</>}</p>
        </div>
        {!disruption.active ? <button className="cv-btn-secondary" disabled={pending}
          onClick={() => void updateTravel("rain_mrt_disruption")}>Try a disruption example</button> : <>
          {canSelectBackup && <button className="cv-btn-primary" disabled={pending}
            onClick={() => void updateTravel("rain_mrt_disruption", true)}>Use backup route</button>}
          <button className="cv-btn-secondary" disabled={pending}
            onClick={() => void updateTravel("normal_evening")}><RotateCcw size={16}/>End simulation</button>
        </>}
      </section>
      <Suspense fallback={<div className="cv-journey-map cv-journey-map-loading" role="status">Loading the group journey map…</div>}>
        <GroupJourneyMap travel={travel} participants={mapParticipants ?? participants}
          meetingDate={meetingDate} sharingControls={children} focusOnMount={false} />
      </Suspense>
      <div className="cv-card cv-travel-support">
        <TravelOverview travel={overview} participants={overviewParticipants} exit={exit} meetingDate={meetingDate} meetupLink={meetupLink} />
        {planActions}
        <div className="cv-map-actions">
          <SingaporeRailMapLink />

        </div>
      </div>
      <LiveTravel key={travel.venueId} travel={travel} participants={participants} />
      <details className="cv-details" open={disruption.active || undefined}>
        <summary>Disruption demo and sample routes</summary>
        {disruption.active && (
          <section className="cv-disruption-warning" aria-labelledby="cv-simulated-disruption">
            <h3 id="cv-simulated-disruption">Simulated MRT disruption</h3>
            <p><strong>Affected segment</strong> · {disruption.affectedLine} · {disruption.segment}</p>
            {affected.length ? (
              <ul className="cv-travel-arrivals" aria-label="Simulated travel estimates">
                {affected.map((person) => <RouteComparison key={person.participantId} person={person} meetingTime={travel.meetingTime} exit={exit} />)}
              </ul>
            ) : <p>This disruption doesn’t affect the routes shown.</p>}
            <p><a href="#cv-real-map" onClick={jumpTo}>View real map and directions</a></p>
            {route?.usingBackupRoute && travel.participantCards.some(person => person.statusBadge === "Late risk") &&
              <p>There’s still a risk of arriving late.</p>}
          </section>
        )}
        <SampleWeather disrupted={disruption.active} banner={travel.weatherBanner} />
        <ul className="cv-travel-arrivals" aria-label="Sample routes and estimated arrivals" aria-live="polite">
          {travel.participantCards.map((person) => (
            <li key={person.participantId}>
              <strong>{person.name}</strong> · {person.eta ? `ETA ${person.eta} SGT` : "ETA private"} · {person.statusBadge}
              <div>{routeToMeetingPoint(person.lineSummary, exit)}</div>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
