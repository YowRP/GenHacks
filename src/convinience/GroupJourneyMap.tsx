import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import points from "./journeyPoints.json";
import mrtNetwork from "./mrtNetwork.json";
import singaporeOverview from "./singaporeOverview.json";
import { ARRIVAL_BUFFER_MINUTES } from "./departure";
import { validTime } from "./meetupApi";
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
type MapView = "journeys" | "street";
type RouteStroke = { casing: L.Polyline; line: L.Polyline; walk: boolean };
type DrawnRoute = { journey: Journey; strokes: RouteStroke[] };
type Origin = { id: string; name: string; station: string; point: Coordinate; color: string; start: string; departure: string };

const coordinates: Record<string, Coordinate | undefined> = Object.fromEntries(
  Object.entries(points).map(([id, [lat, lng]]) => [id, [lat, lng]]),
);
const mrtOrigins = new Map<string, Coordinate>(Object.entries(mrtNetwork.stations)
  .map(([name, { point: [lat, lng] }]) => [name.toLowerCase(), [lat, lng]]));
const colors = ["#1a6654", "#9f4564", "#2c5f9c", "#8e531b", "#694b8c", "#45576a"];
const source = '<img src="https://www.onemap.gov.sg/web-assets/images/logo/om_logo.png" width="20" height="20" alt=""> <a href="https://www.onemap.gov.sg/" target="_blank" rel="noopener noreferrer">OneMap</a> © contributors | <a href="https://www.sla.gov.sg/" target="_blank" rel="noopener noreferrer">Singapore Land Authority</a>';
const fare = new Intl.NumberFormat("en-SG", { style: "currency", currency: "SGD" });
const journeyKey = (start: string, departure: string) => `${start}|${departure}`;
const railGuide = Object.values(mrtNetwork.services).map((line) => line.flatMap((name) => {
  const point = mrtOrigins.get(name.toLowerCase());
  return point ? [point] : [];
}));

function fitGroupBounds(map: L.Map, bounds: L.LatLngBounds, motion = false) {
  const horizontal = map.getSize().x < 450 ? 67 : 80;
  const options: L.FitBoundsOptions = {
    maxZoom: 15, paddingTopLeft: [horizontal, 75], paddingBottomRight: [horizontal, 65],
  };
  if (motion && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    map.flyToBounds(bounds, { ...options, duration: .58 });
  } else {
    map.fitBounds(bounds, { ...options, animate: false });
  }
}

function traceJourney(map: L.Map, journey: Journey) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !journey.paths.length) return;
  const layer = L.layerGroup().addTo(map);
  const strokes = journey.paths.flatMap((path) => {
    const element = L.polyline(path, {
      pane: "journeyTrace", interactive: false, color: "#fff1c8", weight: 3, noClip: true,
    }).addTo(layer).getElement();
    return element instanceof SVGPathElement ? [{ element, length: Math.max(1, element.getTotalLength()) }] : [];
  });
  const length = strokes.reduce((sum, stroke) => sum + stroke.length, 0);
  let delay = 0;
  for (const stroke of strokes) {
    const duration = 140 + 650 * stroke.length / length;
    stroke.element.setAttribute("pathLength", "1");
    stroke.element.setAttribute("stroke-dasharray", "0.26 1");
    stroke.element.animate([
      { strokeDashoffset: "0.26", opacity: 0 },
      { opacity: 1, offset: .16 },
      { opacity: 1, offset: .84 },
      { strokeDashoffset: "-1", opacity: 0 },
    ], { duration, delay, fill: "both" });
    delay += duration * .78;
  }
  const done = window.setTimeout(() => layer.remove(), delay + 200);
  return () => { window.clearTimeout(done); layer.remove(); };
}

function addOverviewLayer(map: L.Map) {
  const renderer = L.canvas({ padding: .4, pane: "journeyOverview" });
  const land = L.polygon(singaporeOverview.land as Coordinate[][][], {
    renderer, interactive: false, color: "#e9e1cd", weight: .55,
    fillColor: "#f6efde", fillOpacity: 1, attribution: source,
  });
  const guide = L.polyline(railGuide, {
    renderer, interactive: false, color: "#829889", weight: 1.6, opacity: .35,
  });
  return L.layerGroup([land, guide]).addTo(map);
}

