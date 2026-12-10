import { useEffect, useState } from "react";
import { PlaceCredit } from "./OutingPlaces";
import outingOptions from "./outingOptions.json";
import { sharedPost } from "./meetupApi";
import type { GooglePlaceOption, MeetupLink, MeetupResult, QuickDietaryRequirement, QuickPlaceOption, QuickPlacesResult } from "./meetupApi";

const quickPlaceDate = new Intl.DateTimeFormat("en-SG", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Singapore" });
const priceLabel = new Intl.NumberFormat("en-SG", { maximumFractionDigits: 2 });
const dateLabel = (date: string) => quickPlaceDate.format(new Date(date + "T00:00:00+08:00"));
const dietaryLabels = outingOptions.quickDietaryRequirements;
const dietaryInstructions = {
  vegetarian: "Check the current menu for a vegetarian meal.",
  vegan: "Check the current menu and ask the venue to confirm a vegan meal.",
  halal: <>Check this exact outlet in the <a href="https://halal.muis.gov.sg/halal/establishments"
    target="_blank" rel="noopener noreferrer">MUIS halal directory</a>.</>,
  allergy: "Confirm the relevant ingredients and cross-contact arrangements directly with the venue and anyone affected.",
};
const matchesFilters = (place: QuickPlaceOption) => Boolean(place.meetingTime && !place.dietaryChecks.length);
const dollars = (cents: number) => "S$" + priceLabel.format(cents / 100);

export function QuickMeetupPlaces({ link, version, host, disabled, onConfirmed }: {
  link: MeetupLink;
  version: number;
  host: boolean;
  disabled: boolean;
  onConfirmed?: () => void;
}) {
  const { id, token } = link;
  const [search, setSearch] = useState(host ? 1 : 0);
  const [loading, setLoading] = useState(host);
  const [confirming, setConfirming] = useState<string>();
  const [result, setResult] = useState<QuickPlacesResult>();
  const [message, setMessage] = useState("");
  const [checkedPlace, setCheckedPlace] = useState<string>();
  const [showOtherPlaces, setShowOtherPlaces] = useState(false);
  const [showUnverifiedHalal, setShowUnverifiedHalal] = useState(false);

  useEffect(() => {
    if (!search) return;
    const controller = new AbortController();
    setLoading(true);
    setResult(undefined);
    setMessage("");
    setCheckedPlace(undefined);
    setShowOtherPlaces(false);
    setShowUnverifiedHalal(false);
    void sharedPost("quick-places", { id, token, version }, controller.signal).then((next) => {
      if (!controller.signal.aborted) setResult(next);
    }).catch((error) => {
      if (!controller.signal.aborted) setMessage(error.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [id, token, version, search]);

  async function confirm(placeId: string, areaId: string, meetingTime: string, verifiedDietaryChecks: QuickDietaryRequirement[]) {
    setConfirming(placeId);
    setMessage("");
    try {
      const outcome = await sharedPost("quick-confirm-place", {
        ...link, version, placeId, areaId, date: result?.date, meetingTime, verifiedDietaryChecks,
      });
      if (outcome.status === "saved") {
        setMessage("Meetup confirmed. Updating the shared plan…");
        onConfirmed?.();
        return;
      }
      setMessage(outcome.message ?? "This place couldn’t be confirmed. Try searching again.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "This place couldn’t be confirmed.");
    }
    setConfirming(undefined);
  }

  const dietary = result?.dietaryRequirements ?? [];
  const halalRequired = dietary.includes("halal");
  const needsHalalCheck = (place: QuickPlaceOption) => halalRequired && !place.halalChecked;
  const places = result?.areas?.flatMap(({ items }) => items) ?? [];
  const eligiblePlaces = places.filter((place) => !needsHalalCheck(place));
  const unverified = places.length - eligiblePlaces.length;
  const candidates = eligiblePlaces.filter((item) => item.meetingTime !== undefined);
  const ready = candidates.filter(matchesFilters).length;
  const toCheck = candidates.length - ready;
  const other = eligiblePlaces.length - ready;
  const visibleAreas = result?.areas?.map((area) => ({
    ...area, items: area.items.filter((place) =>
      needsHalalCheck(place) ? showUnverifiedHalal : showOtherPlaces || matchesFilters(place)),
  })).filter(({ items }) => items.length > 0);
  const locked = disabled || confirming !== undefined;
  return <section className="cv-google-places cv-quick-places" aria-label="Recommended restaurants from Google Maps">
    <div className="cv-quick-places-head">
      <h3>Recommended restaurants</h3>
      <button type="button" className="cv-btn-secondary" disabled={loading || locked} onClick={() => setSearch((count) => count + 1)}>
        {loading ? "Searching…" : search ? "Search again" : "See restaurant options"}
      </button>
    </div>
    {loading && <p role="status">Checking restaurants near the group’s MRT meeting points…</p>}
    {!search && <p>See restaurants near the group’s meeting points. Your host can confirm a place for everyone.</p>}
    {(message || result?.message) && <p role="status">{message || result?.message}</p>}
    {dietary.length > 0 && <p><strong>Group dietary filters</strong> · {dietary.map((requirement) => dietaryLabels[requirement]).join(" · ")}</p>}
    {result?.status === "ready" && places.length > 0 && result.date && <p>
      <time dateTime={result.date}><strong>{dateLabel(result.date)}</strong></time>
      {halalRequired && eligiblePlaces.length === 0
        ? " · No recent MUIS outlet matches among these results."
        : ready > 0 ? ` · ${ready} ${ready === 1 ? "option matches" : "options match"} the group’s filters.`
          : " · No option meets every filter based on the information available."}
      {toCheck > 0 && ` · ${toCheck} ${toCheck === 1 ? "option needs" : "options need"} dietary verification.`}
    </p>}
    {result?.status === "ready" && !places.length && <p>
      {dietary.length ? "No restaurants were returned for these dietary filters near the available meeting points."
        : "No restaurants were returned near the available meeting points."}
    </p>}
    {(other > 0 || unverified > 0) && <div className="cv-quick-places-actions">
      {other > 0 && <button type="button" className="cv-btn-secondary" aria-expanded={showOtherPlaces}
        onClick={() => setShowOtherPlaces(!showOtherPlaces)}>
        {showOtherPlaces ? "Hide other places" : `Show ${other} other ${other === 1 ? "place" : "places"} and reasons`}
      </button>}
      {unverified > 0 && <button type="button" className="cv-btn-secondary" aria-expanded={showUnverifiedHalal}
        onClick={() => setShowUnverifiedHalal(!showUnverifiedHalal)}>
        {showUnverifiedHalal ? "Hide outlets needing a halal check" : `Review ${unverified} needing a halal check`}
      </button>}
    </div>}
    {visibleAreas?.map((area) => <section key={area.id} className="cv-quick-place-area">
      <h4>{area.name}</h4>
      <p>Longest estimated MRT journey · {area.longestJourney} min</p>
      <ul>{area.items.map((place) => <li key={place.id} data-fit={matchesFilters(place)}>
        <strong>{place.name}</strong>
        <span>{place.address}</span>
        {needsHalalCheck(place) && <small>Halal certification needs checking</small>}
        {place.priceCents !== undefined && <small>Google Maps estimate · {place.priceStartCents !== undefined
          ? `${dollars(place.priceStartCents)}–${dollars(place.priceCents)}` : `up to ${dollars(place.priceCents)}`} per person</small>}
        {place.dietaryEvidence?.map(({ label, url, date }) => <small key={label}>
          {url ? <a href={url} target="_blank" rel="noopener noreferrer">{label}</a> : label}
          {date && <> · <time dateTime={date}>{dateLabel(date)}</time></>}
        </small>)}
        {place.meetingTime ? <>
          <p><strong>Meet at {place.meetingTime} SGT</strong> · Finish around {place.finishTime}</p>
          {place.dietaryChecks.length > 0 && <details className="cv-place-dietary-checks">
            <summary>Dietary verification needed</summary>
            {place.dietaryChecks.map((requirement) => <p key={requirement}>{dietaryInstructions[requirement]}</p>)}
            {host && <label><input type="checkbox" checked={checkedPlace === place.id} disabled={locked}
              onChange={(event) => setCheckedPlace(event.currentTarget.checked ? place.id : undefined)} />
              I checked these requirements for this restaurant.
            </label>}
          </details>}
          {host && <button type="button" className="cv-btn-primary"
            disabled={locked || (place.dietaryChecks.length > 0 && checkedPlace !== place.id)}
            aria-label={`Confirm ${place.name}`}
            onClick={() => void confirm(place.id, area.id, place.meetingTime, checkedPlace === place.id ? place.dietaryChecks : [])}>
            {confirming === place.id ? "Confirming…" : "Confirm this place"}
          </button>}
        </> : <p>{place.reason}</p>}
        <a href={place.url} target="_blank" rel="noopener noreferrer">View on Google Maps</a>
        <PlaceCredit place={place} />
      </li>)}</ul>
    </section>)}
    {candidates.length > 0 && <p>Meet at the listed MRT station, then walk to the restaurant. Confirm prices and opening hours with the venue.</p>}
  </section>;
}

export function ConfirmedQuickPlace({ link, result }: { link: MeetupLink; result: MeetupResult }) {
  const { id, token } = link;
  const placeId = result.googlePlaceId;
  const [place, setPlace] = useState<GooglePlaceOption>();
  useEffect(() => {
    const controller = new AbortController();
    void sharedPost("quick-place-details", { id, token }, controller.signal).then((details) => {
      if (!controller.signal.aborted) setPlace(details.item);
    }).catch(() => {});
    return () => controller.abort();
  }, [id, token, placeId]);
  const url = place?.url ?? "https://www.google.com/maps/search/?" + new URLSearchParams({
    api: "1", query: "restaurant", query_place_id: placeId ?? "",
  });
  return <section className="cv-card cv-quick-confirmed-place">
    <h2>{place?.name ?? "Confirmed restaurant"}</h2>
    <p>Meet at <strong>{result.station}</strong> at <strong>{result.meetingTime} SGT</strong>
      {result.meetingDate && <> on <time dateTime={result.meetingDate}>{dateLabel(result.meetingDate)}</time></>}, then walk to the restaurant.</p>
    {place?.address && <p>{place.address}</p>}
    <a href={url} target="_blank" rel="noopener noreferrer">Open restaurant on Google Maps</a>
    <PlaceCredit place={place} />
  </section>;
}
