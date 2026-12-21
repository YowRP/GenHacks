import { useEffect, useState } from "react";
import { sharedPost } from "./meetupApi";
import type { GooglePlaceOption, MeetupLink } from "./meetupApi";

export function PlaceCredit({ place }: { place?: GooglePlaceOption }) {
  return <small className="cv-google-attribution">
    <span translate="no">Google Maps</span>
    {place?.credits.map(({ provider, url }) => <span key={provider}>{" · "}{url
      ? <a href={url} target="_blank" rel="noopener noreferrer">{provider}</a> : provider}</span>)}
  </small>;
}

export function OutingPlaces({ link, version, isHost, connected, disabled, onChange }: {
  link: MeetupLink;
  version: number;
  isHost: boolean;
  connected: boolean;
  disabled: boolean;
  onChange: () => void;
}) {
  const { id, token } = link;
  const [search, setSearch] = useState(isHost ? 1 : 0);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [area, setArea] = useState("");
  const [items, setItems] = useState<GooglePlaceOption[]>();
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!connected || !search) return;
    const controller = new AbortController();
    setLoading(true);
    setMessage("");
    setItems(undefined);
    void sharedPost("outing-places", { id, token, version }, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setArea(result.area ?? "");
      setItems(result.items);
      setMessage(result.message ?? "");
    }).catch(() => {
      if (!controller.signal.aborted) setMessage("The nearby place search couldn’t load. Try again.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [connected, id, search, token, version]);

  async function select(placeId: string) {
    setSaving(true);
    setMessage("");
    try {
      const result = await sharedPost("outing-use-place", { ...link, version, placeId });
      if (result.status === "saved") {
        setItems(undefined);
        setMessage("Restaurant updated. Review the new plan.");
        onChange();
      } else setMessage(result.message ?? "The restaurant couldn’t be added.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The restaurant couldn’t be added.");
    } finally {
      setSaving(false);
    }
  }

  return <section className="cv-google-places" aria-label="Nearby restaurant options">
    <h3>{area ? `Restaurants near ${area}` : "Nearby restaurant options"}</h3>
    {!connected ? <p>Live restaurant search is off. Use the venue links in your itinerary to check menus and hours.</p> : <>
      <button type="button" className="cv-btn-secondary" disabled={loading || saving} onClick={() => setSearch((count) => count + 1)}>
        {loading ? "Searching…" : search ? "Search again" : "Search nearby restaurants"}
      </button>
      {message && <p role="status">{message}</p>}
      {items?.length === 0 && <p>No restaurant results were returned for this area.</p>}
      {items && items.length > 0 && <ul>
        {items.map((place) => <li key={place.id}>
          <strong>{place.name}</strong>
          <span>{place.address}</span>
          <small>{place.dinnerTime ? `Dinner at ${place.dinnerTime} SGT · Finish around ${place.finish}`
            : "Hours, price or essential requirements still need checking for this outing."}</small>
          <a href={place.url} target="_blank" rel="noopener noreferrer">View on Google Maps</a>
          {isHost && place.dinnerTime && <button type="button" className="cv-btn-secondary" disabled={saving || disabled}
            onClick={() => void select(place.id)}>Use this restaurant</button>}
          <PlaceCredit place={place} />
        </li>)}
      </ul>}
    </>}
  </section>;
}

export function SelectedGoogleRestaurant({ link, version }: { link: MeetupLink; version: number }) {
  const { id, token } = link;
  const [item, setItem] = useState<GooglePlaceOption>();
  useEffect(() => {
    const controller = new AbortController();
    void sharedPost("outing-place-details", { id, token, version }, controller.signal).then((result) => {
      if (!controller.signal.aborted) setItem(result.item);
    }).catch(() => {});
    return () => controller.abort();
  }, [id, token, version]);
  return item ? <div className="cv-google-selected">
    <strong>{item.name}</strong>
    <span>{item.address}</span>
    <PlaceCredit place={item} />
  </div> : null;
}
