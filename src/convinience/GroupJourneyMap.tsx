import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import points from "./journeyPoints.json";
import mrtNetwork from "./mrtNetwork.json";
import { routeToMeetingPoint, stationExit } from "./rendezvous";
import type { ConfirmedMeetupView, MapParticipant } from "./contract";

type Coordinate = [number, number];
type Journey = {
  paths: Coordinate[][];
  pathModes: string[];
  legs: { mode: string; instruction: string; minutes: number | null }[];
  minutes: number;
  fare: number | null;
  arrival: string | null;
};
type JourneyReply = { journey: Journey | null; reason?: "not_configured" | "auth_failed" | "no_route" | "provider_unavailable" };
type RouteRequest = { start: string; end: string; date: string; departure: string };

const coordinates: Record<string, Coordinate | undefined> = Object.fromEntries(
  Object.entries(points).map(([id, [lat, lng]]) => [id, [lat, lng]]),
);
const mrtOrigins = new Map<string, Coordinate>(Object.entries(mrtNetwork.stations)
  .map(([name, { point: [lat, lng] }]) => [name.toLowerCase(), [lat, lng]]));
const colors = ["#1a6654", "#9f4564", "#2c5f9c", "#8e531b", "#694b8c", "#45576a"];
const source = '<img src="https://www.onemap.gov.sg/web-assets/images/logo/om_logo.png" width="20" height="20" alt=""> <a href="https://www.onemap.gov.sg/" target="_blank" rel="noopener noreferrer">OneMap</a> © contributors | <a href="https://www.sla.gov.sg/" target="_blank" rel="noopener noreferrer">Singapore Land Authority</a>';
const fare = new Intl.NumberFormat("en-SG", { style: "currency", currency: "SGD" });
const journeyKey = (start: string, departure: string) => `${start}|${departure}`;

function leaveBy(time: string, minutes: number) {
  const [h, m] = time.split(":").map(Number);
  const departure = h * 60 + m - minutes - 5;
  if (departure < 0) return "Previous day";
  return [Math.floor(departure / 60), departure % 60].map((part) => String(part).padStart(2, "0")).join(":") + " SGT";
}

function markerIcon(label: string, color: string, meetup = false, offset = 0) {
  const element = document.createElement("span");
  element.className = meetup ? "cv-journey-pin cv-journey-meetup" : "cv-journey-pin";
  element.style.backgroundColor = color;
  element.textContent = label;
  const size = meetup ? 38 : 32;
  return L.divIcon({ className: "cv-journey-marker", html: element, iconSize: [size, size], iconAnchor: [size / 2 - offset, size / 2] });
}

function initialsFor(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
}

function routeUnavailable(reason: JourneyReply["reason"]) {
  if (reason === "not_configured" || reason === "auth_failed") return "OneMap routing needs to be connected.";
  if (reason === "no_route") return "OneMap found no route for this departure.";
  return "OneMap route details are temporarily unavailable.";
}

