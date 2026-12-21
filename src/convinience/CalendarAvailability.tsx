import { useEffect, useRef, useState } from "react";
import { validReply } from "./meetupApi";
import type { AvailabilityWindow, CalendarAvailability as Availability, MeetupReply } from "./meetupApi";

const scope = "https://www.googleapis.com/auth/calendar.freebusy";
const minute = 60_000;
const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const midnight = (date: string) => Date.parse(date + "T00:00:00+08:00");

interface GoogleOAuth {
  initTokenClient(options: {
    client_id: string;
    scope: string;
    include_granted_scopes: boolean;
    callback: (response: { access_token?: string; scope?: string }) => void;
    error_callback: () => void;
  }): { requestAccessToken: (options: { prompt: string }) => void };
}

function googleOAuth() {
  return (window as Window & { google?: { accounts?: { oauth2?: GoogleOAuth } } }).google?.accounts?.oauth2;
}

let googleScript: Promise<GoogleOAuth> | undefined;

function loadGoogle() {
  const loaded = googleOAuth();
  if (loaded) return Promise.resolve(loaded);
  googleScript ??= new Promise<GoogleOAuth>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    const failed = () => {
      script.remove();
      reject(new Error("Google sign-in couldn’t load."));
    };
    const timer = window.setTimeout(failed, 12_000);
    script.onerror = () => { window.clearTimeout(timer); failed(); };
    script.onload = () => {
      window.clearTimeout(timer);
      const oauth = googleOAuth();
      if (oauth) resolve(oauth);
      else failed();
    };
    document.head.append(script);
  }).catch((error: unknown) => {
    googleScript = undefined;
    throw error;
  });
  return googleScript;
}

async function readAvailability(accessToken: string, dates: string[], reply: MeetupReply, signal: AbortSignal): Promise<Availability> {
  const start = toMinutes(reply.availabilityStart);
  const end = toMinutes(reply.availabilityEnd) + (reply.availabilityEndNextDay ? 1440 : 0);
  const response = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      timeMin: new Date(midnight(dates[0]) + start * minute).toISOString(),
      timeMax: new Date(midnight(dates[dates.length - 1]) + end * minute).toISOString(),
      timeZone: "Asia/Singapore",
      items: [{ id: "primary" }],
    }),
    signal,
  });
  if (!response.ok) throw new Error("Calendar lookup failed.");
  const { calendars } = await response.json() as {
    calendars?: Record<string, { errors?: unknown[]; busy?: { start: string; end: string }[] }>;
  };
  const entries = Object.values(calendars ?? {});
  const primary = entries.length === 1 ? entries[0] : undefined;
  if (!Array.isArray(primary?.busy) || primary.errors?.length) throw new Error("Primary calendar was unavailable.");
  const busy = primary.busy.map((block): AvailabilityWindow => [Date.parse(block.start), Date.parse(block.end)]);
  if (busy.some(([from, to]) => !Number.isFinite(from) || !Number.isFinite(to) || to <= from)) {
    throw new Error("Calendar returned an invalid busy interval.");
  }
  busy.sort(([first], [second]) => first - second);

  return Object.fromEntries(dates.map((date) => {
    const day = midnight(date);
    let cursor = start;
    const free: AvailabilityWindow[] = [];
    for (const [from, to] of busy) {
      const unavailableFrom = Math.floor((from - day) / minute);
      const unavailableUntil = Math.ceil((to - day) / minute);
      if (unavailableUntil <= cursor) continue;
      if (unavailableFrom >= end) break;
      if (unavailableFrom - cursor >= 30) free.push([cursor, unavailableFrom]);
      cursor = Math.max(cursor, unavailableUntil);
    }
    if (end - cursor >= 30) free.push([cursor, end]);
    return [date, free];
  }));
}

export function CalendarAvailability({ clientId, dates, reply, onChange }: {
  clientId?: string;
  dates: string[];
  reply: MeetupReply;
  onChange: (availability?: Availability) => void;
}) {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [scriptFailed, setScriptFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const update = useRef(onChange);
  const request = useRef<AbortController | null>(null);
  useEffect(() => { update.current = onChange; }, [onChange]);
  useEffect(() => {
    if (!clientId) return;
    let active = true;
    void loadGoogle().then(() => {
      if (active) setReady(true);
    }, () => {
      if (active) setScriptFailed(true);
    });
    return () => {
      active = false;
      request.current?.abort();
    };
  }, [clientId, loadAttempt]);

  function check() {
    const oauth = googleOAuth();
    if (!clientId || !oauth || !validReply(reply) || busy) return;
    const attempt = new AbortController();
    request.current = attempt;
    setBusy(true);
    setError("");
    const timer = window.setTimeout(() => fail("Calendar check timed out. You can try again."), 120_000);
    function fail(message: string) {
      if (attempt.signal.aborted) return;
      attempt.abort();
      setBusy(false);
      setError(message);
    }
    attempt.signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
    try {
      oauth.initTokenClient({
        client_id: clientId,
        scope,
        include_granted_scopes: false,
        error_callback: () => fail("Google sign-in was interrupted. You can try again."),
        callback: async (response) => {
          if (attempt.signal.aborted) return;
          if (!response.access_token || !response.scope?.split(" ").includes(scope)) {
            fail("Calendar access was declined. You can still enter your times manually.");
            return;
          }
          try {
            const checked = await readAvailability(response.access_token, dates, reply,
              AbortSignal.any([attempt.signal, AbortSignal.timeout(10_000)]));
            if (!attempt.signal.aborted) {
              update.current(checked);
              window.clearTimeout(timer);
              setBusy(false);
            }
          } catch {
            fail("Couldn’t check your calendar. Try again or enter your availability manually.");
          }
        },
      }).requestAccessToken({ prompt: "" });
    } catch {
      fail("Couldn’t open Google sign-in. You can try again.");
    }
  }

  const checked = reply.calendarAvailability;
  return <div className="cv-calendar-check">
    <strong>Google Calendar <span>(optional)</span></strong>
    <p>Use free time from your primary Google Calendar within the hours above. Your event details stay in Google.</p>
    <div className="cv-calendar-actions">
      {clientId && <button type="button" className="cv-btn-secondary" disabled={busy || (!scriptFailed && !ready) || !validReply(reply)}
        onClick={() => {
          if (!scriptFailed) { check(); return; }
          setScriptFailed(false);
          setLoadAttempt((attempt) => attempt + 1);
        }}>
        {busy ? "Checking…" : scriptFailed ? "Retry Google sign-in" : checked ? "Refresh calendar check" : "Check my Google Calendar"}
      </button>}
      {checked && <button type="button" className="cv-btn-secondary" disabled={busy} onClick={() => {
        onChange();
        setError("");
      }}>Remove calendar check</button>}
    </div>
    {checked && <small role="status">Calendar availability added. Check again if you change your hours.</small>}
    {(error || scriptFailed) && <small role="alert">{error || "Google sign-in didn’t load. You can still enter your times manually."}</small>}
  </div>;
}