function leaveBy(time: string, minutes: number) {
  const [h, m] = time.split(":").map(Number);
  const departure = h * 60 + m - minutes - ARRIVAL_BUFFER_MINUTES;
  if (departure < 0) return "Previous day";
  return [Math.floor(departure / 60), departure % 60].map((part) => String(part).padStart(2, "0")).join(":") + " SGT";
}

function markerIcon(label: string, color: string, meetup = false, offset = 0, delay = 0) {
  const element = document.createElement("span");
  element.className = meetup ? "cv-journey-pin cv-journey-meetup" : "cv-journey-pin";
  element.style.backgroundColor = color;
  element.style.setProperty("--cv-pin-color", color);
  element.style.setProperty("--cv-pin-delay", `${delay}ms`);
  element.textContent = label;
  const size = meetup ? 38 : 32;
  return L.divIcon({ className: "cv-journey-marker", html: element, iconSize: [size, size], iconAnchor: [size / 2 - offset, size / 2] });
}

function initialsFor(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
}

function stationLabel(group: Origin[]) {
  const label = document.createElement("span");
  const names = document.createElement("strong");
  const station = document.createElement("span");
  const extra = group.length > 2 ? ` +${group.length - 2}` : "";
  names.textContent = group.slice(0, 2).map(({ name }) => name).join(" · ") + extra;
  station.textContent = group[0].station + " MRT";
  label.append(names, station);
  return label;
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
  const heading = useRef<HTMLHeadingElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>(null);
  const overlays = useRef<{ pins: L.LayerGroup; routes: L.LayerGroup }>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const routeLayers = useRef(new Map<string, DrawnRoute>());
  const keepInView = useRef<L.LatLngBounds>(null);
  const fittedPins = useRef<{ destination: Coordinate; origins: Origin[] }>(null);
  const fittedJourneyBounds = useRef(false);
  const mapExplored = useRef(false);
  const animateNextFit = useRef(false);
  const [view, setView] = useState<MapView>("journeys");
  const [selected, setSelected] = useState<string>();
  const [hidden, setHidden] = useState<string[]>([]);
  const [solo, setSolo] = useState<string>();
  const [results, setResults] = useState<Record<string, JourneyReply>>({});
  const [departureOverrides, setDepartureOverrides] = useState<Record<string, string>>({});
  const [routeRefresh, setRouteRefresh] = useState(0);
  const [tilesUnavailable, setTilesUnavailable] = useState(false);
  const exit = stationExit(travel);
  const end = exit ? "dhoby-exit-a" : travel.venueId;
  const destination = coordinates[end];
  useEffect(() => { heading.current?.focus(); }, []);
  const datedRoutes = Boolean(meetingDate && destination && travel.scenarioId === "normal_evening");
  const members = participants.flatMap((person, index) => {
    const start = person.startingArea.toLowerCase();
    const point = mrtOrigins.get(start);
    if (!point) return [];
    const guestSlot = /^guest-(\d+)$/.exec(person.id)?.[1];
    const colorIndex = person.id === "host" ? 0 : guestSlot === undefined ? index : Number(guestSlot) + 1;
    const estimate = travel.participantCards.find((card) => card.participantId === person.id);
    const sampleDeparture = estimate?.journeyMinutes == null ? "" : leaveBy(travel.meetingTime, estimate.journeyMinutes).split(" ")[0];
    const plannedDeparture = person.leaveBy ?? sampleDeparture;
    const departure = (datedRoutes && departureOverrides[person.id]) || plannedDeparture;
    return [{ ...person, point, start, color: colors[colorIndex % colors.length],
      estimate, departure, plannedDeparture }];
  });
  const requests = datedRoutes && meetingDate
    ? members.filter(({ departure }) => validTime.test(departure))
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
  }, [requestKey, routeRefresh]);

  useEffect(() => {
    const target = container.current;
    if (!target) return;
    const instance = L.map(target, {
      scrollWheelZoom: false, minZoom: 9, maxZoom: 19, zoomControl: false, zoomSnap: .5,
      zoomAnimation: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      maxBounds: [[1.12, 103.54], [1.51, 104.12]], maxBoundsViscosity: .6,
    })
      .setView([1.31, 103.83], 12);
    instance.createPane("journeyOverview").style.zIndex = "240";
    instance.createPane("journeyTrace").style.zIndex = "440";
    L.control.zoom({ position: "topright" }).addTo(instance);
    map.current = instance;
    overlays.current = { pins: L.layerGroup().addTo(instance), routes: L.layerGroup().addTo(instance) };
    const noteInteraction = () => { mapExplored.current = true; };
    target.addEventListener("pointerdown", noteInteraction);
    target.addEventListener("keydown", noteInteraction);
    let size = instance.getSize();
    const observer = new ResizeObserver(() => {
      const nextSize = L.point(target.clientWidth, target.clientHeight);
      if (nextSize.equals(size)) return;
      size = nextSize;
      instance.invalidateSize({ animate: false, pan: false, debounceMoveend: true });
      if (keepInView.current && !mapExplored.current) fitGroupBounds(instance, keepInView.current);
    });
    observer.observe(target);
    return () => {
      observer.disconnect();
      target.removeEventListener("pointerdown", noteInteraction);
      target.removeEventListener("keydown", noteInteraction);
      overlays.current = null;
      map.current = null;
      fittedPins.current = null;
      routeLayers.current.clear();
      instance.remove();
    };
  }, []);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    setTilesUnavailable(false);
    if (view === "journeys") {
      const overview = addOverviewLayer(instance);
      return () => { overview.remove(); };
    }
    const streets = L.tileLayer("https://www.onemap.gov.sg/maps/tiles/Default/{z}/{x}/{y}.png", {
      attribution: source, minNativeZoom: 11, maxNativeZoom: 19,
    }).addTo(instance);
    streets.on("tileerror", () => setTilesUnavailable(true));
    streets.on("tileload", () => setTilesUnavailable(false));
    return () => { streets.off().remove(); };
  }, [view]);

  const markerKey = JSON.stringify(members.map(({ id, name, startingArea, point, color, start, departure }) =>
    ({ id, name, station: startingArea, point, color, start, departure })));
  const soloVisible = members.some((person) => person.id === solo) ? solo : undefined;
  const visible = useMemo(() => (JSON.parse(markerKey) as Origin[])
    .filter((person) => soloVisible ? person.id === soloVisible : !hidden.includes(person.id)), [markerKey, hidden, soloVisible]);
  const currentId = visible.find((person) => person.id === selected)?.id ?? visible[0]?.id;
  const current = members.find((person) => person.id === currentId);
  const activeRoute = current ? results[journeyKey(current.start, current.departure)] : undefined;
  const activeJourney = activeRoute?.journey;
  const checkingRoute = Boolean(datedRoutes && current?.departure.match(/^\d\d:\d\d$/) && !activeRoute);
  const destinationName = travel.venueName;

  useEffect(() => {
    if (!overlays.current || !destination) return;
    const layers = overlays.current.pins.clearLayers();
    markers.current.clear();
    const meetupLabel = document.createElement("span");
    meetupLabel.textContent = "Meet here";
    L.marker(destination, {
      icon: markerIcon("★", "#C9A24B", true), title: destinationName, zIndexOffset: 1000,
    }).bindTooltip(meetupLabel, {
      direction: "top", offset: [0, -20], permanent: true, className: "cv-map-meet-label", opacity: 1,
    }).addTo(layers);
    const groupByPoint = new Map<string, typeof visible>();
    for (const person of visible) {
      const key = person.point.join(",");
      groupByPoint.set(key, [...groupByPoint.get(key) ?? [], person]);
    }
    let pinDelay = 50;
    for (const group of groupByPoint.values()) {
      const nearMeetup = (map.current?.distance(group[0].point, destination) ?? Infinity) < 300;
      L.tooltip({
        direction: nearMeetup ? "bottom" : "top", offset: [0, nearMeetup ? 19 : -19],
        permanent: true, className: "cv-map-origin-label", opacity: 1,
      })
        .setLatLng(group[0].point).setContent(stationLabel(group)).addTo(layers);
      group.forEach((person, index) => {
        const offset = (index - (group.length - 1) / 2) * 32;
        const marker = L.marker(person.point, {
          icon: markerIcon(initialsFor(person.name), person.color, false, offset, pinDelay), title: `${person.name} · ${person.station} MRT`,
        })
          .on("click", () => setSelected(person.id)).addTo(layers);
        markers.current.set(person.id, marker);
        pinDelay += 45;
      });
    }
  }, [destination, destinationName, visible]);

  useEffect(() => {
    if (!map.current || !overlays.current || !destination) return;
    const instance = map.current;
    const layers = overlays.current.routes;
    const journeys = new Map(visible.map((person) => [person.id, results[journeyKey(person.start, person.departure)]?.journey]));
    for (const [id, route] of routeLayers.current) {
      if (journeys.get(id) === route.journey) continue;
      for (const { casing, line } of route.strokes) {
        layers.removeLayer(casing);
        layers.removeLayer(line);
      }
      routeLayers.current.delete(id);
    }
    const bounds = L.latLngBounds([destination]);
    for (const person of visible) {
      bounds.extend(person.point);
      const journey = journeys.get(person.id);
      if (!journey) continue;
      const drawn = routeLayers.current.get(person.id);
      const strokes = drawn?.strokes ?? journey.paths.map((path, index) => {
        const walk = journey.pathModes[index] === "Walk";
        const dashArray = walk ? "2 8" : undefined;
        const className = "cv-journey-stroke";
        const casing = L.polyline(path, { interactive: false, color: "#fffdf5", weight: 9, opacity: .94, dashArray, className })
          .addTo(layers);
        const line = L.polyline(path, { color: person.color, weight: 5, opacity: .85, dashArray, className })
          .on("click", () => setSelected(person.id)).addTo(layers);
        return { casing, line, walk };
      });
      if (!drawn) routeLayers.current.set(person.id, { journey, strokes });
      for (const { line } of strokes) bounds.extend(line.getBounds());
    }
    keepInView.current = bounds;
    if (fittedPins.current?.origins !== visible || fittedPins.current.destination !== destination) {
      fitGroupBounds(instance, bounds, animateNextFit.current);
      fittedPins.current = { destination, origins: visible };
      fittedJourneyBounds.current = false;
      animateNextFit.current = false;
    }
    const routesSettled = visible.every(({ start, departure }) => !/^\d\d:\d\d$/.test(departure) || results[journeyKey(start, departure)]);
    if (!datedRoutes || !routesSettled) {
      fittedJourneyBounds.current = false;
    } else if (!fittedJourneyBounds.current) {
      fittedJourneyBounds.current = true;
      if (!mapExplored.current && !instance.getBounds().pad(-.1).contains(bounds)) {
        fitGroupBounds(instance, bounds, true);
      }
    }
  }, [datedRoutes, destination, results, visible]);

  useEffect(() => {
    for (const [id, marker] of markers.current) {
      const selected = id === currentId;
      marker.getElement()?.classList.toggle("cv-journey-marker-selected", selected);
      marker.setZIndexOffset(selected ? 500 : 0);
    }
    for (const [id, { strokes }] of routeLayers.current) {
      const active = id === currentId;
      for (const { casing, line, walk } of strokes) {
        const weight = walk ? (active ? 5 : 3) : (active ? 6 : 4);
        casing.setStyle({ weight: weight + 4, opacity: active ? .95 : .55 });
        line.setStyle({ weight, opacity: active ? 1 : .58 });
      }
    }
    for (const { casing, line } of routeLayers.current.get(currentId ?? "")?.strokes ?? []) {
      casing.bringToFront();
      line.bringToFront();
    }
  }, [currentId, destination, destinationName, results, visible]);

  useEffect(() => {
    if (map.current && activeJourney) return traceJourney(map.current, activeJourney);
  }, [activeJourney, currentId]);

  if (!destination) return null;
  const simpleDuration = current?.estimate?.journeyMinutes;
  const estimateMinutes = activeJourney?.minutes ?? simpleDuration;
  const departure = current?.leaveBy ? current.leaveBy + " SGT"
    : simpleDuration != null ? leaveBy(travel.meetingTime, simpleDuration) : undefined;
  const arrivesLate = Boolean(activeJourney?.arrival && activeJourney.arrival > travel.meetingTime);

  function fitTrips() {
    if (map.current && keepInView.current) {
      mapExplored.current = true;
      fitGroupBounds(map.current, keepInView.current, true);
    }
  }

  return <section id="cv-group-journey" tabIndex={-1} className="cv-journey-map" aria-labelledby="cv-journey-map-title">
    <header className="cv-journey-map-heading">
      <div>
        <h2 id="cv-journey-map-title" ref={heading} tabIndex={-1}>Group journey map</h2>
        <p>{travel.venueName} · <time>{travel.meetingTime} SGT</time> · {travel.mrtStation}</p>
      </div>
      <div className="cv-journey-map-toolbar">
        <div role="group" aria-label="Map view" className="cv-journey-view-toggle">
          <button type="button" aria-pressed={view === "journeys"} onClick={() => setView("journeys")}>Journeys</button>
          <button type="button" aria-pressed={view === "street"} onClick={() => setView("street")}>Street map</button>
        </div>
        <button className="cv-journey-text-button" type="button" onClick={fitTrips}>Fit trips</button>
      </div>
    </header>
    <div ref={container} className="cv-journey-map-canvas" data-map-view={view}
      aria-label="Interactive OneMap of shared departure stations and the confirmed meetup" />
    <div className="cv-journey-map-key" aria-label="Map legend">
      <span><i className="cv-journey-key-pin" aria-hidden="true" />Meetup</span>
      {visible.length > 0 && <span><i className="cv-journey-key-origin" aria-hidden="true" />Starting station</span>}
      {activeJourney?.paths.length ? <>
        <span><i className="cv-journey-key-transit" aria-hidden="true" />Train or bus</span>
        <span><i className="cv-journey-key-walk" aria-hidden="true" />Walk</span>
      </> : null}
      {view === "journeys" && <span><i className="cv-journey-key-guide" aria-hidden="true" />MRT network guide</span>}
    </div>
    <div className="cv-journey-map-body">
      {tilesUnavailable && <p role="status">Map tiles are temporarily unavailable. Your trip details are below.</p>}
      {sharingControls}
      <div className="cv-journey-list-heading">
        <h4>Starting stations</h4>
        {members.length > 1 && (soloVisible || visible.length < members.length) && <button type="button" className="cv-journey-text-button" onClick={() => {
          animateNextFit.current = true;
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
            onClick={() => {
              animateNextFit.current = true;
              setSolo(soloVisible ? undefined : current.id);
            }}>{soloVisible ? "Exit solo view" : "Focus this trip"}</button>}
        </div>
        <dl className="cv-journey-metrics">
          <div><dt>Journey</dt><dd>{estimateMinutes == null ? "Unavailable" : `${estimateMinutes} min`}</dd></div>
          <div><dt>{activeJourney ? "Route checked for" : "Estimated leave-by"}</dt>
            <dd>{activeJourney ? current.departure + " SGT" : departure ?? "Unavailable"}</dd></div>
          <div><dt>Estimated fare</dt><dd>{activeJourney?.fare == null ? "Unavailable" : fare.format(activeJourney.fare)}</dd></div>
        </dl>
        {activeJourney ? <>
          <p>OneMap estimate{activeJourney.arrival && ` · Arrival ${activeJourney.arrival} SGT`}</p>
          {arrivesLate && <p className="cv-journey-late"><strong>This trip arrives after the meetup.</strong> Try checking an earlier departure.</p>}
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
        {datedRoutes && <details className="cv-journey-departure" key={current.id}>
          <summary>Check a different departure time</summary>
          <form key={current.departure} onSubmit={(event) => {
            event.preventDefault();
            const time = new FormData(event.currentTarget).get("departure");
            if (typeof time === "string" && validTime.test(time)) {
              if (time === current.departure) setRouteRefresh((count) => count + 1);
              else setDepartureOverrides((previous) => ({ ...previous, [current.id]: time }));
            }
          }}>
            <label>Departure (SGT)<input required type="time" name="departure"
              defaultValue={validTime.test(current.departure) ? current.departure : ""} /></label>
            <button type="submit" className="cv-btn-secondary">Check route</button>
            {current.departure !== current.plannedDeparture && <button type="button" className="cv-journey-text-button"
              onClick={() => setDepartureOverrides((previous) => ({ ...previous, [current.id]: "" }))}>Use suggested time</button>}
          </form>
        </details>}
      </div>}
      {view === "journeys" && <small className="cv-journey-map-credit">
        Land outline adapted from <a href={singaporeOverview.source} target="_blank" rel="noreferrer">URA’s 2025 planning boundaries</a>
        {", accessed "}{singaporeOverview.accessed}{" · "}<a href="https://data.gov.sg/open-data-licence" target="_blank" rel="noreferrer">
          Singapore Open Data Licence
        </a>
      </small>}
    </div>
  </section>;
}