export function GroupJourneyMap({ travel, participants, meetingDate, sharingControls }: {
  travel: ConfirmedMeetupView;
  participants: MapParticipant[];
  meetingDate?: string;
  sharingControls?: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>(null);
  const overlay = useRef<L.LayerGroup>(null);
  const routeLayers = useRef(new Map<string, L.Polyline[]>());
  const [selected, setSelected] = useState<string>();
  const [hidden, setHidden] = useState<string[]>([]);
  const [solo, setSolo] = useState<string>();
  const [results, setResults] = useState<Record<string, JourneyReply>>({});
  const [tilesUnavailable, setTilesUnavailable] = useState(false);
  const exit = stationExit(travel);
  const end = exit ? "dhoby-exit-a" : travel.venueId;
  const destination = coordinates[end];
  const datedRoutes = Boolean(meetingDate && destination && travel.scenarioId === "normal_evening");
  const members = participants.flatMap((person, index) => {
    const start = person.startingArea.toLowerCase();
    const point = mrtOrigins.get(start);
    if (!point) return [];
    const guestSlot = /^guest-(\d+)$/.exec(person.id)?.[1];
    const colorIndex = person.id === "host" ? 0 : guestSlot === undefined ? index : Number(guestSlot) + 1;
    const estimate = travel.participantCards.find((card) => card.participantId === person.id);
    const sampleDeparture = estimate?.journeyMinutes == null ? "" : leaveBy(travel.meetingTime, estimate.journeyMinutes).split(" ")[0];
    const departure = person.leaveBy ?? sampleDeparture;
    return [{ ...person, point, start, color: colors[colorIndex % colors.length],
      estimate, departure }];
  });
  const requests = datedRoutes && meetingDate
    ? members.filter(({ departure }) => /^\d\d:\d\d$/.test(departure))
      .map(({ start, departure }) => ({ start, end, date: meetingDate, departure }))
    : [];
  const requestKey = JSON.stringify([...new Map(requests.map((item) => [journeyKey(item.start, item.departure), item])).values()]);
  useEffect(() => {
    const controller = new AbortController();
    const pending = JSON.parse(requestKey) as RouteRequest[];
    setResults({});
    for (const request of pending) {
      const params = new URLSearchParams({ ...request });
      void fetch("/api/group-journey?" + params, { signal: controller.signal })
        .then((response) => response.ok ? response.json() as Promise<JourneyReply> : { journey: null })
        .catch((): JourneyReply => ({ journey: null, reason: "provider_unavailable" }))
        .then((result) => {
          if (!controller.signal.aborted) setResults((previous) => ({
            ...previous, [journeyKey(request.start, request.departure)]: result,
          }));
        });
    }
    return () => controller.abort();
  }, [requestKey]);

  useEffect(() => {
    const target = container.current;
    if (!target) return;
    const instance = L.map(target, { scrollWheelZoom: false, minZoom: 11, maxZoom: 19 })
      .setView([1.31, 103.83], 12);
    const tiles = L.tileLayer("https://www.onemap.gov.sg/maps/tiles/GreyLite/{z}/{x}/{y}.png", {
      attribution: source, maxZoom: 19,
    }).addTo(instance);
    tiles.on("tileerror", () => setTilesUnavailable(true));
    tiles.on("load", () => {
      if (target.querySelector(".leaflet-tile-loaded")) setTilesUnavailable(false);
    });
    map.current = instance;
    overlay.current = L.layerGroup().addTo(instance);
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(target);
    return () => {
      observer.disconnect();
      overlay.current = null;
      map.current = null;
      instance.remove();
    };
  }, []);

  const markerKey = JSON.stringify(members.map(({ id, name, point, color, start, departure }) =>
    ({ id, name, point, color, start, departure })));
  const soloVisible = members.some((person) => person.id === solo) ? solo : undefined;
  const visible = useMemo(() => (JSON.parse(markerKey) as {
    id: string; name: string; point: Coordinate; color: string; start: string; departure: string;
  }[]).filter((person) => soloVisible ? person.id === soloVisible : !hidden.includes(person.id)), [markerKey, hidden, soloVisible]);
  const currentId = visible.find((person) => person.id === selected)?.id ?? visible[0]?.id;
  const current = members.find((person) => person.id === currentId);
  const activeRoute = current ? results[journeyKey(current.start, current.departure)] : undefined;
  const activeJourney = activeRoute?.journey;
  const checkingRoute = Boolean(datedRoutes && current?.departure.match(/^\d\d:\d\d$/) && !activeRoute);
  const keepInView = useRef<L.LatLngBounds>(null);
  const destinationName = travel.venueName;

  useEffect(() => {
    if (!map.current || !overlay.current || !destination) return;
    const layers = overlay.current.clearLayers();
    routeLayers.current.clear();
    const bounds = L.latLngBounds([destination]);
    const meetupLabel = document.createElement("span");
    meetupLabel.textContent = destinationName;
    L.marker(destination, {
      icon: markerIcon("★", "#C9A24B", true), title: destinationName, zIndexOffset: 1000,
    }).bindTooltip(meetupLabel, { direction: "top", offset: [0, -18] }).addTo(layers);
    const groupByPoint = new Map<string, typeof visible>();
    for (const person of visible) {
      const key = person.point.join(",");
      groupByPoint.set(key, [...groupByPoint.get(key) ?? [], person]);
    }
    for (const group of groupByPoint.values()) {
      group.forEach((person, index) => {
        const offset = (index - (group.length - 1) / 2) * 32;
        L.marker(person.point, { icon: markerIcon(initialsFor(person.name), person.color, false, offset), title: person.name })
          .on("click", () => setSelected(person.id)).addTo(layers);
        bounds.extend(person.point);
        const journey = results[journeyKey(person.start, person.departure)]?.journey;
        for (const [index, path] of (journey?.paths ?? []).entries()) {
          const walk = journey?.pathModes?.[index] === "Walk";
          const line = L.polyline(path, { color: person.color, weight: 5, opacity: .7, dashArray: walk ? "3 7" : undefined })
            .on("click", () => setSelected(person.id)).addTo(layers);
          const lines = routeLayers.current.get(person.id) ?? [];
          routeLayers.current.set(person.id, [...lines, line]);
          bounds.extend(line.getBounds());
        }
      });
    }
    keepInView.current = bounds;
    map.current.fitBounds(bounds, { maxZoom: 15, padding: [52, 34] });
  }, [destination, destinationName, results, visible]);

  useEffect(() => {
    for (const [id, lines] of routeLayers.current) {
      for (const line of lines) {
        const active = id === current?.id;
        line.setStyle({ weight: active ? 6 : 4, opacity: active ? .95 : .45 });
        if (active) line.bringToFront();
      }
    }
  }, [current?.id, results, visible]);

  if (!destination) return null;
  const simpleDuration = current?.estimate?.journeyMinutes;
  const estimateMinutes = activeJourney?.minutes ?? simpleDuration;
  const departure = current?.leaveBy ? current.leaveBy + " SGT"
    : simpleDuration != null ? leaveBy(travel.meetingTime, simpleDuration) : undefined;

  function fitTrips() {
    if (keepInView.current) map.current?.fitBounds(keepInView.current, { maxZoom: 15, padding: [52, 34] });
  }

  return <section id="cv-group-journey" tabIndex={-1} className="cv-journey-map" aria-labelledby="cv-journey-map-title">
    <header className="cv-journey-map-heading">
      <div>
        <h3 id="cv-journey-map-title">Group journey map</h3>
        <p>{travel.venueName} · <time>{travel.meetingTime} SGT</time></p>
      </div>
      <button className="cv-btn-secondary" type="button" onClick={fitTrips}>Fit trips</button>
    </header>
    <div ref={container} className="cv-journey-map-canvas" aria-label="Interactive OneMap of shared departure stations and the confirmed meetup" />
    <div className="cv-journey-map-body">
      {tilesUnavailable && <p role="status">Map tiles are temporarily unavailable. Your trip details are below.</p>}
      {sharingControls}
      <div className="cv-journey-list-heading">
        <h4>Starting stations</h4>
        {members.length > 1 && (soloVisible || visible.length < members.length) && <button type="button" className="cv-journey-text-button" onClick={() => {
          setSolo(undefined);
          setHidden([]);
        }}>Show all</button>}
      </div>
      {members.length ? <ul className="cv-journey-map-legend" aria-label="Map participants">
        {members.map((person) => {
          const shown = visible.some((entry) => entry.id === person.id);
          return <li key={person.id}>
            <button type="button" className="cv-journey-person" aria-pressed={current?.id === person.id} onClick={() => {
              if (soloVisible) setSolo(person.id);
              setHidden((list) => list.filter((id) => id !== person.id));
              setSelected(person.id);
            }}>
              <span className="cv-journey-avatar" style={{ backgroundColor: person.color }} aria-hidden="true">{initialsFor(person.name)}</span>
              <span><strong>{person.name}</strong><small>{person.startingArea}</small></span>
            </button>
            {!soloVisible && members.length > 1 && <label>
              <input type="checkbox" checked={shown} onChange={() => setHidden((list) =>
                shown ? [...list, person.id] : list.filter((id) => id !== person.id))} />
              <span className="cv-map-sr-only">Show {person.name} on map</span>
            </label>}
          </li>;
        })}
      </ul> : <p>Shared starting stations will appear here.</p>}
      {members.length > 0 && !visible.length && <p>Turn on a starting station to see its journey.</p>}
      {current && <div className="cv-journey-detail" aria-live="polite">
        <div className="cv-journey-list-heading">
          <h4>{current.name} · {current.startingArea}</h4>
          {members.length > 1 && <button type="button" className="cv-journey-text-button" aria-pressed={Boolean(soloVisible)}
            onClick={() => setSolo(soloVisible ? undefined : current.id)}>{soloVisible ? "Exit solo view" : "Focus this trip"}</button>}
        </div>
        <dl className="cv-journey-metrics">
          <div><dt>Journey</dt><dd>{estimateMinutes == null ? "Unavailable" : `${estimateMinutes} min`}</dd></div>
          <div><dt>{activeJourney ? "Route checked for" : "Estimated leave-by"}</dt>
            <dd>{activeJourney ? current.departure + " SGT" : departure ?? "Unavailable"}</dd></div>
          <div><dt>Estimated fare</dt><dd>{activeJourney?.fare == null ? "Unavailable" : fare.format(activeJourney.fare)}</dd></div>
        </dl>
        {activeJourney ? <>
          <p>OneMap estimate{activeJourney.arrival && ` · Arrival ${activeJourney.arrival} SGT`}
            {activeJourney.arrival && activeJourney.arrival > travel.meetingTime && " · After the meetup time"}</p>
          {activeJourney.legs.length > 0 && <ol className="cv-journey-steps">
            {activeJourney.legs.map((leg, index) => <li key={index}>
              <strong>{leg.mode}</strong> {leg.instruction}{leg.minutes != null && ` · ${leg.minutes} min`}
            </li>)}
          </ol>}
          {!activeJourney.paths.length && <p>The route was found. Map lines are unavailable.</p>}
        </> : <>
          {current.estimate && <p>{routeToMeetingPoint(current.estimate.lineSummary, exit)}</p>}
          <p>{checkingRoute ? "Checking OneMap…"
            : travel.scenarioId !== "normal_evening" ? "Disruption simulation · sample estimate"
              : !meetingDate ? "Sample estimate · choose a dated outing for OneMap routes."
                : routeUnavailable(activeRoute?.reason)}</p>
        </>}
        <a href={"https://www.google.com/maps/dir/?" + new URLSearchParams({
          api: "1", travelmode: "transit", origin: current.point.join(","), destination: destination.join(","),
        })} target="_blank" rel="noopener noreferrer">Open transit directions</a>
      </div>}
    </div>
  </section>;
}
