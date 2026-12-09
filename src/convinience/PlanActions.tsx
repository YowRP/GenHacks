import { useState } from "react";
import type { MeetupResult } from "./meetupApi";

const dateLabel = new Intl.DateTimeFormat("en-SG", { dateStyle: "long", timeZone: "Asia/Singapore" });
const encoder = new TextEncoder();

function calendarDate(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
}

function foldCalendarLine(line: string) {
  let folded = "";
  let bytes = 0;
  for (const character of line) {
    const length = encoder.encode(character).length;
    if (bytes + length > 75) {
      folded += "\r\n ";
      bytes = 1;
    }
    folded += character;
    bytes += length;
  }
  return folded;
}

function calendarLink(id: string, result: MeetupResult, created: Date) {
  if (!result.meetingDate) return;
  const start = new Date(`${result.meetingDate}T${result.meetingTime}:00+08:00`);
  if (!Number.isFinite(start.getTime())) return;
  const finish = new Date(`${result.meetingDate}T${result.finishTime}:00+08:00`);
  const place = result.venue.replace(/([\\;,])/g, "\\$1").replace(/\r\n|\r|\n/g, "\\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Count Me In//Outings//EN",
    "BEGIN:VEVENT",
    `UID:${id}@count-me-in`,
    `DTSTAMP:${calendarDate(created)}`,
    `DTSTART:${calendarDate(start)}`,
    ...(finish > start ? [`DTEND:${calendarDate(finish)}`] : []),
    "SUMMARY:Count Me In meetup",
    `LOCATION:${place}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ];
  return "data:text/calendar;charset=utf-8," + encodeURIComponent(lines.map(foldCalendarLine).join("\r\n"));
}

export function PlanActions({ id, result }: { id: string; result: MeetupResult }) {
  const [created] = useState(() => new Date());
  const [copied, setCopied] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const date = result.meetingDate && dateLabel.format(new Date(result.meetingDate + "T00:00:00+08:00"));
  const details = [
    `Meet at ${result.venue}`,
    [date, `${result.meetingTime} SGT`].filter(Boolean).join(" · "),
    `Nearest MRT is ${result.station}`,
  ].join("\n");
  const calendar = calendarLink(id, result, created);

  async function copy() {
    try {
      await navigator.clipboard.writeText(details);
      setCopied(true);
      setShowDetails(false);
    } catch {
      setCopied(false);
      setShowDetails(true);
    }
  }

  return <div className="cv-plan-actions" role="group" aria-label="Confirmed meetup details">
    <div className="cv-guest-form-actions">
      <button type="button" className="cv-btn-secondary" onClick={() => void copy()}>Copy meetup details</button>
      {calendar && <a className="cv-btn-secondary" href={calendar} download="count-me-in.ics">Add to calendar</a>}
    </div>
    {copied && <p role="status">Meetup details copied.</p>}
    {showDetails && <label className="cv-shared-field">Select and copy these details
      <textarea readOnly rows={3} value={details} onFocus={(event) => event.currentTarget.select()} />
    </label>}
  </div>;
}
