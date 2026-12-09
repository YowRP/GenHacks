import { useEffect, useState } from "react";
import { PlaceCredit } from "./OutingPlaces";
import { sharedPost } from "./meetupApi";
import type { GooglePlaceOption, MeetupLink, MeetupResult, QuickPlacesResult } from "./meetupApi";

const quickPlaceDate = new Intl.DateTimeFormat("en-SG", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Singapore" });
const priceLabel = new Intl.NumberFormat("en-SG", { maximumFractionDigits: 2 });
const dateLabel = (date: string) => quickPlaceDate.format(new Date(date + "T00:00:00+08:00"));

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

  useEffect(() => {
    if (!search) return;
    const controller = new AbortController();
    setLoading(true);
    setResult(undefined);
    setMessage("");
    void sharedPost("quick-places", { id, token, version }, controller.signal).then((next) => {
      if (!controller.signal.aborted) setResult(next);
    }).catch((error) => {
      if (!controller.signal.aborted) setMessage(error.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [id, token, version, search]);

  async function confirm(placeId: string, areaId: string, meetingTime: string) {
    setConfirming(placeId);
    setMessage("");
    try {
      const outcome = await sharedPost("quick-confirm-place", { ...link, version, placeId, areaId, date: result?.date, meetingTime });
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

  const areas = result?.areas?.filter(({ items }) => items.length > 0);
  const ready = areas?.flatMap(({ items }) => items).filter((item) => item.meetingTime).length ?? 0;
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
    {result?.status === "ready" && Boolean(areas?.length) && result.date && <p>
      <time dateTime={result.date}><strong>{dateLabel(result.date)}</strong></time>
      {ready > 0 ? ` · ${ready} ${ready === 1 ? "option fits" : "options fit"} the group’s schedule and budget estimates.`
        : " · No restaurant has listed hours and prices that match this plan. See the checks below."}
    </p>}
    {result?.status === "ready" && !areas?.length && <p>No restaurants were returned near the available meeting points.</p>}
    {areas?.map((area) => <section key={area.id} className="cv-quick-place-area">
      <h4>{area.name}</h4>
      <p>Longest estimated MRT journey · {area.longestJourney} min</p>
      <ul>{area.items.map((place) => <li key={place.id} data-fit={Boolean(place.meetingTime)}>
        <strong>{place.name}</strong>
        <span>{place.address}</span>
        {place.meetingTime ? <>
          <p><strong>Meet at {place.meetingTime} SGT</strong> · Finish around {place.finishTime}<br />
            Up to S${priceLabel.format(place.priceCents / 100)} per person, based on the listed price range</p>
          {host && <button type="button" className="cv-btn-primary" disabled={locked}
            aria-label={`Confirm ${place.name}`}
            onClick={() => void confirm(place.id, area.id, place.meetingTime)}>
            {confirming === place.id ? "Confirming…" : "Confirm this place"}
          </button>}
        </> : <p>{place.reason}</p>}
        <a href={place.url} target="_blank" rel="noopener noreferrer">View on Google Maps</a>
        <PlaceCredit place={place} />
      </li>)}</ul>
    </section>)}
    {ready > 0 && <p>Meet at the listed MRT station, then walk to the restaurant. Confirm prices and opening hours with the venue.</p>}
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
