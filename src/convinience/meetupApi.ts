import { useEffect, useState } from "react";
import type { MapParticipant, ParticipantPrivateInput, PreferenceTag } from "./contract";
import outingOptions from "./outingOptions.json";
import mrtNetwork from "./mrtNetwork.json";
import type crowdAreas from "./crowdAreas.json";

export const stations = Object.keys(mrtNetwork.stations);
export const defaultStations = ["one-north", "Telok Ayer", "Serangoon"];
export const validTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function deadlineError(deadline: string, firstDate: string) {
  return deadline && (Date.parse(deadline + ":00+08:00") <= Date.now() || deadline.slice(0, 10) > firstDate)
    ? "Choose a future deadline on or before the first outing date." : "";
}

export interface MeetupLink {
  id: string;
  token: string;
}

export type CrowdLevel = keyof typeof crowdAreas.levels;
export type CrowdArea = keyof typeof crowdAreas.places | keyof typeof crowdAreas.planningAreas;
export type CrowdReportCounts = Record<CrowdLevel, number>;

interface AreaCrowdReading {
  counts: CrowdReportCounts;
  latest: { level: CrowdLevel; observedAt: number } | null;
  lastBusyAt: number | null;
  myLevel: CrowdLevel | null;
}

export type AvailabilityWindow = [start: number, end: number];
export type CalendarAvailability = Record<string, AvailabilityWindow[]>;

export interface MeetupReply {
  startingArea: string;
  availabilityStart: string;
  availabilityEnd: string;
  availabilityEndNextDay?: boolean;
  preference: PreferenceTag | "";
  maxBudgetCents: number;
  dietaryRequirements?: QuickDietaryRequirement[];
  mood?: keyof typeof outingOptions.moods | "";
  interests?: Array<keyof typeof outingOptions.interests>;
  requirements?: Array<keyof typeof outingOptions.requirements>;
  availableDates?: string[];
  calendarAvailability?: CalendarAvailability;
}

export interface MeetupArrival {
  label: string;
  eta: string | null;
  leaveBy?: string | null;
  departureBuffer?: number | null;
}

export interface MeetupResult {
  venue: string;
  meetingTime: string;
  station: string;
  arrivals?: MeetupArrival[];
  venueId?: string;
  meetingDate?: string;
  finishTime?: string;
  sharedOrigins?: MapParticipant[];
  etaBasis?: "leave_by";
  travelSource?: "onemap";
  googlePlaceId?: string;
}

interface Guest {
  slot: number;
  label: string;
  token: string;
  replyReceived: boolean;
}

type MeetupIssue = { kind: "time" };

export interface SharedQuickReview {
  version: number;
  issues: MeetupIssue[];
  proposal: {
    venue: string;
    station: string;
    meetingTime: string;
    estimatedSpendCents: number;
    coordinates: [number, number];
  } | null;
}

interface QuickReviewStatus {
  quickReview?: SharedQuickReview;
  reviewNeedsUpdate?: boolean;
  quickPlacesConnected?: boolean;
}

export interface DatePollStatus {
  dateOptions?: string[];
  calendarClientId?: string;
  replyDeadline?: number | null;
  repliesClosed?: boolean;
}

export interface GuestStatus extends QuickReviewStatus, DatePollStatus {
  slot: number;
  label: string;
  brief: string;
  outing?: boolean;
  outingReview?: { selfApproved: boolean; needsUpdate: boolean; blocked?: boolean; voting?: boolean };
  meetingDate?: string;
  reply: MeetupReply | null;
  result: MeetupResult | null;
}

interface OutingStop {
  id?: string;
  name: string;
  place: string;
  start: string;
  minutes: number;
  cost: number;
  source: string;
  note?: string;
  detailsSource?: string;
  menuSource?: string;
  accessSource?: string;
  googlePlaceId?: string;
}

export interface OutingItinerary {
  activity: OutingStop & { walk?: number };
  dinner: OutingStop & { walk: number };
  total: number;
  finish: string;
  transport: number;
  reason: string;
  venue?: string;
  meetingTime?: string;
  rainNote?: string;
  sheltered?: boolean;
  matchedSenses?: Array<keyof typeof outingOptions.interests>;
  comparison?: {
    shortestJourney: number;
    longestJourney: number;
    matchedGuests: number;
    guestsWithPreferences: number;
    checkedMeetupPoints?: number;
  };
}

