import { useEffect, useState } from "react";

const baseUrl = "https://api-open.data.gov.sg/v2/real-time/api/";
const clock = new Intl.DateTimeFormat("en-SG", { timeZone: "Asia/Singapore", hour: "numeric", minute: "2-digit" });

type ShortForecast = {
  valid_period: { start: string; end: string };
  forecasts: { area: string; forecast: string }[];
};
type RegionalPeriod = {
  regions: { central?: { text: string } };
  timePeriod: { start: string; end: string };
};
type Weather = {
  text: string;
  area: string;
  validUntil: string;
  night: boolean;
  atMeetup: boolean;
  future: boolean;
};

async function readForecast<T>(endpoint: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(baseUrl + endpoint, { signal });
  if (!response.ok) throw new Error("Forecast unavailable");
  return response.json();
}

function covers(start: string, end: string, instant: number) {
  return Date.parse(start) <= instant && instant < Date.parse(end);
}

export function useTravelWeather(meetingTime?: string, meetingDate?: string) {
  const [weather, setWeather] = useState<Weather>();
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!meetingTime) {
      setWeather(undefined);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    const now = Date.now();
    const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Singapore" }).format(now);
    const meetup = Date.parse(`${meetingDate ?? day}T${meetingTime}:00+08:00`);
    let refreshTimer: number | undefined;
    let active = true;
    setLoading(true);
    setWeather(undefined);

    const shortRequest = readForecast<{ data?: { items?: ShortForecast[] } }>("two-hr-forecast", controller.signal);
    const regionalRequest = readForecast<{ data?: { records?: { periods: RegionalPeriod[] }[] } }>(
      "twenty-four-hr-forecast", controller.signal,
    );
    void Promise.allSettled([shortRequest, regionalRequest]).then(([short, regional]) => {
      if (!active) return;
      const cityItems = short.status === "fulfilled" ? short.value.data?.items ?? [] : [];
      const periods = regional.status === "fulfilled"
        ? regional.value.data?.records?.flatMap(record => record.periods ?? []) ?? [] : [];
      const forecastAt = (target: number) => {
        const period = cityItems.find(item => item.valid_period && covers(item.valid_period.start, item.valid_period.end, target));
        const city = period?.forecasts?.find(item => item.area === "City");
        if (city?.forecast && period) return { text: city.forecast, area: "City", end: Date.parse(period.valid_period.end) };
        const match = periods.find(item => item.timePeriod && covers(item.timePeriod.start, item.timePeriod.end, target) && item.regions?.central);
        if (match?.regions.central?.text) {
          return { text: match.regions.central.text, area: "Central Singapore", end: Date.parse(match.timePeriod.end) };
        }
      };
      // A current report can fill the panel but must never trigger a future rain plan.
      const scheduled = meetup >= now ? forecastAt(meetup) : undefined;
      const report = scheduled ?? forecastAt(now);
      if (report) {
        const hour = new Date((scheduled ? meetup : now) + 8 * 3600_000).getUTCHours();
        const night = /night/i.test(report.text) || (!/day/i.test(report.text) && (hour >= 19 || hour < 7));
        setWeather({
          text: report.text, area: report.area, night, validUntil: clock.format(report.end),
          atMeetup: Boolean(scheduled), future: meetup > now,
        });
        refreshTimer = window.setTimeout(() => setRefresh(n => n + 1), Math.max(60000, Math.min(900000, report.end - now)));
      }
      setLoading(false);
    }).finally(() => window.clearTimeout(timeout));

    return () => {
      active = false;
      window.clearTimeout(refreshTimer);
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [meetingTime, meetingDate, refresh]);

  return { weather, loading };
}
