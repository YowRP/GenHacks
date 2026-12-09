import type { CrowdArea } from "./meetupApi";

interface CrowdEvent {
  name: string;
  venue: string;
  firstDate: string;
  lastDate: string;
  schedule: string;
  source: string;
}

const verifiedEvents: Partial<Record<CrowdArea, CrowdEvent>> = {
  harbourfront: {
    name: "Super Mario Holiday Power-Up",
    venue: "VivoCity Outdoor Plaza, Level 1",
    firstDate: "2026-11-13",
    lastDate: "2026-12-27",
    schedule: "Snowfall sessions run Tuesday to Sunday at 7:30 pm and 8:30 pm SGT.",
    source: "https://www.vivocity.com.sg/",
  },
  "clarke-quay": {
    name: "Cosmic Bloom Countdown",
    venue: "Fountain Square, CQ @ Clarke Quay",
    firstDate: "2026-12-31",
    lastDate: "2026-12-31",
    schedule: "Starts at 6:30 pm SGT and runs until late.",
    source: "https://www.capitaland.com/sg/malls/clarkequay/en/NYECOUNTDOWN.html",
  },
};

const singaporeDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Singapore" });
const eventDate = new Intl.DateTimeFormat("en-SG", { timeZone: "Asia/Singapore", dateStyle: "medium" });

export function singaporeDay(now = new Date()) {
  return singaporeDate.format(now);
}

export function nearbyCrowdEvent(area: CrowdArea, today: string, meetingDate?: string) {
  const event = verifiedEvents[area];
  if (!event || event.lastDate < today) return;
  const todayListed = event.firstDate <= today;
  const onOutingDate = meetingDate && event.firstDate <= meetingDate && meetingDate <= event.lastDate;
  const first = new Date(`${event.firstDate}T00:00:00+08:00`);
  const last = new Date(`${event.lastDate}T00:00:00+08:00`);
  return {
    ...event,
    todayListed,
    timing: todayListed ? "Scheduled today" : onOutingDate ? "Scheduled on your outing date" : "Upcoming event",
    dates: event.firstDate === event.lastDate ? eventDate.format(first) : eventDate.formatRange(first, last),
  };
}