interface OutingPlan extends OutingItinerary {
  rainAlternative?: OutingItinerary | null;
  revision: { beforeDinner: string; beforeTime: string; beforeTotal: number; beforeStart?: string; beforeFinish?: string } | null;
}

export interface OutingVotingState {
  counts: number[];
  received: number;
  total: number;
  mine: number | null;
  leaders: number[];
}

export interface OutingState {
  date: string;
  dateOptions?: string[];
  placesConnected?: boolean;
  version: number;
  publishedVersion: number;
  proposal: OutingPlan | null;
  blocker?: { reason: string; suggestion: string; searchArea?: string; searchLate?: boolean };
  alternatives?: { label: string; plan: OutingItinerary }[];
  voting?: OutingVotingState;
  voteDecision?: { votes: number; total: number; tied: boolean };
  myTrip?: { departure?: string | null; venue: string; venueId?: string; meetingTime: string };
  approvals: { label: string; approved: boolean }[];
  selfApproved: boolean;
  everyoneReplied: boolean;
  needsUpdate?: boolean;
  canRevise?: boolean;
  plannedHostReply?: MeetupReply;
  result: boolean;
}

export interface GooglePlaceOption {
  id: string;
  name: string;
  address: string;
  url: string;
  dinnerTime?: string;
  finish?: string;
  credits: { provider: string; url?: string }[];
}

export type QuickDietaryRequirement = keyof typeof outingOptions.quickDietaryRequirements;

export type QuickPlaceOption = GooglePlaceOption & {
  priceStartCents?: number;
  halalChecked?: true;
  dietaryEvidence?: { label: string; url?: string; date?: string }[];
} & ({
  meetingTime: string;
  finishTime: string;
  priceCents: number;
  dietaryChecks: QuickDietaryRequirement[];
  reason?: never;
} | {
  meetingTime?: never;
  priceCents?: number;
  reason: string;
});

export interface QuickPlacesResult {
  status: "ready" | "unavailable";
  date?: string;
  dietaryRequirements?: QuickDietaryRequirement[];
  areas?: {
    id: string;
    name: string;
    longestJourney: number;
    items: QuickPlaceOption[];
  }[];
  message?: string;
}

interface OutingPlacesResult {
  status: "ready" | "unavailable" | "saved";
  area?: string;
  items?: GooglePlaceOption[];
  item?: GooglePlaceOption;
  message?: string;
}

interface OutingChange {
  ok: true;
  blocked?: { reason: string; suggestion: string };
}

interface OutingTime {
  date: string;
  meetingTime: string;
  finish: string;
}

export interface OutingTimes {
  times: OutingTime[];
  closest: (OutingTime & { available: number })[];
  total: number;
}

export type GroupMessage = {id: number; name: string; message: string; sentAt: number; mine: boolean; sender: number};

interface SharedApi {
  chat: {messages: GroupMessage[]};
  create: { id: string; host: string; tokens: string[] };
  host: QuickReviewStatus & DatePollStatus & {
    guests: Guest[]; brief: string; result: MeetupResult | null; outing?: boolean; meetingDate?: string; plannedHostReply?: MeetupReply;
    dateReplyCounts?: { date: string; available: number }[];
  };
  guest: GuestStatus;
  reply: { ok: true };
  "reply-deadline": { ok: true };
  confirm: { ok: true };
  "quick-review": { review: SharedQuickReview };
  "quick-places": QuickPlacesResult;
  "quick-confirm-place": { status: "saved" | "unavailable"; message?: string };
  "quick-place-details": OutingPlacesResult;
  outing: OutingState;
  "outing-times": OutingTimes;
  "outing-propose": OutingChange;
  "outing-revise": OutingChange;
  "outing-select": OutingChange;
  "outing-vote": { ok: true };
  "outing-publish-vote": { ok: true };
  "outing-places": OutingPlacesResult;
  "outing-use-place": OutingPlacesResult;
  "outing-place-details": OutingPlacesResult;
  "outing-use-rain-plan": OutingChange;
  "outing-approve": { ok: true };
  "map-share": { ok: true };
  "area-crowd": AreaCrowdReading;
  "area-crowds": { areas: Record<CrowdArea, AreaCrowdReading> };
}

class MeetupRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function sharedPost<K extends keyof SharedApi>(
  endpoint: K, body: object, signal?: AbortSignal,
): Promise<SharedApi[K]> {
  const timeout = AbortSignal.timeout(endpoint === "outing-propose" ? 18000 : 10000);
  let response: Response;
  try {
    response = await fetch(`/api/shared/${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch {
    throw new MeetupRequestError(0, "Couldn’t reach the meetup service. Try again.");
  }
  if (!response.ok) {
    if ((endpoint === "chat" || endpoint === "reply" || endpoint === "outing-vote" || endpoint === "outing-publish-vote") &&
        (response.status === 400 || response.status === 409 || response.status === 429)) {
      const detail = await response.json().catch(() => null) as { error?: unknown } | null;
      if (typeof detail?.error === "string" && detail.error.length > 0 && detail.error.length <= 240) {
        throw new MeetupRequestError(response.status, detail.error);
      }
    }
    const message = response.status === 403 ? "This meetup link is invalid."
      : response.status === 404 ? "This meetup link has expired or is unavailable."
      : response.status === 409 ? "The meetup changed. Refresh and check its current status."
      : response.status === 400 ? "Check the details and try again."
      : "The meetup service is temporarily unavailable. Try again.";
    throw new MeetupRequestError(response.status, message);
  }
  try {
    return await response.json() as SharedApi[K];
  } catch {
    throw new MeetupRequestError(0, "The meetup service is temporarily unavailable. Try again.");
  }
}

export function useMeetupFragment() {
  const [fragment, setFragment] = useState(() => window.location.hash);
  useEffect(() => {
    const syncFragment = () => setFragment(window.location.hash);
    window.addEventListener("hashchange", syncFragment);
    return () => window.removeEventListener("hashchange", syncFragment);
  }, []);
  return fragment;
}

export function meetupUrl(role: "guest" | "host", { id, token }: MeetupLink) {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = `${role}/${id}/${token}`;
  return url.href;
}

export function parseMeetupFragment(fragment: string) {
  const uuid = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
  const match = new RegExp(`^#(guest|host)/(${uuid})/(${uuid})$`, "i").exec(fragment);
  return match ? { role: match[1], id: match[2], token: match[3] } : null;
}

export function useMeetupStatus<T>(
  load: (signal: AbortSignal) => Promise<T>, paused: boolean,
) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [refreshCount, setRefreshCount] = useState(0);

  useEffect(() => {
    if (paused) return;
    const controller = new AbortController();
    let timer: number | undefined;

    async function refresh() {
      try {
        const next = await load(controller.signal);
        if (controller.signal.aborted) return;
        setData(next);
        setError("");
      } catch (problem) {
        if (controller.signal.aborted) return;
        if (problem instanceof MeetupRequestError) {
          setError(problem.message);
          if (problem.status === 403 || problem.status === 404) {
            setData(undefined);
            return;
          }
        } else {
          setError("Couldn’t load this meetup. Try again.");
        }
      }
      timer = window.setTimeout(() => void refresh(), 8000);
    }

    void refresh();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [load, paused, refreshCount]);

  return { data, error, refresh: () => setRefreshCount((count) => count + 1) };
}

export async function loadHost(link: MeetupLink, signal?: AbortSignal) {
  return sharedPost("host", link, signal);
}

export function validReply(reply: MeetupReply) {
  return validTime.test(reply.availabilityStart) && validTime.test(reply.availabilityEnd) &&
    (Boolean(reply.availabilityEndNextDay) || reply.availabilityStart < reply.availabilityEnd);
}

export function finishTimeNeedsDay(reply: MeetupReply) {
  return validTime.test(reply.availabilityStart) && validTime.test(reply.availabilityEnd) &&
    reply.availabilityEnd <= reply.availabilityStart;
}

export function validBudget(cents: number) {
  return Number.isInteger(cents) && cents >= 0 && cents <= outingOptions.maximumBudgetCents;
}

export function participant(id: string, name: string, reply: MeetupReply): ParticipantPrivateInput {
  const { preference, dietaryRequirements: _dietaryRequirements, calendarAvailability: _calendarAvailability, ...details } = reply;
  return {
    ...details, id, name, role: "", requirements: [],
    preferences: preference ? [preference] : [], shareLiveEta: true, liveStatus: "",
  };
}
