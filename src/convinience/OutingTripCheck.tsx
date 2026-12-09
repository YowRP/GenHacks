import { useState } from "react";
import type { OutingState } from "./meetupApi";
import { validTime } from "./meetupApi";
import { stationExit } from "./rendezvous";

type Trip = { arrival: string | null; minutes: number; fare: number | null };
const money = new Intl.NumberFormat("en-SG", { style: "currency", currency: "SGD" });

export function OutingTripCheck({ date, start, trip }: {
  date: string; start: string; trip: NonNullable<OutingState["myTrip"]>;
}) {
  const [journey, setJourney] = useState<Trip>();
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const { departure, venue, venueId, meetingTime } = trip;
  if (!venueId || !departure || !validTime.test(departure)) return null;
  const end = stationExit({ venueId, venueName: venue }) ? "dhoby-exit-a" : venueId;
  const params = new URLSearchParams({ start: start.toLowerCase(), end, date, departure });

  async function check() {
    setChecking(true);
    setError("");
    setJourney(undefined);
    try {
      const response = await fetch("/api/group-journey?" + params, { signal: AbortSignal.timeout(12000) });
      const data = response.ok ? await response.json() as { journey: Trip | null } : null;
      if (!data?.journey) throw new Error();
      setJourney(data.journey);
    } catch {
      setError("OneMap couldn’t check this trip. The planner’s travel estimates still apply.");
    } finally {
      setChecking(false);
    }
  }

  return <div className="cv-outing-trip-check">
    <button type="button" className="cv-btn-secondary" onClick={() => void check()} disabled={checking}>
      {checking ? "Checking your trip…" : journey ? "Check my trip again" : "Check my trip"}
    </button>
    <div aria-live="polite">
      {journey && <p><strong>OneMap estimate</strong> · {journey.minutes} min from {start} · Depart {departure} SGT
        {journey.arrival && ` · Arrive ${journey.arrival} SGT`}{journey.fare != null && ` · ${money.format(journey.fare)}`}.
        {journey.arrival && journey.arrival > meetingTime && <strong> This trip arrives after the proposed meetup time.</strong>}
      </p>}
      {error && <p>{error}</p>}
    </div>
  </div>;
}
